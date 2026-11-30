"""The one way to a model: every LLM call in this pipeline goes through `complete()`.

Mirrors ../interval workers/jobs ai/gateway.py (not imported): OpenRouter chat completions
with `usage: {include: true}` so the response carries the real cost, one call site, model ids
from env (EXPLAINER_MODEL, FACTCHECK_MODEL), and a "call" record of model, tokens in/out and
cost_usd per call, here appended to a JSONL ledger instead of the jobs DB.

The API key: only OPENROUTER_API_KEY is read from ../interval/.env (or the environment). It is
used in one Authorization header and is never printed, logged or written anywhere.
"""
from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

URL = "https://openrouter.ai/api/v1/chat/completions"
MODELS_URL = "https://openrouter.ai/api/v1/models"
REPO = Path(__file__).resolve().parents[3]
DEFAULT_ENV_FILE = REPO.parent / "interval" / ".env"
DEFAULTS = {
    "EXPLAINER_MODEL": "anthropic/claude-sonnet-5.5",  # $2/M in, $10/M out (2026-11-30 listing)
    "FACTCHECK_MODEL": "anthropic/claude-haiku-5.5",  # $0.10/M in, $0.50/M out
    # Decision model (OpenRouter Decisions API), "decisions:<id>" as in ../interval/.env.example.
    "DECISION_MODEL": "decisions:perplexity/pplx-decider-v1.2",
}
DECISIONS_URL = "https://openrouter.ai/api/alpha/decisions"
TIMEOUT_S = 300.0
RETRY_STATUS = {408, 409, 425, 429, 500, 502, 503, 504, 529}


class ModelError(RuntimeError):
    pass


def model_for(role: str) -> str:
    return os.environ.get(role) or DEFAULTS[role]


def load_api_key() -> str | None:
    """Put only OPENROUTER_API_KEY into this process's environment; return it (or None)."""
    if os.environ.get("OPENROUTER_API_KEY"):
        return os.environ["OPENROUTER_API_KEY"]
    path = Path(os.environ.get("INTERVAL_ENV_FILE", DEFAULT_ENV_FILE))
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return None
    m = re.search(r"^\s*(?:export\s+)?OPENROUTER_API_KEY\s*=\s*(.*?)\s*$", text, re.M)
    if not m:
        return None
    value = m.group(1).strip().strip("'\"")
    if value:
        os.environ["OPENROUTER_API_KEY"] = value
        return value
    return None


@dataclass(frozen=True)
class Completion:
    text: str
    input_tokens: int
    output_tokens: int
    cost_usd: float
    model: str
    seconds: float


