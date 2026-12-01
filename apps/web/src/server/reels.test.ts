import { describe, expect, test } from "vitest";
import type { ReelSignals } from "./ports";
import { orderReels, pickQuestion, quizAfter } from "./reels";

// ADR-0064 (owner, 2026-12-01): the feed's order, its quiz cards and their questions.

const SESSION = "3b1f8e0c-6a52-4d5e-9a3c-0f4f1b2c7d11";

describe("quizAfter", () => {
  test("a card after every 4 to 6 reels, the same for the same session", () => {
    for (const session of [SESSION, crypto.randomUUID(), crypto.randomUUID()]) {
      const after = quizAfter(session, 200);
      expect(quizAfter(session, 200)).toEqual(after);
      const gaps = after.map((at, i) => at - (after[i - 1] ?? -1));
      for (const gap of gaps) expect([4, 5, 6]).toContain(gap);
      expect(after.at(-1)).toBeGreaterThan(190);
    }
  });

  test("only within the feed; a longer feed keeps the earlier cards", () => {
    const short = quizAfter(SESSION, 12);
    expect(short.every((at) => at < 12)).toBe(true);
    expect(quizAfter(SESSION, 40).slice(0, short.length)).toEqual(short);
    expect(quizAfter(SESSION, 3)).toEqual([]);
  });

  test("sessions differ", () => {
    const seen = new Set(
      Array.from({ length: 20 }, () =>
        quizAfter(crypto.randomUUID(), 60).join(","),
      ),
    );
    expect(seen.size).toBeGreaterThan(1);
  });
});

const concept = (
  conceptId: string,
  signals: Partial<ReelSignals> = {},
): ReelSignals => ({
  conceptId,
  due: false,
  probability: null,
  mastered: false,
  interest: false,
  watchedRecently: false,
  prerequisites: [],
  ...signals,
});
const ids = (reels: ReelSignals[]) => reels.map((r) => r.conceptId);

describe("orderReels", () => {
  test("due, then weak, then interests, then the rest; mastered last", () => {
    const order = orderReels(
      [
        concept("mastered", { mastered: true, probability: 0.9 }),
        concept("plain"),
        concept("interest", { interest: true }),
        concept("weak", { probability: 0.2 }),
        concept("due", { due: true, probability: 0.7 }),
      ],
      "s",
    );
    expect(ids(order)).toEqual([
      "due",
      "weak",
      "interest",
      "plain",
      "mastered",
    ]);
  });

  test("a mastered concept due for review is not held back", () => {
    const order = orderReels(
      [
        concept("plain"),
        concept("mastered-due", {
          mastered: true,
          due: true,
          probability: 0.9,
        }),
      ],
      "s",
    );
    expect(ids(order)).toEqual(["mastered-due", "plain"]);
  });

  test("reels watched lately come after unseen ones, even mastered ones", () => {
    const order = orderReels(
      [
        concept("seen", { watchedRecently: true, due: true }),
        concept("mastered", { mastered: true }),
        concept("plain"),
      ],
      "s",
    );
    expect(ids(order)).toEqual(["plain", "mastered", "seen"]);
  });

  test("an unmastered prerequisite comes right before its concept", () => {
    const order = orderReels(
      [
        concept("basics"),
        concept("other", { interest: true }),
        concept("advanced", { due: true, prerequisites: ["base2", "basics"] }),
        concept("base2", { prerequisites: ["basics"] }),
      ],
      "s",
    );
    expect(ids(order)).toEqual(["basics", "base2", "advanced", "other"]);
  });

  test("a prerequisite watched lately stays with those; a missing one is ignored", () => {
    const order = orderReels(
      [
        concept("basics", { watchedRecently: true }),
        concept("advanced", { prerequisites: ["basics", "gone"] }),
      ],
      "s",
    );
    expect(ids(order)).toEqual(["advanced", "basics"]);
  });

  test("a cycle in bad data still places everything once", () => {
    const order = orderReels(
      [
        concept("a", { prerequisites: ["b"] }),
        concept("b", { prerequisites: ["a"] }),
      ],
      "s",
    );
    expect(ids(order).sort()).toEqual(["a", "b"]);
  });

  test("ties are shuffled by the seed: stable for one, different across seeds", () => {
    const plain = Array.from({ length: 12 }, (_, i) => concept(String(i)));
    const once = ids(orderReels(plain, "7"));
    expect(ids(orderReels([...plain].reverse(), "7"))).toEqual(once);
    const orders = new Set(
      ["1", "2", "3", "4", "5"].map((seed) =>
        ids(orderReels(plain, seed)).join(","),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe("pickQuestion", () => {
  const q = (
    key: string,
    due: boolean,
    probability: number | null,
  ): { key: string; due: boolean; probability: number | null } => ({
    key,
    due,
    probability,
  });

  test("the concept due for review first, then the weakest", () => {
    expect(
      pickQuestion(
        [q("a", false, 0.1), q("b", true, 0.6), q("c", false, 0)],
        "s",
      )?.key,
    ).toBe("b");
    expect(
      pickQuestion([q("a", false, 0.4), q("b", false, 0.1)], "s")?.key,
    ).toBe("b");
  });

  test("ties broken by the seed, the same each time", () => {
    const tied = ["a", "b", "c", "d", "e"].map((k) => q(k, false, 0.1));
    expect(pickQuestion(tied, "3")).toEqual(
      pickQuestion([...tied].reverse(), "3"),
    );
    const picks = new Set(
      ["1", "2", "3", "4", "5", "6", "7", "8"].map(
        (seed) => pickQuestion(tied, seed)?.key,
      ),
    );
    expect(picks.size).toBeGreaterThan(1);
  });

  test("none to pick: no card", () => {
    expect(pickQuestion([], "s")).toBeNull();
  });
});
