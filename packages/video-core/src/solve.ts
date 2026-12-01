// Deterministic layout solver (ADR-0062). Fixes diagram geometry on the SPEC (`at`/`size` on the
// 24x16 grid, label text, shape order, repeat box/dir/max) instead of asking the drafting model to,
// and checks every result with the same frame sampling qa.ts uses (runQa), so it judges what viewers see.
// Pure and deterministic: no clock, no randomness, same spec in -> same spec out. Whatever it cannot
// fix comes back as `unsolved`, each with a prescriptive message for the model.
//
// Strategies, in order (re-checked by QA after each change):
//   1 off-canvas      clamp `at`/`size` so the box fits the grid
//   2 shape-overlap   move the later shape to the nearest free position (Manhattan, same row first),
//                     never flipping an arrow's direction
//   3 crowded         widen a repeat's size box over free columns, switch dir, or lower max
//   4 label           widen the shape, else shorten the label; else "label too long: ..., max N chars"
//   5 line-through    nudge the crossed shape off the arrow (perpendicular first)
//   6 arrow-clutter   reorder shapes within a row to minimise crossings (barycentric sweeps)
import { MIN_TEXT_PX } from "./checks";
import { COLS, DEFAULT_SIZE, ROWS, diagramBox, edgePoint, centre, cellBox } from "./layout";
import { runQa, type Issue } from "./qa";
import { segsCross, type Seg } from "./place";
import { Explainer } from "./spec";
import { SAFE_WIDTH, measure } from "./text";

export type Change = { beat: string; strategy: string; shape?: string | undefined; reason: string };
export type Unsolved = { beat: string; kind: string; message: string };
export type SolveResult = { spec: unknown; changes: Change[]; unsolved: Unsolved[] };

export const MAX_MOVES = 50; // accepted changes per solve
const MAX_EVALS = 80; // QA evaluations per beat (a heavy beat costs ~0.7 s each)
const COLW = diagramBox(1080, 1920).w / COLS;

type Pt = { col: number; row: number };
type Sz = { cols: number; rows: number };
const TRIM_ABOVE = 8;
const TRIM_FLOOR = 6;

type Raw = { id: string; kind: keyof typeof DEFAULT_SIZE; label: string; at: Pt; size?: Sz; repeat?: { count: string; max: number; dir: "row" | "column"; in?: string; pool?: boolean | string } };
type RawArrow = { from: string; to: string; label?: string };
type RawDiagram = { shapes: Raw[]; arrows: RawArrow[] };

const szOf = (s: Raw): Sz => s.size ?? DEFAULT_SIZE[s.kind];
const solid = (s: Raw) => s.kind !== "group";
const overlaps = (a: Raw, b: Raw, ap = a.at, bp = b.at, as = szOf(a), bs = szOf(b)) =>
  ap.col < bp.col + bs.cols && bp.col < ap.col + as.cols && ap.row < bp.row + bs.rows && bp.row < ap.row + as.rows;
const ctr = (s: Raw, at = s.at, z = szOf(s)): [number, number] => [at.col + z.cols / 2, at.row + z.rows / 2];
// The shape an arrow end names: the shape itself, one of a repeat's copies (id3), its "+k more" marker or its pool.
const baseOf = (sh: Raw[], end: string): Raw | undefined =>
  sh.find((s) => s.id === end) ?? sh.find((s) => s.repeat !== undefined && (end === `${s.id}-more` || end === `${s.id}-pool` || new RegExp(`^${s.id}\\d+$`).test(end)));

function neighbours(d: RawDiagram, s: Raw): Raw[] {
  const out: Raw[] = [];
  for (const a of d.arrows) {
    const f = baseOf(d.shapes, a.from), t = baseOf(d.shapes, a.to);
    if (f === s && t !== undefined && t !== s) out.push(t);
    if (t === s && f !== undefined && f !== s) out.push(f);
  }
  return out;
}
// Would putting `s` at `at` flip the direction of any of its arrows (a top-down flow turning bottom-up)?
function flips(d: RawDiagram, s: Raw, at: Pt, z = szOf(s)): boolean {
  const [ox, oy] = ctr(s), [nx, ny] = ctr(s, at, z);
  return neighbours(d, s).some((n) => {
    const [cx, cy] = ctr(n);
    return Math.sign(cx - ox) * Math.sign(cx - nx) < 0 || Math.sign(cy - oy) * Math.sign(cy - ny) < 0;
  });
}
const fits = (at: Pt, z: Sz) => at.col >= 0 && at.row >= 0 && at.col + z.cols <= COLS && at.row + z.rows <= ROWS;
const freeAt = (d: RawDiagram, s: Raw, at: Pt, z = szOf(s)) => fits(at, z) && !d.shapes.some((o) => o !== s && solid(o) && solid(s) && overlaps(s, o, at, o.at, z));

