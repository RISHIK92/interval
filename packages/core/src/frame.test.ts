import { describe, expect, it } from "vitest";
import type { Node } from "./display";
import { diagramState, flowDots, frame } from "./frame";
import type { Resolved, ResolvedBeat, Timing } from "./resolved";
import { measure, wrap } from "./text";
import { diagramBox, shapeBox } from "./layout";

const words = (s: string) => s.split(" ");

function beat(id: string, narration: string, visual: ResolvedBeat["visual"], extra: Partial<ResolvedBeat> = {}): ResolvedBeat {
  return { id, priority: 1, levels: ["intro", "core", "deep"], narration, visual, describe: id, mode: "full", slow: false, words: words(narration), ...extra };
}

const archNarration = "Put one load balancer in front and it hands out requests in turn until server two crashes and is pulled";
const diagramVisual: ResolvedBeat["visual"] = {
  kind: "diagram",
  diagram: {
    title: "lb",
    shapes: [
      { id: "users", kind: "client", label: "users", at: { col: 10, row: 0 } },
      { id: "lb", kind: "service", label: "load balancer", at: { col: 9, row: 5 } },
      { id: "s1", kind: "service", label: "s1", at: { col: 1, row: 11 } },
      { id: "s2", kind: "service", label: "s2", at: { col: 10, row: 11 } },
      { id: "s3", kind: "service", label: "s3", at: { col: 19, row: 11 } },
    ],
    arrows: [
      { from: "users", to: "lb", style: "solid" },
      { from: "lb", to: "s1", style: "solid" },
      { from: "lb", to: "s2", style: "solid" },
      { from: "lb", to: "s3", style: "solid" },
    ],
  },
  steps: [
    { at: 0, show: ["users", "lb", "users->lb"], highlight: ["lb"], describe: "users and lb" },
    { at: 4, show: ["s1", "s2", "s3", "lb->s1", "lb->s2", "lb->s3"], meter: [{ id: "s1", value: "0.83" }], label: [{ id: "s1", text: "8.3k", color: "muted" }], describe: "servers" },
    {
      at: 8,
      flows: [{ id: "req", path: ["users", "lb", "s1"], pick: "round-robin", targets: ["s1", "s2", "s3"], rate: "4", color: "data" }],
      pulse: [{ from: "lb", to: ["s1", "s2", "s3"], color: "control", every: 1 }],
      describe: "requests",
    },
    { at: 14, state: [{ id: "s2", state: "dead" }], cross: ["s2"], describe: "crash" },
    { at: 18, hide: ["users->lb"], describe: "hide" },
  ],
};

const R: Resolved = {
  concept: "load-balancing",
  title: "Load balancer",
  family: "system-design",
  scenario: "general",
  theme: "light",
  reducedMotion: false,
  language: "en",
  sources: [],
  beats: [
    beat("hook", "Your app goes viral with 50,000 requests per second", {
      kind: "hook",
      lines: [
        { text: "Your app goes viral.", at: 0, size: "l", color: "ink", font: "sans" },
        { text: "50,000", at: 5, size: "xl", color: "live", font: "sans" },
        { text: "requests per second", at: 6, size: "m", color: "muted", font: "sans" },
      ],
      circle: 1,
    }),
    beat("arch", archNarration, diagramVisual, { header: { tag: "03 · the fix", title: "A load balancer" } }),
    beat("math", "Fifty thousand divided by ten thousand is five servers plus one spare", {
      kind: "math",
      lines: [
        { text: "50k req/s", at: 0, size: "l", color: "ink", font: "sans" },
        { text: "÷ 10k per server", at: 3, size: "l", color: "ink", font: "sans" },
        { text: "= 5 servers → 6 with a spare", at: 7, size: "l", color: "data", font: "sans" },
      ],
      callout: { text: "plan for N + 1", at: 10, color: "family" },
    }, { header: { tag: "02 · the math", title: "How many servers do we need for this?" } }),
    beat("cards", "Round robin least connections and IP hash", {
      kind: "cards",
      cards: [
        { title: "Round robin", body: "take turns: 1 → 2 → 3 → 1", color: "data", at: 0 },
        { title: "Least connections", body: "pick whoever is least busy right now, which takes a little more bookkeeping", color: "go", at: 2 },
        { title: "IP hash", body: "same user → same server", color: "control", at: 4 },
      ],
    }),
    beat("quiz", "Which server gets the next request when server two is dead", {
      kind: "predict",
      question: "Server 2 is dead. Where does request 4 go?",
      options: ["Server 1", "Server 2", "Server 3"],
      answer: 0,
      explain: "Round robin skips the dead server and wraps around.",
      concept: "load-balancing",
    }),
    beat("geo", "Here is a hash ring", { kind: "geometry", scene: "HashRing", params: { nodes: 4 } }),
    beat("done", "One address many servers health checks plan for N plus 1", {
      kind: "checklist",
      items: [
        { text: "one address, many servers", at: 0 },
        { text: "health checks skip dead servers", at: 3 },
        { text: "plan for N + 1", at: 7 },
      ],
    }, { header: { tag: "recap", title: "Load balancer" } }),
    beat("prereq", "Hashing maps keys to buckets", { kind: "hook", lines: [{ text: "x", at: 0, size: "l", color: "ink", font: "sans" }] }, { mode: "recap", recap: "Hashing maps any key to one of N buckets, the same way every time.", header: { tag: "", title: "Hashing" } }),
  ],
};

