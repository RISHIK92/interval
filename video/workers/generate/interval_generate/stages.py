"""Pipeline stages. Each is a function over a Work directory (examples/generated/<concept>/)."""
from __future__ import annotations

import json
from typing import Any
import math
import os
import re
import random
import resource
import shutil
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

from interval_video_spec import validate_explainer

from . import gateway, prompts, quiz as quizrules, screen, voice
from .gateway import REPO, Ledger, ModelError, complete, decide, list_models, model_for, parse_json

CORE = REPO.parent / "packages/video-core"  # in the monorepo workspace (ADR-0064)
REMOTION = REPO / "packages/remotion"
MANIM_PY = REPO / "workers/manim/.venv/bin/python"
FACTCHECK_THRESHOLD = float(os.environ.get("FACTCHECK_THRESHOLD", "0.8"))
CLAIM_MIN = 0.7  # a narration claim below this needs review
GENERAL_MIN = 0.5  # a sentence below this is an instruction, a set-up or a picture description
SLOT_MIN, PREREQ_MIN, PREDICT_MIN = 0.6, 0.5, 0.6
DIAGRAM_MIN = 0.6  # a diagram beat that depicts its narration less than this is repaired (api-gateway: partitioning drawn as redundancy)
DIAGRAM_PROBLEMS = {
    "none": "The diagram depicts the narration faithfully",
    "topology": "Topology contradicts the narration: the arrows connect the wrong things (e.g. replicas that each serve only part of the clients or services, which is partitioning, not redundancy)",
    "failure": "A failure or its handling is not shown: a failed component is not marked dead, or traffic does not reroute to the survivors, or arrows/flows still go to the dead component",
    "component": "A shape or label is the wrong component for what the narration names",
    "missing": "Something the narration relies on is missing from the diagram",
}
TECH_MIN = 0.8  # a tech slot option must BE the thing (api-gateway got 'OpenAPI and Swagger')
MAX_CITATIONS = 8  # the spec's sources limit (spec.ts, AI-3); reference layers come first
MAX_SECONDS = 120  # longer videos go to human review
APPLY_MIN = 0.7  # a level/priority decision is written back only when the model is this sure
INTERVAL_SEEDS = REPO.parent / "workers/jobs/seeds"
SCENARIO_DOMAINS = {
    "ecommerce": "an online shop: carts, checkout, catalogue, orders",
    "gaming": "online games: players, matches, leaderboards, game servers",
    "fintech": "payments and banking: transfers, cards, ledgers, fraud checks",
    "social": "a social network: feeds, posts, follows, messages",
    "media": "streaming and publishing: video, audio, articles, CDNs",
}
_STOP = {"the", "a", "of", "and", "to", "in", "for", "is", "what", "how", "your", "with", "on", "it"}


@dataclass
class Work:
    concept: str
    title: str = ""
    family: str = "system-design"
    root: Path = field(default=None)  # type: ignore[assignment]
    results: dict = field(default_factory=dict)
    layout_unsolved: list = field(default_factory=list)  # what the layout solver could not fix in the latest spec

    def __post_init__(self) -> None:
        self.root = self.root or REPO / "examples/generated" / self.concept
        self.root.mkdir(parents=True, exist_ok=True)
        self.ledger = Ledger(self.root / "ledger.jsonl")
        f = self.root / "run.json"
        if f.exists():
            self.results = json.loads(f.read_text())

    @property
    def spec_path(self) -> Path:
        return self.root / "spec.json"

    def spec(self) -> dict:
        return json.loads(self.spec_path.read_text())

    def save(self, **kv: object) -> None:
        self.results.update(kv)
        (self.root / "run.json").write_text(json.dumps(self.results, indent=2) + "\n")


def _node(script: str, *args: str, timeout: int = 240) -> dict:
    r = subprocess.run(["npx", "tsx", f"scripts/{script}", *args], cwd=CORE, capture_output=True, text=True, timeout=timeout)
    line = next((ln for ln in reversed(r.stdout.splitlines()) if ln.startswith("{")), None)
    if line is None:
        raise RuntimeError(f"{script} failed: {(r.stderr or r.stdout)[-600:]}")
    return json.loads(line)


# Frame-QA kinds that are geometry: the solver (solve.ts) owns them, so the model only hears about what it could not fix.
LAYOUT_KINDS = {"overlap", "offcanvas", "line-through-text", "arrow-clutter", "clutter", "crowded", "cut-off", "density", "unreadable"}


def solve_layout(w: Work, stage: str) -> dict:
    """Deterministic layout solver over spec.json, before validate/QA (it rewrites at/size/labels/repeat in place).
    Its `unsolved` are the only layout problems the model is told about; changes and unsolved are logged in run.json."""
    try:
        res = _node("solve.ts", str(w.spec_path), timeout=900)
    except (RuntimeError, subprocess.TimeoutExpired) as e:  # an unparsable spec is the validator's to report
        res = {"changes": [], "unsolved": [], "error": str(e)[:300]}
    w.layout_unsolved = res["unsolved"]
    w.results.setdefault("layout_solver", []).append({"round": len(w.results.get("layout_solver", [])), "stage": stage, "changes": res["changes"], "unsolved": res["unsolved"], **({"error": res["error"]} if "error" in res else {})})
    w.save()
    return res


def qa_issues(w: Work, qa_res: dict) -> list[dict]:
    """QA findings as repair issues: non-layout ones (blank visual, dead invariant, contrast) as they are, layout ones only as
    the solver's prescriptive unsolved messages. If QA still reports layout problems the solver did not list, those are kept."""
    keep = [i for i in qa_res["issues"] if i["kind"] not in LAYOUT_KINDS or "contrast" in i["message"]]
    out = [{"path": f"qa/{i['beat']}@{i['t']}s", "message": i["message"]} for i in keep]
    out += [{"path": f"qa/{u['beat']}@layout", "message": u["message"]} for u in w.layout_unsolved]
    if not out:
        out = [{"path": f"qa/{i['beat']}@{i['t']}s", "message": i["message"]} for i in qa_res["issues"]]
    return out


# ---- a. draft -------------------------------------------------------------------------
def draft(w: Work, sources: list[dict], max_calls_left: list[int]) -> dict:
    msgs = prompts.draft_messages(w.concept, w.title, w.family, sources, w.results.get("plan"), w.results.get("further_reading"))
    (w.root / "draft.prompt.json").write_text(json.dumps(msgs[1:], indent=1))
    schema = None
    if os.environ.get("EXPLAINER_STRUCTURED") == "1":
        schema = json.loads((CORE / "schema/explainer.schema.json").read_text())
    return _spec_call(w, msgs, "draft", max_calls_left, schema)


ARROW_LABEL_MAX = 20  # spec.ts


