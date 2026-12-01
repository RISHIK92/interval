import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Explainer, runQa, solveLayout } from "./index";

type Sh = { id: string; kind: string; label: string; at: { col: number; row: number }; size?: { cols: number; rows: number }; repeat?: object };
const base = JSON.parse(readFileSync(new URL("../../../video/examples/load-balancer.json", import.meta.url), "utf8"));
const BEAT = "one-server";

// The load-balancer example with one beat's diagram replaced; step 0 shows everything.
function make(shapes: Sh[], arrows: { from: string; to: string; label?: string }[] = [], extraShow: string[] = [], all = false) {
  const spec = structuredClone(base);
  spec.beats = spec.beats.filter((x: { id: string }) => x.id === BEAT); // the full example is QA'd in its own test
  if (!all) spec.scenarios = spec.scenarios.slice(0, 1);
  const b = spec.beats[0];
  b.visual = {
    kind: "diagram",
    diagram: { title: "t", shapes, arrows },
    steps: [{ at: 0, show: [...shapes.filter((s) => s.kind !== "group").map((s) => s.id), ...arrows.map((a) => `${a.from}->${a.to}`), ...extraShow], describe: "all shown" }],
  };
  return spec;
}
// What validation + QA would report for this beat: schema failure counts as one problem.
function problems(spec: unknown): string[] {
  const p = Explainer.safeParse(spec);
  if (!p.success) return p.error.issues.map((i) => i.message);
  return runQa(p.data, { beats: [BEAT] }).issues.map((i) => `${i.kind}: ${i.message}`);
}
const sh = (id: string, col: number, row: number, extra: Partial<Sh> = {}): Sh => ({ id, kind: "service", label: id, at: { col, row }, ...extra });
const diagramOf = (spec: any) => spec.beats.find((x: { id: string }) => x.id === BEAT).visual.diagram;
const strategies = (r: { changes: { strategy: string }[] }) => new Set(r.changes.map((c) => c.strategy));