// Each word takes 0.4s; beats follow each other with a 0.5s tail.
function timingFor(r: Resolved): Timing {
  let t = 0;
  const beats = r.beats.map((b) => {
    const ws = b.words.map((_, i) => ({ start: t + 0.2 + i * 0.4, end: t + 0.55 + i * 0.4 }));
    const duration = 0.2 + b.words.length * 0.4 + 1.5;
    const out = { id: b.id, start: t, duration, words: ws };
    t += duration;
    return out;
  });
  return { total: t, beats };
}
const T = timingFor(R);
const bt = (id: string) => T.beats.find((b) => b.id === id)!;
const wordAt = (id: string, i: number) => bt(id).words[i]!.start + 0.01;

function* walk(ns: Node[]): Generator<Node> {
  for (const n of ns) {
    yield n;
    if (n.t === "group") yield* walk(n.children);
  }
}

describe("frame", () => {
  it("is deterministic", () => {
    for (let t = 0; t < T.total; t += 0.37) expect(frame(R, T, t)).toStrictEqual(frame(R, T, t));
  });

  // Owner, 2026-11-30: dots were drawn over the load balancer's icon and label.
  it("never draws a moving dot over a shape or its label", () => {
    const b = bt("arch");
    const v = diagramVisual as Extract<ResolvedBeat["visual"], { kind: "diagram" }>;
    const box = diagramBox(1080, 1920);
    let dots = 0;
    for (let t = wordAt("arch", 8); t < b.start + b.duration; t += 0.05) {
      const nodes = [...walk(frame(R, T, t).nodes)];
      const shown = diagramState(v, b, t).shown;
      const boxes = v.diagram.shapes.filter((s) => shown.has(s.id)).map((s) => shapeBox(box, s, s.at));
      const label = nodes.findIndex((n) => n.t === "text" && n.text === "load balancer");
      nodes.forEach((n, i) => {
        if (n.t !== "circle") return;
        dots += 1;
        for (const r of boxes) expect(n.cx > r.x + 1 && n.cx < r.x + r.w - 1 && n.cy > r.y + 1 && n.cy < r.y + r.h - 1, `dot inside a shape at t=${t.toFixed(2)}`).toBe(false);
        if (label >= 0) expect(i, "dots sit under shape labels").toBeLessThan(label);
      });
    }
    expect(dots).toBeGreaterThan(20);
  });

  it("accumulates steps up to the current word", () => {
    const v = diagramVisual as Extract<ResolvedBeat["visual"], { kind: "diagram" }>;
    const b = bt("arch");
    const s0 = diagramState(v, b, wordAt("arch", 1));
    expect([...s0.shown.keys()].sort()).toEqual(["lb", "users", "users->lb"]);
    expect(s0.highlight.has("lb")).toBe(true);
    const s1 = diagramState(v, b, wordAt("arch", 5));
    expect(s1.shown.has("s3")).toBe(true);
    expect(s1.shown.has("lb")).toBe(true);
    expect(s1.highlight.size).toBe(0); // a highlight lasts its own step
    expect(s1.meters.get("s1")?.value).toBeCloseTo(0.83);
    const s3 = diagramState(v, b, wordAt("arch", 15));
    expect(s3.state.get("s2")).toBe("dead");
    expect(s3.crosses.has("s2")).toBe(true);
    expect(s3.flows).toHaveLength(1);
    const s4 = diagramState(v, b, wordAt("arch", 19));
    expect(s4.shown.has("users->lb")).toBe(false);
    expect(s4.shown.has("users")).toBe(true);
  });

  it("round-robin skips dead targets", () => {
    const v = diagramVisual as Extract<ResolvedBeat["visual"], { kind: "diagram" }>;
    const b = bt("arch");
    const s = diagramState(v, b, b.start + b.duration);
    const f = s.flows[0]!;
    const dots = flowDots(v, b, f, f.start, f.end);
    const crash = b.words[14]!.start;
    const before = dots.filter((d) => d.spawn < crash).map((d) => d.hops.at(-1));
    const after = dots.filter((d) => d.spawn >= crash).map((d) => d.hops.at(-1));
    expect(before.slice(0, 6)).toEqual(["s1", "s2", "s3", "s1", "s2", "s3"]);
    expect(after.length).toBeGreaterThan(3);
    expect(after).not.toContain("s2");
    expect(new Set(after)).toEqual(new Set(["s1", "s3"]));
  });

  it("draws flow dots, and none with reduced motion", () => {
    const t = wordAt("arch", 11);
    const dots = [...walk(frame(R, T, t).nodes)].filter((n) => n.t === "circle");
    expect(dots.length).toBeGreaterThan(0);
    const rm = { ...R, reducedMotion: true };
    const still = [...walk(frame(rm, T, t).nodes)];
    expect(still.filter((n) => n.t === "circle")).toHaveLength(0);
    expect(still.some((n) => n.t === "path" && n.draw !== undefined)).toBe(false);
    expect(still.some((n) => n.t === "text" && n.reveal !== undefined)).toBe(false);
  });

  it("pauses on a predict beat until its explain", () => {
    const q = bt("quiz");
    const early = frame(R, T, q.start + 0.5);
    expect(early.pauseFor).toEqual({ beat: "quiz", question: "Server 2 is dead. Where does request 4 go?" });
    expect([...walk(early.nodes)].filter((n) => n.t === "choice")).toHaveLength(3);
    const late = frame(R, T, q.start + q.duration * 0.75);
    expect(late.pauseFor).toBeUndefined();
    expect([...walk(late.nodes)].some((n) => n.t === "text" && n.text.startsWith("Round"))).toBe(true);
  });

  it("fades out the end of each beat", () => {
    const b = bt("hook");
    const g = frame(R, T, b.start + b.duration - 0.1).nodes[0]!;
    expect(g.t === "group" && g.opacity !== undefined && g.opacity < 0.5).toBe(true);
  });

  it("draws a placeholder for a missing geometry clip, and the clip when given", () => {
    const g = bt("geo");
    const miss = [...walk(frame(R, T, g.start + 0.5).nodes)];
    expect(miss.some((n) => n.t === "text" && n.text === "HashRing")).toBe(true);
    const clip = {
      scene: "HashRing", params: {}, fps: 30, duration: 2, box: { w: 100, h: 100 },
      frames: [
        { t: 0, nodes: [{ t: "circle" as const, cx: 50, cy: 50, r: 10, paint: {} }] },
        { t: 1, nodes: [{ t: "circle" as const, cx: 50, cy: 50, r: 40, paint: {} }] },
      ],
    };
    const hit = [...walk(frame(R, T, g.start + 1.2, { clips: { HashRing: clip } }).nodes)].find((n) => n.t === "circle");
    expect(hit).toMatchObject({ t: "circle", cx: 540, r: 400 });
  });

  it("highlights numbers in captions", () => {
    const caps = [...walk(frame(R, T, wordAt("hook", 5)).nodes)].filter((n) => n.t === "text" && n.size <= 62 && n.y > 1600);
    const num = caps.find((n) => n.t === "text" && n.text === "50,000");
    expect(num).toMatchObject({ color: "#3462e8" });
  });

  it("keeps every text node on the canvas", () => {
    for (const r of [R, { ...R, reducedMotion: true }])
      for (let t = 0; t < T.total; t += 0.13) {
        const fr = frame(r, T, t);
        for (const n of walk(fr.nodes)) {
          if (n.t !== "text") continue;
          const w = measure(n.text, n.size, n.font, n.weight);
          const left = n.anchor === "middle" ? n.x - w / 2 : n.x;
          expect(left, `${n.text} at ${t}`).toBeGreaterThanOrEqual(-0.5);
          expect(left + w, `${n.text} at ${t}`).toBeLessThanOrEqual(fr.width + 0.5);
          expect(n.y - n.size).toBeGreaterThanOrEqual(0);
          expect(n.y).toBeLessThanOrEqual(fr.height);
        }
      }
  });
});

