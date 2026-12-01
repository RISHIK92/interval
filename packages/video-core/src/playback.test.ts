import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { Coverage, playback, watched } from "./playback";

// ADR-0064 (owner, 2026-12-01): a reel plays the published, voiced variant (core,
// general): only the theme and reduced motion vary, so the picture keeps to the audio.
const spec: unknown = JSON.parse(
  readFileSync(new URL("../../../video/examples/generated/caching/spec.json", import.meta.url), "utf8"),
);

describe("playback", () => {
  test("frames the voiced variant, on the published timing when there is one", () => {
    const silent = playback({ spec, timing: null, clips: [] }, { theme: "dark", reducedMotion: false });
    expect(silent.timing.total).toBeGreaterThan(10);
    const voiced = playback({ spec, timing: silent.timing, clips: [] }, { theme: "light", reducedMotion: true });
    expect(voiced.timing).toBe(silent.timing);
    const list = voiced.frameAt(1);
    expect(list.width).toBe(1080);
    expect(list.height).toBe(1920);
    // Past the end, the last frame holds.
    expect(voiced.frameAt(voiced.timing.total + 60)).toEqual(voiced.frameAt(voiced.timing.total));
  });

  test("the predict beats come with their answers, for the viewer's taps", () => {
    const { predicts } = playback({ spec, timing: null, clips: [] }, { theme: "light", reducedMotion: false });
    for (const p of predicts) {
      expect(p.options.length).toBeGreaterThanOrEqual(2);
      expect(p.answer).toBeLessThan(p.options.length);
    }
  });
});

describe("coverage", () => {
  test("counts each played moment once, and the furthest reached", () => {
    const c = new Coverage();
    c.add(0, 10);
    c.add(5, 12); // a replay of 5-10 counts once
    c.add(40, 41); // a seek to 40: 12-40 never played
    expect(c.played()).toBe(13);
    expect(c.reached).toBe(41);
  });
});

test("watched: 60% played and 80% reached, both", () => {
  expect(watched(60, 80, 100)).toBe(true);
  expect(watched(59, 100, 100)).toBe(false); // seeked to the end
  expect(watched(70, 79, 100)).toBe(false);
});
