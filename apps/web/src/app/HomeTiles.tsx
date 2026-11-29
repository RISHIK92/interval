import Link from "next/link";
import type { ReactNode } from "react";
import type { PathNext, Streak } from "../server/ports";
import { startDailyAction } from "./quiz/actions";
import { reviewMinutes } from "./reviewTime";
import { streakText } from "./streakText";

const icon = (path: ReactNode, size = "size-[19px]") => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {path}
  </svg>
);

const PATH = icon(
  <path d="M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16" />,
);
const CALENDAR = icon(
  <>
    <rect x="4" y="5" width="16" height="16" rx="2" />
    <path d="M4 10h16M9 3v4M15 3v4" />
  </>,
);
const SWORD = icon(
  <path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" />,
);
const REVIEW = icon(
  <>
    <rect x="3" y="7" width="13" height="13" rx="2" />
    <path d="M8 4h11a2 2 0 0 1 2 2v11" />
  </>,
  "size-5",
);
const CHEVRON = icon(<path d="m9 6 6 6-6 6" />, "size-[18px] shrink-0");

// Phones: wide tiles in a column under the row. Wide screens (owner, 2026-11-29):
// squares stacked beside the row, as tall together as its cards, each down to its icon,
// its label and its one key line.
const TILE =
  "flex flex-col gap-3.5 rounded-[22px] p-[18px] lg:aspect-square lg:justify-between lg:gap-1 lg:rounded-[18px] lg:p-3";
const HEAD = "flex items-center gap-3 lg:flex-col lg:items-start lg:gap-1";
const LABEL = "text-sm font-semibold text-ink-muted lg:text-xs";
const NAME =
  "text-lg leading-tight font-semibold lg:text-[15px] lg:leading-[1.15]";
const BADGE =
  "flex size-10 shrink-0 items-center justify-center rounded-xl lg:size-7 lg:rounded-lg [&>svg]:lg:size-4";
const WEEK = 7;

// The review queue's tile beside Continue reading (owner's design, 2026-11-29): what
// ADR-0019's right-hand column showed, tinted while concepts are fading.
export function ReviewTile({ due }: { due: number }) {
  return (
    <Link
      href="/library#review-queue"
      className={`flex items-center gap-3.5 rounded-[22px] px-5 py-[18px] ${due === 0 ? "border border-hairline" : "bg-(--review-tint)"}`}
    >
      <span
        aria-hidden="true"
        className={`flex size-11 shrink-0 items-center justify-center rounded-[13px] text-(--review-line) ${due === 0 ? "bg-well" : "bg-page"}`}
      >
        {REVIEW}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {due === 0 ? (
          <>
            <span className="text-[17px] font-semibold">Review queue</span>
            <span className="text-sm text-ink-muted">Nothing due</span>
          </>
        ) : (
          <>
            <span className="text-[17px] font-semibold">
              {due === 1
                ? "1 concept is fading"
                : `${String(due)} concepts are fading`}
            </span>
            <span className="text-sm text-ink-soft">
              Review now · about {reviewMinutes(due)} min
            </span>
          </>
        )}
      </span>
      <span className="text-(--review-line)">{CHEVRON}</span>
    </Link>
  );
}