// Free integer positions for s, nearest first: Manhattan distance, then same row, then top-left.
function nearestFree(d: RawDiagram, s: Raw, within = COLS + ROWS, z = szOf(s)): Pt[] {
  const out: (Pt & { m: number })[] = [];
  for (let row = 0; row <= ROWS - z.rows; row++)
    for (let col = 0; col <= COLS - z.cols; col++) {
      const m = Math.abs(col - s.at.col) + Math.abs(row - s.at.row);
      if (m === 0 || m > within) continue;
      if (freeAt(d, s, { col, row }, z)) out.push({ col, row, m });
    }
  return out.sort((a, b) => a.m - b.m || Math.abs(a.row - s.at.row) - Math.abs(b.row - s.at.row) || a.row - b.row || a.col - b.col);
}

const diagrams = (spec: any): { id: string; d: RawDiagram }[] =>
  (spec?.beats ?? []).filter((b: any) => b?.visual?.kind === "diagram").map((b: any) => ({ id: b.id as string, d: b.visual.diagram as RawDiagram }));

const LAYOUT_KINDS = new Set(["overlap", "offcanvas", "line-through-text", "arrow-clutter", "clutter", "crowded", "cut-off", "density", "unreadable"]);
const isLayout = (i: Issue) => LAYOUT_KINDS.has(i.kind) && !/contrast/.test(i.message);
const PRIORITY = ["offcanvas", "crowded", "unreadable", "cut-off", "overlap", "line-through-text", "clutter", "arrow-clutter", "density"];
const keyOf = (i: Issue) => `${i.kind}|${i.shapes?.join(",") ?? ""}|${i.group ?? ""}|${i.arrow ?? ""}|${i.message}`;

// ---- label helpers -------------------------------------------------------------------------
const colsFor = (px: number) => Math.ceil((px / SAFE_WIDTH + 8) / COLW - 1e-9);
const needPx = (text: string) => measure(text, MIN_TEXT_PX, "sans", 700);
const maxChars = (label: string, cols: number) => {
  let n = 0;
  while (n < label.length && needPx(label.slice(0, n + 1)) <= (cols * COLW - 8) * SAFE_WIDTH) n++;
  return n;
};
const ABBR: [RegExp, string][] = [[/\bservice\b/i, "svc"], [/\bdatabase\b/i, "DB"], [/\bserver\b/i, "srv"], [/\bauthentication\b/i, "auth"], [/\bapplication\b/i, "app"], [/\bconfiguration\b/i, "config"], [/\brequest\b/i, "req"], [/\bresponse\b/i, "resp"]];
// A shorter label that fits `ok`, or undefined: drop a parenthetical, abbreviate, then drop trailing words.
function shorten(label: string, ok: (t: string) => boolean): string | undefined {
  if (label.includes("{")) return undefined; // a placeholder's text varies by scenario
  const tries: string[] = [];
  let t = label.replace(/\s*\([^)]*\)/g, "").trim();
  tries.push(t);
  for (const [re, to] of ABBR) { t = t.replace(re, to); tries.push(t); }
  const words = t.split(/\s+/);
  for (let n = words.length - 1; n >= 1; n--) tries.push(words.slice(0, n).join(" "));
  return tries.find((x) => x.length > 0 && x !== label && ok(x));
}

// ---- widening ------------------------------------------------------------------------------
// New positions for a box grown to `z`: centred first, then pinned right or left, nearest to the old centre.
function grown(d: RawDiagram, s: Raw, z: Sz): Pt[] {
  const cands: Pt[] = [];
  const dc = z.cols - szOf(s).cols, dr = z.rows - szOf(s).rows;
  for (const c of [Math.floor(s.at.col - dc / 2), Math.ceil(s.at.col - dc / 2), s.at.col, s.at.col - dc])
    for (const r of [Math.floor(s.at.row - dr / 2), Math.ceil(s.at.row - dr / 2), s.at.row, s.at.row - dr]) cands.push({ col: c, row: r });
  const seen = new Set<string>();
  return cands.filter((p) => !seen.has(`${p.col},${p.row}`) && seen.add(`${p.col},${p.row}`) !== undefined).filter((p) => freeAt(d, s, p, z) && !flips(d, s, p, z));
}

