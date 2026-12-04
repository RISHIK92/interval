"""The one way to a model: every LLM call in this pipeline goes through `complete()`.

Mirrors workers/jobs ai/gateway.py (not imported): OpenRouter chat completions
with `usage: {include: true}` so the response carries the real cost, one call site, model ids
from env (EXPLAINER_MODEL, FACTCHECK_MODEL), and a "call" record of model, tokens in/out and
cost_usd per call, here appended to a JSONL ledger instead of the jobs DB.

Providers by model prefix (as interval's gateway routes "groq:"/"google:"): "azure:<deployment>"
is the Azure AI Foundry OpenAI-compatible endpoint (AZURE_AI_BASE_URL); anything else is
OpenRouter. Decision models stay on OpenRouter: Azure has no Decisions API.

API keys: only OPENROUTER_API_KEY and AZURE_AI_API_KEY are read, from the environment, this
monorepo's .env. Each is used in one request header and is never printed,
logged or written anywhere.
"""
from __future__ import annotations

import json
import math
import os
import re
import time
from dataclasses import dataclass
from typing import Any
from pathlib import Path

import httpx

URL = "https://openrouter.ai/api/v1/chat/completions"
MODELS_URL = "https://openrouter.ai/api/v1/models"
REPO = Path(__file__).resolve().parents[3]
# video/ lives in the Interval monorepo (owner, 2026-12-01): one .env, the monorepo's.
MONOREPO = REPO.parent
DEFAULT_ENV_FILE = MONOREPO / ".env"
AZURE_BASE_URL = "https://veddeepseek-resource.services.ai.azure.com/openai/v1"
DEFAULTS = {
    # Owner, 2026-11-30: generation runs on the Azure deployment, not OpenRouter.
    # AZURE_AI_DEPLOYMENT names the deployment; "azure:" alone means "use that".
    "EXPLAINER_MODEL": "azure:",
    "FACTCHECK_MODEL": "azure:",
    # When Azure fails, the same request goes to OpenRouter (owner, 2026-11-30: DeepSeek
    # v4.1 flash there too, not Sonnet). "" turns the fallback off.
    "FALLBACK_MODEL": "deepseek/deepseek-v4.1-flash",
    # Decision model (OpenRouter Decisions API), "decisions:<id>" as in .env.example.
    "DECISION_MODEL": "decisions:perplexity/pplx-decider-v1.2",
    # Sufficiency decision (is the reference material enough, or is web search needed?).
    # Owner, 2026-11-30: pplx-decider everywhere, not Jev.
    "SUFFICIENCY_MODEL": "decisions:perplexity/pplx-decider-v1.2",
    # Web-search fallback (OpenRouter chat, Perplexity Sonar; listed at openrouter.ai/api/v1/models).
    "SEARCH_MODEL": "perplexity/sonar",
    "VISION_MODEL": "azure:",  # owner 2026-12-01: the Foundry deployment reads images; free and immediate
}
DECISIONS_URL = "https://openrouter.ai/api/alpha/decisions"
TIMEOUT_S = 300.0
RETRY_STATUS = {408, 409, 425, 429, 500, 502, 503, 504, 529}


# The run every ledger row belongs to; set by the worker before resolving sources (so
# their cost counts) or by stages.run. One ledger file holds every run of a concept.
RUN: dict[str, str | None] = {"id": None}


def new_run() -> str:
    import uuid
    RUN["id"] = uuid.uuid4().hex[:12]
    return RUN["id"]


class ModelError(RuntimeError):
    pass


class QuotaExhausted(ModelError):
    """The provider refuses for money, not for this request (a key's spend limit, no
    credits). Nothing after it can succeed: callers stop the whole batch."""


# Set once OpenRouter refuses for quota in this process: later calls don't retry it.
# Decisions then run on Azure (decide_on_azure); searches and the critic are skipped.
OPENROUTER_SPENT = {"value": False, "why": ""}


def _spent(why: str) -> QuotaExhausted:
    OPENROUTER_SPENT["value"], OPENROUTER_SPENT["why"] = True, why[:160]
    return QuotaExhausted(why)


