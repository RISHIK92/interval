// Frame-level QA: `npx tsx scripts/qa.ts <spec.json> [--clips '{"HashRing":"path/clip.json"}']`.
// Renders frame() at every diagram step's start and every beat's midpoint, for each
// scenario x level, and flags: text nodes that overlap each other or leave the canvas (overlap,
// offcanvas), text piled on a shape (clutter), shapes or labels that do not fit (offcanvas,
// crowded: repeated shapes), any arrow or shape stroke crossing a text box with no paper backing
// over it (line-through-text), and a beat whose visual stays empty after its header (blank-visual).
// (crowded: repeated shapes), and a beat whose visual stays empty after its header (blank-visual).
// Programmatic replacements for the vision critic (checks.ts): unreadable (text under 22 px at 1080
// wide, or under 3:1 contrast), cut-off (text wider than its shape's box), dead-invariant (solid arrow
// or flow dot on a dead shape) and density (too many shapes or texts in one region).
// Prints {"ok", "frames", "issues": [...]} as JSON.
import { HOP_S, checkCutOff, checkDeadInvariant, checkDensity, checkReadable, densityCells, settledTexts } from "./checks";
import type { Node } from "./display";
import { diagramBox, centre, edgePoint, shapeBox } from "./layout";
import { deadAt, diagramState, frame, withLead } from "./frame";
import { estimateTiming } from "./timing";
import { personalize } from "./personalize";
import { measure } from "./text";
import { Learner, type Explainer } from "./spec";
import type { GeometryClip } from "./resolved";
import { segHitsRect, segsCross, type Rect, type Seg } from "./place";

// What a QA issue is about, for a program (the layout solver) rather than the model.
export type Issue = { beat: string; t: number; scenario: string; level: string; kind: string; message: string; shapes?: string[] | undefined; arrow?: string | undefined; group?: string | undefined };
export type QaOpts = { clips?: Record<string, GeometryClip>; beats?: string[] };
export type QaResult = { ok: boolean; frames: number; issues: Issue[] };

type Box = { x0: number; y0: number; x1: number; y1: number; text: string };

function boxes(nodes: Node[], dx = 0, dy = 0, op = 1, outBoxes: Box[] = []): Box[] {
  for (const n of nodes) {
    if (n.t === "group") boxes(n.children, dx + (n.translate?.[0] ?? 0), dy + (n.translate?.[1] ?? 0), op * (n.opacity ?? 1), outBoxes);
    else if (n.t === "text") {
      if (op * (n.opacity ?? 1) < 0.3 || (n.reveal !== undefined && n.reveal < 0.95)) continue; // fading/wiping in: judged once settled
      const w = measure(n.text, n.size, n.font, n.weight);
      const x0 = n.anchor === "middle" ? n.x - w / 2 : n.x;
      outBoxes.push({ x0: x0 + dx, y0: n.y - n.size * 0.8 + dy, x1: x0 + w + dx, y1: n.y + n.size * 0.22 + dy, text: n.text });
    }
  }
  return outBoxes;
}


