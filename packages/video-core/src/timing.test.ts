import { describe, expect, it } from "vitest";
import { estimateTiming, timingFromWords } from "./timing";
import type { Resolved, ResolvedBeat } from "./resolved";

const mk = (id: string, n: number, extra: Partial<ResolvedBeat> = {}): ResolvedBeat => ({
  id,
  priority: 1,
  levels: ["core"],
  narration: "w ".repeat(n).trim(),
  visual: { kind: "checklist", items: [{ text: "x", at: 0 }] },
  describe: "d",
  mode: "full",
  slow: false,
  words: Array(n).fill("w"),
  ...extra,
});
const res = (beats: ResolvedBeat[]): Resolved => ({
  concept: "c", title: "t", family: "backend", scenario: "s", theme: "light", reducedMotion: false, language: "en", beats, sources: [],
});

describe("estimateTiming", () => {
  it("2.7 words/s, minimum 3s, 0.25 gap", () => {
    const t = estimateTiming(res([mk("a", 27), mk("b", 2)]));
    expect(t.beats[0]!.duration).toBeCloseTo(10);
    expect(t.beats[1]!.start).toBeCloseTo(10.25);
    expect(t.beats[1]!.duration).toBe(3 + 1.5); // the last beat holds its final frame
    expect(t.total).toBeCloseTo(14.75);
    expect(t.beats[0]!.words).toHaveLength(27);
    expect(t.beats[0]!.words[1]!.start).toBeCloseTo(10 / 27);
  });
  it("slow is x0.8 speed", () => {
    const t = estimateTiming(res([mk("a", 27, { slow: true })]));
    expect(t.beats[0]!.duration).toBeCloseTo(27 / (2.7 * 0.8) + 1.5);
  });
  it("predict beats get +4s", () => {
    const p = mk("p", 27, { visual: { kind: "predict", question: "q", options: ["a", "b"], answer: 0, explain: "e", concept: "c" } });
    expect(estimateTiming(res([p, mk("b", 2)])).beats[0]!.duration).toBeCloseTo(14);
  });
});

describe("timingFromWords", () => {
  it("offsets word timestamps by beat start", () => {
    const t = timingFromWords(res([mk("a", 2), mk("b", 2)]), [
      [{ start: 0, end: 2 }, { start: 2, end: 5 }],
      [{ start: 0, end: 1 }, { start: 1, end: 1.5 }],
    ]);
    expect(t.beats[0]!.duration).toBe(5);
    expect(t.beats[1]!.start).toBe(5.25);
    expect(t.beats[1]!.duration).toBe(3 + 1.5);
    expect(t.beats[1]!.words[1]).toEqual({ start: 6.25, end: 6.75 });
    expect(t.total).toBe(9.75);
  });
  it("pads missing timestamps", () => {
    const t = timingFromWords(res([mk("a", 3)]), [[{ start: 0, end: 4 }]]);
    expect(t.beats[0]!.words).toHaveLength(3);
    expect(t.beats[0]!.words[2]).toEqual({ start: 4, end: 4 });
  });
});
