"""Voice backfill (2026-12-01): re-rendering rebuilt the manifest from the checks and dropped
the owner's approvals; dns-resolution and idempotency-keys went back to needs_review."""

import json
from pathlib import Path

import pytest

from interval_generate import stages


def test_an_owner_decision_survives_a_rebuilt_manifest(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(stages, "REPO", tmp_path)
    root = tmp_path / "examples/generated/idempotency-keys"
    root.mkdir(parents=True)
    review = {"decision": "approved", "by": "owner", "note": "true in context", "at": "t", "was": {"status": "needs_review", "reasons": ["factcheck"]}}
    (root / "manifest.json").write_text(json.dumps({"status": "ready", "review": review}))
    w = stages.Work.__new__(stages.Work)
    w.concept, w.title, w.family, w.root = "idempotency-keys", "Idempotency keys", "apis", root
    from interval_generate.gateway import Ledger
    w.ledger = Ledger(root / "ledger.jsonl")
    w.layout_unsolved = []
    w.results = {"status": "needs_review", "status_reasons": ["factcheck (decisions) mean 0.935, 1 weak claim(s)"], "factcheck": {"passed": False, "weak_claims": [{}], "mean_score": 0.9, "threshold": 0.8, "mode": "decisions"}}
    monkeypatch.setattr(stages.Work, "spec_path", property(lambda self: root / "spec.json"))
    monkeypatch.setattr(stages.Work, "save", lambda self, **kw: self.results.update(kw))
    m = stages.manifest(w)
    assert m["review"] == review
    assert m["status"] == "ready"  # the owner approved what the checks flagged