// Can a repeat's copies hold labels of `label` at the readable floor in this box/dir/max?
export function repeatFits(s: Raw, size: Sz, dir: "row" | "column", max: number, labelPx: number): boolean {
  const slots = max; // the worst scenario: count >= max draws max-1 copies plus the "+k more" marker
  const row = dir === "row";
  const pitch = (row ? size.cols : size.rows) / slots;
  const def = DEFAULT_SIZE[s.kind];
  const along = Math.min(row ? def.cols : def.rows, pitch * 0.88);
  const across = Math.min(row ? def.rows : def.cols, row ? size.rows : size.cols);
  const w = row ? along : across;
  const h = row ? across : along;
  const rowH = diagramBox(1080, 1920).h / ROWS;
  return (w * COLW - 8) * SAFE_WIDTH >= labelPx && h * rowH >= 60;
}

// ---- strategy 6: crossings ------------------------------------------------------------------
function crossings(d: RawDiagram): number {
  const area = diagramBox(1080, 1920);
  const seg = (a: RawArrow): Seg | undefined => {
    const f = baseOf(d.shapes, a.from), t = baseOf(d.shapes, a.to);
    if (!f || !t) return undefined;
    const fb = cellBox(area, f.at, szOf(f)), tb = cellBox(area, t.at, szOf(t));
    return [edgePoint(fb, ...centre(tb)), edgePoint(tb, ...centre(fb))];
  };
  const segs = d.arrows.map(seg).filter((x): x is Seg => x !== undefined);
  let n = 0;
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) if (segsCross(segs[i]!, segs[j]!)) n++;
  return n;
}
// Barycentric ordering of each row against its connected shapes, a few down/up sweeps. Returns the
// reordered columns (shape id -> col), or undefined when nothing improves.
function reorderRows(d: RawDiagram): Map<string, number> | undefined {
  const rows = new Map<number, Raw[]>();
  for (const s of d.shapes) if (solid(s) && s.repeat === undefined) rows.set(s.at.row, [...(rows.get(s.at.row) ?? []), s]);
  const col = new Map(d.shapes.map((s) => [s.id, s.at.col] as [string, number]));
  const start = crossings(d);
  let best = start;
  const place = (row: Raw[]) => {
    // the same set of column slots, handed out in the new order (equal-size rows only)
    const slots = row.map((s) => s.at.col).sort((a, b) => a - b);
    return slots;
  };
  const trial = new Map(col);
  const apply = (m: Map<string, number>) => { for (const s of d.shapes) s.at = { ...s.at, col: m.get(s.id)! }; };
  const orig = new Map(col);
  const order = [...rows.keys()].sort((a, b) => a - b);
  for (let pass = 0; pass < 4; pass++) {
    for (const r of pass % 2 === 0 ? order : [...order].reverse()) {
      const row = rows.get(r)!;
      if (row.length < 2 || new Set(row.map((s) => szOf(s).cols)).size > 1) continue;
      const bary = (s: Raw) => {
        const ns = neighbours(d, s).filter((n) => n.at.row !== r);
        return ns.length === 0 ? s.at.col : ns.reduce((a, n) => a + n.at.col + szOf(n).cols / 2, 0) / ns.length;
      };
      const sorted = [...row].sort((a, b) => bary(a) - bary(b) || a.at.col - b.at.col || a.id.localeCompare(b.id));
      const slots = place(row);
      sorted.forEach((s, i) => (trial.set(s.id, slots[i]!)));
      apply(trial);
    }
    const c = crossings(d);
    if (c < best) best = c;
  }
  const final = crossings(d);
  const out = new Map(trial);
  apply(orig); // leave the caller's diagram as it was; the caller applies on acceptance
  return final < start ? out : undefined;
}

