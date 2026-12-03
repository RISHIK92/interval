import type { ReactNode } from "react";
import type { Person } from "../../server/ports";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { FIELD } from "../ui/field";
import { followAction, searchableAction, unfollowAction } from "./actions";

// Fixed text per key: the query string picks which, never what it says.
const FRIEND_NOTICES: Record<string, string> = {
  followed: "Following.",
  unfollowed: "Unfollowed.",
  "search-on": "People can find you in search again.",
  "search-off":
    "You're hidden from people search. Anyone with your exact username can still follow you.",
};
const FRIEND_PROBLEMS: Record<string, string> = {
  nobody: "Nobody has that username.",
  self: "That's you.",
};

function FollowButton({ person, back }: { person: Person; back?: boolean }) {
  return (
    <form action={followAction}>
      <input type="hidden" name="userId" value={person.userId} />
      <Button
        type="submit"
        variant="secondary"
        aria-label={
          back === true
            ? `Follow back @${person.username}`
            : `Follow @${person.username}`
        }
        className="px-4 py-1.5 text-sm"
      >
        {back === true ? "Follow back" : "Follow"}
      </Button>
    </form>
  );
}

function UnfollowButton({ person }: { person: Person }) {
  return (
    <form action={unfollowAction}>
      <input type="hidden" name="userId" value={person.userId} />
      <Button
        type="submit"
        variant="secondary"
        aria-label={`Unfollow @${person.username}`}
        className="px-4 py-1.5 text-sm"
      >
        Unfollow
      </Button>
    </form>
  );
}

function PersonRow({
  person,
  children,
}: {
  person: Person;
  children: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-well text-sm font-bold text-ink-soft"
      >
        {person.username.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 truncate font-semibold">
        @{person.username}
      </span>
      {children}
    </li>
  );
}

function People({
  title,
  empty,
  people,
  children,
}: {
  title: string;
  empty: string;
  people: Person[];
  children: (person: Person) => ReactNode;
}) {
  return (
    <div>
      <h3 className="flex items-baseline gap-2 font-semibold">
        {title}
        <span className="text-[13px] font-medium text-ink-muted tabular-nums">
          {people.length}
        </span>
      </h3>
      {people.length === 0 ? (
        <p className="mt-1 text-sm text-ink-muted">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-hairline">
          {people.map((person) => (
            <PersonRow key={person.userId} person={person}>
              {children(person)}
            </PersonRow>
          ))}
        </ul>
      )}
    </div>
  );
}

// P3-W14-S05 (§6.7, Q-P3-11; owner, 2026-11-02): one-way follows by username, no accept
// step; the people you follow make your friends board on Play (S06). Followers are
// listed in full (owner, 2026-11-02; not capped). On Profile, not Settings (owner,
// 2026-12-03), so its outcomes are told here, where the redirect's #friends lands.
export function FriendsSection({
  me,
  userId,
  query,
  found,
  following,
  followers,
  notice,
  problem,
}: {
  me: { username: string; searchable: boolean };
  userId: string;
  query: string;
  found: Person[] | null;
  following: Person[];
  followers: Person[];
  notice: string | undefined;
  problem: string | undefined;
}) {
  const followed = new Set(following.map((p) => p.userId));
  const others = found?.filter((p) => p.userId !== userId).slice(0, 20) ?? null;
  return (
    <Card className="p-5 lg:p-6">
      <section
        id="friends"
        aria-label="Friends"
        className="flex scroll-mt-6 flex-col gap-4"
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-(--distributed-systems-tint) text-(--distributed-systems-line)"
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
              <circle cx="9" cy="8" r="3.5" />
              <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
            </svg>
          </span>
          <div className="min-w-0">
            <h2 className="text-section">Friends</h2>
            <p className="text-sm text-ink-muted">
              You&apos;re{" "}
              <span className="font-semibold text-ink">@{me.username}</span>.
              Follow people by their username; they aren&apos;t asked first.
            </p>
          </div>
        </div>
        {notice !== undefined && Object.hasOwn(FRIEND_NOTICES, notice) ? (
          <p
            role="status"
            className="rounded-2xl bg-well px-4 py-2.5 text-sm font-semibold"
          >
            {FRIEND_NOTICES[notice]}
          </p>
        ) : null}
        {problem !== undefined && Object.hasOwn(FRIEND_PROBLEMS, problem) ? (
          <p role="alert" className="text-wrong">
            {FRIEND_PROBLEMS[problem]}
          </p>
        ) : null}
        <form
          action="/profile#friends"
          method="get"
          role="search"
          className="flex gap-2"
        >
          <label className="sr-only" htmlFor="pq">
            Find people by username
          </label>
          <input
            id="pq"
            name="pq"
            type="search"
            defaultValue={query}
            placeholder="Find people by username"
            minLength={2}
            autoCapitalize="none"
            className={FIELD}
          />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        {others === null ? null : others.length === 0 ? (
          <p className="text-ink-muted">Nobody by that name in search.</p>
        ) : (
          <ul className="-mt-1 divide-y divide-hairline">
            {others.map((person) => (
              <PersonRow key={person.userId} person={person}>
                {followed.has(person.userId) ? (
                  <UnfollowButton person={person} />
                ) : (
                  <FollowButton person={person} />
                )}
              </PersonRow>
            ))}
          </ul>
        )}
        <form action={followAction} className="flex gap-2">
          <label className="sr-only" htmlFor="follow-username">
            Follow by exact username
          </label>
          <input
            id="follow-username"
            name="username"
            required
            placeholder="Follow by exact username"
            autoCapitalize="none"
            className={FIELD}
          />
          <Button type="submit">Follow</Button>
        </form>
        <div className="flex flex-col gap-4 border-t border-hairline pt-4">
          <People
            title="Following"
            empty="You don't follow anyone yet."
            people={following}
          >
            {(person) => <UnfollowButton person={person} />}
          </People>
          <People
            title="Followers"
            empty="Nobody follows you yet."
            people={followers}
          >
            {(person) =>
              followed.has(person.userId) ? null : (
                <FollowButton person={person} back />
              )
            }
          </People>
        </div>
        <form
          action={searchableAction}
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-well px-4 py-3"
        >
          <span className="text-sm text-ink-soft">
            {me.searchable
              ? "People can find you in search."
              : "You're hidden from people search."}
          </span>
          <input
            type="hidden"
            name="searchable"
            value={me.searchable ? "off" : "on"}
          />
          <Button
            type="submit"
            variant="secondary"
            className="px-4 py-1.5 text-sm"
          >
            {me.searchable
              ? "Hide me from people search"
              : "Show me in people search"}
          </Button>
        </form>
      </section>
    </Card>
  );
}
