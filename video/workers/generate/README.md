
## Daily worker (interval_generate.worker)

Reads Interval's Postgres read-only (INTERVAL_DATABASE_URL, else DATABASE_URL, from the monorepo .env), one video per concept, state in state/explainers.db.

    python -m interval_generate.worker due --limit 5
    python -m interval_generate.worker daily --limit 10 --max-usd 0.50 [--dry-run] [--skip-render]
    python -m interval_generate.worker status

Rights mapping (ING-2): full_text_* -> body paragraphs (<=1200 chars/item); excerpt -> excerpt + feed_summary; metadata_only -> feed_summary only; items without usable text are skipped.

Scheduling (not installed): copy deploy/interval-explainers.{service,timer} to ~/.config/systemd/user/ and `systemctl --user enable --now interval-explainers.timer`. Crontab alternative:

    30 3 * * * cd /Users/rishikchowdarykaruturi/interval/video/workers/generate && .venv/bin/python -m interval_generate.worker daily --limit 10 --max-usd 0.50 >> state/daily.log 2>&1