describe("wrap", () => {
  it("never exceeds the width", () => {
    const texts = [
      "Put one load balancer in front of six servers and it hands out requests in turn.",
      "Supercalifragilisticexpialidocious-is-one-very-long-token-without-spaces",
      "50k ÷ 6 ≈ 8.3k each → room to spare ✓",
    ];
    for (const font of ["sans", "mono", "hand"] as const)
      for (const size of [28, 62, 150])
        for (const s of texts)
          for (const maxW of [200, 500, 920])
            for (const line of wrap(s, maxW, size, font, 700)) expect(measure(line, size, font, 700)).toBeLessThanOrEqual(maxW);
  });

  it("keeps every word", () => {
    const s = "one two three four five six seven eight nine ten";
    expect(wrap(s, 300, 62, "sans", 700).join(" ")).toBe(s);
  });

  // A visual whose first anchor is late would leave the beat blank under its header.
  it("pulls a late first anchor to the beat start + 0.3s", () => {
    const late = { ...R.beats[0]!, id: "late", visual: { kind: "cards" as const, cards: [{ title: "Late", body: "arrives late", color: "data" as const, at: 8 }] }, header: { tag: "x", title: "Late" } };
    const r: Resolved = { ...R, beats: [{ ...late, narration: "a b c d e f g h i j", words: "a b c d e f g h i j".split(" ") }] };
    const t = timingFor(r);
    const has = (time: number) => [...walk(frame(r, t, time).nodes)].some((n) => n.t === "text" && n.text === "Late" && n.y > 380);
    expect(wordAtT(t, 8)).toBeGreaterThan(1.2); // the raw anchor is late
    expect(has(0.2)).toBe(false);
    expect(has(1.0)).toBe(true);
  });
});
const wordAtT = (t: Timing, i: number) => t.beats[0]!.words[i]!.start - t.beats[0]!.start;
