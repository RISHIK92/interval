import { Explainer, Learner, estimateTiming, frame, personalize } from "@interval/video-core";
import type { DisplayList } from "@interval/video-core";

export type Engine = {
  total: number; // seconds
  frameAt: (t: number) => DisplayList;
};

// personalize -> estimateTiming once per video; frame(t) per rendered frame.
export function buildEngine(spec: unknown, learner: unknown): Engine {
  const resolved = personalize(Explainer.parse(spec), Learner.parse(learner));
  const timing = estimateTiming(resolved);
  return { total: timing.total, frameAt: (t) => frame(resolved, timing, Math.min(t, timing.total)) };
}
