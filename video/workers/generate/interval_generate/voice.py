"""Narration (TTS) behind two ports, so the pipeline never names a vendor (docs/voice.md).

  TtsProvider.synthesize(text, voice, language) -> Synth     text to audio (+ word times when the vendor has them)
  Aligner.transcribe(audio, ext, language)      -> Heard     audio to recognised words with start/end times

A provider that returns word times is used as is. Otherwise an aligner transcribes the audio and
map_words() lays the recognised words onto the narration's words (difflib, interpolating the rest).
Adding a vendor = one adapter class + one register_provider() line; nothing else changes.

Cache: audio and per-word times are stored by sha256(provider, voice, language, text) under
state/tts-cache, so re-runs, and other videos that reuse a line, cost nothing.
"""
from __future__ import annotations

import base64
import difflib
import hashlib
import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Protocol

import httpx

from .gateway import load_env_var

Word = tuple[str, float, float]  # (word, start_s, end_s) from the start of the audio


class VoiceError(RuntimeError):
    pass


@dataclass
class Synth:
    audio_bytes: bytes
    ext: str  # "mp3", "wav"
    words: list[Word] | None  # None: the vendor gives no word times, an Aligner fills them
    characters: int
    cost_usd: float
    seconds: float | None = None  # audio length when the vendor says it


@dataclass
class Heard:
    words: list[Word]
    seconds: float  # audio length
    cost_usd: float = 0.0


class TtsProvider(Protocol):
    name: str

    def default_voice(self, language: str) -> str: ...
    def synthesize(self, text: str, voice: str, language: str) -> Synth: ...


class Aligner(Protocol):
    name: str

    def transcribe(self, audio: bytes, ext: str, language: str) -> Heard: ...


# ---- registry: a vendor is one class + one line here ---------------------------------------------------
PROVIDERS: dict[str, Callable[[], TtsProvider]] = {}
ALIGNERS: dict[str, Callable[[], Aligner]] = {}


def register_provider(name: str, factory: Callable[[], TtsProvider]) -> None:
    PROVIDERS[name] = factory


def register_aligner(name: str, factory: Callable[[], Aligner]) -> None:
    ALIGNERS[name] = factory


def provider_name(explicit: str | None = None) -> str:
    """VIDEO_TTS_PROVIDER (environment or the monorepo .env); `none` (the default) means silent videos."""
    return (explicit or load_env_var("VIDEO_TTS_PROVIDER") or "none").strip().lower()


def make_provider(name: str) -> TtsProvider:
    if name not in PROVIDERS:
        raise VoiceError(f"unknown TTS provider {name!r}; registered: {', '.join(sorted(PROVIDERS)) or '(none)'}")
    return PROVIDERS[name]()


def make_aligner(name: str | None = None) -> Aligner:
    name = (name or load_env_var("VIDEO_TTS_ALIGNER") or "deepgram-stt").strip().lower()
    if name not in ALIGNERS:
        raise VoiceError(f"unknown aligner {name!r}; registered: {', '.join(sorted(ALIGNERS))}")
    return ALIGNERS[name]()


# ---- word alignment (provider-agnostic) ------------------------------------------------------------------
def _norm(w: str) -> str:
    return re.sub(r"[\W_]+", "", w.lower())


def _weight(w: str) -> float:
    return float(max(1, len(_norm(w)))) + (2.0 if re.search(r"[,;:—-]$", w) else 0.0)


