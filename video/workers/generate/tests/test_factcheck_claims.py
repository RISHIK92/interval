"""golden-4 (2026-12-01): "Before the next step, predict." and "Two threads withdraw the same
balance at the same moment." were scored as unsupported claims. Only general statements about
how things work are fact-checked; instructions to the viewer and example set-ups are not."""

from typing import Any

import pytest

from interval_generate import stages
from interval_generate.gateway import Decision


class _W:
    title = "Race conditions"
    concept = "race-conditions"
    ledger = None
    results: dict = {}

    def save(self, **kw: Any) -> None:
        self.results.update(kw)


def test_only_general_claims_count(monkeypatch: pytest.MonkeyPatch) -> None:
    claims = [
        {"id": "b#0", "beat": "b", "claim": "Before the next step, predict.", "context": ""},
        {"id": "b#1", "beat": "b", "claim": "Two threads withdraw the same balance at the same moment.", "context": ""},
        {"id": "b#2", "beat": "b", "claim": "A race condition happens when the result depends on timing.", "context": ""},
    ]
    monkeypatch.setattr(stages, "_claims", lambda w: claims)
    monkeypatch.setattr(stages, "_state", lambda w, s: {})
    answers = {"b#0": 0.05, "b#1": 0.2, "b#2": 0.95, "general:b#0": 0.02, "general:b#1": 0.1, "general:b#2": 0.97}

    def fake_decide(**kw: Any) -> Decision:
        a: dict[str, dict] = {k: {"type": "noul", "noul": v} for k, v in answers.items() if k in kw["questions"]}
        a["overall"] = {"type": "score", "score": 4.0}
        return Decision(a, 0, 0, 0.0, "m", 0.0)

    monkeypatch.setattr(stages, "decide", fake_decide)
    out = stages.factcheck(_W(), [], "decisions")  # type: ignore[arg-type]
    assert [c["claim"] for c in out["weak_claims"]] == []
    assert out["claims"] == 1 and out["mean_score"] == 0.95 and out["passed"]
    assert out["not_claims"] == 2
