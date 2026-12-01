import type { DisplayList, Node } from "./display";
import type { GeometryClip, Resolved, ResolvedBeat, Timing } from "./resolved";
import type { Role, Visual } from "./spec";
import { arrowKey, centre, diagramBox, edgePoint, icon, iconArea, shapeBox, type Box, type Shape, type ShapeState } from "./layout";
import { palette, type Palette } from "./palette";
import { rArrow, rCross, rEllipse, rLine, rRect, rTick, seedOf, toNodes } from "./sketch";
import { collapseHops, hopArrow, poolOf } from "./pool";
import { inflate, pick, rectsOverlap, roundRectPath, segHitsRect, textRect, trimSeg, wireCandidates, type Rect, type Seg } from "./place";
import { fit, LETTER_SPACING, LINE_HEIGHT, measure, type Font, type Weight } from "./text";

// frame(): everything on screen at time t, as a display list. A pure function of its
// inputs (no clock, no randomness, no DOM), so every renderer draws the same picture.

export type FrameOpts = { width?: number; height?: number; clips?: Record<string, GeometryClip> };

const FADE = 0.33; // s, each beat fades out over its last third of a second
const DRAW = 0.5; // s, a stroke's draw-on
const WIPE = 0.5; // s, a text line's left-to-right wipe
const HOP = 0.55; // s, a flow dot's time per hop
const CAPTION_WORDS = 7;

type DiagramVisual = Extract<Visual, { kind: "diagram" }>;
type Step = DiagramVisual["steps"][number];
type Flow = NonNullable<Step["flows"]>[number];
type BeatTiming = Timing["beats"][number];

// A visual whose first element is anchored late would leave the screen blank under the
// header; its first anchor is pulled forward to the beat start + LEAD_AT instead.
type Lead = { at: number; t: number };
export const LEAD_AFTER = 1.2; // s, the longest a visual may stay empty
export const LEAD_AT = 0.3; // s after the beat start

export function firstAnchor(v: Visual): number | undefined {
  const ats: number[] =
    v.kind === "diagram" ? v.steps.map((s) => s.at)
    : v.kind === "hook" ? v.lines.map((l) => l.at)
    : v.kind === "math" ? [...v.lines.map((l) => l.at), ...(v.callout ? [v.callout.at] : [])]
    : v.kind === "cards" ? v.cards.map((c) => c.at)
    : v.kind === "checklist" ? v.items.map((i) => i.at)
    : [];
  return ats.length ? Math.min(...ats) : undefined;
}

export function withLead(beat: ResolvedBeat, bt: BeatTiming): BeatTiming & { lead?: Lead } {
  const at = firstAnchor(beat.visual);
  if (at === undefined || rawWordTime(bt, at) - bt.start <= LEAD_AFTER) return bt;
  return { ...bt, lead: { at, t: bt.start + LEAD_AT } };
}

type Ctx = {
  W: number;
  H: number;
  t: number; // absolute seconds
  pal: Palette;
  rm: boolean; // reduced motion
  beat: ResolvedBeat;
  bt: BeatTiming;
  clips: Record<string, GeometryClip>;
  sx: number; // horizontal scale against the 1080 reference
  sy: number;
};

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOut = (x: number) => 1 - (1 - x) * (1 - x);
const easeInOut = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;
const r1 = (x: number) => Math.round(x * 10) / 10;

// 0..1 progress of an animation starting at t0 (seconds); reduced motion snaps to 1.
function prog(c: Ctx, t0: number, dur: number): number {
  if (c.t < t0) return 0;
  if (c.rm) return 1;
  return easeOut(clamp01((c.t - t0) / dur));
}

// When a beat's word starts (absolute seconds); past the end: the last word.
function wordTime(bt: BeatTiming & { lead?: Lead }, at: number): number {
  if (bt.lead !== undefined && at === bt.lead.at) return bt.lead.t;
  return rawWordTime(bt, at);
}
function rawWordTime(bt: BeatTiming, at: number): number {
  if (bt.words.length === 0) return bt.start;
  const w = bt.words[Math.min(at, bt.words.length - 1)];
  return w === undefined ? bt.start : w.start;
}

// The word being spoken at t (-1 before the first).
function currentWord(bt: BeatTiming, t: number): number {
  let cur = -1;
  bt.words.forEach((w, i) => {
    if (w.start <= t) cur = i;
  });
  return cur;
}

const roleColor = (p: Palette, r: Role) => p[r];

function text(
  c: Ctx,
  s: string,
  x: number,
  y: number,
  o: { size: number; font?: Font; weight?: Weight; color?: string; anchor?: "start" | "middle"; reveal?: number; opacity?: number },
): Node {
  const font = o.font ?? "sans";
  const n: Node = {
    t: "text",
    x: r1(x),
    y: r1(y),
    text: s,
    size: o.size,
    weight: o.weight ?? 400,
    font,
    color: o.color ?? c.pal.ink,
    anchor: o.anchor ?? "start",
  };
  if (o.reveal !== undefined && o.reveal < 1) n.reveal = r1(o.reveal * 100) / 100;
  if (o.opacity !== undefined && o.opacity < 1) n.opacity = Math.round(o.opacity * 100) / 100;
  if (LETTER_SPACING[font] !== 0) n.letterSpacing = LETTER_SPACING[font];
  return n;
}

// A wrapped block of text, top at y; returns nodes and the y under it.
function block(
  c: Ctx,
  s: string,
  x: number,
  y: number,
  maxW: number,
  o: { size: number; font?: Font; weight?: Weight; color?: string; anchor?: "start" | "middle"; t0: number; maxLines?: number },
): { nodes: Node[]; bottom: number } {
  const font = o.font ?? "sans";
  const weight = o.weight ?? 400;
  const f = fit(s, maxW, o.size, font, weight, o.maxLines ?? 3);
  const lh = f.size * LINE_HEIGHT;
  const nodes: Node[] = [];
  f.lines.forEach((line, i) => {
    const t0 = o.t0 + i * WIPE * 0.6;
    const rv = prog(c, t0, WIPE);
    if (rv <= 0) return;
    nodes.push(text(c, line, x, y + f.size * 0.9 + i * lh, { ...o, size: f.size, font, weight, reveal: rv }));
  });
  return { nodes, bottom: y + f.lines.length * lh };
}

