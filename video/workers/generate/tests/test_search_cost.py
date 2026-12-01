"""Owner, 2026-12-01: ~60 golden videos cost ~$0.47, 76% of it Sonar searches for weak claims
($0.005 each, uncached, so re-runs paid again). Searches are cached; weak claims are first
rewritten (free, Azure), then looked up on Wikipedia (free), and only then at most one paid search."""

from pathlib import Path
from typing import Any

import pytest

from interval_generate import sources as S
from interval_generate import stages


def test_a_repeated_claim_search_is_served_from_cache(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(S, "CACHE_DIR", tmp_path)
    calls = []

    def live(ledger: Any, concept: str, claim: str) -> tuple[list[dict], dict]:
        calls.append(claim)
        return [{"title": "t", "url": "https://x.org", "passages": ["p"]}], {"cost_usd": 0.005, "supported": True}

    monkeypatch.setattr(S, "_claim_search_live", live)
    first = S.claim_search(None, "TLS", "a claim")
    again = S.claim_search(None, "TLS", "a claim")
    assert calls == ["a claim"]
    assert again[0] == first[0] and again[1]["cost_usd"] == 0 and again[1]["cached"] is True


def test_a_failed_search_is_not_cached(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(S, "CACHE_DIR", tmp_path)
    calls = []
    monkeypatch.setattr(S, "_claim_search_live", lambda l, c, q: (calls.append(q), ([], {"error": "quota", "cost_usd": 0}))[1])
    S.claim_search(None, "TLS", "a claim")
    S.claim_search(None, "TLS", "a claim")
    assert len(calls) == 2


def test_free_claim_search_keeps_wikipedia_text_that_overlaps_the_claim(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(S, "_wiki_pages", lambda url: ["Transport Layer Security"])
    monkeypatch.setattr(S, "_getjson", lambda url: {"query": {"pages": {"1": {"extract": (
        "TLS is a cryptographic protocol.\n\nIf the client and server share no common cipher suite, the handshake fails "
        "and the connection is aborted with a handshake_failure alert.\n\nUnrelated history paragraph about SSL versions and Netscape.")}}}})
    got = S.free_claim_search("TLS handshake", "With no common cipher suite the handshake fails.")
    assert len(got) == 1 and got[0]["layer"] == "claim-wikipedia"
    assert any("cipher suite" in p for p in got[0]["passages"])
    assert not any("Netscape" in p for p in got[0]["passages"])


class _W:
    title = "TLS handshake"
    concept = "tls-handshake"
    ledger = None
    results: dict = {}

    def spec(self) -> dict:
        return {"sources": []}

    def save(self, **kw: Any) -> None:
        self.results.update(kw)


def test_weak_claims_are_rewritten_first_and_searches_skipped_when_that_works(monkeypatch: pytest.MonkeyPatch) -> None:
    searched: list[str] = []
    monkeypatch.setattr(stages, "repair_until_clean", lambda *a, **k: [])
    monkeypatch.setattr(stages, "factcheck", lambda w, s, m: {"weak_claims": []})
    monkeypatch.setattr(stages, "_node", lambda *a, **k: {"seconds": 60})
    monkeypatch.setattr(S, "free_claim_search", lambda c, q: searched.append("free") or [])
    monkeypatch.setattr(S, "claim_search", lambda l, c, q: searched.append("paid") or ([], {}))
    w = _W(); w.spec_path = Path("/dev/null")  # type: ignore[attr-defined]
    stages.ground_weak_claims(w, [], [], {"weak_claims": [{"claim": "x", "beat": "b", "score": 0.2}]}, "decisions")  # type: ignore[arg-type]
    assert searched == []


def test_at_most_one_paid_search_after_free_steps_fail(monkeypatch: pytest.MonkeyPatch) -> None:
    searched: list[str] = []
    weak = [{"claim": f"c{i}", "beat": "b", "score": 0.1 * i} for i in range(3)]
    monkeypatch.setattr(stages, "repair_until_clean", lambda *a, **k: [])
    monkeypatch.setattr(stages, "factcheck", lambda w, s, m: {"weak_claims": weak})
    monkeypatch.setattr(stages, "_node", lambda *a, **k: {"seconds": 60})
    monkeypatch.setattr(S, "free_claim_search", lambda c, q: searched.append("free") or [])
    monkeypatch.setattr(S, "claim_search", lambda l, c, q: searched.append(f"paid:{q}") or ([], {}))
    w = _W(); w.spec_path = Path("/dev/null")  # type: ignore[attr-defined]
    stages.ground_weak_claims(w, [], [], {"weak_claims": weak}, "decisions")  # type: ignore[arg-type]
    assert [x for x in searched if x.startswith("paid")] == ["paid:c0"]  # the weakest only


def test_search_off_makes_no_paid_call(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Owner, 2026-12-01: VIDEO_SEARCH_MODEL=none relies on the free layers only.
    monkeypatch.setattr(S, "CACHE_DIR", tmp_path)
    monkeypatch.setenv("SEARCH_MODEL", "none")
    called = []
    monkeypatch.setattr(S, "_claim_search_live", lambda *a: called.append(1) or ([], {}))
    monkeypatch.setattr(S, "_web_search_live", lambda *a: called.append(1) or ([], {}))
    assert S.claim_search(None, "TLS", "x")[0] == [] and S.web_search(None, {"name": "TLS"}, "none")[0] == []
    assert called == []
