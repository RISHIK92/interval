import type { ReactNode } from "react";
import Link from "next/link";
import {
  entitlements,
  follows,
  githubAccounts,
  githubApp,
  leagues,
  progress,
} from "../../server/container";
import type { ConceptsByTopic } from "../../server/ports";
import { TIER_NAMES } from "../../server/leagues";
import { GOAL_TEXT, LEVEL_NAMES, TOPIC_NAMES } from "../../server/choice-names";
import { LEAGUES_AND_RANKED_SHOWN } from "../competitive";
import { STATE_WORDS } from "../learnerState";
import { startReviewAction } from "../quiz/actions";
import { profileAccount } from "./account";
import { Cube, ProfileFrame, topicVar } from "./ProfileFrame";

export const dynamic = "force-dynamic";

type Concept = ConceptsByTopic["concepts"][number];

// A card come due (P2-W9-S04), or a concept FSRS has marked due for review.
const isDue = (concept: Concept) =>
  concept.due || concept.state === "due_for_review";

const CARD = "rounded-3xl border border-hairline bg-card shadow-card";

// Profile's Progress tab (owner, 2026-12-03): who the player is and what they know (§3.1
// learner state, Q-P2-04), what's due, and their goals, GitHub and friends at a glance.
// What they choose is on Preferences, what they set on Settings.
export default async function ProfilePage(props: {
  searchParams: Promise<{ show?: string }>;
}) {
  const { actor, chosen, me } = await profileAccount("/profile");
  const { show } = await props.searchParams;
  const onlyDue = show === "due";
  const offered = githubApp() !== null;
  const [concepts, followingList, followerList, github] = await Promise.all([
    progress().concepts(actor.userId),
    follows().following(actor.userId),
    follows().followers(actor.userId),
    // P2-W12-S01 (§5H, ADR-0024): only where connecting GitHub is offered.
    offered ? githubAccounts().get(actor.userId) : Promise.resolve(null),
  ]);
  // ADR-0045 (Profile, web): the league, on a plan with leagues; none while leagues are
  // hidden (ADR-0063, PROPOSED).
  const league =
    LEAGUES_AND_RANKED_SHOWN &&
    (await entitlements().can(actor.userId, "play.league"))
      ? await leagues().tier(actor.userId)
      : null;
  const all = concepts.flatMap((group) => group.concepts);
  const due = all.filter(isDue);
  // The topics with something due, in the concepts' order.
  const dueTopics = concepts
    .filter((group) => group.concepts.some(isDue))
    .map((group) => TOPIC_NAMES[group.topic]);
  return (
    <ProfileFrame
      current="progress"
      firstName={chosen.firstName}
      username={me.username}
      chosen={chosen}
      action={
        <Link
          href="/profile/preferences"
          className="flex h-[46px] items-center rounded-full border-[1.5px] border-hairline-strong px-5 text-[15px] font-semibold hover:text-select"
        >
          Edit goals and topics
        </Link>
      }
    >
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[2_1_520px] flex-col gap-5">
          <ul
            aria-label="Your concepts at a glance"
            className="flex flex-wrap gap-3"
          >
            <Stat label="Concepts explored" value={all.length} />
            <Stat label="Due for review" value={due.length} review />
            <Stat
              label="Practiced"
              value={all.filter((c) => c.state === "practiced").length}
            />
          </ul>

          {/* ADR-0064 (owner, 2026-12-01): Reels took Library's phone tab, so phones reach
            Library from here; wide screens keep it in the sidebar. */}
          <Link
            href="/library"
            className={`${CARD} flex items-center gap-3 px-5 py-4 lg:hidden`}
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

          {due.length === 0 ? null : (
            <DueBanner count={due.length} topics={dueTopics} />
          )}

          <ConceptsCard
            concepts={concepts}
            onlyDue={onlyDue}
            total={all.length}
            due={due.length}
          />
        </div>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
          <section
            aria-labelledby="goals-heading"
            className={`${CARD} flex flex-col gap-4 p-6`}
          >
            <div className="flex items-center justify-between">
              <h2 id="goals-heading" className="text-[19px] font-bold">
                Your goals
              </h2>
              <Link
                href="/profile/preferences"
                className="py-2.5 text-[15px] font-semibold hover:text-select"
              >
                Edit
              </Link>
            </div>
            {chosen.goals.length === 0 ? (
              <p className="text-sm text-ink-muted">No goal picked yet.</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {chosen.goals.map((goal) => {
                  const [title, detail, topic] = GOAL_TEXT[goal];
                  return (
                    <li key={goal} className="flex items-center gap-3">
                      <span
                        className="flex size-11 shrink-0 items-center justify-center rounded-xl"
                        style={{ background: topicVar(topic, "tint") }}
                      >
                        <Cube family={topic} className="size-7" />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="text-base font-semibold">{title}</span>
                        <span className="text-[13px] text-ink-muted">
                          {detail}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex flex-col gap-2.5 border-t border-hairline pt-3.5">
              <span className="text-[13px] font-semibold text-ink-muted">
                Topics
              </span>
              <ul className="flex flex-wrap gap-1.5">
                {chosen.topics.map((topic) => (
                  <li
                    key={topic}
                    className="rounded-full px-3 py-1.5 text-sm font-medium"
                    style={{
                      background: topicVar(topic, "tint"),
                      color: topicVar(topic, "line"),
                    }}
                  >
                    {TOPIC_NAMES[topic]}
                  </li>
                ))}
              </ul>
              <span className="text-sm text-ink-soft">
                Level ·{" "}
                <strong className="font-semibold text-ink">
                  {LEVEL_NAMES[chosen.level]}
                </strong>
              </span>
            </div>
          </section>

          {league === null ? null : (
            <Row
              tint="bg-(--system-design-tint) text-(--system-design-line)"
              icon="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"
              title={`${TIER_NAMES[league]} league`}
              detail="Your league this week"
            />
          )}

          {offered ? (
            <Row
              tint="bg-(--databases-tint) text-(--databases-line)"
              icon={
                <>
                  <circle cx="6" cy="5" r="2" />
                  <circle cx="6" cy="19" r="2" />
                  <circle cx="18" cy="7" r="2" />
                  <path d="M6 7v10M18 9a6 6 0 0 1-6 6H6" />
                </>
              }
              title={github === null ? "GitHub" : "GitHub connected"}
              detail={
                github === null
                  ? "Connect it to tie picks to your stack"
                  : `@${github.login} · ${String(github.repositories.length)} ${github.repositories.length === 1 ? "repository" : "repositories"}`
              }
              link={{
                href: "/profile/settings#github",
                text: github === null ? "Connect" : "Manage",
              }}
            />
          ) : null}

          <Row
            tint="bg-(--distributed-systems-tint) text-(--distributed-systems-right)"
            icon={
              <>
                <circle cx="9" cy="8" r="3.5" />
                <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14a6 6 0 0 1 3 6" />
              </>
            }
            title={`${String(followingList.length)} following · ${String(followerList.length)} ${followerList.length === 1 ? "follower" : "followers"}`}
            detail="Follow people by username"
            link={{ href: "/profile/settings#friends", text: "Find" }}
          />
        </aside>
      </div>
    </ProfileFrame>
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

function Stat({
  label,
  value,
  review = false,
}: {
  label: string;
  value: number;
  review?: boolean;
}) {
  return (
    <li className="flex flex-[1_1_150px] flex-col rounded-[20px] border border-hairline bg-card px-5 py-[18px]">
      <span
        className={`text-[32px] leading-tight font-bold tracking-[-0.02em] tabular-nums ${review ? "text-(--review-right)" : ""}`}
      >
        {value}
      </span>
      <span className="text-sm text-ink-muted">{label}</span>
    </li>
  );
}

// The aside's one-line cards: GitHub, friends, the league.
function Row({
  tint,
  icon,
  title,
  detail,
  link,
}: {
  tint: string;
  icon: ReactNode;
  title: string;
  detail: string;
  link?: { href: string; text: string };
}) {
  return (
    <section className="flex items-center gap-3.5 rounded-3xl border border-hairline bg-card px-6 py-5">
      <span
        aria-hidden="true"
        className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${tint}`}
      >
        <Glyph path={icon} className="size-[22px]" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold tabular-nums">{title}</h2>
        <p className="text-[13px] text-ink-muted">{detail}</p>
      </div>
      {link === undefined ? null : (
        <Link
          href={link.href}
          className="py-2.5 text-[15px] font-semibold hover:text-select"
        >
          {link.text}
        </Link>
      )}
    </section>
  );
}

const listed = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

// P2-W9-S05 (Q-P2-17): what's due, and the review session over it (oldest first, as
// startReviewAction takes them).
function DueBanner({ count, topics }: { count: number; topics: string[] }) {
  return (
    <section
      aria-labelledby="due-heading"
      className="flex flex-wrap items-center gap-5 rounded-3xl bg-(--review-tint) px-6 py-6 lg:px-7"
    >
      <Cube family="review" className="size-16 shrink-0" />
      <div className="flex-[1_1_260px]">
        <h2
          id="due-heading"
          className="text-[22px] font-bold tracking-[-0.015em]"
        >
          {count} {count === 1 ? "concept is" : "concepts are"} due for review
        </h2>
        <p className="mt-1.5 text-[15px] leading-[1.45] text-ink-soft">
          {topics.length > 1 ? "Across" : "In"} {listed(topics)}. Oldest first.
        </p>
      </div>
      <form action={startReviewAction}>
        <button
          type="submit"
          className="flex h-[50px] cursor-pointer items-center gap-2 rounded-full bg-ink px-[26px] text-base font-semibold text-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5">
            <path d="M7 4.5v15l12-7.5z" fill="currentColor" />
          </svg>
          Start review
        </button>
      </form>
    </section>
  );
}

// Q-P2-04, P2-W7-S02: what reading has explored, by topic, each with its state in words
// (P2-W9-S03, never colour alone) and whether it's due (P2-W9-S04). The redesign (owner,
// 2026-12-03): plain rows, All or only Due (?show=due), and each topic's due count.
function ConceptsCard({
  concepts,
  onlyDue,
  total,
  due,
}: {
  concepts: ConceptsByTopic[];
  onlyDue: boolean;
  total: number;
  due: number;
}) {
  const groups = concepts
    .map((group) => ({
      ...group,
      dueCount: group.concepts.filter(isDue).length,
      shown: onlyDue ? group.concepts.filter(isDue) : group.concepts,
    }))
    .filter((group) => group.shown.length > 0);
  return (
    <section
      aria-labelledby="concepts-heading"
      className={`${CARD} px-5 pt-6 pb-3 lg:px-7`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="concepts-heading"
          className="text-[22px] font-bold tracking-[-0.015em]"
        >
          Your concepts
        </h2>
        {total === 0 ? null : (
          <nav
            aria-label="Show"
            className="flex gap-1 rounded-[14px] bg-well p-1"
          >
            <Filter href="/profile" on={!onlyDue} label="All" count={total} />
            <Filter
              href="/profile?show=due"
              on={onlyDue}
              label="Due"
              count={due}
            />
          </nav>
        )}
      </div>
      {total === 0 ? (
        <p className="mt-2 pb-3 text-ink-muted">
          Complete an article, or take Test 60s, to start: the concepts it
          covers show up here.
        </p>
      ) : groups.length === 0 ? (
        <p className="mt-2 pb-3 text-ink-muted">Nothing is due for review.</p>
      ) : (
        groups.map((group) => (
          <section key={group.topic} className="pt-[18px]">
            <div className="flex items-center gap-3 pb-2.5">
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-xl"
                style={{ background: topicVar(group.topic, "tint") }}
              >
                <Cube family={group.topic} className="size-7" />
              </span>
              <h3 className="flex-1 text-[17px] font-semibold">
                {TOPIC_NAMES[group.topic]}
              </h3>
              <span className="text-[13px] text-ink-muted tabular-nums">
                {group.dueCount === 0
                  ? "Nothing due"
                  : `${String(group.dueCount)} of ${String(group.concepts.length)} due`}
              </span>
            </div>
            <ul className="border-t border-hairline">
              {group.shown.map((concept) => (
                <li
                  key={concept.slug}
                  className="flex min-h-[52px] items-center gap-3 border-b border-hairline px-2 py-2"
                >
                  <span className="min-w-0 flex-1 text-base font-medium">
                    {concept.name}
                  </span>
                  <span className="flex shrink-0 flex-wrap justify-end gap-1.5 text-[13px] font-semibold">
                    {concept.due ? (
                      <span className="rounded-full bg-(--review-tint) px-2.5 py-1 text-(--review-line)">
                        <span className="sr-only">· </span>Due
                        <span className="sr-only"> for review</span>
                      </span>
                    ) : null}
                    <span className="rounded-full bg-well px-2.5 py-1 text-ink-soft">
                      <span className="sr-only">· </span>
                      {STATE_WORDS[concept.state]}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}

// All or Due as links, so the filter works without JavaScript; the page keeps its place.
function Filter({
  href,
  on,
  label,
  count,
}: {
  href: string;
  on: boolean;
  label: string;
  count: number;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={`flex h-10 items-center gap-1.5 rounded-[10px] px-3.5 text-sm font-semibold ${on ? "bg-lift text-ink shadow-card" : "text-ink-soft hover:text-ink"}`}
    >
      {label}
      <span className="font-medium text-ink-muted tabular-nums">{count}</span>
    </Link>
  );
}
