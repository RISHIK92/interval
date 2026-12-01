import { Explainer, Learner, estimateTiming, frame, personalize } from "@interval/video-core";
import type { DisplayList, GeometryClip, Timing } from "@interval/video-core";

export type Engine = {
  total: number; // seconds
  timing: Timing;
  frameAt: (t: number) => DisplayList;
};

// personalize -> timing once per video; frame(t) per rendered frame.
// clips: Manim geometry beats (workers/manim), keyed by beat id or scene name.
// suppliedTiming: voiced timing (real spoken word times, from the voice stage); estimateTiming when absent,
// so every visual anchored to a word lands on that word as spoken.
export function buildEngine(spec: unknown, learner: unknown, clips: Record<string, GeometryClip> = {}, suppliedTiming?: Timing): Engine {
  const resolved = personalize(Explainer.parse(spec), Learner.parse(learner));
  const timing = suppliedTiming ?? estimateTiming(resolved);
  return { total: timing.total, timing, frameAt: (t) => frame(resolved, timing, Math.min(t, timing.total), { clips }) };
}
