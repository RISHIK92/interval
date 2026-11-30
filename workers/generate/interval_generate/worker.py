"""Daily explainer worker: one video per concept (ADR-0058), sources refreshed by new articles.

Reads Interval's Postgres in a READ ONLY transaction and never writes to it. INTERVAL_DATABASE_URL (env or
./.env) or else DATABASE_URL from ../interval/.env (only that variable) and is never printed or logged.
Local state lives in state/explainers.db (SQLite).

Rights mapping (ING-2; interval_jobs/rights.py matrix + migration 20261025010000):
  full_text_internal / full_text_display -> body text (content_item_private_text), paragraphs
  excerpt                                -> excerpt (<=300 chars) + feed_summary
  metadata_only                          -> feed_summary only (title/url are metadata)
  anything else / unknown                -> skipped
An item with no usable passage text is skipped; a concept needs >= MIN_SOURCES items.
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import re
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from .gateway import REPO

ENV_FILE = REPO.parent / "interval" / ".env"
STATE_DIR = Path(__file__).resolve().parents[1] / "state"
DB_PATH = STATE_DIR / "explainers.db"
LOCK_PATH = STATE_DIR / "daily.lock"
TAG_MIN = 0.6
MAX_ITEMS, MAX_CHARS, MIN_SOURCES = 6, 1200, 2
RETRY_HOURS = 6
FULL = ("full_text_internal", "full_text_display")


def _db_url() -> str:
    # INTERVAL_DATABASE_URL (environment or this repo's .env) points the worker at a
    # specific Interval database; otherwise ../interval/.env's DATABASE_URL.
    from .gateway import load_env_var
    url = load_env_var("INTERVAL_DATABASE_URL")
    if url:
        return url
    for line in ENV_FILE.read_text().splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip("'\"")
    raise SystemExit(f"DATABASE_URL not found in {ENV_FILE}")


def pg_read(sql: str, params: tuple = ()) -> list[dict]:
    import psycopg
    from psycopg.rows import dict_row
    try:
        with psycopg.connect(_db_url(), row_factory=dict_row, connect_timeout=15) as c:
            c.execute("BEGIN READ ONLY")  # SET TRANSACTION READ ONLY semantics, before any query
            rows = c.execute(sql, params).fetchall()
            c.rollback()
            return rows
    except psycopg.Error as e:
        # The driver's message may echo connection details: say only where we went (no
        # user or password) and a hint for the usual cause.
        from urllib.parse import urlsplit
        u = urlsplit(_db_url())
        where = f"{u.hostname}:{u.port or 5432}/{u.path.lstrip('/')}"
        auth = "password authentication failed" in str(e)
        hint = " (wrong credentials for this database: set INTERVAL_DATABASE_URL in interval-video/.env)" if auth else ""
        raise SystemExit(f"postgres read failed at {where}: {type(e).__name__}{hint}")


def state() -> sqlite3.Connection:
    STATE_DIR.mkdir(exist_ok=True)
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    c.executescript("""
    create table if not exists explainer (concept text primary key, version int not null default 0,
      status text not null, last_run text, item_ids text, source_hash text, cost_usd real default 0,
      manifest text, error text, attempts int default 0, next_retry text);
    create table if not exists run_log (id integer primary key, concept text, day text, ts text,
      status text, cost_usd real, seconds real);""")
    return c


def now() -> datetime:
    return datetime.now(timezone.utc)


def tagged_concepts() -> list[dict]:
    return pg_read("""
      select c.slug, c.name, c.topic, c.description, count(distinct p.content_item_id) n_items,
             max(ci.fetched_at) newest
      from concept c
      join (select content_item_id, concept_id, max(probability) pr from item_concept_probability
            group by 1, 2) p on p.concept_id = c.id and p.pr >= %s
      join content_item ci on ci.id = p.content_item_id
      where c.retired_at is null
      group by c.slug, c.name, c.topic, c.description
      order by n_items desc, c.slug""", (TAG_MIN,))


def due(limit: int | None = None) -> list[dict]:
    st, out = state(), []
    for c in tagged_concepts():
        row = st.execute("select * from explainer where concept=?", (c["slug"],)).fetchone()
        reason = None
        if row is None or row["last_run"] is None:
            reason = "none yet"
        elif row["status"] == "failed":
            if not row["next_retry"] or row["next_retry"] <= now().isoformat():
                reason = "retry due"
        elif c["newest"] and c["newest"].astimezone(timezone.utc).isoformat() > row["last_run"]:
            reason = "new tagged items"
        if reason:
            out.append({**c, "reason": reason, "newest": c["newest"].isoformat() if c["newest"] else None})
    return out[:limit] if limit else out


def _paragraphs(text: str) -> list[str]:
    ps = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", text)]
    return [p for p in ps if len(p) >= 60]


def _clip(ps: list[str]) -> list[str]:
    out, used = [], 0
    for p in ps:
        room = MAX_CHARS - used
        if room < 80:
            break
        p = p[:room]
        out.append(p)
        used += len(p)
    return out


def gather_sources(slug: str) -> list[dict]:
    rows = pg_read("""
      select ci.id, ci.title, ci.canonical_url, ci.feed_summary, ci.excerpt, s.rights_profile::text rp,
             pt.text, max(p.probability) pr
      from item_concept_probability p
      join concept c on c.id = p.concept_id and c.slug = %s
      join content_item ci on ci.id = p.content_item_id
      join source s on s.id = ci.source_id
      left join content_item_private_text pt on pt.content_item_id = ci.id
      where p.probability >= %s
      group by ci.id, s.rights_profile, pt.text
      order by pr desc, ci.id desc limit 40""", (slug, TAG_MIN))
    out = []
    for r in rows:
        rp, ps = r["rp"], []
        if rp in FULL and r["text"]:
            ps = _paragraphs(r["text"])
        elif rp == "excerpt":
            ps = [t for t in (r["excerpt"], r["feed_summary"]) if t]
        elif rp == "metadata_only":
            ps = [r["feed_summary"]] if r["feed_summary"] else []
        ps = _clip(ps) if rp in FULL else _clip([re.sub(r"\s+", " ", p).strip() for p in ps])
        if ps:
            out.append({"id": r["id"], "title": r["title"], "url": r["canonical_url"], "passages": ps, "_full": rp in FULL})
    out.sort(key=lambda x: not x["_full"])  # full-text items first, stable on probability
    return out[:MAX_ITEMS]


def src_hash(srcs: list[dict]) -> str:
    return hashlib.sha256(json.dumps([[s["id"], s["passages"]] for s in srcs], sort_keys=True).encode()).hexdigest()[:16]


def spent_today(st) -> float:
    day = now().strftime("%Y-%m-%d")
    return st.execute("select coalesce(sum(cost_usd),0) from run_log where day=?", (day,)).fetchone()[0]


def log(**kv) -> None:
    print(json.dumps(kv), flush=True)


def daily(limit: int, dry: bool, max_usd: float, skip_render: bool = False) -> int:
    STATE_DIR.mkdir(exist_ok=True)
    lock = open(LOCK_PATH, "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        log(event="locked", detail="another daily run is active")
        return 2
    from . import stages
    st = state()
    done = 0
    for c in due():
        if done >= limit:
            break
        slug, t0 = c["slug"], time.time()
        if spent_today(st) >= max_usd:
            log(event="budget_stop", spent_usd=round(spent_today(st), 4), max_usd=max_usd)
            break
        srcs = gather_sources(slug)
        row = st.execute("select * from explainer where concept=?", (slug,)).fetchone()
        h = src_hash(srcs)
        if len(srcs) < MIN_SOURCES:
            log(concept=slug, status="skipped", reason=f"{len(srcs)} rights-allowed source(s) < {MIN_SOURCES}", cost_usd=0, seconds=0)
            continue
        if row and row["source_hash"] == h and row["status"] in ("ready", "needs_review"):
            log(concept=slug, status="unchanged", cost_usd=0, seconds=0)
            continue
        ids = [s["id"] for s in srcs]
        pub = [{k: v for k, v in s.items() if k in ("title", "url", "passages")} for s in srcs]
        if dry:
            log(concept=slug, status="dry-run", items=ids, source_hash=h, chars=sum(len(p) for s in pub for p in s["passages"]), cost_usd=0, seconds=0)
            done += 1
            continue
        status, cost, manifest, err = "failed", 0.0, None, None
        try:
            out = stages.run(slug, c["name"], c["topic"], pub, skip_render=skip_render)
            status, cost = out["status"], float(out["cost_usd"]["total"])
            manifest = f"examples/generated/{slug}/manifest.json"
            if status == "failed":
                err = "; ".join(out.get("status_reasons") or []) or "pipeline failed"
        except BaseException as e:  # keep the daily loop alive; never include secrets
            if isinstance(e, KeyboardInterrupt):
                raise
            err = f"{type(e).__name__}: {str(e)[:300]}"
        secs = round(time.time() - t0, 1)
        ts = now().isoformat()
        nxt = (datetime.fromtimestamp(time.time() + RETRY_HOURS * 3600, timezone.utc).isoformat() if status == "failed" else None)
        st.execute("""insert into explainer(concept,version,status,last_run,item_ids,source_hash,cost_usd,manifest,error,attempts,next_retry)
          values(?,1,?,?,?,?,?,?,?,?,?) on conflict(concept) do update set version=version+1, status=excluded.status,
          last_run=excluded.last_run, item_ids=excluded.item_ids, source_hash=excluded.source_hash, cost_usd=excluded.cost_usd,
          manifest=excluded.manifest, error=excluded.error, attempts=case when excluded.status='failed' then attempts+1 else 0 end,
          next_retry=excluded.next_retry""", (slug, status, ts, json.dumps(ids), h, cost, manifest, err, 1 if status == "failed" else 0, nxt))
        st.execute("insert into run_log(concept,day,ts,status,cost_usd,seconds) values(?,?,?,?,?,?)", (slug, ts[:10], ts, status, cost, secs))
        st.commit()
        log(concept=slug, status=status, cost_usd=round(cost, 6), seconds=secs, manifest=manifest, error=err)
        done += 1
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="interval_generate.worker")
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("due"); d.add_argument("--limit", type=int, default=10)
    y = sub.add_parser("daily")
    y.add_argument("--limit", type=int, default=10); y.add_argument("--dry-run", action="store_true")
    y.add_argument("--max-usd", type=float, default=0.50); y.add_argument("--skip-render", action="store_true")
    sub.add_parser("status")
    a = ap.parse_args(argv)
    if a.cmd == "due":
        for c in due(a.limit):
            print(f"{c['slug']:32} items={c['n_items']:<4} {c['reason']:17} newest={c['newest']}")
        return 0
    if a.cmd == "status":
        st = state()
        print(f"{'concept':30} {'v':>2} {'status':12} {'last_run':26} {'cost':>8}  items  manifest/error")
        for r in st.execute("select * from explainer order by concept"):
            print(f"{r['concept']:30} {r['version']:>2} {r['status']:12} {str(r['last_run'])[:25]:26} {r['cost_usd']:>8.4f}  {len(json.loads(r['item_ids'] or '[]')):<5}  {r['manifest'] or r['error'] or ''} [{r['source_hash']}]")
        print(f"spent today: ${spent_today(st):.4f}")
        return 0
    return daily(a.limit, a.dry_run, a.max_usd, a.skip_render)


if __name__ == "__main__":
    sys.exit(main())
