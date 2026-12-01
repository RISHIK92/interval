import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { frame } from "./frame";
import { diagramBox, shapeBox } from "./layout";
import { personalize } from "./personalize";
import { expandDiagram, repeatPlan } from "./repeat";
import { Explainer, Learner, type Beat } from "./spec";
import { estimateTiming } from "./timing";

const example = JSON.parse(readFileSync(new URL("../../../video/examples/load-balancer.json", import.meta.url), "utf8"));
const lb = Explainer.parse(example);
const learner = (domain: string) => Learner.parse({ level: "core", domain });
type D = Extract<Beat["visual"], { kind: "diagram" }>;
const diagramOf = (domain: string, beat = "load-balancer") => personalize(lb, learner(domain)).beats.find((b) => b.id === beat)!.visual as D;
const copyIds = (v: D) => v.diagram.shapes.filter((s) => /^s\d+$/.test(s.id)).map((s) => s.id);

// A small spec to drive counts and overflow directly.
const mini = (count: string, max: number, vars: Record<string, number>, steps: D["steps"] = [{ at: 0, show: ["lb", "s", "lb->s"], describe: "d" }]): Explainer =>
  Explainer.parse({
    version: 2,
    concept: "x",
    title: "x",
    family: "system-design",
    slots: [{ id: "project", kind: "project", default: "app" }],
    vars,
    derived: {},
    scenarios: [{ id: "g", domain: "general", label: "g", vars: {}, words: {} }],
    beats: [
      {
        id: "b",
        priority: 1,
        narration: "one two three four five six seven eight",
        describe: "d",
        visual: {
          kind: "diagram",
          diagram: {
            title: "t",
            shapes: [
              { id: "lb", kind: "service", label: "lb", at: { col: 9, row: 2 }, size: { cols: 6, rows: 2 } },
              { id: "s", kind: "service", label: "server {i}", at: { col: 0, row: 10 }, size: { cols: 24, rows: 2 }, repeat: { count, max } },
            ],
            arrows: [{ from: "lb", to: "s" }],
          },
          steps,
        },
      },
    ],
    sources: [],
  });
const mv = (e: Explainer) => personalize(e, learner("general")).beats[0]!.visual as D;

describe("repeated shapes: counts per scenario", () => {
  it("draws the server count the maths gives in every scenario", () => {
    // users/capacity rounded up + 1 spare: general 6, ecommerce 9, gaming 9, fintech 4
    expect(copyIds(diagramOf("general"))).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(copyIds(diagramOf("ecommerce"))).toHaveLength(9);
    expect(copyIds(diagramOf("gaming"))).toHaveLength(9);
    expect(copyIds(diagramOf("fintech"))).toEqual(["s1", "s2", "s3", "s4"]);
  });

  it("labels each copy with its index and leaves no repeat behind", () => {
    const v = diagramOf("fintech");
    expect(v.diagram.shapes.filter((s) => /^s\d+$/.test(s.id)).map((s) => s.label)).toEqual(["server 1", "server 2", "server 3", "server 4"]);
    expect(JSON.stringify(v)).not.toContain('"repeat"');
  });

  it("rounds the count and treats zero or negative as no copies", () => {
    expect(copyIds(mv(mini("n/2", 8, { n: 7 })))).toHaveLength(4);
    expect(copyIds(mv(mini("n", 8, { n: 0 })))).toEqual([]);
  });
});

describe("repeated shapes: ids, arrows and steps expand", () => {
  it("expands arrows, show lists and flow targets from the group id", () => {
    const v = diagramOf("fintech");
    expect(v.diagram.arrows.filter((a) => a.from === "lb").map((a) => a.to)).toEqual(["s-pool"]); // load-balancer.json connects the pool, not each server
    expect(v.diagram.shapes.find((s) => s.id === "s-pool")).toMatchObject({ kind: "group", label: "servers \u00d74", members: ["s1", "s2", "s3", "s4"] });
    const first = v.steps[0]!;
    expect(first.show).toEqual(expect.arrayContaining(["s1", "s4", "s-pool", "lb->s-pool"]));
    expect(first.show).not.toContain("s");
    const flow = v.steps.flatMap((s) => s.flows ?? [])[0]!;
    expect(flow.targets).toEqual(["s1", "s2", "s3", "s4"]);
  });

  it("a single copy can be named, and is dropped where this scenario does not draw it", () => {
    const e = mini("n", 12, { n: 4 }, [
      { at: 0, show: ["lb", "s", "lb->s"], describe: "d" },
      { at: 2, state: [{ id: "s", state: "ok" }, { id: "s3", state: "dead" }, { id: "s9", state: "dead" }], cross: ["s3", "s9"], describe: "d" },
    ]);
    const st = mv(e).steps[1]!;
    expect(st.state).toEqual([
      { id: "s1", state: "ok" },
      { id: "s2", state: "ok" },
      { id: "s3", state: "dead" }, // the single-copy entry overrides the group's
      { id: "s4", state: "ok" },
    ]);
    expect(st.cross).toEqual(["s3"]);
  });

  it("gives one arrow label per group, on the first copy", () => {
    const e = mini("n", 12, { n: 3 });
    e.beats[0]!.visual = { ...(e.beats[0]!.visual as D), diagram: { ...(e.beats[0]!.visual as D).diagram, arrows: [{ from: "lb", to: "s", label: "route", style: "solid" }] } };
    expect(mv(e).diagram.arrows.map((a) => a.label)).toEqual(["route", undefined, undefined]);
  });
});