def normalize_spec(spec: dict) -> tuple[dict, list[str]]:
    """Fixes code can make without the model, before validation (golden-2: websockets failed
    5 repair rounds on these): arrow labels over the limit are cut at a word boundary, and a
    second arrow joining the same pair of shapes is merged into the first (a response rides
    its request's arrow back), its label kept and steps pointed at the survivor."""
    changes: list[str] = []
    # Slot values carry no article: the narration supplies it ("A {lock} is placed"), and a
    # default of "a lock" read "A a lock" (race-conditions).
    art = re.compile(r"^(?:a|an|the)\s+", re.I)
    for sl in spec.get("slots") or []:
        if not isinstance(sl, dict):
            continue
        for key in ("default", "options"):
            vals = sl.get(key)
            fixed = [art.sub("", v) if isinstance(v, str) else v for v in vals] if isinstance(vals, list) else art.sub("", vals) if isinstance(vals, str) else vals
            if fixed != vals:
                sl[key] = fixed
                changes.append(f"slot {sl.get('id')}: dropped the article from its {key}")
    # A variable written as a slot ({keys} for {=keys|int}) becomes a formula: int when every
    # scenario's value is whole, else 1dp (golden-3: three quizzes were rejected for this).
    names = set(spec.get("vars") or {}) | set(spec.get("derived") or {})
    names -= {sl.get("id") for sl in spec.get("slots") or [] if isinstance(sl, dict)}
    if names:
        values = [spec.get("vars") or {}] + [sc.get("vars") or {} for sc in spec.get("scenarios") or [] if isinstance(sc, dict)]
        whole = {n: all(float(v.get(n, 0)).is_integer() for v in values if isinstance(v.get(n, 0), (int, float))) for n in names}
        vpat = re.compile(r"\{(" + "|".join(map(re.escape, sorted(names))) + r")\}")

        def vfix(x: object) -> object:
            if isinstance(x, str):
                for m in vpat.finditer(x):
                    changes.append(f"{{{m.group(1)}}} -> formula")
                return vpat.sub(lambda m: f"{{={m.group(1)}|{'int' if whole[m.group(1)] else '1dp'}}}", x)
            if isinstance(x, list):
                return [vfix(i) for i in x]
            if isinstance(x, dict):
                return {k: vfix(v) for k, v in x.items()}
            return x

        spec["beats"] = vfix(spec.get("beats") or [])
        if isinstance(spec.get("quiz"), list):
            spec["quiz"] = vfix(spec["quiz"])
    # A scenario word written as a slot ({thing} for {w:thing}) is rewritten everywhere.
    words = {k for sc in spec.get("scenarios") or [] if isinstance(sc, dict) for k in (sc.get("words") or {})}
    slots = {sl.get("id") for sl in spec.get("slots") or [] if isinstance(sl, dict)}
    misused = words - slots
    if misused:
        pat = re.compile(r"\{(" + "|".join(map(re.escape, sorted(misused))) + r")\}")

        def fix(x: object) -> object:
            if isinstance(x, str):
                for m in pat.finditer(x):
                    changes.append(f"{{{m.group(1)}}} -> {{w:{m.group(1)}}}")
                return pat.sub(r"{w:\1}", x)
            if isinstance(x, list):
                return [fix(i) for i in x]
            if isinstance(x, dict):
                return {k: fix(v) for k, v in x.items()}
            return x

        spec["beats"] = fix(spec.get("beats") or [])
        if isinstance(spec.get("quiz"), list):
            spec["quiz"] = fix(spec["quiz"])
    for b in spec.get("beats") or []:
        v = b.get("visual") if isinstance(b, dict) else None
        if not isinstance(v, dict) or v.get("kind") != "diagram" or not isinstance(v.get("diagram"), dict):
            continue
        kept: list[dict] = []
        renamed: dict[str, str] = {}
        for a in v["diagram"].get("arrows") or []:
            if not isinstance(a, dict):
                continue
            twin = next((k for k in kept if {k.get("from"), k.get("to")} == {a.get("from"), a.get("to")}), None)
            if twin is not None:
                renamed[f"{a.get('from')}->{a.get('to')}"] = f"{twin['from']}->{twin['to']}"
                if a.get("label") and not twin.get("label"):
                    twin["label"] = a["label"]
                changes.append(f"beat {b.get('id')}: merged arrow {a.get('from')}->{a.get('to')} into {twin['from']}->{twin['to']}")
                continue
            kept.append(a)
        for a in kept:
            lab = a.get("label")
            if isinstance(lab, str) and len(lab) > ARROW_LABEL_MAX:
                cut = lab[: ARROW_LABEL_MAX + 1].rsplit(" ", 1)[0].rstrip(" ,;:-") or lab[:ARROW_LABEL_MAX]
                a["label"] = cut[:ARROW_LABEL_MAX]
                changes.append(f"beat {b.get('id')}: arrow label \"{lab}\" cut to \"{a['label']}\"")
        v["diagram"]["arrows"] = kept
        if renamed:
            for st in v.get("steps") or []:
                for key in ("show", "hide", "highlight"):
                    if isinstance(st.get(key), list):
                        st[key] = list(dict.fromkeys(renamed.get(x, x) for x in st[key]))
    return spec, changes


def normalize_question(spec: dict, q: Any) -> None:
    """A quiz question gets the same normalizer fixes as the spec ({keys} -> {=keys|int}) before
    it is checked, so its length is measured on the text that is saved."""
    mini = {k: spec.get(k) for k in ("vars", "derived", "slots", "scenarios")} | {"beats": [], "quiz": [{"stem": q.stem, "options": list(q.options), "explain": q.explain}]}
    out, _ = normalize_spec(mini)
    item = out["quiz"][0]
    q.stem, q.options, q.explain = item["stem"], list(item["options"]), item["explain"]


def _spec_call(w: Work, msgs: list[dict], stage: str, left: list[int], schema: dict | None = None) -> dict:
    """A call that must return a spec. Invalid JSON is a repair round, not a crash: the
    parse error goes back to the model while calls are left (cheap models slip)."""
    while True:
        left[0] -= 1
        c = complete(ledger=w.ledger, stage=stage, model=model_for("EXPLAINER_MODEL"), messages=msgs, schema=schema, schema_name="explainer", max_tokens=20000, json_mode=True)
        try:
            spec = parse_json(c.text)
        except json.JSONDecodeError as e:
            if left[0] <= 0:
                raise ModelError(f"{stage}: invalid JSON and no calls left ({e})") from e
            near = c.text[max(0, e.pos - 80) : e.pos + 40]
            msgs = [*msgs, {"role": "assistant", "content": c.text}, {"role": "user", "content": f"That is not valid JSON: {e.msg} at character {e.pos}, near: {near!r}. Return the complete corrected spec as one JSON object, nothing else."}]
            stage = "repair-json"
            continue
        spec, normalized = normalize_spec(spec)
        if normalized:
            w.results.setdefault("normalized", []).extend(normalized)
        w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
        solve_layout(w, stage)
        return w.spec()


# ---- b. validate (+ c. qa) and repair ----------------------------------------------------
def set_citations(spec: dict, sources: list[dict]) -> tuple[dict, list[str]]:
    """The spec cites exactly the sources the pipeline gave it, set here rather than left to
    the drafting model (golden-1: an invented citation failed a whole video). Returns the
    spec and the URLs the model had cited that weren't given."""
    given = {s["url"] for s in sources}
    cited = spec.get("sources") if isinstance(spec.get("sources"), list) else []
    dropped = [c.get("url") if isinstance(c, dict) else str(c) for c in cited if not (isinstance(c, dict) and c.get("url") in given)]
    spec["sources"] = [{"title": s["title"], "url": s["url"]} for s in sources[:MAX_CITATIONS]]
    return spec, dropped


def validate(w: Work, sources: list[dict] | None = None) -> list[dict]:
    """Every problem the drafting model must fix, with messages it can act on. The zod
    rules (validate.ts) always run: they name the exact field. The JSON Schema check only
    adds what zod doesn't say, and its generic "not valid under any of the given schemas"
    (which dumps a whole beat) is dropped once zod has reported (smoke run, 2026-11-30)."""
    spec = w.spec()
    if sources is not None and isinstance(spec, dict):
        spec, dropped = set_citations(spec, sources)
        w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
        if dropped:
            w.results.setdefault("citations_dropped", []).extend(dropped)
    zod = _node("validate.ts", str(w.spec_path))["issues"]
    schema = [{"path": e.split(": ", 1)[0], "message": e.split(": ", 1)[-1]} for e in validate_explainer(spec)]
    if zod:
        schema = [i for i in schema if "is not valid under any of the given schemas" not in i["message"]]
    for i in schema:
        if len(i["message"]) > 300:
            i["message"] = i["message"][:140] + " … " + i["message"][-140:]
    issues = zod + [i for i in schema if (i["path"], i["message"]) not in {(z["path"], z["message"]) for z in zod}]
    beats = [b for b in (spec.get("beats") or []) if isinstance(b, dict)] if isinstance(spec, dict) else []
    cat = prompts.scene_catalog()
    for bi, b in enumerate(beats):
        v = b.get("visual") if isinstance(b.get("visual"), dict) else {}
        if v.get("kind") != "geometry":
            continue
        sc = cat.get(v.get("scene"))
        if sc is None:
            issues.append({"path": f"beats/{bi}/visual/scene", "message": f"unknown Manim scene {v.get('scene')!r}; use one of {sorted(cat)} or a non-geometry visual"})
            continue
        ps = v.get("params") if isinstance(v.get("params"), dict) else {}
        for k, val in ps.items():
            if k not in sc["params"]:
                issues.append({"path": f"beats/{bi}/visual/params/{k}", "message": f"{v['scene']} has no param {k!r}; allowed: {sorted(sc['params'])}"})
            elif not (isinstance(val, (int, float)) or (isinstance(val, str) and (val.startswith("{=") or re.fullmatch(r"-?\d+(\.\d+)?", val)))):
                issues.append({"path": f"beats/{bi}/visual/params/{k}", "message": f"param {k} must be a number ({sc['params'][k]['means']}), got {val!r}"})
    return issues


def qa(w: Work) -> dict:
    args = [str(w.spec_path)]
    clips = _clip_paths(w, require=False)
    if clips:
        args += ["--clips", json.dumps(clips)]
    return _node("qa.ts", *args)


def repair(w: Work, base: list[dict], issues: list[dict], stage: str, left: list[int]) -> dict:
    return _spec_call(w, prompts.repair_messages(base, w.spec(), issues), stage, left)


# ---- c. factcheck -----------------------------------------------------------------------
def factcheck_llm(w: Work, sources: list[dict]) -> dict:
    res = _node("resolve.ts", str(w.spec_path))
    narr = "\n".join(f"[{b['id']}] {b['narration']}" for b in res["beats"])
    user = f"Source passages:\n\n{prompts.sources_block(sources)}\n\nNarration by beat:\n{narr}\n\nJudge every claim. `source` is the index [n] that best supports it, or 0 if none."
    msgs = [{"role": "system", "content": prompts.FACTCHECK_SYSTEM}, {"role": "user", "content": user}]
    c = complete(ledger=w.ledger, stage="factcheck", model=model_for("FACTCHECK_MODEL"), messages=msgs, schema=prompts.FACTCHECK_SCHEMA, schema_name="factcheck", max_tokens=6000, temperature=0)
    data = parse_json(c.text)
    scores = [float(x["score"]) for x in data.get("claims", [])]
    mean = sum(scores) / len(scores) if scores else 0.0
    weak = [x for x in data.get("claims", []) if x["score"] < 0.5]
    out = {
        "mode": "llm",
        "model": c.model,
        "claims": len(scores),
        "mean_score": round(mean, 3),
        "min_score": round(min(scores), 3) if scores else 0.0,
        "threshold": FACTCHECK_THRESHOLD,
        "passed": bool(scores) and mean >= FACTCHECK_THRESHOLD and not weak,
        "weak_claims": weak,
        "detail": data.get("claims", []),
    }
    w.save(factcheck=out)
    return out