// ---- the solver ----------------------------------------------------------------------------
export function solveLayout(input: unknown): SolveResult {
  const spec = structuredClone(input) as any;
  const changes: Change[] = [];
  const unsolved: Unsolved[] = [];
  const log = (beat: string, strategy: string, reason: string, shape?: string) => changes.push({ beat, strategy, shape, reason });

  // Phase A: rules the schema enforces before QA can even run.
  for (const { id, d } of diagrams(spec)) {
    if (!Array.isArray(d?.shapes)) continue;
    for (const s of d.shapes) {
      if (!s?.at || !(s.kind in DEFAULT_SIZE)) continue;
      // 1 off-canvas / out of grid
      const z = szOf(s);
      const nz = { cols: Math.min(z.cols, COLS), rows: Math.min(z.rows, ROWS) };
      const at = { col: Math.max(0, Math.min(s.at.col, COLS - nz.cols)), row: Math.max(0, Math.min(s.at.row, ROWS - nz.rows)) };
      if (nz.cols !== z.cols || nz.rows !== z.rows || at.col !== s.at.col || at.row !== s.at.row) {
        const was = `${s.at.col},${s.at.row}`;
        if (s.size !== undefined || nz.cols !== z.cols || nz.rows !== z.rows) s.size = nz;
        s.at = at;
        log(id, "off-canvas", `${s.id} ran off the ${COLS}x${ROWS} grid (at ${was}); clamped to col ${at.col}, row ${at.row}`, s.id);
      }
    }
    // 2 shape-box overlaps: the later shape moves to the nearest free position
    const sh = d.shapes.filter((s: Raw) => s?.at && s.kind in DEFAULT_SIZE);
    for (let j = 0; j < sh.length; j++) {
      const b = sh[j]!;
      if (!solid(b) || !sh.slice(0, j).some((a: Raw) => solid(a) && overlaps(a, b))) continue;
      const free = nearestFree(d, b);
      const pick = free.find((p) => !flips(d, b, p)) ?? undefined;
      if (pick === undefined) {
        unsolved.push({ beat: id, kind: "overlap", message: `shape ${b.id} overlaps another shape and the grid has no free spot for it: too many shapes for one diagram; split the beat in two, or drop shapes` });
        continue;
      }
      log(id, "shape-overlap", `${b.id} overlapped another shape; moved from col ${b.at.col}, row ${b.at.row} to col ${pick.col}, row ${pick.row} (nearest free cell, arrow directions kept)`, b.id);
      moveWith(d, b, pick);
    }
    // schema rule: a plain label is at most 5 chars per column; widen into free columns, else shorten
    for (const s of d.shapes as Raw[]) {
      if (!s?.at || s.repeat !== undefined || s.label.length <= szOf(s).cols * 5) continue;
      const needCols = Math.ceil(s.label.length / 5);
      const z = { cols: needCols, rows: szOf(s).rows };
      const at = needCols <= COLS ? grown(d, s, z)[0] : undefined;
      if (at !== undefined) {
        log(id, "label", `label "${s.label}" is ${s.label.length} chars but ${szOf(s).cols} columns hold ${szOf(s).cols * 5}; widened ${s.id} to ${needCols} columns`, s.id);
        s.size = z; s.at = { col: at.col, row: at.row };
        continue;
      }
      const max = szOf(s).cols * 5;
      const short = shorten(s.label, (t) => t.length <= max);
      if (short !== undefined) { log(id, "label", `label "${s.label}" is longer than its ${szOf(s).cols}-column shape allows (${max} chars); shortened to "${short}"`, s.id); s.label = short; }
      else unsolved.push({ beat: id, kind: "cut-off", message: `label too long: ${s.label}, max ${max} chars (shape ${s.id}); shorten it` });
    }
  }

  let parsed = Explainer.safeParse(spec);
  if (!parsed.success) return { spec, changes, unsolved: dedupe(unsolved) }; // other schema problems: the model's (validate.ts reports them)

  // Phase B: QA-driven, per diagram beat, to a fixpoint.
  const moves = { n: 0 };
  for (const { id, d } of diagrams(spec)) {
    const stuck = new Set<string>();
    let evals = 0;
    const score = (): { all: Issue[]; n: number } => {
      const p = Explainer.safeParse(spec);
      if (!p.success) return { all: [], n: Infinity };
      evals++;
      const all = runQa(p.data, { beats: [id] }).issues.filter(isLayout);
      return { all, n: all.length };
    };
    let cur = score();
    while (cur.n > 0 && moves.n < MAX_MOVES && evals < MAX_EVALS) {
      const todo = cur.all
        .filter((i) => !stuck.has(keyOf(i)))
        .sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind) || keyOf(a).localeCompare(keyOf(b)));
      const target = todo[0];
      if (target === undefined) break;
      let accepted = false;
      for (const cand of candidates(d, target)) {
        if (evals >= MAX_EVALS) break;
        const snap = structuredClone(d);
        cand.apply();
        const next = score();
        const targetGone = !next.all.some((i) => keyOf(i) === keyOf(target));
        if (next.n < cur.n || (next.n === cur.n && targetGone && next.all.every((i) => cur.all.some((c) => keyOf(c) === keyOf(i))))) {
          log(id, cand.strategy, cand.reason, cand.shape);
          moves.n++;
          cur = next;
          accepted = true;
          break;
        }
        restore(d, snap); // not better: undo
      }
      if (!accepted) stuck.add(keyOf(target));
    }
    for (const i of cur.all) unsolved.push({ beat: id, kind: i.kind, message: prescribe(i, d) });
  }
  // The inner loop judges one beat at a time; the final word is the full frame sampling over the whole spec.
  const finalSpec = Explainer.safeParse(spec);
  if (finalSpec.success) {
    const known = new Set(unsolved.map((u) => u.beat + "|" + u.kind));
    for (const i of runQa(finalSpec.data).issues.filter(isLayout)) {
      const d = diagrams(spec).find((x) => x.id === i.beat)?.d;
      if (d !== undefined && !known.has(i.beat + "|" + i.kind)) unsolved.push({ beat: i.beat, kind: i.kind, message: prescribe(i, d) });
    }
  }
  return { spec, changes, unsolved: dedupe(unsolved) };
}

