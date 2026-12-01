import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Node } from "./display";
import { diagramState, flowDots, frame } from "./frame";
import { personalize } from "./personalize";
import { flowPairs, hopArrow } from "./pool";
import type { Beat } from "./spec";
import { Explainer, Learner } from "./spec";
import { estimateTiming } from "./timing";

type D = Extract<Beat["visual"], { kind: "diagram" }>;
const NARRATION = Array.from({ length: 40 }, (_x, i) => `w${i}`).join(" ");

function build(shapes: unknown[], arrows: unknown[], steps: unknown[], vars: Record<string, number> = { n: 3, m: 4 }) {
  const spec = Explainer.parse({
    version: 2, concept: "x", title: "x", family: "system-design",
    slots: [{ id: "project", kind: "project", default: "app" }],
    vars, derived: {}, scenarios: [{ id: "g", domain: "general", label: "g", vars: {}, words: {} }],
    beats: [{ id: "b", priority: 1, narration: NARRATION, describe: "d", visual: { kind: "diagram", diagram: { title: "t", shapes, arrows }, steps } }],
    sources: [],
  });
  const res = personalize(spec, Learner.parse({ level: "core" }));
  const timing = estimateTiming(res);
  const bt = timing.beats[0]!;
  const v = res.beats[0]!.visual as D;
  return { spec, res, timing, bt, v, at: (w: number) => bt.words[w]!.start + 0.01 };
}

const poolShapes = [
  { id: "users", kind: "client", label: "clients", at: { col: 11, row: 0 } },
  { id: "gw", kind: "service", label: "gw {i}", at: { col: 3, row: 6 }, size: { cols: 18, rows: 2 }, repeat: { count: "n", max: 6, pool: true } },
  { id: "s", kind: "service", label: "svc {i}", at: { col: 0, row: 12 }, size: { cols: 24, rows: 2 }, repeat: { count: "m", max: 8 } },
];
const poolArrows = [{ from: "users", to: "gw-pool" }, { from: "gw-pool", to: "s" }];
const poolSteps = [
  { at: 0, show: ["users", "gw", "s", "users->gw-pool", "gw-pool->s"], flows: [{ id: "req", path: ["users", "gw", "s1"], pick: "round-robin", targets: ["s"], rate: "8" }], describe: "d" },
  { at: 10, state: [{ id: "gw2", state: "dead" }], cross: ["gw2"], describe: "d" },
];

describe("pools", () => {
  const p = build(poolShapes, poolArrows, poolSteps);

  it("draws a labelled frame around the copies and attaches arrows to it, not to each member", () => {
    const g = p.v.diagram.shapes.find((s) => s.id === "gw-pool")!;
    expect(g.kind).toBe("group");
    expect(g.members).toEqual(["gw1", "gw2", "gw3"]);
    expect(g.label).toBe("gw ×3".replace("gw", "gw"));
    expect(p.v.diagram.arrows.map((a) => `${a.from}->${a.to}`)).toEqual(["users->gw-pool", "gw-pool->s1", "gw-pool->s2", "gw-pool->s3", "gw-pool->s4"]);
    expect(p.v.steps[0]!.show).toContain("gw-pool"); // the frame shows with its first copy
  });

  it("accepts a group the author placed (repeat.in)", () => {
    const shapes = [
      { id: "frame", kind: "group", label: "pool ×{n}", at: { col: 2, row: 5 }, size: { cols: 20, rows: 4 } },
      { ...poolShapes[1], repeat: { count: "n", max: 6, in: "frame" } },
    ];
    const q = build(shapes, [], [{ at: 0, show: ["frame", "gw"], describe: "d" }]);
    const g = q.v.diagram.shapes.find((s) => s.id === "frame")!;
    expect(g.members).toEqual(["gw1", "gw2", "gw3"]);
    expect(g.label).toBe("pool ×3");
  });

  it("sends dots only through live members after one dies, and still reaches every service", () => {
    const st = diagramState(p.v, p.bt, p.bt.start + p.bt.duration);
    const f = st.flows[0]!;
    const dots = flowDots(p.v, p.bt, f, f.start, f.end);
    const death = p.bt.words[10]!.start;
    const before = dots.filter((d) => d.spawn < death - 1.5);
    const after = dots.filter((d) => d.spawn >= death);
    expect(new Set(before.map((d) => d.hops[1]))).toEqual(new Set(["gw1", "gw2", "gw3"]));
    expect(after.length).toBeGreaterThan(8);
    expect(after.some((d) => d.hops.includes("gw2"))).toBe(false);
    expect(new Set(after.map((d) => d.hops[1]))).toEqual(new Set(["gw1", "gw3"]));
    expect(new Set(after.map((d) => d.hops.at(-1)))).toEqual(new Set(["s1", "s2", "s3", "s4"]));
    for (const d of dots) for (let i = 0; i + 1 < d.hops.length; i++) expect(hopArrow(p.v.diagram.shapes, p.v.diagram.arrows, d.hops[i]!, d.hops[i + 1]!, false), d.hops.join(">")).toBeDefined();
  });

  it("keeps dots flowing through the pool after a member dies", () => {
    const circles = (t: number) => dots(frame(p.res, p.timing, t).nodes);
    expect(circles(p.at(8))).toBeGreaterThan(0);
    expect(circles(p.at(20))).toBeGreaterThan(0);
  });
});

