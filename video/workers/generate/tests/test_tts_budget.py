"""Owner, 2026-12-01: voice may spend up to $50 in total. VIDEO_TTS_MAX_USD caps the sum of every
voicing ever paid (re-voicing a changed video adds to it); VIDEO_TTS_MAX_VIDEOS still caps the
count when set. Neither set: no voicing (fails closed)."""

import sqlite3
from pathlib import Path

import pytest

from interval_generate import voicing, worker


@pytest.fixture()
def db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    conn = sqlite3.connect(tmp_path / "s.db")
    conn.row_factory = sqlite3.Row
    monkeypatch.setattr(worker, "state", lambda: conn)
    for k in ("VIDEO_TTS_MAX_USD", "VIDEO_TTS_MAX_VIDEOS"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("INTERVAL_ENV_FILE", str(tmp_path / "none.env"))


def _voice(concept: str, cost: float) -> None:
    voicing.record(concept, "h", {"provider": "deepgram", "voice": "v", "language": "en", "characters": 1, "audio_seconds": 1, "cost_usd": cost, "stt_seconds": 1})


def test_the_dollar_cap_counts_every_paid_voicing(db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_TTS_MAX_USD", "0.10")
    _voice("a", 0.04)
    _voice("a", 0.04)  # re-voiced after a change: paid again
    assert voicing.spent_usd() == pytest.approx(0.08)
    assert voicing.quota_state("b")["allowed"]
    _voice("b", 0.04)
    assert not voicing.quota_state("c")["allowed"]  # 0.12 >= 0.10


def test_nothing_set_means_no_voicing(db: None) -> None:
    assert not voicing.quota_state("a")["allowed"]


def test_the_video_count_still_caps_when_set(db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_TTS_MAX_USD", "50")
    monkeypatch.setenv("VIDEO_TTS_MAX_VIDEOS", "1")
    _voice("a", 0.04)
    assert not voicing.quota_state("b")["allowed"]