describe("solveLayout strategies: fails before, passes after", { timeout: 240_000 }, () => {
  it("the untouched example needs nothing", () => {
    expect(problems(base)).toEqual([]);
    expect(solveLayout(base).changes).toEqual([]);
  });

  it("1 off-canvas: clamps a shape that runs off the grid", () => {
    const spec = make([sh("a", 22, 0), sh("b", 4, 14, { kind: "database" })], [{ from: "a", to: "b" }]);
    expect(problems(spec).length).toBeGreaterThan(0);
    const r = solveLayout(spec);
    expect(problems(r.spec)).toEqual([]);
    expect(strategies(r)).toContain("off-canvas");
    expect(diagramOf(r.spec).shapes[0].at.col).toBe(21);
    expect(r.unsolved).toEqual([]);
  });

  it("2 shape overlap: the later shape moves to the nearest free cell, same row first, flow direction kept", () => {
    const spec = make([sh("a", 10, 0), sh("b", 11, 0), sh("c", 10, 8)], [{ from: "a", to: "c" }, { from: "b", to: "c" }]);
    expect(problems(spec).length).toBeGreaterThan(0);
    const r = solveLayout(spec);
    expect(problems(r.spec)).toEqual([]);
    const [a, b, c] = diagramOf(r.spec).shapes as Sh[];
    expect(a!.at).toEqual({ col: 10, row: 0 });
    expect(b!.at.row).toBe(0);
    expect(strategies(r)).toContain("shape-overlap");
    expect(c!.at.row).toBeGreaterThan(b!.at.row); // still top-down
  });

  it("3 crowded repeat: widens the copies' box over free columns", () => {
    const spec = make([{ id: "w", kind: "service", label: "worker {i}", at: { col: 8, row: 0 }, size: { cols: 8, rows: 2 }, repeat: { count: "users/capacity*3", max: 6, dir: "row" } }, sh("srv", 10, 10)], [{ from: "w", to: "srv" }]);
    expect(problems(spec).length).toBeGreaterThan(0);
    const r = solveLayout(spec);
    expect(strategies(r)).toContain("crowded");
    expect(diagramOf(r.spec).shapes[0].size.cols).toBeGreaterThan(8);
    // 6 copies are never trimmed; what widening can't fix goes to the model as an instruction.
    expect(diagramOf(r.spec).shapes[0].repeat.max).toBe(6);
    expect(r.unsolved.map((u: { message: string }) => u.message).sort()).toEqual(problems(r.spec).map((p) => p.replace(/^[a-z-]+: /, "")).sort());
  });

  it("3 crowded repeat: lowers max when the box cannot grow", () => {
    const spec = make([{ id: "w", kind: "service", label: "worker {i}", at: { col: 0, row: 0 }, size: { cols: 24, rows: 2 }, repeat: { count: "12", max: 14, dir: "row" } }, sh("srv", 10, 10)], [{ from: "w", to: "srv" }]);
    const r = solveLayout(spec);
    expect(problems(r.spec)).toEqual([]);
    expect(diagramOf(r.spec).shapes[0].repeat.max).toBeLessThan(14);
  });

  // golden-2 (2026-12-01): quorums' 5 replicas were cut to 1 + "+4 more", which destroys a
  // quorum diagram. A small set of copies is the point of the picture: never trimmed.
  it("3 crowded repeat: never trims a set of 8 or fewer copies", () => {
    const spec = make([{ id: "r", kind: "service", label: "replica number {i}", at: { col: 8, row: 4 }, size: { cols: 8, rows: 2 }, repeat: { count: "5", max: 5, dir: "row" } }, sh("a", 0, 4), sh("b", 18, 4)], [{ from: "a", to: "r" }]);
    const r = solveLayout(spec);
    expect(diagramOf(r.spec).shapes[0].repeat.max).toBe(5);
  });

  it("4 label: a label that is drawn under the readable size widens its shape", () => {
    const spec = make([sh("g", 8, 0, { label: "storefront gateway", size: { cols: 4, rows: 2 } }), sh("d", 8, 10, { kind: "database", label: "db" })], [{ from: "g", to: "d" }]);
    expect(problems(spec).some((p) => p.startsWith("unreadable"))).toBe(true);
    const r = solveLayout(spec);
    expect(problems(r.spec)).toEqual([]);
    expect(diagramOf(r.spec).shapes[0].size.cols).toBeGreaterThan(4);
  });

  it("4 label: shortens when the shape cannot widen, else reports the label as unsolved", () => {
    const blockers = [sh("l", 0, 0, { size: { cols: 8, rows: 2 } }), sh("r", 12, 0, { size: { cols: 12, rows: 2 } })];
    const tight = make([{ ...sh("g", 8, 0, { label: "payment service (primary)", size: { cols: 4, rows: 2 } }) }, ...blockers.map((s) => ({ ...s, at: s.id === "l" ? { col: 0, row: 0 } : { col: 12, row: 0 } }))], []);
    const r = solveLayout(tight);
    expect(problems(r.spec)).toEqual([]);
    expect(diagramOf(r.spec).shapes[0].label).not.toContain("(primary)");
    const hopeless = make([sh("g", 8, 0, { label: "extraordinarily-long-unbreakable-name", size: { cols: 4, rows: 2 } }), ...blockers.map((s) => ({ ...s, at: s.id === "l" ? { col: 0, row: 0 } : { col: 12, row: 0 } }))], []);
    const h = solveLayout(hopeless);
    expect(h.unsolved.some((u) => /^label too long: .*, max \d+ chars/.test(u.message))).toBe(true);
  });

  it("5 line through text: nudges the shape whose label is crossed off the arrow", () => {
    const spec = make([{ id: "t", kind: "service", label: "thread {i}", at: { col: 0, row: 0 }, size: { cols: 24, rows: 2 }, repeat: { count: "readers", max: 12, dir: "row", pool: "threads x{n}" } }, sh("srv", 10, 11)], [{ from: "t-pool", to: "srv" }]);
    spec.vars.readers = 3;
    expect(problems(spec).length).toBeGreaterThan(0);
    const r = solveLayout(spec);
    expect(problems(r.spec)).toEqual([]);
    expect(strategies(r)).toContain("line-through-text");
  });

  it("6 arrow clutter: reorders a row so arrows stop crossing", () => {
    const top = ["a", "b", "c", "d", "e"].map((id, i) => sh(id, i * 4, 0, { kind: "client", label: id }));
    const bot = ["v", "w", "x", "y", "z"].map((id, i) => sh(id, i * 4, 10, { kind: "client", label: id }));
    const arrows = top.map((t, i) => ({ from: t.id, to: bot[4 - i]!.id }));
    const spec = make([...top, ...bot], arrows);
    expect(problems(spec).some((p) => p.startsWith("arrow-clutter"))).toBe(true);
    const r = solveLayout(spec);
    expect(problems(r.spec)).toEqual([]);
    expect(strategies(r)).toContain("arrow-clutter");
  });

  it("6 arrow clutter: more than 8 arrows is reported with the pool suggestion", () => {
    const top = ["a", "b", "c"].map((id, i) => sh(id, i * 6, 0, { kind: "client" }));
    const bot = ["x", "y", "z"].map((id, i) => sh(id, i * 6, 10, { kind: "client" }));
    const arrows = top.flatMap((t) => bot.map((b) => ({ from: t.id, to: b.id }))).concat([{ from: "a", to: "b" }]);
    const r = solveLayout(make([...top, ...bot], arrows));
    expect(r.unsolved.some((u) => /pool/.test(u.message))).toBe(true);
  });
});

describe("solveLayout properties", { timeout: 240_000 }, () => {
  const messy = () => make([sh("a", 10, 0), sh("b", 11, 0), sh("c", 22, 14), sh("d", 8, 6, { label: "storefront gateway", size: { cols: 4, rows: 2 } })], [{ from: "a", to: "d" }, { from: "b", to: "d" }, { from: "d", to: "c" }]);

  it("is deterministic", () => {
    expect(JSON.stringify(solveLayout(messy()))).toBe(JSON.stringify(solveLayout(messy())));
  });

  it("is idempotent: a solved spec comes back unchanged", () => {
    const once = solveLayout(messy());
    const twice = solveLayout(once.spec);
    expect(twice.changes).toEqual([]);
    expect(twice.spec).toEqual(once.spec);
  });

  it("keeps arrow directions (a top-down flow stays top-down)", () => {
    const r = solveLayout(messy());
    const s = Object.fromEntries((diagramOf(r.spec).shapes as Sh[]).map((x) => [x.id, x.at.row]));
    expect(s.a).toBeLessThan(s.d!);
    expect(s.b).toBeLessThan(s.d!);
    expect(s.d).toBeLessThan(s.c!);
  });

  it("passes QA in every scenario and level of the example", () => {
    const spec = make([sh("a", 10, 0), sh("b", 11, 0)], [], [], true);
    spec.scenarios.push({ id: "big", domain: "gaming", label: "big", vars: {}, words: {} });
    const r = solveLayout(spec);
    expect(runQa(Explainer.parse(r.spec), { beats: [BEAT] }).issues).toEqual([]);
  });

  it("logs a reason for every change and never exceeds the move bound", () => {
    const r = solveLayout(messy());
    expect(r.changes.length).toBeGreaterThan(0);
    for (const c of r.changes) expect(c.reason.length).toBeGreaterThan(10);
    expect(r.changes.length).toBeLessThanOrEqual(50 + 20);
  });
});
