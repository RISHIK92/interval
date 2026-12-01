import { z } from "zod";
import { Diagram as LibDiagram } from "@interval/diagrams";

// Explainer spec v2 (ADR-0062 draft). Extends TTS-5's timeline: a diagram beat holds the
// shared library's grid Diagram, and its steps are anchored to words of the beat's own
// narration (Q-P4.5-02). Everything a learner sees varies only through data here:
// slots, scenario variables, levels and priorities, resolved by personalize() with no
// model call. Numbers are never written by the model: text says {=expr|fmt}.

// Text: plain words with {slot}, {w:word} (scenario word) and {=expr|fmt} placeholders.
// fmt: int (50,000) · k (50k) · 1dp (8.3) · pct (74%) · raw.
export const Text = z.string().min(1).max(240);
// Expr: + - * / ( ) numbers, variable names, ceil() floor() round() min() max().
export const Expr = z.string().min(1).max(120);

export const Role = z.enum(["ink", "muted", "data", "go", "live", "control", "family"]);
export type Role = z.infer<typeof Role>;
const Word = z.number().int().min(0).max(999); // index into the beat's narration words
const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/);

export const Slot = z.strictObject({
  id: Id,
  kind: z.enum(["tech", "project", "name"]),
  default: z.string().min(1).max(32),
  // Tech slots: the dependency names (GitHub metadata) that may fill it, e.g. nginx.
  options: z.array(z.string().min(1).max(32)).max(24).optional(),
});

export const Scenario = z.strictObject({
  id: Id,
  domain: z.enum(["general", "ecommerce", "gaming", "fintech", "social", "media"]),
  label: z.string().min(1).max(60),
  vars: z.record(z.string(), z.number()),
  words: z.record(z.string(), z.string().min(1).max(40)),
});

const Header = z.strictObject({ tag: z.string().max(40), title: Text });

// ---- visuals ----
const Line = z.strictObject({
  text: Text,
  at: Word,
  size: z.enum(["xl", "l", "m", "s"]).default("l"),
  color: Role.default("ink"),
  font: z.enum(["sans", "mono", "hand"]).default("sans"),
});

const Hook = z.strictObject({ kind: z.literal("hook"), lines: z.array(Line).min(1).max(5), circle: z.number().int().min(0).optional() });

const Flow = z.strictObject({
  id: Id,
  // Shape ids the dots travel through, in order. With pick, the last hop goes to one
  // of `targets` per dot (round-robin skips targets whose state is dead).
  path: z.array(Id).min(2).max(4),
  pick: z.enum(["round-robin", "random-seeded"]).optional(),
  targets: z.array(Id).max(12).optional(),
  from: z.array(Id).max(12).optional(), // fan-in: dots start at these shapes in turn
  rate: Expr, // dots per second on screen (illustrative, not the real rate)
  color: Role.default("data"),
  until: Word.optional(),
});

const Step = z.strictObject({
  at: Word,
  show: z.array(z.string().min(1).max(70)).max(32).optional(),
  hide: z.array(z.string().min(1).max(70)).max(32).optional(),
  highlight: z.array(z.string().min(1).max(70)).max(8).optional(),
  // As in TTS-5's timeline: moves add up from step to step, on the same grid.
  move: z.array(z.strictObject({ id: Id, to: z.strictObject({ col: z.number().int().min(0).max(23), row: z.number().int().min(0).max(15) }) })).max(8).optional(),
  state: z.array(z.strictObject({ id: Id, state: z.enum(["ok", "hot", "dead"]) })).max(12).optional(),
  label: z.array(z.strictObject({ id: Id, text: Text, color: Role.default("muted") })).max(12).optional(),
  meter: z.array(z.strictObject({ id: Id, value: Expr })).max(8).optional(), // 0..1 bar under the shape
  flows: z.array(Flow).max(4).optional(), // start at this step; stop at `until` or beat end
  stop: z.array(Id).max(4).optional(), // flow ids to stop
  cross: z.array(Id).max(4).optional(), // hand-drawn X over a shape
  pulse: z.array(z.strictObject({ from: Id, to: z.array(Id).min(1), color: Role.default("control"), every: z.number().min(0.5).max(10) })).max(2).optional(), // health-check pings
  describe: z.string().min(1).max(200),
});

// ---- diagram: the shared library's grid diagram, plus repeated shapes ----
// A shape with `repeat` is drawn count times (count is an Expr over vars/derived, so each
// scenario draws its own number). `at` + `size` give the grid box the copies spread over,
// along `dir`, shrinking evenly to fit. The copies are s1..sN (id + index) and `{i}` in
// the label is the index. Arrows, steps and flows may name the group (every copy) or one
// copy (s3; ignored when this scenario draws fewer). Above `max`, max-1 copies are drawn
// plus a "+k more" marker (id s-more). personalize() expands all of this; frame() never sees it.
export const MAX_REPEAT = 16;
const KINDS = ["client", "service", "database", "cache", "queue", "group", "note"] as const;
export const poolId = (id: string) => `${id}-pool`;
export const Repeat = z.strictObject({
  count: Expr,
  max: z.number().int().min(2).max(MAX_REPEAT),
  dir: z.enum(["row", "column"]).default("row"),
  // Pool: the copies are one pool, framed by a light group box that arrows can attach to.
  // `in` names a `group` shape you placed around the copies; `pool: true` (or a label string,
  // "{n}" = the count) draws that group for you, with id "<id>-pool", labelled "<label> x<count>".
  in: Id.optional(),
  pool: z.union([z.boolean(), z.string().min(1).max(40)]).optional(),
});
export type Repeat = z.infer<typeof Repeat>;

