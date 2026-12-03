import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { pushEnv } from "../../../env";
import { BAD_NAME, NAME_MAX_LENGTH } from "../../../server/accounts";
import {
  agentHook,
  entitlements,
  follows,
  githubAccounts,
  githubApp,
  playerCountries,
  playerUniversities,
  pushSettings,
  usernames,
} from "../../../server/container";
import { parseTheme, THEME_COOKIE, THEMES } from "../../../server/theme";
import { signOutAction } from "../../actions";
import { setThemeAction } from "../../theme/actions";
import { Button } from "../../ui/Button";
import { FIELD_OUTLINED } from "../../ui/field";
import { profileAccount } from "../account";
import { saveNameAction } from "../actions";
import { FriendsSection } from "../FriendsSection";
import { ProfileFrame } from "../ProfileFrame";
import { AgentHookCard } from "./AgentHookCard";
import { CountrySection, UniversitySection } from "./CountryAndUniversity";
import { GitHubSection } from "./GitHubSection";
import { NotificationsCard } from "./NotificationsCard";

export const dynamic = "force-dynamic";

const THEME_LABELS = {
  light: "Light",
  dark: "Dark",
  system: "Device",
} as const;

// Fixed text per key: the query string picks which, never what it says.
const NOTICES: Record<string, string> = {
  name: "Name saved.",
  github: "GitHub connected.",
  "github-refresh": "Reading your repositories again; this takes a minute.",
  country: "Country saved. Country boards update in a moment.",
  "country-removed": "Country removed.",
  university: "University saved. University boards update in a moment.",
  "university-removed": "University removed.",
  "github-off":
    "GitHub disconnected; what Interval read from it is deleted. Uninstall Interval on GitHub to revoke its access.",
};
// P2-W12-S01: the GitHub callback's outcomes.
const GITHUB_PROBLEMS: Record<string, string> = {
  failed: "GitHub couldn't be connected. Try again.",
  none: "Install Interval on at least one repository, then connect again.",
  "refresh-failed":
    "Your repositories couldn't be read again just now. Try later.",
};

