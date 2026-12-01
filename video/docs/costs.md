# Explainer generation: cost estimate

## Current setup (owner, 2026-11-30): DeepSeek V4.1 Flash everywhere, Sonnet dropped

| Role | Model | Price (USD / M tokens in / out) |
|---|---|---|
| Draft + repair (default) | `azure:` DeepSeek-V4.1-Flash-1017 on Azure AI Foundry | free (Foundry credits) |
| Fallback when Azure fails | `deepseek/deepseek-v4.1-flash` on OpenRouter | $0.051 / $0.567 (live listing) |
| Plan, factcheck, review | `decisions:perplexity/pplx-decider-v1.2` (Decisions API) | about $0.0001 a concept |

Measured on "caching" with the same sources and caps:

| Run | Calls to a valid spec | Draft + repair cost | Decision cost | Total |
|---|---|---|---|---|
| Azure DeepSeek-V4.1-Flash | 4 (3 repairs) | $0 | $0.00013 | **$0.00013** |
| OpenRouter deepseek-v4.1-flash | 2 (1 repair) | $0.0179 (20.4k in, 24.9k out incl. reasoning) | $0.00013 | **$0.018** |
| (earlier) OpenRouter claude-sonnet-5.5 | 1 | $0.141 | $0.00013 | $0.141 |

250 launch concepts: about $0.03 on Azure; about $4.50 if every one fell back to OpenRouter DeepSeek; voice (below) dominates either way. The Sonnet rows further down are kept as the earlier measurement, not the plan.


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

### 1b. Decision models per stage (measured, 2026-11-30) [M]

Model for every decision stage: `decisions:perplexity/pplx-decider-v1.2` on OpenRouter's Decisions API (`DECISION_MODEL`, same default as Interval's tagging). Cost is the response's `usage.cost`, logged to the same ledger. Draft/repair stay on claude-sonnet-5.5; the old LLM factcheck (claude-haiku-5.5, `--factcheck=llm`) is no longer the default.

| Stage | Model | Calls | Questions | Tokens in / out | Cost, `caching` run (fresh) | Cost, `rate-limiting` (re-run on existing spec) |
|---|---|---|---|---|---|---|
| plan | pplx-decider-v1.2 | 1 | 19-21 (about 13-15 tech, 5 scenario, 1 manim) | 1,440 / 19 | $0.000029 | $0.000033 |
| factcheck (decisions) | pplx-decider-v1.2 | 1 | 17 (16 claims + overall) | 1,905 / 17 | $0.000038 | $0.000046 |
| review: predict check | pplx-decider-v1.2 | 1 | 1 | 176 / 1 | $0.0000035 | $0.0000035 |
| review: levels, priorities, rights | pplx-decider-v1.2 | 1 | 3 per beat (24) | 2,813 / 24 | $0.000056 | $0.000060 |
| **Decision total** | | 4 | | | **$0.000127** | **$0.000143** |

Output tokens are almost free; cost is the input (about $0.02 per M tokens). The whole decision layer costs about 0.1% of the draft call ($0.141 in the caching run) and replaces the $0.0015 haiku factcheck with about $0.00004 (a 35x cut). Draft prompts now carry the plan's constraints (about 100 more input tokens). Caching run total: $0.1412 (draft $0.1411 + decisions $0.0001). Render was skipped in that run (`--skip-render`).

Caveat: the decision model is a stricter and less calibrated factchecker than haiku on the same narration (rate-limiting: mean 0.675 over 20 claims vs haiku 0.871 over 17), so more videos land in `needs_review`; the 0.7 / 0.8 thresholds are untuned.

One run is a sample of one. The draft passed the validator on the first try, which will not always happen (section 2 prices repairs). The draft prompt is about 12k tokens because it carries the spec contract and two full few-shot examples; prompt caching (Sonnet cache read $0.10/M [L]) would cut about $0.02 off the input side of a batch, not modelled.

## 2. Modelled: LLM cost per video and per 250 launch concepts

Token model: draft = 12.2k in / 10.8k out [M]. A repair round re-sends the prompt plus the previous spec plus the issues: about 23k in / 10.8k out [A, from the measured sizes]. Factcheck is now a decision call: the decision layer (plan + factcheck + review) is $0.00013 per video in every row [M], about $0.03 for 250 concepts; the old haiku factcheck ($0.0015, 1.6k / 2.7k tokens) is the `--factcheck=llm` fallback and is no longer in the table. Token counts are held equal across tiers, which is wrong in detail (tokenizers differ, and weaker models need more repairs). Budget-tier quality is untested here.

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
| LLM, first pass (draft; decision stages add $0.00013) | $0.13 | $33 | M |
| LLM, expected with about 1 repair | $0.29 | $72 | A (repair rate unknown) |
| Decision models (plan + factcheck + review, pplx-decider-v1.2) | $0.00013 | $0.03 | M |
| TTS, all variants (Aura-2) | $0.11 | $27 | M chars, L price |
| Render | about $0.002 | about $0.5 | M CPU, A price |
| **Total, expected** | **about $0.40** (unchanged at this precision: decisions add $0.00013 and replace the $0.0015 haiku factcheck) | **about $100** | |
