"""Pipeline stages. Each is a function over a Work directory (examples/generated/<concept>/)."""
from __future__ import annotations

import json
import os
import resource
import shutil
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

from interval_video_spec import validate_explainer

from . import prompts, voice
from .gateway import REPO, Ledger, ModelError, complete, list_models, model_for, parse_json

CORE = REPO / "packages/core"
REMOTION = REPO / "packages/remotion"
MANIM_PY = REPO / "workers/manim/.venv/bin/python"
FACTCHECK_THRESHOLD = float(os.environ.get("FACTCHECK_THRESHOLD", "0.8"))


@dataclass
class Work:
    concept: str
    title: str = ""
    family: str = "system-design"
    root: Path = field(default=None)  # type: ignore[assignment]
    results: dict = field(default_factory=dict)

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


# ---- a. draft -------------------------------------------------------------------------
def draft(w: Work, sources: list[dict], max_calls_left: list[int]) -> dict:
    msgs = prompts.draft_messages(w.concept, w.title, w.family, sources)
    (w.root / "draft.prompt.json").write_text(json.dumps(msgs[1:], indent=1))
    schema = None
    if os.environ.get("EXPLAINER_STRUCTURED") == "1":
        schema = json.loads((CORE / "schema/explainer.schema.json").read_text())
    max_calls_left[0] -= 1
    c = complete(ledger=w.ledger, stage="draft", model=model_for("EXPLAINER_MODEL"), messages=msgs, schema=schema, schema_name="explainer", max_tokens=20000)
    spec = parse_json(c.text)
    w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
    return spec


# ---- b. validate (+ c. qa) and repair ----------------------------------------------------
def validate(w: Work, sources: list[dict] | None = None) -> list[dict]:
    spec = w.spec()
    issues = [{"path": e.split(": ", 1)[0], "message": e.split(": ", 1)[-1]} for e in validate_explainer(spec)]
    if sources is not None:
        allowed = {s["url"] for s in sources}
        for s in spec.get("sources", []):
            if s.get("url") not in allowed:
                issues.append({"path": "sources", "message": f"source {s.get('url')} was not provided; cite only the given sources"})
        if not spec.get("sources"):
            issues.append({"path": "sources", "message": "cite the provided sources"})
    if not any(i["path"] != "sources" for i in issues):
        # json-schema clean: now the full zod rules + personalize of every scenario x level.
        issues += _node("validate.ts", str(w.spec_path))["issues"]
    return issues


def qa(w: Work) -> dict:
    args = [str(w.spec_path)]
    clips = _clip_paths(w, require=False)
    if clips:
        args += ["--clips", json.dumps(clips)]
    return _node("qa.ts", *args)


def repair(w: Work, base: list[dict], issues: list[dict], stage: str, left: list[int]) -> dict:
    left[0] -= 1
    msgs = prompts.repair_messages(base, w.spec(), issues)
    c = complete(ledger=w.ledger, stage=stage, model=model_for("EXPLAINER_MODEL"), messages=msgs, max_tokens=20000)
    spec = parse_json(c.text)
    w.spec_path.write_text(json.dumps(spec, indent=2) + "\n")
    return spec


# ---- c. factcheck -----------------------------------------------------------------------
def factcheck(w: Work, sources: list[dict]) -> dict:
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
    return {k: v for k, v in d.items() if Path(v).exists()}


def geometry(w: Work) -> dict:
    res = _node("resolve.ts", str(w.spec_path))
    scenes = set(prompts.scenes_available())
    clips: dict[str, str] = {}
    for g in res["geometry"]:
        if g["scene"] not in scenes:
            raise RuntimeError(f"beat {g['beat']} needs Manim scene {g['scene']!r}, which does not exist (available: {sorted(scenes)}); write the scene in workers/manim or redraft without geometry")
        out = w.root / "assets" / f"{g['beat']}.clip.json"
        params = {k: _num(v) for k, v in g["params"].items()}
        r = subprocess.run([str(MANIM_PY), "-m", "interval_manim", "export", g["scene"], "--params", json.dumps(params), "--out", str(out)], cwd=REPO / "workers/manim", capture_output=True, text=True, timeout=600)
        if r.returncode != 0:
            raise RuntimeError(f"manim export failed for {g['beat']}: {r.stderr[-500:]}")
        clips[g["scene"]] = str(out)  # remotion keys clips by scene name (or beat id)
        clips[g["beat"]] = str(out)
    w.save(geometry={"beats": len(res["geometry"]), "clips": clips, "cost_usd": 0.0})
    return w.results["geometry"]