class Ledger:
    """Append-only JSONL: one line per call (the 'ai: call' log line of the real gateway)."""

    def __init__(self, path: Path) -> None:
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)

    def record(self, **row: object) -> None:
        row = {"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **row}
        with self.path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")
        print(
            f"ai: call stage={row.get('stage')} model={row.get('model')} in={row.get('tokens_in')} "
            f"out={row.get('tokens_out')} cost_usd={row.get('cost_usd')}",
            flush=True,
        )

    def rows(self) -> list[dict]:
        if not self.path.exists():
            return []
        return [json.loads(line) for line in self.path.read_text(encoding="utf-8").splitlines() if line.strip()]

    def by_stage(self) -> dict[str, dict]:
        out: dict[str, dict] = {}
        for r in self.rows():
            if not r.get("ok", True):
                continue
            s = out.setdefault(r["stage"], {"calls": 0, "tokens_in": 0, "tokens_out": 0, "cost_usd": 0.0})
            s["calls"] += 1
            s["tokens_in"] += r.get("tokens_in") or 0
            s["tokens_out"] += r.get("tokens_out") or 0
            s["cost_usd"] = round(s["cost_usd"] + (r.get("cost_usd") or 0.0), 6)
        return out


_models_cache: dict[str, dict] | None = None


def list_models(client: httpx.Client | None = None) -> dict[str, dict]:
    """The public OpenRouter model list by id (pricing, supported_parameters)."""
    global _models_cache
    if _models_cache is None:
        r = (client or httpx).get(MODELS_URL, timeout=60)
        r.raise_for_status()
        _models_cache = {m["id"]: m for m in r.json()["data"]}
    return _models_cache


def supports_schema(model: str) -> bool:
    try:
        params = list_models().get(model, {}).get("supported_parameters") or []
    except httpx.HTTPError:
        return False
    return "structured_outputs" in params or "response_format" in params


def complete(
    *,
    ledger: Ledger,
    stage: str,
    model: str,
    messages: list[dict],
    schema: dict | None = None,
    schema_name: str = "result",
    max_tokens: int = 16000,
    temperature: float | None = None,
    retries: int = 3,
    client: httpx.Client | None = None,
) -> Completion:
    key = load_api_key()
    if not key:
        raise ModelError("OPENROUTER_API_KEY is not set (looked in the environment and ../interval/.env)")
    body: dict = {"model": model, "messages": messages, "usage": {"include": True}, "max_tokens": max_tokens}
    if temperature is not None:
        body["temperature"] = temperature
    if schema is not None and supports_schema(model):
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": schema_name, "strict": True, "schema": schema}}
    http = client or httpx.Client(timeout=TIMEOUT_S)
    last = ""
    for attempt in range(retries + 1):
        t0 = time.time()
        try:
            r = http.post(URL, json=body, headers={"authorization": f"Bearer {key}"}, timeout=TIMEOUT_S)
        except httpx.HTTPError as e:
            last = f"{type(e).__name__}"
            r = None
        if r is not None and r.status_code == 400 and "response_format" in body:
            # The provider rejected the schema (strict-mode keyword limits): retry plain, the JSON
            # is still checked by the validator stage.
            body.pop("response_format")
            last = "schema rejected; retrying without response_format"
            continue
        if r is not None and r.status_code == 200:
            data = r.json()
            if data.get("error") or not data.get("choices"):
                last = f"error body: {str(data.get('error'))[:200]}"
            else:
                u = data.get("usage") or {}
                text = data["choices"][0]["message"].get("content") or ""
                c = Completion(text, int(u.get("prompt_tokens", 0)), int(u.get("completion_tokens", 0)), float(u.get("cost") or 0.0), model, round(time.time() - t0, 2))
                ledger.record(stage=stage, model=model, tokens_in=c.input_tokens, tokens_out=c.output_tokens, cost_usd=c.cost_usd, seconds=c.seconds, finish=data["choices"][0].get("finish_reason"), ok=True)
                return c
        elif r is not None:
            last = f"HTTP {r.status_code}: {r.text[:200]}"
            if r.status_code not in RETRY_STATUS:
                break
        if attempt < retries:
            time.sleep(min(2**attempt * 2, 20))
    ledger.record(stage=stage, model=model, tokens_in=0, tokens_out=0, cost_usd=0.0, ok=False, error=last[:200])
    raise ModelError(f"{stage} {model}: {last}")


def parse_json(text: str) -> dict:
    """Model text -> JSON object (tolerates a code fence or prose around it)."""
    t = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", t, re.S)
    if m:
        t = m.group(1).strip()
    if not t.startswith("{"):
        i, j = t.find("{"), t.rfind("}")
        if i >= 0 and j > i:
            t = t[i : j + 1]
    return json.loads(t)


@dataclass(frozen=True)
class Decision:
    """answers by question name: choice -> {"choice", "probabilities"}, score -> {"score"}, noul -> {"noul"}."""
    answers: dict[str, dict]
    input_tokens: int
    output_tokens: int
    cost_usd: float
    model: str
    seconds: float

    def noul(self, name: str) -> float:
        return float(self._get(name, "noul")["noul"])

    def score(self, name: str) -> float:
        return float(self._get(name, "score")["score"])

    def choice(self, name: str) -> tuple[str, dict[str, float]]:
        a = self._get(name, "choice")
        return a["choice"], {k: float(v) for k, v in (a.get("probabilities") or {}).items()}

    def _get(self, name: str, kind: str) -> dict:
        a = self.answers.get(name)
        if not a or a.get("type") != kind:
            raise ModelError(f"decision has no {kind} answer for {name!r}")
        return a


def decide(
    *,
    ledger: Ledger,
    stage: str,
    state: dict,
    questions: dict,
    model: str | None = None,
    retries: int = 3,
    client: httpx.Client | None = None,
) -> Decision:
    """OpenRouter Decisions API (mirrors interval_jobs.adapters.openrouter_decisions): POST
    {model, state, questions}; typed answers by question name and usage.cost. Logged to the ledger."""
    key = load_api_key()
    if not key:
        raise ModelError("OPENROUTER_API_KEY is not set (looked in the environment and ../interval/.env)")
    full = model or model_for("DECISION_MODEL")
    api_model = full.removeprefix("decisions:")
    body = {"model": api_model, "state": state, "questions": questions}
    http = client or httpx.Client(timeout=TIMEOUT_S)
    last = ""
    for attempt in range(retries + 1):
        t0 = time.time()
        try:
            r = http.post(DECISIONS_URL, json=body, headers={"authorization": f"Bearer {key}"}, timeout=120.0)
        except httpx.HTTPError as e:
            last, r = type(e).__name__, None
        if r is not None and r.status_code == 200:
            try:
                data = r.json()
                u = data["usage"]
                d = Decision(data["answers"], int(u["input_tokens"]), int(u["output_tokens"]), float(u["cost"]), api_model, round(time.time() - t0, 2))
            except (KeyError, ValueError, TypeError) as e:
                last = f"unexpected response ({type(e).__name__}): {r.text[:200]}"
            else:
                missing = [q for q in questions if q not in d.answers]
                if missing:
                    last = f"no answer for {missing[:3]}"
                    ledger.record(stage=stage, model=api_model, tokens_in=d.input_tokens, tokens_out=d.output_tokens, cost_usd=d.cost_usd, seconds=d.seconds, ok=False, error=last)
                    raise ModelError(f"{stage} decisions {api_model}: {last}")
                ledger.record(stage=stage, model=api_model, tokens_in=d.input_tokens, tokens_out=d.output_tokens, cost_usd=d.cost_usd, seconds=d.seconds, kind="decision", questions=len(questions), ok=True)
                return d
        elif r is not None:
            last = f"HTTP {r.status_code}: {r.text[:300]}"
            if r.status_code not in RETRY_STATUS:
                ledger.record(stage=stage, model=api_model, tokens_in=0, tokens_out=0, cost_usd=0.0, ok=False, error=last[:200])
                hint = " (the endpoint rejected this model: is it a decision model? set DECISION_MODEL=decisions:<id>)" if r.status_code in (400, 404, 422) else ""
                raise ModelError(f"{stage} decisions {api_model}: {last}{hint}")
        if attempt < retries:
            time.sleep(min(2**attempt * 2, 20))
    ledger.record(stage=stage, model=api_model, tokens_in=0, tokens_out=0, cost_usd=0.0, ok=False, error=last[:200])
    raise ModelError(f"{stage} decisions {api_model}: {last}")