// Undo in place: candidates hold references to the shape objects, so those objects must survive.
function restore(d: RawDiagram, snap: RawDiagram): void {
  for (const [list, from] of [[d.shapes, snap.shapes], [d.arrows, snap.arrows]] as [Record<string, unknown>[], Record<string, unknown>[]][])
    list.forEach((o, k) => { for (const key of Object.keys(o)) delete o[key]; Object.assign(o, from[k]); });
}

const dedupe = (u: Unsolved[]) => [...new Map(u.map((x) => [`${x.beat}|${x.message}`, x])).values()];

// Messages for the model: what the solver tried and what only the author can do.
function prescribe(i: Issue, d: RawDiagram): string {
  const g = i.group;
  switch (i.kind) {
    case "density":
      return `too many shapes for one diagram (${i.message.replace(/;.*$/, "")}): split the beat into two diagrams, or draw the repeated shapes as one pool (repeat.pool true)`;
    case "arrow-clutter":
      return `${i.message} (shapes already ordered to minimise crossings; the layout cannot be solved by moving shapes)`;
    case "unreadable":
    case "cut-off": {
      const s = i.shapes?.[0] !== undefined ? d.shapes.find((x) => x.id === i.shapes![0] || x.id === g) : undefined;
      const text = /"([^"]+)"/.exec(i.message)?.[1] ?? s?.label ?? "";
      if (s !== undefined && s.repeat === undefined) return `label too long: ${text}, max ${maxChars(text, szOf(s).cols)} chars (shape ${s.id} is ${szOf(s).cols} columns wide and no free columns remain); shorten the label`;
      return g !== undefined ? `label too long for the copies of ${g}: ${text}; shorten the label template (e.g. "{i}" only) or lower ${g}'s repeat.max` : i.message;
    }
    default:
      return i.message;
  }
}

