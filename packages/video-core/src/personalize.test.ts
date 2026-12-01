import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { personalize } from "./personalize";
import { estimateTiming } from "./timing";
import { Explainer, Learner, type Beat } from "./spec";

const learner = (o: Record<string, unknown> = {}) => Learner.parse({ level: "core", ...o });

const beat = (id: string, o: Partial<Beat> = {}): Beat => ({
  id,
  priority: 1,
  levels: ["intro", "core", "deep"],
  narration: "one two three four five six seven eight nine ten",
  visual: { kind: "checklist", items: [{ text: "item", at: 0 }] },
  describe: "d",
  ...o,
});

const spec = (beats: Beat[], o: Partial<Explainer> = {}): Explainer => ({
  version: 2,
  concept: "load-balancing",
  title: "Load balancing for {project}",
  family: "system-design",
  slots: [
    { id: "lb", kind: "tech", default: "HAProxy", options: ["nginx", "envoy"] },
    { id: "project", kind: "project", default: "your app" },
  ],
  vars: { users: 1000, cap: 300 },
  derived: { servers: "ceil(users / cap)", load: "users / servers" },
  scenarios: [
    { id: "gen", domain: "general", label: "General", vars: {}, words: { thing: "request" } },
    { id: "shop", domain: "ecommerce", label: "Shop", vars: { users: 50000 }, words: { thing: "order" } },
  ],
  beats,
  sources: [],
  ...o,
});

describe("scenario and vars", () => {
  it("picks scenario by domain, else first; vars override; derived in dependency order", () => {
    const s = spec([beat("a", { narration: "{=servers} servers for {=users|int} {w:thing}s at {=load|1dp}" })], {
      derived: { load: "users / servers", servers: "ceil(users / cap)" }, // out of order
    });
    const shop = personalize(s, learner({ domain: "ecommerce" }));
    expect(shop.scenario).toBe("shop");
    expect(shop.beats[0]!.narration).toBe("167 servers for 50,000 orders at 299.4");
    const gen = personalize(s, learner({ domain: "gaming" }));
    expect(gen.scenario).toBe("gen");
    expect(gen.beats[0]!.narration).toBe("4 servers for 1,000 requests at 250.0");
  });
  it("detects derived cycles and unknown variables", () => {
    expect(() => personalize(spec([beat("a")], { derived: { a: "b + 1", b: "a + 1" } }), learner())).toThrow(/cycle/);
    expect(() => personalize(spec([beat("a")], { derived: { a: "a * 2" } }), learner())).toThrow(/cycle/);
    expect(() => personalize(spec([beat("a")], { derived: { a: "nope + 1" } }), learner())).toThrow(/unknown variable/);
  });
});

describe("slots", () => {
  const s = spec([beat("a", { narration: "{lb} in front of {project}" })]);
  it("uses first learner tech in options, else default", () => {
    expect(personalize(s, learner({ tech: ["react", "envoy", "nginx"], project: "Shoply" })).beats[0]!.narration).toBe("envoy in front of Shoply");
    expect(personalize(s, learner({ tech: ["react"] })).beats[0]!.narration).toBe("HAProxy in front of your app");
  });
  it("fills the title", () => {
    expect(personalize(s, learner({ project: "Shoply" })).title).toBe("Load balancing for Shoply");
  });
});

describe("levels, recap, emphasis", () => {
  it("keeps beats matching level", () => {
    const s = spec([beat("a"), beat("b", { levels: ["deep"] }), beat("c", { levels: ["intro", "core"] })]);
    expect(personalize(s, learner()).beats.map((b) => b.id)).toEqual(["a", "c"]);
    expect(personalize(s, learner({ level: "deep" })).beats.map((b) => b.id)).toEqual(["a", "b"]);
  });
  it("mastered teaches becomes recap, or is dropped without recap", () => {
    const s = spec([
      beat("a", { teaches: "hashing", recap: "Hashing maps keys to {lb}." }),
      beat("b", { teaches: "hashing" }),
      beat("c", { teaches: "other" }),
    ]);
    const r = personalize(s, learner({ mastered: ["hashing"] }));
    expect(r.beats.map((b) => [b.id, b.mode])).toEqual([["a", "recap"], ["c", "full"]]);
    expect(r.beats[0]!.narration).toBe("Hashing maps keys to HAProxy.");
    expect(r.beats[0]!.words).toHaveLength(5);
  });
  it("emphasis slows and appends extra", () => {
    const s = spec([beat("a", { emphasisFor: ["q-hot"], extra: "Extra for {w:thing}." }), beat("b", { emphasisFor: ["zzz"], extra: "no" })]);
    const r = personalize(s, learner({ missed: ["q-hot"] }));
    expect(r.beats[0]!.slow).toBe(true);
    expect(r.beats[0]!.narration.endsWith("Extra for request.")).toBe(true);
    expect(r.beats[0]!.words.at(-1)).toBe("request.");
    expect(r.beats[1]!.slow).toBe(false);
    expect(r.beats[1]!.narration).not.toContain("no");
  });
});

