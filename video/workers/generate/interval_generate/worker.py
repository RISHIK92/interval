"""Daily explainer worker: one video per concept (ADR-0058). Grounding comes from interval_generate/sources.py
(reference docs, web search only when a decision model says they are not enough); tagged Interval articles are only "go deeper" links (further_reading).

Reads Interval's Postgres in a READ ONLY transaction and never writes to it. INTERVAL_DATABASE_URL (env or
the monorepo .env) or else its DATABASE_URL (only that variable) and is never printed or logged.
Local state lives in state/explainers.db (SQLite).

Rights: further_reading carries title + url only (no passage text) and only for known rights profiles.
"""
from __future__ import annotations

from . import gateway

import argparse
import fcntl
import hashlib
import json
import re
import sqlite3
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .gateway import REPO

ENV_FILE = REPO.parent / ".env"  # the monorepo .env
STATE_DIR = Path(__file__).resolve().parents[1] / "state"
DB_PATH = STATE_DIR / "explainers.db"
LOCK_PATH = STATE_DIR / "daily.lock"
TAG_MIN = 0.6
MIN_SOURCES = 1  # owner, 2026-12-01: one relevant source is enough (was 2)
RETRY_HOURS = 6
BUDGET_BACKOFF_MAX_DAYS = 16


def _db_url() -> str:
    # INTERVAL_DATABASE_URL (environment or this repo's .env) points the worker at a
    # specific Interval database; otherwise the monorepo .env's DATABASE_URL.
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
        hint = " (wrong credentials for this database: set INTERVAL_DATABASE_URL in the monorepo .env)" if auth else ""
        raise SystemExit(f"postgres read failed at {where}: {type(e).__name__}{hint}")


def state() -> sqlite3.Connection:
    STATE_DIR.mkdir(exist_ok=True)
    c = sqlite3.connect(DB_PATH, timeout=60)  # parallel --concept runs share this file
    c.row_factory = sqlite3.Row
    c.executescript("""
    create table if not exists explainer (concept text primary key, version int not null default 0,
      status text not null, last_run text, item_ids text, source_hash text, cost_usd real default 0,
      manifest text, error text, attempts int default 0, next_retry text);
    create table if not exists run_log (id integer primary key, concept text, day text, ts text,
      status text, cost_usd real, seconds real);
    create table if not exists llm_spend (day text not null, ts text not null, stage text, model text, cost_usd real not null);""")
    return c


def now() -> datetime:
    return datetime.now(timezone.utc)


def tagged_concepts() -> list[dict]:
    """Every live concept (with a description; the demo-* rows have none). Tagged-article count is a
    priority signal only: order by it, then never-generated concepts first."""
    return pg_read("""
      select c.slug, c.name, c.topic, c.description, count(distinct p.content_item_id) n_items,
             max(ci.fetched_at) newest
      from concept c
      left join (select content_item_id, concept_id, max(probability) pr from item_concept_probability
            group by 1, 2) p on p.concept_id = c.id and p.pr >= %s
      left join content_item ci on ci.id = p.content_item_id
      where c.retired_at is null and c.description is not null
      group by c.slug, c.name, c.topic, c.description
      order by n_items desc, c.slug""", (TAG_MIN,))


def due(limit: int | None = None, only: str | None = None) -> list[dict]:
    st, out = state(), []
    for c in tagged_concepts():
        if only and c["slug"] != only:
            continue
        row = st.execute("select * from explainer where concept=?", (c["slug"],)).fetchone()
        reason = None
        if row is None or row["last_run"] is None:
            reason = "none yet"
        elif row["status"] == "failed":
            if not row["next_retry"] or row["next_retry"] <= now().isoformat():
                reason = "retry due"
        elif c["newest"] and c["newest"].astimezone(timezone.utc).isoformat() > row["last_run"]:
            reason = "new tagged items"
        if only:
            reason = reason or "forced"
        if reason:
            out.append({**c, "reason": reason, "newest": c["newest"].isoformat() if c["newest"] else None})
    out.sort(key=lambda c: (-c["n_items"], c["reason"] != "none yet"))  # stable: slug order kept within ties
    return out[:limit] if limit else out


def further_reading(slug: str) -> list[dict]:
    """Interval's tagged articles as "go deeper" links: id, title, url. No passages."""
    rows = pg_read("""
      select ci.id, ci.title, ci.canonical_url, max(p.probability) pr
      from item_concept_probability p
      join concept c on c.id = p.concept_id and c.slug = %s
      join content_item ci on ci.id = p.content_item_id
      join source s on s.id = ci.source_id
      where p.probability >= %s and s.rights_profile::text in ('full_text_internal','full_text_display','excerpt','metadata_only')
      group by ci.id order by pr desc, ci.id desc limit 5""", (slug, TAG_MIN))
    return [{"id": r["id"], "title": r["title"], "url": r["canonical_url"]} for r in rows]