const SIZES = { xl: 150, l: 92, m: 60, s: 44 } as const;

// ---- header ----
function header(c: Ctx): Node[] {
  const h = c.beat.header;
  if (h === undefined) return [];
  const t0 = c.bt.start;
  const x = 80 * c.sx;
  const out: Node[] = [];
  if (h.tag !== "") out.push(text(c, h.tag, x, 150 * c.sy, { size: 34, font: "mono", color: c.pal.familyLine, reveal: prog(c, t0, WIPE) }));
  const f = fit(h.title, c.W - 2 * x, 84, "sans", 700, 1, 48);
  const title = f.lines[0] ?? "";
  const rv = prog(c, t0 + 0.13, WIPE);
  if (rv > 0) out.push(text(c, title, x, 250 * c.sy, { size: f.size, weight: 700, reveal: rv }));
  const w = Math.min(measure(title, f.size, "sans", 700), c.W - 2 * x);
  const ul = rLine(`ul:${h.title}`, x - 4, 278 * c.sy, x + w, 272 * c.sy, { stroke: c.pal.familyLeft, strokeWidth: 4 });
  out.push(...toNodes(ul, prog(c, t0 + 0.45, 0.4)));
  return out;
}

// ---- hook ----
function hook(c: Ctx, v: Extract<Visual, { kind: "hook" }>): Node[] {
  const maxW = c.W - 160 * c.sx;
  const fitted = v.lines.map((l) => {
    const weight: Weight = l.font === "hand" || l.size === "m" || l.size === "s" ? 400 : 700;
    return { l, weight, ...fit(l.text, maxW, SIZES[l.size], l.font, weight, 2) };
  });
  const gap = 40;
  const total = fitted.reduce((a, f) => a + f.lines.length * f.size * LINE_HEIGHT, 0) + gap * (fitted.length - 1);
  const top = c.beat.header ? 420 * c.sy : 0;
  let y = Math.max(top, (c.H * 0.47) - total / 2);
  const out: Node[] = [];
  const cx = c.W / 2;
  fitted.forEach((f, i) => {
    const t0 = wordTime(c.bt, f.l.at);
    const lh = f.size * LINE_HEIGHT;
    const y0 = y;
    f.lines.forEach((line, j) => {
      const rv = prog(c, t0 + j * 0.3, WIPE);
      if (rv > 0)
        out.push(text(c, line, cx, y + f.size * 0.9 + j * lh, { size: f.size, font: f.l.font, weight: f.weight, color: roleColor(c.pal, f.l.color), anchor: "middle", reveal: rv }));
    });
    y += f.lines.length * lh + gap;
    if (v.circle === i) {
      const wMax = Math.max(...f.lines.map((s) => measure(s, f.size, f.l.font, f.weight)));
      const h = f.lines.length * lh;
      const el = rEllipse(`hook:${f.l.text}`, cx, y0 + h / 2, Math.min(c.W - 40, wMax + 120), h + 70, { stroke: c.pal.live, strokeWidth: 4 });
      out.push(...toNodes(el, prog(c, t0 + 0.7, 0.55)));
    }
  });
  return out;
}

// ---- diagram ----
type DState = {
  shown: Map<string, number>; // id → time shown
  highlight: Set<string>;
  state: Map<string, ShapeState>;
  labels: Map<string, { text: string; color: Role; at: number }>;
  meters: Map<string, { value: number; at: number }>;
  crosses: Map<string, number>;
  at: Map<string, { col: number; row: number }>;
  flows: { flow: Flow; start: number; end: number }[];
  pulses: { p: NonNullable<Step["pulse"]>[number]; start: number }[];
};

// The steps up to time t, cumulatively (as the diagrams timeline's frames()).
export function diagramState(v: DiagramVisual, bt: BeatTiming & { lead?: Lead }, t: number): DState {
  const s: DState = { shown: new Map(), highlight: new Set(), state: new Map(), labels: new Map(), meters: new Map(), crosses: new Map(), at: new Map(), flows: [], pulses: [] };
  const end = bt.start + bt.duration;
  for (const step of v.steps) {
    const st = wordTime(bt, step.at);
    if (st > t) break;
    for (const id of step.show ?? []) if (!s.shown.has(id)) s.shown.set(id, st);
    for (const id of step.hide ?? []) s.shown.delete(id);
    s.highlight = new Set(step.highlight ?? []); // a highlight lasts its own step
    for (const x of step.state ?? []) s.state.set(x.id, x.state);
    for (const x of step.label ?? []) s.labels.set(x.id, { text: x.text, color: x.color, at: st });
    for (const x of step.meter ?? []) s.meters.set(x.id, { value: clamp01(Number.parseFloat(x.value) || 0), at: st });
    for (const id of step.cross ?? []) if (!s.crosses.has(id)) s.crosses.set(id, st);
    // `move` is not in spec v2's Step yet; honoured if present (timeline.ts has it).
    const move = (step as { move?: { id: string; to: { col: number; row: number } }[] }).move;
    for (const m of move ?? []) s.at.set(m.id, m.to);
    for (const id of step.stop ?? []) for (const f of s.flows) if (f.flow.id === id && f.end > st) f.end = st;
    for (const f of step.flows ?? []) s.flows.push({ flow: f, start: st, end: f.until !== undefined ? Math.min(end, wordTime(bt, f.until)) : end });
    for (const p of step.pulse ?? []) s.pulses.push({ p, start: st });
  }
  return s;
}

// Is a shape dead at a given time? A `state: dead` or a `cross` kills it (a later `state` revives
// it); a pool is dead when every member is.
export function deadAt(v: DiagramVisual, bt: BeatTiming & { lead?: Lead }, id: string, time: number): boolean {
  const members = v.diagram.shapes.find((x) => x.id === id)?.members;
  if (members !== undefined && members.length > 0) return members.every((m) => deadAt(v, bt, m, time));
  let dead = false;
  for (const step of v.steps) {
    if (wordTime(bt, step.at) > time) break;
    for (const x of step.state ?? []) if (x.id === id) dead = x.state === "dead";
    if (step.cross?.includes(id)) dead = true;
  }
  return dead;
}

