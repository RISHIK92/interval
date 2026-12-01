// Full spec validation for the generate pipeline: `npx tsx scripts/validate.ts <spec.json>`.
// Prints {"ok": bool, "issues": [{path, message}]} as JSON. Beyond the zod schema it checks the
// ADR-0062 rules the examples tests enforce (every arrow shown by a step, every anchor inside
// its narration), the generation rules (one predict beat, priority-1 beats, sources, no bare
// numbers in text), and personalizes every scenario x level so expression errors surface.
import { readFileSync } from "node:fs";
import { DEFAULT_SIZE, Explainer, Learner, diagramIds, estimateTiming, flowPairs, hopArrow, personalize } from "../src/index.ts";

type Issue = { path: string; message: string };
const issues: Issue[] = [];
const add = (path: string, message: string) => issues.push({ path, message });

function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: validate.ts <spec.json>");
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    add("(file)", `not valid JSON: ${(e as Error).message}`);
    return out();
  }
  const r = Explainer.safeParse(raw);
  if (!r.success) {
    for (const i of r.error.issues) add(i.path.join("/") || "(root)", i.message);
    return out();
  }
  const spec = r.data;

  spec.beats.forEach((b, bi) => {
    const p = `beats/${bi}(${b.id})`;
    const words = b.narration.trim().split(/\s+/).length;
    const v = b.visual;
    const ats: [string, number][] = [];
    if (v.kind === "diagram") {
      v.steps.forEach((s, i) => ats.push([`steps/${i}`, s.at]));
      const shown = new Set(v.steps.flatMap((s) => s.show ?? []));
      for (const a of v.diagram.arrows) if (!shown.has(`${a.from}->${a.to}`)) add(`${p}/visual`, `arrow ${a.from}->${a.to} is never shown by a step (steps.show must list "${a.from}->${a.to}")`);
      for (const s of v.diagram.shapes) if (s.kind !== "group" && !shown.has(s.id)) add(`${p}/visual`, `shape ${s.id} is never shown by a step${s.repeat ? ` (list the group id "${s.id}": it shows every copy)` : ""}`);
      // A repeated shape may be named as a group ("s") or by copy ("s3"); so may an arrow's ends.
      const copies = (id: string) => [id, ...[...diagramIds(v.diagram.shapes)].filter((x) => x.startsWith(id) && /^\d+$/.test(x.slice(id.length)))];
      const known = new Set([...diagramIds(v.diagram.shapes), ...v.diagram.arrows.flatMap((a) => copies(a.from).flatMap((f) => copies(a.to).map((t) => `${f}->${t}`)))]);
      v.steps.forEach((s, i) => {
        for (const k of [...(s.show ?? []), ...(s.hide ?? []), ...(s.highlight ?? [])]) if (!known.has(k)) add(`${p}/visual/steps/${i}`, `unknown shape or arrow id "${k}"`);
      });
    }
    if (v.kind === "hook" || v.kind === "math") v.lines.forEach((l, i) => ats.push([`lines/${i}`, l.at]));
    if (v.kind === "math" && v.callout) ats.push(["callout", v.callout.at]);
    if (v.kind === "cards") v.cards.forEach((c, i) => ats.push([`cards/${i}`, c.at]));
    if (v.kind === "checklist") v.items.forEach((c, i) => ats.push([`items/${i}`, c.at]));
    for (const [where, at] of ats) if (at >= words) add(`${p}/visual/${where}`, `anchor at=${at} is outside the narration (${words} words, valid 0..${words - 1})`);
    if (v.kind === "predict" && v.answer >= v.options.length) add(`${p}/visual/answer`, "answer index is outside options");

    // Numbers come only from vars: a digit outside {=expr} in visible text or narration is a model-written figure.
    const texts: [string, string][] = [[`${p}/narration`, b.narration]];
    if (v.kind === "hook" || v.kind === "math") v.lines.forEach((l, i) => texts.push([`${p}/visual/lines/${i}`, l.text]));
    if (v.kind === "cards") v.cards.forEach((c, i) => texts.push([`${p}/visual/cards/${i}`, `${c.title} ${c.body}`]));
    if (v.kind === "checklist") v.items.forEach((c, i) => texts.push([`${p}/visual/items/${i}`, c.text]));
    if (v.kind === "diagram") v.steps.forEach((s, i) => (s.label ?? []).forEach((l, j) => texts.push([`${p}/visual/steps/${i}/label/${j}`, l.text])));
    for (const [where, t] of texts) {
      const bare = t.replace(/\{=[^}]*\}/g, "").replace(/\{[^}]*\}/g, "");
      // A figure stands alone: digits glued to letters are part of a name (base64, SHA256,
      // HTTP2, IPv6, L4; golden-4: jwt failed on "base64"); single digits ("Server 5") are fine.
      const m = bare.match(/(?<![A-Za-z0-9.,])(?:\d[\d,]*\.\d+|\d{2,}[\d,]*|\d+\s?(%|k\b|ms\b|s\b|x\b))(?![A-Za-z])/);
      if (m) add(where, `bare number "${m[0]}" in "${t}": write every figure as {=expr|fmt} from vars/derived`);
      // A share spelled out after a placeholder ("{=hit|int}pct") renders as "85pct".
      if (/\}\s*(pct|percent)\b/i.test(t)) add(where, `"${t}" spells out a percentage: keep the share as a fraction (0.85) and write {=share|pct}, which renders "85%"`);
    }
  });

  const kinds = spec.beats.map((b) => b.visual.kind);
  if (!kinds.includes("predict")) add("beats", "no predict beat (add one kind=predict beat)");
  if (kinds.filter((k) => k === "predict").length > 2) add("beats", "more than 2 predict beats");
  if (!spec.beats.some((b) => b.priority === 1)) add("beats", "no priority-1 beat");
  if (spec.beats.some((b) => b.priority !== 1) === false) add("beats", "use priority 2/3 for optional beats so the length can shrink");
  if (!spec.beats.some((b) => b.levels.length < 3)) add("beats", "no beat is limited by levels (use intro/core/deep variants)");
  if (spec.sources.length === 0) add("sources", "no sources cited");
  if (spec.slots.length === 0) add("slots", "no slots declared");
  if (!spec.scenarios.some((s) => s.domain === "general")) add("scenarios", "need a scenario with domain general (the default)");
  const ids = new Set(spec.beats.map((b) => b.id));
  if (ids.size !== spec.beats.length) add("beats", "duplicate beat ids");
  (spec.quiz ?? []).forEach((q, i) => {
    if (!ids.has(q.beat)) add(`quiz/${i}/beat`, `beat "${q.beat}" does not exist`);
    if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== q.options.length) add(`quiz/${i}/options`, "options must be distinct");
  });

  // Personalize every scenario x level: catches unknown variables, bad expressions, missing words/slots.
  if (issues.length === 0 || issues.every((i) => !i.message.includes("outside"))) {
    for (const sc of spec.scenarios) {
      for (const level of ["intro", "core", "deep"] as const) {
        try {
          const learner = Learner.parse({ level, domain: sc.domain });
          const res = personalize(spec, learner);
          const t = estimateTiming(res);
          // Repeated shapes: the expanded copies must not collide with other shapes in this scenario.
          for (const b of res.beats) {
            if (b.visual.kind !== "diagram") continue;
            const solid = b.visual.diagram.shapes.filter((x) => x.kind !== "group");
            const box = (x: (typeof solid)[number]) => ({ ...(x.size ?? DEFAULT_SIZE[x.kind]), ...x.at });
            solid.forEach((x, i) =>
              solid.slice(i + 1).forEach((y) => {
                const a = box(x), c = box(y), e = 0.001;
                if (a.col < c.col + c.cols - e && c.col < a.col + a.cols - e && a.row < c.row + c.rows - e && c.row < a.row + a.rows - e)
                  add(`personalize(${sc.id},${level})/beats/${b.id}`, `shapes ${x.id} and ${y.id} overlap in scenario ${sc.id}; move shapes apart or shrink the repeated shape's size box`);
              }),
            );
          }
          // Flows and pulses ride arrows, in either direction (a response rides its request's arrow back)
          // that a step has shown by then. A dot with no arrow would float in empty space.
          for (const b of res.beats) {
            if (b.visual.kind !== "diagram") continue;
            const { shapes, arrows } = b.visual.diagram;
            const shown = new Set<string>();
            b.visual.steps.forEach((st, i) => {
              for (const k of st.show ?? []) shown.add(k);
              const where = `beats/${b.id}/visual/steps/${i}`;
              const visible = (x: { from: string; to: string }) => shown.has(`${x.from}->${x.to}`);
              for (const f of st.flows ?? [])
                for (const [from, to] of flowPairs(f, shapes)) {
                  const ar = hopArrow(shapes, arrows, from, to, true);
                  if (ar === undefined) add(`${where}/flows/${f.id}`, `flow ${f.id}: hop ${from} -> ${to} has no arrow ${from}->${to}; dots may only travel along arrows (add that arrow, or fix the flow's path/targets so every hop follows one; for a pool, connect the pool and name the pool id on the path)`);
                  else if (!visible(ar)) add(`${where}/flows/${f.id}`, `flow ${f.id}: hop ${from} -> ${to} runs on arrow ${ar.from}->${ar.to}, which no step has shown by then (show it at or before this step)`);
                }
              for (const p of st.pulse ?? [])
                for (const to of p.to) {
                  const ar = hopArrow(shapes, arrows, p.from, to, true);
                  if (ar === undefined) add(`${where}/pulse`, `pulse ${p.from} -> ${to} has no arrow between them (either direction); a ping may only travel along an arrow: add one or pulse to a shape it connects to`);
                  else if (!visible(ar)) add(`${where}/pulse`, `pulse ${p.from} -> ${to} runs on arrow ${ar.from}->${ar.to}, which no step has shown by then`);
                }
            });
          }
          // Owner, 2026-11-30: longer is fine; only too short is a defect. Over 120s goes to
          // human review (stages.run), never a repair round.
          if (sc.domain === "general" && level === "core" && t.total < 35) add("(timing)", `core video is ${t.total.toFixed(0)}s; too short (at least 35s)`);
        } catch (e) {
          add(`personalize(${sc.id},${level})`, (e as Error).message);
        }
      }
    }
  }
  out();
}

function out() {
  const seen = new Set<string>();
  const uniq = issues.filter((i) => (seen.has(i.path + i.message) ? false : (seen.add(i.path + i.message), true)));
  console.log(JSON.stringify({ ok: uniq.length === 0, issues: uniq.slice(0, 40) }));
}
main();
