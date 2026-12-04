"""Owner, 2026-12-04: the nightly run on the prod host has two daily caps (UTC day).
VIDEO_TTS_DAILY_MAX_USD caps voicing spend ($5), on top of the lifetime VIDEO_TTS_MAX_USD;
VIDEO_LLM_DAILY_MAX_USD caps model and search spend ($0.20), TTS not included. A malformed
cap allows nothing. All providers are fakes."""

import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from interval_generate import gateway, sources, stages, voice, voicing, worker

DAY1 = datetime(2026, 12, 4, 23, 50, tzinfo=timezone.utc)
DAY2 = datetime(2026, 12, 5, 0, 10, tzinfo=timezone.utc)
REAL_DUE = worker.due  # the batch fixture replaces it


@pytest.fixture()
def clock(monkeypatch: pytest.MonkeyPatch) -> dict[str, datetime]:
    t = {"now": DAY1}
    monkeypatch.setattr(worker, "now", lambda: t["now"])
    return t


@pytest.fixture()
def db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, clock: dict[str, datetime]) -> sqlite3.Connection:
    monkeypatch.setattr(worker, "STATE_DIR", tmp_path / "state")
    monkeypatch.setattr(worker, "DB_PATH", tmp_path / "state" / "s.db")
    monkeypatch.setattr(worker, "LOCK_PATH", tmp_path / "state" / "daily.lock")
    for k in ("VIDEO_TTS_MAX_USD", "VIDEO_TTS_MAX_VIDEOS", "VIDEO_TTS_DAILY_MAX_USD", "VIDEO_LLM_DAILY_MAX_USD"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("INTERVAL_ENV_FILE", str(tmp_path / "none.env"))
    return worker.state()


def _voice(concept: str, cost: float) -> None:
    voicing.record(concept, "h", {"provider": "deepgram", "voice": "v", "language": "en", "characters": 1, "audio_seconds": 1, "cost_usd": cost, "stt_seconds": 1})


def _llm(cost: float, tmp: Path) -> None:
    gateway.Ledger(tmp / "ledger.jsonl").record(stage="draft", provider="openrouter", model="m", tokens_in=1, tokens_out=1, cost_usd=cost, ok=True)


# ---- TTS --------------------------------------------------------------------------------
def test_the_daily_tts_cap_blocks_after_todays_spend_and_allows_again_tomorrow(db: sqlite3.Connection, clock: dict[str, datetime], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_TTS_MAX_USD", "50")
    monkeypatch.setenv("VIDEO_TTS_DAILY_MAX_USD", "0.10")
    _voice("a", 0.06)
    assert voicing.quota_state("b")["allowed"]
    _voice("b", 0.05)
    q = voicing.quota_state("c")
    assert not q["allowed"]
    assert q["spent_today_usd"] == pytest.approx(0.11) and q["max_daily_usd"] == pytest.approx(0.10)
    clock["now"] = DAY2
    q = voicing.quota_state("c")
    assert q["allowed"] and q["spent_today_usd"] == 0


def test_the_lifetime_tts_cap_still_applies_under_the_daily_cap(db: sqlite3.Connection, clock: dict[str, datetime], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_TTS_MAX_USD", "0.10")
    monkeypatch.setenv("VIDEO_TTS_DAILY_MAX_USD", "5")
    _voice("a", 0.12)
    clock["now"] = DAY2
    q = voicing.quota_state("b")
    assert q["spent_today_usd"] == 0 and not q["allowed"]


def test_the_daily_tts_cap_alone_does_not_turn_voicing_on(db: sqlite3.Connection, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_TTS_DAILY_MAX_USD", "5")
    assert not voicing.quota_state("a")["allowed"]


def test_a_malformed_daily_tts_cap_allows_nothing(db: sqlite3.Connection, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_TTS_MAX_USD", "50")
    monkeypatch.setenv("VIDEO_TTS_DAILY_MAX_USD", "five dollars")
    assert not voicing.quota_state("a")["allowed"]


class FakeTts:
    name = "fake"

    def default_voice(self, language: str) -> str:
        return "v1"

    def synthesize(self, text: str, voice_id: str, language: str) -> voice.Synth:
        ws = text.split()
        return voice.Synth(b"AUDIO", "mp3", [(w, i * 0.5, i * 0.5 + 0.4) for i, w in enumerate(ws)], len(text), 0.08, seconds=len(ws) * 0.5)


def test_the_voice_stage_stops_at_the_daily_tts_cap(db: sqlite3.Connection, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(stages, "TTS_CACHE", tmp_path / "cache")
    monkeypatch.setattr(stages, "_node", lambda *a: {"beats": [{"id": "b1", "kind": "explain", "narration": "one two three", "wordList": ["one", "two", "three"]}]})
    monkeypatch.setitem(voice.PROVIDERS, "fake", FakeTts)
    monkeypatch.setenv("VIDEO_TTS_PROVIDER", "fake")
    monkeypatch.setenv("VIDEO_TTS_MAX_USD", "50")
    monkeypatch.setenv("VIDEO_TTS_DAILY_MAX_USD", "0.05")

    def work(name: str) -> stages.Work:
        w = stages.Work(name, root=tmp_path / name)
        w.spec_path.write_text("{}")
        return w

    assert stages.voice_stage(work("c1"))["provider"] == "fake"  # $0.08 spent: over today's $0.05
    assert stages.voice_stage(work("c2"))["skipped"] == "tts_quota_reached"


# ---- LLM --------------------------------------------------------------------------------
def test_tts_spend_does_not_count_toward_the_llm_cap(db: sqlite3.Connection, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0.20")
    _voice("a", 3.0)
    assert gateway.llm_spent_today() == 0
    gateway.check_llm_budget()


def test_the_llm_cap_counts_todays_model_calls_and_resets_tomorrow(db: sqlite3.Connection, clock: dict[str, datetime], tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0.20")
    _llm(0.15, tmp_path)
    gateway.check_llm_budget()
    _llm(0.06, tmp_path)
    assert gateway.llm_spent_today() == pytest.approx(0.21)
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.check_llm_budget()
    clock["now"] = DAY2
    gateway.check_llm_budget()


def test_unset_llm_cap_is_no_cap_and_malformed_allows_nothing(db: sqlite3.Connection, monkeypatch: pytest.MonkeyPatch) -> None:
    gateway.check_llm_budget()
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "twenty cents")
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.check_llm_budget()


class FakeHttp:
    def __init__(self) -> None:
        self.posts = 0

    def post(self, url: str, **kw: object) -> httpx.Response:
        self.posts += 1
        if "decisions" in url:
            return httpx.Response(200, json={"answers": {"q": {"type": "noul", "noul": 0.9}}, "usage": {"input_tokens": 1, "output_tokens": 1, "cost": 0.01}})
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 1, "completion_tokens": 1, "cost": 0.01}})


@pytest.fixture()
def keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-not-a-key")
    monkeypatch.setenv("AZURE_AI_API_KEY", "test-not-a-key")
    monkeypatch.delenv("AZURE_PRICE_IN", raising=False)
    monkeypatch.delenv("AZURE_PRICE_OUT", raising=False)


def test_the_gateway_refuses_a_paid_call_once_the_llm_cap_is_spent(db: sqlite3.Connection, keys: None, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0.01")
    http, ledger = FakeHttp(), gateway.Ledger(tmp_path / "ledger.jsonl")
    gateway.complete(ledger=ledger, stage="draft", model="openrouter:m", messages=[], client=http)  # $0.01 recorded
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.complete(ledger=ledger, stage="draft", model="openrouter:m", messages=[], client=http)
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.decide(ledger=ledger, stage="plan", state={}, questions={"q": {"type": "noul"}}, model="decisions:d", client=http)
    assert http.posts == 1


def test_a_free_azure_call_is_not_refused(db: sqlite3.Connection, keys: None, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0")
    http = FakeHttp()
    gateway.complete(ledger=gateway.Ledger(tmp_path / "ledger.jsonl"), stage="draft", model="azure:dep", messages=[], client=http)
    assert http.posts == 1 and gateway.llm_spent_today() == 0


def test_a_priced_azure_call_is_refused_at_the_cap(db: sqlite3.Connection, keys: None, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0")
    monkeypatch.setenv("AZURE_PRICE_IN", "0.5")
    http = FakeHttp()
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.complete(ledger=gateway.Ledger(tmp_path / "ledger.jsonl"), stage="draft", model="azure:dep", messages=[], client=http)
    assert http.posts == 0


def test_a_malformed_azure_price_warns_and_is_still_capped(db: sqlite3.Connection, keys: None, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0")
    monkeypatch.setenv("AZURE_PRICE_OUT", "ten cents")
    http = FakeHttp()
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.complete(ledger=gateway.Ledger(tmp_path / "ledger.jsonl"), stage="draft", model="azure:dep", messages=[], client=http)
    assert http.posts == 0 and '"azure_price_malformed"' in capsys.readouterr().out


def test_the_azure_to_openrouter_fallback_is_refused_at_the_cap(db: sqlite3.Connection, keys: None, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0.01")
    monkeypatch.setenv("FALLBACK_MODEL", "openrouter:fb")
    _llm(0.01, tmp_path)

    class AzureDown(FakeHttp):
        def post(self, url: str, **kw: object) -> httpx.Response:
            self.posts += 1
            return httpx.Response(400, text="bad request")

    http = AzureDown()
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.complete(ledger=gateway.Ledger(tmp_path / "ledger.jsonl"), stage="draft", model="azure:dep", messages=[], client=http)
    assert http.posts == 1  # the free Azure try only; the paid fallback never went out


def test_an_openrouter_reply_without_a_cost_warns(db: sqlite3.Connection, keys: None, tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    class NoCost(FakeHttp):
        def post(self, url: str, **kw: object) -> httpx.Response:
            return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}], "usage": {"prompt_tokens": 1, "completion_tokens": 1}})

    gateway.complete(ledger=gateway.Ledger(tmp_path / "ledger.jsonl"), stage="draft", model="openrouter:m", messages=[], client=NoCost())
    assert '"cost_missing"' in capsys.readouterr().out


@pytest.mark.parametrize("raw", ["inf", "-inf", "nan", "Infinity"])
def test_a_non_finite_cap_allows_nothing(db: sqlite3.Connection, monkeypatch: pytest.MonkeyPatch, raw: str) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", raw)
    with pytest.raises(gateway.LlmBudgetReached):
        gateway.check_llm_budget()
    monkeypatch.setenv("VIDEO_TTS_MAX_USD", raw)
    assert not voicing.quota_state("a")["allowed"]


def test_an_empty_cap_is_unset(db: sqlite3.Connection, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "")
    gateway.check_llm_budget()


def test_a_budget_refusal_is_not_a_model_error_so_fail_soft_stages_cannot_swallow_it() -> None:
    assert not issubclass(gateway.LlmBudgetReached, RuntimeError)


# ---- daily() ----------------------------------------------------------------------------
@pytest.fixture()
def batch(db: sqlite3.Connection, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    monkeypatch.setenv("VIDEO_TTS_PROVIDER", "none")
    monkeypatch.setattr(worker, "due", lambda only=None: [{"slug": s, "name": s, "topic": "t", "n_items": 0, "reason": "none yet"} for s in ("a", "b", "c")])
    monkeypatch.setattr(worker, "further_reading", lambda slug: [])
    monkeypatch.setattr(sources, "resolve", lambda c: {"sources": [{"url": "https://x", "passages": ["p"]}], "report": {"skip_reason": None, "cost_usd": 0.0}})
    ran: list[str] = []

    def run(slug: str, *a: object, **kw: object) -> dict:
        ran.append(slug)
        _llm(0.15, tmp_path)
        return {"status": "ready", "cost_usd": {"total": 0.15}}

    monkeypatch.setattr(stages, "run", run)
    return ran


def test_daily_stops_before_the_next_concept_once_the_llm_cap_is_spent(batch: list[str], capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0.20")
    assert worker.daily(10, False, max_usd=100.0, skip_render=True) == 0
    assert batch == ["a", "b"]  # 0.15 < 0.20 lets b start; 0.30 stops c
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line.startswith("{")]
    assert any(e.get("event") == "llm_budget_stop" for e in events)


def test_a_budget_stopped_concept_backs_off_so_the_queue_moves_on(batch: list[str], db: sqlite3.Connection, clock: dict[str, datetime], tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Without a backoff the same concept would be due first every night and redraft from scratch, eating the cap."""
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0.20")

    def refused(slug: str, *a: object, **kw: object) -> dict:
        batch.append(slug)
        _llm(0.21, tmp_path)
        raise gateway.LlmBudgetReached("spent")

    monkeypatch.setattr(stages, "run", refused)
    assert worker.daily(10, False, max_usd=100.0, skip_render=True) == 0
    assert batch == ["a"]
    row = worker.state().execute("select * from explainer where concept='a'").fetchone()
    assert row["status"] == "failed" and row["attempts"] == 1 and "budget" in row["error"]
    assert row["next_retry"] == (DAY1 + timedelta(days=2)).isoformat()
    log_row = worker.state().execute("select status, cost_usd from run_log where concept='a'").fetchone()
    assert log_row["status"] == "budget_stopped" and log_row["cost_usd"] == pytest.approx(0.21)  # --max-usd sees it too

    monkeypatch.setattr(worker, "tagged_concepts", lambda: [{"slug": s, "name": s, "topic": "t", "description": "d", "n_items": 9 if s == "a" else 1, "newest": None} for s in ("a", "b")])
    clock["now"] = DAY2
    assert [c["slug"] for c in REAL_DUE()] == ["b"]
    clock["now"] = DAY1 + timedelta(days=2, minutes=1)
    assert [c["slug"] for c in REAL_DUE()] == ["a", "b"]


def test_a_second_budget_stop_backs_off_longer(batch: list[str], db: sqlite3.Connection, clock: dict[str, datetime], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_LLM_DAILY_MAX_USD", "0.20")
    monkeypatch.setattr(stages, "run", lambda *a, **kw: (_ for _ in ()).throw(gateway.LlmBudgetReached("spent")))
    worker.daily(1, False, max_usd=100.0, skip_render=True)
    clock["now"] = DAY1 + timedelta(days=3)
    worker.daily(1, False, max_usd=100.0, skip_render=True)
    row = worker.state().execute("select * from explainer where concept='a'").fetchone()
    assert row["attempts"] == 2 and row["next_retry"] == (DAY1 + timedelta(days=3 + 4)).isoformat()


def test_a_critic_refusal_is_not_swallowed_and_the_concept_is_not_ready(db: sqlite3.Connection, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from interval_generate import critic
    monkeypatch.setattr(stages, "REPO", tmp_path)
    for name, value in {"plan": {}, "draft": {}, "validate": [], "qa": {"ok": True, "issues": []}, "factcheck": {}, "review": {},
                        "quiz": {"status": "ok", "reasons": []}, "geometry": {}, "voice_stage": {}, "render": {"status": "ok", "mp4": "x.mp4"}}.items():
        monkeypatch.setattr(stages, name, lambda *a, _v=value, **kw: _v)
    monkeypatch.setattr(stages, "_node", lambda *a, **kw: {"seconds": 30, "beats": []})
    monkeypatch.setattr(stages, "vision_audit", lambda *a: True)
    monkeypatch.setattr(stages, "model_for", lambda role: "m")
    monkeypatch.setattr(critic, "vision_model", lambda: "m")

    def refuse(*a: object, **kw: object) -> dict:
        raise gateway.LlmBudgetReached("spent")

    monkeypatch.setattr(critic, "critique", refuse)
    with pytest.raises(gateway.LlmBudgetReached):
        stages.run("c", "C", "f", [])
    run = json.loads((tmp_path / "examples/generated/c/run.json").read_text())
    assert run.get("status") != "ready" and "critic" not in run


def test_max_usd_still_stops_daily(batch: list[str]) -> None:
    assert worker.daily(10, False, max_usd=0.15, skip_render=True) == 0
    assert batch == ["a"]
