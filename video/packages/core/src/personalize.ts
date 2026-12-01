import type { Beat, Explainer, Learner, QuizItem } from "./spec";
import type { Resolved, ResolvedBeat, ResolvedQuizItem } from "./resolved";
import { evalExpr, exprVars, fill, format, type FillCtx } from "./expr";
import { estimateTiming } from "./timing";
import { expandDiagram } from "./repeat";

export type PersonalizeOpts = { wordsPerSecond?: number };

const TEXT_KEYS = new Set(["text", "title", "body", "question", "explain", "describe"]);

// Fill Text fields and evaluate Expr fields anywhere inside a visual.
function walk(node: unknown, ctx: FillCtx, key?: string, parent?: string): unknown {
  if (typeof node === "string") {
    if (key === "value" && parent === "meter") return format(evalExpr(node, ctx.vars), "raw");
    if (key === "rate") return format(evalExpr(node, ctx.vars), "raw");
    if ((key !== undefined && TEXT_KEYS.has(key)) || key === "options" || node.includes("{")) return fill(node, ctx);
    return node;
  }
  if (Array.isArray(node)) return node.map((x) => walk(x, ctx, key === "options" ? "options" : undefined, key));
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "params" && key === undefined) { out[k] = walk(v, ctx, undefined, k); continue; }
      out[k] = walk(v, ctx, k, parent === "meter" || key === "meter" ? "meter" : key);
    }
    return out;
  }
  return node;
}

export function computeVars(spec: Explainer, scenarioVars: Record<string, number>): Record<string, number> {
  const base: Record<string, number> = { ...spec.vars, ...scenarioVars };
  const done: Record<string, number> = {};
  const state = new Map<string, "visiting" | "done">();
  const get = (name: string, chain: string[]): number => {
    if (Object.hasOwn(spec.derived, name)) {
      if (state.get(name) === "done") return done[name]!;
      if (state.get(name) === "visiting") throw new Error(`derived: cycle ${[...chain, name].join(" -> ")}`);
      state.set(name, "visiting");
      const src = spec.derived[name]!;
      const env: Record<string, number> = {};
      for (const v of exprVars(src)) {
        if (Object.hasOwn(spec.derived, v) || Object.hasOwn(base, v)) env[v] = get(v, [...chain, name]);
      }
      done[name] = evalExpr(src, env);
      state.set(name, "done");
      return done[name]!;
    }
    if (Object.hasOwn(base, name)) return base[name]!;
    throw new Error(`unknown variable '${name}'`);
  };
  for (const name of Object.keys(spec.derived)) get(name, []);
  return { ...base, ...done };
}

const split = (s: string) => s.split(/\s+/).filter(Boolean);

export function personalize(spec: Explainer, learner: Learner, opts: PersonalizeOpts = {}): Resolved {
  const scenario = spec.scenarios.find((s) => s.domain === learner.domain) ?? spec.scenarios[0]!;
  const vars = computeVars(spec, scenario.vars);

  const slots: Record<string, string> = {};
  for (const s of spec.slots) {
    if (s.kind === "tech") {
      const hit = learner.tech.map((t) => t.toLowerCase()).map((t) => s.options?.find((o) => o.toLowerCase() === t)).find((x) => x !== undefined);
      slots[s.id] = hit ?? s.default;
    } else if (s.kind === "project") slots[s.id] = learner.project ?? s.default;
    else slots[s.id] = s.default;
  }
  const ctx: FillCtx = { slots, words: scenario.words, vars };

  const defaultCtx: FillCtx = { ...ctx, slots: Object.fromEntries(spec.slots.map((s) => [s.id, s.default])) };

  const mastered = new Set(learner.mastered);
  const missed = new Set(learner.missed);
  const out: ResolvedBeat[] = [];

  for (const beat of spec.beats) {
    if (!beat.levels.includes(learner.level)) continue;
    const isRecap = beat.teaches !== undefined && mastered.has(beat.teaches);
    if (isRecap && beat.recap === undefined) continue;
    out.push(isRecap ? recapBeat(beat, ctx) : fullBeat(beat, ctx, missed, defaultCtx));
  }

  // Series + due callbacks (learner-supplied text is inserted after filling, never templated).
  const dueSet = new Set(learner.due);
  const withCallbacks: ResolvedBeat[] = [];
  for (const b of out) {
    const dueHit = b.teaches !== undefined && dueSet.has(b.teaches) ? b.teaches : undefined;
    if (dueHit !== undefined) {
      const card = { title: "Review", body: clip(dueHit), color: "family" as const, at: 0 };
      if (b.visual.kind === "cards" && b.visual.cards.length < 4) {
        withCallbacks.push({ ...b, visual: { ...b.visual, cards: [card, ...b.visual.cards] } });
        continue;
      }
      if (b.visual.kind === "cards") {
        withCallbacks.push({ ...b, visual: { ...b.visual, cards: [card, ...b.visual.cards.slice(0, 3)] } });
        continue;
      }
      withCallbacks.push(cardBeat(`review-${b.id}`.slice(0, 32), `Review: ${clip(dueHit)}`, "Review", dueHit));
    }
    withCallbacks.push(b);
  }
  if (learner.previous) {
    const prev = cardBeat("last-time", `Last time: ${learner.previous}`, "Last time", learner.previous);
    const hook = withCallbacks.findIndex((b) => b.visual.kind === "hook");
    withCallbacks.splice(hook + 1, 0, prev); // hook === -1 puts it first
  }
  if (learner.next && withCallbacks.length) {
    const last = withCallbacks[withCallbacks.length - 1]!;
    if (last.visual.kind === "checklist" && last.visual.items.length < 5) {
      const text = `Next up: ${clip(learner.next)}`;
      const at = last.words.length;
      const narration = `${last.narration} ${text}.`;
      withCallbacks[withCallbacks.length - 1] = {
        ...last,
        narration,
        words: split(narration),
        visual: { ...last.visual, items: [...last.visual.items, { text, at }] },
      };
    } else {
      withCallbacks.push({
        ...cardBeat("next-up", `Next up: ${learner.next}`, "Next up", learner.next),
        visual: { kind: "checklist", items: [{ text: `Next up: ${clip(learner.next)}`, at: 0 }] },
      });
    }
  }

  let beats = withCallbacks;
  if (learner.budgetSeconds !== undefined) {
    const budget = learner.budgetSeconds;
    const fits = () => estimateTiming(toResolved(beats), opts).total <= budget;
    while (!fits()) {
      let drop = -1;
      beats.forEach((b, i) => {
        if (b.priority === 1) return;
        if (drop < 0 || b.priority >= beats[drop]!.priority) drop = i; // lowest priority, latest among equals
      });
      if (drop < 0) break;
      beats = beats.filter((_b, i) => i !== drop);
    }
  }

  return toResolved(beats, spec, scenario.id, learner);

  function fillQuizItem({ citation: _citation, ...q }: QuizItem): ResolvedQuizItem {
    return { ...q, stem: fill(q.stem, ctx), options: q.options.map((o) => fill(o, ctx)), explain: fill(q.explain, ctx) };
  }

  function toResolved(bs: ResolvedBeat[], s: Explainer = spec, sc: string = scenario.id, l: Learner = learner): Resolved {
    return {
      concept: s.concept,
      title: fill(s.title, ctx),
      family: s.family,
      scenario: sc,
      theme: l.theme,
      reducedMotion: l.reducedMotion,
      language: l.language,
      beats: bs,
      sources: s.sources,
      ...(s.quiz === undefined ? {} : { quiz: s.quiz.map(fillQuizItem) }),
    };
  }
}

