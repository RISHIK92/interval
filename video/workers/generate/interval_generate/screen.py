"""Semantic consistency of what is on screen, judged in text (no images).

`resolve.ts --screen-facts` lists, per beat, every on-screen fact as text, from the resolved core/general
variant. This module turns that list into decision questions (merged into review()'s one decide call) and
reads the answers back as repair issues:

  a. every number shown agrees with the narration and with the other numbers (per-node rate = total / nodes)
  b. every component is labelled as what it is in the narration (no spec, format or unrelated tool as a label)
  c. counts drawn (members, copies) match the counts stated in labels and narration

A question below SCREEN_MIN is a failure; a choice question over the beat's distinct facts names the fact
most in conflict. The issue carries the beat, the fact and the conflict, for the one repair round.
"""
from __future__ import annotations

SCREEN_MIN = 0.6
MAX_FACTS = 40  # distinct facts offered as choices per beat
QUESTIONS = {
    "a": ("numbers", "Does every number shown on screen agree with the narration and with the other numbers on screen (for example a per-node rate equals the total divided by the number of nodes, a count in a label equals the number of shapes drawn)?",
          "a number on screen contradicts the narration or another number"),
    "b": ("labels", "Is every component labelled as what it is in the narration (no spec, format, standard or unrelated tool used as the label of a component that the narration describes as something else)?",
          "a component is labelled as something it is not"),
    "c": ("counts", "Do the counts drawn (members of a group or pool, copies of a server) match the counts stated in the labels and in the narration?",
          "a count drawn does not match the count stated in a label or in the narration"),
}
_SKIP = ("traffic dots flow",)


def _distinct(lines: list[str]) -> list[str]:
    seen, out = set(), []
    for ln in lines:
        if ln not in seen and not ln.startswith(_SKIP):
            seen.add(ln); out.append(ln)
    return out


def beat_lines(f: dict) -> list[str]:
    """Distinct fact lines of one beat; the most informative first (labels, counts, numbers before shapes)."""
    lines = f.get("lines") or [ln for st in f.get("steps") or [] for ln in st["lines"]]
    rank = lambda s: 0 if s.startswith(("status label", "count:", "arrow", "math", "callout", "card", "line", "footer", "item", "load meter")) else 1
    return sorted(_distinct(lines), key=rank)[:MAX_FACTS]


def checkable(f: dict) -> bool:
    return f["kind"] in ("diagram", "math", "cards", "hook", "checklist") and bool(beat_lines(f))


def screen_state(payload: dict) -> dict:
    """The part of the decision STATE the questions refer to."""
    on = {}
    for f in payload["facts"]:
        if not checkable(f):
            continue
        if f.get("steps"):
            on[f["beat"]] = [{"step": st["step"], "narrator_says": st["said"], "on_screen": st["lines"]} for st in f["steps"]]
        else:
            on[f["beat"]] = {"on_screen": f["lines"]}
    nums = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in payload.get("numbers", {}).items()}
    return {"on_screen_facts": on, "worked_example_numbers": nums}


def screen_questions(payload: dict) -> dict[str, dict]:
    q: dict[str, dict] = {}
    for f in payload["facts"]:
        if not checkable(f):
            continue
        bid = f["beat"]
        ask = f"For the beat \"{bid}\", the narrator says: \"{f['narration']}\"\nSTATE.on_screen_facts[\"{bid}\"] lists, step by step, everything drawn on screen during it, and STATE.worked_example_numbers the numbers of the worked example.\n"
        for key, (_, text, _) in QUESTIONS.items():
            if key != "a" and f["kind"] != "diagram":
                continue  # components and counts exist only in diagrams
            q[f"screen-{key}:{bid}"] = {"type": "noul", "instructions": ask + text, "criteria": {"true": "Yes, nothing on screen conflicts with this", "false": "No, at least one thing on screen conflicts with this"}}
        facts = beat_lines(f)
        crit = {f"F{i + 1}": ln for i, ln in enumerate(facts)}
        crit["none"] = "Nothing conflicts"
        q[f"screen-fact:{bid}"] = {"type": "choice", "instructions": ask + "Which single on-screen fact conflicts most with the narration or with the other facts (a wrong number, a wrong label, a wrong count)?", "criteria": crit}
    return q