export type Dot = { k: number; spawn: number; hops: string[] };

// The dots of one flow spawned in [from, to). Targets are picked seeded or round-robin among the
// live ones; a pool on the path is replaced by a live member (round-robin). A dot whose path
// touches a dead shape at spawn is not spawned, and one whose next hop starts at or into a shape
// that has died since stops where it is (a dot already on a hop into the shape finishes it).
export function flowDots(v: DiagramVisual, bt: BeatTiming & { lead?: Lead }, f: { flow: Flow; start: number; end: number }, from: number, to: number): Dot[] {
  const rate = Number.parseFloat(f.flow.rate);
  if (!(rate > 0)) return [];
  const out: Dot[] = [];
  const k0 = Math.max(0, Math.ceil((from - f.start) * rate - 1e-9));
  const last = Math.min(to, f.end);
  let rr = 0;
  const poolRr = new Map<string, number>();
  // Round-robin counts every dot before k0 too, so a dot's target never changes as t moves.
  for (let k = 0; ; k++) {
    const spawn = f.start + k / rate;
    if (spawn >= last) break;
    let hops = [...f.flow.path];
    if (f.flow.from !== undefined && f.flow.from.length > 0) hops[0] = f.flow.from[k % f.flow.from.length] ?? hops[0]!;
    if (f.flow.pick !== undefined && f.flow.targets !== undefined && f.flow.targets.length > 0) {
      const alive = f.flow.targets.filter((id) => !deadAt(v, bt, id, spawn));
      if (alive.length === 0) continue;
      const pick = f.flow.pick === "round-robin" ? alive[rr % alive.length]! : alive[seedOf(f.flow.id, k) % alive.length]!;
      rr += 1;
      hops = [...hops.slice(0, -1), pick];
    }
    let drop = false;
    hops = hops.map((id) => {
      const members = v.diagram.shapes.find((x) => x.id === id)?.members;
      if (members === undefined || members.length === 0) return id;
      const alive = members.filter((m) => !deadAt(v, bt, m, spawn));
      if (alive.length === 0) {
        drop = true;
        return id;
      }
      const n = poolRr.get(id) ?? 0;
      poolRr.set(id, n + 1);
      return alive[n % alive.length]!;
    });
    if (drop || hops.some((id) => deadAt(v, bt, id, spawn))) continue;
    let m = 0;
    for (let i = 0; i + 1 < hops.length; i++) {
      const ts = spawn + i * HOP;
      if (deadAt(v, bt, hops[i]!, ts) || deadAt(v, bt, hops[i + 1]!, ts)) break;
      m = i + 1;
    }
    if (m === 0) continue;
    if (k >= k0) out.push({ k, spawn, hops: hops.slice(0, m + 1) });
  }
  return out;
}

