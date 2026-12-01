"""Voicing one video: per-beat lines (voice.py), the Timing core renders from, and the quota.

The quota lives in the SQLite state store (tts_voiced, one row per concept; tts_spend, every paid voicing): VIDEO_TTS_MAX_USD caps total spend, VIDEO_TTS_MAX_VIDEOS
caps how many distinct videos get voiced. A concept already in the table is never counted twice, so
re-voicing it with unchanged text (all lines cached) costs nothing and does not count. Unset or invalid
means 0: voicing fails closed, because it spends money.
"""
from __future__ import annotations

import fcntl
import hashlib
import json
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

from . import voice, worker
from .gateway import load_env_var

# Mirror packages/video-core estimateTiming / timingFromWords.
MIN_BEAT, BEAT_GAP, PREDICT_EXTRA = 3.0, 0.25, 4.0


def _cap(name: str, kind: type) -> float | int | None:
    raw = load_env_var(name)
    if not raw:
        return None
    try:
        return max(0, kind(raw))
    except ValueError:
        return 0  # a malformed cap allows nothing


def max_videos() -> int:
    v = _cap("VIDEO_TTS_MAX_VIDEOS", int)
    return int(v) if v is not None else 0


def spent_usd(st: Any = None) -> float:
    """Every voicing ever paid for (owner, 2026-12-01: voice may spend up to $50 in total)."""
    st = st or worker.state()
    _table(st)
    return float(st.execute("select coalesce(sum(cost_usd), 0) from tts_spend").fetchone()[0])


def _table(st) -> None:
    st.execute("""create table if not exists tts_voiced (concept text primary key, text_hash text not null, provider text,
      voice text, language text, characters int, audio_seconds real, cost_usd real, stt_seconds real, ts text)""")
    # Append-only: tts_voiced keeps one row per concept (a re-voice replaces it), so spend is summed here.
    if st.execute("select 1 from sqlite_master where name='tts_spend'").fetchone() is None:
        st.execute("create table tts_spend (concept text not null, cost_usd real not null, ts text)")
        st.execute("insert into tts_spend select concept, cost_usd, ts from tts_voiced where cost_usd > 0")  # spend before this table
    st.commit()  # no transaction left open: another connection would wait on its lock


@contextmanager
def quota_lock() -> Iterator[None]:
    worker.STATE_DIR.mkdir(exist_ok=True)
    with open(worker.STATE_DIR / "tts.lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def quota_state(concept: str) -> dict:
    """{voiced: n, max: n, counted: this concept already counts, allowed: it may be voiced}."""
    st = worker.state()
    _table(st)
    n = st.execute("select count(*) from tts_voiced").fetchone()[0]
    counted = st.execute("select 1 from tts_voiced where concept=?", (concept,)).fetchone() is not None
    usd_cap, count_cap = _cap("VIDEO_TTS_MAX_USD", float), _cap("VIDEO_TTS_MAX_VIDEOS", int)
    spent = spent_usd(st)
    allowed = (usd_cap is not None or count_cap is not None)  # neither set: no voicing (fails closed)
    if usd_cap is not None:
        allowed = allowed and spent < usd_cap
    if count_cap is not None:
        allowed = allowed and (counted or n < count_cap)
    return {"voiced": n, "max": count_cap, "spent_usd": round(spent, 4), "max_usd": usd_cap, "counted": counted, "allowed": allowed}


def record(concept: str, text_hash: str, v: dict) -> None:
    st = worker.state()
    _table(st)
    ts = worker.now().isoformat()
    st.execute("insert or replace into tts_voiced values(?,?,?,?,?,?,?,?,?,?)", (concept, text_hash, v["provider"], v["voice"], v["language"], v["characters"], v["audio_seconds"], v["cost_usd"], v["stt_seconds"], ts))
    if v["cost_usd"] > 0:
        st.execute("insert into tts_spend values(?,?,?)", (concept, v["cost_usd"], ts))
    st.commit()


def voiced_hash(concept: str) -> str | None:
    st = worker.state()
    _table(st)
    r = st.execute("select text_hash from tts_voiced where concept=?", (concept,)).fetchone()
    return r[0] if r else None


def beats_hash(beats: list[dict], provider: str, voice_id: str, language: str) -> str:
    return hashlib.sha256(json.dumps([provider, voice_id, language, [b["narration"] for b in beats]]).encode()).hexdigest()


def build_timing(beats: list[dict], lines: list[voice.Line]) -> dict:
    """The core Timing shape: per-beat start/duration, per-word start/end in seconds from the video start.
    A beat lasts its audio (at least MIN_BEAT; predict beats get PREDICT_EXTRA of think time), then BEAT_GAP."""
    t, out = 0.0, []
    for i, (b, ln) in enumerate(zip(beats, lines)):
        last = max([ln.seconds, *(e for _, e in ln.times)])
        dur = max(MIN_BEAT, last) + (PREDICT_EXTRA if b["kind"] == "predict" else 0.0)
        out.append({"id": b["id"], "start": round(t, 4), "duration": round(dur, 4), "words": [{"start": round(t + s, 4), "end": round(t + e, 4)} for s, e in ln.times]})
        t += dur + (BEAT_GAP if i < len(beats) - 1 else 0.0)
    return {"total": round(t, 4), "beats": out}


def voice_beats(beats: list[dict], tts: voice.TtsProvider, aligner: voice.Aligner | None, language: str, cache_dir: Path, voice_id: str | None = None) -> tuple[list[voice.Line], str]:
    vid = voice_id or tts.default_voice(language)
    return [voice.speak_line(tts, aligner, b["narration"], b["wordList"], vid, language, cache_dir) for b in beats], vid


@dataclass
class Totals:
    characters: int
    audio_seconds: float
    tts_cost_usd: float
    stt_cost_usd: float
    stt_seconds: float
    spent_now_usd: float


def totals(lines: list[voice.Line]) -> Totals:
    return Totals(sum(x.characters for x in lines), sum(x.seconds for x in lines), sum(x.tts_cost_usd for x in lines), sum(x.stt_cost_usd for x in lines),
                  sum(x.stt_seconds for x in lines), sum(x.cost_usd for x in lines if not x.cached))
