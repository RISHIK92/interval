#!/usr/bin/env bash
# The m6 host (owner, 2026-12-04; docs/runbooks/m6.md): docker compose with the VM stack
# plus deploy/compose.m6.yml, its data and env files under /srv/interval-m6.
# Usage: deploy/bin/m6.sh <compose args>, e.g. `up -d --build`, `ps`, `logs -f web`,
# `--profile worker up -d worker`.
set -euo pipefail
root=/srv/interval-m6
here=$(cd "$(dirname "$0")/.." && pwd)
# The private address: the tailnet holds :443 on its own interface, so Caddy can't bind
# every address. Public traffic arrives on this one (Azure maps the public IP to it).
private_ip=$(ip -4 -o addr show eth0 | awk '{split($4, a, "/"); print a[1]; exit}')
[ -n "$private_ip" ] || { echo "m6.sh: no IPv4 address on eth0" >&2; exit 1; }
export ENV_DIR=$root/env PGDATA_DIR=$root/data VALKEY_DIR=$root/valkey \
  FILES_DIR=$root/files EVENTS_HOST_DIR=$root/events \
  HTTP_PORT=$private_ip:80 HTTPS_PORT=$private_ip:443
exec docker compose -f "$here/compose.prod.yml" -f "$here/compose.m6.yml" "$@"
