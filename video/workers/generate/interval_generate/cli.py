"""python -m interval_generate run --concept rate-limiting --title "Rate limiting" --family system-design --sources sources.json"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from . import stages
from .gateway import load_api_key


def _sources(p: str) -> list[dict]:
    return json.loads(Path(p).read_text())


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="interval_generate")
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common(p, sources=False):
        p.add_argument("--concept", required=True)
        p.add_argument("--title", default="")
        p.add_argument("--family", default="system-design")
        if sources:
            p.add_argument("--sources", required=True, help="JSON: [{title,url,passages:[...]}]")

    r = sub.add_parser("run", help="all stages")
    common(r, True)
    r.add_argument("--max-draft-calls", type=int, default=6, help="draft + repair calls (1 + 5 repair rounds; Azure drafting is free)")
    r.add_argument("--max-factcheck-calls", type=int, default=1)
    r.add_argument("--factcheck", choices=["decisions", "llm"], default="decisions")
    r.add_argument("--prereqs", default="", help="comma list of slug or slug:Name prerequisite candidates (default: Interval's concept seeds)")
    r.add_argument("--skip-render", action="store_true")
    r.add_argument("--render-timeout", type=int, default=900)
    r.add_argument("--vision", action="store_true", default=None, help="also run the vision frame audit on the rendered MP4 (default: only the VIDEO_CRITIC_SAMPLE share of concepts)")
    r.add_argument("--tts", choices=["none", "deepgram", "sarvam"], default=None)
    d = sub.add_parser("draft"); common(d, True)
    v = sub.add_parser("validate", help="schema + zod rules + personalize every scenario x level"); common(v); v.add_argument("--sources")
    q = sub.add_parser("qa"); common(q)
    f = sub.add_parser("factcheck"); common(f, True); f.add_argument("--factcheck", choices=["decisions", "llm"], default="decisions")
    pl = sub.add_parser("plan", help="decision-model plan: tech slots, scenarios, prerequisites, Manim scene"); common(pl, True); pl.add_argument("--prereqs", default="")
    rv = sub.add_parser("review", help="decision-model review: predict check, levels/priorities, rights"); common(rv, True)
    qz = sub.add_parser("quiz", help="4 multiple-choice questions on the concept, into the existing spec.json"); common(qz)
    qz.add_argument("--sources", help="default: state/runs/<concept>/sources.json"); qz.add_argument("--rounds", type=int, default=stages.QUIZ_ROUNDS)
    g = sub.add_parser("geometry"); common(g)
    t = sub.add_parser("voice"); common(t); t.add_argument("--tts", choices=["none", "deepgram", "sarvam"]); t.add_argument("--language", default="en")
    rd = sub.add_parser("render"); common(rd); rd.add_argument("--timeout", type=int, default=900)
    m = sub.add_parser("manifest"); common(m)
    a = ap.parse_args(argv)

    load_api_key()  # only OPENROUTER_API_KEY; never printed
    if a.cmd == "run":
        out = stages.run(a.concept, a.title or a.concept, a.family, _sources(a.sources), max_draft_calls=a.max_draft_calls, max_factcheck_calls=a.max_factcheck_calls, factcheck_mode=a.factcheck, prereqs=[p for p in a.prereqs.split(',') if p.strip()] or None, skip_render=a.skip_render, tts=a.tts, render_timeout=a.render_timeout, vision=a.vision)
        print(json.dumps({"status": out["status"], "total_usd": out["cost_usd"]["total"], "manifest": f"examples/generated/{a.concept}/manifest.json"}))
        return 0 if out["status"] != "failed" else 1
    w = stages.Work(a.concept, a.title or a.concept, a.family)
    if a.cmd == "draft":
        left = [1]; stages.draft(w, _sources(a.sources), left); print(w.spec_path)
    elif a.cmd == "validate":
        iss = stages.validate(w, _sources(a.sources) if a.sources else None); print(json.dumps({"ok": not iss, "issues": iss}, indent=1))
        return 0 if not iss else 1
    elif a.cmd == "qa":
        res = stages.qa(w); print(json.dumps(res, indent=1)); return 0 if res["ok"] else 1
    elif a.cmd == "factcheck":
        res = stages.factcheck(w, _sources(a.sources), a.factcheck); print(json.dumps({k: v for k, v in res.items() if k != "detail"}, indent=1))
    elif a.cmd == "plan":
        print(json.dumps(stages.plan(w, _sources(a.sources), [p for p in a.prereqs.split(",") if p.strip()] or None), indent=1))
    elif a.cmd == "review":
        print(json.dumps(stages.review(w, _sources(a.sources)), indent=1))
    elif a.cmd == "quiz":
        res = stages.quiz(w, _sources(a.sources) if a.sources else None, a.rounds); stages.manifest(w)
        print(json.dumps({k: v for k, v in res.items() if k != "rounds_log"}, indent=1))
        return 0
    elif a.cmd == "geometry":
        print(json.dumps(stages.geometry(w), indent=1))
    elif a.cmd == "voice":
        print(json.dumps({k: v for k, v in stages.voice_stage(w, a.tts, a.language).items() if k != "beats"}, indent=1))
    elif a.cmd == "render":
        print(json.dumps(stages.render(w, a.timeout), indent=1))
    elif a.cmd == "manifest":
        print(json.dumps(stages.manifest(w), indent=1))
    return 0