function diagram(c: Ctx, v: DiagramVisual): Node[] {
  const box = diagramBox(c.W, c.H);
  const s = diagramState(v, c.bt, c.t);
  const p = c.pal;
  const shapes = new Map(v.diagram.shapes.map((sh) => [sh.id, sh]));
  const deadNow = (id: string) => deadAt(v, c.bt, id, c.t);
  const boxOf = (sh: Shape) => shapeBox(box, sh, s.at.get(sh.id) ?? sh.at);
  // Layers, back to front: wires (arrows) → motion (dots, pings) → shapes → marks
  // (labels, meters, crosses) → wire labels. Moving things pass under every focused
  // item, so a dot never covers a shape, its icon or any text.
  const wires: Node[] = [];
  const motion: Node[] = [];
  const shapesLayer: Node[] = [];
  const marks: Node[] = [];
  const wireLabels: Node[] = [];
  const drawAt = (t0: number) => prog(c, t0, DRAW);

  // Groups behind everything.
  const ordered = [...v.diagram.shapes].sort((a, b) => (a.kind === "group" ? 0 : 1) - (b.kind === "group" ? 0 : 1));
  // Everything placed so far that text must keep clear of: shape boxes, text boxes,
  // meter bars and arrow segments. Built from the spec and the time only (what is shown),
  // never from reveal progress, so a label's place does not jump while it wipes in.
  const solids: { id: string; r: Rect }[] = [];
  const texts: Rect[] = [];
  const segs = new Map<string, Seg>();
  for (const sh of v.diagram.shapes) if (sh.kind !== "group" && s.shown.has(sh.id)) {
    const b = boxOf(sh);
    solids.push({ id: sh.id, r: { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h } });
  }
  for (const a of v.diagram.arrows) {
    const fa = shapes.get(a.from);
    const ta = shapes.get(a.to);
    if (!s.shown.has(arrowKey(a)) || fa === undefined || ta === undefined) continue;
    const fb = boxOf(fa);
    const tb = boxOf(ta);
    segs.set(arrowKey(a), [edgePoint(fb, ...centre(tb)), edgePoint(tb, ...centre(fb))]);
  }
  // Arrow ends and arrowheads: text and meters keep clear of them (hard).
  const arrowEnds: Rect[] = [...segs.values()].flatMap(([a0, a1]) => [
    { x0: a0[0] - 14, y0: a0[1] - 14, x1: a0[0] + 14, y1: a0[1] + 14 },
    { x0: a1[0] - 26, y0: a1[1] - 26, x1: a1[0] + 26, y1: a1[1] + 26 },
  ]);
  // A pool's frame lines are walls too: a label or meter must not sit across one.
  const frameSegs: Seg[] = v.diagram.shapes.filter((sh) => sh.kind === "group" && s.shown.has(sh.id)).flatMap((sh) => {
    const b = boxOf(sh);
    const [x0, y0, x1, y1] = [b.x, b.y, b.x + b.w, b.y + b.h];
    return [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]] as Seg[];
  });
  const inCanvas = (r: Rect) => r.x0 >= 2 && r.y0 >= 2 && r.x1 <= c.W - 2 && r.y1 <= c.H - 2;
  // Arrows.
  for (const a of v.diagram.arrows) {
    const key = arrowKey(a);
    const t0 = s.shown.get(key);
    const fa = shapes.get(a.from);
    const ta = shapes.get(a.to);
    if (t0 === undefined || fa === undefined || ta === undefined) continue;
    const fb = boxOf(fa);
    const tb = boxOf(ta);
    const [x1, y1] = edgePoint(fb, ...centre(tb));
    const [x2, y2] = edgePoint(tb, ...centre(fb));
    const lit = s.highlight.has(key);
    const dead = deadNow(a.from) || deadNow(a.to);
    const paths = rArrow(`a:${key}`, x1, y1, x2, y2, {
      stroke: lit ? p.familyLeft : dead ? p.faint : p.muted,
      strokeWidth: lit ? 4 : 2.5,
      roughness: 0.8,
      dash: a.style === "dashed" || dead ? [10, 10] : undefined,
    });
    wires.push(...toNodes(paths, drawAt(t0)).map((n) => (n.t === "path" ? { ...n, src: `a:${key}` } : n)));
  }
  // Shapes.
  for (const sh of ordered) {
    const t0 = s.shown.get(sh.id);
    if (t0 === undefined) continue;
    const b = boxOf(sh);
    const st = s.state.get(sh.id) ?? "ok";
    const lit = s.highlight.has(sh.id);
    const ia = iconArea(b, sh.kind);
    const op = st === "dead" ? 0.45 : 1;
    const led = st === "dead" ? p.faint : st === "hot" ? p.live : p.go;
    const paths = icon(sh.kind, ia.icon, `s:${sh.id}:${sh.kind}`, { ink: p.ink, paper: p.paper, tint: p.familyTint, accent: p.familyLeft, led, faint: p.faint }, lit);
    shapesLayer.push(...toNodes(paths, drawAt(t0), op));
    const rv = prog(c, t0 + 0.25, WIPE);
    {
      const isNote = sh.kind === "note";
      const isGroup = sh.kind === "group";
      const f = fit(sh.label, b.w - 8, isNote ? 32 : 28, isNote ? "hand" : "sans", isGroup || isNote ? 400 : 700, isNote ? 3 : 1, 14);
      f.lines.forEach((line, i) => {
        const lx = isGroup ? b.x + 12 : b.x + b.w / 2;
        const ly = (isNote ? b.y + f.size : ia.labelY) + i * f.size * LINE_HEIGHT;
        texts.push(textRect(lx, ly, measure(line, f.size, isNote ? "hand" : isGroup ? "mono" : "sans", isGroup || isNote ? 400 : 700), f.size, isGroup ? "start" : "middle"));
        if (rv > 0) shapesLayer.push(
          text(c, line, lx, ly, {
            size: f.size,
            font: isNote ? "hand" : isGroup ? "mono" : "sans",
            weight: isGroup || isNote ? 400 : 700,
            color: isGroup ? p.muted : lit ? p.familyLine : p.ink,
            anchor: isGroup ? "start" : "middle",
            reveal: rv,
            opacity: op,
          }),
        );
      });
    }
  }
  // Meters, labels and crosses over shapes. A meter or label sits under its shape; when
  // that spot is taken (another shape, text or meter) it moves above, then sideways.
  const arrowSegs = [...segs.values()];
  const others = (id: string) => solids.filter((o) => o.id !== id).map((o) => o.r);
  const hitsOf = (r: Rect, id: string) => ({
    hard: (inCanvas(r) ? 0 : 1) + arrowEnds.filter((o) => rectsOverlap(r, o)).length + frameSegs.filter((sg) => segHitsRect(sg, inflate(r, 2))).length + others(id).filter((o) => rectsOverlap(inflate(r, 2), o)).length + texts.filter((o) => rectsOverlap(r, o)).length,
    soft: arrowSegs.filter((sg) => segHitsRect(sg, inflate(r, 3))).length,
  });
  const meterAbove = new Set<string>();
  const meterAside = new Set<string>();
  for (const [id, m] of s.meters) {
    const sh = shapes.get(id);
    if (sh === undefined || !s.shown.has(id)) continue;
    const b = boxOf(sh);
    const w = b.w;
    const below = Math.min(b.y + b.h + 8, c.H - 30);
    const rectOf = (q: { x: number; y: number }) => ({ x0: q.x, y0: q.y, x1: q.x + w, y1: q.y + 22 });
    // Below the shape, then beside it, and above only where no arrow end or arrowhead is near.
    const cands = [{ x: b.x, y: below, k: 0 }, { x: b.x + b.w + 14, y: b.y + b.h / 2 - 11, k: 1 }, { x: b.x - w - 14, y: b.y + b.h / 2 - 11, k: 1 }];
    const up = { x: b.x, y: b.y - 30, k: 2 };
    if (hitsOf(rectOf(up), id).hard === 0) cands.push(up);
    const at = pick(cands, (q) => hitsOf(rectOf(q), id));
    if (at.k === 2) meterAbove.add(id);
    if (at.k === 1) meterAside.add(id);
    const y = at.y;
    const mx = at.x;
    texts.push({ x0: mx, y0: y, x1: mx + w, y1: y + 22 });
    const fill = m.value > 0.95 ? p.live : m.value > 0.6 ? p.familyLeft : p.go;
    marks.push(...toNodes(rRect(`m:${id}`, mx, y, w, 22, { stroke: p.ink, strokeWidth: 2.5 }), drawAt(m.at)));
    if (m.value > 0)
      marks.push(...toNodes(rRect(`mf:${id}:${m.value}`, mx + 2, y + 2, Math.max(4, (w - 4) * m.value), 18, { fill, fillStyle: "hachure", stroke: "none", hachureGap: 7, fillWeight: 3 }), drawAt(m.at)));
  }
  for (const [id, l] of s.labels) {
    const sh = shapes.get(id);
    if (sh === undefined || !s.shown.has(id)) continue;
    const b = boxOf(sh);
    const f = fit(l.text, Math.max(b.w + 40, 160), 26, "mono", 400, 1, 14);
    const line = f.lines[0] ?? "";
    const tw = measure(line, f.size, "mono");
    const clampX = (x: number) => Math.min(Math.max(x, tw / 2 + 8), c.W - tw / 2 - 8);
    const hasM = s.meters.has(id);
    const underY = b.y + b.h + (hasM && !meterAbove.has(id) && !meterAside.has(id) ? 64 : 34);
    const aboveY = b.y - (hasM && meterAbove.has(id) ? 42 : 12);
    const cands: { x: number; y: number }[] = [];
    for (const dx of [0, 1, -1, 2, -2]) for (const y of [underY, aboveY]) cands.push({ x: clampX(b.x + b.w / 2 + dx * (tw / 2 + 24)), y });
    const at = pick(cands, (q) => hitsOf(textRect(q.x, q.y, tw, f.size, "middle"), id));
    texts.push(textRect(at.x, at.y, tw, f.size, "middle"));
    const rv = prog(c, l.at, WIPE);
    if (rv > 0) marks.push(text(c, line, at.x, at.y, { size: f.size, font: "mono", color: roleColor(p, l.color), anchor: "middle", reveal: rv }));
  }
  // Arrow labels, last: a position whose box touches no shape, no other text and no
  // other arrow (its own line only at the ends), with a paper backing as the last line
  // of defence against a line reading through the text.
  for (const a of v.diagram.arrows) {
    const key = arrowKey(a);
    const sg = segs.get(key);
    const t0 = s.shown.get(key);
    if (a.label === undefined || sg === undefined || t0 === undefined) continue;
    const size = 28;
    const tw = measure(a.label, size, "hand");
    const th = size * 1.02;
    const own = trimSeg(sg, 22);
    const rectAt = (q: { cx: number; cy: number }) => textRect(q.cx, q.cy + size * 0.29, tw, size, "middle");
    const at = pick(wireCandidates(sg, tw, th), (q) => {
      const r = rectAt(q);
      return {
        hard:
          (inCanvas(r) ? 0 : 1) +
          solids.filter((o) => rectsOverlap(inflate(r, 3), o.r)).length +
          texts.filter((o) => rectsOverlap(r, o)).length +
          [...segs].filter(([k, o]) => k !== key && segHitsRect(o, inflate(r, 3))).length +
          (own !== undefined && segHitsRect(own, inflate(r, 3)) ? 1 : 0),
        soft: 0,
      };
    });
    const r = rectAt(at);
    texts.push(r);
    const rv = prog(c, t0 + 0.3, WIPE);
    if (rv > 0) {
      const back = { x0: r.x0 + 2, y0: r.y0 + 3, x1: r.x0 + 2 + (r.x1 - r.x0 - 4) * rv, y1: r.y1 };
      wireLabels.push({ t: "path", d: roundRectPath(back, 6), paint: { fill: p.paper, stroke: "none" } });
      wireLabels.push(text(c, a.label, at.cx, at.cy + size * 0.29, { size, font: "hand", color: p.muted, anchor: "middle", reveal: rv }));
    }
  }
  for (const [id, t0] of s.crosses) {
    const sh = shapes.get(id);
    if (sh === undefined) continue;
    const b = boxOf(sh);
    const [cx, cy] = centre(b);
    marks.push(...toNodes(rCross(`x:${id}`, cx, cy, Math.min(b.w, b.h) * 0.5, { stroke: p.live, strokeWidth: 7 }), prog(c, t0, 0.4)));
  }
  // A dot's hop follows its arrow's drawn line, boundary to boundary, never centre to centre. When
  // the arrow ends at a pool's frame and the dot's real end is a member, a short leg inside the
  // frame carries it to the member (and from a member out to the frame). Hidden while "inside" a hub.
  type Pt = [number, number];
  const hopPoints = (a: string, b: string): Pt[] => {
    const ba = boxOf(shapes.get(a)!);
    const bb = boxOf(shapes.get(b)!);
    const ar = hopArrow(v.diagram.shapes, v.diagram.arrows, a, b, true);
    if (ar === undefined) return [edgePoint(ba, ...centre(bb)), edgePoint(bb, ...centre(ba))];
    const fb = boxOf(shapes.get(ar.from)!);
    const tb = boxOf(shapes.get(ar.to)!);
    let pts: Pt[] = [edgePoint(fb, ...centre(tb)), edgePoint(tb, ...centre(fb))];
    const forward = ar.from === a || poolOf(v.diagram.shapes, a) === ar.from || ar.to === b || poolOf(v.diagram.shapes, b) === ar.to;
    const [startId, endId] = forward ? [ar.from, ar.to] : [ar.to, ar.from];
    if (!forward) pts = [pts[1]!, pts[0]!];
    if (a !== startId) pts = [edgePoint(ba, ...pts[0]!), ...pts];
    if (b !== endId) pts = [...pts, edgePoint(bb, ...pts[pts.length - 1]!)];
    return pts;
  };
  // `u` hops along the chain of hops (undefined once past the last): each hop takes one unit,
  // eased, moving along its polyline by length.
  const alongHops = (hops: string[], u: number): Pt | undefined => {
    if (u < 0 || u >= hops.length - 1) return undefined;
    const i = Math.floor(u);
    const pts = hopPoints(hops[i]!, hops[i + 1]!);
    const lens = pts.slice(1).map((q, j) => Math.hypot(q[0] - pts[j]![0], q[1] - pts[j]![1]));
    let d = easeInOut(u - i) * lens.reduce((x, y) => x + y, 0);
    for (let j = 0; j < lens.length; j++) {
      if (d <= lens[j]! || j === lens.length - 1) {
        const k = lens[j]! > 0 ? Math.min(1, d / lens[j]!) : 0;
        return [pts[j]![0] + (pts[j + 1]![0] - pts[j]![0]) * k, pts[j]![1] + (pts[j + 1]![1] - pts[j]![1]) * k];
      }
      d -= lens[j]!;
    }
    return pts[0];
  };

  // Moving things: off with reduced motion.
  if (!c.rm) {
    for (const f of s.flows) {
      const life = HOP * (f.flow.path.length - 1);
      for (const d of flowDots(v, c.bt, f, c.t - life, c.t + 1e-9)) {
        const hops = collapseHops(v.diagram.shapes, d.hops);
        if (hops.some((id) => !s.shown.has(id) || !shapes.has(id))) continue;
        // A dot rides a visible arrow, hop by hop, either way along it (responses travel back).
        if (hops.slice(1).some((id, i) => { const ar = hopArrow(v.diagram.shapes, v.diagram.arrows, hops[i]!, id, true); return ar === undefined || !s.shown.has(arrowKey(ar)); })) continue;
        const u = (c.t - d.spawn) / HOP;
        const pos = alongHops(hops, u);
        if (pos === undefined) continue;
        const hi = Math.floor(u);
        motion.push({ t: "circle", cx: r1(pos[0]), cy: r1(pos[1]), r: 10, src: `dot:${hops[hi]}>${hops[hi + 1]}`, paint: { fill: roleColor(p, f.flow.color), stroke: p.ink, strokeWidth: 2 } });
      }
    }
    for (const pl of s.pulses) {
      const n = Math.floor((c.t - pl.start) / pl.p.every);
      for (let k = Math.max(0, n - 1); k <= n; k++) {
        const t0 = pl.start + k * pl.p.every;
        for (const to of pl.p.to) {
          if (!shapes.has(pl.p.from) || !shapes.has(to) || !s.shown.has(pl.p.from) || !s.shown.has(to)) continue;
          if (deadAt(v, c.bt, pl.p.from, t0)) continue;
          const ar = hopArrow(v.diagram.shapes, v.diagram.arrows, pl.p.from, to, true);
          if (ar === undefined || !s.shown.has(arrowKey(ar))) continue; // a ping rides a visible arrow, either way
          const dead = deadAt(v, c.bt, to, t0);
          const pos = alongHops(dead ? [pl.p.from, to] : [pl.p.from, to, pl.p.from], (c.t - t0) / (HOP * 0.9));
          if (pos === undefined) continue;
          motion.push({ t: "circle", cx: r1(pos[0]), cy: r1(pos[1]), r: 7, paint: { fill: roleColor(p, pl.p.color), stroke: p.ink, strokeWidth: 1.5 } });
        }
      }
    }
  }
  return [...wires, ...motion, ...shapesLayer, ...marks, ...wireLabels];
}