# ---- decision-model helpers ----------------------------------------------------------------
def _tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+", text.lower()) if t not in _STOP and len(t) > 1}


def _seed(name: str) -> dict:
    import yaml
    f = INTERVAL_SEEDS / name
    return yaml.safe_load(f.read_text(encoding="utf-8")) if f.exists() else {}


def _state(w: Work, sources: list[dict]) -> dict:
    return {"concept": w.title or w.concept, "source_passages": prompts.sources_block(sources)[:12000]}


def _noul_q(instructions: str, yes: str, no: str) -> dict:
    return {"type": "noul", "instructions": instructions, "criteria": {"true": yes, "false": no}}


def _fmt(v: float, fmt: str) -> str:
    if fmt == "int": return f"{round(v):,}"
    if fmt == "k": return f"{v / 1000:g}k" if v >= 1000 else f"{v:g}"
    if fmt == "1dp": return f"{v:.1f}"
    if fmt == "pct": return f"{v * 100:.1f}".rstrip("0").rstrip(".") + "%"  # as core format(): 0.1% not 0%
    return f"{v:g}"


def _resolve_text(spec: dict, text: str) -> str:
    """Substitute {=expr|fmt} with the base scenario's values (for showing text to a decision model)."""
    env: dict = {"ceil": math.ceil, "floor": math.floor, "round": round, "min": min, "max": max}
    env.update(spec.get("vars", {}))
    for k, e in spec.get("derived", {}).items():
        try: env[k] = eval(str(e), {"__builtins__": {}}, env)
        except Exception: pass
    def sub(m):
        try: return _fmt(float(eval(m.group(1), {"__builtins__": {}}, env)), m.group(2) or "raw")
        except Exception: return m.group(0)
    text = re.sub(r"\{=([^|}]+)(?:\|(\w+))?\}", sub, text)
    slots = {sl["id"]: sl.get("default", "") for sl in spec.get("slots", [])}
    return re.sub(r"\{(\w+)\}", lambda m: str(slots.get(m.group(1), m.group(0))), text)


# ---- a0. plan (decisions only) ------------------------------------------------------------
def plan(w: Work, sources: list[dict], prereqs: list[str] | None = None) -> dict:
    cand_text = " ".join([w.concept.replace("-", " "), w.title] + [s["title"] for s in sources])
    want = _tokens(cand_text)
    # tech candidates: shortlist ~25 by keyword overlap with the concept's words
    techs = _seed("technologies.yaml").get("technologies", [])
    def overlap(t):
        return len(want & (_tokens(t["name"]) | _tokens(" ".join(c.replace("-", " ") for c in t.get("concepts", [])))))
    # Technologies Interval's seed links to this concept come first; keyword overlap after.
    linked = lambda t: w.concept in (t.get("concepts") or [])
    ranked = sorted(techs, key=lambda t: (not linked(t), -overlap(t)))
    short = [t for t in ranked if linked(t) or overlap(t) > 0][:25] or ranked[:25]
    # prerequisite candidates: --prereqs, else the concept seed's prerequisites (and their parents)
    concepts = {c["slug"]: c for c in _seed("concepts.yaml").get("concepts", [])}
    cand: dict[str, str] = {}
    if prereqs:
        for p in prereqs:
            slug, _, name = p.partition(":")
            cand[slug.strip()] = name.strip() or concepts.get(slug.strip(), {}).get("name", slug.strip())
    else:
        for sl in concepts.get(w.concept, {}).get("prerequisites", []) or []:
            for s2 in [sl] + (concepts.get(sl, {}).get("prerequisites", []) or []):
                if s2 in concepts: cand[s2] = concepts[s2]["name"]
    scenes = prompts.scenes_available()
    cat = prompts.scene_catalog()
    scene_doc = {n: f"An animated {n} scene, for {cat[n]['for']}" for n in scenes}

    q: dict[str, dict] = {}
    for t in short:
        q[f"tech:{t['slug']}"] = _noul_q(f"Is {t['name']} itself an implementation of {w.title or w.concept}, i.e. a tool you would deploy or call to do it (not a related spec, format or neighbouring tool)?", f"{t['name']} is a tool that does {w.title or w.concept} (e.g. it could be the box labelled {w.title or w.concept} in a diagram)", f"{t['name']} is only related to {w.title or w.concept}, or not at all")
    for dom, desc in SCENARIO_DOMAINS.items():
        q[f"scenario:{dom}"] = _noul_q(f"Is {w.title or w.concept} a natural, realistic problem in this domain: {desc}?", f"{w.title or w.concept} clearly arises in {dom} systems", f"{w.title or w.concept} rarely comes up in {dom} systems")
    for slug, name in cand.items():
        q[f"prereq:{slug}"] = _noul_q(f"Must a learner already understand {name} to follow an explainer about {w.title or w.concept}?", f"{name} is needed first; without it the explainer is hard to follow", f"{name} is not needed to follow the explainer")
    q["manim"] = {"type": "choice", "instructions": f"Which animated geometry scene, if any, would clearly help explain {w.title or w.concept}?", "criteria": {**{n: d for n, d in scene_doc.items()}, "none": "No listed scene fits this concept; use an ordinary diagram."}}
    d = decide(ledger=w.ledger, stage="plan", state=_state(w, sources), questions=q)
    tech = {t["slug"]: (t["name"], d.noul(f"tech:{t['slug']}")) for t in short}
    opts = [(n, round(p, 3)) for n, p in sorted(tech.values(), key=lambda x: -x[1]) if p > TECH_MIN]
    pre = [{"slug": s_, "name": n, "p": round(d.noul(f"prereq:{s_}"), 3)} for s_, n in cand.items()]
    choice, probs = d.choice("manim")
    out = {
        "model": d.model,
        "tech_slots": [{"options": [n for n, _ in opts[:8]], "probabilities": dict(opts[:8])}] if opts else [],
        "tech_candidates": len(short),
        "scenarios": [dom for dom in SCENARIO_DOMAINS if d.noul(f"scenario:{dom}") > SLOT_MIN],
        "scenario_probabilities": {dom: round(d.noul(f"scenario:{dom}"), 3) for dom in SCENARIO_DOMAINS},
        "prerequisites": [p for p in pre if p["p"] > PREREQ_MIN],
        "prerequisite_candidates": pre,
        "manim_scene": choice,
        "manim_probabilities": {k: round(v, 3) for k, v in probs.items()},
        "questions": len(q),
        "cost_usd": d.cost_usd,
    }
    w.save(plan=out)
    return out


# ---- c'. factcheck by decisions ------------------------------------------------------------
def claim_sentences(spec: dict) -> list[dict]:
    """Narration sentences to fact-check, each with the sentence before it as context: a
    fragment like "No common parameters can be negotiated." is only checkable after the
    sentence it follows (golden-2, tls-handshake). Taken from the spec, not the resolved
    text, so a figure from {=expr} is known to be the explainer's own worked example: such
    sentences are illustrations, checked by their expressions, not fact-checked (owner,
    2026-11-30: "600 requests" was scored as an unsupported claim)."""
    general = next((sc for sc in spec.get("scenarios", []) if sc.get("domain") == "general"), {})
    words = general.get("words", {}) or {}
    out = []
    for b in spec["beats"]:
        prev = ""
        for i, raw in enumerate(x for x in re.split(r"(?<=[.!?])\s+", b.get("narration", "").strip()) if x):
            worked = "{=" in raw
            t = re.sub(r"\{=[^}]*\}", "N", raw)
            t = re.sub(r"\{w:(\w+)\}", lambda m: str(words.get(m.group(1), m.group(1))), t)
            t = _resolve_text(spec, t)
            context, prev = prev, t
            if len(t.split()) < 5 or t.rstrip().endswith("?") or t.lower().startswith("pause") or worked:
                continue
            out.append({"id": f"{b['id']}#{i}", "beat": b["id"], "claim": t, "context": context})
    return out


def _claims(w: Work) -> list[dict]:
    return claim_sentences(w.spec())


_ACCURACY = ["Mostly unsupported or wrong", "Several claims unsupported", "Mostly supported with gaps", "Supported with minor gaps", "Fully supported by the passages"]


