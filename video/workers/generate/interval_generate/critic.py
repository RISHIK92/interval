"""Frame critic: a vision model looks at a few keyframes of the rendered MP4 next to that beat's narration.

OPTIONAL SAMPLE AUDIT (owner, 2026-12-01): every frame is generated from an exact display list, so the pipeline
checks it programmatically instead (qa.ts: unreadable, cut-off, density, dead-invariant, overlap; review's
on-screen consistency questions, screen.py). stages.run calls this only for the VIDEO_CRITIC_SAMPLE share of
concepts (default 0 = off) or with `run --vision`.

The text-only checks (factcheck, diagram-meaning decision, QA geometry) never see the pixels, so a dead
gateway that still sends traffic, or a 27-arrow mesh, passes them. This stage extracts at most MAX_FRAMES
PNGs (540 px wide) with Remotion's bundled ffmpeg, sends each with its beat's narration to VISION_MODEL
(OpenRouter, through gateway.complete) and collects findings. A blocker makes the video needs_review.

TODO: a repair round (redraw the beat from the finding, as repair-diagram does), out of scope for now.

`python -m interval_generate.critic <spec.json> <video.mp4> [--out DIR]` runs it on an existing render.
"""
from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .gateway import REPO, Ledger, ModelError, complete, load_env_var, parse_json

REMOTION = REPO / "packages/remotion"
CORE = REPO.parent / "packages/video-core"  # in the monorepo workspace (ADR-0064)
KEYFRAMES_TS = Path(__file__).resolve().parents[1] / "scripts/keyframes.ts"
MAX_FRAMES = 8
FRAME_WIDTH = 540
AFTER_LAST_STEP = 0.5  # s after a diagram beat's last step: the picture has settled
AFTER_CHANGE = 0.6  # s after a failure / state-change step
DEFAULT_VISION_MODEL = "anthropic/claude-haiku-5.5"  # $0.10/M in, $0.50/M out; chosen over qwen3.8-flash (invalid JSON on 6/8 frames) and gemini-3.5-flash-lite (missed the contradictions, false "cut off" captions)
KINDS = ("mislabel", "contradiction", "clutter", "collision", "unreadable", "other")

SYSTEM = """You review one frame of a short vertical explainer video for software engineers. The style is a hand-drawn sketch: boxes, person icons, arrows, dots travelling along arrows (requests in flight), red crosses on dead components, short captions. You get the frame and what the narrator says during this beat. The caption at the bottom shows only the phrase being spoken right now, so a caption that ends mid-sentence is normal, not cut off. Report only real defects a viewer would notice.

The visual vocabulary (these are NOT defects):
- A small bar under (or beside) a component, outlined, with diagonal hatching inside, is a LOAD METER: how busy that component is. More fill = busier; orange/red hatching = hot or near capacity, green = fine, an empty outline = idle or no traffic. Red hatching is load, never "dead".
- A component is dead/failed ONLY when it has a big red X over it and is greyed out.
- Dashed grey arrows are inactive or failed paths; solid arrows are live paths.
- Blue dots on arrows are requests in flight; small dots between two components are health checks.
- A light rounded frame around several identical components labelled like "gateways ×3" is a POOL: arrows to the frame mean "to any member".
- Short monospace text under a component (e.g. "8.3k each", "40k dropped") is a value label for that component.
- The header (small tag + bold title) and the bottom caption are fixed layout; illustrative numbers come from a worked example.
Judge numbers only for consistency WITH THE NARRATION (e.g. a label says 2 req/s while the narration says 50k split over 3 nodes = a contradiction).

Finding kinds:
- mislabel: a component is labelled as something it is not, or an icon/shape is wrong for the named thing.
- contradiction: the picture contradicts the narration or itself. Examples: a component crossed out / greyed as dead that still has solid arrows or travelling dots going to or from it as if it were serving traffic (dashed faint arrows to a dead node are an acceptable "it was tried" hint only if traffic clearly goes elsewhere); redundancy narrated but each client reaches only one replica; a number on screen that disagrees with the narration.
- clutter: an unreadable tangle, for example many dozens of crossing arrows (about 15 or more lines crossing between two rows of boxes) so no one can follow a path.
- collision: text overlapping other text, or lines/arrows running through text.
- unreadable: text too small to read at phone size, or cut off at the frame edge.
- other: any other clear defect.

Severity: "blocker" for a defect that would teach something wrong or that a viewer cannot read past (mislabel, contradiction, heavy clutter, a collision that hides words); "minor" for a cosmetic issue. Do not report style preferences, empty space, or things you cannot see. If the frame is fine, return no findings.

Reply with JSON only: {"findings":[{"severity":"blocker"|"minor","kind":"mislabel|contradiction|clutter|collision|unreadable|other","explanation":"one line saying what is wrong and where"}]}"""


