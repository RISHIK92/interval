"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

// One swipe or wheel flick sends a stream of events (a trackpad keeps going with
// momentum); it counts as one gesture until it pauses this long.
const SETTLE_MS = 400;

type Wheel = {
  timeStamp: number;
  deltaX: number;
  deltaY: number;
  ctrlKey: boolean;
  scrollLeft: number;
  maxScroll: number;
};

export type WheelDecision =
  | { action: "move"; step: -1 | 1; settledUntil: number }
  | { action: "swallow"; settledUntil: number }
  | { action: "pass" };

// What one wheel event does to the feed row (owner, 2026-10-26: one swipe, one card).
// A vertical gesture moves one card and swallows the rest of itself; at either end, or
// sideways (native snap has it), or for pinch-zoom, the browser keeps it.
export function wheelDecision(
  settledUntil: number,
  wheel: Wheel,
): WheelDecision {
  const { timeStamp, deltaX, deltaY, ctrlKey, scrollLeft, maxScroll } = wheel;
  if (ctrlKey || deltaY === 0 || Math.abs(deltaX) >= Math.abs(deltaY))
    return { action: "pass" };
  if (timeStamp < settledUntil)
    return { action: "swallow", settledUntil: timeStamp + SETTLE_MS };
  const step = deltaY > 0 ? 1 : -1;
  const room = step === 1 ? scrollLeft < maxScroll - 1 : scrollLeft > 1;
  return room
    ? { action: "move", step, settledUntil: timeStamp + SETTLE_MS }
    : { action: "pass" };
}

// The row's cards: its list's own items, not the lists inside a card (the review
// card's concepts).
const cardsOf = (row: HTMLElement) =>
  Array.from(row.querySelectorAll<HTMLElement>(":scope > ul > li"));

// Owner (2026-11-29): a long feed shows at most this many dots, a window that keeps
// the current card's dot in view; the counter still names every card.
const DOTS = 7;

const ARROW =
  "flex size-11 shrink-0 items-center justify-center rounded-full disabled:cursor-default";

const chevron = (d: string) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-[18px]"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={d} />
  </svg>
);

