"""TTS behind one interface. Cached by sha256(text, voice, language).

StubTts needs no key: it writes no audio and keeps the estimated timing (2.7 words/s, as
packages/core estimateTiming). DeepgramTts and SarvamTts are UNTESTED skeletons: no keys exist
in this environment, request shapes follow each provider's public docs from memory and must be
verified against a real key before use.
"""
from __future__ import annotations

import base64
import hashlib
import os
from dataclasses import dataclass
from pathlib import Path

import httpx

WORDS_PER_SECOND = 2.7


def cache_key(text: str, voice: str, language: str) -> str:
    return hashlib.sha256(f"{voice}\x00{language}\x00{text}".encode()).hexdigest()


@dataclass
class Speech:
    key: str
    characters: int
    seconds: float  # estimated for the stub, measured/returned by a real provider
    audio_path: str | None
    cost_usd: float
    cached: bool


class Tts:
    name = "base"
    voice = ""
    usd_per_char = 0.0

    def synth_bytes(self, text: str, language: str) -> tuple[bytes, str]:  # (audio, extension)
        raise NotImplementedError

    def speak(self, text: str, language: str, cache_dir: Path) -> Speech:
        key = cache_key(text, self.voice, language)
        chars = len(text)
        est = max(3.0, len(text.split()) / WORDS_PER_SECOND)
        for f in cache_dir.glob(f"{key}.*"):
            return Speech(key, chars, est, str(f), 0.0, True)
        data, ext = self.synth_bytes(text, language)
        cache_dir.mkdir(parents=True, exist_ok=True)
        p = cache_dir / f"{key}.{ext}"
        p.write_bytes(data)
        return Speech(key, chars, est, str(p), chars * self.usd_per_char, False)


class StubTts(Tts):
    name = "stub"
    voice = "none"

    def speak(self, text: str, language: str, cache_dir: Path) -> Speech:
        # Writes nothing; timing stays estimated.
        return Speech(cache_key(text, self.voice, language), len(text), max(3.0, len(text.split()) / WORDS_PER_SECOND), None, 0.0, False)


class DeepgramTts(Tts):
    """UNTESTED skeleton. Deepgram Aura: POST /v1/speak?model=<voice>, `Authorization: Token <key>`,
    JSON {"text": ...}, response body is the audio. US$0.030 per 1k characters for Aura-2 (US$0.015 Aura-1), pay-as-you-go, read from deepgram.com/pricing on 2026-11-30; the request shape is unverified."""

    name = "deepgram"
    usd_per_char = 0.030 / 1000

    def __init__(self, voice: str = "aura-2-thalia-en") -> None:
        self.voice = voice

    def synth_bytes(self, text: str, language: str) -> tuple[bytes, str]:
        key = os.environ["DEEPGRAM_API_KEY"]
        r = httpx.post(f"https://api.deepgram.com/v1/speak?model={self.voice}&encoding=mp3", json={"text": text}, headers={"authorization": f"Token {key}"}, timeout=60)
        r.raise_for_status()
        return r.content, "mp3"


class SarvamTts(Tts):
    """UNTESTED skeleton. Sarvam Bulbul: POST https://api.sarvam.ai/text-to-speech,
    header `api-subscription-key`, JSON {text, target_language_code (e.g. hi-IN), speaker, model},
    response JSON {"audios": [base64 wav]}. INR 3.00 per 1k characters for Bulbul V3 (V4 Flash INR 2.00), pay-as-you-go, read from sarvam.ai/api-pricing on 2026-11-30; request shape and model id unverified."""

    name = "sarvam"
    usd_per_char = (3.0 / 1000) / 85  # INR 3.00/1k chars at an ASSUMED 85 INR/USD

    def __init__(self, voice: str = "anushka") -> None:
        self.voice = voice

    def synth_bytes(self, text: str, language: str) -> tuple[bytes, str]:
        key = os.environ["SARVAM_API_KEY"]
        code = language if "-" in language else {"en": "en-IN", "hi": "hi-IN"}.get(language, f"{language}-IN")
        r = httpx.post("https://api.sarvam.ai/text-to-speech", json={"text": text, "target_language_code": code, "speaker": self.voice, "model": "bulbul:v2"}, headers={"api-subscription-key": key}, timeout=60)
        r.raise_for_status()
        return base64.b64decode(r.json()["audios"][0]), "wav"


def provider(name: str | None = None) -> Tts:
    name = name or os.environ.get("TTS_PROVIDER")
    if name == "deepgram" and os.environ.get("DEEPGRAM_API_KEY"):
        return DeepgramTts()
    if name == "sarvam" and os.environ.get("SARVAM_API_KEY"):
        return SarvamTts()
    return StubTts()