# ---- f. voice ---------------------------------------------------------------------------
def voice_stage(w: Work, provider: str | None = None, language: str = "en") -> dict:
    tts = voice.provider(provider)
    res = _node("resolve.ts", str(w.spec_path))
    cache = REPO / "workers/generate/.tts-cache"
    items, cost, chars = [], 0.0, 0
    for b in res["beats"]:
        s = tts.speak(b["narration"], language, cache)
        items.append({"beat": b["id"], "key": s.key, "chars": s.characters, "seconds_est": round(s.seconds, 1), "audio": s.audio_path, "cached": s.cached})
        cost += s.cost_usd
        chars += s.characters
    out = {"provider": tts.name, "voice": tts.voice, "language": language, "characters": chars, "cost_usd": round(cost, 6), "timing": "estimated" if tts.name == "stub" else "provider", "beats": items,
           "note": "audio is not muxed into the MP4 yet: the Remotion composition has no audio track input"}
    w.save(voice=out)
    return out


# ---- g. render --------------------------------------------------------------------------
def render(w: Work, timeout: int = 900) -> dict:
    public = REMOTION / "public/specs/generated"
    public.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(w.spec_path, public / f"{w.concept}.json")
    clip_paths = {}
    for k, p in w.results.get("geometry", {}).get("clips", {}).items():
        dst = public / f"{w.concept}.{Path(p).name}"
        shutil.copyfile(p, dst)
        clip_paths[k] = f"specs/generated/{dst.name}"
    props = {"specPath": f"specs/generated/{w.concept}.json", "learner": {"level": "core"}, "clipPaths": clip_paths}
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
        out = {"status": "ok", "mp4": str(mp4), "video_seconds": res["seconds"], "wall_seconds": round(wall, 1), "cpu_seconds": round(cpu, 1), "cpu_per_video_minute": round(cpu / (res["seconds"] / 60), 1), "bytes": mp4.stat().st_size}
    w.save(render=out)
    return out


# ---- h. manifest ------------------------------------------------------------------------
def manifest(w: Work) -> dict:
    by_stage = w.ledger.by_stage()
    total = round(sum(s["cost_usd"] for s in by_stage.values()) + w.results.get("voice", {}).get("cost_usd", 0.0), 6)
    models = {r["stage"]: r["model"] for r in w.ledger.rows() if r.get("ok", True)}
    prices = {}
    try:
        for m in set(models.values()):
            p = list_models().get(m, {}).get("pricing", {})
            prices[m] = {"usd_per_mtok_in": round(float(p.get("prompt", 0)) * 1e6, 4), "usd_per_mtok_out": round(float(p.get("completion", 0)) * 1e6, 4)}
    except Exception:
        pass
    m = {
        "concept": w.concept,
        "title": w.title,
        "spec": str(w.spec_path.relative_to(REPO)),
        "status": w.results.get("status", "unknown"),
        "status_reasons": w.results.get("status_reasons", []),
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
        "video_seconds": w.results.get("video_seconds"),
    }
    (w.root / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    return m


# ---- the whole thing -----------------------------------------------------------------------
def run(concept: str, title: str, family: str, sources: list[dict], *, max_draft_calls: int = 4, max_factcheck_calls: int = 1, skip_render: bool = False, tts: str | None = None, render_timeout: int = 900) -> dict:
    w = Work(concept, title, family)
    w.results = {}
    left = [max_draft_calls]
    reasons: list[str] = []
    base = prompts.draft_messages(concept, title, family, sources)
    print(f"[draft] {model_for('EXPLAINER_MODEL')}", flush=True)
    draft(w, sources, left)
    rounds, issues, qa_res = 0, [], {}
    while True:
        issues = validate(w, sources)
        stage = "repair"
        if not issues:
            qa_res = qa(w)
            if not qa_res["ok"]:
                issues, stage = [{"path": f"qa/{i['beat']}@{i['t']}s", "message": i["message"]} for i in qa_res["issues"]], "repair-qa"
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
    if not qa_res["ok"]:
        status = "needs_review"
        reasons.append(f"QA still has {len(qa_res['issues'])} overlap/offcanvas issue(s) after repair budget")
    if max_factcheck_calls > 0:
        fc = factcheck(w, sources)
        if not fc["passed"]:
            status = "needs_review"
            reasons.append(f"factcheck mean {fc['mean_score']} (threshold {fc['threshold']}), {len(fc['weak_claims'])} weak claim(s): ADR conflict 1, human review instead of auto-publish")
    else:
        status = "needs_review"
        reasons.append("factcheck skipped")
    try:
        geometry(w)
    except RuntimeError as e:
        w.save(status="failed", status_reasons=reasons + [str(e)])
        return manifest(w)
    voice_stage(w, tts)
    if skip_render:
        w.save(render={"status": "skipped", "reason": "--skip-render"})
    else:
        render(w, render_timeout)
    w.save(status=status, status_reasons=reasons)
    return manifest(w)