# ---- frame selection ------------------------------------------------------------------------
def timeline(spec_path: Path) -> dict:
    r = subprocess.run(["npx", "tsx", str(KEYFRAMES_TS), str(spec_path)], cwd=CORE, capture_output=True, text=True, timeout=240)
    line = next((ln for ln in reversed(r.stdout.splitlines()) if ln.startswith("{")), None)
    if line is None:
        raise RuntimeError(f"keyframes.ts failed: {(r.stderr or r.stdout)[-400:]}")
    return json.loads(line)


def pick_frames(tl: dict, max_frames: int = MAX_FRAMES) -> list[dict]:
    """Deterministic keyframes, in priority order, capped; returned in video order.
    1. each diagram beat at its last step + 0.5 s  2. each diagram step that fails something or changes a
    state, just after it  3. the predict  4. the hook  5. geometry (Manim) beats at their middle."""
    chosen: list[dict] = []
    seen: set[tuple[str, int]] = set()

    def add(beat: dict, t: float, why: str) -> None:
        t = round(min(max(t, beat["start"] + 0.2), beat["end"] - 0.1), 2)
        key = (beat["id"], int(t * 2))  # no two frames within half a second of one beat
        if key in seen:
            return
        seen.add(key)
        chosen.append({"beat": beat["id"], "t": t, "why": why, "narration": beat["narration"], "visual": beat["kind"]})

    beats = tl["beats"]
    for b in beats:
        if b["kind"] == "diagram" and b["steps"]:
            add(b, b["steps"][-1]["t"] + AFTER_LAST_STEP, "diagram, last step")
    for b in beats:
        if b["kind"] == "diagram":
            for s in b["steps"][:-1] if b["steps"] else []:
                if s["change"]:
                    add(b, s["t"] + AFTER_CHANGE, "failure/state change")
    for kind, why in (("predict", "predict"), ("hook", "hook")):
        for b in beats:
            if b["kind"] == kind:
                add(b, b["start"] + min(2.5, (b["end"] - b["start"]) / 2), why)
    for b in beats:
        if b["kind"] == "geometry":
            add(b, (b["start"] + b["end"]) / 2, "geometry (Manim)")
    chosen = chosen[:max_frames]
    chosen.sort(key=lambda f: f["t"])
    return chosen