describe("callbacks", () => {
  const hookBeat = beat("hook", { visual: { kind: "hook", lines: [{ text: "Hi {w:thing}", at: 0, size: "l", color: "ink", font: "sans" }] } });
  it("inserts 'Last time' after the hook", () => {
    const r = personalize(spec([hookBeat, beat("a")]), learner({ previous: "caching" }));
    expect(r.beats.map((b) => b.id)).toEqual(["hook", "last-time", "a"]);
    expect(r.beats[1]!.mode).toBe("callback");
    expect(r.beats[1]!.narration).toBe("Last time: caching");
    expect(r.beats[1]!.visual.kind).toBe("cards");
  });
  it("prepends a due card to cards beats, or inserts a callback beat otherwise", () => {
    const cards = beat("c", {
      teaches: "hashing",
      visual: { kind: "cards", cards: [{ title: "T", body: "B", color: "data", at: 0 }] },
    });
    const plain = beat("p", { teaches: "queues" });
    const r = personalize(spec([cards, plain]), learner({ due: ["hashing", "queues"] }));
    expect(r.beats.map((b) => b.id)).toEqual(["c", "review-p", "p"]);
    const v = r.beats[0]!.visual;
    expect(v.kind === "cards" && v.cards.map((c) => c.title)).toEqual(["Review", "T"]);
    expect(r.beats[1]!.mode).toBe("callback");
  });
  it("appends 'Next up' to a last checklist, else adds a small beat", () => {
    const r = personalize(spec([beat("a")]), learner({ next: "sharding" }));
    expect(r.beats).toHaveLength(1);
    const v = r.beats[0]!.visual;
    expect(v.kind === "checklist" && v.items.at(-1)).toEqual({ text: "Next up: sharding", at: 10 });
    expect(r.beats[0]!.words.at(-1)).toBe("sharding.");
    const r2 = personalize(spec([hookBeat]), learner({ next: "sharding" }));
    expect(r2.beats.map((b) => b.id)).toEqual(["hook", "next-up"]);
  });
  it("does not template learner text", () => {
    const r = personalize(spec([hookBeat]), learner({ previous: "{nope}" }));
    expect(r.beats[1]!.narration).toBe("Last time: {nope}");
  });
});

describe("filling visuals", () => {
  it("fills every Text and Expr field", () => {
    const diagram = {
      kind: "diagram",
      diagram: { title: "t", shapes: [{ id: "a", kind: "service", label: "{lb}", at: { col: 0, row: 0 } }], arrows: [] },
      steps: [
        {
          at: 0,
          describe: "{lb} fans {=users|k}",
          label: [{ id: "lb1", text: "{lb} x{=servers}", color: "muted" }],
          meter: [{ id: "m", value: "min(1, users / (cap * servers))" }],
          flows: [{ id: "f", path: ["a", "b"], rate: "servers * 2", color: "data" }],
          show: ["a"],
        },
      ],
    } as unknown as Beat["visual"];
    const s = spec([
      beat("d", { visual: diagram, header: { tag: "{lb}", title: "About {project}" }, describe: "{=users|int}" }),
      beat("m", { visual: { kind: "math", lines: [{ text: "{=users|int}", at: 0, size: "l", color: "ink", font: "mono" }], callout: { text: "{w:thing}", at: 0, color: "family" } } }),
      beat("p", { visual: { kind: "predict", question: "Which {lb}?", options: ["{lb}", "b"], answer: 0, explain: "{=servers}", concept: "c" } }),
      beat("g", { visual: { kind: "geometry", scene: "Ring", params: { label: "{lb}", n: 4 } } }),
      beat("k", { visual: { kind: "cards", cards: [{ title: "{lb}", body: "{=users|k}", color: "data", at: 0 }], footer: [{ text: "{project}", at: 0, size: "s", color: "muted", font: "sans" }] } }),
    ]);
    const r = personalize(s, learner({ tech: ["nginx"], project: "Shoply" }));
    const step = (r.beats[0]!.visual as any).steps[0];
    expect(step.describe).toBe("nginx fans 1k");
    expect(step.label[0].text).toBe("nginx x4");
    expect(step.meter[0].value).toBe("0.833333");
    expect(step.flows[0].rate).toBe("8");
    expect(r.beats[0]!.header).toEqual({ tag: "nginx", title: "About Shoply" });
    expect(r.beats[0]!.describe).toBe("1,000");
    const m = r.beats[1]!.visual as any;
    expect(m.lines[0].text).toBe("1,000");
    expect(m.callout.text).toBe("request");
    const p = r.beats[2]!.visual as any;
    expect([p.question, p.options[0], p.explain]).toEqual(["Which nginx?", "nginx", "4"]);
    expect((r.beats[3]!.visual as any).params).toEqual({ label: "nginx", n: 4 });
    const k = r.beats[4]!.visual as any;
    expect([k.cards[0].title, k.cards[0].body, k.footer[0].text]).toEqual(["nginx", "1k", "Shoply"]);
  });
});