def _quota(status: int, body: str) -> bool:
    b = body.lower()
    return status in (402, 403) and any(k in b for k in ("limit exceeded", "insufficient credits", "key limit", "credit"))


# Owner, 2026-11-30: use the models already configured in the monorepo .env, don't add new
# settings. Each role reads Interval's variable; the DEFAULTS above apply only when it is
# unset. Decisions = TAGGING_MODEL (pplx-decider); the OpenRouter LLM = PATHS_MODEL
# (synchronous; QUESTIONS/NOTES_MODEL are batch tiers, results hours later).
INTERVAL_VARS = {
    # The video pipeline's own lines in the monorepo .env (owner, 2026-12-01).
    "EXPLAINER_MODEL": "VIDEO_DRAFT_MODEL",
    "FACTCHECK_MODEL": "VIDEO_DRAFT_MODEL",
    "SEARCH_MODEL": "VIDEO_SEARCH_MODEL",
    "VISION_MODEL": "VIDEO_CRITIC_MODEL",
    "DECISION_MODEL": "TAGGING_MODEL",
    "SUFFICIENCY_MODEL": "TAGGING_MODEL",
    "FALLBACK_MODEL": "PATHS_MODEL",
}


def model_for(role: str) -> str:
    if os.environ.get(role):  # an explicit override for this run
        return os.environ[role]
    alias = INTERVAL_VARS.get(role)
    value = (load_env_var(alias) if alias else None) or DEFAULTS[role]
    if role == "FALLBACK_MODEL" and value.startswith("azure:"):
        # The fallback is for when Azure fails: it must be OpenRouter (owner, 2026-12-04,
        # moved PATHS_MODEL, which it reads, to Azure).
        return DEFAULTS[role]
    return value


def _env_value(raw: str) -> str:
    """As scripts/with-env.sh: one pair of quotes is removed; unquoted, ' #...' is a comment."""
    v = raw.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "'\"":
        return v[1:-1]
    return v.split(" #", 1)[0].rstrip()


def load_env_var(name: str) -> str | None:
    """Put one named variable into this process's environment from the environment, this
    monorepo's .env; return it or None. Nothing else is read."""
    if os.environ.get(name):
        return os.environ[name]
    for path in (Path(os.environ.get("INTERVAL_ENV_FILE", DEFAULT_ENV_FILE)),):
        try:
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        m = re.search(rf"^\s*(?:export\s+)?{name}\s*=\s*(.*?)\s*$", text, re.M)
        value = _env_value(m.group(1)) if m else ""
        if value:
            os.environ[name] = value
            return value
    return None


def env_cap(name: str, kind: type) -> float | int | None:
    """A spending cap from env. Unset or empty is None (no cap). Malformed or non-finite ("inf", "nan")
    is 0, so it allows nothing: a cap that cannot be read must not let spending through."""
    raw = load_env_var(name)
    if not raw:
        return None
    try:
        v = kind(raw)
    except ValueError:
        return 0
    return max(0, v) if math.isfinite(v) else 0


class LlmBudgetReached(Exception):
    """Today's VIDEO_LLM_DAILY_MAX_USD is spent. Not a ModelError (nor a RuntimeError): the stages'
    fail-soft handlers would otherwise swallow it and keep calling; the worker stops the batch."""


def llm_spent_today() -> float:
    """Every paid model and search call made today (UTC), any concept, any ledger. TTS is not here (voicing.tts_spend)."""
    from . import worker
    st = worker.state()
    return float(st.execute("select coalesce(sum(cost_usd), 0) from llm_spend where day=?", (worker.now().strftime("%Y-%m-%d"),)).fetchone()[0])


def _record_llm_spend(stage: object, model: object, cost: float) -> None:
    from . import worker
    st = worker.state()
    t = worker.now()
    st.execute("insert into llm_spend values(?,?,?,?,?)", (t.strftime("%Y-%m-%d"), t.isoformat(), str(stage), str(model), cost))
    st.commit()