// Move a shape (and the pool frame the author placed around a repeat) to `to`.
function moveWith(d: RawDiagram, s: Raw, to: Pt): void {
  const dc = to.col - s.at.col, dr = to.row - s.at.row;
  s.at = { col: to.col, row: to.row };
  const g = s.repeat?.in !== undefined ? d.shapes.find((x) => x.id === s.repeat!.in) : undefined;
  if (g !== undefined) g.at = { col: Math.max(0, Math.min(COLS - szOf(g).cols, g.at.col + dc)), row: Math.max(0, Math.min(ROWS - szOf(g).rows, g.at.row + dr)) };
}
function resizeWith(d: RawDiagram, s: Raw, at: Pt, z: Sz): void {
  const dz = { cols: z.cols - szOf(s).cols, rows: z.rows - szOf(s).rows };
  const g = s.repeat?.in !== undefined ? d.shapes.find((x) => x.id === s.repeat!.in) : undefined;
  const dAt = { col: at.col - s.at.col, row: at.row - s.at.row };
  s.at = { col: at.col, row: at.row }; s.size = { cols: z.cols, rows: z.rows };
  if (g !== undefined) {
    const gz = { cols: Math.min(COLS, szOf(g).cols + dz.cols), rows: Math.min(ROWS, szOf(g).rows + dz.rows) };
    g.size = gz;
    g.at = { col: Math.max(0, Math.min(COLS - gz.cols, g.at.col + dAt.col)), row: Math.max(0, Math.min(ROWS - gz.rows, g.at.row + dAt.row)) };
  }
}

type Cand = { strategy: string; shape?: string; reason: string; apply: () => void };