def factcheck(w: Work, sources: list[dict], mode: str = "decisions") -> dict:
    if mode == "llm":
        return factcheck_llm(w, sources)
    claims = _claims(w)
    q = {c["id"]: _noul_q(f"Is this narration claim supported by the source passages? Claim: \"{c['claim']}\"" + (f" (it follows: \"{c['context']}\", read it in that context)" if c.get("context") else "") + f" (N stands for an illustrative figure from the explainer's own worked example: judge only the general statement, never the figure)", "The passages state it or it follows directly from them", "The passages do not support it or contradict it") for c in claims}
    # Only general statements are fact-checked: an instruction to the viewer ("Before the next
    # step, predict.") or an example's set-up ("Two threads withdraw the same balance") is not
    # a claim about the world (golden-4). Same decision call, one extra question per sentence.
    for c in claims:
        q[f"general:{c['id']}"] = _noul_q(f"Is this sentence a general factual statement about how {w.title or w.concept} or the technology works? Sentence: \"{c['claim']}\"", "It states a general fact, rule or mechanism that could be true or false in the real world", "It is an instruction or question to the viewer, the set-up or story of an example, or a description of what the picture shows")
    q["overall"] = {"type": "score", "instructions": "Overall, how accurate is this explainer narration against the source passages?\nNarration:\n" + "\n".join(c["claim"] for c in claims), "criteria": _ACCURACY}
    d = decide(ledger=w.ledger, stage="factcheck", state=_state(w, sources), questions=q)
    for c in claims:
        c["score"] = round(d.noul(c["id"]), 3)
        c["general"] = round(d.noul(f"general:{c['id']}"), 3)
    checked = [c for c in claims if c["general"] >= GENERAL_MIN]
    scores = [c["score"] for c in checked]
    mean = sum(scores) / len(scores) if scores else 1.0  # nothing general to check is not a failure
    weak = [c for c in checked if c["score"] < CLAIM_MIN]
    out = {
        "mode": "decisions", "model": d.model, "claims": len(checked), "not_claims": len(claims) - len(checked), "mean_score": round(mean, 3),
        "min_score": round(min(scores), 3) if scores else 0.0, "overall_accuracy": round(d.score("overall") / (len(_ACCURACY) - 1), 3),
        "threshold": FACTCHECK_THRESHOLD, "claim_min": CLAIM_MIN, "passed": mean >= FACTCHECK_THRESHOLD and not weak,
        "weak_claims": weak, "detail": claims,
    }
    w.save(factcheck=out)
    return out


# ---- c''. review (decisions only) ------------------------------------------------------------
LEVELS = {"intro": ["intro", "core", "deep"], "core": ["core", "deep"], "deep": ["deep"]}


VERBATIM_WORDS = 12  # ING-2: an exact run this long from a source is copying, not shared terminology


def _words(t: str) -> list[str]:
    return re.findall(r"[a-z0-9]+(?:'[a-z]+)?", t.lower())


def verbatim_runs(narration: str, sources: list[dict], n: int = VERBATIM_WORDS) -> list[str]:
    """Exact word runs of at least n words shared with a source passage (case and punctuation
    ignored), longest match per start, non-overlapping. The model's opinion of "close wording"
    flagged shared terms; this only finds copying (owner, 2026-12-01: closeness is fine)."""
    nw = _words(narration)
    grams = set()
    for s in sources:
        for p in s.get("passages") or []:
            pw = _words(p)
            grams.update(tuple(pw[i : i + n]) for i in range(len(pw) - n + 1))
    out, i = [], 0
    while i + n <= len(nw):
        if tuple(nw[i : i + n]) in grams:
            j = i + n
            while j < len(nw) and tuple(nw[j - n + 1 : j + 1]) in grams:
                j += 1
            out.append(" ".join(nw[i:j]))
            i = j
        else:
            i += 1
    return out


def review(w: Work, sources: list[dict]) -> dict:
    spec = w.spec()
    res = _node("resolve.ts", str(w.spec_path))
    narr = {b["id"]: b["narration"] for b in res["beats"]}
    reasons: list[str] = []
    out: dict = {"model": None, "cost_usd": 0.0}
    # predict check, blind: only the question and options
    pb = next((b for b in spec["beats"] if b["visual"].get("kind") == "predict"), None)
    if pb:
        v = pb["visual"]
        letters = "ABCDEFG"[: len(v["options"])]
        state = {"concept": w.title or w.concept, "question": _resolve_text(spec, v["question"]), "options": {l: _resolve_text(spec, o) for l, o in zip(letters, v["options"])}}
        qq = {"predict": {"type": "choice", "instructions": "Answer the question as a knowledgeable engineer would.", "criteria": {l: _resolve_text(spec, o) for l, o in zip(letters, v["options"])}}}
        d = decide(ledger=w.ledger, stage="review", state=state, questions=qq)
        pick, probs = d.choice("predict")
        right = letters[v["answer"]]
        top = max(probs.values()) if probs else 0.0
        out["predict"] = {"beat": pb["id"], "picked": pick, "expected": right, "top_probability": round(top, 3), "probabilities": {k: round(x, 3) for k, x in probs.items()}}
        out["cost_usd"] += d.cost_usd; out["model"] = d.model
        if pick != right or top < PREDICT_MIN:
            reasons.append(f"ambiguous predict: model picked {pick} (p={top:.2f}), spec answer is {right}")
    # per beat: level, priority, rights
    q: dict[str, dict] = {}
    for b in spec["beats"]:
        n = narr.get(b["id"], "")
        q[f"level:{b['id']}"] = {"type": "choice", "instructions": f"For the beat \"{b['id']}\" narrating: \"{n}\"\nWhat is the lowest learner level this beat is needed for?", "criteria": {"intro": "Needed even by a complete beginner (the basic idea)", "core": "Needed by a typical working engineer, but a beginner can skip it", "deep": "Extra depth: only for learners who want the details"}}
        q[f"priority:{b['id']}"] = {"type": "choice", "instructions": f"For the beat \"{b['id']}\" narrating: \"{n}\"\nHow important is it if the video must be shortened?", "criteria": {"1": "Essential: the explanation breaks without it", "2": "Useful: helps understanding but can be dropped", "3": "Optional: a nice extra, drop first"}}
        q[f"rights:{b['id']}"] = _noul_q(f"Does this narration reproduce source wording closely? Narration: \"{n}\"", "It copies or nearly copies sentences or distinctive phrasing from the source passages", "It is in the author's own words")
    # diagram meaning, per diagram beat: a plain-text step-by-step description (resolve.ts
    # --diagram-steps) judged against the narration. Same decision call as the rest.
    rj = _node("resolve.ts", str(w.spec_path), "--diagram-steps", "--screen-facts")
    dsteps = {x["beat"]: x for x in rj.get("diagrams", [])}
    for bid, x in dsteps.items():
        desc = "\n".join(f"Step {st['step']} (as the narrator says \"{st['said']}\"; intended: {st['describe']}):\n{st['state']}" for st in x["steps"])
        ask = f"A diagram is shown beside this narration, built up in steps. Narration: \"{x['narration']}\"\nThe diagram, step by step, as plain text:\n{desc}\n"
        q[f"diagram:{bid}"] = _noul_q(ask + "Does this diagram, step by step, depict exactly what the narration says (for example: redundancy means every client and service can reach every replica; a failure reroutes traffic to the survivors), with nothing contradicting it?", "Yes: the diagram depicts what the narration says, step by step, and nothing in it contradicts the narration", "No: something in the diagram contradicts, omits or misrepresents what the narration says")
        q[f"diagram-problem:{bid}"] = {"type": "choice", "instructions": ask + "What is the main problem, if any, with how this diagram depicts the narration?", "criteria": DIAGRAM_PROBLEMS}
    # On-screen consistency in text (screen.py): numbers, labels and counts per beat, from the same resolve.ts
    # call. Same decision call, so one call per video; replaces the vision critic's contradiction/mislabel finds.
    q.update(screen.screen_questions(rj))
    d = decide(ledger=w.ledger, stage="review", state={**_state(w, sources), **screen.screen_state(rj)}, questions=q)
    out["cost_usd"] = round(out["cost_usd"] + d.cost_usd, 8); out["model"] = d.model
    backup = json.loads(json.dumps(spec))
    changes, rights, verbatim = [], {}, {}
    for b in spec["beats"]:
        if b["visual"].get("kind") == "predict" and False: continue
        lv, lp = d.choice(f"level:{b['id']}"); pr, pp = d.choice(f"priority:{b['id']}")
        old_l, old_p = b.get("levels") or ["intro", "core", "deep"], b.get("priority", 1)
        if lp.get(lv, 0) >= APPLY_MIN and LEVELS[lv] != old_l:
            changes.append({"beat": b["id"], "levels": [old_l, LEVELS[lv]], "p": round(lp[lv], 3)})
            if lv == "intro": b.pop("levels", None)
            else: b["levels"] = LEVELS[lv]
        if pp.get(pr, 0) >= APPLY_MIN and b['visual'].get('kind') != 'predict' and int(pr) != old_p:
            changes.append({"beat": b["id"], "priority": [old_p, int(pr)], "p": round(pp[pr], 3)})
            b["priority"] = int(pr)
        rights[b["id"]] = round(d.noul(f"rights:{b['id']}"), 3)  # informational (owner, 2026-12-01)
        runs = verbatim_runs(narr.get(b["id"], ""), sources)
        if runs:
            verbatim[b["id"]] = runs
            reasons.append(f"ING-2 rights: beat {b['id']} copies a source verbatim: \"{runs[0]}\"")
    out["rights"] = rights
    out["verbatim"] = verbatim
    diagrams = {}
    for bid, x in dsteps.items():
        sc = round(d.noul(f"diagram:{bid}"), 3)
        kind, kp = d.choice(f"diagram-problem:{bid}")
        diagrams[bid] = {"score": sc, "problem": kind if sc < DIAGRAM_MIN else "none", "problem_p": round(kp.get(kind, 0), 3), "claim": x["narration"]}
    out["diagrams"] = diagrams
    out["screen"] = screen.screen_results(d, rj)
    if changes:
        w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
        issues = _node("validate.ts", str(w.spec_path))["issues"]
        if issues:
            w.spec_path.write_text(json.dumps(backup, indent=2) + "\n")
            out["reverted"] = {"reason": "validate.ts rejected the decided levels/priorities", "issues": issues[:5]}
            reasons.append("review's level/priority changes were reverted: validation failed")
            changes = []
    out["spec_changes"] = changes
    if any(v["score"] < DIAGRAM_MIN for v in diagrams.values()):
        reasons.append("diagram meaning: " + "; ".join(f"beat {b} scored {v['score']} ({v['problem']})" for b, v in diagrams.items() if v["score"] < DIAGRAM_MIN))
    bad_screen = [i for r in out["screen"].values() for i in r["issues"]]
    if bad_screen:
        reasons.append("on-screen consistency: " + "; ".join(f"beat {i['path'].split('/')[1]} {i['check']} scored {i['score']}" + (f" ({i['fact'][:90]})" if i["fact"] else "") for i in bad_screen))
    out["needs_review"] = bool(reasons)
    out["reasons"] = reasons
    w.save(review=out)
    return out