describe("repeated shapes: overflow", () => {
  it("above max draws max-1 copies and a '+k more' marker", () => {
    expect(repeatPlan(15, 12)).toEqual({ drawn: 11, more: 4 });
    expect(repeatPlan(12, 12)).toEqual({ drawn: 12, more: 0 });
    const v = mv(mini("n", 6, { n: 9 }));
    expect(copyIds(v)).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    const more = v.diagram.shapes.find((s) => s.id === "s-more")!;
    expect(more.label).toBe("+4 more");
    expect(v.steps[0]!.show).toContain("s-more");
    expect(v.diagram.arrows.some((a) => a.to === "s-more")).toBe(false); // no arrow to the marker
  });

  it("copies and the marker share the span evenly, inside the box and apart", () => {
    const v = mv(mini("n", 6, { n: 9 }));
    const slots = v.diagram.shapes.filter((s) => s.id.startsWith("s"));
    expect(slots).toHaveLength(6);
    slots.forEach((s, i) => {
      expect(s.at.col).toBeGreaterThanOrEqual(0);
      expect(s.at.col + s.size!.cols).toBeLessThanOrEqual(24 + 1e-6);
      const n = slots[i + 1];
      if (n) expect(s.at.col + s.size!.cols).toBeLessThan(n.at.col);
    });
  });

  it("shrinks copies to fit a crowded box", () => {
    const wide = mv(mini("n", 12, { n: 3 })).diagram.shapes.find((s) => s.id === "s1")!;
    const narrow = mv(mini("n", 12, { n: 12 })).diagram.shapes.find((s) => s.id === "s1")!;
    expect(wide.size!.cols).toBe(3);
    expect(narrow.size!.cols).toBeLessThan(wide.size!.cols);
  });
});

describe("repeated shapes: schema", () => {
  const bad = (patch: (d: any) => void) => {
    const e = structuredClone(example);
    patch(e.beats.find((b: any) => b.id === "load-balancer").visual.diagram);
    return Explainer.safeParse(e);
  };
  it("accepts the example", () => expect(Explainer.safeParse(example).success).toBe(true));
  it("needs a size box", () => expect(bad((d) => delete d.shapes.find((s: any) => s.id === "s").size).success).toBe(false));
  it("rejects arrows to a copy past max", () => expect(bad((d) => d.arrows.push({ from: "c1", to: "s13" })).success).toBe(false));
  it("checks the template box for collisions", () => expect(bad((d) => (d.shapes.find((s: any) => s.id === "s").at = { col: 0, row: 6 })).success).toBe(false));
  it("rejects count in Expr form that is empty", () => expect(bad((d) => (d.shapes.find((s: any) => s.id === "s").repeat.count = "")).success).toBe(false));
});

describe("repeated shapes: frames", () => {
  const resolved = personalize(lb, learner("ecommerce"));
  const timing = estimateTiming(resolved);
  const bt = timing.beats.find((b) => b.id === "load-balancer")!;

  it("is deterministic and keeps every copy inside the diagram box", () => {
    const area = diagramBox(1080, 1920);
    const v = resolved.beats.find((b) => b.id === "load-balancer")!.visual as D;
    for (const s of v.diagram.shapes) {
      const b = shapeBox(area, s);
      expect(b.x).toBeGreaterThanOrEqual(area.x - 1e-6);
      expect(b.x + b.w).toBeLessThanOrEqual(area.x + area.w + 1e-6);
    }
    for (let t = bt.start; t < bt.start + bt.duration; t += 0.7) expect(frame(resolved, timing, t)).toStrictEqual(frame(resolved, timing, t));
  });

  it("draws one label per copy once shown", () => {
    const list = frame(resolved, timing, bt.start + bt.duration * 0.9);
    const texts: string[] = [];
    const walk = (ns: any[]) => ns.forEach((n) => (n.t === "group" ? walk(n.children) : n.t === "text" && texts.push(n.text)));
    walk(list.nodes);
    for (let i = 1; i <= 9; i++) expect(texts).toContain(`server ${i}`);
    expect(texts).not.toContain("server 10");
  });

  it("expandDiagram leaves specs without repeat untouched", () => {
    const v = diagramOf("general", "one-server") as D;
    expect(expandDiagram(v, {})).toBe(v);
  });
});