// Candidate edits for one QA issue, cheapest and most faithful first.
function candidates(d: RawDiagram, i: Issue): Cand[] {
  const out: Cand[] = [];
  const byId = (id: string | undefined) => (id === undefined ? undefined : d.shapes.find((s) => s.id === id));
  const base = (id: string) => baseOf(d.shapes, id) ?? byId(id);
  const text = /"([^"]+)"/.exec(i.message)?.[1];

  const widen = (s: Raw, px: number) => {
    const z = { cols: Math.min(COLS, Math.max(szOf(s).cols + 1, colsFor(px))), rows: szOf(s).rows };
    for (const at of grown(d, s, z))
      out.push({ strategy: "label", shape: s.id, reason: `label of ${s.id} needs ${z.cols} columns to stay readable (${MIN_TEXT_PX}px); widened from ${szOf(s).cols}`, apply: () => resizeWith(d, s, at, z) });
  };
  const nudge = (s: Raw, strategy: string, why: string, arrow?: string) => {
    const a = arrow?.split("->").map((e) => base(e));
    let dir: [number, number] | undefined;
    if (a?.[0] && a[1]) { const [x0, y0] = ctr(a[0]), [x1, y1] = ctr(a[1]); const l = Math.hypot(x1 - x0, y1 - y0) || 1; dir = [(x1 - x0) / l, (y1 - y0) / l]; }
    const along = (p: Pt) => (dir === undefined ? 0 : Math.abs((p.col - s.at.col) * dir[0] + (p.row - s.at.row) * dir[1]));
    const free = nearestFree(d, s, 4).filter((p) => !flips(d, s, p));
    free.sort((p, q) => (Math.abs(p.col - s.at.col) + Math.abs(p.row - s.at.row)) - (Math.abs(q.col - s.at.col) + Math.abs(q.row - s.at.row)) || along(p) - along(q));
    for (const p of free.slice(0, 8)) out.push({ strategy, shape: s.id, reason: `${why}; moved ${s.id} from col ${s.at.col}, row ${s.at.row} to col ${p.col}, row ${p.row}`, apply: () => moveWith(d, s, p) });
  };
  const crowd = (s: Raw, labelPx: number) => {
    const r = s.repeat!;
    const max = r.max;
    const ok = (z: Sz, dir: "row" | "column", m: number) => repeatFits(s, z, dir, m, labelPx);
    // widen over free columns (row) or rows (column), keeping dir
    for (const dir of [r.dir, r.dir === "row" ? "column" : "row"] as const) {
      const z0 = szOf(s);
      for (let k = 0; k < COLS + ROWS; k++) {
        const z = dir === r.dir ? (dir === "row" ? { cols: z0.cols + k, rows: z0.rows } : { cols: z0.cols, rows: z0.rows + k }) : (dir === "row" ? { cols: z0.cols + k, rows: z0.rows } : { cols: z0.cols, rows: z0.rows + k });
        if (z.cols > COLS || z.rows > ROWS) break;
        if (!ok(z, dir, max)) continue;
        const at = grown(d, s, z)[0];
        if (at === undefined) continue;
        out.push({ strategy: "crowded", shape: s.id, reason: `copies of ${s.id} were too dense for readable labels; ${dir === r.dir ? "widened" : `switched to dir ${dir} and resized`} its box to ${z.cols}x${z.rows} at col ${at.col}, row ${at.row}`, apply: () => { s.repeat!.dir = dir; resizeWith(d, s, at, z); } });
        break;
      }
    }
    // Only a long run of copies is trimmed, and never below 6: a small set (5 replicas, 3
    // gateways) is the point of the picture (golden-2: quorums cut to 1 + "+4 more").
    if (max > TRIM_ABOVE) for (let m = max - 1; m >= TRIM_FLOOR; m--)
      out.push({ strategy: "crowded", shape: s.id, reason: `too many copies of ${s.id} for its box; lowered repeat.max from ${max} to ${m} (the "+k more" marker covers the rest)`, apply: () => { s.repeat!.max = m; } });
  };

  const owner = (i.group !== undefined ? byId(i.group) : undefined) ?? (i.shapes?.[0] !== undefined ? base(i.shapes[0]) : undefined);
  switch (i.kind) {
    case "offcanvas":
      if (owner !== undefined) {
        const z = szOf(owner);
        const at = { col: Math.max(0, Math.min(owner.at.col, COLS - z.cols)), row: Math.max(0, Math.min(owner.at.row, ROWS - z.rows)) };
        out.push({ strategy: "off-canvas", shape: owner.id, reason: `${owner.id} left the diagram area; clamped to col ${at.col}, row ${at.row}`, apply: () => moveWith(d, owner, at) });
        nudge(owner, "off-canvas", `${owner.id} left the diagram area`);
      }
      break;
    case "crowded":
    case "unreadable":
    case "cut-off": {
      if (owner === undefined) break;
      // size of the label as drawn: from the message text, else the shape's own label
      const px = needPx(text ?? owner.label.replace("{i}", "10"));
      if (owner.repeat !== undefined) { crowd(owner, px); break; }
      widen(owner, px);
      const fitsCols = (t: string) => (szOf(owner).cols * COLW - 8) * SAFE_WIDTH >= needPx(t);
      const short = shorten(owner.label, fitsCols);
      if (short !== undefined) out.push({ strategy: "label", shape: owner.id, reason: `label "${owner.label}" does not fit ${owner.id}'s ${szOf(owner).cols} columns at ${MIN_TEXT_PX}px; shortened to "${short}"`, apply: () => { owner.label = short; } });
      break;
    }
    case "overlap":
    case "line-through-text":
    case "clutter": {
      const involved = [...new Set([...(i.shapes ?? []), ...(i.arrow?.split("->") ?? [])].map((x) => base(x)).filter((x): x is Raw => x !== undefined && x.kind !== "group"))];
      // the label crossed first, then the others; repeats widen, plain shapes nudge
      const crossed = i.kind === "line-through-text" ? i.shapes?.at(-1) : undefined;
      involved.sort((a, b) => Number(base(crossed ?? "") === b) - Number(base(crossed ?? "") === a) || d.shapes.indexOf(b) - d.shapes.indexOf(a));
      for (const s of involved) {
        const why = i.kind === "overlap" ? `${s.id}'s label overlapped another` : i.kind === "clutter" ? `text piled on ${s.id}` : `an arrow ran through text near ${s.id}`;
        nudge(s, "line-through-text", why, i.arrow);
        if (s.repeat !== undefined) crowd(s, needPx(s.label.replace("{i}", "10")));
      }
      if (i.arrow !== undefined) {
        const a = d.arrows.find((x) => `${x.from}->${x.to}` === i.arrow);
        if (a?.label !== undefined) {
          const short = shorten(a.label, (t) => t.length < a.label!.length);
          if (short !== undefined) out.push({ strategy: "line-through-text", reason: `label of arrow ${i.arrow} was crossed; shortened "${a.label}" to "${short}"`, apply: () => { a.label = short; } });
        }
      }
      break;
    }
    case "arrow-clutter": {
      const order = reorderRows(d);
      if (order !== undefined) out.push({ strategy: "arrow-clutter", reason: `arrows crossed ${crossings(d)} times; reordered shapes within their rows (barycentric) to cut crossings`, apply: () => { for (const s of d.shapes) if (order.has(s.id)) s.at = { ...s.at, col: order.get(s.id)! }; } });
      break;
    }
    default:
  }
  return out;
}
