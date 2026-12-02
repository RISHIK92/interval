import type { Reel } from "@interval/api-client";
import { describe, expect, test } from "vitest";
import {
  beatAt,
  feedItems,
  holdIn,
  mountedItems,
  revealAt,
  newSessionId,
  recordFor,
  sessionFor,
  WatchLog,
} from "./feed";
import type { ReelRecord } from "./feed";

const reel = (slug: string): Reel => ({
  slug,
  name: slug.toUpperCase(),
  version: "0123456789ab",
  seconds: 60,
  base: `/media/videos/${slug}/0123456789ab/`,
  files: ["spec.json"],
});
const reels = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map(reel);

describe("feedItems", () => {
  test("a quiz card after each index in quizAfter, closing the window since the last", () => {
    const items = feedItems(reels, [3, 8]);
    expect(
      items.map((i) =>
        i.kind === "reel" ? i.reel.slug : `quiz${String(i.slot)}`,
      ),
    ).toEqual([
      "a",
      "b",
      "c",
      "d",
      "quiz0",
      "e",
      "f",
      "g",
      "h",
      "i",
      "quiz1",
      "j",
    ]);
    expect(items[4]).toEqual({
      kind: "quiz",
      slot: 0,
      slugs: ["a", "b", "c", "d"],
    });
    expect(items[10]).toEqual({
      kind: "quiz",
      slot: 1,
      slugs: ["e", "f", "g", "h", "i"],
    });
  });

  test("indices past the feed are dropped; a window never names more than 6", () => {
    const items = feedItems(reels, [12, 8]);
    const quiz = items.filter((i) => i.kind === "quiz");
    expect(quiz).toEqual([
      { kind: "quiz", slot: 0, slugs: ["d", "e", "f", "g", "h", "i"] },
    ]);
  });
});

test("mounted: the item in view, the reel before it and the next two reels", () => {
  const items = feedItems(reels, [3, 8]);
  // Items: a b c d Q e f g h i Q j
  expect([...mountedItems(items, 0)].sort((x, y) => x - y)).toEqual([0, 1, 2]);
  // On the quiz card after d: d before it, e and f ahead.
  expect([...mountedItems(items, 4)].sort((x, y) => x - y)).toEqual([
    3, 4, 5, 6,
  ]);
  // On d: c before it, then e and f past the card (a card is not a reel).
  expect([...mountedItems(items, 3)].sort((x, y) => x - y)).toEqual([
    2, 3, 5, 6,
  ]);
});

test("a visit's kept session is reused; none, or not a uuid, makes a new one", () => {
  const kept = "3f2b8a2e-6f0c-4d6c-9d1e-2a1b3c4d5e6f";
  const make = () => "new";
  expect(sessionFor(kept, make)).toBe(kept);
  expect(sessionFor(null, make)).toBe("new");
  expect(sessionFor("garbage", make)).toBe("new");
});

// Outside a secure context there's no crypto.randomUUID: a v4 from random bytes.
test("a session id is a v4 uuid, with or without randomUUID", () => {
  const v4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  expect(
    newSessionId({
      randomUUID: () => "3f2b8a2e-6f0c-4d6c-9d1e-2a1b3c4d5e6f",
      getRandomValues: <T extends ArrayBufferView>(a: T) => a,
    }),
  ).toBe("3f2b8a2e-6f0c-4d6c-9d1e-2a1b3c4d5e6f");
  const id = newSessionId({
    getRandomValues: <T extends ArrayBufferView>(a: T) => {
      if (a instanceof Uint8Array) a.fill(0xff);
      return a;
    },
  });
  expect(id).toMatch(v4);
  expect(id).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
});

const timing = {
  total: 12,
  beats: [
    { id: "hook", start: 0, duration: 4, words: [] },
    { id: "guess", start: 4, duration: 6, words: [] },
    { id: "recap", start: 10, duration: 2, words: [] },
  ],
};

