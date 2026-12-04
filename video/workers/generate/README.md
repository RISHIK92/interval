
## Daily worker (interval_generate.worker)

Reads Interval's Postgres read-only (INTERVAL_DATABASE_URL, else DATABASE_URL, from the monorepo .env), one video per concept, state in state/explainers.db.

    python -m interval_generate.worker due --limit 5
    python -m interval_generate.worker daily --limit 10 --max-usd 0.50 [--dry-run] [--skip-render]
    python -m interval_generate.worker status

Spending caps. `--max-usd` caps today's run_log total (model calls and voicing together, default $0.50).
The nightly run on the prod host (owner, 2026-12-04; deploy/bin/m6-reels.sh) sets it above two daily
caps from env, which decide, per UTC day:

- `VIDEO_LLM_DAILY_MAX_USD` (prod $0.20): model and search calls only (drafting, critic, factcheck,
  sources). Every billed gateway call is recorded in `llm_spend` (state/explainers.db). Model calls stop
  for the day once today's sum reaches the cap: the gateway checks before each paid call against what is
  already spent, not what the call will cost, so each process can exceed the cap by one call; `daily` also
  checks before each concept. A concept stopped mid-way is marked failed with a backoff of 2, 4, 8, then
  16 days (attempts/next_retry), so a concept costing more than the cap does not take every night's
  budget; its partial spend goes into run_log. Unset or empty: no daily cap; malformed or non-finite
  (`inf`): nothing allowed. Free calls (an Azure deployment with AZURE_PRICE_IN/OUT unset) are never
  refused; a malformed AZURE_PRICE_* logs `azure_price_malformed` and the call is still capped. An
  OpenRouter reply without a cost logs `cost_missing` (it counts as $0).
- `VIDEO_TTS_DAILY_MAX_USD` (prod $5): voicing, checked before each video, so one video can exceed it; see docs/voice.md.

Rights mapping (ING-2): full_text_* -> body paragraphs (<=1200 chars/item); excerpt -> excerpt + feed_summary; metadata_only -> feed_summary only; items without usable text are skipped.

Scheduling (not installed): copy deploy/interval-explainers.{service,timer} to ~/.config/systemd/user/ and `systemctl --user enable --now interval-explainers.timer`. Crontab alternative:

    30 3 * * * cd /Users/rishikchowdarykaruturi/interval/video/workers/generate && .venv/bin/python -m interval_generate.worker daily --limit 10 --max-usd 0.50 >> state/daily.log 2>&1
