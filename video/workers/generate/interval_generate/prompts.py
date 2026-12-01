"""Prompt construction: the ADR rules, the spec contract and few-shot examples, all read from the repo."""
from __future__ import annotations

import json
import re
from pathlib import Path

from .gateway import REPO

RULES = """You write Interval explainer specs (spec v2, ADR-0062): a 45-75 second visual explainer of ONE software-engineering concept, as a single JSON object. Reply with the JSON object only, no prose, no code fence.

HARD RULES (a validator rejects the spec otherwise; the model never writes figures):
1. NUMBERS: every number a viewer sees or hears comes from `vars` / `derived` and is written as {=expr|fmt} (fmt: int, k, 1dp, pct, raw; pct takes a FRACTION: 0.85 → "85%", so keep shares as fractions in vars and write {=hit|pct}, never "pct" or "percent" as text) in narration, line text, labels, cards. No bare figures (no "100", "5k", "50%") in any Text. Expr fields (flow.rate, meter.value) are expressions too. Single digits inside names ("Server 5", "L4", "N + 1") are fine. Put the arithmetic in `derived` (e.g. "need": "ceil(users/capacity)") and show it as worked math. Expressions: + - * / ( ) numbers, variable names, ceil() floor() round() min() max(). Every var used must exist in vars or derived. Scenarios override `vars` only (never add a name that is not in the base vars) and supply `words` ({w:word} placeholders, keep the same keys in every scenario). Include scenarios general (default), ecommerce, gaming and fintech, with plausible different var values. Numbers are illustrative: label them so.
2. GRID: diagrams sit on a 24 col x 16 row grid, no automatic layout. Default sizes (cols x rows): client 2x2, service 3x2, database 2x2, cache 3x2, queue 3x2, group 4x4, note 3x2. at.col + cols <= 24, at.row + rows <= 16. Shapes (except groups) never overlap; leave at least one empty cell between shapes so arrows are visible. A label has at most cols*5 characters (service: 15, client/database: 10). One arrow per pair of shapes, either direction. Ids match ^[a-z0-9][a-z0-9_-]{0,31}$. Keep text short: it must fit on a phone-width canvas without overlapping.
2b. REPEATED SHAPES: when the maths says N of something (servers, shards, replicas), do not draw a fixed number. Draw ONE shape with `repeat` and let the count come from a derived var, so every scenario draws its own N: {"id":"s","kind":"service","label":"server {i}","at":{"col":0,"row":12},"size":{"cols":24,"rows":2},"repeat":{"count":"servers","max":12,"dir":"row"}}. `size` is then the box the copies spread over (row = side by side, column = stacked), `{i}` in the label is the copy number, copies are s1..sN. Name the group ("s") in steps.show, arrows ("lb->s"), flow targets, state, meter and cross to mean every copy; name one copy ("s3") for a single one (it is ignored in a scenario that draws fewer, so pick low numbers such as s3). Above `max` the picture shows max-1 copies and a "+k more" marker. Keep max <= 12 and the copies' label short (about 8 characters); the box must not touch other shapes.
2c. POOLS, DEAD SHAPES, FLOWS: replicas that do the same job (gateways, workers, replicas) are drawn as a POOL, never as a mesh. Add "pool": true to the repeat (or "in": "<id of a group shape you placed around the copies>"): a light frame labelled "<label> x<count>" is drawn around the copies with id "<id>-pool", and arrows attach to the frame: write the arrows to "<id>-pool" ("clients->gw-pool", "gw-pool->s"), one arrow per tier, never one per member (more than 8 arrows on screen, or about 6 crossings, fails QA). Full connectivity is implied by the pool arrows. Flows follow arrows: every hop of a flow path and every pulse leg (either direction for pulses) must follow an arrow that a step has shown, otherwise the dot floats and the validator rejects it. Put the pool id on a flow path ("gw-pool") and each dot picks a live member in turn; with pick+targets the last hop goes to one live target per dot. A dead shape (state dead or cross) is out of service: every arrow to or from it is drawn dashed and faint, no new dot goes through it (a flow whose fixed path crosses it simply carries no dots), and a flow with targets skips dead ones. So show failover by killing one member of the pool and leaving the flow running: dots go to the survivors and every service is still reached. Example: {"id":"gw","kind":"service","label":"gw {i}","at":{"col":3,"row":6},"size":{"cols":18,"rows":2},"repeat":{"count":"gateways","max":6,"pool":true}} with arrows [{"from":"users","to":"gw-pool"},{"from":"gw-pool","to":"s"}], step show ["users","gw","s","users->gw-pool","gw-pool->s"], flow {"id":"req","path":["users","gw","s1"],"pick":"round-robin","targets":["s"],"rate":"9"}, then a later step {"state":[{"id":"gw2","state":"dead"}],"cross":["gw2"]}. A per-member arrow (an arrow to "gw2") is drawn only when a step must show that one link. Labels of a pool read from the frame: keep a member's label short ("gw {i}").
3. ARROWS BY STEPS: nothing shows until a step shows it. `steps[].show` must list EVERY shape id and every arrow as "from->to" (exactly the arrow's from and to). Step `at` is a word index into that beat's narration (0-based, must be < the word count) and steps are in increasing `at`. Use flows (dots travelling along path ids), meter (0..1 expr), state (ok/hot/dead), label, highlight, cross for motion. Each step has a `describe`.
4. PREDICT BEAT: exactly one beat of kind "predict" in the middle-to-late part (question, 2-4 options, answer index, explain, concept tag) that asks the viewer to predict what happens next before the next beat reveals it.
5. LEVELS AND PRIORITIES: every beat has priority 1 (always kept), 2 or 3 (dropped first to fit a time budget) and `levels` (subset of intro/core/deep). At least one beat has priority 2 or 3, and at least one beat is limited to ["core","deep"] or ["deep"] (extra depth) or ["intro","core"]. Beat anchors: `at` of each line/card/item/callout < narration word count. Narration is spoken text: 15-40 words per beat, plain sentences, no markup other than {=expr|fmt}, {slot}, {w:word}.
6. SLOTS: declare at least a project slot ({project}, default "your app") and one tech slot whose `options` lists real tools for the concept (e.g. nginx, envoy), used in narration or headers as {id}. Slot text must read correctly with the default AND with any option.
7. SOURCES: `sources` lists ONLY the sources provided (title + exact url). The narration draws only on the provided passages: every statement must be stated by them or follow directly from them. No extra tips, rules of thumb or advice the passages don't give (owner, 2026-11-30: strict grounding). Never copy a source's figures: scenario numbers are the spec's own illustrative vars.
8. STRUCTURE: 6-9 beats: hook -> problem -> worked math -> mechanism (diagram) -> predict -> consequence -> optional depth -> recap checklist. Vary visual kinds (hook, math, diagram, cards, checklist, predict). Use a `geometry` beat ONLY if a scene listed below fits the concept; otherwise never use geometry. Optional beat fields: teaches+recap (a prerequisite concept id and its one-sentence recap), emphasisFor+extra, header {tag,title}. `describe` fields are plain-language alt text.
8b. DIAGRAM FAITHFULNESS: the picture must show what the narration claims, step by step (a reviewer reads your diagram as text and checks it). Redundancy means FULL connectivity: every client reaches every replica and every replica reaches every service behind it, which a POOL (rule 2c) says with one arrow per tier (splitting clients or services between replicas is partitioning, not redundancy; never draw the full mesh arrow by arrow). Show a failure with state "dead" (and cross) on the failed component, then show failover by rerouting: a new step whose flows send traffic through the surviving replica to all the services. Never leave arrows or flows to a dead component as the active path (stop its flow, flow only through live ones). Each label, arrow and shape must be the real thing the narration names.
9. family is one of: distributed-systems, databases, system-design, software-design, backend. concept and title as given by the user.
"""


