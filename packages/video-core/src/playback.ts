import { frame } from "./frame";
import { personalize } from "./personalize";
import type { DisplayList } from "./display";
import type { GeometryClip, Timing } from "./resolved";
import { Explainer, Learner } from "./spec";
import { estimateTiming } from "./timing";

// ADR-0064 (owner, 2026-12-01): playing a published video live, on the web and in the
// app alike. Audio and timing.json are voiced for the canonical variant only (core,
// general), so a reel plays that variant and varies only what doesn't move the
// narration: the theme and reduced motion.
export type Published = { spec: unknown; timing: Timing | null; clips: GeometryClip[] };
export type Predict = { beat: string; question: string; options: string[]; answer: number };

export function playback(
  published: Published,
  look: { theme: "light" | "dark"; reducedMotion: boolean },
): { timing: Timing; frameAt: (t: number) => DisplayList; predicts: Predict[] } {
  const spec = Explainer.parse(published.spec);
  const resolved = personalize(spec, Learner.parse({ level: "core", domain: "general", ...look }));
  const timing = published.timing ?? estimateTiming(resolved);
  // frame() looks a clip up by the beat's scene; published clips are named for their
  // source, so each is keyed by its own scene.
  const clips = Object.fromEntries(published.clips.map((c) => [c.scene, c]));
  const predicts = spec.beats.flatMap((b) =>
    b.visual.kind === "predict"
      ? [{ beat: b.id, question: b.visual.question, options: b.visual.options, answer: b.visual.answer }]
      : [],
  );
  return {
    timing,
    frameAt: (t) => frame(resolved, timing, Math.min(Math.max(t, 0), timing.total), { clips }),
    predicts,
  };
}

// The seconds of a reel actually played, each moment once (a replay doesn't add, a seek
// skips), and the furthest second reached.
export class Coverage {
  private spans: [number, number][] = [];
  reached = 0;

  add(from: number, to: number): void {
    if (to <= from) return;
    this.reached = Math.max(this.reached, to);
    const merged: [number, number][] = [];
    let [start, end] = [from, to];
    for (const [a, b] of this.spans) {
      if (b < start || a > end) merged.push([a, b]);
      else [start, end] = [Math.min(a, start), Math.max(b, end)];
    }
    merged.push([start, end]);
    this.spans = merged.sort((x, y) => x[0] - y[0]);
  }

  played(): number {
    return this.spans.reduce((sum, [a, b]) => sum + (b - a), 0);
  }
}

// Owner (2026-12-01): watched is 60% of a reel played and 80% of it reached.
export const watched = (played: number, reached: number, seconds: number): boolean =>
  played >= 0.6 * seconds && reached >= 0.8 * seconds;
