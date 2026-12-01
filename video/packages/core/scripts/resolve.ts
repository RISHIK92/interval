// `npx tsx scripts/resolve.ts <spec.json> [--diagram-steps]`: the resolved (general, core) narration per
// beat and each geometry beat's resolved scene params, as JSON. The generate pipeline uses it to
// fact-check the text a learner hears and to call the Manim exporter with numeric params.
// --diagram-steps adds, per diagram beat, a plain-text structural description of the diagram at each
// step (shapes with labels and states, arrows, flows, labels, meters), for the meaning review: the
// repeat expansion lives in personalize, so the walk is done here over the resolved beats.
import { readFileSync } from "node:fs";
import { Explainer, Learner, diagramState, estimateTiming, personalize, withLead } from "../src/index.ts";
import type { ResolvedBeat } from "../src/index.ts";

const spec = Explainer.parse(JSON.parse(readFileSync(process.argv[2]!, "utf8")));
const res = personalize(spec, Learner.parse({ level: "core", domain: "general" }));
const t = estimateTiming(res);

function diagramSteps(beat: ResolvedBeat) {
  const v = beat.visual;
  if (v.kind !== "diagram") return undefined;
  const bt = withLead(beat, t.beats.find((b) => b.id === beat.id)!);
  const label = new Map(v.diagram.shapes.map((s) => [s.id, `${s.id} "${s.label}" (${s.kind})`]));
  const name = (id: string) => (label.has(id) ? id : `${id}?`);
  return v.steps.map((step, k) => {
    const at = bt.lead !== undefined && step.at === bt.lead.at ? bt.lead.t : bt.words[Math.min(step.at, bt.words.length - 1)]!.start;
    const s = diagramState(v, bt, at + 1e-6);
    const lines: string[] = [];
    const shapes = v.diagram.shapes.filter((x) => s.shown.has(x.id));
    lines.push(`shapes: ${shapes.length === 0 ? "(none)" : shapes.map((x) => `${label.get(x.id)} [${s.state.get(x.id) ?? "ok"}${s.crosses.has(x.id) ? ", crossed out" : ""}]`).join("; ")}`);
    const arrows = v.diagram.arrows.filter((a) => s.shown.has(`${a.from}->${a.to}`));
    lines.push(`arrows: ${arrows.length === 0 ? "(none)" : arrows.map((a) => `${a.from}->${a.to}${a.label ? ` "${a.label}"` : ""}${a.style === "dashed" ? " (dashed)" : ""}`).join(", ")}`);
    const flows = s.flows.filter((f) => f.end > at + 1e-6);
    if (flows.length > 0)
      lines.push(`traffic flowing: ${flows.map((f) => {
        const hops = f.flow.path.map(name);
        if (f.flow.from?.length) hops[0] = `[${f.flow.from.join(" | ")}] (each in turn)`;
        if (f.flow.pick) hops[hops.length - 1] = `one of [${(f.flow.targets ?? []).filter((id) => s.state.get(id) !== "dead").join(", ")}] (${f.flow.pick}; dead targets are skipped)`;
        return hops.join(" -> ");
      }).join("; ")}`);
    if (s.labels.size > 0) lines.push(`labels: ${[...s.labels].map(([id, l]) => `${id}: "${l.text}"`).join("; ")}`);
    if (s.meters.size > 0) lines.push(`meters: ${[...s.meters].map(([id, m]) => `${id}: ${Math.round(m.value * 100)}%`).join("; ")}`);
    if (s.highlight.size > 0) lines.push(`highlighted: ${[...s.highlight].join(", ")}`);
    if (step.pulse?.length) lines.push(`health-check pings: ${step.pulse.map((p) => `${p.from} <-> ${p.to.join(", ")}`).join("; ")}`);
    const said = beat.words.slice(Math.max(0, step.at - 3), step.at + 4).join(" ");
    return { step: k + 1, at: step.at, said, describe: step.describe, state: lines.join("\n") };
  });
}

console.log(
  JSON.stringify({
    seconds: Math.round(t.total * 10) / 10,
    beats: res.beats.map((b) => ({ id: b.id, kind: b.visual.kind, narration: b.narration, words: b.words.length })),
    geometry: res.beats.flatMap((b) => (b.visual.kind === "geometry" ? [{ beat: b.id, scene: b.visual.scene, params: b.visual.params }] : [])),
    ...(process.argv.includes("--diagram-steps") ? { diagrams: res.beats.flatMap((b) => (b.visual.kind === "diagram" ? [{ beat: b.id, narration: b.narration, steps: diagramSteps(b) }] : [])) } : {}),
  }),
);