// ---- math ----
function math(c: Ctx, v: Extract<Visual, { kind: "math" }>): Node[] {
  const x = 90 * c.sx;
  let y = (c.beat.header ? 400 : 300) * c.sy;
  const out: Node[] = [];
  for (const l of v.lines) {
    const size = Math.min(SIZES[l.size], 96);
    const b = block(c, l.text, x, y, c.W - 2 * x, { size, font: l.font, weight: 400, color: roleColor(c.pal, l.color), t0: wordTime(c.bt, l.at), maxLines: 2 });
    out.push(...b.nodes);
    y = b.bottom + 30;
  }
  if (v.callout !== undefined) {
    const t0 = wordTime(c.bt, v.callout.at);
    const col = roleColor(c.pal, v.callout.color);
    y += 30;
    const f = fit(v.callout.text, c.W - 2 * x - 60, 60, "sans", 700, 2, 32);
    const h = f.lines.length * f.size * LINE_HEIGHT + 60;
    out.push(...toNodes(rRect(`co:${v.callout.text}`, x, y, c.W - 2 * x, h, { fill: col, fillStyle: "hachure", stroke: col, hachureGap: 14, fillWeight: 1.5 }), prog(c, t0, DRAW), 0.9));
    f.lines.forEach((line, i) => {
      const rv = prog(c, t0 + 0.25 + i * 0.3, WIPE);
      if (rv > 0) out.push(text(c, line, c.W / 2, y + 30 + f.size * 0.9 + i * f.size * LINE_HEIGHT, { size: f.size, weight: 700, anchor: "middle", reveal: rv }));
    });
  }
  return out;
}

