#!/usr/bin/env bash
# The m6 host (owner, 2026-12-04; docs/runbooks/m6.md): builds the worker image
# (interval-vm-worker and interval-vm-jobs) there. uv's downloads from PyPI time out on
# m6 while pip's and curl's don't, so the wheels uv.lock pins are fetched with pip first
# and the image installs exactly those (same versions), then the two workspace packages.
# Everything else is workers/jobs/Dockerfile unchanged.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/wheels"
cd "$here"
uv export --locked --no-dev --package interval-jobs --no-emit-workspace --no-hashes -q |
  grep -v "sys_platform == 'win32'" > "$work/requirements.txt"
python3 -m pip download -q --no-deps --only-binary=:all: --python-version 3.13 \
  --implementation cp --abi cp313 --abi abi3 --abi none --platform any \
  --platform manylinux2014_x86_64 --platform manylinux_2_17_x86_64 \
  --platform manylinux_2_28_x86_64 --platform manylinux_2_34_x86_64 \
  -r "$work/requirements.txt" -d "$work/wheels"
python3 - workers/jobs/Dockerfile "$work/Dockerfile" <<'PY'
import sys
s = open(sys.argv[1]).read()
deps = "RUN uv sync --locked --no-dev --no-install-workspace --package interval-jobs"
app = "RUN uv sync --locked --no-dev --no-editable --package interval-jobs"
assert deps in s and app in s, "workers/jobs/Dockerfile changed; update m6-worker-image.sh"
s = s.replace(deps, "COPY --from=wheels . /wheels\nRUN uv venv /app/.venv && uv pip install"
              " --python /app/.venv/bin/python --no-deps --no-index /wheels/*.whl")
s = s.replace(app, "RUN uv pip install --python /app/.venv/bin/python --no-deps --offline"
              " ./packages/db/python ./workers/jobs")
open(sys.argv[2], "w").write(s)
PY
docker build --build-context wheels="$work/wheels" -f "$work/Dockerfile" -t interval-vm-worker .
docker tag interval-vm-worker interval-vm-jobs