// Profile's Settings tab (owner, 2026-12-03): how the player appears (name, country,
// university), their connections, devices, this device's look and their friends, one
// section a row: what it is on the left, its controls on the right.
export default async function SettingsPage(props: {
  searchParams: Promise<{
    saved?: string;
    github?: string;
    country?: string;
    university?: string;
    uq?: string;
    name?: string;
    username?: string;
    friend?: string;
  }>;
}) {
  const { actor, chosen, me } = await profileAccount("/profile/settings");
  const offered = githubApp() !== null;
  const {
    saved,
    github,
    country: countryProblem,
    university: universityProblem,
    uq,
    name: nameProblem,
    username: people,
    friend,
  } = await props.searchParams;
  // Usernames are 20 characters at most.
  const peopleQuery = (people ?? "").trim().toLowerCase().slice(0, 20);
  const [
    connection,
    country,
    university,
    devices,
    hookGranted,
    pushGranted,
    savedPush,
    followingList,
    followerList,
    found,
  ] = await Promise.all([
    offered ? githubAccounts().get(actor.userId) : Promise.resolve(null),
    playerCountries().get(actor.userId),
    playerUniversities().get(actor.userId),
    agentHook().devices(actor.userId),
    // ADR-0036 (OPS-3): each shows only on a plan that has it.
    entitlements().can(actor.userId, "agent.hook"),
    entitlements().can(actor.userId, "push.notify"),
    pushSettings().get(actor.userId),
    follows().following(actor.userId),
    follows().followers(actor.userId),
    // One more than shown, as the player may be among them.
    peopleQuery.length >= 2
      ? usernames().search(peopleQuery, 21)
      : Promise.resolve(null),
  ]);
  // ADR-0036: the push settings only on a plan with push.notify.
  const pushSettingsNow = pushGranted ? savedPush : null;
  const query = (uq ?? "").trim();
  // Searched only when a change is open, and on two letters or more.
  const matches =
    university.changeableFrom === null && query.length >= 2
      ? await playerUniversities().search(query, 20)
      : null;
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  // ADR-0036: kept for a downgraded user's devices, so they can revoke them.
  const showHook = hookGranted || devices.length > 0;
  return (
    <ProfileFrame
      current="settings"
      firstName={chosen.firstName}
      username={me.username}
      chosen={chosen}
    >
      {saved !== undefined && Object.hasOwn(NOTICES, saved) ? (
        <p
          role="status"
          className="rounded-2xl border border-hairline bg-card px-5 py-3 font-semibold"
        >
          {NOTICES[saved]}
        </p>
      ) : null}
      {github !== undefined && Object.hasOwn(GITHUB_PROBLEMS, github) ? (
        <p
          role="alert"
          className="rounded-2xl border border-hairline bg-card px-5 py-3 text-wrong"
        >
          {GITHUB_PROBLEMS[github]}
        </p>
      ) : null}

      <div className="rounded-3xl border border-hairline bg-card px-5 shadow-card lg:px-7">
        <Section
          id="profile"
          icon="profile"
          title="Profile"
          intro="How you appear on Play and to friends."
        >
          <form action={saveNameAction} className="flex flex-col gap-2">
            <label htmlFor="first-name" className="text-sm font-semibold">
              Display name
            </label>
            <div className="flex flex-wrap gap-2.5">
              <input
                id="first-name"
                name="firstName"
                type="text"
                required
                maxLength={NAME_MAX_LENGTH}
                autoComplete="given-name"
                defaultValue={chosen.name ?? ""}
                aria-invalid={nameProblem === "invalid" ? true : undefined}
                aria-describedby={
                  nameProblem === "invalid" ? "name-problem" : undefined
                }
                className={`${FIELD_OUTLINED} flex-[1_1_220px]`}
              />
              <Button type="submit" className="h-12 px-[22px] text-[15px]">
                Save name
              </Button>
            </div>
            {nameProblem === "invalid" ? (
              <p id="name-problem" role="alert" className="text-sm text-wrong">
                {BAD_NAME}
              </p>
            ) : null}
          </form>
          <CountrySection
            country={country.country}
            changeableFrom={country.changeableFrom}
            refused={countryProblem === "soon"}
          />
          <UniversitySection
            university={university.university}
            changeableFrom={university.changeableFrom}
            problem={universityProblem}
            query={uq ?? ""}
            matches={matches}
          />
        </Section>

        <Section
          id="github"
          icon="github"
          title="GitHub"
          intro="Interval reads your repositories to tie examples to the stack you use."
        >
          <GitHubSection offered={offered} connection={connection} />
        </Section>

        {showHook ? (
          <Section
            id="agent-hook"
            icon="agent"
            title="Agent hook"
            intro="When your coding agent starts a task, Interval offers a short session. When it finishes, your place is saved."
          >
            <AgentHookCard canAdd={hookGranted} devices={devices} />
          </Section>
        ) : null}

        {/* P4-W24-S01 (Q-P4-13, ADR-0036): opt-in pushes, on a plan with push.notify. */}
        {pushSettingsNow === null ? null : (
          <Section
            id="notifications"
            icon="notifications"
            title="Notifications"
            intro="At most one a day, at the hour you pick, never between 21:00 and 08:00."
          >
            <NotificationsCard
              initial={pushSettingsNow}
              pushKey={pushEnv()?.VAPID_PUBLIC_KEY ?? null}
            />
          </Section>
        )}

        {/* This device's theme (owner, 2026-10-26). */}
        <Section
          id="appearance"
          icon="appearance"
          title="Appearance"
          intro="For this device only."
        >
          <form action={setThemeAction} aria-label="Appearance">
            <input type="hidden" name="back" value="/profile/settings" />
            <div className="flex max-w-[420px] gap-1 rounded-[14px] bg-well p-1">
              {THEMES.map((option) => (
                <button
                  key={option}
                  type="submit"
                  name="theme"
                  value={option}
                  aria-pressed={option === theme}
                  className={`h-11 flex-1 cursor-pointer rounded-[10px] text-[15px] font-semibold ${option === theme ? "bg-lift text-ink shadow-card" : "text-ink-soft hover:text-ink"}`}
                >
                  {THEME_LABELS[option]}
                </button>
              ))}
            </div>
          </form>
        </Section>

        {/* P3-W14-S05 (§6.7, Q-P3-11): moved here from Progress (owner, 2026-12-03). */}
        <Section
          id="friends"
          icon="friends"
          title="Friends"
          intro={
            <>
              You&apos;re{" "}
              <strong className="font-semibold text-ink">@{me.username}</strong>
              . People follow by username; they aren&apos;t asked first.
            </>
          }
          last
        >
          <FriendsSection
            me={me}
            userId={actor.userId}
            query={people ?? ""}
            found={found}
            following={followingList}
            followers={followerList}
            notice={saved}
            problem={friend}
          />
        </Section>
      </div>

      <form action={signOutAction} className="flex justify-end">
        <button
          type="submit"
          className="flex h-[46px] cursor-pointer items-center gap-2 rounded-full border-[1.5px] border-hairline-strong px-[22px] text-[15px] font-semibold hover:text-wrong"
        >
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
            <path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11" />
          </svg>
          Sign out
        </button>
      </form>
    </ProfileFrame>
  );
}