// ---- cards ----
function cards(c: Ctx, v: Extract<Visual, { kind: "cards" }>): Node[] {
  const x = 80 * c.sx;
  const w = c.W - 2 * x;
  let y = (c.beat.header ? 380 : 300) * c.sy;
  const out: Node[] = [];
  const gap = 40;
  const room = 1560 * c.sy - y - (v.footer?.length ?? 0) * 90;
  const each = Math.min(240, (room - gap * (v.cards.length - 1)) / v.cards.length);
  for (const card of v.cards) {
    const t0 = wordTime(c.bt, card.at);
    const col = roleColor(c.pal, card.color);
    out.push(...toNodes(rRect(`card:${card.title}`, x, y, w, each, { stroke: col, strokeWidth: 4 }), prog(c, t0, DRAW)));
    const tf = fit(card.title, w - 100, 64, "sans", 700, 1, 36);
    const rv = prog(c, t0 + 0.2, WIPE);
    if (rv > 0) out.push(text(c, tf.lines[0] ?? "", x + 50, y + 30 + tf.size * 0.9, { size: tf.size, weight: 700, color: col, reveal: rv }));
    const bf = fit(card.body, w - 100, 42, "hand", 400, 2, 26);
    bf.lines.forEach((line, i) => {
      const r = prog(c, t0 + 0.45 + i * 0.3, WIPE);
      if (r > 0 && 30 + tf.size * LINE_HEIGHT + (i + 1) * bf.size * LINE_HEIGHT < each)
        out.push(text(c, line, x + 50, y + 40 + tf.size * LINE_HEIGHT + bf.size * 0.9 + i * bf.size * LINE_HEIGHT, { size: bf.size, font: "hand", color: c.pal.soft, reveal: r }));
    });
    y += each + gap;
  }
  for (const l of v.footer ?? []) {
    const b = block(c, l.text, x + 10, y, w - 20, { size: Math.min(SIZES[l.size], 60), font: l.font, color: roleColor(c.pal, l.color), t0: wordTime(c.bt, l.at), maxLines: 1 });
    out.push(...b.nodes);
    y = b.bottom + 20;
  }
  return out;
}

// ---- checklist ----
function checklist(c: Ctx, v: Extract<Visual, { kind: "checklist" }>): Node[] {
  const out: Node[] = [];
  const x = 100 * c.sx;
  let y = (c.beat.header ? 420 : 340) * c.sy;
  v.items.forEach((it) => {
    const t0 = wordTime(c.bt, it.at);
    out.push(...toNodes(rTick(`tick:${it.text}`, x, y + 10, 1, { stroke: c.pal.go, strokeWidth: 6 }), prog(c, t0, 0.3)));
    const b = block(c, it.text, x + 90, y, c.W - x - 90 - 60 * c.sx, { size: 58, weight: 700, t0: t0 + 0.15, maxLines: 2 });
    out.push(...b.nodes);
    y = Math.max(b.bottom, y + 90) + 60;
  });
  return out;
}

