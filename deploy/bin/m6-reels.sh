#!/usr/bin/env bash
# The m6 host (owner, 2026-12-04; docs/runbooks/m6.md): the nightly reels run against
# prod. The generator (video/workers/generate) drafts videos for due concepts from
# prod's Postgres (read only), voices the ready ones, publishes them to prod's media
# bucket, then reels:sync records them in reel_video (ADR-0064) so /reels shows them.
# Daily caps (owner, 2026-12-04): TTS $5, model calls $0.20; the lifetime TTS cap
# (owner, 2026-12-01: $50 in all) is set here too, so voicing never depends on .env for
# it. Model and TTS keys come from the repo's .env, which the generator reads itself.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd)
env_dir=/srv/interval-m6/env
limit=${REELS_LIMIT:-10}
gen=$here/video/workers/generate

# Fail before anything is spent, not after a night of drafting.
[ -x "$gen/.venv/bin/python" ] || { echo "m6-reels: no generator venv at $gen/.venv" >&2; exit 1; }
command -v node >/dev/null || { echo "m6-reels: node is not on PATH" >&2; exit 1; }
[ -d "$here/node_modules" ] || { echo "m6-reels: run pnpm install first" >&2; exit 1; }

# Postgres's password only, from its env file; never printed.
pg_password=$(sed -n 's/^POSTGRES_PASSWORD=//p' "$env_dir/postgres.env")
[ -n "$pg_password" ] || { echo "m6-reels: no POSTGRES_PASSWORD in $env_dir/postgres.env" >&2; exit 1; }
prod_db="postgres://interval:${pg_password}@127.0.0.1:55435/interval?sslmode=disable"

# compose.m6.yml publishes these on loopback; SeaweedFS here has no S3 auth.
export INTERVAL_DATABASE_URL=$prod_db MEDIA_BUCKET=interval-media \
  MEDIA_S3_ENDPOINT=http://127.0.0.1:58335 AWS_REGION=us-east-1 \
  AWS_ACCESS_KEY_ID=seaweedfs AWS_SECRET_ACCESS_KEY=seaweedfs \
  VIDEO_PUBLISH=1 VIDEO_TTS_DAILY_MAX_USD=5 VIDEO_LLM_DAILY_MAX_USD=0.20 \
  VIDEO_TTS_MAX_USD=50

cd "$gen"
py=.venv/bin/python
# --max-usd above both daily caps, so the two caps decide.
"$py" -m interval_generate.worker daily --limit "$limit" --max-usd 5.20 || echo "m6-reels: daily exited $?" >&2
"$py" -m interval_generate.worker voice --ready || echo "m6-reels: voice exited $?" >&2
# daily already publishes each video it makes ready; a failure here must not keep those
# off /reels, so the sync (idempotent, read-only on the bucket) runs either way.
rc=0
"$py" -m interval_generate.worker publish --ready || rc=$?

cd "$here"
DATABASE_URL=$prod_db node --import ./scripts/ts-resolve.mjs apps/web/scripts/reels-sync.ts
exit "$rc"
