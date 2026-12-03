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

// Owner's deck design (2026-11-29): a column beside the deck on wide screens, the tiles
// sharing its height; on phones they follow the deck's tabs. Each has its icon over its
// label and its key line.
const TILE =
  "flex min-w-0 flex-col justify-between gap-3.5 rounded-[22px] p-[18px] lg:flex-1";
const LABEL = "text-sm font-semibold text-ink-muted";
const NAME = "text-lg leading-tight font-semibold";
const BADGE = "flex size-10 shrink-0 items-center justify-center rounded-xl";
const WEEK = 7;

// The review queue's tile beside Continue reading (owner's design, 2026-11-29): what
// ADR-0019's right-hand column showed, tinted while concepts are fading. It opens the
// Library's review banner, which is only there while something is due (owner,
// 2026-12-03).
export function ReviewTile({ due }: { due: number }) {
  return (
    <Link
      href={due === 0 ? "/library" : "/library#review-queue"}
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

// The tiles beside the deck (owner's designs, 2026-11-29), holding what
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
    <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 lg:flex lg:h-full lg:flex-col">
      <Link
        href={props.path === null ? "/paths" : `/paths/${props.path.pathId}`}
        className={`${TILE} border border-hairline`}
      >
        <span
          aria-hidden="true"
          className={`${BADGE} bg-(--distributed-systems-tint) text-(--distributed-systems-right)`}
        >
          {PATH}
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          {/* With no path to show, no "Your path" label (owner, 2026-11-29). */}
          {props.path === null ? null : (
            <span className={LABEL}>Your path</span>
          )}
          {/* Null also for an active path with nothing next: no claim either way. */}
          <span className={`${NAME} line-clamp-2`}>
            {props.path === null ? "See the paths" : props.path.pathName}
          </span>
          {next === null ? null : (
            <span className="truncate text-sm text-ink-muted">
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
        <span
          aria-hidden="true"
          className={`${BADGE} bg-(--system-design-tint) text-(--system-design-line)`}
        >
          {SWORD}
        </span>
        <span className="flex flex-col gap-1">
          <span className={LABEL}>Coming later</span>
          <span className={NAME}>Tonight’s battle</span>
        </span>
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
      className={`${TILE} h-full border border-hairline`}
    >
      <span aria-hidden="true" className={`${BADGE} bg-live/10 text-wrong`}>
        {CALENDAR}
      </span>
      <div>
        <h2 id="daily-challenge" className={LABEL}>
          Daily challenge
        </h2>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <p className={NAME}>{streakText(streak) ?? "No streak yet"}</p>
            <span aria-hidden="true" data-week className="mt-2 flex gap-1">
              {Array.from({ length: WEEK }, (_, day) => (
                <span
                  key={day}
                  data-kept={day < kept ? "" : undefined}
                  className={`size-2.5 rounded-full border-[1.5px] ${day < kept ? "border-go bg-go" : "border-hairline-strong"}`}
                />
              ))}
            </span>
          </div>
          {open ? (
            <form action={startDailyAction}>
              {/* The visible word leads the name (WCAG 2.5.3). */}
              <button
                type="submit"
                aria-label="Start today's challenge"
                className="flex h-10 cursor-pointer items-center rounded-full border-[1.5px] border-ink px-4 text-sm font-semibold"
              >
                Start
              </button>
            </form>
          ) : null}
        </div>
      </div>
    </section>
  );
  return open ? (
    tile
  ) : (
    <Link href="/play" className="block lg:flex lg:flex-1 lg:flex-col">
      {tile}
    </Link>
  );
}