test("the beat sounding at t, and how far into it", () => {
  expect(beatAt(timing, 0)).toEqual({ id: "hook", offset: 0 });
  expect(beatAt(timing, 5.5)).toEqual({ id: "guess", offset: 1.5 });
  expect(beatAt(timing, 4)).toEqual({ id: "guess", offset: 0 });
  expect(beatAt(timing, 12)).toBeNull();
});

test("a predict beat holds just before its answer is revealed, until released", () => {
  expect(revealAt(timing, "guess")).toBe(7);
  expect(holdIn(timing, ["guess"], new Set(), 6.9, 7.1)).toEqual({
    beat: "guess",
    at: 6.95,
  });
  expect(holdIn(timing, ["guess"], new Set(), 6.0, 6.5)).toBeNull();
  expect(holdIn(timing, ["guess"], new Set(["guess"]), 6.9, 7.1)).toBeNull();
  // A hold right where the clock stands holds (a predict beat at 0 too), until released.
  expect(holdIn(timing, ["guess"], new Set(), 6.95, 7.0)).toEqual({
    beat: "guess",
    at: 6.95,
  });
  const atZero = {
    total: 4,
    beats: [{ id: "first", start: 0, duration: 0.1, words: [] }],
  };
  expect(holdIn(atZero, ["first"], new Set(), 0, 0)).toEqual({
    beat: "first",
    at: 0,
  });
});

describe("WatchLog", () => {
  test("started on the first play, progress every 5 s, finished at the end", () => {
    const log = new WatchLog(20);
    expect(log.played(0, 0, 0)).toEqual(["started"]);
    expect(log.played(0, 3, 3)).toEqual([]);
    expect(log.played(3, 5, 2)).toEqual(["progress"]);
    expect(log.played(5, 19, 1)).toEqual([]);
    expect(log.played(19, 20, 1)).toEqual(["finished"]);
    expect(log.totals()).toEqual({ played: 20, reached: 20 });
    // Finished already says it all; leaving adds nothing.
    expect(log.left()).toBeNull();
  });

  test("leaving before it qualifies is a skip, once; after qualifying, progress", () => {
    const log = new WatchLog(100);
    expect(log.left()).toBeNull(); // never played
    log.played(0, 30, 0);
    expect(log.left()).toBe("skipped");
    expect(log.left()).toBeNull(); // nothing new since
    log.played(30, 50, 0);
    expect(log.left()).toBe("progress"); // skipped already
    const watchedOne = new WatchLog(100);
    watchedOne.played(0, 85, 0);
    expect(watchedOne.left()).toBe("progress");
  });

  // A finished reel loops (owner, 2026-12-02): seconds played again add nothing, so
  // nothing more is sent, however long it stays on screen.
  test("played again after the end: no more progress, nothing on leaving", () => {
    const log = new WatchLog(20);
    log.played(0, 20, 20);
    for (let at = 0; at < 20; at += 1)
      expect(log.played(at, at + 1, 1)).toEqual([]);
    expect(log.left()).toBeNull();
    expect(log.totals()).toEqual({ played: 20, reached: 20 });
  });
});

// A remounted player continues the reel's record: one per reel version in the feed.
test("recordFor keeps one record per reel version", () => {
  const records = new Map<string, ReelRecord>();
  const first = reel("a");
  const a = recordFor(records, first, 60);
  a.answered.add("guess");
  a.log.played(0, 10, 0);
  const again = recordFor(records, first, 60);
  expect(again).toBe(a);
  expect(again.log.totals()).toEqual({ played: 10, reached: 10 });
  expect(
    recordFor(records, { ...first, version: "ba9876543210" }, 60),
  ).not.toBe(a);
});

test("hiding the page reports progress once started", () => {
  const log = new WatchLog(100);
  expect(log.hidden()).toBeNull();
  log.played(0, 10, 0);
  expect(log.hidden()).toBe("progress");
  // Hidden isn't left: leaving later is still a skip.
  expect(log.left()).toBe("skipped");
});