def map_words(target: list[str], heard: list[Word], duration: float) -> list[tuple[float, float]]:
    """(start, end) for every narration word, from what the recogniser heard.

    Words found by difflib in the same order take the heard times (a 1:1 substitution inside a
    mismatching run counts as heard too: recognisers misspell, they rarely drop). The others are
    interpolated across the gap between their neighbours by character weight. The result is monotonic
    (start >= previous end, end >= start) and inside [0, duration]; leading and trailing unmatched
    words stretch to the start and end of the audio, so the words cover it.
    """
    n = len(target)
    if n == 0:
        return []
    duration = max(duration, max((e for _, _, e in heard), default=0.0))
    sm = difflib.SequenceMatcher(None, [_norm(w) for w in target], [_norm(h[0]) for h in heard], autojunk=False)
    fixed: dict[int, tuple[float, float]] = {}
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal" or (tag == "replace" and i2 - i1 == j2 - j1):
            for k in range(i2 - i1):
                fixed[i1 + k] = (heard[j1 + k][1], heard[j1 + k][2])
    out: list[tuple[float, float]] = [(0.0, 0.0)] * n
    i = 0
    while i < n:
        if i in fixed:
            out[i] = fixed[i]
            i += 1
            continue
        j = i
        while j < n and j not in fixed:
            j += 1
        lo = out[i - 1][1] if i > 0 else 0.0
        hi = fixed[j][0] if j < n else duration
        hi = max(hi, lo)
        ws = [_weight(target[k]) for k in range(i, j)]
        tot, acc = sum(ws), 0.0
        for k in range(i, j):
            s = lo + (hi - lo) * acc / tot
            acc += ws[k - i]
            out[k] = (s, lo + (hi - lo) * acc / tot)
        i = j
    res: list[tuple[float, float]] = []
    prev = 0.0
    for s, e in out:  # monotonic, inside the audio
        s = min(max(s, prev), duration)
        e = min(max(e, s), duration)
        res.append((round(s, 4), round(e, 4)))
        prev = e
    return res


# ---- spoken form ---------------------------------------------------------------------------------------------
# What the voice is given, not what the screen shows: the engine's compact numbers ("50k", "800k ms") were read
# as "fifty k" and "millimeters", and acronyms as words ("JWT" -> "jot"; review of all 26 videos, 2026-12-04).
# Word times still map onto the displayed words: map_words interpolates the 1:n substitutions.
_NUM = r"(\d+(?:\.\d+)?)"
_SPOKEN: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(\d[kM]?) ?ms\b"), r"\1 milliseconds"),
    (re.compile(r"(\d[kM]?) ?(?:µs|μs)\b"), r"\1 microseconds"),
    (re.compile(r"(?<![\d.])(\d{1,3}(?:\.\d+)?[kM]?) ?s\b"), r"\1 seconds"),  # not "the 1990s"
    (re.compile(_NUM + r"k\b"), r"\1 thousand"),
    (re.compile(_NUM + r"M\b"), r"\1 million"),
    (re.compile(r"\bbase64url\b"), "base64 URL"),
    (re.compile(r"\b(JWT|JWS|JWE|JWK|DLQ)(s?)\b"), lambda m: " ".join(m.group(1)) + m.group(2)),
    # a host name: "dashboard.example" was read as "dashboard. Example"
    (re.compile(r"\b[a-z][a-z0-9-]+(?:\.[a-z][a-z0-9-]+)+\b"), lambda m: m.group(0).replace(".", " dot ")),
]


def spoken(text: str) -> str:
    for pat, rep in _SPOKEN:
        text = pat.sub(rep, text)
    return text


# ---- cache -------------------------------------------------------------------------------------------------
def cache_key(provider: str, voice: str, language: str, text: str) -> str:
    return hashlib.sha256("\x00".join([provider, voice, language, text]).encode()).hexdigest()


@dataclass
class Line:
    """One voiced narration line (a beat). times are relative to the line's own audio."""

    key: str
    audio_path: str
    ext: str
    seconds: float
    times: list[tuple[float, float]]
    characters: int
    tts_cost_usd: float  # what producing this line cost (original cost, also on a cache hit)
    stt_cost_usd: float
    stt_seconds: float
    timing_source: str  # "provider" or the aligner's name
    cached: bool = False

    @property
    def cost_usd(self) -> float:
        return self.tts_cost_usd + self.stt_cost_usd


