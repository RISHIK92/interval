import type { Capability } from "@interval/db";
import { headers } from "next/headers";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { gameEnv, windowTimeZone } from "../../env";
import { windowStatus, windowsFrom } from "../../server/battle-windows";
import { leagueWeek, timeLeft } from "../../server/leagues";
import {
  battleWindows,
  entitlements,
  hldWindows,
  leagues,
  playerRatings,
  preferences,
  quizzes,
  sessionReader,
} from "../../server/container";
import { type DailyStatus, LIVE_QUESTIONS } from "../../server/ports";
import { DailyPlay } from "../DailyCard";
import {
  startDailyAction,
  startEstimationAction,
  startSprintAction,
} from "../quiz/actions";
import { streakText } from "../streakText";
import { requireUsername } from "../username/gate";
import { applyMatchEvidence } from "./live/evidence";
import { Card } from "../ui/Card";
import { Page } from "../ui/Page";
import { LeagueCard } from "../leagues/LeagueCard";
import { Confetti, LiveBadge, LiveDot } from "./Decor";
import { GuestForm } from "./GuestForm";
import { type QuickGame, QuickGames } from "./QuickGames";
import { LEAGUES_AND_RANKED_SHOWN } from "../competitive";
import { RankedBattles } from "./RankedBattles";

export const dynamic = "force-dynamic";

// The design's line icons (24-unit grid), one per quick game.
const line = (path: ReactNode) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-5"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {path}
  </svg>
);

// The estimation bars' growth, from their own feet.
const GROW =
  "origin-bottom [transform-box:fill-box] motion-safe:animate-play-grow";

// Every game, quick or battle: what the table says of it and how it's drawn. `stage`:
// the game's gradient behind its art, on a card's band and the wide layout's panel; `art`:
// its chunky illustration, each with its own motion (owner, 2026-12-03).
type Game = {
  name: string;
  format: string;
  win: string;
  capability: Capability;
  start?: { action: () => Promise<void>; label: string };
  stage: string;
  art: ReactNode;
};

// §6.3: the quick games, as the table words them. Estimation's full points are C-27's
// 1.25× (ADR-0006). Each game is its own capability (OPS-3), so a plan can leave one
// out; fastest finger is the live one (P3-W16-S05). In §6.3's order.
// `start`: playable now (P3-W13-S02: the sprint; S04: estimation; S05: the daily
// challenge, whose card also shows today's result and the streak); the rest arrive
// with their slices. `icon` and `tint`: the wide layout's tile; `web`: the wide
// layout's panel for the chosen game (Play hub, web), where the daily challenge is in
// the rail instead.
type Quick = Game & {
  icon: ReactNode;
  tint: string;
  web?: { format: string; about: string };
};

