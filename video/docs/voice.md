# Narration (TTS)

Videos are silent with estimated timing unless voicing is switched on. The pipeline only sees two ports in
`workers/generate/interval_generate/voice.py`.

```
TtsProvider.synthesize(text, voice, language) -> Synth(audio_bytes, ext, words | None, characters, cost_usd)
Aligner.transcribe(audio, ext, language)      -> Heard(words, seconds, cost_usd)
```

If a provider returns word times they are used. Otherwise the aligner (default `deepgram-stt`, Deepgram nova-3
pre-recorded, words with start/end) transcribes the synthesized audio and `map_words()` lays the recognised words
onto the narration's words with difflib (a 1:1 substitution counts as heard; missing words are interpolated by
character weight; the result is monotonic and covers the audio). `voicing.build_timing()` produces the core
`Timing` shape (per-beat start/duration, per-word start/end, 0.25 s gap, 3 s minimum beat, +4 s on predict
beats, exactly as `estimateTiming`). Remotion takes it as `timingPath`, so every visual anchored to a word
(`at`) lands on that word as spoken, and plays each beat's audio in a `<Sequence>` at the beat's start.

## Settings (monorepo `.env`, or the environment)

| Variable | Meaning |
| --- | --- |
| `VIDEO_TTS_PROVIDER` | `none` (default), `deepgram`, `sarvam` (skeleton) |
| `VIDEO_TTS_MAX_USD` | total voicing spend ever (owner, 2026-12-01: $50), re-voicing included |
| `VIDEO_TTS_MAX_VIDEOS` | how many distinct videos may be voiced in total. Neither this nor `VIDEO_TTS_MAX_USD` set: no voicing (fails closed) |
| `VIDEO_TTS_DAILY_MAX_USD` | voicing spend per UTC day (owner, 2026-12-04: $5 on the nightly run), on top of the two above; alone it does not turn voicing on; checked before each video, so one video can exceed it; empty is unset, malformed or non-finite allows nothing |
| `VIDEO_TTS_ALIGNER` | aligner name, default `deepgram-stt` |
| `DEEPGRAM_API_KEY` | Deepgram key (TTS and STT) |
| `DEEPGRAM_VOICE_MODEL` | a full Aura-2 id (`aura-2-orion-en`) or a bare name (`orion` becomes `aura-2-orion-en`). Checked against `GET /v1/models`; an unknown id is an error, never a guess. |

Cost: Aura-2 US$0.030 per 1k characters; nova-3 US$0.0043 per audio minute (pay-as-you-go, deepgram.com/pricing).

## Quota

`tts_voiced` in `state/explainers.db` holds one row per voiced concept. A concept already in the table is never
counted again, and re-voicing it with unchanged text is free (every line is cached). Past the cap the voice
stage logs `{"event":"tts_quota_reached"}`, the video renders silent with estimated timing, status unaffected.
The quota is enforced inside `stages.voice_stage`, so the new-video pipeline, `cli voice` and the worker all obey it.

## Cache

`state/tts-cache/<sha256(provider, voice, language, text)>.{mp3,json}`: the audio plus per-word times for that
line. A different provider, voice, language or text is a different key; a line reused by another video is free.

## Add a provider

1. One adapter class in `voice.py` (or its own module) with `name`, `default_voice(language)` and
   `synthesize(text, voice, language) -> Synth`. Return `words=[(word, start, end)]` if the vendor has them.
2. One line: `register_provider("acme", AcmeTts)`.

Then `VIDEO_TTS_PROVIDER=acme`. Nothing in stages, render, quota or Remotion changes. A new aligner is the same:
a class with `transcribe` and `register_aligner(...)`.

## New videos and backfilling existing ones

New: `stages.run` calls `voice_stage` after the quiz and geometry, before render (a no-op while the provider is `none`).

Existing (no redraft; resolves the canonical variant, general scenario and core level, voices per beat, re-renders
the MP4 with audio, rewrites `manifest.json` and `run.json` `voice`, updates the state db):

```
INTERVAL_ENV_FILE=<monorepo>/.env python -m interval_generate.worker voice --concept slos-and-error-budgets
python -m interval_generate.worker voice --ready --max 5
```

## Per-variant audio later (slots, languages)

Personalised variants change the narration text, so each already has its own cache key. To add them: call
`speak_line` per beat of the personalised `Resolved` with that variant's `language`, write
`timing.<variant>.json` next to `timing.json`, record `(concept, variant)` in the manifest `voice.variants`, and
pass that variant's `timingPath` and `audio` to Remotion. Lines shared between variants (a beat with no slot) hit
the cache. The quota counts videos (concepts), not variants, unless the owner decides otherwise.
