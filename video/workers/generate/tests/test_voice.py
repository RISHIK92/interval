"""The narration pipeline with fake providers: the port contract, word alignment, cache, quota, off by default."""
from __future__ import annotations

from pathlib import Path

import pytest

from interval_generate import stages, voice, voicing, worker


class FakeTts:
    name = "fake"

    def __init__(self, words: bool = False) -> None:
        self.calls = 0
        self.with_words = words

    def default_voice(self, language: str) -> str:
        return "v1"

    def synthesize(self, text: str, voice_id: str, language: str) -> voice.Synth:
        self.calls += 1
        ws = text.split()
        words = [(w, i * 0.5, i * 0.5 + 0.4) for i, w in enumerate(ws)] if self.with_words else None
        return voice.Synth(b"AUDIO", "mp3", words, len(text), len(text) * 0.001, seconds=len(ws) * 0.5)


class TextAligner:
    """Hears `heard_text` (set by the test) on every clip."""

    name = "fake-stt"
    heard_text = ""

    def __init__(self) -> None:
        self.calls = 0

    def transcribe(self, audio: bytes, ext: str, language: str) -> voice.Heard:
        self.calls += 1
        ws = self.heard_text.split()
        return voice.Heard([(w, i * 0.5, i * 0.5 + 0.4) for i, w in enumerate(ws)], len(ws) * 0.5, 0.01)


def test_map_words_exact() -> None:
    heard = [("a", 0.0, 0.4), ("b", 0.5, 0.9), ("c", 1.0, 1.4)]
    assert voice.map_words(["a", "b", "c"], heard, 1.5) == [(0.0, 0.4), (0.5, 0.9), (1.0, 1.4)]


def test_map_words_ignores_case_and_punctuation() -> None:
    heard = [("Hello", 0.1, 0.5), ("world", 0.6, 1.0)]
    assert voice.map_words(["hello,", "World."], heard, 1.2) == [(0.1, 0.5), (0.6, 1.0)]


def test_map_words_missing_and_extra_words_are_interpolated_and_monotonic() -> None:
    target = "one two three four five six".split()
    heard = [("one", 0.0, 0.4), ("um", 0.5, 0.6), ("two", 0.7, 1.0), ("four", 2.0, 2.4), ("five", 2.5, 2.9), ("six", 3.0, 3.4)]  # "three" missing, "um" extra
    out = voice.map_words(target, heard, 3.6)
    assert out[0] == (0.0, 0.4) and out[1] == (0.7, 1.0) and out[3] == (2.0, 2.4)
    assert 1.0 <= out[2][0] < out[2][1] <= 2.0  # three sits between two and four
    flat = [t for p in out for t in p]
    assert flat == sorted(flat)


def test_map_words_cover_the_audio_at_both_ends() -> None:
    out = voice.map_words("x a b y".split(), [("a", 1.0, 1.4), ("b", 1.5, 1.9)], 3.0)
    assert out[0][0] == 0.0 and out[-1][1] == 3.0  # unmatched edge words stretch to the audio's start and end
    assert all(0 <= s <= e <= 3.0 for s, e in out)


def test_map_words_nothing_heard_spreads_across_the_audio() -> None:
    out = voice.map_words(["a", "b"], [], 2.0)
    assert out[0][0] == 0.0 and out[-1][1] == 2.0 and out[0][1] <= out[1][0]


def test_provider_word_times_are_used_and_the_aligner_is_not_called(tmp_path: Path) -> None:
    al = TextAligner()
    ln = voice.speak_line(FakeTts(words=True), al, "hi there you", ["hi", "there", "you"], "v1", "en", tmp_path)
    assert al.calls == 0 and ln.timing_source == "provider" and ln.times[1] == (0.5, 0.9)


