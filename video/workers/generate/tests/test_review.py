"""needs_review videos wait for the owner (Q-P4.5-03 / ADR-0062): approve makes one ready with
who and why recorded; reject records the reason and leaves it unpublished."""

import json
from pathlib import Path

import pytest

from interval_generate import worker


def _video(root: Path, status: str) -> Path:
    d = root / "examples/generated/dns-resolution"
    d.mkdir(parents=True)
    (d / "manifest.json").write_text(json.dumps({"concept": "dns-resolution", "status": status, "status_reasons": ["factcheck: 1 weak claim"]}))
    return d


def test_approve_makes_a_needs_review_video_ready_and_records_why(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    d = _video(tmp_path, "needs_review")
    monkeypatch.setattr(worker, "REPO", tmp_path)
    assert worker.review_decide("dns-resolution", approve=True, note="checked the claim") == 0
    m = json.loads((d / "manifest.json").read_text())
    assert m["status"] == "ready"
    assert m["review"]["decision"] == "approved" and m["review"]["note"] == "checked the claim"
    assert m["review"]["was"] == {"status": "needs_review", "reasons": ["factcheck: 1 weak claim"]}


def test_reject_keeps_it_unpublished(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    d = _video(tmp_path, "needs_review")
    monkeypatch.setattr(worker, "REPO", tmp_path)
    assert worker.review_decide("dns-resolution", approve=False, note="claim is wrong") == 0
    m = json.loads((d / "manifest.json").read_text())
    assert m["status"] == "rejected" and m["review"]["decision"] == "rejected"


def test_only_needs_review_videos_can_be_decided(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _video(tmp_path, "failed")
    monkeypatch.setattr(worker, "REPO", tmp_path)
    assert worker.review_decide("dns-resolution", approve=True, note="x") != 0