function* walk(ns: Node[]): Generator<Node> {
  for (const n of ns) {
    yield n;
    if (n.t === "group") yield* walk(n.children);
  }
}
const dashed = (nodes: Node[]) => [...walk(nodes)].filter((n) => n.t === "path" && n.paint.dash !== undefined).length;
const dots = (nodes: Node[]) => [...walk(nodes)].filter((n) => n.t === "circle").length;

describe("a dead shape stops working", () => {
  const shapes = [
    { id: "a", kind: "client", label: "a", at: { col: 2, row: 0 } },
    { id: "mid", kind: "service", label: "mid", at: { col: 9, row: 6 } },
    { id: "b", kind: "service", label: "b", at: { col: 16, row: 12 } },
  ];
  const arrows = [{ from: "a", to: "mid" }, { from: "mid", to: "b" }];
  const steps = (kill: object) => [
    { at: 0, show: ["a", "mid", "b", "a->mid", "mid->b"], flows: [{ id: "f", path: ["a", "mid", "b"], rate: "6" }], describe: "d" },
    { at: 12, ...kill, describe: "d" },
  ];

  for (const [name, kill] of [["state dead", { state: [{ id: "mid", state: "dead" }] }], ["cross", { cross: ["mid"] }]] as const) {
    describe(name, () => {
      const q = build(shapes, arrows, steps(kill));
      const death = q.bt.words[12]!.start;
      const f = () => { const st = diagramState(q.v, q.bt, q.bt.start + q.bt.duration); return st.flows[0]!; };

      it("renders every arrow to or from it dashed", () => {
        expect(dashed(frame(q.res, q.timing, q.at(8)).nodes)).toBe(0);
        expect(dashed(frame(q.res, q.timing, q.at(16)).nodes)).toBeGreaterThanOrEqual(2);
      });

      it("spawns no dot through it after it died; a dot already on the hop into it may finish", () => {
        const all = flowDots(q.v, q.bt, f(), f().start, f().end);
        expect(all.filter((d) => d.spawn >= death)).toEqual([]);
        const inflight = all.filter((d) => d.spawn < death && d.spawn + 0.55 > death);
        expect(inflight.length).toBeGreaterThan(0);
        for (const d of inflight) expect(d.hops).toEqual(["a", "mid"]); // finishes a->mid, never leaves mid
        const early = all.filter((d) => d.spawn + 0.55 <= death);
        expect(early.every((d) => d.hops.length === 3)).toBe(true);
      });

      it("draws no dot at all once the last in-flight one is done", () => {
        expect(dots(frame(q.res, q.timing, q.at(25)).nodes)).toBe(0);
      });
    });
  }
});

describe("dots and pings follow visible arrows", () => {
  const shapes = [
    { id: "a", kind: "client", label: "a", at: { col: 2, row: 0 } },
    { id: "b", kind: "service", label: "b", at: { col: 9, row: 6 } },
    { id: "c", kind: "service", label: "c", at: { col: 16, row: 12 } },
  ];
  it("draws no dot for a hop with no arrow, and no ping to an unconnected shape", () => {
    const q = build(shapes, [{ from: "a", to: "b" }], [{ at: 0, show: ["a", "b", "c", "a->b"], flows: [{ id: "f", path: ["a", "b", "c"], rate: "6" }], pulse: [{ from: "a", to: ["c"], every: 1 }], describe: "d" }]);
    for (const w of [6, 10, 15, 20]) expect(dots(frame(q.res, q.timing, q.at(w)).nodes), `word ${w}`).toBe(0);
  });
  it("draws them when the arrows exist (pings may use an arrow in either direction)", () => {
    const q = build(shapes, [{ from: "a", to: "b" }, { from: "b", to: "c" }], [{ at: 0, show: ["a", "b", "c", "a->b", "b->c"], flows: [{ id: "f", path: ["a", "b", "c"], rate: "6" }], describe: "d" }, { at: 30, pulse: [{ from: "c", to: ["b"], every: 1 }], describe: "d" }]);
    expect(dots(frame(q.res, q.timing, q.at(10)).nodes)).toBeGreaterThan(0);
    expect(dots(frame(q.res, q.timing, q.at(32)).nodes)).toBeGreaterThan(0);
  });
  it("does not draw a dot on an arrow that is not shown yet", () => {
    const q = build(shapes, [{ from: "a", to: "b" }, { from: "b", to: "c" }], [{ at: 0, show: ["a", "b", "c", "a->b"], flows: [{ id: "f", path: ["a", "b", "c"], rate: "6" }], describe: "d" }]);
    expect(dots(frame(q.res, q.timing, q.at(10)).nodes)).toBe(0);
  });
  it("flowPairs lists every hop a flow can take", () => {
    expect(flowPairs({ path: ["c", "lb", "s1"], from: ["c1", "c2"], pick: "round-robin", targets: ["s1", "s2"] })).toEqual([["c1", "lb"], ["lb", "s1"], ["lb", "s2"], ["c2", "lb"]]);
  });
});

