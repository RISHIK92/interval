// `npx tsx scripts/resolve.ts <spec.json> [--diagram-steps]`: the resolved (general, core) narration per
// beat and each geometry beat's resolved scene params, as JSON. The generate pipeline uses it to
// fact-check the text a learner hears and to call the Manim exporter with numeric params.
// --diagram-steps adds, per diagram beat, a plain-text structural description of the diagram at each
// step (shapes with labels and states, arrows, flows, labels, meters), for the meaning review: the
// repeat expansion lives in personalize, so the walk is done here over the resolved beats.
import { readFileSync } from "node:fs";
import { Explainer, Learner, computeVars, diagramState, estimateTiming, personalize, withLead } from "../src/index.ts";
import type { ResolvedBeat } from "../src/index.ts";

// --screen-facts adds, per beat, every fact on screen as plain text (shape labels with kind and state,
// group/pool labels with the members drawn, counts of look-alike shapes, arrow labels, status labels,
// meter values, crosses, math lines, card texts), from the resolved core/general variant, plus the worked
// example's numbers, for the semantic consistency check (labels vs narration vs each other).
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

type Facts = { beat: string; kind: string; narration: string; steps?: { step: number; said: string; lines: string[] }[]; lines?: string[] };
const stem = (label: string) => label.replace(/\s*\d+$/, "").trim().toLowerCase();

function diagramFacts(beat: ResolvedBeat): Facts {
  const v = beat.visual;
  if (v.kind !== "diagram") throw new Error("not a diagram");
  const bt = withLead(beat, t.beats.find((b) => b.id === beat.id)!);
  const shapes = v.diagram.shapes;
  const byId = new Map(shapes.map((x) => [x.id, x]));
  const size = (x: (typeof shapes)[number]) => x.size ?? { cols: x.kind === "group" ? 4 : x.kind === "client" || x.kind === "database" ? 2 : 3, rows: x.kind === "group" ? 4 : 2 };
  const inside = (g: (typeof shapes)[number], x: (typeof shapes)[number]) => {
    const gs = size(g), xs = size(x);
    const [cx, cy] = [x.at.col + xs.cols / 2, x.at.row + xs.rows / 2];
    return cx >= g.at.col && cx <= g.at.col + gs.cols && cy >= g.at.row && cy <= g.at.row + gs.rows;
  };
  const steps = v.steps.map((step, k) => {
    const at = bt.lead !== undefined && step.at === bt.lead.at ? bt.lead.t : bt.words[Math.min(step.at, bt.words.length - 1)]!.start;
    const s = diagramState(v, bt, at + 1e-6);
    const st = (id: string) => s.state.get(id) ?? "ok";
    const lines: string[] = [];
    const drawn = shapes.filter((x) => s.shown.has(x.id));
    for (const x of drawn)
      lines.push(`${x.kind === "group" ? "group/pool" : "shape"} ${x.id} labelled "${x.label}" (${x.kind})${st(x.id) === "ok" ? "" : `, state ${st(x.id)}`}${s.crosses.has(x.id) ? ", crossed out" : ""}`);
    const stems = new Map<string, typeof drawn>();
    for (const x of drawn.filter((y) => y.kind !== "group" && y.kind !== "note")) stems.set(stem(x.label), [...(stems.get(stem(x.label)) ?? []), x]);
    for (const [name, xs] of stems) {
      if (xs.length < 2) continue;
      const dead = xs.filter((x) => st(x.id) === "dead" || s.crosses.has(x.id)).length;
      lines.push(`count: ${xs.length} "${name}" shapes drawn (${xs.length - dead} alive, ${dead} dead, ${xs.filter((x) => st(x.id) === "hot").length} hot)`);
    }
    for (const g of drawn.filter((y) => y.kind === "group")) {
      const linked = new Set<string>(g.members ?? []);
      for (const a of v.diagram.arrows) {
        if (a.to === g.id && s.shown.has(a.from)) linked.add(a.from);
        if (a.from === g.id && s.shown.has(a.to)) linked.add(a.to);
      }
      const isAlive = (id: string) => byId.get(id) !== undefined && st(id) !== "dead" && !s.crosses.has(id);
      if (g.members !== undefined && g.members.length > 0) {
        // A pool of repeat copies: its members are the copies, and an overflow marker ("+k
        // more") stands for the rest. Other shapes inside the frame are not members (golden-2).
        const shown = new Set(drawn.map((x) => x.id));
        const repeated = g.members[0]!.replace(/\d+$/, ""); // copies are <id>1..<id>N; the marker is <id>-more
        const more = drawn.find((x) => x.id === `${repeated}-more`);
        const copies = g.members.filter((id) => shown.has(id) && id !== more?.id);
        const k = Number(/\+(\d+)/.exec(more?.label ?? "")?.[1] ?? 0);
        lines.push(`count: group "${g.label}" (${g.id}) shows ${copies.length} of its ${copies.length + k} members (${copies.join(", ") || "none"})${more ? ` plus a "${more.label}" marker` : ""}; ${copies.filter(isAlive).length} of those alive`);
        continue;
      }
      const geo = drawn.filter((x) => x.kind !== "group" && inside(g, x)).map((x) => x.id);
      const all = [...new Set([...geo, ...[...linked].filter((id) => s.shown.has(id))])].filter((id) => id !== g.id);
      lines.push(`count: group "${g.label}" (${g.id}) has ${all.length} member shapes drawn (${all.join(", ") || "none"}); ${all.filter(isAlive).length} alive`);
    }
    for (const a of v.diagram.arrows.filter((x) => s.shown.has(`${x.from}->${x.to}`) && x.label !== undefined)) lines.push(`arrow ${a.from}->${a.to} labelled "${a.label}"`);
    for (const [id, l] of s.labels) if (s.shown.has(id)) lines.push(`status label under ${id} ("${byId.get(id)?.label}"): "${l.text}"`);
    for (const [id, m] of s.meters) if (s.shown.has(id)) lines.push(`load meter under ${id} ("${byId.get(id)?.label}"): ${Math.round(m.value * 100)}% full`);
    if (s.flows.some((f) => f.end > at + 1e-6)) lines.push("traffic dots flow along the arrows (illustrative rate, not a number)");
    return { step: k + 1, said: beat.words.slice(Math.max(0, step.at - 3), step.at + 4).join(" "), lines };
  });
  return { beat: beat.id, kind: "diagram", narration: beat.narration, steps };
}

