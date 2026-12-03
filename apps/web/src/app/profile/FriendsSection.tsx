import type { ReactNode } from "react";
import type { Person } from "../../server/ports";
import { Button } from "../ui/Button";
import { FIELD_OUTLINED } from "../ui/field";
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
    <div className="rounded-2xl bg-well px-4 py-3.5">
      <h3 className="text-[15px] font-semibold tabular-nums">
        {title} · {people.length}
      </h3>
      {people.length === 0 ? (
        <p className="mt-0.5 text-sm text-ink-muted">{empty}</p>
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
// listed in full (owner, 2026-11-02; not capped). In Settings' Friends row since the
// redesign (owner, 2026-12-03), so its outcomes are told here, where #friends lands.
// One field, two buttons: Search reads the page again with ?username=, Follow takes
// the exact username.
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
    <>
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
      <form action={searchableAction} className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p id="searchable" className="text-base font-semibold">
            Show me in people search
          </p>
          <p id="searchable-what" className="text-sm text-ink-muted">
            Turn off to be findable only by exact username.
          </p>
        </div>
        <input
          type="hidden"
          name="searchable"
          value={me.searchable ? "off" : "on"}
        />
        <button
          type="submit"
          role="switch"
          aria-checked={me.searchable}
          aria-labelledby="searchable"
          aria-describedby="searchable-what"
          className={`flex h-8 w-[52px] shrink-0 cursor-pointer rounded-full p-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select ${me.searchable ? "justify-end bg-go" : "justify-start bg-hairline-strong"}`}
        >
          <span className="size-[26px] rounded-full bg-white shadow-card" />
        </button>
      </form>
      <form
        action="/profile/settings#friends"
        method="get"
        className="flex flex-col gap-2"
      >
        <label htmlFor="friend-username" className="text-sm font-semibold">
          Username
        </label>
        <div className="flex flex-wrap gap-2.5">
          <input
            id="friend-username"
            name="username"
            type="search"
            required
            defaultValue={query}
            placeholder="Search or enter an exact username"
            autoCapitalize="none"
            className={`${FIELD_OUTLINED} flex-[1_1_220px]`}
          />
          <Button
            type="submit"
            variant="secondary"
            className="h-12 px-5 text-[15px]"
          >
            Search
          </Button>
          <Button
            type="submit"
            formAction={followAction}
            className="h-12 px-[22px] text-[15px]"
          >
            Follow
          </Button>
        </div>
      </form>
      {others === null ? null : others.length === 0 ? (
        <p className="text-ink-muted">Nobody by that name in search.</p>
      ) : (
        <ul aria-label="People found" className="divide-y divide-hairline">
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
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2.5">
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
    </>
  );
}