def screen_results(d, payload: dict) -> dict[str, dict]:
    """Per beat: {"a": p, "b": p, "c": p, "fact": text|None, "issues": [{"path", "message", "kind"}]}; d is a gateway Decision."""
    out: dict[str, dict] = {}
    for f in payload["facts"]:
        if not checkable(f):
            continue
        bid = f["beat"]
        res: dict = {"issues": []}
        for key in QUESTIONS:
            name = f"screen-{key}:{bid}"
            if name in d.answers:
                res[key] = round(d.noul(name), 3)
        failed = [k for k in QUESTIONS if k in res and res[k] < SCREEN_MIN]
        facts = beat_lines(f)
        if failed:
            pick, probs = d.choice(f"screen-fact:{bid}")
            res["fact"] = facts[int(pick[1:]) - 1] if pick.startswith("F") and pick[1:].isdigit() and 0 < int(pick[1:]) <= len(facts) else None
            for k in failed:
                _, _, what = QUESTIONS[k]
                at = f" The fact most in conflict: {res['fact']}." if res["fact"] else ""
                res["issues"].append({"path": f"beats/{bid}/visual", "check": k, "kind": {"a": "contradiction", "b": "mislabel", "c": "contradiction"}[k], "score": res[k], "fact": res["fact"],
                                      "message": f"on-screen consistency (score {res[k]}): {what}.{at} Narration: \"{f['narration']}\". Change the drawn labels, values or shape counts (use {{=expr}} from the vars so numbers agree) until the picture states what the narration says."})
        out[bid] = res
    return out


def finding_lines(res: dict[str, dict]) -> list[dict]:
    """The issues as scorecard findings, in the critic's shape (severity, kind, beat, explanation)."""
    return [{"severity": "blocker", "kind": i["kind"], "beat": b, "t": 0.0, "explanation": i["message"][:300], "source": "screen"} for b, r in res.items() for i in r["issues"]]


# qa.ts issue kind -> the critic's finding kind, so the scorecard's bar metrics read both the same way.
QA_KIND = {"overlap": "collision", "line-through-text": "collision", "offcanvas": "unreadable", "cut-off": "unreadable", "unreadable": "unreadable",
           "clutter": "clutter", "arrow-clutter": "clutter", "density": "clutter", "crowded": "clutter", "dead-invariant": "contradiction", "blank-visual": "other"}


def qa_findings(qa_res: dict | None) -> list[dict]:
    return [{"severity": "blocker", "kind": QA_KIND.get(i["kind"], "other"), "beat": i["beat"], "t": i["t"], "explanation": i["message"][:300], "source": f"qa:{i['kind']}"} for i in (qa_res or {}).get("issues", [])]


def main(argv: list[str] | None = None) -> int:
    """`python -m interval_generate.screen examples/generated/<concept>/spec.json [--facts]`: the on-screen checks alone
    (qa.ts + one decision call over the screen questions) on an existing spec. --facts prints the facts and exits."""
    import argparse, json, tempfile
    from pathlib import Path
    from . import stages
    from .gateway import Ledger, decide, load_api_key
    ap = argparse.ArgumentParser(prog="interval_generate.screen")
    ap.add_argument("spec"); ap.add_argument("--facts", action="store_true")
    a = ap.parse_args(argv)
    spec = str(Path(a.spec).resolve())
    payload = stages._node("resolve.ts", spec, "--screen-facts")
    if a.facts:
        print(json.dumps(payload, indent=1)); return 0
    load_api_key()
    qa = stages._node("qa.ts", spec)
    for f in qa_findings(qa):
        print(f"QA {f['beat']:14} {f['kind']:13} {f['explanation'][:200]}")
    d = decide(ledger=Ledger(Path(tempfile.mkdtemp()) / "ledger.jsonl"), stage="review", state={"concept": json.loads(Path(spec).read_text())["title"], **screen_state(payload)}, questions=screen_questions(payload))
    res = screen_results(d, payload)
    for b, r in res.items():
        print(f"SCREEN {b:14} a={r.get('a')} b={r.get('b')} c={r.get('c')}" + (f"  fact: {r['fact']}" if r.get("fact") else ""))
    print(f"model={d.model} cost=${d.cost_usd:.6f} questions={len(d.answers)} seconds={d.seconds}")
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main())
