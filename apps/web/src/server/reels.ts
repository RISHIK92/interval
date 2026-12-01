import { seedOf } from "@interval/video-core";
import type { ReelSignals } from "./ports";

// ADR-0064 (owner, 2026-12-01): the Reels feed's order, its quiz cards' places and
// which question a card asks. Pure and seeded by the session, so a reload of a visit
// gets the same answers from the same state.

// mulberry32: small and the same on every platform; seeds are 32-bit.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 0-based indices of the reels after which a quiz card comes: windows of 4, 5 or 6
// reels drawn from the session's seed, so a reload keeps them.
export function quizAfter(sessionId: string, count: number): number[] {
  const random = mulberry32(seedOf("reels", sessionId));
  const after: number[] = [];
  for (let last = 3 + Math.floor(random() * 3); last < count;) {
    after.push(last);
    last += 4 + Math.floor(random() * 3);
  }
  return after;
}

// Practiced is 0.5 (Q-P2-15): below it a concept with evidence is weak.
const WEAK = 0.5;

const score = (c: ReelSignals): number =>
  (c.due ? 4 : 0) +
  (c.probability !== null && c.probability < WEAK ? 2 : 0) +
  (c.interest ? 1 : 0);

// ADR-0064's order: reels watched lately after the rest; then mastered concepts (unless
// due) last, so they come less often; before them, due concepts first, then weak ones,
// then the learner's interests; ties in a seeded shuffle. A concept's unmastered
// prerequisites in the catalogue come right before it, unless already placed.
export function orderReels<T extends ReelSignals>(
  candidates: T[],
  seed: string,
): T[] {
  const shuffle = (c: T) => seedOf(seed, c.conceptId);
  const rank = (c: T): number[] => [
    c.watchedRecently ? 1 : 0,
    c.mastered && !c.due ? 1 : 0,
    -score(c),
    shuffle(c),
  ];
  const ranked = sortedBy(candidates, rank);
  const position = new Map(ranked.map((c, i) => [c.conceptId, i]));
  const placed = new Set<string>();
  const out: T[] = [];
  // A prerequisite is pulled forward only within its group: one watched lately isn't
  // shown again ahead of what's unseen. The trail guards against a cycle in bad data.
  const place = (c: T, trail: Set<string>): void => {
    if (placed.has(c.conceptId) || trail.has(c.conceptId)) return;
    trail.add(c.conceptId);
    const before = c.prerequisites
      .map((id) => position.get(id))
      .filter((i): i is number => i !== undefined)
      .sort((a, b) => a - b);
    for (const i of before) {
      const p = ranked[i];
      if (p !== undefined && p.watchedRecently === c.watchedRecently)
        place(p, trail);
    }
    placed.add(c.conceptId);
    out.push(c);
  };
  for (const c of ranked) place(c, new Set());
  return out;
}

// Owner, 2026-12-01: the concept due for review first, then the weakest; a seeded
// tie-break. The caller has already left out questions the learner answered right.
export function pickQuestion<
  T extends { key: string; due: boolean; probability: number | null },
>(candidates: T[], seed: string): T | null {
  const key = (c: T) => [
    c.due ? 0 : 1,
    c.probability ?? 0,
    seedOf(seed, c.key),
  ];
  return sortedBy(candidates, key)[0] ?? null;
}

// Sorted by each item's key, compared element by element.
function sortedBy<T>(items: T[], key: (item: T) => number[]): T[] {
  return items
    .map((item) => ({ item, k: key(item) }))
    .sort((a, b) => {
      for (let i = 0; i < a.k.length; i++) {
        const d = (a.k[i] ?? 0) - (b.k[i] ?? 0);
        if (d !== 0) return d;
      }
      return 0;
    })
    .map(({ item }) => item);
}
