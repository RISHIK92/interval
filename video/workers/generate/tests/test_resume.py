"""Owner, 2026-12-01: jwt's draft was stopped by a since-fixed validator bug. --resume finishes
an existing draft (no plan, no new draft) with the sources it was grounded in."""

from typing import Any

import pytest

from interval_generate import stages


def test_resume_skips_plan_and_draft(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []
    monkeypatch.setattr(stages, "plan", lambda *a, **k: calls.append("plan") or {})
    monkeypatch.setattr(stages, "draft", lambda *a, **k: calls.append("draft") or {})
    monkeypatch.setattr(stages, "validate", lambda w, s: calls.append("validate") or [{"path": "x", "message": "stop here"}])
    monkeypatch.setattr(stages, "qa", lambda w: {"ok": True, "issues": []})
    monkeypatch.setattr(stages, "repair", lambda w, base, issues, stage, left: left.__setitem__(0, left[0] - 1))
    monkeypatch.setattr(stages, "manifest", lambda w: {"status": "failed"})
    monkeypatch.setattr(stages.Work, "save", lambda self, **kw: None)
    monkeypatch.setattr(stages.prompts, "draft_messages", lambda *a, **k: [])
    monkeypatch.setattr(stages, "normalize_spec", lambda spec: (calls.append("normalize") or spec, []))
    monkeypatch.setattr(stages.Work, "spec", lambda self: {})
    stages.run("jwt", "JWT", "security", [], resume=True, max_draft_calls=1)
    assert "plan" not in calls and "draft" not in calls and calls[:2] == ["normalize", "validate"]