// ---- geometry (Manim keyframes) ----
function geometry(c: Ctx, v: Extract<Visual, { kind: "geometry" }>): Node[] {
  const box = diagramBox(c.W, c.H);
  const clip = c.clips[c.beat.id] ?? c.clips[v.scene];
  if (clip === undefined || clip.frames.length === 0) {
    return [
      ...toNodes(rRect(`geo:${v.scene}`, box.x, box.y, box.w, box.h, { stroke: c.pal.faint, strokeWidth: 3, dash: [14, 12] })),
      text(c, v.scene, c.W / 2, box.y + box.h / 2, { size: 48, font: "mono", color: c.pal.muted, anchor: "middle" }),
    ];
  }
  const local = c.t - c.bt.start;
  let kf = clip.frames[0]!;
  for (const f of clip.frames) if (f.t <= local && f.t >= kf.t) kf = f;
  const s = Math.min(box.w / clip.box.w, box.h / clip.box.h);
  const ox = box.x + (box.w - clip.box.w * s) / 2;
  const oy = box.y + (box.h - clip.box.h * s) / 2;
  return kf.nodes.map((n) => place(n, s, ox, oy));
}

// Scale then translate a node (the display list's group has no scale).
export function place(n: Node, s: number, ox: number, oy: number): Node {
  const X = (x: number) => r1(x * s + ox);
  const Y = (y: number) => r1(y * s + oy);
  switch (n.t) {
    case "path":
      return { ...n, d: scalePath(n.d, s, ox, oy), paint: n.paint.strokeWidth !== undefined ? { ...n.paint, strokeWidth: r1(n.paint.strokeWidth * s) } : n.paint };
    case "circle":
      return { ...n, cx: X(n.cx), cy: Y(n.cy), r: r1(n.r * s), paint: n.paint.strokeWidth !== undefined ? { ...n.paint, strokeWidth: r1(n.paint.strokeWidth * s) } : n.paint };
    case "text":
      return { ...n, x: X(n.x), y: Y(n.y), size: r1(n.size * s) };
    case "choice":
      return { ...n, x: X(n.x), y: Y(n.y), w: r1(n.w * s), h: r1(n.h * s) };
    case "group": {
      const [tx, ty] = n.translate ?? [0, 0];
      const g: Node = { t: "group", children: n.children.map((ch) => place(ch, s, ox + tx * s, oy + ty * s)) };
      if (n.opacity !== undefined) g.opacity = n.opacity;
      return g;
    }
  }
}