def speak_line(tts: TtsProvider, aligner: Aligner | None, text: str, words: list[str], voice: str, language: str, cache_dir: Path) -> Line:
    if language.split("-")[0] == "en":
        text = spoken(text)
    key = cache_key(tts.name, voice, language, text)
    meta_p = cache_dir / f"{key}.json"
    if meta_p.exists():
        m = json.loads(meta_p.read_text())
        audio = cache_dir / f"{key}.{m['ext']}"
        if audio.exists() and len(m["times"]) == len(words):
            return Line(key, str(audio), m["ext"], m["seconds"], [tuple(t) for t in m["times"]], m["characters"], m["tts_cost_usd"], m["stt_cost_usd"], m["stt_seconds"], m["timing_source"], True)
    syn = tts.synthesize(text, voice, language)
    stt_cost, stt_secs = 0.0, 0.0
    if syn.words is not None:
        heard, seconds, source = syn.words, syn.seconds or max((e for _, _, e in syn.words), default=0.0), "provider"
    else:
        if aligner is None:
            raise VoiceError(f"{tts.name} returns no word times and no aligner is configured")
        h = aligner.transcribe(syn.audio_bytes, syn.ext, language)
        heard, seconds, source, stt_cost, stt_secs = h.words, h.seconds, aligner.name, h.cost_usd, h.seconds
    times = map_words(words, heard, seconds)
    cache_dir.mkdir(parents=True, exist_ok=True)
    audio = cache_dir / f"{key}.{syn.ext}"
    audio.write_bytes(syn.audio_bytes)
    meta = {"provider": tts.name, "voice": voice, "language": language, "ext": syn.ext, "seconds": seconds, "times": times, "characters": syn.characters, "tts_cost_usd": syn.cost_usd, "stt_cost_usd": stt_cost, "stt_seconds": stt_secs, "timing_source": source}
    meta_p.write_text(json.dumps(meta))
    return Line(key, str(audio), syn.ext, seconds, times, syn.characters, syn.cost_usd, stt_cost, stt_secs, source, False)


# ---- Deepgram (TTS Aura-2, STT nova-3) ------------------------------------------------------------------------
DG = "https://api.deepgram.com/v1"
DG_TTS_USD_PER_CHAR = 0.030 / 1000  # Aura-2 pay-as-you-go, deepgram.com/pricing (2026-11-30)
DG_STT_USD_PER_SEC = 0.0043 / 60  # nova-3 monolingual pre-recorded pay-as-you-go, same page


def _dg_key() -> str:
    k = load_env_var("DEEPGRAM_API_KEY")
    if not k:
        raise VoiceError("DEEPGRAM_API_KEY is not set")
    return k


_DG_MODELS: dict[str, list[str]] = {}


def deepgram_tts_models() -> list[str]:
    """Canonical TTS model ids from GET /v1/models (free); fetched once per process."""
    if "tts" not in _DG_MODELS:
        r = httpx.get(f"{DG}/models", headers={"authorization": f"Token {_dg_key()}"}, timeout=30)
        r.raise_for_status()
        _DG_MODELS["tts"] = [m["canonical_name"] for m in r.json().get("tts", [])]
    return _DG_MODELS["tts"]


def deepgram_model_id(value: str, language: str = "en", known: list[str] | None = None) -> str:
    """A full id (`aura-2-orion-en`) is kept; a bare voice name (`orion`) becomes `aura-2-<name>-<lang>`.
    When `known` (the live model list) is given an id outside it is an error naming close matches,
    never a guess."""
    v = value.strip().lower()
    mid = v if v.startswith("aura") else f"aura-2-{v}-{language.split('-')[0].lower()}"
    if known is not None and mid not in known:
        close = [m for m in known if v.split("-")[-1] in m or (v.startswith("aura") is False and v[:3] in m)][:6]
        raise VoiceError(f"{mid!r} is not a Deepgram TTS model (set DEEPGRAM_VOICE_MODEL to one of the ids from GET /v1/models" + (f", e.g. {', '.join(close)}" if close else "") + ")")
    return mid