def extract(mp4: Path, frames: list[dict], out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for f in frames:
        png = out_dir / f"{f['beat']}-{f['t']:.1f}s.png"
        r = subprocess.run(["npx", "remotion", "ffmpeg", "-y", "-loglevel", "error", "-ss", str(f["t"]), "-i", str(mp4), "-frames:v", "1", "-vf", f"scale={FRAME_WIDTH}:-1", str(png)], cwd=REMOTION, capture_output=True, text=True, timeout=120)
        if not png.exists() or png.stat().st_size == 0:
            raise RuntimeError(f"ffmpeg extracted no frame at {f['t']}s: {r.stderr[-300:]}")
        f["png"] = str(png)


# ---- the model call --------------------------------------------------------------------------
def vision_model() -> str:
    from .gateway import model_for
    return model_for("VISION_MODEL")  # VIDEO_CRITIC_MODEL in the monorepo .env


def _norm(raw: object) -> dict | None:
    if not isinstance(raw, dict):
        return None
    sev = "blocker" if str(raw.get("severity", "")).lower() == "blocker" else "minor"
    kind = str(raw.get("kind", "other")).lower()
    return {"severity": sev, "kind": kind if kind in KINDS else "other", "explanation": str(raw.get("explanation", ""))[:300]}


def judge(ledger: Ledger, model: str, frame: dict) -> list[dict]:
    b64 = base64.b64encode(Path(frame["png"]).read_bytes()).decode()
    user = [
        {"type": "text", "text": f"Beat \"{frame['beat']}\" ({frame['visual']}), frame at {frame['t']} s. The narrator says during this beat:\n\"{frame['narration']}\"\n\nWhat is wrong with this frame, if anything?"},
        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
    ]
    c = complete(ledger=ledger, stage="critic", model=model, messages=[{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}], json_mode=True, temperature=0.0, max_tokens=1500)
    frame["cost_usd"] = c.cost_usd
    return [f for f in (_norm(x) for x in parse_json(c.text).get("findings", [])) if f]


def critique(spec_path: Path, mp4: Path, ledger: Ledger, out_dir: Path, max_frames: int = MAX_FRAMES, model: str | None = None) -> dict:
    model = model or vision_model()
    frames = pick_frames(timeline(spec_path), max_frames)
    extract(mp4, frames, out_dir)
    errors: list[str] = []

    def one(f: dict) -> None:
        try:
            f["findings"] = judge(ledger, model, f)
        except (ModelError, ValueError, KeyError) as e:
            f["findings"] = []
            f["error"] = str(e)[:200]
            errors.append(f"{f['beat']}@{f['t']}s: {str(e)[:120]}")

    with ThreadPoolExecutor(max_workers=4) as ex:
        list(ex.map(one, frames))
    findings = [{**x, "beat": f["beat"], "t": f["t"]} for f in frames for x in f["findings"]]
    return {
        "model": model,
        "frames": [{k: v for k, v in f.items() if k != "narration"} for f in frames],
        "findings": findings,
        "blockers": sum(1 for x in findings if x["severity"] == "blocker"),
        "minors": sum(1 for x in findings if x["severity"] == "minor"),
        "errors": errors,
        "cost_usd": round(sum(f.get("cost_usd", 0.0) for f in frames), 6),
    }


def reasons(res: dict) -> list[str]:
    out = [f"frame critic: beat {x['beat']} at {x['t']}s, {x['kind']}: {x['explanation']}" for x in res["findings"] if x["severity"] == "blocker"]
    if res["frames"] and len(res["errors"]) == len(res["frames"]):
        out.append(f"frame critic did not run: {res['errors'][0]}")
    return out


def main(argv: list[str] | None = None) -> int:
    import argparse
    ap = argparse.ArgumentParser(prog="interval_generate.critic")
    ap.add_argument("spec"); ap.add_argument("mp4")
    ap.add_argument("--out", default="/tmp/critic-frames"); ap.add_argument("--model", default=None)
    ap.add_argument("--max-frames", type=int, default=MAX_FRAMES)
    ap.add_argument("--vision", action="store_true", help="send keyframes to the vision model (costs money); without it, print the programmatic QA findings for the spec and stop")
    a = ap.parse_args(argv)
    if not a.vision:
        from . import screen
        r = subprocess.run(["npx", "tsx", "scripts/qa.ts", str(Path(a.spec).resolve())], cwd=CORE, capture_output=True, text=True, timeout=240)
        res = json.loads(next(ln for ln in reversed(r.stdout.splitlines()) if ln.startswith("{")))
        for f in screen.qa_findings(res):
            print(f"{f['beat']:14} {f['t']:6.1f}s  {f['severity']:7} {f['kind']:13} {f['explanation']}")
        print(f"programmatic QA only: frames={res['frames']} findings={len(res['issues'])} (add --vision for the vision audit)")
        return 0
    ledger = Ledger(Path(a.out) / "ledger.jsonl")
    res = critique(Path(a.spec), Path(a.mp4), ledger, Path(a.out), a.max_frames, a.model)
    for f in res["frames"]:
        print(f"{f['beat']:14} {f['t']:6.1f}s  ({f['why']})")
        for x in f["findings"]:
            print(f"    {x['severity']:7} {x['kind']:13} {x['explanation']}")
        if f.get("error"):
            print(f"    ERROR {f['error']}")
    print(f"model={res['model']} blockers={res['blockers']} minors={res['minors']} cost=${res['cost_usd']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
