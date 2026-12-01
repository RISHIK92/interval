import { Explainer, Learner, estimateTiming, frame, personalize } from "@interval/video-core";
import type { DisplayList, GeometryClip } from "@interval/video-core";

export type Engine = {
  total: number; // seconds
  frameAt: (t: number) => DisplayList;
};

// personalize -> estimateTiming once per video; frame(t) per rendered frame.
// clips: Manim geometry beats (workers/manim), keyed by beat id or scene name.
export function buildEngine(spec: unknown, learner: unknown, clips: Record<string, GeometryClip> = {}): Engine {
  const resolved = personalize(Explainer.parse(spec), Learner.parse(learner));
  const timing = estimateTiming(resolved);
  return { total: timing.total, frameAt: (t) => frame(resolved, timing, Math.min(t, timing.total), { clips }) };
}