SCENE_CATALOG = REPO / "workers/manim/interval_manim/scenes/catalog.json"


def scene_catalog() -> dict:
    """Manim scenes with their params (workers/manim/.../catalog.json)."""
    return {k: v for k, v in json.loads(SCENE_CATALOG.read_text()).items() if not k.startswith("_")}


def scenes_available() -> list[str]:
    return sorted(scene_catalog())


def scene_params_text(scene: str) -> str:
    ps = scene_catalog()[scene]["params"]
    return "; ".join(f"{k} ({v['type']}, {v['min']}..{v['max']}, default {v['default']}: {v['means']})" for k, v in ps.items())


def contract() -> str:
    return (REPO.parent / "packages/video-core/src/spec.ts").read_text()


def few_shots() -> str:
    parts = []
    for name in ("consistent-hashing", "load-balancer"):
        data = json.loads((REPO / f"examples/{name}.json").read_text())
        parts.append(f"### Example: {name}\n{json.dumps(data, separators=(',', ':'))}")
    return "\n\n".join(parts)


def sources_block(sources: list[dict]) -> str:
    out = []
    for i, s in enumerate(sources, 1):
        out.append(f"[{i}] {s['title']} <{s['url']}>\n" + "\n".join(f"- {p}" for p in s["passages"]))
    return "\n\n".join(out)


