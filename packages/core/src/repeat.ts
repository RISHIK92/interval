import { evalExpr } from "./expr";
import { DEFAULT_SIZE } from "./layout";
import type { Beat, DiagramShape } from "./spec";

// Repeated shapes (spec v2 `repeat`): one shape template -> N copies, N from an Expr.
// expandDiagram() runs inside personalize(), so everything downstream (frame, QA, renderers)
// only sees ordinary shapes, arrows and step references.
type DiagramVisual = Extract<Beat["visual"], { kind: "diagram" }>;
type Step = DiagramVisual["steps"][number];

export const copyId = (id: string, i: number) => `${id}${i}`;
export const moreId = (id: string) => `${id}-more`;

type Group = { id: string; drawn: number; more: number; ids: string[] };

const round = (x: number) => Math.round(x * 1000) / 1000;

// Copies spread over the template's box along its direction, each as wide as the kind's
// default size allows and shrinking evenly (with a small gap) when the box is crowded.
function slotBox(s: DiagramShape, slots: number, i: number) {
  const span = s.size!;
  const def = DEFAULT_SIZE[s.kind];
  const row = s.repeat!.dir === "row";
  const pitch = (row ? span.cols : span.rows) / slots;
  const along = Math.min(row ? def.cols : def.rows, pitch * 0.88);
  const across = Math.min(row ? def.rows : def.cols, row ? span.rows : span.cols);
  const off = i * pitch + (pitch - along) / 2;
  const mid = ((row ? span.rows : span.cols) - across) / 2;
  return row
    ? { at: { col: round(s.at.col + off), row: round(s.at.row + mid) }, size: { cols: round(along), rows: round(across) } }
    : { at: { col: round(s.at.col + mid), row: round(s.at.row + off) }, size: { cols: round(across), rows: round(along) } };
}

export function repeatCount(s: DiagramShape, vars: Record<string, number>): number {
  const n = Math.round(evalExpr(s.repeat!.count, vars));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Drawn copies for a count: all of them up to max, else max-1 plus the "+k more" marker.
export function repeatPlan(count: number, max: number): { drawn: number; more: number } {
  return count > max ? { drawn: max - 1, more: count - (max - 1) } : { drawn: count, more: 0 };
}

export function expandDiagram(v: DiagramVisual, vars: Record<string, number>): DiagramVisual {
  const groups = new Map<string, Group>();
  const plain = new Set<string>();
  for (const s of v.diagram.shapes) {
    if (!s.repeat) {
      plain.add(s.id);
      continue;
    }
    const { drawn, more } = repeatPlan(repeatCount(s, vars), s.repeat.max);
    const ids = Array.from({ length: drawn }, (_x, k) => copyId(s.id, k + 1));
    groups.set(s.id, { id: s.id, drawn, more, ids });
  }
  if (groups.size === 0) return v;

  // A reference -> the real ids it means in this scenario. `marker` includes "+k more".
  const ref = (id: string, marker: boolean): string[] => {
    if (plain.has(id)) return [id];
    const g = groups.get(id);
    if (g) return marker && g.more > 0 ? [...g.ids, moreId(g.id)] : g.ids;
    for (const [gid, gr] of groups) {
      if (id === moreId(gid)) return marker && gr.more > 0 ? [id] : [];
      if (id.startsWith(gid)) {
        const rest = id.slice(gid.length);
        if (/^[1-9]\d*$/.test(rest)) return gr.ids.includes(id) ? [id] : []; // a copy this scenario does not draw
      }
    }
    return [id];
  };
  const refs = (ids: string[], marker: boolean) => [...new Set(ids.flatMap((i) => ref(i, marker)))];
  const keyRef = (k: string): string[] => {
    const at = k.indexOf("->");
    if (at < 0) return ref(k, true);
    const a = ref(k.slice(0, at), false);
    const b = ref(k.slice(at + 2), false);
    return a.flatMap((x) => b.map((y) => `${x}->${y}`));
  };
  // Per-id entries: a group entry applies to every copy, a later single-copy entry overrides it.
  const entries = <T extends { id: string }>(list: T[] | undefined): T[] | undefined => {
    if (list === undefined) return undefined;
    const by = new Map<string, T>();
    for (const e of list) for (const id of ref(e.id, false)) by.set(id, { ...e, id });
    return [...by.values()];
  };

  const shapes: DiagramShape[] = [];
  for (const s of v.diagram.shapes) {
    const g = groups.get(s.id);
    if (!g) {
      shapes.push(s);
      continue;
    }
    const { repeat: _r, size: _z, ...base } = s;
    const slots = g.drawn + (g.more > 0 ? 1 : 0);
    g.ids.forEach((id, k) => shapes.push({ ...base, ...slotBox(s, slots, k), id, label: s.label.replaceAll("{i}", String(k + 1)) }));
    if (g.more > 0) shapes.push({ ...base, ...slotBox(s, slots, g.drawn), id: moreId(g.id), kind: "note", label: `+${g.more} more` });
  }

  const arrows: DiagramVisual["diagram"]["arrows"] = [];
  const pairs = new Set<string>();
  for (const a of v.diagram.arrows) {
    let first = true;
    for (const from of ref(a.from, false))
      for (const to of ref(a.to, false)) {
        const pair = [from, to].sort().join(" ");
        if (pairs.has(pair)) continue;
        pairs.add(pair);
        // A label is drawn once, on the first copy's arrow.
        arrows.push(first || a.label === undefined ? { ...a, from, to } : { from, to, style: a.style });
        first = false;
      }
  }

  const steps: Step[] = v.steps.map((s) => {
    const o: Step = { ...s };
    for (const k of ["show", "hide", "highlight"] as const) if (s[k]) o[k] = [...new Set(s[k]!.flatMap(keyRef))];
    if (s.state) o.state = entries(s.state);
    if (s.label) o.label = entries(s.label);
    if (s.meter) o.meter = entries(s.meter);
    if (s.move) o.move = entries(s.move);
    if (s.cross) o.cross = refs(s.cross, false);
    if (s.stop) o.stop = s.stop;
    if (s.flows)
      o.flows = s.flows.map((f) => {
        const targets = f.targets && refs(f.targets, false);
        const from = f.from && refs(f.from, false);
        return {
          ...f,
          path: f.path.map((id) => ref(id, false)[0] ?? id), // a group on a path means its first copy
          ...(targets ? { targets } : {}),
          ...(from ? { from } : {}),
        };
      });
    if (s.pulse) o.pulse = s.pulse.flatMap((p) => ref(p.from, false).map((from) => ({ ...p, from, to: refs(p.to, false) })).filter((q) => q.to.length > 0));
    // A state/meter/flow entry that names nothing drawn is dropped, not an error.
    if (o.state?.length === 0) delete o.state;
    if (o.label?.length === 0) delete o.label;
    if (o.meter?.length === 0) delete o.meter;
    if (o.move?.length === 0) delete o.move;
    if (o.cross?.length === 0) delete o.cross;
    if (o.pulse?.length === 0) delete o.pulse;
    return o;
  });

  return { ...v, diagram: { ...v.diagram, shapes, arrows }, steps };
}