describe("validate.ts", () => {
  it("reports a flow hop with no arrow, with an actionable message", () => {
    const q = build(
      [{ id: "a", kind: "client", label: "a", at: { col: 2, row: 0 } }, { id: "b", kind: "service", label: "b", at: { col: 9, row: 6 } }, { id: "c", kind: "service", label: "c", at: { col: 16, row: 12 } }],
      [{ from: "a", to: "b" }],
      [{ at: 0, show: ["a", "b", "c", "a->b"], flows: [{ id: "f", path: ["a", "b", "c"], rate: "6" }], describe: "d" }],
    );
    const f = join(mkdtempSync(join(tmpdir(), "val-")), "s.json");
    writeFileSync(f, JSON.stringify(q.spec));
    const out = JSON.parse(execFileSync("npx", ["tsx", "scripts/validate.ts", f], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!);
    expect(out.issues.map((i: { message: string }) => i.message).join("\n")).toMatch(/flow f: hop b -> c has no arrow b->c/);
  });
});

describe("qa.ts arrow clutter", () => {
  const run = (spec: unknown, name: string) => {
    const f = join(mkdtempSync(join(tmpdir(), "qa-pool-")), `${name}.json`);
    writeFileSync(f, JSON.stringify(spec));
    return JSON.parse(execFileSync("npx", ["tsx", "scripts/qa.ts", f], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!) as { issues: { kind: string; message: string }[] };
  };
  it("flags a full mesh and says to draw a pool; passes the pool form", () => {
    const mesh = build(
      [
        { id: "app", kind: "client", label: "app {i}", at: { col: 3, row: 0 }, size: { cols: 18, rows: 2 }, repeat: { count: "n", max: 6 } },
        { id: "g", kind: "service", label: "gw {i}", at: { col: 3, row: 6 }, size: { cols: 18, rows: 2 }, repeat: { count: "n", max: 6 } },
        { id: "s", kind: "service", label: "svc {i}", at: { col: 0, row: 12 }, size: { cols: 24, rows: 2 }, repeat: { count: "m", max: 8 } },
      ],
      [{ from: "app", to: "g" }, { from: "g", to: "s" }],
      [{ at: 0, show: ["app", "g", "s", "app->g", "g->s"], describe: "d" }],
    );
    const r = run(mesh.spec, "mesh");
    const hit = r.issues.find((i) => i.kind === "arrow-clutter");
    expect(hit?.message).toMatch(/as a pool \(group/);
    expect(hit?.message).toMatch(/connect the pool, not each member/);
    const pooled = run(build(poolShapes, poolArrows, [{ at: 0, show: ["users", "gw", "s", "users->gw-pool", "gw-pool->s"], describe: "d" }]).spec, "pool");
    expect(pooled.issues.filter((i) => i.kind === "arrow-clutter")).toEqual([]);
  });
});

// golden-1 (2026-12-01): two drafts failed validation on hops the engine can draw.
describe("hops the draft model writes naturally", () => {
  const issuesOf = (spec: unknown): string => {
    const f = join(mkdtempSync(join(tmpdir(), "val-hop-")), "s.json");
    writeFileSync(f, JSON.stringify(spec));
    const out = JSON.parse(execFileSync("npx", ["tsx", "scripts/validate.ts", f], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!);
    return out.issues.map((i: { message: string }) => i.message).join("\n");
  };

  it("lets a flow go to a pool and then to one of its members, with no pool->member arrow", () => {
    const steps = [{ at: 0, show: ["users", "gw", "s", "users->gw-pool", "gw-pool->s"], flows: [{ id: "k", path: ["users", "gw-pool", "gw1"], pick: "round-robin", targets: ["gw"], rate: "8" }], describe: "d" }];
    const q = build(poolShapes, poolArrows, steps);
    expect(issuesOf(q.spec)).not.toMatch(/hop gw-pool -> gw\d/);
    expect(dots(frame(q.res, q.timing, q.at(10)).nodes)).toBeGreaterThan(0);
  });

  it("lets a response flow ride its arrow backwards", () => {
    const shapes = [{ id: "c", kind: "client", label: "c", at: { col: 2, row: 0 } }, { id: "gw", kind: "service", label: "gw", at: { col: 9, row: 8 } }];
    const steps = [{ at: 0, show: ["c", "gw", "c->gw"], flows: [{ id: "resp", path: ["gw", "c"], rate: "6" }], describe: "d" }];
    const q = build(shapes, [{ from: "c", to: "gw" }], steps);
    expect(issuesOf(q.spec)).not.toMatch(/flow resp: hop gw -> c has no arrow/);
    expect(dots(frame(q.res, q.timing, q.at(10)).nodes)).toBeGreaterThan(0);
  });
});