const QUICK: Quick[] = [
  {
    name: "Daily challenge",
    format: "Solo, the same set for everyone, one attempt",
    win: "Score and streak; the result shares as a card that doesn't reveal the questions",
    capability: "play.daily",
    start: { action: startDailyAction, label: "Start today's challenge" },
    icon: line(
      <>
        <rect x="4" y="5" width="16" height="16" rx="2" />
        <path d="M4 10h16M9 3v4M15 3v4" />
      </>,
    ),
    tint: "bg-(--review-tint) text-(--review-line)",
    stage: "bg-linear-135 from-(--review-tint) to-(--review-top)/40",
    // Today's page, ticked off: the tick pops in.
    art: (
      <svg aria-hidden="true" viewBox="0 0 64 64" className="w-[58px]">
        <rect
          x="6"
          y="12"
          width="52"
          height="46"
          rx="9"
          fill="var(--review-top)"
        />
        <path
          d="M6 21a9 9 0 0 1 9-9h34a9 9 0 0 1 9 9v5H6z"
          fill="var(--review-left)"
        />
        <rect
          x="17"
          y="4"
          width="7"
          height="14"
          rx="3.5"
          fill="var(--review-right)"
        />
        <rect
          x="40"
          y="4"
          width="7"
          height="14"
          rx="3.5"
          fill="var(--review-right)"
        />
        <path
          d="m21 41 8 7 14-15"
          fill="none"
          stroke="var(--review-right)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="origin-center [transform-box:fill-box] motion-safe:animate-play-pop motion-safe:[animation-delay:0.3s]"
        />
      </svg>
    ),
  },
  {
    name: "60-second sprint",
    format: "Solo or 1v1",
    win: "Most correct in 60 seconds",
    capability: "play.sprint",
    start: { action: startSprintAction, label: "Start a sprint" },
    icon: line(
      <>
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2.5 2M10 2h4" />
      </>,
    ),
    tint: "bg-(--distributed-systems-tint) text-(--distributed-systems-line)",
    stage:
      "bg-linear-135 from-(--distributed-systems-tint) to-(--distributed-systems-top)/40",
    // A stopwatch whose hand ticks round.
    art: (
      <svg aria-hidden="true" viewBox="0 0 64 72" className="w-[60px]">
        <rect
          x="24"
          y="1"
          width="16"
          height="7"
          rx="3"
          fill="var(--distributed-systems-right)"
        />
        <rect
          x="29"
          y="7"
          width="6"
          height="7"
          fill="var(--distributed-systems-top)"
        />
        <circle cx="32" cy="42" r="25" fill="var(--card)" />
        <circle
          cx="32"
          cy="42"
          r="25"
          fill="none"
          stroke="var(--distributed-systems-top)"
          strokeWidth="7"
        />
        <path
          d="M32 42V24"
          stroke="var(--distributed-systems-right)"
          strokeWidth="5"
          strokeLinecap="round"
          className="origin-[32px_42px] motion-safe:animate-play-tick"
        />
        <circle cx="32" cy="42" r="4" fill="var(--distributed-systems-left)" />
      </svg>
    ),
    web: {
      format: "Solo or 1v1",
      about: "Most correct answers in 60 seconds.",
    },
  },
  {
    name: "Fastest finger",
    format: `1v1 live, ${String(LIVE_QUESTIONS.fastest_finger)} rounds`,
    win: "First correct answer takes each round",
    capability: "play.live",
    icon: line(<path d="M13 2 4 14h7l-1 8 9-12h-7z" />),
    tint: "bg-live/10 text-wrong",
    stage: "bg-linear-135 from-live/10 to-live/25",
    // A lightning bolt that flickers.
    art: (
      <svg aria-hidden="true" viewBox="0 0 64 72" className="w-[54px]">
        <g className="motion-safe:animate-play-flicker">
          <path d="M38 2 8 42h22l-6 28 32-42H34z" className="fill-live" />
          <path
            d="M38 2 8 42h22l-6 28"
            fill="none"
            className="stroke-wrong"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    ),
    web: {
      format: `1v1 live · ${String(LIVE_QUESTIONS.fastest_finger)} rounds`,
      about: "First correct answer takes each round.",
    },
  },
  {
    name: "Estimation",
    format: "Solo",
    win: "Scored by how many times off the answer is; full points within 1.25× of the answer",
    capability: "play.estimation",
    start: { action: startEstimationAction, label: "Start a round" },
    icon: line(<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />),
    tint: "bg-(--databases-tint) text-(--databases-line)",
    stage: "bg-linear-135 from-(--databases-tint) to-(--databases-top)/40",
    // Bars that grow and settle out of step, like guesses closing in.
    art: (
      <svg aria-hidden="true" viewBox="0 0 72 64" className="w-[64px]">
        <rect
          x="8"
          y="30"
          width="12"
          height="26"
          rx="3"
          fill="var(--databases-top)"
          className={GROW}
        />
        <rect
          x="26"
          y="8"
          width="12"
          height="48"
          rx="3"
          fill="var(--databases-left)"
          className={`${GROW} motion-safe:[animation-delay:-0.8s]`}
        />
        <rect
          x="44"
          y="22"
          width="12"
          height="34"
          rx="3"
          fill="var(--databases-right)"
          className={`${GROW} motion-safe:[animation-delay:-1.6s]`}
        />
        <path
          d="M2 60h68"
          stroke="var(--databases-line)"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    ),
    web: { format: "Solo", about: "Full points within 1.25× of the answer." },
  },
];

type Battle = Game & {
  minutes: string;
  blurb: string;
  // How it reads while ranked play is hidden, if that differs.
  unranked?: { format: string; blurb: string };
};

const BATTLES: Battle[] = [
  // P5-W32 (§6.5, §6.6): ranked windows and the casual queue start at /play/battle;
  // only the casual queue while ranked play is hidden (ADR-0063, PROPOSED).
  {
    name: "LLD battle",
    format:
      "Ranked windows in rooms of up to 4, or a casual 1v1, about 45 minutes",
    win: "Most points from passed tests; a tie goes to whoever got there first",
    capability: "play.battle",
    minutes: "45 min",
    blurb: "Casual 1v1 · ranked rooms of up to 4",
    unranked: {
      format: "A casual 1v1 or solo, about 45 minutes; practice any time",
      blurb: "Casual 1v1 or solo · practice any time",
    },
    stage:
      "bg-linear-135 from-(--software-design-tint) to-(--software-design-top)/40",
    // Code brackets squaring up to each other.
    art: (
      <svg
        aria-hidden="true"
        viewBox="0 0 72 56"
        className="w-[70px]"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          d="M24 10 8 28l16 18"
          stroke="var(--software-design-left)"
          strokeWidth="9"
          className="[--play-nudge:-3px] motion-safe:animate-play-nudge"
        />
        <path
          d="m48 10 16 18-16 18"
          stroke="var(--software-design-right)"
          strokeWidth="9"
          className="[--play-nudge:3px] motion-safe:animate-play-nudge"
        />
        <path
          d="m40 8-8 40"
          stroke="var(--software-design-top)"
          strokeWidth="7"
        />
      </svg>
    ),
  },
  // P6-W42 (§6.4, MATCH-7, Q-P6-06): HLD battles and practice (ADR-0042 PROPOSED).
  {
    name: "System design battle",
    format: "A 1v1 or solo, about 30 minutes; practice any time",
    win: "Simulation 60, the AI rubric 25, speed 15",
    capability: "play.hld",
    minutes: "30 min",
    blurb: "1v1 or solo · practice any time",
    stage:
      "bg-linear-135 from-(--system-design-tint) to-(--system-design-top)/40",
    // A service and its database.
    art: (
      <svg aria-hidden="true" viewBox="0 0 72 60" className="w-[70px]">
        <path d="M28 6 48 16 28 26 8 16z" fill="var(--system-design-top)" />
        <path d="M8 16 28 26v22L8 38z" fill="var(--system-design-left)" />
        <path d="M28 26 48 16v22L28 48z" fill="var(--system-design-right)" />
        <g className="motion-safe:animate-play-bob motion-safe:[animation-delay:-2s]">
          <path
            d="M52 32v18a8 3 0 0 0 16 0V32z"
            fill="var(--system-design-left)"
          />
          <ellipse
            cx="60"
            cy="32"
            rx="8"
            ry="3"
            fill="var(--system-design-top)"
          />
        </g>
      </svg>
    ),
  },
];