// Absolute SVG path commands scaled; relative ones scaled without the offset.
export function scalePath(d: string, s: number, ox: number, oy: number): string {
  const out: string[] = [];
  const re = /([MLHVCSQTAZmlhvcsqtaz])([^MLHVCSQTAZmlhvcsqtaz]*)/g;
  for (const m of d.matchAll(re)) {
    const cmd = m[1]!;
    const nums = (m[2]!.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const abs = cmd === cmd.toUpperCase();
    const U = cmd.toUpperCase();
    const mapped = nums.map((v, i) => {
      if (U === "H") return abs ? v * s + ox : v * s;
      if (U === "V") return abs ? v * s + oy : v * s;
      if (U === "A") {
        const j = i % 7;
        if (j === 2 || j === 3 || j === 4) return v; // rotation and flags
        if (j === 5) return abs ? v * s + ox : v * s;
        if (j === 6) return abs ? v * s + oy : v * s;
        return v * s;
      }
      return abs ? (i % 2 === 0 ? v * s + ox : v * s + oy) : v * s;
    });
    out.push(cmd + mapped.map((v) => String(r1(v))).join(" "));
  }
  return out.join(" ");
}

// ---- predict ----
function predict(c: Ctx, v: Extract<Visual, { kind: "predict" }>): { nodes: Node[]; pause: boolean } {
  const out: Node[] = [];
  const x = 80 * c.sx;
  const w = c.W - 2 * x;
  const q = block(c, v.question, x, (c.beat.header ? 400 : 320) * c.sy, w, { size: 72, weight: 700, t0: c.bt.start, maxLines: 3 });
  out.push(...q.nodes);
  const answered = c.t >= c.bt.start + c.bt.duration / 2;
  let y = q.bottom + 60;
  // Every option at one size (the smallest any option needs, up to two lines), so the
  // answer never looks different before it is revealed (owner review, 2026-11-30).
  const fits = v.options.map((opt) => fit(opt, w - 80, 52, "sans", 700, 2, 30));
  const size = Math.min(...fits.map((f) => f.size));
  const laid = v.options.map((opt) => fit(opt, w - 80, size, "sans", 700, 2, size));
  const lines = Math.max(...laid.map((f) => f.lines.length));
  const lh = size * LINE_HEIGHT;
  const h = Math.max(130, Math.round(lines * lh + 56));
  v.options.forEach((opt, i) => {
    const correct = i === v.answer;
    const t0 = c.bt.start + 0.4 + i * 0.25;
    const col = answered && correct ? c.pal.go : c.pal.ink;
    out.push(...toNodes(rRect(`opt:${i}:${opt}`, x, y, w, h, { stroke: col, strokeWidth: answered && correct ? 5 : 3 }), prog(c, t0, DRAW), answered && !correct ? 0.4 : 1));
    const f = laid[i]!;
    const rv = prog(c, t0 + 0.15, WIPE);
    const top = y + h / 2 - ((f.lines.length - 1) * lh) / 2 + size * 0.35;
    if (rv > 0) f.lines.forEach((line, j) => out.push(text(c, line, x + 40, top + j * lh, { size, weight: 700, color: answered && correct ? c.pal.go : c.pal.ink, reveal: rv, opacity: answered && !correct ? 0.4 : 1 })));
    out.push({ t: "choice", id: `${c.beat.id}:${i}`, x: r1(x), y: r1(y), w: r1(w), h, label: opt, correct });
    y += h + 30;
  });
  if (answered) {
    const t0 = c.bt.start + c.bt.duration / 2;
    out.push(...block(c, v.explain, x, y + 30, w, { size: 48, font: "hand", color: c.pal.familyLine, t0, maxLines: 4 }).nodes);
  }
  return { nodes: out, pause: !answered };
}

// ---- recap card ----
function recapCard(c: Ctx): Node[] {
  const x = 80 * c.sx;
  const w = c.W - 2 * x;
  const y = 700 * c.sy;
  const title = c.beat.header?.title ?? c.beat.teaches ?? "recap";
  const body = c.beat.recap ?? c.beat.describe;
  const tf = fit(title, w - 100, 64, "sans", 700, 1, 36);
  const bf = fit(body, w - 100, 48, "hand", 400, 4, 28);
  const h = 60 + 34 + 20 + tf.size * LINE_HEIGHT + bf.lines.length * bf.size * LINE_HEIGHT + 40;
  const t0 = c.bt.start;
  const out: Node[] = [...toNodes(rRect(`recap:${title}`, x, y, w, h, { fill: c.pal.familyTint, fillStyle: "solid", stroke: c.pal.familyLeft, strokeWidth: 4 }), prog(c, t0, DRAW))];
  out.push(text(c, "recap", x + 50, y + 60, { size: 30, font: "mono", color: c.pal.familyLine, reveal: prog(c, t0 + 0.2, WIPE) }));
  const rv = prog(c, t0 + 0.3, WIPE);
  if (rv > 0) out.push(text(c, tf.lines[0] ?? "", x + 50, y + 94 + tf.size * 0.9, { size: tf.size, weight: 700, reveal: rv }));
  bf.lines.forEach((line, i) => {
    const r = prog(c, t0 + 0.6 + i * 0.3, WIPE);
    if (r > 0) out.push(text(c, line, x + 50, y + 114 + tf.size * LINE_HEIGHT + bf.size * 0.9 + i * bf.size * LINE_HEIGHT, { size: bf.size, font: "hand", color: c.pal.soft, reveal: r }));
  });
  return out;
}

// ---- captions ----
const NUMERIC = /\d/;

// The narration chunk (about 7 words) holding the current word.
export function captionChunk(words: string[], current: number): { from: number; to: number } {
  if (words.length === 0) return { from: 0, to: 0 };
  const i = Math.max(0, Math.min(current, words.length - 1));
  const n = Math.ceil(words.length / CAPTION_WORDS);
  const per = Math.ceil(words.length / n); // even chunks, no stub at the end
  const from = Math.floor(i / per) * per;
  return { from, to: Math.min(words.length, from + per) };
}

function captions(c: Ctx): Node[] {
  const words = c.beat.words;
  const cur = currentWord(c.bt, c.t);
  if (cur < 0 || words.length === 0) return [];
  const { from, to } = captionChunk(words, cur);
  const chunk = words.slice(from, to);
  const maxW = c.W - 120 * c.sx;
  const f = fit(chunk.join(" "), maxW, 62, "sans", 700, 2, 36);
  const t0 = rawWordTime(c.bt, from);
  const o = c.rm ? 1 : clamp01((c.t - t0) / 0.23);
  const lift = (1 - o) * 14;
  const out: Node[] = [];
  const space = measure(" ", f.size, "sans", 700);
  let k = from;
  f.lines.forEach((line, li) => {
    const ws = line.split(" ");
    const lw = measure(line, f.size, "sans", 700);
    let x = c.W / 2 - lw / 2;
    const y = 1660 * c.sy + f.size * 0.9 + li * f.size * LINE_HEIGHT + lift;
    for (const w of ws) {
      const isNum = NUMERIC.test(w);
      const spoken = k <= cur;
      out.push(text(c, w, x, y, { size: f.size, weight: 700, color: isNum ? c.pal.data : c.pal.ink, opacity: o * (spoken ? 1 : 0.55) }));
      x += measure(w, f.size, "sans", 700) + space;
      k += 1;
    }
  });
  return out;
}

// ---- the frame ----
function beatAt(timing: Timing, t: number): number {
  let idx = 0;
  timing.beats.forEach((b, i) => {
    if (b.start <= t) idx = i;
  });
  return idx;
}

export function frame(resolved: Resolved, timing: Timing, t: number, opts: FrameOpts = {}): DisplayList {
  const W = opts.width ?? 1080;
  const H = opts.height ?? 1920;
  const pal = palette(resolved.theme, resolved.family);
  const list: DisplayList = { width: W, height: H, background: pal.paper, nodes: [] };
  const bi = beatAt(timing, t);
  const bt = timing.beats[bi];
  const beat = bt === undefined ? undefined : resolved.beats.find((b) => b.id === bt.id);
  if (bt === undefined || beat === undefined) return list;
  const c: Ctx = { W, H, t, pal, rm: resolved.reducedMotion, beat, bt: withLead(beat, bt), clips: opts.clips ?? {}, sx: W / 1080, sy: H / 1920 };

  const body: Node[] = [];
  let pause = false;
  if (beat.mode === "recap") body.push(...recapCard(c));
  else {
    body.push(...header(c));
    const v = beat.visual;
    switch (v.kind) {
      case "hook":
        body.push(...hook(c, v));
        break;
      case "diagram":
        body.push(...diagram(c, v));
        break;
      case "math":
        body.push(...math(c, v));
        break;
      case "cards":
        body.push(...cards(c, v));
        break;
      case "checklist":
        body.push(...checklist(c, v));
        break;
      case "geometry":
        body.push(...geometry(c, v));
        break;
      case "predict": {
        const p = predict(c, v);
        body.push(...p.nodes);
        pause = p.pause;
        if (pause) list.pauseFor = { beat: beat.id, question: v.question };
        break;
      }
    }
  }
  body.push(...captions(c));

  const end = bt.start + bt.duration;
  const fade = bi === timing.beats.length - 1 && t >= end ? 0 : clamp01((end - t) / FADE);
  const group: Node = { t: "group", children: body };
  if (fade < 1) group.opacity = Math.round(fade * 100) / 100;
  // Progress bar along the top, in the family colour.
  const pw = r1(W * clamp01(timing.total > 0 ? t / timing.total : 0));
  list.nodes.push(group, { t: "path", d: `M0 0 H${pw} V8 H0 Z`, paint: { fill: pal.familyLeft, stroke: "none" } });
  return list;
}

export type { Box };