def check_llm_budget() -> None:
    """Owner, 2026-12-04: model calls stop for the UTC day once their spend reaches
    VIDEO_LLM_DAILY_MAX_USD on the nightly run ($0.20). Checked before each paid call against what is
    already spent, not what the call may cost, so each process can exceed it by one call. Unset means no
    daily cap (local runs)."""
    cap = env_cap("VIDEO_LLM_DAILY_MAX_USD", float)
    if cap is None:
        return
    spent = llm_spent_today()
    if spent >= cap:
        raise LlmBudgetReached(f"model calls spent ${spent:.4f} today (UTC), cap VIDEO_LLM_DAILY_MAX_USD=${cap}")


def load_api_key() -> str | None:
    return load_env_var("OPENROUTER_API_KEY")


@dataclass(frozen=True)
class Route:
    provider: str  # "openrouter" | "azure"
    url: str
    headers: dict[str, str]
    model: str  # what the provider calls it


def route(model: str) -> Route:
    """Which provider serves `model`, with its URL and auth header."""
    prefix, sep, bare = model.partition(":")
    if sep and prefix == "azure":
        key = load_env_var("AZURE_AI_API_KEY")
        if not key:
            raise ModelError("AZURE_AI_API_KEY is not set (environment or the monorepo .env)")
        deployment = bare or load_env_var("AZURE_AI_DEPLOYMENT") or ""
        if not deployment:
            raise ModelError("no Azure deployment: use azure:<deployment> or set AZURE_AI_DEPLOYMENT")
        base = (load_env_var("AZURE_AI_BASE_URL") or AZURE_BASE_URL).rstrip("/")
        return Route("azure", f"{base}/chat/completions", {"api-key": key}, deployment)
    key = load_api_key()
    if not key:
        raise ModelError("OPENROUTER_API_KEY is not set (environment or the monorepo .env)")
    if sep and prefix == "batch":  # Interval's "batch:<id>" = OpenRouter's "<id>:batch" tier
        return Route("openrouter", URL, {"authorization": f"Bearer {key}"}, bare if bare.endswith(":batch") else f"{bare}:batch")
    return Route("openrouter", URL, {"authorization": f"Bearer {key}"}, bare if sep and prefix == "openrouter" else model)


def _warn(event: str, **kv: object) -> None:
    print(json.dumps({"event": event, "level": "warning", **kv}), flush=True)


def _azure_rates() -> tuple[float, float] | None:
    """AZURE_PRICE_IN/OUT (USD per million tokens, the deployment's rate card); unset is 0 (free,
    owner 2026-11-30). None when a set value doesn't parse: the price is unknown, not free."""
    try:
        pin, pout = float(load_env_var("AZURE_PRICE_IN") or 0), float(load_env_var("AZURE_PRICE_OUT") or 0)
    except ValueError:
        _warn("azure_price_malformed", detail="AZURE_PRICE_IN/OUT is not a number: calls are recorded at $0 but still capped")
        return None
    return pin, pout


def azure_cost(tokens_in: int, tokens_out: int) -> float:
    """Azure doesn't report cost per call: priced from the rate card; 0 when unset or unreadable, and the ledger says so."""
    rates = _azure_rates()
    if rates is None:
        return 0.0
    return (tokens_in * rates[0] + tokens_out * rates[1]) / 1e6


@dataclass(frozen=True)
class Completion:
    text: str
    input_tokens: int
    output_tokens: int
    cost_usd: float
    model: str
    seconds: float
    citations: tuple = ()  # URLs the provider cited (search models: `citations` / url_citation annotations)