// ---- strokes through text ----
type Stroke = { order: number; segs: Seg[]; box: Rect; width: number };
type Cover = { order: number; box: Rect };
const NUM = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;
// A path as polyline segments (absolute M L H V Q C Z, curves sampled): enough for rough.js output.
function flatten(d: string, dx: number, dy: number): Seg[] {
  const segs: Seg[] = [];
  let cur: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];
  for (const m of d.matchAll(/([MLHVCQZ])([^MLHVCQZ]*)/g)) {
    const n = (m[2]!.match(NUM) ?? []).map(Number);
    const cmd = m[1]!;
    const line = (to: [number, number]) => {
      segs.push([[cur[0] + dx, cur[1] + dy], [to[0] + dx, to[1] + dy]]);
      cur = to;
    };
    if (cmd === "M") { cur = [n[0]!, n[1]!]; start = cur; for (let i = 2; i + 1 < n.length; i += 2) line([n[i]!, n[i + 1]!]); }
    else if (cmd === "L") for (let i = 0; i + 1 < n.length; i += 2) line([n[i]!, n[i + 1]!]);
    else if (cmd === "H") for (const x of n) line([x, cur[1]]);
    else if (cmd === "V") for (const y of n) line([cur[0], y]);
    else if (cmd === "Z") line(start);
    else {
      const k = cmd === "C" ? 6 : 4;
      for (let i = 0; i + k <= n.length; i += k) {
        const p0 = cur;
        for (let j = 1; j <= 6; j++) {
          const u = j / 6, v = 1 - u;
          const pt: [number, number] = cmd === "C"
            ? [v ** 3 * p0[0] + 3 * v * v * u * n[i]! + 3 * v * u * u * n[i + 2]! + u ** 3 * n[i + 4]!, v ** 3 * p0[1] + 3 * v * v * u * n[i + 1]! + 3 * v * u * u * n[i + 3]! + u ** 3 * n[i + 5]!]
            : [v * v * p0[0] + 2 * v * u * n[i]! + u * u * n[i + 2]!, v * v * p0[1] + 2 * v * u * n[i + 1]! + u * u * n[i + 3]!];
          line(pt);
        }
      }
    }
  }
  return segs;
}
const segsBox = (segs: Seg[]): Rect => ({
  x0: Math.min(...segs.flatMap((s) => [s[0][0], s[1][0]])), y0: Math.min(...segs.flatMap((s) => [s[0][1], s[1][1]])),
  x1: Math.max(...segs.flatMap((s) => [s[0][0], s[1][0]])), y1: Math.max(...segs.flatMap((s) => [s[0][1], s[1][1]])),
});
// Settled strokes and paper-coloured fills in draw order, plus every text box with its order.
function layers(nodes: Node[], strokes: Stroke[], covers: Cover[], texts: (Box & { order: number })[], st = { n: 0 }, dx = 0, dy = 0, op = 1): void {
  for (const n of nodes) {
    st.n++;
    if (n.t === "group") layers(n.children, strokes, covers, texts, st, dx + (n.translate?.[0] ?? 0), dy + (n.translate?.[1] ?? 0), op * (n.opacity ?? 1));
    else if (n.t === "text") {
      if (op * (n.opacity ?? 1) < 0.3 || (n.reveal !== undefined && n.reveal < 0.95)) continue;
      const w = measure(n.text, n.size, n.font, n.weight);
      const x0 = n.anchor === "middle" ? n.x - w / 2 : n.x;
      texts.push({ x0: x0 + dx, y0: n.y - n.size * 0.8 + dy, x1: x0 + w + dx, y1: n.y + n.size * 0.22 + dy, text: n.text, order: st.n });
    } else if (n.t === "path") {
      if (n.draw !== undefined && n.draw < 0.95) continue;
      const segs = flatten(n.d, dx, dy);
      if (segs.length === 0) continue;
      const filled = n.paint.fill !== undefined && n.paint.fill !== "none";
      if (filled) covers.push({ order: st.n, box: segsBox(segs) });
      else if (n.paint.stroke !== undefined && n.paint.stroke !== "none") strokes.push({ order: st.n, segs, box: segsBox(segs), width: n.paint.strokeWidth ?? 2 });
    }
  }
}
const cardinal = (dxx: number, dyy: number) => (Math.abs(dxx) >= Math.abs(dyy) ? (dxx >= 0 ? "right" : "left") : dyy >= 0 ? "down" : "up");