def repair_until_clean(w: Work, base: list[dict], issues: list[dict], stage: str, sources: list[dict], calls: int = 4) -> list[dict]:
    """Repair until the spec validates and passes QA, or the round's own budget runs out;
    returns what is left. The layout solver runs inside each call (_spec_call). Rounds used
    to make one repair and one retry, then revert (golden-2: distributed-tracing's diagram
    fix never landed)."""
    left = [calls]
    try:
        while issues and left[0] > 0:
            repair(w, base, issues, stage, left)
            issues = validate(w, sources)
            if not issues:
                qr = qa(w)
                if not qr["ok"]:
                    issues = qa_issues(w, qr) or [{"path": "(qa)", "message": f"{len(qr['issues'])} QA issue(s)"}]
    except (ModelError, ValueError) as e:
        return [{"path": f"({stage})", "message": str(e)}]
    return issues


# ---- c3. weak claims: search, else rewrite or cut -----------------------------------------
MAX_PAID_CLAIM_SEARCHES = 1  # owner, 2026-12-01: after a free rewrite and a free Wikipedia look-up


def ground_weak_claims(w: Work, base: list[dict], sources: list[dict], fc: dict, mode: str) -> tuple[list[dict], dict]:
    """Strict grounding, cheapest first (owner, 2026-12-01: paid searches were 76% of spend):
    1. rewrite or cut the weak claims to what the passages say (Azure, free);
    2. look the ones still weak up on Wikipedia (free);
    3. one paid search, for the weakest claim only (cached).
    A page found is added as a cited source and the fact-check runs again."""
    from . import sources as S
    out: dict = {"steps": []}

    def add(found: list[dict]) -> list[dict]:
        have = {s["url"].split("#")[0] for s in sources}
        new = [s for s in found if s["url"].split("#")[0] not in have]
        if new:
            spec = w.spec()
            spec.setdefault("sources", []).extend({"title": s["title"], "url": s["url"]} for s in new)
            w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
        return new

    weak = fc.get("weak_claims") or []
    if weak:
        print(f"[claims] rewriting {len(weak)} weak claim(s) to what the passages support", flush=True)
        backup = w.spec_path.read_text()
        issues = [{"path": f"beats/{c['beat']}/narration", "message": f"this statement is not supported by the source passages: \"{c['claim']}\". Rewrite it so it says only what the passages support, or cut the sentence. Keep {{=expr}}/{{slot}} placeholders and every `at` anchor inside the narration's word count."} for c in weak]
        if repair_until_clean(w, base, issues, "repair-claims", sources):
            w.spec_path.write_text(backup)
            out["steps"].append("rewrite reverted: the rewritten spec failed validation/QA")
        else:
            out["steps"].append(f"rewrote or cut {len(weak)} claim(s)")
            w.save(video_seconds=_node("resolve.ts", str(w.spec_path))["seconds"])
            fc = factcheck(w, sources, mode)
    weak = fc.get("weak_claims") or []
    if weak:
        free = add([s for c in weak for s in S.free_claim_search(w.title or w.concept, c["claim"])])
        out["steps"].append(f"wikipedia: {len(free)} source(s) for {len(weak)} claim(s)")
        if free:
            sources = sources + free
            fc = factcheck(w, sources, mode)
    weak = sorted(fc.get("weak_claims") or [], key=lambda c: c.get("score", 0))[:MAX_PAID_CLAIM_SEARCHES]
    for c in weak:
        got, info = S.claim_search(w.ledger, w.title or w.concept, c["claim"])
        paid = add(got)
        how = "skipped (search off)" if info.get("skipped") else "cached" if info.get("cached") else "live"
        out["steps"].append(f"paid search ({how}): {len(paid)} source(s)")
        if paid:
            sources = sources + paid
            fc = factcheck(w, sources, mode)
    out["sources_added"] = [s["url"] for s in sources][-8:]
    w.save(claim_grounding=out)
    return sources, fc


# ---- e. geometry ------------------------------------------------------------------------
def _num(v):
    if isinstance(v, str):
        try:
            f = float(v)
            return int(f) if f.is_integer() else f
        except ValueError:
            return v
    return v


def _clip_paths(w: Work, require: bool) -> dict[str, str]:
    d = w.results.get("geometry", {}).get("clips", {})
    return {k: str(resolve_path(w, v)) for k, v in d.items() if resolve_path(w, v).exists()}


def geometry(w: Work) -> dict:
    res = _node("resolve.ts", str(w.spec_path))
    scenes = set(prompts.scenes_available())
    clips: dict[str, str] = {}
    for g in res["geometry"]:
        if g["scene"] not in scenes:
            raise RuntimeError(f"beat {g['beat']} needs Manim scene {g['scene']!r}, which does not exist (available: {sorted(scenes)}); write the scene in workers/manim or redraft without geometry")
        out = w.root / "assets" / f"{g['beat']}.clip.json"
        spec_ps = prompts.scene_catalog()[g["scene"]]["params"]
        params, dropped = {}, []
        for k, v in g["params"].items():  # last guard: the validator should have caught these
            n = _num(v)
            if k in spec_ps and isinstance(n, (int, float)):
                params[k] = n
            else:
                dropped.append(k)
        if dropped:
            w.results.setdefault("geometry_warnings", []).append(f"{g['beat']}: dropped params {dropped}, scene defaults used")
        r = subprocess.run([str(MANIM_PY), "-m", "interval_manim", "export", g["scene"], "--params", json.dumps(params), "--out", str(out)], cwd=REPO / "workers/manim", capture_output=True, text=True, timeout=600)
        if r.returncode != 0:
            raise RuntimeError(f"manim export failed for {g['beat']}: {r.stderr[-500:]}")
        clips[g["scene"]] = str(out)  # remotion keys clips by scene name (or beat id)
        clips[g["beat"]] = str(out)
    w.save(geometry={"beats": len(res["geometry"]), "clips": clips, "cost_usd": 0.0})
    return w.results["geometry"]


# ---- f. voice ---------------------------------------------------------------------------
TTS_CACHE = REPO / "workers/generate/state/tts-cache"


def voice_stage(w: Work, provider: str | None = None, language: str = "en", aligner: str | None = None) -> dict:
    """Voice the canonical variant (general scenario, core level) beat by beat, when VIDEO_TTS_PROVIDER names
    a provider and the VIDEO_TTS_MAX_VIDEOS quota allows. Otherwise the video stays silent with estimated timing."""
    from . import voicing, worker
    name = voice.provider_name(provider)
    if name == "none":
        out = {"provider": "none", "voice": None, "language": language, "characters": 0, "cost_usd": 0.0, "timing": "estimated"}
        w.save(voice=out)
        return out
    tts = voice.make_provider(name)
    with voicing.quota_lock():
        q = voicing.quota_state(w.concept)
        if not q["allowed"]:
            worker.log(event="tts_quota_reached", concept=w.concept, voiced=q["voiced"], max=q["max"])
            out = {"provider": "none", "voice": None, "language": language, "characters": 0, "cost_usd": 0.0, "timing": "estimated", "skipped": "tts_quota_reached", "quota": q}
            w.save(voice=out)
            return out
        beats = _node("resolve.ts", str(w.spec_path))["beats"]
        vid = tts.default_voice(language)
        h = voicing.beats_hash(beats, name, vid, language)
        lines, _ = voicing.voice_beats(beats, tts, voice.make_aligner(aligner), language, TTS_CACHE, vid)
        tm = voicing.build_timing(beats, lines)
        (w.root / "timing.json").write_text(json.dumps(tm, indent=1) + "\n")
        t = voicing.totals(lines)
        out = {"provider": name, "voice": vid, "language": language, "variant": "general/core", "characters": t.characters, "audio_seconds": round(t.audio_seconds, 2), "total_seconds": tm["total"],
               "tts_cost_usd": round(t.tts_cost_usd, 6), "stt_seconds": round(t.stt_seconds, 2), "stt_cost_usd": round(t.stt_cost_usd, 6), "cost_usd": round(t.tts_cost_usd + t.stt_cost_usd, 6),
               "spent_now_usd": round(t.spent_now_usd, 6), "timing": lines[0].timing_source if lines else "provider", "text_hash": h, "timing_path": str(w.root / "timing.json"),
               "beats": [{"beat": b["id"], "key": ln.key, "chars": ln.characters, "seconds": round(ln.seconds, 2), "audio": ln.audio_path, "ext": ln.ext, "cached": ln.cached} for b, ln in zip(beats, lines)]}
        w.save(voice=out, video_seconds=tm["total"])
        voicing.record(w.concept, h, out)
    return out


