import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { Node } from "./display";
import { frame } from "./frame";
import type { GeometryClip, Resolved, Timing } from "./resolved";

// Every examples/assets/*.clip.json (written by workers/manim) must parse as a GeometryClip
// (packages/core/src/resolved.ts, display.ts) and play through frame().
const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../video/examples/assets");

const Paint = z.strictObject({
  stroke: z.string().optional(), strokeWidth: z.number().optional(), fill: z.string().optional(),
  opacity: z.number().optional(), dash: z.array(z.number()).optional(), lineCap: z.enum(["round", "butt"]).optional(),
});
const NodeS: z.ZodType<Node> = z.lazy(() =>
  z.union([
    z.strictObject({ t: z.literal("path"), d: z.string(), paint: Paint, draw: z.number().optional() }),
    z.strictObject({ t: z.literal("circle"), cx: z.number(), cy: z.number(), r: z.number(), paint: Paint }),
    z.strictObject({
      t: z.literal("text"), x: z.number(), y: z.number(), text: z.string(), size: z.number(),
      weight: z.union([z.literal(400), z.literal(700)]), font: z.enum(["sans", "mono", "hand"]), color: z.string(),
      anchor: z.enum(["start", "middle"]), reveal: z.number().optional(), opacity: z.number().optional(),
      letterSpacing: z.number().optional(),
    }),
    z.strictObject({ t: z.literal("group"), children: z.array(NodeS), opacity: z.number().optional(), translate: z.tuple([z.number(), z.number()]).optional() }),
  ]) as z.ZodType<Node>);
const Clip = z.strictObject({
  scene: z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
  fps: z.number().positive(), duration: z.number().positive(),
  box: z.strictObject({ w: z.number().positive(), h: z.number().positive() }),
  frames: z.array(z.strictObject({ t: z.number().min(0), nodes: z.array(NodeS) })).min(1),
});

const files = readdirSync(dir).filter((f) => f.endsWith(".clip.json"));

function* walk(ns: Node[]): Generator<Node> {
  for (const n of ns) {
    yield n;
    if (n.t === "group") yield* walk(n.children);
  }
}

describe("Manim geometry clips in examples/assets", () => {
  it("has the HashRing clip and the five math scenes", () => {
    for (const f of ["hash-ring", "queueing-curve", "quorum-overlap", "btree-split", "latency-distribution", "backoff-jitter"])
      expect(files).toContain(`${f}.clip.json`);
  });

  for (const f of files) {
    it(`${f} parses and plays through frame()`, () => {
      const clip: GeometryClip = Clip.parse(JSON.parse(readFileSync(join(dir, f), "utf8")));
      const ts = clip.frames.map((k) => k.t);
      expect(ts).toEqual([...ts].sort((a, b) => a - b));
      expect(ts[0]).toBe(0);
      expect(clip.duration).toBeGreaterThanOrEqual(ts[ts.length - 1]!);

      const resolved = {
        concept: "x", title: "x", family: "system-design", scenario: "general", theme: "light", reducedMotion: false,
        language: "en", sources: [],
        beats: [{ id: "g", priority: 1, levels: ["intro", "core", "deep"], narration: "a b", describe: "g", mode: "full", slow: false, words: ["a", "b"], visual: { kind: "geometry", scene: clip.scene, params: clip.params } }],
      } as unknown as Resolved;
      const timing: Timing = { total: clip.duration + 3, beats: [{ id: "g", start: 0, duration: clip.duration + 3, words: [{ start: 0, end: 1 }, { start: 1, end: 2 }] }] };
      const last = frame(resolved, timing, clip.duration, { clips: { [clip.scene]: clip } });
      const texts = [...walk(last.nodes)].filter((n) => n.t === "text");
      expect(texts.length).toBeGreaterThan(2);
    });
  }
});