def test_aligner_fills_missing_word_times(tmp_path: Path) -> None:
    al = TextAligner()
    al.heard_text = "hi you"
    ln = voice.speak_line(FakeTts(), al, "hi there you", ["hi", "there", "you"], "v1", "en", tmp_path)
    assert al.calls == 1 and ln.timing_source == "fake-stt" and ln.stt_cost_usd == 0.01
    assert ln.times[0] == (0.0, 0.4) and ln.times[2] == (0.5, 0.9) and 0.4 <= ln.times[1][0] <= ln.times[1][1] <= 0.5


def test_cache_hit_costs_nothing_and_keys_include_provider_voice_language_text(tmp_path: Path) -> None:
    tts, al = FakeTts(), TextAligner()
    al.heard_text = "a b"
    first = voice.speak_line(tts, al, "a b", ["a", "b"], "v1", "en", tmp_path)
    again = voice.speak_line(tts, al, "a b", ["a", "b"], "v1", "en", tmp_path)
    assert (tts.calls, al.calls) == (1, 1) and again.cached and not first.cached and again.times == first.times
    keys = {voice.cache_key("p", "v", "en", "t"), voice.cache_key("q", "v", "en", "t"), voice.cache_key("p", "w", "en", "t"), voice.cache_key("p", "v", "hi", "t"), voice.cache_key("p", "v", "en", "u")}
    assert len(keys) == 5
    voice.speak_line(tts, al, "a b", ["a", "b"], "v2", "en", tmp_path)
    assert tts.calls == 2


def test_registry_is_open_and_deepgram_ids() -> None:
    voice.register_provider("fake-reg", FakeTts)
    assert voice.make_provider("fake-reg").name == "fake"
    with pytest.raises(voice.VoiceError):
        voice.make_provider("nope")
    assert voice.deepgram_model_id("orion") == "aura-2-orion-en"
    assert voice.deepgram_model_id("aura-2-zeus-en") == "aura-2-zeus-en"
    with pytest.raises(voice.VoiceError):
        voice.deepgram_model_id("dennis", "en", ["aura-2-orion-en"])


def test_provider_defaults_to_none(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.delenv("VIDEO_TTS_PROVIDER", raising=False)
    monkeypatch.setenv("INTERVAL_ENV_FILE", str(tmp_path / "nothing"))
    assert voice.provider_name() == "none"


BEATS = [
    {"id": "a", "kind": "hook", "narration": "one two three", "wordList": ["one", "two", "three"]},
    {"id": "p", "kind": "predict", "narration": "four five", "wordList": ["four", "five"]},
]


def test_timing_has_the_core_shape_gap_and_predict_extra(tmp_path: Path) -> None:
    lines = voicing.voice_beats(BEATS, FakeTts(words=True), None, "en", tmp_path)[0]
    t = voicing.build_timing(BEATS, lines)
    assert t["beats"][0]["start"] == 0 and t["beats"][0]["duration"] == 3.0  # 1.5s of speech, minimum 3
    assert t["beats"][1]["start"] == 3.25  # 0.25 gap, as estimateTiming
    assert t["beats"][1]["duration"] == 8.5  # minimum 3 + 4 predict + 1.5 end hold (last beat)
    assert t["beats"][1]["words"][0]["start"] == 3.25 and len(t["beats"][0]["words"]) == 3
    assert t["total"] == 3.25 + 8.5


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("On your app, 50k users hold a token.", "On your app, 50 thousand users hold a token."),
        ("lookups cost 800k ms, a token 4k ms.", "lookups cost 800 thousand milliseconds, a token 4 thousand milliseconds."),
        ("250k checks of 80 µs is 20k ms per run.", "250 thousand checks of 80 microseconds is 20 thousand milliseconds per run."),
        ("p99 is 1.2s and 2.5M rows; 12 ms.", "p99 is 1.2 seconds and 2.5 million rows; 12 milliseconds."),
        ("It travels as 3 base64url parts.", "It travels as 3 base64 URL parts."),
        ("A JWT, or JWTs, is a JWS payload.", "A J W T, or J W Ts, is a J W S payload."),
        ("the 5s timeout, 30 s later", "the 5 seconds timeout, 30 seconds later"),
        ("keep mskeys, 5km and 3 kids", "keep mskeys, 5km and 3 kids"),
        ("Bad messages go to a DLQ; DLQs fill.", "Bad messages go to a D L Q; D L Qs fill."),
        ("send 3 us a note", "send 3 us a note"),
        ("since the 1990s, 2.5s", "since the 1990s, 2.5 seconds"),
        ("e.g. this, i.e. that. Next.", "e.g. this, i.e. that. Next."),
        ("from dashboard.example to api.example.com.", "from dashboard dot example to api dot example dot com."),
    ],
)
def test_narration_is_sent_to_tts_in_spoken_form(text: str, said: str) -> None:
    assert voice.spoken(text) == said