// Does the visual area (below the header, above the captions) hold anything drawn yet?
function visualNodes(nodes: Node[], sy: number, lo = 330, hi = 1600): number {
  let n = 0;
  const inside = (y: number) => y >= lo * sy && y <= hi * sy;
  const walk = (ns: Node[], op: number) => {
    for (const x of ns) {
      if (x.t === "group") walk(x.children, op * (x.opacity ?? 1));
      else if (op * ((x as { opacity?: number }).opacity ?? 1) < 0.2) continue;
      else if (x.t === "text") {
        if (x.reveal !== undefined && x.reveal <= 0.05) continue;
        if (inside(x.y)) n++;
      } else if (x.t === "circle") {
        if (inside(x.cy)) n++;
      } else if (x.t === "path") {
        if (x.draw !== undefined && x.draw <= 0.05) continue;
        const nums = (x.d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
        for (let i = 1; i < nums.length; i += 2) if (inside(nums[i]!)) { n++; break; }
      }
    }
  };
  walk(nodes, 1);
  return n;
}
const MAX_ARROWS = 8;
const MAX_CROSSINGS = 6;
const CLUTTER_MAX = 2; // foreign text nodes allowed over one shape's box
// A repeated shape's copies: ids "<group><n>" and "<group>-more".
const BLANK_AFTER = 1.5; // s a beat's visual may stay empty after the beat starts

// The same frame sampling the CLI (scripts/qa.ts) prints: every diagram step's start and every
// beat's midpoint, for each scenario x level. `beats` limits it to those beat ids (the layout solver's loop).
export function runQa(full: Explainer, opts: QaOpts = {}): QaResult {
// With `beats`, only those beats are personalized and framed (several times faster; the solver's inner loop).
// The beats are judged on their own, so times shift but the shapes, labels and steps framed are the same.
const spec: Explainer = opts.beats === undefined ? full : { ...full, beats: full.beats.filter((b) => opts.beats!.includes(b.id)) };
const clips = opts.clips ?? {};
const issues: Issue[] = [];
let frames = 0;
const groups = new Set<string>();
for (const b of spec.beats) if (b.visual.kind === "diagram") for (const sh of b.visual.diagram.shapes) if (sh.repeat) groups.add(sh.id);
const groupOf = (id: string) => [...groups].find((g) => id === `${g}-more` || new RegExp(`^${g}\\d+$`).test(id));
const seen = new Set<string>();
for (const sc of spec.scenarios) {
  for (const level of ["intro", "core", "deep"] as const) {
    const res = personalize(spec, Learner.parse({ level, domain: sc.domain }));
    const timing = estimateTiming(res);
    const times: [string, number, "step" | "mid" | "start" | "blank"][] = [];
    for (const bt of timing.beats) {
      if (opts.beats !== undefined && !opts.beats.includes(bt.id)) continue;
      const beat = res.beats.find((b) => b.id === bt.id)!;
      times.push([bt.id, bt.start + 0.15, "start"]);
      times.push([bt.id, bt.start + bt.duration / 2, "mid"]);
      if (beat.header !== undefined && beat.mode === "full" && bt.duration > BLANK_AFTER + 0.5) times.push([bt.id, bt.start + BLANK_AFTER, "blank"]);
      if (beat.visual.kind === "diagram") for (const s of beat.visual.steps) times.push([bt.id, bt.words[Math.min(s.at, bt.words.length - 1)]!.start + 0.9, "step"]);
    }
    for (const [id, t, why] of times) {
      const list = frame(res, timing, t, { clips });
      frames++;
      const bx = boxes(list.nodes);
      const beat = res.beats.find((b) => b.id === id)!;
      const bt = timing.beats.find((b) => b.id === id)!;
      const rec = (kind: string, message: string, meta: { shapes?: string[] | undefined; arrow?: string | undefined; group?: string | undefined } = {}) => {
        const key = `${id}|${kind}|${message}`;
        if (seen.has(key)) return;
        seen.add(key);
        issues.push({ beat: id, t: Math.round(t * 100) / 100, scenario: sc.id, level, kind, message, ...meta });
      };
      if (why === "blank" && visualNodes(list.nodes, list.height / 1920) === 0)
        rec("blank-visual", `the visual area is still empty ${BLANK_AFTER}s after the beat starts (${beat.visual.kind}); make the first step/line/card/item show something and anchor it to one of the first 3 narration words (at 0..2)`);
      if (why === "start" && beat.header !== undefined && beat.mode === "full" && beat.visual.kind === "diagram") {
        const first = beat.visual.steps[0]!;
        const late = bt.words[Math.min(first.at, bt.words.length - 1)]!.start - bt.start;
        if (late > BLANK_AFTER && !(first.show ?? []).length) rec("blank-visual", `the first step of the diagram only starts at word ${first.at} (${late.toFixed(1)}s in) and shows no shape; put the shapes in a step at 0..2`);
      }
      // Who a piece of text belongs to, so a message can say what to move.
      const dg = beat.visual.kind === "diagram" ? beat.visual.diagram : undefined;
      const ownerOf = (txt: string) => {
        const sh = dg?.shapes.find((x) => x.label === txt || (x.label.includes(txt) && txt.length > 3));
        if (sh !== undefined) return { shape: sh.id, what: `the label of shape ${sh.id}` };
        const ar = dg?.arrows.find((x) => x.label === txt);
        if (ar !== undefined) return { arrow: `${ar.from}->${ar.to}`, what: `the label of arrow ${ar.from}->${ar.to}` };
        const lb = beat.visual.kind === "diagram" ? beat.visual.steps.flatMap((st) => [...(st.label ?? [])]).find((x) => x.text === txt || txt.includes(x.text)) : undefined;
        if (lb !== undefined) return { shape: lb.id, what: `the status label "${txt}" under shape ${lb.id}` };
        return { what: `the text "${txt}"` };
      };
      for (const b of bx) {
        const m = 4;
        if (b.x0 < -m || b.y0 < -m || b.x1 > list.width + m || b.y1 > list.height + m) rec("offcanvas", `text "${b.text}" leaves the ${list.width}x${list.height} canvas (x ${Math.round(b.x0)}..${Math.round(b.x1)}, y ${Math.round(b.y0)}..${Math.round(b.y1)}); shorten it`, { shapes: ownerOf(b.text).shape !== undefined ? [ownerOf(b.text).shape!] : undefined, arrow: ownerOf(b.text).arrow });
      }
      // Programmatic checks that replace the vision critic (checks.ts): readable size and contrast on every frame.
      const settled = settledTexts(list.nodes);
      for (const f of checkReadable(list, settled)) { const o = ownerOf(f.text); rec(f.kind, f.message, { shapes: o.shape !== undefined ? [o.shape] : undefined, arrow: o.arrow }); }
      const shapeAt = (id: string | undefined) => dg?.shapes.find((x) => x.id === id);
      for (let i = 0; i < bx.length; i++)
        for (let j = i + 1; j < bx.length; j++) {
          const a = bx[i]!, b = bx[j]!;
          const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
          const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
          if (ox > 2 && oy > 4) {
            const small = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
            if ((ox * oy) / small > 0.02) {
              const oa = ownerOf(a.text), ob = ownerOf(b.text);
              const mover = [oa, ob].find((o) => o.shape !== undefined && shapeAt(o.shape)?.kind !== "group");
              const other = mover === oa ? b : a;
              const me = mover === oa ? a : b;
              const where = mover === undefined ? "" : `; move shape ${mover.shape} one ${cardinal((me.x0 + me.x1 - other.x0 - other.x1) / 2, (me.y0 + me.y1 - other.y0 - other.y1) / 2)} (its at col/row), or shorten the label`;
              rec("overlap", `${oa.what} overlaps ${ob.what}${where === "" ? "; shorten the label or move the shapes apart" : where}`, { shapes: [oa.shape, ob.shape].filter((x): x is string => x !== undefined), arrow: oa.arrow ?? ob.arrow });
            }
          }
        }
      if (beat.visual.kind === "diagram" && why !== "blank") {
        // Lines through text: an arrow or shape stroke that crosses a settled text box with no
        // paper-coloured fill drawn over the stroke and under the text.
        const strokes: Stroke[] = [], covers: Cover[] = [], tx: (Box & { order: number })[] = [];
        layers(list.nodes, strokes, covers, tx);
        const area0 = diagramBox(list.width, list.height);
        const dgm = beat.visual.diagram;
        for (const tb of tx) {
          if (tb.y1 < area0.y || tb.y0 > area0.y + area0.h) continue; // header and captions
          const probe = { x0: tb.x0 + 2, y0: tb.y0 + 4, x1: tb.x1 - 2, y1: tb.y1 - 3 };
          for (const sk of strokes) {
            if (sk.box.x1 < probe.x0 || sk.box.x0 > probe.x1 || sk.box.y1 < probe.y0 || sk.box.y0 > probe.y1) continue;
            if (!sk.segs.some((sg) => segHitsRect(sg, probe))) continue;
            if (covers.some((cv) => cv.order > sk.order && cv.order < tb.order && cv.box.x0 <= probe.x0 && cv.box.x1 >= probe.x1 && cv.box.y0 <= probe.y0 && cv.box.y1 >= probe.y1)) continue;
            // Whose stroke? A shape's if it sits inside that shape's box, else the nearest arrow's.
            const shapeHit = dgm.shapes.find((x) => {
              const bb = shapeBox(area0, x);
              return x.kind !== "group" && sk.box.x0 >= bb.x - 8 && sk.box.x1 <= bb.x + bb.w + 8 && sk.box.y0 >= bb.y - 8 && sk.box.y1 <= bb.y + bb.h + 8;
            });
            const to = ownerOf(tb.text);
            if (shapeHit !== undefined && to.shape === shapeHit.id) continue; // a shape's own label sits in its own box
            const mx = (sk.box.x0 + sk.box.x1) / 2, my = (sk.box.y0 + sk.box.y1) / 2;
            let arrow: string | undefined;
            let best = Infinity;
            for (const a of dgm.arrows) {
              const f = dgm.shapes.find((x) => x.id === a.from), g = dgm.shapes.find((x) => x.id === a.to);
              if (f === undefined || g === undefined) continue;
              const [cx1, cy1] = [shapeBox(area0, f).x + shapeBox(area0, f).w / 2, shapeBox(area0, f).y + shapeBox(area0, f).h / 2];
              const [cx2, cy2] = [shapeBox(area0, g).x + shapeBox(area0, g).w / 2, shapeBox(area0, g).y + shapeBox(area0, g).h / 2];
              const l2 = (cx2 - cx1) ** 2 + (cy2 - cy1) ** 2 || 1;
              const u = Math.max(0, Math.min(1, ((mx - cx1) * (cx2 - cx1) + (my - cy1) * (cy2 - cy1)) / l2));
              const dist = Math.hypot(mx - (cx1 + u * (cx2 - cx1)), my - (cy1 + u * (cy2 - cy1)));
              if (dist < best) { best = dist; arrow = `${a.from}->${a.to}`; }
            }
            const who = shapeHit !== undefined ? `the outline of shape ${shapeHit.id}` : `arrow ${arrow ?? "?"}`;
            const grp = to.shape !== undefined ? groupOf(to.shape) : undefined;
            const fix = grp !== undefined ? `copies of the repeated shape ${grp} are packed too tightly for arrows to reach them; place the arrows' source level with the middle of ${grp}, shrink ${grp}'s size box, lower repeat.max, or use dir "row" with ${grp} directly below/above the source` : to.arrow !== undefined ? `shorten the label "${tb.text}" or move a shape one column left/right so the arrows part` : to.shape !== undefined ? `move shape ${to.shape} one column away from it` : `move the shape or shorten the text`;
            rec("line-through-text", `${who} runs through ${to.what}; ${fix}`, { shapes: [shapeHit?.id, to.shape].filter((x): x is string => x !== undefined), arrow: shapeHit === undefined ? arrow : to.arrow, group: grp });
            break;
          }
        }
        const v = beat.visual;
        const area = diagramBox(list.width, list.height);
        const shown = diagramState(v, withLead(beat, bt), t).shown;
        const visible = v.diagram.shapes.filter((sh) => shown.has(sh.id));
        // Spaghetti: too many arrows on screen at once, or too many of them crossing.
        const live = v.diagram.arrows.filter((a) => shown.has(`${a.from}->${a.to}`) && shown.has(a.from) && shown.has(a.to));
        const arrowSegs: Seg[] = live.map((a) => {
          const fb = shapeBox(area, v.diagram.shapes.find((x) => x.id === a.from)!);
          const tb = shapeBox(area, v.diagram.shapes.find((x) => x.id === a.to)!);
          return [edgePoint(fb, ...centre(tb)), edgePoint(tb, ...centre(fb))];
        });
        let crossings = 0;
        for (let i = 0; i < arrowSegs.length; i++) for (let j = i + 1; j < arrowSegs.length; j++) if (segsCross(arrowSegs[i]!, arrowSegs[j]!)) crossings++;
        if (live.length > MAX_ARROWS || crossings > MAX_CROSSINGS) {
          const rep = [...new Set(live.flatMap((a) => [a.from, a.to]).map(groupOf).filter((x): x is string => x !== undefined))];
          const name = rep.length > 0 ? rep.join(", ") : "the repeated shapes";
          rec("arrow-clutter", `${live.length} arrows and ${crossings} crossings on screen at once (at most ${MAX_ARROWS} arrows, about ${MAX_CROSSINGS} crossings); draw ${name} as a pool (group: repeat.pool true, or repeat.in a group shape) and connect the pool, not each member`, { group: rep[0], shapes: live.flatMap((a) => [a.from, a.to]) });
        }
        // Guard: the engine keeps dead shapes out of the traffic; a solid arrow or a live dot there is a bug.
        const bl = withLead(beat, bt);
        const deadNow = (id: string) => deadAt(v, bl, id, t);
        for (const f of checkDeadInvariant(list.nodes, deadNow, (id) => deadNow(id) && deadAt(v, bl, id, t - HOP_S - 0.05))) rec(f.kind, f.message);
        // Text wider than the shape it was fitted to.
        const fitted = visible.filter((sh) => sh.kind !== "note").flatMap((sh) => {
          const b = shapeBox(area, sh);
          return settled.filter((x) => sh.label.includes(x.text) && x.text.length > 1 && (x.x0 + x.x1) / 2 >= b.x && (x.x0 + x.x1) / 2 <= b.x + b.w && x.y1 >= b.y && x.y0 <= b.y + b.h + 40)
            .map((x) => ({ text: x.text, x0: b.x, x1: b.x + b.w, what: `the label of shape ${sh.id}` }));
        });
        for (const f of checkCutOff(list, settled, fitted, false)) { const o = ownerOf(f.text); rec(f.kind, f.message, { shapes: o.shape !== undefined ? [o.shape] : undefined }); }
        const inArea = settled.filter((x) => x.y0 >= area.y && x.y1 <= area.y + area.h);
        const cell = (sh: (typeof visible)[number]) => { const b = shapeBox(area, sh); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
        for (const f of checkDensity(densityCells(area, inArea.map((x) => ({ x: (x.x0 + x.x1) / 2, y: (x.y0 + x.y1) / 2 })), visible.filter((sh) => sh.kind !== "group").map(cell)))) rec(f.kind, f.message);
        for (const sh of visible) {
          if (sh.kind === "group") continue; // a group frames its members: their labels sit inside it by design
          const b = shapeBox(area, sh);
          const g = groupOf(sh.id);
          const where = g !== undefined ? `copy ${sh.id} of the repeated shape ${g}` : `shape ${sh.id}`;
          if (b.x < area.x - 1 || b.x + b.w > area.x + area.w + 1 || b.y < area.y - 1 || b.y + b.h > area.y + area.h + 1)
            rec("offcanvas", `${where} leaves the diagram area; ${g !== undefined ? `keep ${g}'s at+size box inside the 24x16 grid` : "move it inside the grid"}`, { shapes: [sh.id], group: g });
          // Copies are squeezed to fit their box: their label must still fit across them.
          if (g !== undefined && sh.kind !== "note") {
            const w = measure(sh.label, 14, "sans", 700);
            if (w > b.w + 6) rec("crowded", `label "${sh.label}" is wider than its copy of ${g} (${Math.round(b.w)}px); there are too many copies for the width: widen ${g}'s size box, use dir "column", shorten the label, or lower repeat.max`, { shapes: [sh.id], group: g });
          }
          // Clutter: text that is not this shape's own label but sits over its box.
          const foreign = bx.filter((x) => {
            if (sh.label.includes(x.text) || x.text.includes(sh.label)) return false;
            const ox = Math.min(x.x1, b.x + b.w) - Math.max(x.x0, b.x);
            const oy = Math.min(x.y1, b.y + b.h) - Math.max(x.y0, b.y);
            return ox > 4 && oy > 6 && (ox * oy) / Math.max(1, (x.x1 - x.x0) * (x.y1 - x.y0)) > 0.3;
          });
          if (foreign.length > CLUTTER_MAX)
            rec("clutter", `${foreign.length} text nodes sit over ${where} (${foreign.slice(0, 3).map((x) => `"${x.text}"`).join(", ")}); show fewer labels at once, hide earlier ones or move the shape`, { shapes: [sh.id], group: g });
        }
      }
    }
  }
}
  return { ok: issues.length === 0, frames, issues };
}