// Each section's mark, in the design's topic tints.
const SECTION_ICONS = {
  profile: {
    tint: "bg-(--distributed-systems-tint) text-(--distributed-systems-right)",
    path: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
  },
  github: {
    tint: "bg-(--databases-tint) text-(--databases-line)",
    path: (
      <>
        <circle cx="6" cy="5" r="2" />
        <circle cx="6" cy="19" r="2" />
        <circle cx="18" cy="7" r="2" />
        <path d="M6 7v10M18 9a6 6 0 0 1-6 6H6" />
      </>
    ),
  },
  agent: {
    tint: "bg-well text-ink-soft",
    path: (
      <>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </>
    ),
  },
  notifications: {
    tint: "bg-(--review-tint) text-(--review-right)",
    path: (
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" />
    ),
  },
  appearance: {
    tint: "bg-(--system-design-tint) text-(--system-design-right)",
    path: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  friends: {
    tint: "bg-(--distributed-systems-tint) text-(--distributed-systems-right)",
    path: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14a6 6 0 0 1 3 6" />
      </>
    ),
  },
};

// One settings row: what it is on the left, its controls on the right; they stack on
// narrow screens. `id` makes it a link target (#github, #friends).
function Section({
  id,
  icon,
  title,
  intro,
  last = false,
  children,
}: {
  id: string;
  icon: keyof typeof SECTION_ICONS;
  title: string;
  intro: ReactNode;
  last?: boolean;
  children: ReactNode;
}) {
  const mark = SECTION_ICONS[icon];
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`flex scroll-mt-6 flex-wrap gap-x-8 gap-y-4 py-7 ${last ? "" : "border-b border-hairline"}`}
    >
      <div className="flex flex-[1_1_240px] gap-3.5">
        <span
          aria-hidden="true"
          className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${mark.tint}`}
        >
          <svg
            viewBox="0 0 24 24"
            className="size-[22px]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {mark.path}
          </svg>
        </span>
        <div>
          <h2 id={`${id}-title`} className="text-lg font-bold">
            {title}
          </h2>
          <p className="mt-1 text-sm leading-[1.45] text-ink-muted">{intro}</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-[2_1_420px] flex-col gap-[18px]">
        {children}
      </div>
    </section>
  );
}