// The row of tiles at the foot of Home (owner's design, 2026-11-29), holding what
// ADR-0019's right-hand column did: your path (Week 10), the daily challenge's streak
// (Q-P3-07), and booked battles, which arrive with a later phase, so that one shows
// greyed, with nothing made up and nothing to press.
export function HomeTiles(props: {
  path: PathNext | null;
  streak: Streak | null; // null: the plan has no daily challenge
  dailyOpen: boolean; // today's challenge is still to play (P3-W13-S05)
}) {
  const next =
    props.path === null
      ? null
      : props.path.kind === "reading"
        ? props.path.reading.articleTitle
        : `Checkpoint · ${props.path.concepts.join(", ")}`;
  return (
    // Beside the row's cards on wide screens: below its heading (44 px, then the row's
    // 6 px margin and 12 px padding, under the section's 8 px margin).
    <div className="mt-7 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5 lg:col-start-2 lg:row-start-1 lg:mt-[70px] lg:grid-cols-1 lg:gap-3 lg:self-start">
      <Link
        href={props.path === null ? "/paths" : `/paths/${props.path.pathId}`}
        className={`${TILE} border border-hairline`}
      >
        <span className={HEAD}>
          <span
            aria-hidden="true"
            className={`${BADGE} bg-(--distributed-systems-tint) text-(--distributed-systems-right)`}
          >
            {PATH}
          </span>
          {/* With no path to show, no "Your path" label (owner, 2026-11-29). */}
          {props.path === null ? null : (
            <span className={LABEL}>Your path</span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-1 lg:gap-0.5">
          {/* Null also for an active path with nothing next: no claim either way. */}
          <span className={`${NAME} lg:line-clamp-2`}>
            {props.path === null ? "See the paths" : props.path.pathName}
          </span>
          {next === null ? null : (
            <span className="truncate text-sm text-ink-muted lg:text-xs">
              Next: {next}
            </span>
          )}
        </span>
      </Link>
      {props.streak === null ? null : (
        <DailyTile streak={props.streak} open={props.dailyOpen} />
      )}
      <div
        className={`${TILE} border border-dashed border-hairline-strong opacity-60`}
      >
        <span className={HEAD}>
          <span
            aria-hidden="true"
            className={`${BADGE} bg-(--system-design-tint) text-(--system-design-line)`}
          >
            {SWORD}
          </span>
          <span className={LABEL}>Coming later</span>
        </span>
        <span className={NAME}>Tonight’s battle</span>
      </div>
    </div>
  );
}

// The daily challenge (§6.1): its streak with a dot a day for the week, kept days
// filled, and Start while today's is still to play, as the feed's card started it
// (P3-W13-S05). Once played, or with none today, the tile leads to Play, as the
// column's did.
function DailyTile({ streak, open }: { streak: Streak; open: boolean }) {
  const kept = Math.min(streak.days, WEEK);
  const tile = (
    <section
      aria-labelledby="daily-challenge"
      className={`${TILE} relative h-full border border-hairline`}
    >
      <div className={HEAD}>
        <span aria-hidden="true" className={`${BADGE} bg-live/10 text-wrong`}>
          {CALENDAR}
        </span>
        <h2 id="daily-challenge" className={LABEL}>
          Daily challenge
        </h2>
      </div>
      <div className="flex items-center justify-between gap-2.5">
        <div>
          <p className={`${NAME} lg:truncate`}>
            {streakText(streak) ?? "No streak yet"}
          </p>
          <span
            aria-hidden="true"
            data-week
            className="mt-2 flex gap-1 lg:mt-1 lg:gap-0.5"
          >
            {Array.from({ length: WEEK }, (_, day) => (
              <span
                key={day}
                data-kept={day < kept ? "" : undefined}
                className={`size-2.5 rounded-full border-[1.5px] lg:size-2 ${day < kept ? "border-go bg-go" : "border-hairline-strong"}`}
              />
            ))}
          </span>
        </div>
        {open ? (
          // Wide screens: in the square's top right corner, beside the icon.
          <form
            action={startDailyAction}
            className="lg:absolute lg:top-3 lg:right-3"
          >
            {/* The visible word leads the name (WCAG 2.5.3). */}
            <button
              type="submit"
              aria-label="Start today's challenge"
              className="flex h-10 cursor-pointer items-center rounded-full border-[1.5px] border-ink px-4 text-sm font-semibold lg:h-8 lg:px-3 lg:text-xs"
            >
              Start
            </button>
          </form>
        ) : null}
      </div>
    </section>
  );
  return open ? (
    tile
  ) : (
    <Link href="/play" className="block">
      {tile}
    </Link>
  );
}