const GAMES: Game[] = [...QUICK, ...BATTLES];

// ADR-0063 (PROPOSED): while ranked play is hidden, a battle reads without it.
const battleCopy = (game: Battle) =>
  LEAGUES_AND_RANKED_SHOWN || game.unranked === undefined
    ? game
    : { ...game, ...game.unranked };
const allowedFor = (allowed: boolean[] | null, capability: Capability) =>
  allowed === null
    ? null
    : allowed[GAMES.findIndex((g) => g.capability === capability)] === true;

// A game's way in: its own start, the lobby, or why it can't be played. Phones and
// wide screens draw it differently; this decides it once for both.
type Way =
  | { kind: "note"; text: string }
  | { kind: "live"; href: string }
  | { kind: "battle"; href: string; practice: string }
  | { kind: "daily"; status: DailyStatus }
  | {
      kind: "start";
      action: () => Promise<void>;
      label: string;
      live: string | null;
    };

function wayIn(
  game: Game,
  allowed: boolean | null,
  signedIn: boolean,
  live: boolean,
  today: DailyStatus | null,
): Way {
  if (allowed === false) return { kind: "note", text: "Not on your plan" };
  // P3-W16-S05 (Q-P3-24): live only.
  if (game.capability === "play.live" && live)
    return { kind: "live", href: "/play/live/fastest-finger" };
  if (
    (game.capability === "play.battle" && live) ||
    (game.capability === "play.hld" && signedIn)
  )
    // Their practice: HLD's practice (P6-W42); LLD's (ADR-0048).
    return game.capability === "play.hld"
      ? {
          kind: "battle",
          href: "/hld/play",
          practice: "/hld/practice",
        }
      : {
          kind: "battle",
          href: "/play/battle",
          practice: "/play/battle/practice",
        };
  if (game.capability === "play.daily" && today !== null)
    return { kind: "daily", status: today };
  if (game.start !== undefined && signedIn)
    return {
      kind: "start",
      ...game.start,
      live:
        game.capability === "play.sprint" && live ? "/play/live/sprint" : null,
    };
  return {
    kind: "note",
    text:
      game.start !== undefined ||
      (game.capability === "play.live" && gameEnv() !== null)
        ? "Play as a guest below, or sign in"
        : "Coming later",
  };
}

// Whether a game's card wears the pulsing LIVE badge: only when its live 1v1 is
// actually open to this player.
const isLive = (way: Way) =>
  way.kind === "live" || (way.kind === "start" && way.live !== null);

// Arcade buttons (owner, 2026-12-03): a colored lip under the button that it presses
// down into, a squish, where motion is welcome.
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select";
const SQUISH = `shadow-[0_4px_0_var(--select)] active:shadow-[0_1px_0_var(--select)] motion-safe:transition-[translate,scale,box-shadow] motion-safe:duration-100 motion-safe:hover:-translate-y-px motion-safe:active:translate-y-[3px] motion-safe:active:scale-[0.98] ${FOCUS}`;
// Phones: the pills.
const ACT = `inline-flex items-center rounded-full bg-ink px-5 py-2.5 font-semibold text-page ${SQUISH}`;
const QUIET = `inline-flex items-center gap-2 rounded-full border-[1.5px] border-hairline-strong bg-card px-5 py-2.5 font-semibold motion-safe:transition-[translate] motion-safe:hover:-translate-y-px ${FOCUS}`;
// Wide screens (Play hub, web): the play button and the outlined one.
const PLAY = `flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-2xl bg-ink px-5 text-[15px] font-semibold text-page ${SQUISH}`;
const OUTLINE = `flex h-[42px] items-center rounded-xl border-[1.5px] border-ink bg-card px-4 text-[15px] font-semibold shadow-[0_3px_0_var(--ink)] active:shadow-none motion-safe:transition-[translate,box-shadow] motion-safe:duration-100 motion-safe:active:translate-y-[3px] ${FOCUS}`;
const TRIANGLE = (
  <svg aria-hidden="true" viewBox="0 0 10 10" className="size-2.5">
    <path d="M1.5 0.5 9.5 5l-8 4.5z" fill="currentColor" />
  </svg>
);