def resolve_path(w: Any, p: str) -> Path:
    """A file a run recorded: as recorded, else relative to the video's folder, else the same
    path under this checkout (run records held absolute paths into a folder that later moved;
    the voice backfill crashed on one)."""
    path = Path(p)
    if path.exists():
        return path
    if not path.is_absolute() and (w.root / path).exists():
        return w.root / path
    parts = path.parts
    if "generated" in parts and len(parts) > parts.index("generated") + 2:
        rest = Path(*parts[parts.index("generated") + 2 :])  # .../generated/<concept>/<rest>
        for cand in (w.root / rest, REPO / "examples/generated" / Path(*parts[parts.index("generated") + 1 :])):
            if cand.exists():
                return cand
    if (w.root / "assets" / path.name).exists():
        return w.root / "assets" / path.name
    return path


# ---- g. render --------------------------------------------------------------------------
def render(w: Work, timeout: int = 900) -> dict:
    public = REMOTION / "public/specs/generated"
    public.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(w.spec_path, public / f"{w.concept}.json")
    clip_paths = {}
    for k, p in w.results.get("geometry", {}).get("clips", {}).items():
        dst = public / f"{w.concept}.{Path(p).name}"
        shutil.copyfile(resolve_path(w, p), dst)
        clip_paths[k] = f"specs/generated/{dst.name}"
    props = {"specPath": f"specs/generated/{w.concept}.json", "learner": {"level": "core"}, "clipPaths": clip_paths}
    v = w.results.get("voice") or {}
    if v.get("provider") not in (None, "none") and (w.root / "timing.json").exists():  # voiced: real word times and per-beat audio
        shutil.copyfile(w.root / "timing.json", public / f"{w.concept}.timing.json")
        props["timingPath"] = f"specs/generated/{w.concept}.timing.json"
        props["audio"] = {}
        for it in v["beats"]:
            dst = public / f"{w.concept}.{it['beat']}.{it['ext']}"
            shutil.copyfile(resolve_path(w, it["audio"]), dst)
            props["audio"][it["beat"]] = f"specs/generated/{dst.name}"
    props_file = w.root / "props.json"
    props_file.write_text(json.dumps(props, indent=2) + "\n")
    mp4 = w.root / f"{w.concept}.mp4"
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    t0 = time.time()
    try:
        r = subprocess.run(["npx", "remotion", "render", "src/index.ts", "Explainer", str(mp4), f"--props={props_file}"], cwd=REMOTION, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        out = {"status": "skipped", "reason": f"render exceeded {timeout}s"}
        w.save(render=out)
        return out
    wall = time.time() - t0
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu = (after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime)
    if r.returncode != 0:
        out = {"status": "failed", "error": (r.stderr or r.stdout)[-600:]}
    else:
        res = _node("resolve.ts", str(w.spec_path))
        vs = json.loads((w.root / "timing.json").read_text())["total"] if "timingPath" in props else res["seconds"]
        out = {"status": "ok", "mp4": str(mp4), "video_seconds": vs, "wall_seconds": round(wall, 1), "cpu_seconds": round(cpu, 1), "has_audio": "timingPath" in props, "cpu_per_video_minute": round(cpu / (vs / 60), 1), "bytes": mp4.stat().st_size}
    w.save(render=out)
    return out


# ---- g0. quiz -----------------------------------------------------------------------------------
QUIZ_ROUNDS = 3  # regeneration rounds after the first draft: at most 1 + 3 writer calls
STATE_RUNS = REPO / "workers/generate/state/runs"


def saved_sources(concept: str) -> list[dict]:
    return json.loads((STATE_RUNS / concept / "sources.json").read_text())


def _quiz_write(w: Work, spec: dict, beats: list[dict], sources: list[dict], n: int, kept: list, feedback: list[str], rnd: int) -> tuple[list, float]:
    """One writer call (the drafting model: Azure, free and synchronous): n new questions, unjudged."""
    names = {"variables": sorted({*spec.get("vars", {}), *spec.get("derived", {})}), "slots": [x["id"] for x in spec.get("slots", [])],
             "scenario_words": sorted({k for sc in spec.get("scenarios", []) for k in sc.get("words", {})})}
    msgs = [{"role": "system", "content": quizrules.system_prompt()},
            {"role": "user", "content": quizrules.user_prompt(w.title or w.concept, beats, prompts.sources_block(sources), names, n, kept, feedback)}]
    c = complete(ledger=w.ledger, stage="quiz", model=model_for("EXPLAINER_MODEL"), messages=msgs, max_tokens=4000, json_mode=True)
    try:
        qs = quizrules.parse_reply(parse_json(c.text))
    except (ValueError, KeyError) as e:  # a malformed reply is a spent round, not a crash
        raise ModelError(f"quiz round {rnd}: {e}") from e
    return qs[:n], c.cost_usd


def _quiz_judge(w: Work, spec: dict, qs: list) -> float:
    """The decision model answers each question BLIND (stem and options only, as review()'s predict
    check does) and says whether it tests the concept. Sets q.blind / q.concept_p and fails the check."""
    letters = "ABCD"
    state = {"concept": w.title or w.concept, "questions": {}}
    ask: dict[str, dict] = {}
    for i, q in enumerate(qs):
        opts = {l: _resolve_text(spec, o) for l, o in zip(letters, q.options)}
        stem = _resolve_text(spec, q.stem)
        state["questions"][f"q{i}"] = {"question": stem, "options": opts}
        ask[f"blind:{i}"] = {"type": "choice", "instructions": f"Answer question q{i} in STATE.questions as a knowledgeable engineer would, from the question and options alone.", "criteria": opts}
        ask[f"concept:{i}"] = _noul_q(f"Question q{i} in STATE.questions (concept: {w.title or w.concept}).", f"It tests understanding of {w.title or w.concept} (why or how it works, or applying it), not a detail of any one video", "It asks about a detail, a number or a name that only someone who watched a particular video would know")
    d = decide(ledger=w.ledger, stage="quiz-judge", state=state, questions=ask)
    for i, q in enumerate(qs):
        pick, probs = d.choice(f"blind:{i}")
        p_key = probs.get(letters[q.correct], 0.0)
        q.blind = {"p_key": round(p_key, 3), "picked": pick, "probabilities": {k: round(x, 3) for k, x in probs.items()}}
        q.checks["blind"] = p_key >= quizrules.BLIND_MIN
        if not q.checks["blind"]:
            q.messages.append(f"a reader answering from the stem and options alone picked {pick} (p={probs.get(pick, 0):.2f}) and gave the keyed option {letters[q.correct]} only p={p_key:.2f}: the question is ambiguous or the key is wrong; make exactly one option clearly correct")
        q.concept_p = round(d.noul(f"concept:{i}"), 3)
        q.checks["concept"] = q.concept_p >= quizrules.CONCEPT_MIN
        if not q.checks["concept"]:
            q.messages.append(f"tests a detail of this video (p={q.concept_p:.2f} that it tests {w.title or w.concept}), not the concept: ask why or how it works, or apply it to a new situation")
    return d.cost_usd


def _quiz_record(q) -> dict:
    return {"stem": q.stem, "beat": q.beat, "correct": q.correct, "checks": dict(q.checks), "blind": q.blind, "concept_p": q.concept_p, "problems": list(q.messages)}


def quiz(w: Work, sources: list[dict] | None = None, rounds: int = QUIZ_ROUNDS) -> dict:
    """4 multiple-choice questions on the concept, written by the drafting model and checked by code and
    by the decision model; a failing question is regenerated (kept ones stay) for up to `rounds` rounds.
    With 4 valid questions they go into spec.json as `quiz`; fewer are kept in run.json only (the schema
    wants exactly 4) and the status is needs_review. Never raises for a model failure: the render goes on."""
    spec = w.spec()
    sources = saved_sources(w.concept) if sources is None else sources
    res = _node("resolve.ts", str(w.spec_path))
    beats = [{"id": b["id"], "narration": b["narration"]} for b in res["beats"]]
    texts = [b["narration"] for b in beats] + [p for s in sources for p in s["passages"]]
    ids = {b["id"] for b in beats}
    kept: list = []
    log: list[dict] = []
    reasons: list[str] = []
    cost = 0.0
    feedback: list[str] = []
    for rnd in range(rounds + 1):
        need = quizrules.QUIZ_SIZE - len(kept)
        if need <= 0:
            break
        try:
            new, c1 = _quiz_write(w, spec, beats, sources, need, kept, feedback, rnd)
        except (ModelError, KeyError) as e:
            reasons.append(f"quiz: writer failed in round {rnd}: {str(e)[:160]}")
            log.append({"round": rnd, "error": str(e)[:200]})
            break
        cost += c1
        for i, q in enumerate(new):
            normalize_question(spec, q)  # checks must see the final text (dead-letter-queues)
            quizrules.shuffled(q, random.Random(f"{w.concept}:{rnd}:{i}"))
            quizrules.check_question(q, beats=ids, texts=texts)
        quizrules.check_set(kept, new, len(beats))
        judged = [q for q in new if q.ok()]
        error = None
        if judged:
            try:
                cost += _quiz_judge(w, spec, judged)
            except ModelError as e:
                error = str(e)[:160]
                for q in judged:
                    q.fail("blind", "not judged: the decision model was unavailable")
        good = [q for q in new if q.ok()]
        pool = [*kept, *good]
        quizrules.check_positions(pool)
        good = [q for q in good if q.ok()]
        kept += good
        feedback = [f'question "{q.stem[:50]}": {m}' for q in new if not q.ok() for m in q.messages]
        log.append({"round": rnd, "written": len(new), "passed": len(good), "failed": [_quiz_record(q) for q in new if not q.ok()], **({"error": error} if error else {})})
        if error:
            reasons.append(f"quiz: decision model failed in round {rnd}: {error}")
            break
    status = "ok" if len(kept) == quizrules.QUIZ_SIZE else "needs_review"
    if status != "ok":
        reasons.append(f"quiz: {len(kept)} of {quizrules.QUIZ_SIZE} valid questions after {len(log)} round(s)")
        reasons += sorted({f"quiz: {m[:110]}" for r in log for f in r.get("failed", []) for m in f["problems"]})[:6]
    spec.pop("quiz", None)
    if status == "ok":
        spec["quiz"] = [q.spec_item() for q in kept]
        spec, normalized = normalize_spec(spec)
        if normalized:
            w.results.setdefault("normalized", []).extend(normalized)
    w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
    if status == "ok":
        issues = _node("validate.ts", str(w.spec_path))["issues"]
        if issues:
            spec.pop("quiz")
            w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
            status = "needs_review"
            reasons.append(f"quiz: spec validation rejected it: {issues[0]['message'][:120]}")
    out = {"status": status, "reasons": reasons, "valid": len(kept), "rounds": len(log), "cost_usd": round(cost, 6),
           "questions": [_quiz_record(q) | {"citation": q.citation} for q in kept], "rounds_log": log}
    w.save(quiz=out)
    return out


# ---- h. manifest ------------------------------------------------------------------------
def manifest(w: Work) -> dict:
    by_stage = w.ledger.by_stage()
    total = round(sum(s["cost_usd"] for s in by_stage.values()) + w.results.get("voice", {}).get("cost_usd", 0.0), 6)
    models = {r["stage"]: r["model"] for r in w.ledger.rows() if r.get("ok", True)}
    prices = {}
    azure = {r["model"] for r in w.ledger.rows() if r.get("provider") == "azure"}
    for m in azure:  # Azure's rate card comes from env (gateway.azure_cost); None when unset
        prices[m] = {"usd_per_mtok_in": float(os.environ.get("AZURE_PRICE_IN") or 0) or None, "usd_per_mtok_out": float(os.environ.get("AZURE_PRICE_OUT") or 0) or None}
    try:
        for m in set(models.values()) - azure:
            p = list_models().get(m, {}).get("pricing", {})
            prices[m] = {"usd_per_mtok_in": round(float(p.get("prompt", 0)) * 1e6, 4), "usd_per_mtok_out": round(float(p.get("completion", 0)) * 1e6, 4)}
    except Exception:
        pass
    status, reasons = w.results.get("status", "unknown"), list(w.results.get("status_reasons", []))
    fc, rv = w.results.get("factcheck"), w.results.get("review")
    if status != "failed":
        if fc and not fc.get("passed"):
            status = "needs_review"
            r_ = f"factcheck ({fc.get('mode', 'llm')}) mean {fc['mean_score']} (threshold {fc['threshold']}), {len(fc['weak_claims'])} weak claim(s)"
            if r_ not in reasons: reasons.append(r_)
        if rv and rv.get("needs_review"):
            status = "needs_review"
            reasons += [r_ for r_ in rv["reasons"] if r_ not in reasons]
    qz = w.results.get("quiz")
    if status != "failed" and qz and qz["status"] != "ok":  # the quiz never blocks a render, it only needs a human
        status = "needs_review"
        reasons += [r_ for r_ in qz["reasons"] if r_ not in reasons]
    m = {
        "concept": w.concept,
        "title": w.title,
        "spec": str(w.spec_path.relative_to(REPO)),
        "status": status,
        "status_reasons": reasons,
        "plan": w.results.get("plan"),
        "sources": w.results.get("sources_report"),
        "further_reading": w.results.get("further_reading"),
        "review": w.results.get("review"),
        "quiz": qz,
        "models": models,
        "model_prices": prices,
        "cost_usd": {"by_stage": by_stage, "voice": w.results.get("voice", {}).get("cost_usd", 0.0), "render_compute": "not metered (local CPU)", "total": total},
        "repair_rounds": w.results.get("repair_rounds", 0),
        "validation": w.results.get("validation"),
        "qa": w.results.get("qa"),
        "factcheck": {k: v for k, v in w.results.get("factcheck", {}).items() if k != "detail"} or None,
        "geometry": {k: v for k, v in w.results.get("geometry", {}).items() if k != "clips"} or None,
        "voice": {k: v for k, v in w.results.get("voice", {}).items() if k != "beats"} or None,
        "render": w.results.get("render"),
        "critic": w.results.get("critic"),  # only when the vision audit ran (VIDEO_CRITIC_SAMPLE or --vision)
        # Programmatic findings under the critic's kinds (contradiction, mislabel, clutter, collision, unreadable):
        # qa.ts issues left after repair, and review's on-screen consistency issues.
        "checks": {"findings": screen.qa_findings(w.results.get("qa")) + screen.finding_lines((w.results.get("review") or {}).get("screen") or {}), "qa_ran": w.results.get("qa") is not None, "screen_ran": bool((w.results.get("review") or {}).get("screen"))},
        # Provisional when OpenRouter was out of quota: decisions answered on Azure, web
        # search and the vision critic skipped (owner, 2026-12-01).
        "provisional": ({"why": "openrouter quota", "decisions_on_azure": gateway.EMULATED["decisions"], "search_and_critic": "skipped"} if gateway.OPENROUTER_SPENT["value"] else None),
        "rights_paraphrased": w.results.get("rights_paraphrased"),
        "video_seconds": w.results.get("video_seconds"),
    }
    old = w.root / "manifest.json"
    if old.exists():  # a re-render or re-voice keeps what publish and the owner recorded
        try:
            prev = json.loads(old.read_text())
        except ValueError:
            prev = {}
        m["published"] = prev.get("published") or None
        review = prev.get("review")
        if review and m["status"] == "needs_review":
            # The owner's decision on what the checks flagged stands (voice backfill had reset
            # dns-resolution and idempotency-keys). A new failure (failed) is not overridden.
            m["review"] = review
            m["status"] = "ready" if review.get("decision") == "approved" else "rejected"
    if not m.get("published"):
        m.pop("published", None)
    old.write_text(json.dumps(m, indent=2) + "\n")
    return m


# ---- optional vision audit ---------------------------------------------------------------------
def vision_audit(concept: str, force: bool | None = None) -> bool:
    """The frame checks are programmatic (qa.ts, review's screen questions); the vision critic only audits a
    sample. VIDEO_CRITIC_SAMPLE is the share of videos (0..1, default 0 = off), chosen by a hash of the concept so
    the same concept is always in or out. `force` (the --vision flag) overrides."""
    if force is not None:
        return force
    from .gateway import load_env_var
    try:
        share = float(load_env_var("VIDEO_CRITIC_SAMPLE") or 0)
    except ValueError:
        share = 0.0
    if share <= 0:
        return False
    import hashlib
    return int(hashlib.sha256(concept.encode()).hexdigest()[:8], 16) / 0x100000000 < share


# ---- the whole thing -----------------------------------------------------------------------
def run(concept: str, title: str, family: str, sources: list[dict], *, max_draft_calls: int = 6, max_factcheck_calls: int = 1, factcheck_mode: str = "decisions", prereqs: list[str] | None = None, skip_render: bool = False, tts: str | None = None, render_timeout: int = 900, further_reading: list[dict] | None = None, sources_report: dict | None = None, vision: bool | None = None, resume: bool = False) -> dict:
    """The whole pipeline for one concept. resume=True finishes the existing spec instead of
    planning and drafting a new one (a draft stopped by a since-fixed bug, e.g. jwt)."""
    from . import gateway
    if gateway.RUN["id"] is None:  # run directly (not via the worker)
        gateway.new_run()
    w = Work(concept, title, family)
    prior = w.results.get("plan") if resume else None
    w.results = {}
    w.save(further_reading=further_reading or [], sources_report=sources_report, resumed=resume)
    left = [max_draft_calls]
    reasons: list[str] = []
    if resume:
        pl = prior or {}
        print("[resume] finishing the existing draft (no plan, no new draft)", flush=True)
        spec, normalized = normalize_spec(w.spec())  # fixes added since the draft was made
        if normalized:
            w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
            w.save(normalized=normalized)
    else:
        print(f"[plan] {model_for('DECISION_MODEL')}", flush=True)
        pl = plan(w, sources, prereqs)
    base = prompts.draft_messages(concept, title, family, sources, pl, further_reading)
    if not resume:
        print(f"[draft] {model_for('EXPLAINER_MODEL')}", flush=True)
        draft(w, sources, left)
    rounds, issues, qa_res = 0, [], {}
    while True:
        issues = validate(w, sources)
        stage = "repair"
        if not issues:
            qa_res = qa(w)
            if not qa_res["ok"]:
                issues, stage = qa_issues(w, qa_res), "repair-qa"
        print(f"[validate/qa] round {rounds}: {len(issues)} issues", flush=True)
        if not issues or left[0] <= 0:
            break
        rounds += 1
        try:
            repair(w, base, issues, stage, left)
        except (ModelError, ValueError) as e:  # unparsable repair output counts as a spent round
            reasons.append(f"repair round {rounds} failed: {e}")
            if left[0] <= 0:
                break
    w.save(repair_rounds=rounds)
    validation_ok = not any(not i["path"].startswith("qa/") for i in issues)
    w.save(validation={"ok": validation_ok, "issues": [i for i in issues if not i["path"].startswith("qa/")]})
    if not validation_ok:
        w.save(status="failed", status_reasons=reasons + ["spec still invalid after repair budget"], qa=qa_res or None)
        return manifest(w)
    qa_res = qa(w) if not qa_res else qa_res
    w.save(qa=qa_res, video_seconds=_node("resolve.ts", str(w.spec_path))["seconds"])
    status = "ready"
    secs = w.results.get("video_seconds") or 0
    if secs > MAX_SECONDS:  # owner, 2026-11-30: flag, never reject
        status = "needs_review"
        reasons.append(f"long video: {secs:.0f}s (over {MAX_SECONDS}s)")
    if not qa_res["ok"]:
        status = "needs_review"
        reasons.append(f"QA still has {len(qa_res['issues'])} overlap/offcanvas issue(s) after repair budget")
    if max_factcheck_calls > 0:
        fc = factcheck(w, sources, factcheck_mode)  # a failed check sets needs_review in manifest()
        if fc.get("weak_claims"):
            sources, fc = ground_weak_claims(w, base, sources, fc, factcheck_mode)
        rv = review(w, sources)
        # ING-2: a beat too close to the source wording is rewritten, not just flagged
        # (owner, 2026-11-30). One paraphrase round (its own call, outside the draft
        # budget), re-validated, then factcheck and review run again on the new text.
        flagged = sorted(rv.get("verbatim") or {})  # only real copying is rewritten (owner, 2026-12-01)
        if flagged:
            print(f"[rights] paraphrasing {', '.join(flagged)}", flush=True)
            backup = w.spec_path.read_text()
            para = [{"path": f"beats/{b}/narration", "message": "copies a source passage word for word (ING-2). Rewrite this beat's narration in your own words: new sentence structure and phrasing, same meaning, same {=expr}/{slot} placeholders, about the same word count. Keep every `at` anchor in its visual inside the new narration's word count."} for b in flagged]
            iss = repair_until_clean(w, base, para, "repair-rights", sources)
            if iss:
                w.spec_path.write_text(backup)
                reasons.append("rights paraphrase reverted: the rewritten spec failed validation/QA")
            else:
                w.save(rights_paraphrased=flagged, video_seconds=_node("resolve.ts", str(w.spec_path))["seconds"])
                factcheck(w, sources, factcheck_mode)
                rv = review(w, sources)
        # Diagram meaning (owner, 2026-11-30: api-gateway drew partitioning for "run two so one
        # can fail"). One repair round with its own budget, then the check runs again; a
        # still-failing beat is flagged for a human.
        # The on-screen consistency check (screen.py: numbers, labels, counts) shares this one round.
        bad = {b: v for b, v in (rv.get("diagrams") or {}).items() if v["score"] < DIAGRAM_MIN}
        sbad = {b: r for b, r in (rv.get("screen") or {}).items() if r["issues"]}
        if bad or sbad:
            print(f"[diagram] repairing {', '.join(dict.fromkeys([*bad, *sbad]))}", flush=True)
            backup = w.spec_path.read_text()
            fixes = [{"path": f"beats/{b}/visual", "message": f"the diagram does not depict the narration (reviewer score {v['score']}, problem: {v['problem']}). Narration claim: \"{v['claim']}\". Redraw this beat's diagram so every step shows exactly what the narration says: redundancy means every client and every service can reach every replica: draw the replicas as a pool and connect the pool, never a full mesh of arrows; a failure marks the component dead (state dead, cross) and the next step reroutes flows through the survivors to all services; no arrow or flow may use a dead component as the active path. Keep every shape and arrow id used in steps.show, keep the narration and its `at` anchors valid."} for b, v in bad.items()]
            fixes += [{"path": i["path"], "message": i["message"]} for r in sbad.values() for i in r["issues"]]
            iss = repair_until_clean(w, base, fixes, "repair-diagram", sources)
            if iss:
                w.spec_path.write_text(backup)
                status = "needs_review"
                reasons.append("diagram repair reverted: the redrawn spec failed validation/QA")
                reasons += [f"diagram meaning: beat {b} scored {v['score']} ({v['problem']}): {v['claim'][:80]}" for b, v in bad.items()]
                reasons += [f"on-screen consistency: beat {i['path'].split('/')[1]} {i['check']} scored {i['score']}: {(i['fact'] or '')[:90]}" for r in sbad.values() for i in r["issues"]]
            else:
                w.save(diagram_repaired=list(bad), video_seconds=_node("resolve.ts", str(w.spec_path))["seconds"])
                factcheck(w, sources, factcheck_mode)
                rv = review(w, sources)
                still = {b: v for b, v in (rv.get("diagrams") or {}).items() if v["score"] < DIAGRAM_MIN}
                sstill = [i for r in (rv.get("screen") or {}).values() for i in r["issues"]]
                if still or sstill:
                    status = "needs_review"
                    reasons += [f"diagram meaning: beat {b} still scored {v['score']} ({v['problem']}) after repair: {v['claim'][:80]}" for b, v in still.items()]
                    reasons += [f"on-screen consistency: beat {i['path'].split('/')[1]} {i['check']} still scored {i['score']} after repair: {(i['fact'] or '')[:90]}" for i in sstill]
    else:
        status = "needs_review"
        reasons.append("factcheck skipped")
    try:  # after every spec edit (repair, rights, diagram), so the quiz checks the final narration
        print(f"[quiz] {model_for('EXPLAINER_MODEL')}", flush=True)
        qz = quiz(w, sources)
        if qz["status"] != "ok":
            status = "needs_review"
            reasons += [r_ for r_ in qz["reasons"] if r_ not in reasons]
    except (ModelError, RuntimeError, OSError, subprocess.TimeoutExpired) as e:  # the quiz never blocks a render
        status = "needs_review"
        reasons.append(f"quiz: stage failed: {str(e)[:160]}")
        w.save(quiz={"status": "needs_review", "reasons": [reasons[-1]], "valid": 0, "rounds": 0, "cost_usd": 0.0, "questions": [], "rounds_log": []})
    try:
        geometry(w)
    except RuntimeError as e:
        w.save(status="failed", status_reasons=reasons + [str(e)])
        return manifest(w)
    if w.results.get("geometry_warnings"):  # a clip drawn with defaults may not match the narration
        status = "needs_review"
        reasons += [f"geometry: {x}" for x in w.results["geometry_warnings"]]
    voice_stage(w, tts)
    if skip_render:
        w.save(render={"status": "skipped", "reason": "--skip-render"})
    else:
        rr = render(w, render_timeout)
        if rr.get("status") == "ok" and vision_audit(concept, vision):  # optional sample audit: a vision model looks at keyframes of the real MP4
            try:
                from . import critic
                print(f"[critic] {critic.vision_model()}", flush=True)
                cr = critic.critique(w.spec_path, Path(rr["mp4"]), w.ledger, w.root / "critic")
                w.save(critic=cr)
                if cr["blockers"] or cr["errors"] and len(cr["errors"]) == len(cr["frames"]):
                    status = "needs_review"  # TODO: a repair round (redraw the beat from the finding) instead of only flagging
                    reasons += critic.reasons(cr)
            except gateway.LlmBudgetReached:  # not a critic failure: the worker stops the batch, nothing is marked ready
                raise
            except Exception as e:  # the critic never fails a render; the scorecard counts unchecked videos
                w.save(critic={"error": f"{type(e).__name__}: {str(e)[:200]}", "findings": [], "blockers": 0, "minors": 0, "frames": [], "errors": [str(e)[:200]], "cost_usd": 0.0})
    w.save(status=status, status_reasons=reasons)
    return manifest(w)