describe("words and display", () => {
  it("splits narration on whitespace and carries display settings", () => {
    const r = personalize(spec([beat("a", { narration: "  hello   big\nworld " })]), learner({ theme: "dark", reducedMotion: true, language: "fr" }));
    expect(r.beats[0]!.words).toEqual(["hello", "big", "world"]);
    expect([r.theme, r.reducedMotion, r.language]).toEqual(["dark", true, "fr"]);
  });
});

describe("budget", () => {
  const long = "w ".repeat(27).trim(); // 10s each
  const bs = [
    beat("p1", { priority: 1, narration: long }),
    beat("a2", { priority: 2, narration: long }),
    beat("b2", { priority: 2, narration: long }),
    beat("c3", { priority: 3, narration: long }),
    beat("d3", { priority: 3, narration: long }),
  ];
  it("keeps everything when it fits", () => {
    expect(personalize(spec(bs), learner({ budgetSeconds: 600 })).beats).toHaveLength(5);
  });
  it("drops lowest priority first, latest first among equals, never priority 1", () => {
    // 5 beats = 51s. 40s -> drop d3; 30s -> also c3; 25s -> b2 then a2 not needed? 3 beats=30.5, 2 beats=20.25
    expect(personalize(spec(bs), learner({ budgetSeconds: 45 })).beats.map((b) => b.id)).toEqual(["p1", "a2", "b2", "c3"]);
    expect(personalize(spec(bs), learner({ budgetSeconds: 31 })).beats.map((b) => b.id)).toEqual(["p1", "a2", "b2"]);
    const r = personalize(spec(bs), learner({ budgetSeconds: 21 }));
    expect(r.beats.map((b) => b.id)).toEqual(["p1", "a2"]);
    expect(estimateTiming(r).total).toBeLessThanOrEqual(21);
  });
  it("never drops priority 1 even if over budget", () => {
    const r = personalize(spec([beat("x", { narration: long }), beat("y", { narration: long })]), learner({ budgetSeconds: 15 }));
    expect(r.beats.map((b) => b.id)).toEqual(["x", "y"]);
  });
});

describe("diagram labels", () => {
  const dv = (label: string): Beat["visual"] =>
    ({
      kind: "diagram",
      diagram: {
        title: "t",
        shapes: [
          { id: "a", kind: "service", label, at: { col: 0, row: 0 } },
          { id: "b", kind: "service", label: "wide {lb}", at: { col: 4, row: 0 }, size: { cols: 6, rows: 2 } },
        ],
        arrows: [{ from: "a", to: "b", label: "via {lb}" }],
      },
      steps: [{ at: 0, describe: "d" }],
    }) as unknown as Beat["visual"];
  it("fills shape and arrow labels", () => {
    const r = personalize(spec([beat("d", { visual: dv("{lb}") })]), learner({ tech: ["envoy"] }));
    const d = (r.beats[0]!.visual as any).diagram;
    expect(d.shapes.map((s: any) => s.label)).toEqual(["envoy", "wide envoy"]);
    expect(d.arrows[0].label).toBe("via envoy");
  });
  it("keeps the default text when the filled label would not fit", () => {
    const s = spec([beat("d", { visual: dv("{lb}") })], {
      slots: [{ id: "lb", kind: "tech", default: "LB", options: ["traefik-enterprise-gateway"] }, { id: "project", kind: "project", default: "app" }],
    });
    const d = (personalize(s, learner({ tech: ["traefik-enterprise-gateway"] })).beats[0]!.visual as any).diagram;
    expect(d.shapes.map((x: any) => x.label)).toEqual(["LB", "wide LB"]);
  });
});

