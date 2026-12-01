"""Quality evaluation of the explainer pipeline on a fixed concept set.

  python -m interval_generate.eval run [--set golden] [--parallel 3] [--label NAME] [--limit N] [--concept SLUG ...]
  python -m interval_generate.eval score LABEL        # rebuild the scorecard from what a run left on disk
  python -m interval_generate.eval compare A B        # deltas between two scorecards

`run` regenerates every concept with `worker daily --concept X --force` in its own subprocess (up to --parallel at
once; the worker's lock is per concept, see worker.daily), copies each concept's manifest, spec, ledger and critic
frames to eval/<label>/concepts/<slug>/, and writes eval/<label>/scorecard.json and scorecard.md.

The bar (owner, 2026-11-30), judged over the whole set:
  ready >= 80%; no factual error or diagram contradiction in a `ready` video; no text collision or off-canvas element;
  failed <= 5%; cost <= $0.02 and wall time <= 5 minutes per video (mean, with the worst one shown).
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

from .gateway import REPO

HERE = Path(__file__).resolve().parents[1]  # workers/generate
EVAL_DIR = HERE / "eval"
BAR = {"ready_pct": 80.0, "failed_pct": 5.0, "cost_usd": 0.02, "wall_seconds": 300.0}
COLLISION_KINDS = {"collision", "unreadable"}  # critic kinds that count as text collisions / off-canvas
STAGE_ORDER = ["sources", "plan", "draft", "repair", "factcheck", "review", "critic"]


# ---- the set ---------------------------------------------------------------------------------
def load_set(name: str) -> list[dict]:
    data = yaml.safe_load((HERE / f"{name}.yaml").read_text())
    from . import sources
    known = {c["slug"] for c in yaml.safe_load(sources.CONCEPTS_YAML.read_text())["concepts"]}
    missing = [c["slug"] for c in data["concepts"] if c["slug"] not in known]
    if missing:
        raise SystemExit(f"{name}.yaml names concepts that are not in concepts.yaml: {missing}")
    return data["concepts"]


def select_from(run_dir: Path, statuses: set[str]) -> list[str]:
    """Concepts an earlier eval run left in one of `statuses` (e.g. golden-4 re-runs what
    golden-3 did not get ready)."""
    out = []
    for f in sorted((run_dir / "concepts").glob("*/worker.json")):
        log = json.loads(f.read_text()).get("log") or {}
        if log.get("status") in statuses:
            out.append(f.parent.name)
    return out


# ---- running ---------------------------------------------------------------------------------
def run_one(slug: str, out: Path, timeout: int) -> dict:
    log = out / "logs" / f"{slug}.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    with log.open("w") as f:
        try:
            p = subprocess.run([sys.executable, "-m", "interval_generate.worker", "daily", "--concept", slug, "--force", "--limit", "1", "--max-usd", "1000"], cwd=HERE, stdout=f, stderr=subprocess.STDOUT, timeout=timeout)
            rc = p.returncode
        except subprocess.TimeoutExpired:
            rc = -9
    wall = round(time.time() - t0, 1)
    line = None
    for ln in reversed(log.read_text(errors="replace").splitlines()):
        if ln.startswith("{") and '"concept"' in ln or ln.startswith("{") and '"event"' in ln:
            try:
                line = json.loads(ln)
                break
            except ValueError:
                pass
    src = REPO / "examples/generated" / slug
    dst = out / "concepts" / slug
    if dst.exists():
        shutil.rmtree(dst)
    dst.mkdir(parents=True)
    for name in ("manifest.json", "spec.json", "run.json", "ledger.jsonl"):
        if (src / name).exists() and line and line.get("manifest"):  # only what THIS run made
            shutil.copy(src / name, dst / name)
    if (src / "critic").exists() and line and line.get("manifest"):
        shutil.copytree(src / "critic", dst / "critic")
    (dst / "worker.json").write_text(json.dumps({"returncode": rc, "wall_seconds": wall, "log": line}, indent=1))
    print(f"[eval] {slug}: {line.get('status') if line else 'no result'} in {wall}s (rc={rc})", flush=True)
    return {"slug": slug, "wall_seconds": wall, "returncode": rc}


# ---- scoring ---------------------------------------------------------------------------------
def _last_run_rows(ledger: Path) -> list[dict]:
    if not ledger.exists():
        return []
    rows = [json.loads(x) for x in ledger.read_text().splitlines() if x.strip()]
    run = rows[-1].get("run") if rows else None
    return [r for r in rows if r.get("run") == run]


def score_concept(slug: str, d: Path, why: str = "") -> dict:
    wk = json.loads((d / "worker.json").read_text()) if (d / "worker.json").exists() else {}
    m = json.loads((d / "manifest.json").read_text()) if (d / "manifest.json").exists() else None
    row: dict = {"concept": slug, "why": why, "wall_seconds": wk.get("wall_seconds")}
    if m is None:
        log = wk.get("log") or {}
        row.update(status="failed", reasons=[f"no manifest: worker {log.get('status') or log.get('event') or 'produced nothing'} (rc={wk.get('returncode')}) {log.get('reason') or log.get('detail') or log.get('error') or ''}".strip()], cost_usd=log.get("cost_usd") or 0.0)
        return row
    render = m.get("render") or {}
    status, reasons = m["status"], list(m.get("status_reasons") or [])
    if status != "failed" and render.get("status") != "ok":
        status = "failed"
        reasons.append(f"render {render.get('status', 'missing')}: {render.get('error') or render.get('reason') or ''}"[:200])
    fc, rv, qa, cr = m.get("factcheck") or {}, m.get("review") or {}, m.get("qa") or {}, m.get("critic") or {}
    qz = m.get("quiz") or {}
    ck = m.get("checks") or {}  # programmatic findings (qa.ts, on-screen consistency), same kinds as the critic's
    diagrams = {b: v.get("score") for b, v in (rv.get("diagrams") or {}).items()}
    rows = _last_run_rows(d / "ledger.jsonl")
    unpriced = sum(1 for r in rows if r.get("provider") == "azure" and not r.get("cost_usd") and r.get("ok", True))
    by_stage = {}
    for st, v in ((m.get("cost_usd") or {}).get("by_stage") or {}).items():
        key = st.split(" ")[0].split("-")[0]  # "sources-gate" -> sources, "repair-qa" -> repair, "draft (fallback)" -> draft
        by_stage[key] = round(by_stage.get(key, 0.0) + v["cost_usd"], 6)
    row.update(
        status=status,
        reasons=reasons,
        factcheck_mean=fc.get("mean_score"),
        weak_claims=len(fc.get("weak_claims") or []),
        factcheck_passed=fc.get("passed"),
        diagram_scores=diagrams,
        diagram_min=min((s for s in diagrams.values() if s is not None), default=None),
        qa_issues=dict(Counter(i.get("kind", "?") for i in qa.get("issues", []))),
        rights_rewrites=len(m.get("rights_paraphrased") or []),
        repair_rounds=m.get("repair_rounds", 0),
        video_seconds=m.get("video_seconds"),
        cost_usd=(m.get("cost_usd") or {}).get("total", 0.0),
        cost_by_stage=by_stage,
        quiz={"status": qz.get("status", "missing"), "valid": qz.get("valid", 0), "rounds": qz.get("rounds")},
        unpriced_calls=unpriced,
        critic={"model": cr.get("model"), "frames": len(cr.get("frames") or []), "blockers": cr.get("blockers"), "minors": cr.get("minors"), "errors": len(cr.get("errors") or []) if cr else None,
                "findings": [f"{x['severity']} {x['kind']} @{x['beat']} {x['t']}s: {x['explanation']}" for x in cr.get("findings", [])]} if cr else None,
        checks={"ran": bool(ck.get("qa_ran")), "findings": [f"{x['severity']} {x['kind']} @{x['beat']} {x['t']}s: {x['explanation']}" for x in ck.get("findings", [])]},
    )
    return row


def totals(rows: list[dict]) -> dict:
    n = len(rows) or 1
    ready = [r for r in rows if r["status"] == "ready"]
    failed = [r for r in rows if r["status"] == "failed"]
    pct = lambda k: round(100.0 * k / n, 1)
    # a ready video with a claim the fact-checker rated weak, or a diagram under the meaning threshold (0.6)
    factual = [r["concept"] for r in ready if r.get("weak_claims") or r.get("factcheck_passed") is False]
    # findings from the programmatic checks and, when it audited the video, the vision critic: same kinds
    found = lambda r: ((r.get("checks") or {}).get("findings") or []) + ((r.get("critic") or {}).get("findings") or [])
    diagram = [r["concept"] for r in ready if (r.get("diagram_min") is not None and r["diagram_min"] < 0.6)
               or any("contradiction" in f or "mislabel" in f for f in found(r) if f.startswith("blocker"))]
    unchecked = [r["concept"] for r in ready if not (r.get("checks") or {}).get("ran") and (not r.get("critic") or r["critic"].get("errors") == r["critic"].get("frames"))]
    collisions = [r["concept"] for r in rows if r.get("qa_issues") or any(f.startswith("blocker") and f.split()[1] in COLLISION_KINDS for f in found(r))]
    costs = [r["cost_usd"] for r in rows if r.get("cost_usd") is not None]
    walls = [r["wall_seconds"] for r in rows if r.get("wall_seconds") is not None]
    mean = lambda xs: round(sum(xs) / len(xs), 4) if xs else None
    stage_cost: dict[str, float] = {}
    for r in rows:
        for k, v in (r.get("cost_by_stage") or {}).items():
            stage_cost[k] = round(stage_cost.get(k, 0.0) + v, 6)
    reasons = Counter()
    for r in rows:
        if r["status"] != "ready":
            for x in r.get("reasons") or ["(no reason recorded)"]:
                reasons[re.sub(r"\d+(\.\d+)?", "N", re.sub(r"beat [\w-]+", "beat X", x))[:110]] += 1
    # a video whose quiz has fewer than 4 valid questions: its own reason, apart from the render checks
    quiz_bad = [r["concept"] for r in rows if r["status"] != "failed" and (r.get("quiz") or {}).get("status") != "ok"]
    quiz_why = Counter(re.sub(r"\d+", "N", x)[:90] for r in rows if r["status"] != "failed" for x in (r.get("reasons") or []) if x.startswith("quiz:"))
    bar = {
        "ready_pct": {"value": pct(len(ready)), "bar": f">= {BAR['ready_pct']}", "pass": pct(len(ready)) >= BAR["ready_pct"]},
        "factual_errors_in_ready": {"value": len(factual), "concepts": factual, "bar": "0", "pass": not factual},
        "diagram_contradictions_in_ready": {"value": len(diagram), "concepts": diagram, "bar": "0", "pass": not diagram},
        "text_collisions_or_offcanvas": {"value": len(collisions), "concepts": collisions, "bar": "0", "pass": not collisions},
        "failed_pct": {"value": pct(len(failed)), "bar": f"<= {BAR['failed_pct']}", "pass": pct(len(failed)) <= BAR["failed_pct"]},
        "cost_usd_per_video": {"value": mean(costs), "max": max(costs, default=None), "bar": f"<= {BAR['cost_usd']}", "pass": (mean(costs) or 0) <= BAR["cost_usd"]},
        "wall_seconds_per_video": {"value": mean(walls), "max": max(walls, default=None), "bar": f"<= {BAR['wall_seconds']:.0f}", "pass": (mean(walls) or 0) <= BAR["wall_seconds"]},
    }
    return {
        "concepts": len(rows), "ready": len(ready), "needs_review": sum(1 for r in rows if r["status"] == "needs_review"), "failed": len(failed),
        "bar": bar, "all_pass": all(v["pass"] for v in bar.values()),
        "cost_by_stage": dict(sorted(stage_cost.items(), key=lambda kv: -kv[1])), "cost_total": round(sum(costs), 4),
        "unpriced_model_calls": sum(r.get("unpriced_calls", 0) for r in rows),
        "ready_but_critic_did_not_run": unchecked,
        "top_failure_reasons": reasons.most_common(10),
        "quiz_incomplete": {"count": len(quiz_bad), "concepts": quiz_bad, "reasons": quiz_why.most_common(5)},
    }


def build(label: str, why: dict[str, str] | None = None, wall_total: float | None = None) -> dict:
    out = EVAL_DIR / label
    why = why or {}
    slugs = sorted(p.name for p in (out / "concepts").iterdir())
    rows = [score_concept(s, out / "concepts" / s, why.get(s, "")) for s in slugs]
    card = {"label": label, "made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "wall_total_seconds": wall_total, "totals": totals(rows), "concepts": rows}
    (out / "scorecard.json").write_text(json.dumps(card, indent=2) + "\n")
    (out / "scorecard.md").write_text(markdown(card))
    return card


def markdown(card: dict) -> str:
    t = card["totals"]
    L = [f"# Scorecard {card['label']}", "", f"{t['concepts']} concepts: {t['ready']} ready, {t['needs_review']} needs_review, {t['failed']} failed. "
         f"Bar: **{'PASS' if t['all_pass'] else 'FAIL'}**." + (f" Wall time for the set: {card['wall_total_seconds']:.0f}s." if card.get("wall_total_seconds") else ""), "", "## The bar", "", "| metric | value | bar | |", "|---|---|---|---|"]
    for k, v in t["bar"].items():
        extra = f" (max {v['max']})" if "max" in v else (f" {v['concepts']}" if v.get("concepts") else "")
        L.append(f"| {k} | {v['value']}{extra} | {v['bar']} | {'pass' if v['pass'] else 'FAIL'} |")
    L += ["", f"Cost total ${t['cost_total']}; per stage: " + ", ".join(f"{k} ${v}" for k, v in t["cost_by_stage"].items()) + f". Model calls priced at 0 (Azure with no AZURE_PRICE_IN/OUT): {t['unpriced_model_calls']}.", ""]
    if t["ready_but_critic_did_not_run"]:
        L += [f"Ready but never frame-checked: {t['ready_but_critic_did_not_run']}", ""]
    qi = t["quiz_incomplete"]
    L += [f"Quiz (4 questions each): {qi['count']} of {t['concepts']} without 4 valid questions {qi['concepts'] or ''}" + "".join(f"; {n}x {r}" for r, n in qi["reasons"]), ""]
    L += ["## Top failure reasons", ""] + ([f"{n}x {r}" for r, n in t["top_failure_reasons"]] or ["none"]) + ["", "## Per concept", "",
          "| concept | status | factcheck mean/weak | diagram scores | QA issues | rights rw | repairs | video s | cost $ | wall s | critic B/m |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in card["concepts"]:
        c = r.get("critic")
        ds = ", ".join(f"{b}:{s}" for b, s in (r.get("diagram_scores") or {}).items()) or "-"
        L.append(f"| {r['concept']} | {r['status']} | {r.get('factcheck_mean')}/{r.get('weak_claims')} | {ds} | {r.get('qa_issues') or '-'} | {r.get('rights_rewrites')} | {r.get('repair_rounds')} | {r.get('video_seconds')} | {r.get('cost_usd')} | {r.get('wall_seconds')} | {f'{c['blockers']}/{c['minors']}' if c else '-'} |")
    L += ["", "## Reasons and critic findings", ""]
    for r in card["concepts"]:
        bits = list(r.get("reasons") or []) + [f"check: {x}" for x in ((r.get("checks") or {}).get("findings") or [])] + [f"critic: {x}" for x in ((r.get("critic") or {}).get("findings") or [])]
        if bits:
            L += [f"**{r['concept']}** ({r['status']})", ""] + [f"- {b}" for b in bits] + [""]
    return "\n".join(L) + "\n"


def compare(a: str, b: str) -> str:
    A, B = (json.loads((EVAL_DIR / x / "scorecard.json").read_text()) for x in (a, b))
    out = [f"{a} -> {b}", ""]
    for k, v in B["totals"]["bar"].items():
        o = A["totals"]["bar"][k]
        d = (v["value"] - o["value"]) if isinstance(v["value"], (int, float)) and isinstance(o["value"], (int, float)) else None
        out.append(f"{k:34} {o['value']!s:>9} -> {v['value']!s:<9} {'(%+.4g)' % d if d is not None else ''}  {'pass' if o['pass'] else 'FAIL'} -> {'pass' if v['pass'] else 'FAIL'}")
    out += ["", "per concept (status, factcheck mean, cost):"]
    ca, cb = {r["concept"]: r for r in A["concepts"]}, {r["concept"]: r for r in B["concepts"]}
    for s in sorted(set(ca) | set(cb)):
        x, y = ca.get(s), cb.get(s)
        out.append(f"  {s:26} {x['status'] if x else '-':>12} -> {y['status'] if y else '-':<12} fc {x.get('factcheck_mean') if x else '-'} -> {y.get('factcheck_mean') if y else '-'}  cost {x.get('cost_usd') if x else '-'} -> {y.get('cost_usd') if y else '-'}")
    for k in sorted(set(A["totals"]["cost_by_stage"]) | set(B["totals"]["cost_by_stage"])):
        out.append(f"  stage {k:12} ${A['totals']['cost_by_stage'].get(k, 0)} -> ${B['totals']['cost_by_stage'].get(k, 0)}")
    return "\n".join(out)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="interval_generate.eval")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--set", default="golden"); r.add_argument("--parallel", type=int, default=3); r.add_argument("--max-usd", type=float, default=1.0, help="stop starting concepts once the run has spent this much (default $1)")
    r.add_argument("--label", default=None); r.add_argument("--limit", type=int, default=None)
    r.add_argument("--concept", action="append", help="only these slugs (repeatable)")
    r.add_argument("--from-run", default=None, help="only concepts an earlier run (label) left in --statuses")
    r.add_argument("--statuses", default="needs_review,failed,skipped", help="with --from-run (comma list)")
    r.add_argument("--timeout", type=int, default=1800, help="seconds per concept before it is killed")
    s = sub.add_parser("score"); s.add_argument("label")
    c = sub.add_parser("compare"); c.add_argument("a"); c.add_argument("b")
    a = ap.parse_args(argv)
    if a.cmd == "compare":
        print(compare(a.a, a.b))
        return 0
    if a.cmd == "score":
        print(markdown(build(a.label)))
        return 0
    items = load_set(a.set)
    if a.concept:
        items = [c for c in items if c["slug"] in a.concept]
    if a.from_run:
        keep = set(select_from(EVAL_DIR / a.from_run, set(a.statuses.split(","))))
        items = [c for c in items if c["slug"] in keep]
    if a.limit:
        items = items[: a.limit]
    label = a.label or time.strftime("%Y%m%d-%H%M%S")
    out = EVAL_DIR / label
    out.mkdir(parents=True, exist_ok=True)
    print(f"[eval] {label}: {len(items)} concepts, {a.parallel} at a time", flush=True)
    t0 = time.time()
    import threading
    quota = threading.Event()  # a worker exited 3: the provider key is spent

    spent = {"usd": 0.0}
    lock = threading.Lock()
    over = threading.Event()  # --max-usd reached: no new concepts start (running ones finish)

    def one(c: dict) -> None:
        if quota.is_set() or over.is_set():
            return
        r = run_one(c["slug"], out, a.timeout)
        if r.get("returncode") == 3:
            quota.set()
        try:
            line = json.loads((out / "concepts" / c["slug"] / "worker.json").read_text()).get("log") or {}
        except (OSError, ValueError):
            line = {}
        with lock:
            spent["usd"] += float(line.get("cost_usd") or 0.0)
            if spent["usd"] >= a.max_usd:
                over.set()

    with ThreadPoolExecutor(max_workers=max(1, a.parallel)) as ex:
        list(ex.map(one, items))
    if over.is_set():
        print(f"[eval] {label}: stopped at the spend cap (${spent['usd']:.3f} >= ${a.max_usd}); scoring the concepts that ran.", flush=True)
    if quota.is_set():
        print(f"[eval] {label}: ABORTED, a model provider refused for quota (key spend limit). No scorecard: these would not be quality results. See {out}/logs.", flush=True)
        return 3
    ran = [c for c in items if (out / "concepts" / c["slug"]).exists()]  # a capped run scores what ran
    card = build(label, {c["slug"]: c["why"] for c in ran}, round(time.time() - t0, 1))
    print((out / "scorecard.md").read_text())
    return 0


if __name__ == "__main__":
    sys.exit(main())