function screenFacts(beat: ResolvedBeat): Facts {
  const v = beat.visual;
  const base = { beat: beat.id, narration: beat.narration };
  switch (v.kind) {
    case "diagram": return diagramFacts(beat);
    case "hook": return { ...base, kind: v.kind, lines: v.lines.map((l) => `line: "${l.text}"`) };
    case "math": return { ...base, kind: v.kind, lines: [...v.lines.map((l) => `math line: "${l.text}"`), ...(v.callout ? [`callout: "${v.callout.text}"`] : [])] };
    case "cards": return { ...base, kind: v.kind, lines: [...v.cards.map((c) => `card "${c.title}": "${c.body}"`), ...(v.footer ?? []).map((l) => `footer: "${l.text}"`)] };
    case "checklist": return { ...base, kind: v.kind, lines: v.items.map((i) => `item: "${i.text}"`) };
    case "predict": return { ...base, kind: v.kind, lines: [`question: "${v.question}"`, ...v.options.map((o, i) => `option ${"ABCD"[i]}: "${o}"`), `explanation: "${v.explain}"`] };
    case "geometry": return { ...base, kind: v.kind, lines: [`geometry scene ${v.scene} with parameters ${JSON.stringify(v.params)}`] };
  }
}
const sc = spec.scenarios.find((x) => x.domain === "general") ?? spec.scenarios[0];
const numbers = sc ? computeVars(spec, sc.vars) : {};

console.log(
  JSON.stringify({
    seconds: Math.round(t.total * 10) / 10,
    beats: res.beats.map((b) => ({ id: b.id, kind: b.visual.kind, narration: b.narration, words: b.words.length, wordList: b.words, slow: b.slow })),
    geometry: res.beats.flatMap((b) => (b.visual.kind === "geometry" ? [{ beat: b.id, scene: b.visual.scene, params: b.visual.params }] : [])),
    ...(process.argv.includes("--screen-facts") ? { numbers, facts: res.beats.map(screenFacts) } : {}),
    ...(process.argv.includes("--diagram-steps") ? { diagrams: res.beats.flatMap((b) => (b.visual.kind === "diagram" ? [{ beat: b.id, narration: b.narration, steps: diagramSteps(b) }] : [])) } : {}),
  }),
);