describe("examples", () => {
  for (const name of ["load-balancer", "consistent-hashing"]) {
    const ex = Explainer.parse(JSON.parse(readFileSync(new URL(`../../../video/examples/${name}.json`, import.meta.url), "utf8")));
    it(`${name} personalizes for every scenario, level and tech without throwing`, () => {
      for (const sc of ex.scenarios) {
        for (const level of ["intro", "core", "deep"] as const) {
          const r = personalize(ex, learner({ level, domain: sc.domain, tech: ["nginx"], project: "Shoply", previous: "caching", next: "sharding", missed: ["failover", "health-checks"], budgetSeconds: 120 }));
          expect(r.scenario).toBe(sc.id);
          expect(JSON.stringify(r)).not.toMatch(/\{[=\w]/);
          expect(estimateTiming(r).total).toBeLessThanOrEqual(120.01);
        }
        expect(() => personalize(ex, learner({ domain: sc.domain }))).not.toThrow();
      }
    });
  }
  it("resolves {=servers-1|int} and {=perAfter|k} in load-balancer", () => {
    const ex = Explainer.parse(JSON.parse(readFileSync(new URL("../../../video/examples/load-balancer.json", import.meta.url), "utf8")));
    const r = personalize(ex, learner());
    const b = r.beats.find((x) => x.id === "health-checks")!;
    expect(b.narration).toMatch(/\b5\b/);
    expect(b.narration).not.toContain("{");
  });
});

describe("quiz", () => {
  const item = { stem: "With {=users|int} users, how many {lb} servers?", options: ["{=servers} of them", "One", "Two", "None"], correct: 0, explain: "ceil({=users|int} / {=cap|int}) = {=servers}.", beat: "a", citation: "one two three" };
  const quiz = [item, { ...item, beat: "b" }, { ...item, beat: "c" }, { ...item, beat: "d" }];
  const s = spec([beat("a"), beat("b"), beat("c"), beat("d")], { quiz });

  it("fills stems, options and explanations like narration and leaves the citation out", () => {
    const r = personalize(s, learner({ domain: "ecommerce", tech: ["nginx"] }));
    expect(r.quiz).toHaveLength(4);
    expect(r.quiz![0]).toEqual({ stem: "With 50,000 users, how many nginx servers?", options: ["167 of them", "One", "Two", "None"], correct: 0, explain: "ceil(50,000 / 300) = 167.", beat: "a" });
    expect(JSON.stringify(r.quiz)).not.toContain("citation");
  });
  it("has no quiz when the spec has none", () => {
    expect(personalize(spec([beat("a")]), learner()).quiz).toBeUndefined();
  });
});

describe("quiz schema", () => {
  const base = { stem: "Why?", options: ["a", "b", "c", "d"], correct: 1, explain: "Because.", beat: "a", citation: "x y z" };
  const parse = (quiz: unknown) => Explainer.safeParse({ ...spec([beat("a")]), quiz });
  it("accepts exactly 4 items", () => {
    expect(parse([base, base, base, base]).success).toBe(true);
    expect(parse([base, base, base]).success).toBe(false);
    expect(parse([base, base, base, base, base]).success).toBe(false);
  });
  it("bounds stem (110), options (50, exactly 4), correct (0-3), explain (200)", () => {
    const bad = (o: object) => parse([{ ...base, ...o }, base, base, base]).success;
    expect(bad({ stem: "x".repeat(111) })).toBe(false);
    expect(bad({ stem: "x".repeat(110) })).toBe(true);
    expect(bad({ options: ["a", "b", "c", "x".repeat(51)] })).toBe(false);
    expect(bad({ options: ["a", "b", "c"] })).toBe(false);
    expect(bad({ correct: 4 })).toBe(false);
    expect(bad({ explain: "x".repeat(201) })).toBe(false);
  });
});