function clip(s: string): string {
  return s.length > 200 ? s.slice(0, 200) : s;
}

function cardBeat(id: string, narration: string, title: string, body: string): ResolvedBeat {
  return {
    id,
    priority: 2,
    levels: ["intro", "core", "deep"],
    narration: clip(narration),
    visual: { kind: "cards", cards: [{ title, body: clip(body), color: "family", at: 0 }] },
    describe: clip(narration),
    mode: "callback",
    slow: false,
    words: split(narration),
  };
}

function fillBeatCommon(beat: Beat, ctx: FillCtx) {
  return {
    ...beat,
    header: beat.header ? { tag: fill(beat.header.tag, ctx), title: fill(beat.header.title, ctx) } : undefined,
    describe: fill(beat.describe, ctx),
    recap: beat.recap === undefined ? undefined : fill(beat.recap, ctx),
    extra: beat.extra === undefined ? undefined : fill(beat.extra, ctx),
  };
}

function fullBeat(beat: Beat, ctx: FillCtx, missed: Set<string>, defCtx: FillCtx): ResolvedBeat {
  const slow = (beat.emphasisFor ?? []).some((t) => missed.has(t));
  const c = fillBeatCommon(beat, ctx);
  let narration = fill(beat.narration, ctx);
  if (slow && c.extra) narration = `${narration} ${c.extra}`;
  const r = { ...c, narration, visual: fillVisual(beat.visual, ctx, defCtx), mode: "full" as const, slow, words: split(narration) };
  return stripUndefined(r);
}

function recapBeat(beat: Beat, ctx: FillCtx): ResolvedBeat {
  const c = fillBeatCommon(beat, ctx);
  const narration = c.recap!;
  const r = {
    ...c,
    narration,
    visual: { kind: "cards" as const, cards: [{ title: c.header?.title ?? beat.teaches ?? "Recap", body: narration, color: "family" as const, at: 0 }] },
    mode: "recap" as const,
    slow: false,
    words: split(narration),
  };
  return stripUndefined(r);
}

function stripUndefined<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

const CHARS_PER_CELL = 5;
const DEFAULT_COLS: Record<string, number> = { client: 2, service: 3, database: 2, cache: 3, queue: 3, group: 4, note: 3 };

// A filled label that no longer fits its shape (cols x 5 chars) or arrow (20) falls back
// to the slot defaults, so the diagram grid rule still holds.
function fitLabel(label: string, max: number, ctx: FillCtx, defCtx: FillCtx): string {
  const filled = fill(label, ctx);
  return filled.length <= max ? filled : fill(label, defCtx);
}

function fillVisual(v: Beat["visual"], ctx: FillCtx, defCtx: FillCtx): Beat["visual"] {
  if (v.kind !== "diagram") return walk(v, ctx) as Beat["visual"];
  v = expandDiagram(v, ctx.vars ?? {}); // repeated shapes -> ordinary shapes, arrows and step refs
  const { diagram, ...rest } = v;
  const steps = (walk({ ...rest }, ctx) as { steps: typeof v.steps }).steps;
  const d = diagram as unknown as {
    shapes: { kind: string; label: string; size?: { cols: number } }[];
    arrows: { label?: string }[];
  };
  const shapes = d.shapes.map((s) => ({
    ...s,
    label: fitLabel(s.label, (s.size?.cols ?? DEFAULT_COLS[s.kind] ?? 3) * CHARS_PER_CELL, ctx, defCtx),
  }));
  const arrows = d.arrows.map((a) => (a.label === undefined ? a : { ...a, label: fitLabel(a.label, 20, ctx, defCtx) }));
  return { ...v, diagram: { ...diagram, shapes, arrows } as typeof diagram, steps };
}