def test_the_tts_hears_the_spoken_form_and_the_cache_follows_it(tmp_path: Path) -> None:
    heard: list[str] = []

    class Rec(FakeTts):
        def synthesize(self, text: str, voice_id: str, language: str) -> voice.Synth:
            heard.append(text)
            return super().synthesize(text, voice_id, language)

    ln = voice.speak_line(Rec(words=True), None, "costs 4k ms", ["costs", "4k", "ms"], "v1", "en", tmp_path)
    assert heard == ["costs 4 thousand milliseconds"] and len(ln.times) == 3


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    monkeypatch.setattr(worker, "STATE_DIR", tmp_path / "state")
    monkeypatch.setattr(worker, "DB_PATH", tmp_path / "state" / "explainers.db")
    monkeypatch.setenv("INTERVAL_ENV_FILE", str(tmp_path / "nothing"))
    monkeypatch.setattr(stages, "TTS_CACHE", tmp_path / "cache")
    monkeypatch.setattr(stages, "_node", lambda *a, **k: {"beats": BEATS})
    monkeypatch.setitem(voice.PROVIDERS, "fake", FakeTts)
    return tmp_path


def work(tmp_path: Path, name: str) -> stages.Work:
    w = stages.Work(name, root=tmp_path / name)
    w.spec_path.write_text("{}")
    return w


def test_stage_is_off_by_default_and_never_calls_a_provider(env: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VIDEO_TTS_PROVIDER", raising=False)
    monkeypatch.setattr(voice, "make_provider", lambda n: pytest.fail("provider used while off"))
    out = stages.voice_stage(work(env, "c1"))
    assert out["provider"] == "none" and out["cost_usd"] == 0 and not (env / "c1" / "timing.json").exists()


def test_quota_counts_videos_is_idempotent_and_refuses_beyond_the_cap(env: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setenv("VIDEO_TTS_PROVIDER", "fake")
    monkeypatch.setenv("VIDEO_TTS_MAX_VIDEOS", "1")
    monkeypatch.setattr(voice, "make_aligner", lambda n=None: TextAligner())
    TextAligner.heard_text = "one two three"
    first = stages.voice_stage(work(env, "c1"))
    assert first["provider"] == "fake" and (env / "c1" / "timing.json").exists() and first["spent_now_usd"] > 0
    again = stages.voice_stage(work(env, "c1"))  # unchanged text: free, not counted twice
    assert again["provider"] == "fake" and again["spent_now_usd"] == 0
    q = voicing.quota_state("c2")
    assert (q["voiced"], q["max"], q["counted"], q["allowed"]) == (1, 1, False, False)
    refused = stages.voice_stage(work(env, "c2"))
    assert refused["provider"] == "none" and refused["skipped"] == "tts_quota_reached"
    assert '"tts_quota_reached"' in capsys.readouterr().out
    assert not (env / "c2" / "timing.json").exists()


def test_quota_unset_fails_closed(env: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIDEO_TTS_PROVIDER", "fake")
    monkeypatch.delenv("VIDEO_TTS_MAX_VIDEOS", raising=False)
    assert stages.voice_stage(work(env, "c1"))["skipped"] == "tts_quota_reached"