class DeepgramTts:
    """Deepgram Aura-2: POST /v1/speak?model=<id>&encoding=mp3, JSON {"text"}; the body is the audio. No word times."""

    name = "deepgram"
    max_chars = 2000  # Aura-2's request limit

    def default_voice(self, language: str) -> str:
        v = load_env_var("DEEPGRAM_VOICE_MODEL")
        if not v:
            raise VoiceError("DEEPGRAM_VOICE_MODEL is not set")
        return deepgram_model_id(v, language, deepgram_tts_models())

    def synthesize(self, text: str, voice: str, language: str) -> Synth:
        if len(text) > self.max_chars:
            raise VoiceError(f"narration of {len(text)} characters exceeds Deepgram's {self.max_chars} per request")
        r = httpx.post(f"{DG}/speak", params={"model": voice, "encoding": "mp3"}, json={"text": text}, headers={"authorization": f"Token {_dg_key()}"}, timeout=120)
        r.raise_for_status()
        return Synth(r.content, "mp3", None, len(text), len(text) * DG_TTS_USD_PER_CHAR)


class DeepgramStt:
    """Aligner: Deepgram pre-recorded speech-to-text (nova-3), words with start/end, on the synthesized audio."""

    name = "deepgram-stt"
    model = "nova-3"

    def transcribe(self, audio: bytes, ext: str, language: str) -> Heard:
        ctype = {"mp3": "audio/mpeg", "wav": "audio/wav"}.get(ext, "application/octet-stream")
        r = httpx.post(f"{DG}/listen", params={"model": self.model, "language": language.split("-")[0], "smart_format": "true", "punctuate": "true"}, content=audio, headers={"authorization": f"Token {_dg_key()}", "content-type": ctype}, timeout=120)
        r.raise_for_status()
        j = r.json()
        alt = j["results"]["channels"][0]["alternatives"][0]
        words = [(w.get("punctuated_word") or w["word"], float(w["start"]), float(w["end"])) for w in alt.get("words", [])]
        secs = float(j["metadata"]["duration"])
        return Heard(words, secs, secs * DG_STT_USD_PER_SEC)


# ---- Sarvam: SKELETON, kept for Indic languages; untested (no key here), request shape unverified -----------------
class SarvamTts:
    """Sarvam Bulbul: POST https://api.sarvam.ai/text-to-speech, header `api-subscription-key`, JSON {text,
    target_language_code, speaker, model}, response {"audios": [base64 wav]}. INR 3.00 per 1k characters (Bulbul V3,
    sarvam.ai/api-pricing, 2026-11-30). No word times: the aligner fills them (check it supports the language)."""

    name = "sarvam"
    usd_per_char = (3.0 / 1000) / 85  # at an ASSUMED 85 INR/USD

    def default_voice(self, language: str) -> str:
        return load_env_var("SARVAM_VOICE") or "anushka"

    def synthesize(self, text: str, voice: str, language: str) -> Synth:
        key = load_env_var("SARVAM_API_KEY")
        if not key:
            raise VoiceError("SARVAM_API_KEY is not set")
        code = language if "-" in language else {"en": "en-IN", "hi": "hi-IN"}.get(language, f"{language}-IN")
        r = httpx.post("https://api.sarvam.ai/text-to-speech", json={"text": text, "target_language_code": code, "speaker": voice, "model": "bulbul:v2"}, headers={"api-subscription-key": key}, timeout=60)
        r.raise_for_status()
        return Synth(base64.b64decode(r.json()["audios"][0]), "wav", None, len(text), len(text) * self.usd_per_char)


register_provider("deepgram", DeepgramTts)
register_provider("sarvam", SarvamTts)
register_aligner("deepgram-stt", DeepgramStt)
