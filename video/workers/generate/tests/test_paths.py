"""Voice backfill (2026-12-01): horizontal-scaling's run.json held an absolute clip path into the
deleted interval-video folder, render crashed, and the crash stopped the whole batch."""

from pathlib import Path
from typing import Any

import pytest

from interval_generate import stages, worker


def test_a_moved_file_is_found_next_to_the_video(tmp_path: Path) -> None:
    root = tmp_path / "examples/generated/horizontal-scaling"
    (root / "assets").mkdir(parents=True)
    (root / "assets/queueing.clip.json").write_text("{}")
    w = type("W", (), {"root": root})()
    old = "/Users/someone/interval-video/examples/generated/horizontal-scaling/assets/queueing.clip.json"
    assert stages.resolve_path(w, old) == root / "assets/queueing.clip.json"
    assert stages.resolve_path(w, "assets/queueing.clip.json") == root / "assets/queueing.clip.json"


def test_one_failing_video_does_not_stop_the_backfill(monkeypatch: pytest.MonkeyPatch) -> None:
    done: list[str] = []

    class W:
        def __init__(self, slug: str) -> None:
            self.slug = slug
            self.spec_path = Path(__file__)  # exists
            self.results: dict = {}

    def voice_stage(w: Any, language: str = "en") -> dict:
        if w.slug == "bad":
            raise FileNotFoundError("clip")
        done.append(w.slug)
        return {"spent_now_usd": 0.0, "text_hash": "h", "provider": "p", "voice": "v", "characters": 1, "audio_seconds": 1, "stt_seconds": 1, "cost_usd": 0}

    from interval_generate import voice
    monkeypatch.setattr(voice, "provider_name", lambda *a: "deepgram")
    monkeypatch.setattr(stages, "Work", W)
    monkeypatch.setattr(stages, "voice_stage", voice_stage)
    monkeypatch.setattr(stages, "render", lambda w: {})
    monkeypatch.setattr(stages, "manifest", lambda w: {})
    monkeypatch.setattr(worker, "state", lambda: type("S", (), {"execute": lambda *a: None, "commit": lambda *a: None})())
    rc = worker.voice_existing(["a", "bad", "c"], None, "en", False)
    assert done == ["a", "c"] and rc != 0  # the failure is reported in the exit code