// P3-W13-S01: the Play tab (§6.1, §6.3). Each game is playable once its own slice
// lands. Guests play here and only here (ADR-0029); signed-out visitors can start one.
// Wide screens follow the design's Play hub: pick a quick game and how to play it, the
// design battles below, and the next ranked window, the rating and the daily challenge
// in the rail.
export default async function PlayPage(props: {
  searchParams: Promise<{
    sprint?: string | string[];
    estimation?: string | string[];
    daily?: string | string[];
  }>;
}) {
  const actor = await sessionReader().current(await headers());
  // Guests have no username: Play is theirs without one (ADR-0029).
  if (actor !== null && !actor.isGuest)
    await requireUsername(actor.userId, "/play");
  // P3-W15-S05: finished live matches count toward mastery and review (guests too).
  if (actor !== null) await applyMatchEvidence(actor);
  const { sprint, estimation, daily } = await props.searchParams;
  const [allowed, chosen, today, rating, adjustments] =
    actor === null
      ? [null, null, null, null, []]
      : await Promise.all([
          Promise.all(
            GAMES.map((g) => entitlements().can(actor.userId, g.capability)),
          ),
          preferences().get(actor.userId),
          quizzes().dailyStatus(actor.userId),
          // P3-W16-S04 (MATCH-2): the one quick-game rating, as the worker last set it.
          playerRatings().of(actor.userId),
          // P3-W18-S02 (§6.9): confirmed fair-play penalties, shown with it.
          playerRatings().adjustments(actor.userId),
        ]);
  const signedIn = actor !== null;
  // P3-W16-S04 (Q-P3-23): the sprint's live 1v1, with both games on the plan and live
  // games configured.
  const live = gameEnv() !== null && allowedFor(allowed, "play.live") === true;
  // P5-W32, P6-W42 (MATCH-7): the lobbies' next ranked window and the player's
  // registration in it, for the battles on their plan.
  const lld = live && allowedFor(allowed, "play.battle") === true;
  const hld = signedIn && allowedFor(allowed, "play.hld") === true;
  const now = new Date();
  // None while ranked play is hidden (ADR-0063, PROPOSED).
  const [next] =
    LEAGUES_AND_RANKED_SHOWN && (lld || hld)
      ? windowsFrom(now, windowTimeZone())
      : [];
  const [lldIn, hldIn] =
    actor === null || next === undefined
      ? [null, null]
      : await Promise.all([
          lld ? battleWindows().registration(next, actor.userId) : null,
          hld ? hldWindows().registration(next, actor.userId) : null,
        ]);
  // ADR-0045: the player's weekly league, for accounts on a plan with it (guests
  // aren't in leagues, ADR-0029); none while leagues are hidden (ADR-0063, PROPOSED).
  const league =
    !LEAGUES_AND_RANKED_SHOWN ||
    actor === null ||
    actor.isGuest ||
    !(await entitlements().can(actor.userId, "play.league"))
      ? null
      : await leagueNow(actor.userId, now);
  const way = (game: Game) =>
    wayIn(game, allowedFor(allowed, game.capability), signedIn, live, today);
  const ranked = [
    ...(lld
      ? [{ game: "lld" as const, registered: lldIn?.battleMode ?? null }]
      : []),
    ...(hld
      ? [{ game: "hld" as const, registered: hldIn?.battleMode ?? null }]
      : []),
  ];
  const rail =
    actor === null ? undefined : (
      <>
        {league === null ? null : (
          <LeagueCard {...league} userId={actor.userId} />
        )}
        {next === undefined || ranked.length === 0 ? null : (
          <RankedBattles
            at={next.toISOString()}
            status={windowStatus(next, now)}
            games={ranked}
          />
        )}
        {rating === null ? null : (
          <RatingCard rating={rating} adjustments={adjustments} />
        )}
        {today === null ? null : <DailyRailCard status={today} />}
      </>
    );
  // The hero's big button: a sprint, the quickest way in, for a player who can start
  // one; a visitor is pointed at the guest form (owner, 2026-12-03).
  const sprintGame = QUICK.find((g) => g.capability === "play.sprint");
  const heroWay = sprintGame === undefined ? null : way(sprintGame);
  return (
    <Page
      tab="play"
      firstName={chosen?.firstName ?? null}
      rail={rail}
      railLabel="Your games"
      // Owner (2026-12-03): the lobby uses the width a wide screen has, as Home does.
      wide
      className="flex flex-col gap-6 lg:gap-7"
    >
      {/* Owner (2026-12-03): an arcade lobby's hero, "Ready to play?", with shapes
          floating round it. */}
      <header className="relative overflow-hidden rounded-[28px] border border-hairline bg-linear-120 from-(--review-tint) via-(--distributed-systems-tint) to-(--system-design-tint) px-5 pt-5 pb-6 shadow-card lg:px-8 lg:pt-7 lg:pb-8">
        <HeroShapes />
        <Confetti />
        <div className="relative">
          <p className="inline-flex items-center gap-2 rounded-full bg-card/80 px-3 py-1 text-xs font-bold tracking-[0.08em] text-(--review-line) uppercase shadow-card">
            Ready to play?
          </p>
          <h1 className="mt-3 text-[44px] leading-none font-extrabold tracking-[-0.04em] lg:text-[60px]">
            Play
          </h1>
          <p className="mt-2 max-w-[19rem] text-ink-soft sm:max-w-md lg:text-[17px]">
            Quick games on what you read. What you miss comes back as reading.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {heroWay?.kind === "start" ? (
              <form action={heroWay.action}>
                <button
                  type="submit"
                  className={`group flex h-12 cursor-pointer items-center gap-2.5 rounded-2xl bg-ink px-6 text-[17px] font-bold text-page ${SQUISH}`}
                >
                  <span className="motion-safe:group-hover:animate-play-wiggle">
                    {TRIANGLE}
                  </span>
                  Play a quick sprint
                </button>
              </form>
            ) : actor === null ? (
              <a
                href="#play-as-guest"
                className={`flex h-12 items-center gap-2.5 rounded-2xl bg-ink px-6 text-[17px] font-bold text-page ${SQUISH}`}
              >
                {TRIANGLE}
                Jump in as a guest
              </a>
            ) : null}
            {/* P3-W17-S03: a private live match by link. */}
            {live ? (
              <Link href="/play/challenge" className={`h-12 ${QUIET}`}>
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
                  <circle cx="9" cy="8" r="4" />
                  <path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M19 8v6M16 11h6" />
                </svg>
                Challenge a friend
              </Link>
            ) : null}
            {/* P3-W14-S06 (§6.7): every board, for players signed in or guests. Wide
                screens have it in the rating card beside. */}
            {actor === null ? null : (
              <Link href="/play/boards" className={`h-12 lg:hidden ${QUIET}`}>
                Boards
              </Link>
            )}
          </div>
          {rating === null ? null : (
            <p className="mt-4 inline-flex items-center gap-3 rounded-full bg-card/80 px-3.5 py-1.5 text-sm font-semibold tabular-nums lg:hidden">
              <span className={SHIMMER}>Rating {Math.round(rating)}</span>
              {/* P3-W16-S06 (Q-P3-13): this month's quick-game season. */}
              <Link
                href="/play/boards?game=season"
                className="underline underline-offset-2"
              >
                Season board
              </Link>
            </p>
          )}
          <Adjustments list={adjustments} className="lg:hidden" />
        </div>
      </header>
      {/* ADR-0045: phones reach Leagues from here; wide screens have it in the rail. */}
      {actor === null || league === null ? null : (
        <LeagueCard {...league} userId={actor.userId} className="lg:hidden" />
      )}
      {actor?.isGuest === true ? (
        <p className="text-sm text-ink-muted">
          <Link href="/sign-up" className="underline underline-offset-2">
            Sign up to keep your progress
          </Link>
        </p>
      ) : null}
      {/* Start found nothing the player wasn't asked this week (Q-P3-04). */}
      {sprint === "none" ? (
        <p role="status" className="rounded-2xl bg-well px-4 py-3 text-sm">
          You&apos;ve answered every question we have this week. New ones arrive
          as articles come in.
        </p>
      ) : null}
      {estimation === "none" ? (
        <p role="status" className="rounded-2xl bg-well px-4 py-3 text-sm">
          You&apos;ve answered every estimation question we have this week. Try
          again in a few days.
        </p>
      ) : null}
      {daily === "none" ? (
        <p role="status" className="rounded-2xl bg-well px-4 py-3 text-sm">
          There&apos;s no daily challenge today.
        </p>
      ) : null}
      {/* Phones: every game as a big tile with its way in. */}
      <div className="flex flex-col gap-4 lg:hidden">
        <p className={EYEBROW}>Quick games</p>
        <ul className="grid gap-4 sm:grid-cols-2">
          {QUICK.map((game) => {
            const gameWay = way(game);
            return (
              <li key={game.name}>
                <Tile game={game} live={isLive(gameWay)}>
                  <h2 className="text-title">{game.name}</h2>
                  <p className="text-sm font-semibold">{game.format}</p>
                  <p className="text-sm text-ink-muted">{game.win}</p>
                  <Action way={gameWay} />
                </Tile>
              </li>
            );
          })}
        </ul>
        <section aria-label="Battles" className="contents">
          <p className={`mt-2 ${EYEBROW}`}>Design battles</p>
          <ul className="grid gap-4 sm:grid-cols-2">
            {BATTLES.map((game) => (
              <li key={game.name}>
                <Tile game={game} corner={game.minutes}>
                  <h2 className="text-title">{game.name}</h2>
                  <p className="text-sm font-semibold">
                    {battleCopy(game).format}
                  </p>
                  <p className="text-sm text-ink-muted">{game.win}</p>
                  <Action way={way(game)} />
                </Tile>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {/* Wide screens: the design's Play hub, as an arcade cabinet. */}
      <Card className="hidden flex-col gap-4 p-[21px] lg:flex">
        <div className="flex items-center justify-between gap-4">
          <h2 className="flex items-center gap-2.5 text-[20px] font-extrabold tracking-[-0.02em]">
            <span
              aria-hidden="true"
              className="flex size-9 items-center justify-center rounded-xl bg-(--review-tint) text-(--review-line) motion-safe:animate-play-bob"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 11h4M8 9v4M15 12h.01M18 10h.01" />
                <path d="M17.3 5H6.7a4 4 0 0 0-4 3.6L2 15a3 3 0 0 0 5.3 2l1.4-2h6.6l1.4 2A3 3 0 0 0 22 15l-.7-6.4A4 4 0 0 0 17.3 5z" />
              </svg>
            </span>
            Quick games
          </h2>
          <p className="text-[13px] text-ink-muted">Pick a mode, then play</p>
        </div>
        <QuickGames
          games={QUICK.flatMap((game) =>
            game.web === undefined
              ? []
              : [quickGame(game, game.web, way(game))],
          )}
        />
      </Card>
      <section
        aria-label="Design battles"
        className="hidden flex-col gap-3.5 lg:flex"
      >
        <div className="flex items-baseline justify-between">
          <h2 className="text-[20px] font-extrabold tracking-[-0.02em]">
            Design battles
          </h2>
          <p className="text-[13px] text-ink-muted">Casual matches any time</p>
        </div>
        <ul className="grid grid-cols-2 gap-4">
          {BATTLES.map((game) => (
            <li key={game.name}>
              <BattleCard game={game} way={way(game)} />
            </li>
          ))}
        </ul>
      </section>
      {actor === null ? (
        <Card className="flex flex-col gap-4 p-5">
          <h2 id="play-as-guest" className="text-title scroll-mt-6">
            Play without an account
          </h2>
          <GuestForm />
          <p className="text-sm">
            Or{" "}
            <Link href="/join" className="font-semibold underline">
              join
            </Link>{" "}
            or{" "}
            <Link href="/sign-in" className="font-semibold underline">
              sign in
            </Link>
            .
          </p>
        </Card>
      ) : null}
    </Page>
  );
}

const EYEBROW = "text-xs font-bold tracking-[0.08em] text-ink-muted uppercase";
// A number with a light stripe sweeping across it now and then. At rest (and with
// reduced motion) the gradient's first third shows: plain ink.
const SHIMMER =
  "bg-[linear-gradient(100deg,var(--ink)_45%,var(--distributed-systems-left)_50%,var(--ink)_55%)] [background-size:300%_100%] bg-clip-text text-transparent motion-safe:animate-play-shimmer";

// The hero's floating shapes, one per kind of game, each bobbing on its own beat.
// Fewer on phones, where the words need the room.
function HeroShapes() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      <svg
        viewBox="8 6 24 26"
        className="absolute top-5 right-5 size-14 [--play-tilt:6deg] motion-safe:animate-play-bob lg:top-7 lg:right-10 lg:size-20"
      >
        <path d="M20 6 32 12 20 18 8 12z" fill="var(--system-design-top)" />
        <path d="M8 12 20 18v14L8 26z" fill="var(--system-design-left)" />
        <path d="M20 18 32 12v14L20 32z" fill="var(--system-design-right)" />
      </svg>
      <svg
        viewBox="0 0 64 72"
        className="absolute top-12 right-24 size-9 [--play-tilt:-8deg] motion-safe:animate-play-bob motion-safe:[animation-delay:-2s] lg:top-10 lg:right-40 lg:size-12"
      >
        <path
          d="M38 2 8 42h22l-6 28 32-42H34z"
          className="fill-live motion-safe:animate-play-flicker"
        />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="absolute right-12 bottom-6 hidden size-12 [--play-tilt:-4deg] motion-safe:animate-play-bob motion-safe:[animation-delay:-4s] sm:block lg:right-24 lg:size-16"
      >
        <circle cx="12" cy="13" r="9" fill="var(--distributed-systems-top)" />
        <circle cx="12" cy="13" r="6" fill="var(--card)" />
        <path
          d="M12 13V8.5"
          stroke="var(--distributed-systems-right)"
          strokeWidth="2"
          strokeLinecap="round"
          className="origin-[12px_13px] motion-safe:animate-play-tick"
        />
        <rect
          x="10"
          y="1.5"
          width="4"
          height="2.5"
          rx="1"
          fill="var(--distributed-systems-right)"
        />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="absolute right-60 bottom-8 hidden size-11 [--play-tilt:10deg] motion-safe:animate-play-bob motion-safe:[animation-delay:-1s] lg:block"
      >
        <rect
          x="3"
          y="11"
          width="5"
          height="10"
          rx="1.5"
          fill="var(--databases-top)"
        />
        <rect
          x="10"
          y="4"
          width="5"
          height="17"
          rx="1.5"
          fill="var(--databases-left)"
        />
        <rect
          x="17"
          y="8"
          width="5"
          height="13"
          rx="1.5"
          fill="var(--databases-right)"
        />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="absolute top-6 right-72 hidden size-8 [--play-tilt:-12deg] motion-safe:animate-play-bob motion-safe:[animation-delay:-3s] lg:block"
      >
        <path d="M12 3 20 9 12 21 4 9z" fill="var(--review-left)" />
        <path d="M12 3 20 9H4z" fill="var(--review-top)" />
      </svg>
    </span>
  );
}

// A game's tile: its gradient band with the art bobbing in it (and the LIVE badge or
// a corner chip), then its words. It lifts and tilts under the pointer.
function Tile({
  game,
  live = false,
  corner,
  children,
}: {
  game: Game;
  live?: boolean;
  corner?: string;
  children: ReactNode;
}) {
  return (
    <div className="group flex h-full flex-col overflow-hidden rounded-[26px] border border-hairline bg-card shadow-card hover:shadow-[0_14px_32px_var(--shadow)] motion-safe:transition-[translate,rotate,box-shadow] motion-safe:duration-200 motion-safe:hover:-translate-y-1 motion-safe:hover:-rotate-[0.6deg]">
      <div
        className={`relative flex h-28 shrink-0 items-center justify-center overflow-hidden ${game.stage}`}
      >
        <Confetti />
        <span
          aria-hidden="true"
          className="relative motion-safe:transition-[scale] motion-safe:duration-300 motion-safe:group-hover:scale-110"
        >
          <span className="block [--play-tilt:-3deg] motion-safe:animate-play-bob">
            {game.art}
          </span>
        </span>
        {live ? <LiveBadge className="absolute top-3 left-3" /> : null}
        {corner === undefined ? null : (
          <span className="absolute top-3 right-3 rounded-full bg-card px-2.5 py-1 text-xs font-semibold shadow-card">
            {corner}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5">{children}</div>
    </div>
  );
}

// Phones: a game card's way in.
function Action({ way }: { way: Way }) {
  switch (way.kind) {
    case "note":
      return <p className="mt-auto pt-2 text-sm text-ink-muted">{way.text}</p>;
    case "live":
      return (
        <Link href={way.href} className={`mt-auto self-start ${ACT}`}>
          Play live
        </Link>
      );
    case "battle":
      return (
        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          <Link href={way.href} className={ACT}>
            Battle
          </Link>
        </div>
      );
    case "daily":
      return <DailyPlay status={way.status} />;
    case "start":
      return (
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
          <form action={way.action}>
            <button type="submit" className={`cursor-pointer ${ACT}`}>
              {way.label}
            </button>
          </form>
          {way.live === null ? null : (
            <Link href={way.live} className={QUIET}>
              <LiveDot />
              Play 1v1 live
            </Link>
          )}
        </div>
      );
  }
}

// Wide screens: a quick game's tile and panel, with its ways in made here so the
// server's start actions stay on the server. Keyed: they reach the client inside the
// games array, where React checks elements for keys.
function quickGame(
  game: Quick,
  web: NonNullable<Quick["web"]>,
  way: Way,
): QuickGame {
  const solo =
    way.kind === "start" ? (
      <form key="solo" action={way.action} className="shrink-0">
        <button type="submit" className={PLAY}>
          {TRIANGLE}
          Play solo
        </button>
      </form>
    ) : null;
  const liveHref =
    way.kind === "start" ? way.live : way.kind === "live" ? way.href : null;
  return {
    name: game.name,
    format: web.format,
    about: web.about,
    icon: <Fragment key="icon">{game.icon}</Fragment>,
    tint: game.tint,
    panel: game.stage,
    art: <Fragment key="art">{game.art}</Fragment>,
    solo,
    live:
      liveHref === null ? null : (
        <Link key="live" href={liveHref} className={PLAY}>
          {TRIANGLE}
          Play 1v1 live
        </Link>
      ),
    note: way.kind === "note" ? way.text : "",
  };
}

function BattleCard({ game, way }: { game: Battle; way: Way }) {
  return (
    <Tile game={game} corner={game.minutes}>
      <h3 className="text-[19px] leading-snug font-extrabold tracking-[-0.01em]">
        {game.name}
      </h3>
      <p className="text-[13px] leading-snug text-ink-muted">
        {battleCopy(game).blurb}
      </p>
      <div className="mt-auto flex items-center gap-5 pt-3">
        {way.kind === "battle" ? (
          <>
            <Link href={way.href} className={OUTLINE}>
              Find a match
            </Link>
            <Link
              href={way.practice}
              className={`group/practice flex items-center gap-1.5 text-[15px] font-semibold text-ink-soft hover:text-ink ${FOCUS}`}
            >
              Practice
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-4 motion-safe:transition-[translate] motion-safe:group-hover/practice:translate-x-0.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </Link>
          </>
        ) : (
          <p className="text-sm text-ink-muted">
            {way.kind === "note" ? way.text : null}
          </p>
        )}
      </div>
    </Tile>
  );
}

function Adjustments({
  list,
  className = "",
}: {
  list: { penalty: number; playedAt: Date }[];
  className?: string;
}) {
  return list.map((a) => (
    <p
      key={a.playedAt.toISOString()}
      className={`mt-1 text-sm text-ink-muted tabular-nums ${className}`}
    >
      Fair-play adjustment:{" "}
      {a.penalty > 0
        ? `−${String(Math.round(a.penalty))}`
        : "no rating removed"}{" "}
      (match of{" "}
      {a.playedAt.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })}
      )
    </p>
  ));
}

const RAIL =
  "relative flex flex-col gap-3 overflow-hidden rounded-[22px] border border-hairline bg-card p-[18px] shadow-card";
const RAIL_BUTTON = `flex h-9 flex-1 items-center justify-center rounded-[10px] bg-well text-sm font-semibold hover:bg-track motion-safe:transition-[translate,background-color] motion-safe:active:translate-y-px ${FOCUS}`;

function RatingCard({
  rating,
  adjustments,
}: {
  rating: number;
  adjustments: { penalty: number; playedAt: Date }[];
}) {
  return (
    <section aria-label="Rating" className={RAIL}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full bg-(--distributed-systems-tint)"
      />
      <div className="relative flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-(--distributed-systems-tint)">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-[22px] [--play-tilt:-6deg] motion-safe:animate-play-bob"
          >
            <path
              d="M12 3 20 9 12 21 4 9z"
              fill="var(--distributed-systems-left)"
            />
            <path d="M12 3 20 9H4z" fill="var(--distributed-systems-top)" />
          </svg>
        </span>
        <div className="flex-1">
          <p className="text-[15px] leading-tight font-semibold">Rating</p>
          <p className="text-xs text-ink-muted">Quick games</p>
        </div>
        <span
          className={`text-[30px] leading-none font-extrabold tracking-[-0.03em] tabular-nums ${SHIMMER}`}
        >
          {Math.round(rating)}
        </span>
      </div>
      <Adjustments list={adjustments} className="mt-0 text-[13px]" />
      <div className="flex gap-2">
        <Link href="/play/boards?game=season" className={RAIL_BUTTON}>
          Season board
        </Link>
        <Link href="/play/boards" className={RAIL_BUTTON}>
          Boards
        </Link>
      </div>
    </section>
  );
}

async function leagueNow(userId: string, now: Date) {
  const week = leagueWeek(now, windowTimeZone());
  const { tier, cohort } = await leagues().standing(
    userId,
    week.start,
    week.todayFrom,
  );
  return { tier, cohort, left: timeLeft(now, week.endsAt) };
}

// §6.3, Q-P3-07: the daily challenge, a dot a day for the last week of its streak, and
// today's way in or result. The kept days pop in one after another (owner, 2026-12-03).
function DailyRailCard({ status }: { status: DailyStatus }) {
  const { today, streak } = status;
  const days = Math.min(streak.days, 7);
  return (
    <section aria-label="Daily challenge" className={RAIL}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-(--review-tint) text-(--review-line) [--play-tilt:4deg] motion-safe:animate-play-bob">
          {QUICK[0]?.icon}
        </span>
        <div>
          <h2 className="text-[15px] leading-tight font-semibold">
            Daily challenge
          </h2>
          <p className="mt-0.5 text-xs leading-snug text-ink-muted">
            Same set for everyone, one attempt
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="flex gap-1">
          {Array.from({ length: 7 }, (_, i) => (
            <span
              key={i}
              style={{ animationDelay: `${String(i * 70)}ms` }}
              className={`size-[11px] rounded-full motion-safe:animate-play-pop ${i < days ? "bg-go shadow-[0_0_0_3px_var(--go-soft)]" : "border-[1.5px] border-ink-muted"}`}
            />
          ))}
        </span>
        <span className="text-[13px] font-semibold">
          {streakText(streak) ?? "No streak yet"}
        </span>
      </div>
      <div className="flex flex-col gap-2.5 rounded-xl bg-well px-3 py-2.5 text-[13px] leading-snug text-ink-soft">
        {today === "none" ? (
          <p>
            No challenge today. Your score shares as a card that keeps the
            questions hidden.
          </p>
        ) : today === "open" || !today.finished ? (
          <>
            <p>Your score shares as a card that keeps the questions hidden.</p>
            <form action={startDailyAction}>
              <button
                type="submit"
                className={`h-10 w-full cursor-pointer rounded-[10px] bg-ink text-sm font-semibold text-page ${SQUISH}`}
              >
                {today === "open"
                  ? "Start today's challenge"
                  : "Carry on with today's challenge"}
              </button>
            </form>
          </>
        ) : (
          <p>
            Today: {today.points} points ·{" "}
            <a
              href={`/quiz/${today.attemptId}/results`}
              className="font-semibold text-ink underline underline-offset-2"
            >
              See your results
            </a>
          </p>
        )}
      </div>
    </section>
  );
}