const GRID = { cols: 24, rows: 16 };
const DEFAULT_SIZE: Record<(typeof KINDS)[number], { cols: number; rows: number }> = {
  client: { cols: 2, rows: 2 }, service: { cols: 3, rows: 2 }, database: { cols: 2, rows: 2 }, cache: { cols: 3, rows: 2 },
  queue: { cols: 3, rows: 2 }, group: { cols: 4, rows: 4 }, note: { cols: 3, rows: 2 },
};

const DShape = z
  .strictObject({
    id: Id,
    kind: z.enum(KINDS),
    label: z.string().min(1).max(40),
    at: z.strictObject({ col: z.number().min(0).max(GRID.cols - 1), row: z.number().min(0).max(GRID.rows - 1) }),
    // With `repeat`, size is the box the copies spread over (required there).
    size: z.strictObject({ cols: z.number().min(1).max(GRID.cols), rows: z.number().min(1).max(GRID.rows) }).optional(),
    repeat: Repeat.optional(),
    // Set by expandDiagram() on a pool's group box: the live copies a flow through it may pick.
    members: z.array(Id).max(MAX_REPEAT).optional(),
  })
  .refine((s) => s.repeat === undefined || s.size !== undefined, { message: "a repeated shape needs a size: the box its copies spread over" })
  .refine((s) => s.repeat === undefined || s.id.length <= 24, { message: "a repeated shape's id is at most 24 characters (copies add digits)" })
  .refine((s) => { const z = s.size ?? DEFAULT_SIZE[s.kind]; return s.at.col + z.cols <= GRID.cols && s.at.row + z.rows <= GRID.rows; }, { message: "the shape runs off the grid" })
  .refine((s) => s.repeat !== undefined || s.label.length <= (s.size ?? DEFAULT_SIZE[s.kind]).cols * 5, { message: "the label is longer than its shape is wide" });
export type DiagramShape = z.infer<typeof DShape>;

const boxOfShape = (s: DiagramShape) => ({ ...(s.size ?? DEFAULT_SIZE[s.kind]), ...s.at });
// Every id a diagram can name: shapes, copies (id1..idMax) and "+k more" markers.
export function diagramIds(shapes: DiagramShape[]): Set<string> {
  const ids = new Set<string>();
  for (const s of shapes) {
    ids.add(s.id);
    if (s.repeat) {
      for (let i = 1; i <= s.repeat.max; i++) ids.add(`${s.id}${i}`);
      ids.add(`${s.id}-more`);
      if (s.repeat.pool) ids.add(poolId(s.id));
    }
  }
  return ids;
}

export const Diagram = z
  .strictObject({
    title: z.string().min(1).max(80),
    shapes: z.array(DShape).min(1).max(24),
    arrows: LibDiagram.shape.arrows,
  })
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    for (const s of d.shapes) {
      if (seen.has(s.id)) ctx.addIssue({ code: "custom", message: `${s.id} is used twice` });
      seen.add(s.id);
    }
    const ids = diagramIds(d.shapes);
    const copies = d.shapes.reduce((n, s) => n + (s.repeat ? s.repeat.max + 2 + (s.repeat.pool ? 1 : 0) : 1), 0);
    if (copies !== ids.size) ctx.addIssue({ code: "custom", message: "a repeated shape's copy ids (id1, id2, ..., id-more) clash with another shape id; rename one" });
    for (const s of d.shapes) {
      if (s.repeat?.in === undefined) continue;
      const g = d.shapes.find((x) => x.id === s.repeat!.in);
      if (g === undefined || g.kind !== "group" || g.repeat !== undefined) ctx.addIssue({ code: "custom", message: `${s.id}: repeat.in must name a plain shape of kind group (the pool frame), got "${s.repeat.in}"` });
      if (s.repeat.pool) ctx.addIssue({ code: "custom", message: `${s.id}: use repeat.in or repeat.pool, not both` });
    }
    const solid = d.shapes.filter((s) => s.kind !== "group");
    for (const [i, a] of solid.entries())
      for (const b of solid.slice(i + 1)) {
        const x = boxOfShape(a);
        const y = boxOfShape(b);
        if (x.col < y.col + y.cols && y.col < x.col + x.cols && x.row < y.row + y.rows && y.row < x.row + x.rows) ctx.addIssue({ code: "custom", message: `${a.id} and ${b.id} overlap` });
      }
    const pairs = new Set<string>();
    for (const a of d.arrows) {
      for (const end of [a.from, a.to]) if (!ids.has(end)) ctx.addIssue({ code: "custom", message: `no shape ${end}` });
      if (a.from === a.to) ctx.addIssue({ code: "custom", message: `${a.from} points at itself` });
      const pair = [a.from, a.to].sort().join(" ");
      if (pairs.has(pair)) ctx.addIssue({ code: "custom", message: `${a.from} and ${a.to} are joined twice` });
      pairs.add(pair);
    }
  });
