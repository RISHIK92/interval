"""golden-2 (2026-12-01): repair rounds for rights, claims and diagram meaning made one
repair and one validation retry, then reverted, so real fixes (distributed-tracing's
diagram) never landed. And the fact-check judged sentences alone: tls-handshake's
"No common parameters can be negotiated." only makes sense after the sentence before it."""

from typing import Any

import pytest

from interval_generate import stages


class FakeWork:
    pass


def test_repair_keeps_going_through_validation_and_qa_until_clean(monkeypatch: pytest.MonkeyPatch) -> None:
    script = iter([
        [{"path": "x", "message": "schema"}],  # validate after repair 1
        [],  # validate after repair 2
        [],  # validate after repair 3
    ])
    qa_results = iter([{"ok": False, "issues": [{"kind": "overlap"}]}, {"ok": True, "issues": []}])
    calls: list[str] = []

    def fake_repair(w: Any, base: Any, issues: Any, stage: str, left: list[int]) -> dict:
        left[0] -= 1
        calls.append(issues[0]["message"])
        return {}

    monkeypatch.setattr(stages, "repair", fake_repair)
    monkeypatch.setattr(stages, "validate", lambda w, s: next(script))
    monkeypatch.setattr(stages, "qa", lambda w: next(qa_results))
    monkeypatch.setattr(stages, "qa_issues", lambda w, qr: [{"path": "qa", "message": "move it"}])
    left = stages.repair_until_clean(FakeWork(), [], [{"path": "b", "message": "redraw"}], "repair-diagram", [], calls=4)
    assert left == []
    assert calls == ["redraw", "schema", "move it"]


def test_repair_stops_at_its_budget_and_returns_what_is_left(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_repair(w: Any, base: Any, issues: Any, stage: str, left: list[int]) -> dict:
        left[0] -= 1
        return {}

    monkeypatch.setattr(stages, "repair", fake_repair)
    monkeypatch.setattr(stages, "validate", lambda w, s: [{"path": "x", "message": "still broken"}])
    left = stages.repair_until_clean(FakeWork(), [], [{"path": "b", "message": "redraw"}], "repair-diagram", [], calls=2)
    assert left == [{"path": "x", "message": "still broken"}]


def test_claims_carry_the_sentence_before_them_as_context() -> None:
    spec = {"scenarios": [], "beats": [{"id": "fail", "narration": "If the client and server share no cipher suite, the handshake fails. No common parameters can be negotiated."}]}
    cs = stages.claim_sentences(spec)
    assert cs[1]["claim"] == "No common parameters can be negotiated."
    assert cs[1]["context"] == "If the client and server share no cipher suite, the handshake fails."
    assert cs[0]["context"] == ""