def src_hash(srcs: list[dict], further: list[dict]) -> str:
    """Resolved passages' URLs plus the further_reading item ids."""
    return hashlib.sha256(json.dumps([sorted(s["url"] for s in srcs), sorted(f["id"] for f in further)]).encode()).hexdigest()[:16]


def spent_today(st) -> float:
    day = now().strftime("%Y-%m-%d")
    return st.execute("select coalesce(sum(cost_usd),0) from run_log where day=?", (day,)).fetchone()[0]


def _budget_stopped(st: sqlite3.Connection, slug: str, err: str, llm_before: float, t0: float) -> None:
    """A concept the daily LLM cap stopped mid-way is due again first the next night and would redraft
    from scratch; one costing more than the cap would eat it every night. Back off 2, 4, 8... days
    (attempts/next_retry, as a failure) so the queue moves on. Its spend goes in run_log for --max-usd."""
    t = now()
    row = st.execute("select attempts from explainer where concept=?", (slug,)).fetchone()
    attempts = (row["attempts"] or 0) + 1 if row else 1
    nxt = (t + timedelta(days=min(2 ** attempts, BUDGET_BACKOFF_MAX_DAYS))).isoformat()
    st.execute("""insert into explainer(concept,status,last_run,error,attempts,next_retry) values(?,'failed',?,?,?,?)
      on conflict(concept) do update set status='failed', last_run=excluded.last_run, error=excluded.error,
      attempts=excluded.attempts, next_retry=excluded.next_retry""", (slug, t.isoformat(), f"llm daily budget reached: {err[:200]}", attempts, nxt))
    cost = round(gateway.llm_spent_today() - llm_before, 6)
    st.execute("insert into run_log(concept,day,ts,status,cost_usd,seconds) values(?,?,?,?,?,?)", (slug, t.strftime("%Y-%m-%d"), t.isoformat(), "budget_stopped", cost, round(time.time() - t0, 1)))
    st.commit()
    log(event="llm_budget_stop", concept=slug, detail=err[:200], cost_usd=cost, next_retry=nxt)


def log(**kv) -> None:
    print(json.dumps(kv), flush=True)


QUOTA_EXIT = 3  # a provider refused for money: the batch stops, nothing is marked failed


CONFIG_EXIT = 2  # a setting is wrong: nothing was generated


def _manifest_path(concept: str) -> Path:
    return REPO / "examples/generated" / concept / "manifest.json"


def review_list() -> int:
    """needs_review videos with their reasons and MP4, for the owner to watch and decide."""
    for f in sorted((REPO / "examples/generated").glob("*/manifest.json")):
        m = json.loads(f.read_text())
        if m.get("status") != "needs_review":
            continue
        print(f"{f.parent.name}\n  video: {f.parent / (f.parent.name + '.mp4')}")
        for r in dict.fromkeys(m.get("status_reasons") or []):
            print(f"  - {r[:200]}")
        run = f.parent / "run.json"
        weak = (json.loads(run.read_text()).get("factcheck") or {}).get("weak_claims") or [] if run.exists() else []
        for c in weak:  # what to judge: the claim and how well the sources support it
            print(f"    weak claim ({c.get('score')}): \"{c.get('claim', '')[:180]}\"")
    return 0


def review_decide(concept: str, *, approve: bool, note: str) -> int:
    """The owner approves (ready) or rejects a needs_review video; who, when, why and what it
    was flagged for stay in the manifest."""
    f = _manifest_path(concept)
    if not f.exists():
        print(f"no generated video for {concept!r}")
        return 1
    m = json.loads(f.read_text())
    if m.get("status") != "needs_review":
        print(f"{concept} is {m.get('status')!r}; only needs_review videos are reviewed")
        return 1
    m["review"] = {"decision": "approved" if approve else "rejected", "by": "owner", "note": note,
                   "at": datetime.now(timezone.utc).isoformat(), "was": {"status": m["status"], "reasons": m.get("status_reasons") or []}}
    m["status"] = "ready" if approve else "rejected"
    f.write_text(json.dumps(m, indent=2) + "\n")
    log(event="review", concept=concept, decision=m["review"]["decision"])
    return 0


