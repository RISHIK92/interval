"use client";

import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

export type DeckCard = {
  key: string;
  kind: "path" | "book" | "article" | "review";
  label: string; // the tab's line above the title: what kind of card it is
  title: string;
  tone: string; // the tab icon's background: the card's own colours
  node: ReactNode;
};

const round = (value: number) => Math.round(value * 1000) / 1000;

// Owner's deck design (2026-11-29): where a card sits, `offset` places from the front
// one (fractional while dragging), with `step` px between neighbours. Neighbours are
// fanned and tilted toward their side, smaller, lower and veiled; past two places they
// stop changing and fade.
export function pose(offset: number, step: number) {
  const away = Math.min(Math.abs(offset), 2);
  return {
    x: round(offset * step),
    y: round(away * 16),
    rotate: round(Math.max(-8, Math.min(8, offset * 4))),
    scale: round(1 - 0.14 * away),
    opacity: round(away <= 1 ? 1 : Math.max(0, 1 - (away - 1) * 0.8)),
    z: 50 - Math.round(away * 10),
    veil: round(Math.min(away, 1) * 0.42),
  };
}

// A drag past about a fifth of a step flips one card that way; a shorter one springs
// back. Never past either end.
export function flipAfterDrag(
  at: number,
  dx: number,
  step: number,
  count: number,
): number {
  const next = dx < -step * 0.22 ? at + 1 : dx > step * 0.22 ? at - 1 : at;
  return Math.max(0, Math.min(count - 1, next));
}

// Owner (2026-11-29): the deck holds every feed card, so its strip shows this many
// tabs at a time, a window around the current card.
const TABS = 3;

// A sideways wheel or trackpad swipe flips one card: past 50 px of travel, then nothing
// more until the wheel has been quiet for QUIET ms. A trackpad's momentum keeps sending
// events for a second or more after a swipe; each one extends the wait, so a swipe and
// its momentum flip once (owner, 2026-11-29: one swipe flipped two). An up-and-down
// wheel scrolls the page and never flips.
const WHEEL_TRAVEL = 50;
const QUIET = 200;
export function wheelFlip(
  state: { sum: number; lockedUntil: number },
  deltaX: number,
  deltaY: number,
  time: number,
): -1 | 0 | 1 {
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return 0;
  if (time < state.lockedUntil) {
    state.lockedUntil = time + QUIET;
    state.sum = 0;
    return 0;
  }
  state.sum += deltaX;
  if (Math.abs(state.sum) <= WHEEL_TRAVEL) return 0;
  const flip = state.sum > 0 ? 1 : -1;
  state.sum = 0;
  state.lockedUntil = time + QUIET;
  return flip;
}

export function tabWindow(at: number, count: number): number[] {
  const first = Math.max(0, Math.min(at - 1, count - TABS));
  return Array.from({ length: Math.min(TABS, count) }, (_, i) => first + i);
}

// The design's geometry, from the table's inner width (inside its 16 px padding on wide
// screens): cards up to 620 px wide (owner, 2026-11-29; the design had 380) and 72 px
// narrower than the table, and the step between neighbours from the room either side.
// Phones take the 120 px floor, and their cards nearly fill the table, so the
// neighbours only peek out.
const PADDING = 16;
const CARD_MAX = 620;
const geometry = (inner: number) => {
  const table = inner + 2 * PADDING;
  const card = Math.min(CARD_MAX, table - 72);
  return Math.max(120, Math.min(card * 0.74, (table - card) / 2 + 40));
};

const ARROW =
  "flex size-11 shrink-0 items-center justify-center rounded-full disabled:cursor-default";

const icon = (children: ReactNode, size = "size-[18px]") => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={`${size} shrink-0`}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

