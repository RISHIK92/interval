import type { ReactNode } from "react";
import Link from "next/link";
import {
  entitlements,
  follows,
  leagues,
  playerCountries,
  playerUniversities,
  progress,
  usernames,
} from "../../server/container";
import type { LearnerState, Topic } from "@interval/db";
import type { ConceptsByTopic } from "../../server/ports";
import { countryName } from "../../server/countries";
import { TIER_NAMES } from "../../server/leagues";
import { GOAL_TEXT, LEVEL_NAMES, TOPIC_NAMES } from "../ChoicesFields";
import { TabBar } from "../TabBar";
import { buttonClass } from "../ui/Button";
import { Card } from "../ui/Card";
import { PAGE_TITLE } from "../ui/Page";
import { LEAGUES_AND_RANKED_SHOWN } from "../competitive";
import { STATE_WORDS } from "../learnerState";
import { profileAccount } from "./account";
import { FriendsSection } from "./FriendsSection";

export const dynamic = "force-dynamic";

// A topic's colour from the design's topic family (tint, line, left).
const topicVar = (topic: Topic, role: "tint" | "line" | "left") =>
  `var(--${topic}-${role})`;

// Profile (owner, 2026-12-03): who the player is and what they know (§3.1 learner
// state, Q-P2-04), their goals and their friends. What they set lives in Settings.
export default async function ProfilePage(props: {
  searchParams: Promise<{ saved?: string; pq?: string; friend?: string }>;
}) {
  const { actor, chosen, me } = await profileAccount("/profile");
  const { saved, pq, friend } = await props.searchParams;
  // Usernames are 20 characters at most.
  const people = (pq ?? "").trim().toLowerCase().slice(0, 20);
  const [concepts, country, university, followingList, followerList, found] =
    await Promise.all([
      progress().concepts(actor.userId),
      playerCountries().get(actor.userId),
      playerUniversities().get(actor.userId),
      follows().following(actor.userId),
      follows().followers(actor.userId),
      // One more than shown, as the player may be among them.
      people.length >= 2
        ? usernames().search(people, 21)
        : Promise.resolve(null),
    ]);
  // ADR-0045 (Profile, web): the header's league, on a plan with leagues; none while
  // leagues are hidden (ADR-0063, PROPOSED).
  const league =
    LEAGUES_AND_RANKED_SHOWN &&
    (await entitlements().can(actor.userId, "play.league"))
      ? await leagues().tier(actor.userId)
      : null;
  const name = chosen.firstName ?? null;
  return (
    <main className="px-4 pt-6 pb-24 lg:pt-7 lg:pr-8 lg:pb-12 lg:pl-[14.5rem]">
      {/* Phones reach Profile from a header and leave by Back; wide screens keep the sidebar. */}
      <div className="hidden lg:block">
        <TabBar current="profile" firstName={name} />
      </div>
      {/* Phones: one column in the markup's order (hero, stats, Library, goals, concepts,
        friends). Wide screens: the concepts on the left, goals and friends on the right. */}
      <div className="mx-auto flex max-w-xl flex-col gap-5 lg:grid lg:max-w-[1040px] lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:grid-rows-[auto_auto_auto_1fr] lg:items-start">
        <Link
          href="/"
          aria-label="Back to your feed"
          className="flex size-10 items-center justify-center rounded-full border border-hairline bg-page lg:hidden"
        >
          <Glyph path="M15 5l-7 7 7 7" className="size-5" />
        </Link>

        <Card className="overflow-hidden lg:col-span-2 lg:row-start-1">
          <div
            aria-hidden="true"
            className="h-24 lg:h-28"
            style={{
              background:
                "linear-gradient(120deg, var(--distributed-systems-tint), var(--review-tint) 55%, var(--system-design-tint))",
            }}
          />
          <div className="px-5 pb-5 lg:px-7 lg:pb-6">
            <div className="-mt-10 flex items-end justify-between gap-3 lg:-mt-12">
              <span
                aria-hidden="true"
                className="flex size-20 items-center justify-center rounded-full border-4 border-card text-3xl font-bold text-page lg:size-24 lg:text-4xl"
                style={{
                  background:
                    "linear-gradient(135deg, var(--distributed-systems-left), var(--review-right))",
                }}
              >
                {(name ?? me.username).charAt(0).toUpperCase()}
              </span>
              <Link
                href="/profile/settings"
                className={`${buttonClass("secondary")} gap-2 px-4 py-2 text-sm`}
              >
                <Glyph
                  className="size-4"
                  path={
                    <>
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                    </>
                  }
                />
                Settings
              </Link>
            </div>
            <h1 className={`mt-3 ${PAGE_TITLE}`}>
              {name ?? `@${me.username}`}
            </h1>
            {name === null ? null : (
              <p className="mt-0.5 text-[15px] text-ink-muted">
                @{me.username}
              </p>
            )}
            {league === null &&
            country.country === null &&
            university.university === null ? null : (
              <ul className="mt-3 flex flex-wrap gap-2">
                {league === null ? null : (
                  <Chip icon="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3">
                    {TIER_NAMES[league]} league
                  </Chip>
                )}
                {country.country === null ? null : (
                  <Chip
                    icon={
                      <>
                        <circle cx="12" cy="12" r="9" />
                        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
                      </>
                    }
                  >
                    {countryName(country.country)}
                  </Chip>
                )}
                {university.university === null ? null : (
                  <Chip icon="M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6">
                    {university.university.name}
                  </Chip>
                )}
              </ul>
            )}
          </div>
        </Card>

        <Stats concepts={concepts} />

        {/* ADR-0064 (owner, 2026-12-01): Reels took Library's phone tab, so phones reach
          Library from here; wide screens keep it in the sidebar. */}
        <Link
          href="/library"
          className="flex items-center gap-3 rounded-3xl border border-hairline bg-card px-5 py-4 shadow-card lg:hidden"
        >
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-(--databases-tint) text-(--databases-line)"
          >
            <Glyph path="M5 4v16M9 4v16M13 5l4 15" className="size-5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-semibold text-ink">Library</span>
            <span className="text-[13px] text-ink-muted">
              Saved, history and notes
            </span>
          </span>
          <Glyph path="M9 5l7 7-7 7" className="size-5 text-ink-muted" />
        </Link>

        <Card className="p-5 lg:col-start-2 lg:row-start-3 lg:p-6">
          <section aria-labelledby="goals-heading">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="goals-heading" className="text-section">
                Your goals
              </h2>
              <Link
                href="/profile/settings#choices"
                className="text-sm font-semibold text-select"
              >
                Change
              </Link>
            </div>
            {chosen.goals.length === 0 ? (
              <p className="text-sm text-ink-muted">No goal picked yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {chosen.goals.map((goal) => {
                  const [title, detail, topic] = GOAL_TEXT[goal];
                  return (
                    <li
                      key={goal}
                      className="flex items-center gap-3 rounded-2xl px-4 py-3"
                      style={{ background: topicVar(topic, "tint") }}
                    >
                      <span className="flex min-w-0 flex-col">
                        <span
                          className="font-semibold"
                          style={{ color: topicVar(topic, "line") }}
                        >
                          {title}
                        </span>
                        <span className="text-[13px] text-ink-soft">
                          {detail}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 text-[13px] text-ink-muted">
              {chosen.topics.map((t) => TOPIC_NAMES[t]).join(", ")}
              {chosen.topics.length > 0 ? " · " : ""}
              {LEVEL_NAMES[chosen.level]}
            </p>
          </section>
        </Card>

        <ConceptsCard concepts={concepts} />

        <div className="lg:col-start-2 lg:row-start-4">
          <FriendsSection
            me={me}
            userId={actor.userId}
            query={pq ?? ""}
            found={found}
            following={followingList}
            followers={followerList}
            notice={saved}
            problem={friend}
          />
        </div>
      </div>
    </main>
  );
}

function Glyph({ path, className }: { path: ReactNode; className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {typeof path === "string" ? <path d={path} /> : path}
    </svg>
  );
}

function Chip({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-well px-3 py-1 text-[13px] font-semibold text-ink-soft">
      <Glyph path={icon} className="size-3.5" />
      <span className="truncate">{children}</span>
    </li>
  );
}

// Owner, 2026-12-03: the concepts at a glance, counted from the same list the concepts
// card shows. A due card is counted under its state and again as due (P2-W9-S04).
function Stats({ concepts }: { concepts: ConceptsByTopic[] }) {
  const all = concepts.flatMap((group) => group.concepts);
  const count = (state: LearnerState) =>
    all.filter((concept) => concept.state === state).length;
  const tiles: { label: string; value: number; mark: ReactNode }[] = [
    {
      label: STATE_WORDS.mastered,
      value: count("mastered"),
      mark: <StateDot state="mastered" />,
    },
    {
      label: STATE_WORDS.practiced,
      value: count("practiced"),
      mark: <StateDot state="practiced" />,
    },
    {
      label: STATE_WORDS.explored,
      value: count("explored"),
      mark: <StateDot state="explored" />,
    },
    {
      label: STATE_WORDS.due_for_review,
      value: all.filter(
        (concept) => concept.due || concept.state === "due_for_review",
      ).length,
      mark: (
        <span
          aria-hidden="true"
          className="flex size-6 items-center justify-center rounded-full bg-(--review-tint) text-(--review-line)"
        >
          <Glyph
            path={
              <>
                <circle cx="12" cy="12" r="8" />
                <path d="M12 8v4l2.5 2.5" />
              </>
            }
            className="size-3.5"
          />
        </span>
      ),
    },
  ];
  return (
    <ul
      aria-label="Your concepts at a glance"
      className="grid grid-cols-2 gap-3 lg:col-span-2 lg:row-start-2 lg:grid-cols-4 lg:gap-4"
    >
      {tiles.map((tile) => (
        <li
          key={tile.label}
          className="flex flex-col gap-1 rounded-[22px] border border-hairline bg-card px-4 py-3.5 shadow-card"
        >
          <span className="flex items-center justify-between gap-2">
            <span className="text-[28px] leading-none font-bold tracking-[-0.02em] tabular-nums">
              {tile.value}
            </span>
            {tile.mark}
          </span>
          <span className="text-[13px] font-semibold text-ink-muted">
            {tile.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Q-P2-04, P2-W7-S02: what reading has explored, by topic, each with its state in words
// (P2-W9-S03, never colour alone) and whether it's due (P2-W9-S04). Each topic's bar is
// its mastered share (owner, 2026-12-03).
function ConceptsCard({ concepts }: { concepts: ConceptsByTopic[] }) {
  return (
    <Card className="p-5 lg:col-start-1 lg:row-span-2 lg:row-start-3 lg:p-6">
      <section aria-labelledby="concepts-heading" className="flex flex-col">
        <h2 id="concepts-heading" className="text-section">
          Your concepts
        </h2>
        {concepts.length === 0 ? (
          <p className="mt-2 text-ink-muted">
            Complete an article, or take Test 60s, to start: the concepts it
            covers show up here.
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-6">
            {concepts.map((group) => {
              const mastered = group.concepts.filter(
                (concept) => concept.state === "mastered",
              ).length;
              const share = (mastered / group.concepts.length) * 100;
              return (
                <div key={group.topic}>
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="size-3 shrink-0 rounded-full"
                      style={{ background: topicVar(group.topic, "left") }}
                    />
                    <h3 className="flex-1 font-semibold">
                      {TOPIC_NAMES[group.topic]}
                    </h3>
                    <span className="text-[13px] font-semibold text-ink-muted tabular-nums">
                      {mastered} of {group.concepts.length} mastered
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="mt-2 h-1.5 overflow-hidden rounded-full bg-track"
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${String(share)}%`,
                        background: topicVar(group.topic, "left"),
                      }}
                    />
                  </div>
                  <ul className="mt-2 divide-y divide-hairline">
                    {group.concepts.map((concept) => (
                      <li
                        key={concept.slug}
                        className="flex min-h-11 items-center gap-3 py-2"
                      >
                        <StateDot state={concept.state} />
                        <span className="min-w-0 flex-1 text-[15px] font-medium">
                          {concept.name}
                        </span>
                        <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 text-[13px] font-semibold">
                          <span
                            className={
                              concept.state === "mastered"
                                ? "text-go-text"
                                : "text-ink-muted"
                            }
                          >
                            {STATE_WORDS[concept.state]}
                          </span>
                          {concept.due ? (
                            <span className="rounded-full bg-(--review-tint) px-2 py-0.5 text-(--review-line)">
                              <span className="sr-only">· </span>Due for review
                            </span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </Card>
  );
}

// A concept's learner state as the web design's skill dot (§3.1): a tick once mastered,
// a select ring while practiced, an empty ring when only explored. The words stay beside it.
function StateDot({ state }: { state: LearnerState }) {
  const look =
    state === "mastered"
      ? "bg-go text-page"
      : state === "practiced"
        ? "border-2 border-select bg-select/10"
        : "border-[1.5px] border-hairline-strong";
  return (
    <span
      aria-hidden="true"
      className={`flex size-6 shrink-0 items-center justify-center rounded-full ${look}`}
    >
      {state === "mastered" ? (
        <Glyph path="m5 12.5 4.5 4.5L19 7.5" className="size-3 stroke-3" />
      ) : null}
    </span>
  );
}
