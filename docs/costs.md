# Explainer generation: cost estimate

Prices: OpenRouter public `/api/v1/models` on 2026-11-30 (USD per million tokens, in / out). TTS: the vendors' public pricing pages, fetched the same day. Legend: **[M]** measured in the run, **[L]** live listed price, **[A]** assumption.

## 1. Measured: one end-to-end run (`rate-limiting`, 2026-11-30) [M]

Run: `python -m interval_generate run --concept rate-limiting ...` -> status `ready`, 0 repair rounds, QA clean, factcheck 0.871 mean over 17 claims (threshold 0.8). Source: `examples/generated/rate-limiting/{ledger.jsonl,manifest.json}`.

| Stage | Model | Calls | Tokens in / out | Cost (OpenRouter `usage.cost`) |
|---|---|---|---|---|
| draft | anthropic/claude-sonnet-5.5 ($2 / $10) | 1 | 12,220 / 10,779 | $0.1322 |
| validate + repair | (none needed) | 0 | | $0 |
| qa | node, no model | 0 | | $0 |
| factcheck | anthropic/claude-haiku-5.5 ($0.10 / $0.50) | 1 | 1,575 / 2,728 | $0.0015 |
| geometry | Manim export (no scene needed here) | | | $0 |
| voice | stub (no key) | | 1,207 chars | $0 |
| render | Remotion, local CPU | | | not metered, see 4 |
| **Total** | | 2 | | **$0.1338** |

One run is a sample of one. The draft passed the validator on the first try, which will not always happen (section 2 prices repairs). The draft prompt is about 12k tokens because it carries the spec contract and two full few-shot examples; prompt caching (Sonnet cache read $0.10/M [L]) would cut about $0.02 off the input side of a batch, not modelled.

## 2. Modelled: LLM cost per video and per 250 launch concepts

Token model: draft = 12.2k in / 10.8k out [M]. A repair round re-sends the prompt plus the previous spec plus the issues: about 23k in / 10.8k out [A, from the measured sizes]. Factcheck is the measured 1.6k / 2.7k on claude-haiku-5.5 in every row [M tokens, L price]. Token counts are held equal across tiers, which is wrong in detail (tokenizers differ, and weaker models need more repairs). Budget-tier quality is untested here.

| Tier (model, in / out per M) | First pass (0 repairs) | 1 repair | 3 repairs | 250 concepts: 0 / 1 / 3 repairs |
|---|---|---|---|---|
| Premium: claude-opus-5.5 ($4 / $20) | $0.27 | $0.57 | $1.19 | $67 / $143 / $297 |
| Mid: claude-sonnet-5.5 ($2 / $10) | $0.13 | $0.29 | $0.60 | $33 / $72 / $149 |
| Mid: gemini-3.5-flash ($1.50 / $9) | $0.12 | $0.25 | $0.51 | $29 / $62 / $128 |
| Budget: deepseek-v4-flash ($0.09 / $0.18) | $0.005 | $0.009 | $0.017 | $1.1 / $2.1 / $4.1 |

Reading: generation is cheap whichever tier: even premium with three repairs for every concept is under $300 for the launch catalogue. The decision between tiers is about quality and repair rate, not money. Using OpenRouter's `:batch` variants (claude-sonnet-5.5:batch $1 / $5 [L]) would halve the mid-tier row if latency allows [A].

## 3. TTS

Prices read from the vendors' pages on 2026-11-30 [L]; the INR to USD rate (85) is [A].

| Provider / model | Price | Per 1k chars (USD) |
|---|---|---|
| Deepgram Aura-2 (pay as you go) | $0.030 / 1k chars ($0.027 Growth) | 0.030 |
| Deepgram Aura-1 | $0.015 / 1k chars | 0.015 |
| Sarvam Bulbul V3 (pay as you go) | INR 3.00 / 1k chars (INR 2.60 on Business) | 0.035 [A rate] |
| Sarvam Bulbul V4 Flash | INR 2.00 / 1k chars | 0.024 [A rate] |

The generated rate-limiting narration is 1,207 characters for an 88.7 s core video (about 13.6 chars/s) [M]. Per voiced video, one voice and one language: Aura-2 $0.036, Aura-1 $0.018, Bulbul V3 $0.043, Bulbul V4 Flash $0.028. For 250 concepts: $9.05 / $4.53 / $10.65 / $7.10.

### Variant expansion (ADR conflict 3: generate once per beat variant)

A beat needs its own audio per distinct text. Counted from the generated spec [M]: a beat that uses scenario numbers or words varies across the 4 scenarios; a beat that names the tech slot varies across its 5 options; a plain beat is voiced once. For rate-limiting that is 3,601 characters per language, 3.0x the base video (hook 4, the-math 4, the-limiter 5, predict 4, the-response 4, three beats x1). The `{project}` slot cannot be pre-voiced (the project name stays on the device): the hook uses it. Options: keep slots out of voiced text, or voice the intro as a separate clip (TTS-4).

Formula: `variant chars = sum over beats of chars x scenarios_used x slot_options_used`, then x languages. Cost per concept = variant chars / 1000 x price per 1k.

| Case (250 concepts, 3,601 chars each) | Aura-2 | Bulbul V3 | Bulbul V4 Flash |
|---|---|---|---|
| 1 language, all variants | $27 | $32 | $21 |
| 3 languages, all variants [A: same length in every language] | $81 | $95 | $64 |
| 1 language, base only (no variants) | $9 | $11 | $7 |

Aura is English only; Indian languages need Sarvam [A: per ADR conflict 2]. Translation of narration (an LLM call per language per concept, about $0.01 to $0.04 on the mid tier [A]) is not in the table. The cache (sha256 of text + voice + language) means a re-run or a repeated scenario text costs nothing; the real saving depends on how many variant texts coincide, which is unmeasured. Both TTS adapters are untested skeletons: no keys here. The stub keeps estimated timing.

## 4. Render compute

Measured for the same run [M]: Remotion MP4 of 88.7 s of video, 98 CPU-seconds (user + sys of the process tree), 100 s wall on 4 cores. That is about 66 CPU-seconds per video-minute (1.1 CPU-minutes), a bit under the 1.5 CPU-min planning figure. Only the canonical MP4 is rendered, not every variant (variants play live from the spec). At an assumed $0.04 to $0.08 per vCPU-hour [A], one video costs about $0.001 to $0.002, and 250 videos about 6.8 CPU-hours, i.e. $0.30 to $0.55. Compute is not the cost driver; wall time is (about 100 s per video, so 250 videos take about 7 hours on one 4-core machine, less in parallel).

## 5. Headline per-concept budget (mid tier, English, one language)

| Item | Per concept | 250 concepts | Basis |
|---|---|---|---|
| LLM, first pass | $0.13 | $33 | M |
| LLM, expected with about 1 repair | $0.29 | $72 | A (repair rate unknown) |
| TTS, all variants (Aura-2) | $0.11 | $27 | M chars, L price |
| Render | about $0.002 | about $0.5 | M CPU, A price |
| **Total, expected** | **about $0.40** | **about $100** | |