class Ledger:
    """Append-only JSONL: one line per call (the 'ai: call' log line of the real gateway). A billed
    call is also added to the state db's llm_spend, the day's total the daily cap reads."""

    def __init__(self, path: Path) -> None:
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)

    def record(self, **row: object) -> None:
        row = {"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "run": RUN["id"], **row}
        with self.path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")
        cost = row.get("cost_usd")
        if isinstance(cost, (int, float)) and cost > 0:  # failed calls that were still billed count too (a decision missing answers)
            _record_llm_spend(row.get("stage"), row.get("model"), float(cost))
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
        """Calls of the current run only (RUN), so a re-run's cost isn't added to the last."""
        out: dict[str, dict] = {}
        for r in self.rows():
            if not r.get("ok", True) or (RUN["id"] and r.get("run") != RUN["id"]):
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


def _complete_once(
    *,
    ledger: Ledger,
    stage: str,
    model: str,
    messages: list[dict],
    schema: dict | None = None,
    schema_name: str = "result",
    max_tokens: int = 16000,
    temperature: float | None = None,
    json_mode: bool = False,
    retries: int = 3,
    client: httpx.Client | None = None,
) -> Completion:
    rt = route(model)
    if not (rt.provider == "azure" and _azure_rates() == (0.0, 0.0)):
        check_llm_budget()  # an Azure deployment with no rate card is free (owner, 2026-11-30): it cannot overspend
    body: dict = {"model": rt.model, "messages": messages, "max_tokens": max_tokens}
    if rt.provider == "openrouter":
        body["usage"] = {"include": True}  # the real cost comes back on the response
    if temperature is not None:
        body["temperature"] = temperature
    if schema is not None and (rt.provider == "azure" or supports_schema(rt.model)):
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": schema_name, "strict": True, "schema": schema}}
    elif json_mode:
        body["response_format"] = {"type": "json_object"}  # valid JSON, any shape
    http = client or httpx.Client(timeout=TIMEOUT_S)
    last = ""
    for attempt in range(retries + 1):
        t0 = time.time()
        try:
            r = http.post(rt.url, json=body, headers=rt.headers, timeout=TIMEOUT_S)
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
                # Reasoning models (DeepSeek R1-style) may put their thinking before the answer.
                text = re.sub(r"<think>.*?</think>", "", data["choices"][0]["message"].get("content") or "", flags=re.S).strip()
                tin, tout = int(u.get("prompt_tokens", 0)), int(u.get("completion_tokens", 0))
                if rt.provider == "openrouter" and u.get("cost") is None:  # counted as $0: the daily cap cannot see it
                    _warn("cost_missing", stage=stage, model=rt.model)
                cost = float(u.get("cost") or 0.0) if rt.provider == "openrouter" else azure_cost(tin, tout)
                msg = data["choices"][0]["message"]
                cites = list(data.get("citations") or []) + [a.get("url_citation", {}).get("url") or a.get("url") for a in (msg.get("annotations") or []) if isinstance(a, dict)]
                c = Completion(text, tin, tout, cost, model, round(time.time() - t0, 2), tuple(dict.fromkeys(u for u in cites if u)))
                ledger.record(stage=stage, provider=rt.provider, model=rt.model, tokens_in=tin, tokens_out=tout, cost_usd=cost,
                              cost_source="provider" if rt.provider == "openrouter" else ("rate card" if cost else "free (Foundry, owner 2026-11-30)"),
                              seconds=c.seconds, finish=data["choices"][0].get("finish_reason"), ok=True)
                return c
        elif r is not None:
            last = f"HTTP {r.status_code}: {r.text[:200]}"
            if _quota(r.status_code, r.text):
                raise _spent(f"{rt.provider} refused for quota: {r.text[:160]}")
            if r.status_code not in RETRY_STATUS:
                break
        if attempt < retries:
            time.sleep(min(2**attempt * 2, 20))
    ledger.record(stage=stage, model=model, tokens_in=0, tokens_out=0, cost_usd=0.0, ok=False, error=last[:200])
    raise ModelError(f"{stage} {model}: {last}")


def complete(**kw: Any) -> Completion:
    """One model call; an Azure model that fails falls back to FALLBACK_MODEL on OpenRouter."""
    if OPENROUTER_SPENT["value"] and not str(kw.get("model", "")).startswith("azure:"):
        raise QuotaExhausted(f"openrouter key spent earlier in this run: {OPENROUTER_SPENT['why']}")
    try:
        return _complete_once(**kw)
    except QuotaExhausted:
        raise
    except ModelError:
        fallback = model_for("FALLBACK_MODEL")
        if OPENROUTER_SPENT["value"]:
            raise
        if not str(kw.get("model", "")).startswith("azure:") or not fallback:
            raise
        return _complete_once(**{**kw, "model": fallback, "stage": f"{kw['stage']} (fallback)"})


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


def decide(**kw: Any) -> Decision:
    """A decision; when OpenRouter refuses for quota, the same typed questions are answered
    on Azure (owner, 2026-12-01: free fallback). The run records that it was emulated."""
    if not OPENROUTER_SPENT["value"]:
        try:
            return _decide_openrouter(**kw)
        except QuotaExhausted:
            pass
    return decide_on_azure(**kw)


EMULATED = {"decisions": 0}

_EMU_SYSTEM = """You answer typed questions about a STATE, like a calibrated decision model. Reply with JSON only:
{"answers": {"<question name>": <answer>, ...}} with one answer per question, using its type:
- noul: {"type":"noul","noul": <probability 0..1 that the "true" criterion holds>}
- score: {"type":"score","score": <0-based index of the rubric entry that fits best (criteria is an ordered list)>}
- choice: {"type":"choice","choice": "<one key of criteria>","probabilities": {"<key>": p, ...} summing to 1}
Be calibrated: 0.5 means unsure. Judge only from the STATE."""


def decide_on_azure(*, ledger: Ledger, stage: str, state: dict, questions: dict, model: str | None = None, **_: Any) -> Decision:
    msgs = [{"role": "system", "content": _EMU_SYSTEM},
            {"role": "user", "content": "STATE:\n" + json.dumps(state, ensure_ascii=False)[:24000] + "\n\nQUESTIONS:\n" + json.dumps(questions, ensure_ascii=False)}]
    last = ""
    for _attempt in range(2):
        c = _complete_once(ledger=ledger, stage=f"{stage} (decisions on azure)", model="azure:", messages=msgs, max_tokens=6000, temperature=0.0, json_mode=True)
        try:
            raw = parse_json(c.text).get("answers") or {}
        except ValueError as e:
            last = str(e); continue
        answers: dict[str, dict] = {}
        for name, q in questions.items():
            a = raw.get(name)
            if not isinstance(a, dict):
                continue
            t = q.get("type")
            try:
                if t == "noul":
                    answers[name] = {"type": "noul", "noul": min(1.0, max(0.0, float(a.get("noul", a.get("probability")))))}
                elif t == "score":
                    answers[name] = {"type": "score", "score": float(a.get("score"))}
                elif t == "choice":
                    keys = list((q.get("criteria") or {}).keys())
                    probs = {k: float(v) for k, v in (a.get("probabilities") or {}).items() if k in keys}
                    pick = a.get("choice") if a.get("choice") in keys else (max(probs, key=probs.get) if probs else None)
                    if pick is None:
                        continue
                    if not probs:
                        probs = {k: (1.0 if k == pick else 0.0) for k in keys}
                    answers[name] = {"type": "choice", "choice": pick, "probabilities": probs}
            except (TypeError, ValueError):
                continue
        missing = [q for q in questions if q not in answers]
        if not missing:
            EMULATED["decisions"] += 1
            return Decision(answers, c.input_tokens, c.output_tokens, c.cost_usd, f"azure-emulated:{c.model}", c.seconds)
        last = f"no usable answer for {missing[:3]}"
        msgs = [*msgs, {"role": "assistant", "content": c.text}, {"role": "user", "content": f"Missing or malformed answers for {missing}. Return the complete JSON with every question answered."}]
    raise ModelError(f"{stage} decisions on azure: {last}")


def _decide_openrouter(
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
        raise ModelError("OPENROUTER_API_KEY is not set (environment or the monorepo .env)")
    check_llm_budget()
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
            if _quota(r.status_code, r.text):
                raise _spent(f"openrouter refused for quota: {r.text[:160]}")
            if r.status_code not in RETRY_STATUS:
                ledger.record(stage=stage, model=api_model, tokens_in=0, tokens_out=0, cost_usd=0.0, ok=False, error=last[:200])
                hint = " (the endpoint rejected this model: is it a decision model? set DECISION_MODEL=decisions:<id>)" if r.status_code in (400, 404, 422) else ""
                raise ModelError(f"{stage} decisions {api_model}: {last}{hint}")
        if attempt < retries:
            time.sleep(min(2**attempt * 2, 20))
    ledger.record(stage=stage, model=api_model, tokens_in=0, tokens_out=0, cost_usd=0.0, ok=False, error=last[:200])
    raise ModelError(f"{stage} decisions {api_model}: {last}")