def draft_messages(concept: str, title: str, family: str, sources: list[dict], plan: dict | None = None, further_reading: list[dict] | None = None) -> list[dict]:
    system = (
        RULES
        + "\nManim geometry scenes available (use one only if it fits): " + "; ".join(f"{k} (for {v['for']})" for k, v in scene_catalog().items()) + ".\n"
        + "\nThe spec contract (zod, the single definition):\n```ts\n"
        + contract()
        + "\n```\nThe Diagram type (from @interval/diagrams) is: {title, shapes:[{id,kind,label,at:{col,row},size?:{cols,rows}}], arrows:[{from,to,label?<=20 chars,style?:'solid'|'dashed'}]}, where a shape may also carry repeat:{count:Expr,max:int<=16,dir?:'row'|'column'} (rule 2b); kind is one of client, service, database, cache, queue, group, note.\n"
        + "\nTwo approved specs follow as few-shot examples. Match their structure, not their content.\n\n"
        + few_shots()
    )
    user = (
        f"Write the spec for concept id `{concept}`, title \"{title}\", family `{family}`.\n\n"
        f"Source passages (cite them in `sources`, draw the narration from them):\n\n{sources_block(sources)}\n\n"
        + constraints_block(plan)
        + further_block(further_reading)
        + "Return the JSON object only."
    )
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def further_block(items: list[dict] | None) -> str:
    if not items:
        return ""
    links = "\n".join(f"- {i['title']} <{i['url']}>" for i in items)
    return ("Go-deeper links (Interval articles shown beside the video; titles only: do NOT cite them in `sources` and draw no facts from them):\n" + links + "\n\n")


def constraints_block(plan: dict | None) -> str:
    """The plan stage's decisions as HARD CONSTRAINTS for the draft."""
    if not plan:
        return ""
    lines = []
    for slot in plan.get("tech_slots", []):
        lines.append(f"- Tech slot options: the tech slot's `options` must be exactly {slot['options']} (a decision model rated them relevant); default is one of them.")
    if not plan.get("tech_slots"):
        lines.append("- Tech slot: use only widely known real tools for the concept.")
    if plan.get("scenarios"):
        lines.append(f"- Scenarios: include the scenario domains {plan['scenarios']} (plus general) and no other domains.")
    for pr in plan.get("prerequisites", []):
        lines.append(f"- Prerequisite: include one beat with `teaches`: \"{pr['slug']}\" and a one-sentence `recap` of {pr['name']}.")
    scene = plan.get("manim_scene", "none")
    lines.append("- Geometry: do NOT use a geometry beat." if scene == "none" else f"- Geometry: use exactly one geometry beat with scene {scene!r}. Its `params` take ONLY these keys, each a plain number (or an {{=expr}} over vars), nothing else: {scene_params_text(scene)}.")
    return "HARD CONSTRAINTS from the planning stage (the validator and reviewers check these):\n" + "\n".join(lines) + "\n\n"


def repair_messages(base: list[dict], spec: dict, issues: list[dict]) -> list[dict]:
    listing = "\n".join(f"- {i['path']}: {i['message']}" for i in issues[:40])
    return base + [
        {"role": "assistant", "content": json.dumps(spec, separators=(",", ":"))},
        {
            "role": "user",
            "content": "The checker found these problems with your spec:\n"
            + listing
            + "\n\nFix every one, change nothing else that already passes, and return the complete corrected JSON object only.",
        },
    ]


FACTCHECK_SYSTEM = """You fact-check the narration of a short educational explainer against the given source passages. Judge each factual claim in each beat's narration: is it supported by the passages, or a plainly correct general fact that follows from them? Numbers written in the narration are the explainer's own illustrative scenario figures: do NOT judge them as claims about the real world, only judge the statements around them. Score each claim from 0 to 1 (1 = directly supported, 0.7 = reasonable inference, below 0.5 = unsupported or contradicted). Reply with JSON only."""

FACTCHECK_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "claims": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "beat": {"type": "string"},
                    "claim": {"type": "string"},
                    "score": {"type": "number"},
                    "source": {"type": "integer"},
                    "note": {"type": "string"},
                },
                "required": ["beat", "claim", "score", "source", "note"],
            },
        },
        "overall": {"type": "number"},
    },
    "required": ["claims", "overall"],
}