// ADR-0019's sideways feed. Touch and sideways trackpad swipes snap natively, one
// card at a time (snap-always on each card); a vertical wheel or swipe over the row is
// turned into one card here, then the page at either end. Owner's design (2026-11-29):
// headed "Up next for you" with the current card's number, arrows to step through it,
// and a dot per card under it; all of them follow the scroll, however it moved.
export function FeedRow({
  count,
  children,
}: {
  count: number; // the cards in the list it holds
  children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [atEnd, setAtEnd] = useState(count <= 1);
  const go = (index: number) => {
    const element = row.current;
    if (element === null) return;
    const cards = cardsOf(element);
    const target = cards[index];
    if (target === undefined) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({
      left: target.offsetLeft - (cards[0]?.offsetLeft ?? 0),
      behavior: still ? "auto" : "smooth",
    });
  };
  useEffect(() => {
    const element = row.current;
    if (element === null) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    // The current card is the one whose edge is nearest the row's; the row's end
    // counts as its last card, which may not reach the edge.
    const track = () => {
      const cards = cardsOf(element);
      const base = cards[0]?.offsetLeft ?? 0;
      let nearest = 0;
      cards.forEach((card, index) => {
        const from = Math.abs(card.offsetLeft - base - element.scrollLeft);
        const best = Math.abs(
          (cards[nearest]?.offsetLeft ?? 0) - base - element.scrollLeft,
        );
        if (from < best) nearest = index;
      });
      const end =
        element.scrollLeft >= element.scrollWidth - element.clientWidth - 4;
      setAt(end ? cards.length - 1 : nearest);
      setAtEnd(end);
    };
    let settledUntil = 0;
    const onWheel = (event: WheelEvent) => {
      const decision = wheelDecision(settledUntil, {
        timeStamp: event.timeStamp,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        ctrlKey: event.ctrlKey,
        scrollLeft: element.scrollLeft,
        maxScroll: element.scrollWidth - element.clientWidth,
      });
      if (decision.action === "pass") return;
      event.preventDefault();
      settledUntil = decision.settledUntil;
      if (decision.action === "swallow") return;
      // To the neighbouring card's edge, so the step lands on exactly one card.
      const cards = cardsOf(element);
      const shown = cards.findIndex(
        (card) => card.offsetLeft >= element.scrollLeft - 1,
      );
      const target = cards[Math.max(0, shown) + decision.step];
      if (target === undefined) return;
      element.scrollTo({
        left: target.offsetLeft - (cards[0]?.offsetLeft ?? 0),
        behavior: still.matches ? "auto" : "smooth",
      });
    };
    // Not passive: a move must stop the page from scrolling too.
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("scroll", track, { passive: true });
    window.addEventListener("resize", track);
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("scroll", track);
      window.removeEventListener("resize", track);
    };
  }, []);
  const atStart = at === 0;
  const first = Math.max(0, Math.min(at - Math.floor(DOTS / 2), count - DOTS));
  const dots = Array.from(
    { length: Math.min(DOTS, count) },
    (_, offset) => first + offset,
  );
  return (
    <section aria-labelledby="up-next" className="mt-6 lg:mt-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h2
            id="up-next"
            className="text-section lg:text-[20px] lg:font-bold lg:tracking-[-0.015em]"
          >
            Up next for you
          </h2>
          {count > 1 ? (
            <span
              aria-live="polite"
              className="text-sm font-medium text-ink-muted tabular-nums"
            >
              {at + 1} of {count}
            </span>
          ) : null}
        </div>
        {count > 1 ? (
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="Previous card"
              disabled={atStart}
              onClick={() => {
                go(at - 1);
              }}
              className={`${ARROW} border-[1.5px] border-hairline-strong ${atStart ? "text-hairline-strong" : "text-ink"}`}
            >
              {chevron("m15 6-6 6 6 6")}
            </button>
            <button
              type="button"
              aria-label="Next card"
              disabled={atEnd}
              onClick={() => {
                go(at + 1);
              }}
              className={`${ARROW} ${atEnd ? "bg-well text-hairline-strong" : "bg-ink text-page"}`}
            >
              {chevron("m9 6 6 6-6 6")}
            </button>
          </div>
        ) : null}
      </div>
      <div className="relative">
        <div
          ref={row}
          role="region"
          aria-label="Your feed"
          tabIndex={0}
          // The vertical padding, taken back by the negative margin, keeps card shadows
          // from being clipped by the scroller.
          className="-my-3 mt-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain py-3 [scrollbar-width:none] focus-visible:outline-2 focus-visible:outline-select lg:mt-1.5 [&::-webkit-scrollbar]:hidden"
        >
          {children}
        </div>
        {/* The design's fade over the next card's sliver, while there is one; wide
          screens only, where the sliver is wide enough to fade. Not at the left edge,
          where it would wash out the current cover's title. */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 -right-0.5 z-10 hidden w-15 bg-linear-to-r from-transparent to-page motion-safe:transition-opacity lg:block ${atEnd ? "opacity-0" : "opacity-100"}`}
        />
      </div>
      {count > 1 ? (
        <div
          role="group"
          aria-label="Choose a card"
          className="-ml-1.5 flex items-center gap-0.5 pt-3.5"
        >
          {dots.map((index) => (
            <button
              key={index}
              type="button"
              aria-label={`Card ${String(index + 1)} of ${String(count)}`}
              aria-current={index === at ? "true" : undefined}
              onClick={() => {
                go(index);
              }}
              className="flex h-7 items-center px-1.5"
            >
              <span
                className={`block h-2 rounded-full motion-safe:transition-[width] ${index === at ? "w-6 bg-ink" : "w-2 bg-hairline-strong"}`}
              />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
