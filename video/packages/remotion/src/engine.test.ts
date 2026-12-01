import { describe, expect, it } from "vitest";
import { Explainer, Learner, estimateTiming, personalize } from "@interval/video-core";
import type { Timing } from "@interval/video-core";
import { readFileSync } from "node:fs";
import { buildEngine } from "./engine";

const spec = JSON.parse(readFileSync(new URL("../../../examples/load-balancer.json", import.meta.url), "utf8"));
const learner = { level: "core", mastered: [], due: [], missed: [], tech: [], domain: "general", language: "en" };
const texts = (l: unknown) => JSON.stringify(l).match(/"text":"[^"]*"/g)?.join("|") ?? "";

describe("buildEngine timing", () => {
  it("uses a supplied timing: the hook line anchored at word 4 appears at the supplied word time", () => {
    const resolved = personalize(Explainer.parse(spec), Learner.parse(learner));
    const est = estimateTiming(resolved);
    const hook = est.beats[0]!;
    // Voiced timing: the first beat's words are spread over 20s (est: a few seconds).
    const n = hook.words.length;
    const supplied: Timing = { ...est, total: est.total + 20, beats: est.beats.map((b, i) => (i === 0 ? { ...b, duration: 20, words: b.words.map((_w, j) => ({ start: (j * 20) / n, end: ((j + 1) * 20) / n })) } : { ...b, start: b.start + 20 - hook.duration })) };
    const e = buildEngine(spec, learner, {}, supplied);
    expect(e.total).toBeCloseTo(supplied.total);
    expect(e.total).not.toBeCloseTo(est.total);
    // The second hook line is anchored at word 4: shown at supplied time of word 4, not at the estimated time.
    const w4 = supplied.beats[0]!.words[4]!.start;
    const estW4 = hook.words[4]!.start;
    expect(w4).toBeGreaterThan(estW4 + 1);
    const before = texts(e.frameAt(w4 - 0.1));
    expect(texts(e.frameAt(estW4 + 0.5))).toBe(before); // old estimated time: line not yet shown
    expect(texts(e.frameAt(w4 + 1))).not.toBe(before); // supplied time: line has appeared
    // and the estimated engine does show it at that early time
    const est4 = buildEngine(spec, learner);
    expect(texts(est4.frameAt(estW4 + 1))).not.toBe(texts(est4.frameAt(0.05)));
  });
});
