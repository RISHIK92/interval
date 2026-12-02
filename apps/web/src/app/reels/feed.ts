import type { Reel, ReelViewBody } from "@interval/api-client";
import { Coverage, watched } from "@interval/video-core";
import type { Timing } from "@interval/video-core";

// ADR-0064: the feed is the reels in order with a quiz card after each index in
// `quizAfter`; the card at `slot` closes the window of reels since the previous card.
export type FeedItem =
  | { kind: "reel"; reel: Reel; index: number }
  | { kind: "quiz"; slot: number; slugs: string[] };

// The contract allows a window of at most 6 reels (ReelQuizBody).
const WINDOW_MAX = 6;

export function feedItems(reels: Reel[], quizAfter: number[]): FeedItem[] {
  const after = [...new Set(quizAfter)]
    .filter((i) => i < reels.length)
    .sort((a, b) => a - b);
  const items: FeedItem[] = [];
  let from = 0;
  let slot = 0;
  reels.forEach((reel, index) => {
    items.push({ kind: "reel", reel, index });
    if (after.includes(index)) {
      items.push({
        kind: "quiz",
        slot,
        slugs: reels
          .slice(from, index + 1)
          .map((r) => r.slug)
          .slice(-WINDOW_MAX),
      });
      slot += 1;
      from = index + 1;
    }
  });
  return items;
}

// The items kept mounted around the one in view: it, the reel before it (a swipe back
// is instant) and the next 2 reels, preloaded (ADR-0064). The rest are dropped.
export function mountedItems(items: FeedItem[], active: number): Set<number> {
  const keep = new Set<number>([active]);
  for (let i = active - 1; i >= 0; i -= 1) {
    if (items[i]?.kind === "reel") {
      keep.add(i);
      break;
    }
  }
  let ahead = 0;
  for (let i = active + 1; i < items.length && ahead < 2; i += 1) {
    if (items[i]?.kind === "reel") {
      keep.add(i);
      ahead += 1;
    }
  }
  return keep;
}

// A session is one visit to Reels (owner, 2026-12-01): the id kept with the visit's
// history entry (a reload keeps it; a new visit has none) when there is one.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function sessionFor(kept: string | null, make: () => string): string {
  return kept !== null && UUID.test(kept) ? kept : make();
}

// crypto.randomUUID exists only in secure contexts (a phone on the LAN over http has
// none): a version 4 uuid from random bytes instead.
export function newSessionId(
  c: Pick<Crypto, "getRandomValues"> & { randomUUID?: () => string },
): string {
  if (typeof c.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// The beat sounding at t, and how far into its audio.
export function beatAt(
  timing: Timing,
  t: number,
): { id: string; offset: number } | null {
  const beat = timing.beats.find(
    (b) => b.start <= t && t < b.start + b.duration,
  );
  return beat === undefined ? null : { id: beat.id, offset: t - beat.start };
}

// frame() reveals a predict beat's answer halfway through it; a live player holds just
// before that until the viewer answers or plays on.
const HOLD_BEFORE = 0.05;
export const revealAt = (timing: Timing, beatId: string): number | null => {
  const beat = timing.beats.find((b) => b.id === beatId);
  return beat === undefined ? null : beat.start + beat.duration / 2;
};

// The first predict beat, not yet released, whose hold falls in [from, to]: a beat at
// 0 holds too, and a hold stays until released.
export function holdIn(
  timing: Timing,
  predictBeats: readonly string[],
  released: { has(beat: string): boolean },
  from: number,
  to: number,
): { beat: string; at: number } | null {
  let first: { beat: string; at: number } | null = null;
  for (const beat of predictBeats) {
    const reveal = revealAt(timing, beat);
    if (released.has(beat) || reveal === null) continue;
    const at = Math.max(0, reveal - HOLD_BEFORE);
    if (from <= at && at <= to && (first === null || at < first.at))
      first = { beat, at };
  }
  return first;
}

// Watch tracking for one reel (ADR-0064, DB-5): started on the first play, progress
// every few seconds of playing, finished at the end, and on leaving, skipped when it
// didn't qualify as watched (else progress, so the last seconds count).
const PROGRESS_EVERY = 5;
type ViewEvent = ReelViewBody["event"];

export class WatchLog {
  private coverage = new Coverage();
  private started = false;
  private finished = false;
  private skipped = false;
  private sinceProgress = 0;
  // Whether anything was played since the last report on leaving.
  private unreported = false;

  constructor(private readonly seconds: number) {}

  played(from: number, to: number, wallSeconds: number): ViewEvent[] {
    const before = this.coverage.played();
    this.coverage.add(from, to);
    // Seconds played again (the reel looped) add nothing to report.
    const grew = this.coverage.played() > before;
    if (grew) this.unreported = true;
    const events: ViewEvent[] = [];
    if (!this.started) {
      this.started = true;
      this.sinceProgress = 0;
      events.push("started");
    }
    if (!this.finished && to >= this.seconds) {
      this.finished = true;
      this.unreported = false;
      events.push("finished");
      return events;
    }
    if (grew) this.sinceProgress += wallSeconds;
    if (events.length === 0 && this.sinceProgress >= PROGRESS_EVERY) {
      this.sinceProgress = 0;
      events.push("progress");
    }
    return events;
  }

  left(): ViewEvent | null {
    if (!this.started || !this.unreported) return null;
    this.unreported = false;
    if (watched(this.coverage.played(), this.coverage.reached, this.seconds))
      return "progress";
    if (this.skipped) return "progress";
    this.skipped = true;
    return "skipped";
  }

  // The page hidden (maybe never shown again): what was played so far, without
  // counting as leaving.
  hidden(): ViewEvent | null {
    return this.started ? "progress" : null;
  }

  totals(): { played: number; reached: number } {
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      played: round(this.coverage.played()),
      reached: round(this.coverage.reached),
    };
  }
}

// What the feed keeps of a reel across its player being dropped and mounted again: the
// watch record and the predict beats answered, so nothing is sent or asked twice.
export type ReelRecord = { log: WatchLog; answered: Set<string> };
export function recordFor(
  records: Map<string, ReelRecord>,
  reel: Reel,
  seconds: number,
): ReelRecord {
  const key = `${reel.slug}@${reel.version}`;
  const kept = records.get(key);
  if (kept !== undefined) return kept;
  const made = { log: new WatchLog(seconds), answered: new Set<string>() };
  records.set(key, made);
  return made;
}