const KIND_ICONS: Record<DeckCard["kind"], ReactNode> = {
  article: icon(<path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h4" />, "size-[17px]"),
  review: icon(
    <>
      <rect x="3" y="7" width="13" height="13" rx="2" />
      <path d="M8 4h11a2 2 0 0 1 2 2v11" />
    </>,
    "size-[17px]",
  ),
  path: icon(
    <path d="M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16" />,
    "size-[17px]",
  ),
  book: icon(
    <path d="M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM4 19V5" />,
    "size-[17px]",
  ),
};

// ADR-0019's one card at a time, as the owner's deck (2026-11-29): the current card
// upright in front, its neighbours fanned behind it. Flip with the arrows, a drag or
// swipe, a sideways wheel, ← → (Home, End) on the focused deck, a click on a neighbour
// or a tab. Cards behind are inert: only the front one's links and buttons can be
// reached. With reduced motion the cards swap at once.
export function FeedDeck({
  cards,
  beside,
}: {
  cards: DeckCard[];
  beside: ReactNode; // the tiles, beside the deck on wide screens and below on phones
}) {
  const count = cards.length;
  const stage = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [width, setWidth] = useState(700);
  const [drag, setDrag] = useState<{ dx: number } | null>(null);
  const start = useRef<{ x: number; id: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const wheel = useRef({ sum: 0, lockedUntil: 0 });
  const step = geometry(width);
  const go = (index: number) => {
    setAt(Math.max(0, Math.min(count - 1, index)));
  };
  useEffect(() => {
    const element = stage.current;
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    start.current = { x: event.clientX, id: event.pointerId, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const down = start.current;
    if (down === null) return;
    const dx = event.clientX - down.x;
    // A few pixels' slack, so a tap on a link stays a tap.
    if (!down.moved && Math.abs(dx) > 6) {
      down.moved = true;
      event.currentTarget.setPointerCapture(down.id);
    }
    if (down.moved) setDrag({ dx });
  };
  const onPointerUp = () => {
    const down = start.current;
    start.current = null;
    if (down === null || !down.moved) return;
    // The click that ends a drag mustn't open what the pointer was over.
    justDragged.current = true;
    setTimeout(() => {
      justDragged.current = false;
    }, 0);
    setAt(flipAfterDrag(at, drag?.dx ?? 0, step, count));
    setDrag(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Only on the deck itself: arrow keys inside a card's controls keep their use.
    if (event.target !== event.currentTarget) return;
    const to =
      event.key === "ArrowRight"
        ? at + 1
        : event.key === "ArrowLeft"
          ? at - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? count - 1
              : null;
    if (to === null) return;
    event.preventDefault();
    go(to);
  };
  const onWheel = (event: {
    deltaX: number;
    deltaY: number;
    timeStamp: number;
  }) => {
    const flip = wheelFlip(
      wheel.current,
      event.deltaX,
      event.deltaY,
      event.timeStamp,
    );
    if (flip !== 0) go(at + flip);
  };
  // At either end a drag gives way only partly, so the deck feels its edge.
  let dx = drag?.dx ?? 0;
  if ((at === 0 && dx > 0) || (at === count - 1 && dx < 0)) dx *= 0.35;
  const shift = dx / step;
  const atStart = at === 0;
  const atEnd = at === count - 1;
  const motion =
    drag === null
      ? "motion-safe:transition-[transform,opacity] motion-safe:duration-550 motion-safe:ease-[cubic-bezier(.2,.85,.25,1)]"
      : "";
  return (
    <section
      aria-labelledby="up-next"
      className="mt-6 grid grid-cols-1 gap-y-3.5 lg:mt-2 lg:grid-cols-[minmax(0,1fr)_200px] lg:gap-x-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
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
              {icon(<path d="m15 6-6 6 6 6" />)}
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
              {icon(<path d="m9 6 6 6-6 6" />)}
            </button>
          </div>
        ) : null}
      </div>
      {/* The table the deck lies on: a dotted surface, the cards stacked in one grid
        cell so the tallest sets its height. */}
      <div
        ref={stage}
        role="region"
        aria-label="Your feed"
        aria-roledescription="carousel"
        aria-describedby={count > 1 ? "deck-hint" : undefined}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onWheel={onWheel}
        onDragStart={(event) => {
          event.preventDefault();
        }}
        onClickCapture={(event) => {
          if (!justDragged.current) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className={`relative min-w-0 touch-pan-y overflow-hidden overscroll-x-contain rounded-[28px] bg-well [background-image:radial-gradient(var(--track)_1.2px,transparent_1.2px)] [background-size:20px_20px] px-2 pt-7 pb-13 select-none lg:px-4 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-select ${drag === null ? "cursor-grab" : "cursor-grabbing"}`}
      >
        <ul className="grid">
          {cards.map((card, index) => {
            const offset = index - at + shift;
            const place = pose(offset, step);
            const front = index === at;
            return (
              <li
                key={card.key}
                className={`relative col-start-1 row-start-1 w-[min(620px,calc(100%-16px))] lg:w-[min(620px,calc(100%-40px))] origin-bottom self-center justify-self-center ${motion} ${Math.abs(offset) > 2.5 ? "invisible" : ""}`}
                style={{
                  transform: `translate(${String(place.x)}px, ${String(place.y)}px) rotate(${String(place.rotate)}deg) scale(${String(place.scale)})`,
                  opacity: place.opacity,
                  zIndex: place.z,
                }}
              >
                {front ? (
                  card.node
                ) : (
                  <>
                    <div inert aria-hidden="true">
                      {card.node}
                    </div>
                    {/* The design's veil over a card behind, in the table's colour. */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 rounded-3xl bg-well ${drag === null ? "motion-safe:transition-opacity motion-safe:duration-400" : ""}`}
                      style={{ opacity: place.veil }}
                    />
                    {/* A click brings it forward; the tabs do the same by keyboard. */}
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`Show ${card.title}`}
                      onClick={() => {
                        go(index);
                      }}
                      className="absolute inset-0 cursor-pointer rounded-3xl"
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {count > 1 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:col-span-2">
          <div
            role="group"
            aria-label="Jump to a card"
            className="flex min-w-0 flex-[999_1_480px] flex-wrap gap-2"
          >
            {tabWindow(at, count).map((index) => {
              const card = cards[index];
              if (card === undefined) return null;
              const current = index === at;
              return (
                <button
                  key={card.key}
                  type="button"
                  aria-current={current ? "true" : undefined}
                  onClick={() => {
                    go(index);
                  }}
                  className={`flex min-h-14 min-w-0 flex-[1_1_160px] cursor-pointer items-center gap-2.5 rounded-2xl border-[1.5px] py-2 pr-3 pl-2 text-left motion-safe:transition-colors ${current ? "border-ink bg-card" : "border-hairline"}`}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-[38px] shrink-0 items-center justify-center rounded-[11px] text-white"
                    style={{ background: card.tone }}
                  >
                    {KIND_ICONS[card.kind]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-ink-muted">
                      {card.label}
                    </span>
                    <span className="block truncate text-sm font-semibold">
                      {card.title}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <p
            id="deck-hint"
            className="flex flex-[1_1_240px] items-center gap-2 text-[13px] text-ink-muted"
          >
            {icon(<path d="M7 8l-4 4 4 4M17 8l4 4-4 4M3 12h18" />, "size-4")}
            Drag, swipe or use ← → to flip
          </p>
        </div>
      ) : null}
      <div className="lg:col-start-2 lg:row-start-2">{beside}</div>
    </section>
  );
}