def check_settings() -> str | None:
    """Settings that would only fail at the end of a video are checked before any work
    (golden-4: an unparsed VIDEO_TTS_PROVIDER failed 12 videos after full generation)."""
    from . import voice
    name = voice.provider_name()
    if name != "none" and name not in voice.PROVIDERS:
        return f"VIDEO_TTS_PROVIDER={name!r} is not a registered provider ({', '.join(sorted(voice.PROVIDERS))}, or none)"
    return None


def daily(limit: int, dry: bool, max_usd: float, skip_render: bool = False, concept: str | None = None, force: bool = False, resume: bool = False) -> int:
    """max_usd caps today's run_log total (model calls and voicing together). The nightly run on the
    prod host (owner, 2026-12-04) sets it above both env caps, which decide: VIDEO_LLM_DAILY_MAX_USD
    (model and search calls: the batch stops once today's spend reaches it, checked here before each
    concept and in the gateway before each paid call, so it can be exceeded by one call per process)
    and VIDEO_TTS_DAILY_MAX_USD (voicing, voicing.quota_state: can be exceeded by one video)."""
    bad = check_settings()
    if bad:
        log(event="config_error", error=bad)
        return CONFIG_EXIT
    STATE_DIR.mkdir(exist_ok=True)
    # A whole-queue run holds daily.lock exclusively. A --concept run holds it shared plus a
    # per-concept lock, so different concepts (the eval harness) run side by side but never
    # alongside a whole-queue run, and never the same concept twice.
    lock = open(LOCK_PATH, "w")
    try:
        fcntl.flock(lock, (fcntl.LOCK_SH if concept else fcntl.LOCK_EX) | fcntl.LOCK_NB)
        if concept:
            clock = open(STATE_DIR / f"daily-{re.sub('[^a-z0-9-]', '_', concept)}.lock", "w")
            fcntl.flock(clock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        log(event="locked", detail="another daily run is active")
        return 2
    from . import sources, stages
    st = state()
    done = 0
    for c in due(only=concept):
        if done >= limit:
            break
        slug, t0 = c["slug"], time.time()
        if spent_today(st) >= max_usd:
            log(event="budget_stop", spent_usd=round(spent_today(st), 4), max_usd=max_usd)
            break
        try:
            gateway.check_llm_budget()
        except gateway.LlmBudgetReached as e:
            log(event="llm_budget_stop", detail=str(e))
            break
        gateway.new_run()  # the sources' calls belong to this concept's run
        llm_before = gateway.llm_spent_today()
        try:
            saved = STATE_DIR / "runs" / slug / "sources.json"
            if resume and saved.exists():  # finish a draft with the sources it was grounded in
                res = {"sources": json.loads(saved.read_text()), "report": {"skip_reason": None, "cost_usd": 0.0, "resumed": True}}
            else:
                res = sources.resolve(c)
        except gateway.QuotaExhausted as e:
            log(event="quota_stop", concept=slug, error=str(e)[:200])
            return QUOTA_EXIT
        except gateway.LlmBudgetReached as e:
            _budget_stopped(st, slug, str(e), llm_before, t0)
            break
        srcs, report = res["sources"], res["report"]
        # The passages a run was grounded in, kept so factcheck/review can be re-run on
        # them. Under state/ (git-ignored): search snippets have unknown licences.
        (STATE_DIR / "runs" / slug).mkdir(parents=True, exist_ok=True)
        (STATE_DIR / "runs" / slug / "sources.json").write_text(json.dumps(srcs, indent=1))
        further = further_reading(slug)
        row = st.execute("select * from explainer where concept=?", (slug,)).fetchone()
        h = src_hash(srcs, further)
        if len(srcs) < MIN_SOURCES:
            log(concept=slug, status="skipped", reason=report["skip_reason"], cost_usd=report["cost_usd"], seconds=round(time.time() - t0, 1))
            continue
        if not force and row and row["source_hash"] == h and row["status"] in ("ready", "needs_review"):
            log(concept=slug, status="unchanged", cost_usd=0, seconds=0)
            continue
        ids = [f["id"] for f in further]
        pub = srcs
        if dry:
            log(concept=slug, status="dry-run", items=ids, source_hash=h, chars=sum(len(p) for s in pub for p in s["passages"]), cost_usd=0, seconds=0)
            done += 1
            continue
        status, cost, manifest, err = "failed", 0.0, None, None
        try:
            out = stages.run(slug, c["name"], c["topic"], pub, skip_render=skip_render, further_reading=[{k: f[k] for k in ('title', 'url')} | {'id': f['id']} for f in further], sources_report=report, resume=resume)
            status, cost = out["status"], float(out["cost_usd"]["total"])
            manifest = f"examples/generated/{slug}/manifest.json"
            if status == "failed":
                err = "; ".join(out.get("status_reasons") or []) or "pipeline failed"
        except gateway.QuotaExhausted as e:  # the key is spent: stop, record nothing for this concept
            log(event="quota_stop", concept=slug, error=str(e)[:200])
            return QUOTA_EXIT
        except gateway.LlmBudgetReached as e:
            _budget_stopped(st, slug, str(e), llm_before, t0)
            break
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
        if status == "ready" and not skip_render:
            from . import publish
            if publish.enabled():  # VIDEO_PUBLISH=1, default off
                publish_concepts([slug], False)
        done += 1
    return 0


def ready_concepts() -> list[str]:
    """Concepts whose generated manifest says ready (committed under examples/generated), by slug."""
    out = []
    for m in sorted((REPO / "examples/generated").glob("*/manifest.json")):
        if json.loads(m.read_text()).get("status") == "ready" and (m.parent / "spec.json").exists():
            out.append(m.parent.name)
    return out


def publish_concepts(concepts: list[str], dry: bool) -> int:
    """Publish ready videos to the media bucket; one failing video does not stop the rest."""
    from . import publish
    failed = []
    for slug in concepts:
        try:
            store: publish.Storage = publish.MemoryStorage() if dry else publish.media_storage()
            r = publish.publish(slug, store, dry_run=dry)
        except publish.PublishError as e:
            failed.append(slug)
            log(concept=slug, status="publish_refused", error=str(e)[:200])
            continue
        if dry:
            log(concept=slug, status="dry-run", version=r["version"], files=r["files"])
        else:
            log(concept=slug, status=r["status"], version=r["version"], uploaded=r["uploaded"], prefix=r["prefix"])
    return 1 if failed else 0


def voice_existing(concepts: list[str], max_n: int | None, language: str = "en", skip_render: bool = False) -> int:
    """Voice already-generated specs without redrafting: the canonical variant, per beat, then re-render the
    MP4 with audio and update manifest.json, run.json and the state db. Stops at the first tts_quota_reached."""
    from . import stages, voice
    if voice.provider_name() == "none":
        log(event="tts_off", detail="VIDEO_TTS_PROVIDER is none: nothing to voice")
        return 0
    from . import voicing
    st, done, failed = state(), 0, []
    for slug in concepts:
        if max_n is not None and done >= max_n:
            break
        w = stages.Work(slug)
        if not w.spec_path.exists():
            log(event="no_spec", concept=slug)
            continue
        t0 = time.time()
        gateway.new_run()
        try:
            out = stages.voice_stage(w, language=language)
        except Exception as e:  # one video must not stop the batch; the exit code reports it
            failed.append(slug)
            log(concept=slug, status="voice_failed", error=f"{type(e).__name__}: {str(e)[:200]}")
            continue
        if out.get("skipped"):
            return 0  # tts_quota_reached was logged by the stage; the rest would be refused too
        if out["spent_now_usd"] == 0 and w.results.get("render", {}).get("has_audio") and voicing.voiced_hash(slug) == out["text_hash"]:
            log(concept=slug, status="unchanged", voice="already voiced", cost_usd=0)
            continue
        if not skip_render:
            try:
                stages.render(w)
            except Exception as e:
                failed.append(slug)
                log(concept=slug, status="render_failed", error=f"{type(e).__name__}: {str(e)[:200]}")
                continue
        m = stages.manifest(w)
        secs = round(time.time() - t0, 1)
        ts = now().isoformat()
        st.execute("update explainer set cost_usd = coalesce(cost_usd,0) + ?, manifest = coalesce(manifest, ?) where concept=?", (out["spent_now_usd"], f"examples/generated/{slug}/manifest.json", slug))
        st.execute("insert into run_log(concept,day,ts,status,cost_usd,seconds) values(?,?,?,?,?,?)", (slug, ts[:10], ts, "voiced", out["spent_now_usd"], secs))
        st.commit()
        log(concept=slug, status="voiced", provider=out["provider"], voice=out["voice"], characters=out["characters"], audio_seconds=out["audio_seconds"], stt_seconds=out["stt_seconds"], cost_usd=out["cost_usd"], spent_now_usd=out["spent_now_usd"], video_seconds=m.get("video_seconds"), mp4=(m.get("render") or {}).get("mp4"))
        done += 1
    if failed:
        log(event="voice_batch_failures", concepts=failed)
    return 1 if failed else 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="interval_generate.worker")
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("due"); d.add_argument("--limit", type=int, default=10)
    y = sub.add_parser("daily")
    y.add_argument("--limit", type=int, default=10); y.add_argument("--dry-run", action="store_true")
    y.add_argument("--max-usd", type=float, default=0.50); y.add_argument("--skip-render", action="store_true")
    y.add_argument("--concept", default=None, help="only this concept slug"); y.add_argument("--force", action="store_true", help="regenerate even if sources are unchanged")
    y.add_argument("--resume", action="store_true", help="finish the existing draft (no plan, no new draft) with its saved sources")
    r = sub.add_parser("sources", help="resolve and print a concept's sources; no generation"); r.add_argument("slug")
    r.add_argument("--no-search", action="store_true", help="free layers + gate + sufficiency only; never call the paid web search")
    r.add_argument("--layers", default=None, help="comma list/order of free layers (default all; old behaviour: wikipedia-top1,allowlist)")
    r.add_argument("--passages", action="store_true", help="also print the kept passages")
    v = sub.add_parser("voice", help="voice already-generated videos (no redraft), re-render with audio")
    v.add_argument("--concept", default=None); v.add_argument("--ready", action="store_true", help="every ready video")
    v.add_argument("--max", type=int, default=None, help="at most N videos"); v.add_argument("--language", default="en"); v.add_argument("--skip-render", action="store_true")
    pb = sub.add_parser("publish", help="upload ready videos to the public media bucket (docs/publishing.md)")
    pb.add_argument("--concept", default=None); pb.add_argument("--ready", action="store_true", help="every ready video")
    pb.add_argument("--dry-run", action="store_true", help="list the keys and sizes; upload nothing")
    sub.add_parser("status")
    rv = sub.add_parser("review", help="the owner's decisions on needs_review videos (Q-P4.5-03)")
    rv.add_argument("action", choices=["list", "approve", "reject"]); rv.add_argument("concept", nargs="?")
    rv.add_argument("--note", default="", help="why (kept in the manifest)")
    a = ap.parse_args(argv)
    if a.cmd == "review":
        if a.action == "list":
            return review_list()
        if not a.concept:
            raise SystemExit("give the concept to approve or reject")
        return review_decide(a.concept, approve=a.action == "approve", note=a.note)
    if a.cmd == "due":
        for c in due(a.limit):
            print(f"{c['slug']:32} tagged={c['n_items']:<4} {c['reason']:17} newest={c['newest']}")
        return 0
    if a.cmd == "voice":
        if bool(a.concept) == a.ready:
            raise SystemExit("give exactly one of --concept X or --ready")
        return voice_existing([a.concept] if a.concept else ready_concepts(), a.max, a.language, a.skip_render)
    if a.cmd == "publish":
        if bool(a.concept) == a.ready:
            raise SystemExit("give exactly one of --concept X or --ready")
        return publish_concepts([a.concept] if a.concept else ready_concepts(), a.dry_run)
    if a.cmd == "status":
        st = state()
        print(f"{'concept':30} {'v':>2} {'status':12} {'last_run':26} {'cost':>8}  items  manifest/error")
        for r in st.execute("select * from explainer order by concept"):
            print(f"{r['concept']:30} {r['version']:>2} {r['status']:12} {str(r['last_run'])[:25]:26} {r['cost_usd']:>8.4f}  {len(json.loads(r['item_ids'] or '[]')):<5}  {r['manifest'] or r['error'] or ''} [{r['source_hash']}]")
        print(f"spent today: ${spent_today(st):.4f}")
        return 0
    if a.cmd == "sources":
        from . import sources
        try:
            c = next((c for c in tagged_concepts() if c["slug"] == a.slug), None)
        except Exception:  # database unreachable: fall back to the seed file
            c = None
        if not c:
            m = sources.concept_meta(a.slug)
            import yaml as _y
            raw = next((x for x in _y.safe_load(sources.CONCEPTS_YAML.read_text())["concepts"] if x["slug"] == a.slug), None)
            c = raw and {"slug": raw["slug"], "name": raw["name"], "topic": raw["topic"], "description": raw.get("description")}
        if not c:
            raise SystemExit(f"unknown concept {a.slug!r}")
        print(sources.summary(sources.resolve(c, search=not a.no_search, layers=a.layers.split(",") if a.layers else None), a.passages))
        print(f"further reading (links only): {[f['url'] for f in further_reading(a.slug)]}")
        return 0
    return daily(a.limit, a.dry_run, a.max_usd, a.skip_render, a.concept, a.force, a.resume)


if __name__ == "__main__":
    sys.exit(main())
