import type { Resolved, Timing } from "./resolved";

export type TimingOpts = { wordsPerSecond?: number; minBeat?: number; gap?: number; predictExtra?: number; endHold?: number };
// endHold: the last beat's final words are often its last item's cue, so without a hold
// the video ends while that item is still wiping in (review of all 26 videos, 2026-12-04).
const D = { wordsPerSecond: 2.7, minBeat: 3, gap: 0.25, predictExtra: 4, endHold: 1.5 };

// Estimated timing without audio: 2.7 words/s (x0.8 when slow), >= 3s per beat,
// 0.25s between beats, +4s on predict beats, +1.5s on the last beat.
export function estimateTiming(resolved: Resolved, opts: TimingOpts = {}): Timing {
  const o = { ...D, ...opts };
  let t = 0;
  const beats: Timing["beats"] = [];
  resolved.beats.forEach((b, i) => {
    const rate = o.wordsPerSecond * (b.slow ? 0.8 : 1);
    const speech = b.words.length / rate;
    const last = i === resolved.beats.length - 1;
    const duration = Math.max(o.minBeat, speech) + (b.visual.kind === "predict" ? o.predictExtra : 0) + (last ? o.endHold : 0);
    const per = b.words.length ? speech / b.words.length : 0;
    beats.push({
      id: b.id,
      start: t,
      duration,
      words: b.words.map((_w, j) => ({ start: t + j * per, end: t + (j + 1) * per })),
    });
    t += duration + (i < resolved.beats.length - 1 ? o.gap : 0);
  });
  return { total: t, beats };
}

// From TTS word timestamps (seconds from the start of each beat's audio).
export function timingFromWords(
  resolved: Resolved,
  perBeat: { start: number; end: number }[][],
  opts: TimingOpts = {},
): Timing {
  const o = { ...D, ...opts };
  let t = 0;
  const beats: Timing["beats"] = [];
  resolved.beats.forEach((b, i) => {
    const ts = perBeat[i] ?? [];
    const lastEnd = ts.length ? Math.max(...ts.map((w) => w.end)) : 0;
    const last = i === resolved.beats.length - 1;
    const duration = Math.max(o.minBeat, lastEnd) + (b.visual.kind === "predict" ? o.predictExtra : 0) + (last ? o.endHold : 0);
    const words = b.words.map((_w, j) => {
      const w = ts[j] ?? { start: lastEnd, end: lastEnd };
      return { start: t + w.start, end: t + w.end };
    });
    beats.push({ id: b.id, start: t, duration, words });
    t += duration + (i < resolved.beats.length - 1 ? o.gap : 0);
  });
  return { total: t, beats };
}
