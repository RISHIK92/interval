import { expect, test } from "vitest";
import { flipAfterDrag, pose, tabWindow, wheelFlip } from "./FeedDeck";

// Owner's deck design (2026-11-29): the current card upright in front, its neighbours
// fanned behind it, smaller, tilted and veiled; the rest out of sight.
test("the front card is upright, full size and unveiled", () => {
  expect(pose(0, 280)).toEqual({
    x: 0,
    y: 0,
    rotate: 0,
    scale: 1,
    opacity: 1,
    z: 50,
    veil: 0,
  });
});

test("a neighbour is fanned one step aside, tilted toward its side", () => {
  expect(pose(1, 280)).toEqual({
    x: 280,
    y: 16,
    rotate: 4,
    scale: 0.86,
    opacity: 1,
    z: 40,
    veil: 0.42,
  });
  expect(pose(-1, 280)).toMatchObject({ x: -280, rotate: -4 });
});

test("cards further away stop growing smaller and fade out", () => {
  expect(pose(2, 280)).toMatchObject({ scale: 0.72, rotate: 8, opacity: 0.2 });
  expect(pose(4, 280)).toMatchObject({ scale: 0.72, rotate: 8, opacity: 0.2 });
});

test("a drag past a fifth of a step flips one card; a shorter one springs back", () => {
  expect(flipAfterDrag(3, -70, 280, 10)).toBe(4);
  expect(flipAfterDrag(3, 70, 280, 10)).toBe(2);
  expect(flipAfterDrag(3, 40, 280, 10)).toBe(3);
  // Never past either end.
  expect(flipAfterDrag(0, 90, 280, 10)).toBe(0);
  expect(flipAfterDrag(9, -90, 280, 10)).toBe(9);
});

test("the tab strip shows three tabs around the current card", () => {
  expect(tabWindow(0, 12)).toEqual([0, 1, 2]);
  expect(tabWindow(5, 12)).toEqual([4, 5, 6]);
  expect(tabWindow(11, 12)).toEqual([9, 10, 11]);
  expect(tabWindow(0, 2)).toEqual([0, 1]);
});

// Owner (2026-11-29): one trackpad swipe flipped two cards. A swipe goes on sending
// sideways wheel events (momentum) well after the first flip; they belong to it.
test("one trackpad swipe, momentum included, flips exactly one card", () => {
  const state = { sum: 0, lockedUntil: 0 };
  const flips: number[] = [];
  // 1.4 s of events 16 ms apart, slowing down but never pausing.
  for (let t = 0; t < 1400; t += 16) {
    const dx = Math.max(2, 40 - t / 40);
    const flip = wheelFlip(state, dx, 0, t);
    if (flip !== 0) flips.push(flip);
  }
  expect(flips).toEqual([1]);
});

test("a second swipe after a pause flips again; an up-and-down wheel never does", () => {
  const state = { sum: 0, lockedUntil: 0 };
  const swipe = (from: number) => {
    let flipped = 0;
    for (let t = from; t < from + 300; t += 16)
      flipped += Math.abs(wheelFlip(state, -30, 0, t));
    return flipped;
  };
  expect(swipe(0)).toBe(1);
  expect(swipe(800)).toBe(1);
  expect(wheelFlip(state, 5, 80, 2000)).toBe(0);
});