export type Diagram = z.infer<typeof Diagram>;

const DiagramVisual = z.strictObject({ kind: z.literal("diagram"), diagram: Diagram, steps: z.array(Step).min(1).max(20) });

const MathVisual = z.strictObject({
  kind: z.literal("math"),
  lines: z.array(Line).min(1).max(6),
  callout: z.strictObject({ text: Text, at: Word, color: Role.default("family") }).optional(),
});

const Cards = z.strictObject({
  kind: z.literal("cards"),
  cards: z.array(z.strictObject({ title: Text, body: Text, color: Role, at: Word })).min(1).max(4),
  footer: z.array(Line).max(3).optional(),
});

const Checklist = z.strictObject({ kind: z.literal("checklist"), items: z.array(z.strictObject({ text: Text, at: Word })).min(1).max(5) });

// Manim beats: the exporter (thin fork) turns scene + resolved params into keyframes.
const Geometry = z.strictObject({
  kind: z.literal("geometry"),
  scene: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
});

const Predict = z.strictObject({
  kind: z.literal("predict"),
  question: Text,
  options: z.array(Text).min(2).max(4),
  answer: z.number().int().min(0).max(3),
  explain: Text,
  concept: z.string().min(1).max(80),
});

export const Visual = z.discriminatedUnion("kind", [Hook, DiagramVisual, MathVisual, Cards, Checklist, Geometry, Predict]);
export type Visual = z.infer<typeof Visual>;

export const Level = z.enum(["intro", "core", "deep"]);
export type Level = z.infer<typeof Level>;

export const Beat = z.strictObject({
  id: Id,
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]), // 1 always kept
  levels: z.array(Level).min(1).default(["intro", "core", "deep"]),
  // Prerequisite concept this beat teaches: mastered → shown as a recap card instead.
  teaches: z.string().min(1).max(80).optional(),
  recap: Text.optional(),
  // Question tags: a learner who missed one gets this beat slowed and `extra` added.
  emphasisFor: z.array(z.string()).max(8).optional(),
  extra: Text.optional(),
  header: Header.optional(),
  narration: Text,
  visual: Visual,
  describe: z.string().min(1).max(200),
});
export type Beat = z.infer<typeof Beat>;

// The video's quiz (same shape as Interval's question bank, question.sql): exactly 4
// multiple-choice questions, 4 options and 1 key each, testing the concept. `citation` is a
// verbatim quote of a source passage or of the narration, for validation only; it is never
// shown to a learner (Q-P2-12), so personalize() leaves it out. Stems, options and
// explanations may use {slot}, {w:word} and {=expr|fmt} like narration.
// Owner, 2026-12-01: short to moderate, unlike the article questions (500), so a stem fits
// two short lines on a phone and an option is a phrase.
export const QUIZ_SIZE = 4;
export const QUIZ_STEM_MAX = 110;
export const QUIZ_OPTION_MAX = 50;
export const QuizItem = z.strictObject({
  stem: z.string().min(1).max(QUIZ_STEM_MAX),
  options: z.array(z.string().min(1).max(QUIZ_OPTION_MAX)).length(4),
  correct: z.number().int().min(0).max(3),
  explain: z.string().min(1).max(200), // shown after answering
  beat: Id, // the beat this question checks
  citation: z.string().min(1).max(300),
});
export type QuizItem = z.infer<typeof QuizItem>;

export const Explainer = z.strictObject({
  version: z.literal(2),
  concept: z.string().min(1).max(80),
  title: z.string().min(1).max(80),
  family: z.enum(["distributed-systems", "databases", "system-design", "software-design", "backend"]),
  slots: z.array(Slot).max(8),
  vars: z.record(z.string(), z.number()),
  derived: z.record(z.string(), Expr),
  scenarios: z.array(Scenario).min(1).max(8),
  beats: z.array(Beat).min(1).max(16),
  sources: z.array(z.strictObject({ title: z.string(), url: z.url() })).max(8), // AI-3
  quiz: z.array(QuizItem).length(QUIZ_SIZE).optional(),
});
export type Explainer = z.infer<typeof Explainer>;

// What personalize() takes. Built on the device; project names never leave it.
export const Learner = z.strictObject({
  level: Level,
  mastered: z.array(z.string()).default([]),
  due: z.array(z.string()).default([]),
  missed: z.array(z.string()).default([]), // question tags
  tech: z.array(z.string()).default([]), // dependency names from GitHub metadata
  project: z.string().max(40).optional(),
  domain: Scenario.shape.domain.default("general"),
  language: z.string().default("en"),
  budgetSeconds: z.number().min(15).max(600).optional(),
  theme: z.enum(["light", "dark"]).default("light"),
  reducedMotion: z.boolean().default(false),
  previous: z.string().optional(), // last concept in the series
  next: z.string().optional(),
});
export type Learner = z.infer<typeof Learner>;
