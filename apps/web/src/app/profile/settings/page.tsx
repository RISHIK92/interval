import type { ReactNode } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { pushEnv } from "../../../env";
import {
  agentHook,
  entitlements,
  feedback,
  feedReader,
  githubAccounts,
  githubApp,
  playerCountries,
  playerUniversities,
  pushSettings,
} from "../../../server/container";
import { offeredTopics } from "../../../server/preferences";
import { parseTheme, THEME_COOKIE, THEMES } from "../../../server/theme";
import { ChoicesFields } from "../../ChoicesFields";
import { signOutAction } from "../../actions";
import { TabBar } from "../../TabBar";
import { setThemeAction } from "../../theme/actions";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { PAGE_TITLE } from "../../ui/Page";
import { profileAccount } from "../account";
import {
  resetInferredAction,
  unhideSourceAction,
  updatePreferencesAction,
} from "../actions";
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
  choices: "Your choices are saved. Your feed updates in a moment.",
  reset: "Inferred interests reset.",
  unhidden: "Source shown again. Your feed updates in a moment.",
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
const MISSING: Record<string, string> = {
  goal: "Pick at least one goal.",
  topic: "Pick at least one topic.",
  level: "Pick a level.",
  // ADR-0049: a topic that isn't offered, from a stale or forged form.
  "topic-unavailable": "That topic isn't available yet.",
};

// Settings, split from Profile (owner, 2026-12-03): what shapes the feed (§5A, "view,
// edit, or reset anything inferred"; PER-1, Q-P1-36, P1-W4-S08), the account's
// connections, devices and this device's look, in groups.
export default async function SettingsPage(props: {
  searchParams: Promise<{
    saved?: string;
    missing?: string;
    github?: string;
    country?: string;
    university?: string;
    uq?: string;
  }>;
}) {
  const { actor, chosen } = await profileAccount("/profile/settings");
  const offered = githubApp() !== null;
  const {
    saved,
    missing,
    github,
    country: countryProblem,
    university: universityProblem,
    uq,
  } = await props.searchParams;
  const [
    hidden,
    inferred,
    connection,
    country,
    university,
    devices,
    hookGranted,
    pushGranted,
    savedPush,
    topics,
  ] = await Promise.all([
    feedback().hiddenSources(actor.userId),
    feedback().inferred(actor.userId),
    offered ? githubAccounts().get(actor.userId) : Promise.resolve(null),
    playerCountries().get(actor.userId),
    playerUniversities().get(actor.userId),
    agentHook().devices(actor.userId),
    // ADR-0036 (OPS-3): each shows only on a plan that has it.
    entitlements().can(actor.userId, "agent.hook"),
    entitlements().can(actor.userId, "push.notify"),
    pushSettings().get(actor.userId),
    offeredTopics(feedReader()),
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
  // The wireframe's "Inferred interests show a count to review".
  const toReview =
    inferred.more.length +
    inferred.less.length +
    inferred.avoidedConcepts.length;
  // ADR-0036: kept for a downgraded user's devices, so they can revoke them.
  const showHook = hookGranted || devices.length > 0;
  return (
    <main className="px-4 pt-6 pb-24 lg:pt-7 lg:pr-8 lg:pb-12 lg:pl-[14.5rem]">
      {/* Phones reach Settings from Profile and leave by Back; wide screens keep the sidebar. */}
      <div className="hidden lg:block">
        <TabBar current="profile" firstName={chosen.firstName ?? null} />
      </div>
      <div className="mx-auto flex max-w-2xl flex-col gap-8">
        <header className="flex flex-col gap-4">
          <Link
            href="/profile"
            className="inline-flex w-fit items-center gap-1.5 rounded-full py-1 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
            Profile
          </Link>
          <h1 className={PAGE_TITLE}>Settings</h1>
          {saved !== undefined && Object.hasOwn(NOTICES, saved) ? (
            <Banner>
              <p role="status">{NOTICES[saved]}</p>
            </Banner>
          ) : null}
          {github !== undefined && Object.hasOwn(GITHUB_PROBLEMS, github) ? (
            <Banner>
              <p role="alert" className="text-wrong">
                {GITHUB_PROBLEMS[github]}
              </p>
            </Banner>
          ) : null}
          {missing !== undefined && Object.hasOwn(MISSING, missing) ? (
            <Banner>
              <p role="alert" className="text-wrong">
                {MISSING[missing]}
              </p>
            </Banner>
          ) : null}
        </header>

        <Group id="feed" title="Feed">
          <Setting icon="choices" id="choices">
            <section className="flex flex-col gap-4">
              <div>
                <h3 className="text-section">Your choices</h3>
                <p className="mt-1 text-sm text-ink-muted">
                  Your goals, topics and level. They always win over what your
                  feedback suggests.
                </p>
              </div>
              <form
                action={updatePreferencesAction}
                className="flex flex-col gap-4"
              >
                <ChoicesFields current={chosen} offered={topics} />
                <Button type="submit" className="self-start">
                  Save choices
                </Button>
              </form>
            </section>
          </Setting>
          <Setting icon="inferred">
            <section className="flex flex-col gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-section">
                  Inferred from your feedback
                  <span className="rounded-full bg-well px-2 py-0.5 text-[13px] font-semibold text-ink-soft tabular-nums">
                    {toReview}
                    <span className="sr-only"> to review</span>
                  </span>
                </h3>
                <p className="mt-1 text-sm text-ink-muted">
                  These shape your feed alongside your choices, which always
                  win.
                </p>
              </div>
              <Inferred title="More like these">
                <TitleList
                  items={inferred.more.map((item) => ({
                    key: item.itemId,
                    text: item.title,
                  }))}
                />
              </Inferred>
              <Inferred title="Less like these">
                <TitleList
                  items={inferred.less.map((item) => ({
                    key: item.itemId,
                    text: item.title,
                  }))}
                />
              </Inferred>
              <Inferred title="Topics pushed down by Not interested">
                <TitleList
                  items={inferred.avoidedConcepts.map((concept) => ({
                    key: concept.slug,
                    text: concept.name,
                  }))}
                />
              </Inferred>
              <form action={resetInferredAction}>
                <Button type="submit" variant="secondary">
                  Reset inferred interests
                </Button>
              </form>
            </section>
          </Setting>
          <Setting icon="hidden">
            <section className="flex flex-col gap-2">
              <h3 className="text-section">Hidden sources</h3>
              {hidden.length === 0 ? (
                <p className="text-sm text-ink-muted">No hidden sources.</p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {hidden.map((source) => (
                    <li key={source.sourceId}>
                      <form
                        action={unhideSourceAction}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <span className="min-w-0 truncate font-semibold">
                          {source.name}
                        </span>
                        <input
                          type="hidden"
                          name="sourceId"
                          value={source.sourceId}
                        />
                        <Button
                          type="submit"
                          variant="secondary"
                          className="shrink-0 px-4 py-1.5 text-sm"
                        >
                          Show again
                        </Button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </Setting>
        </Group>

        <Group id="account" title="Account">
          <Setting icon="github">
            <GitHubSection offered={offered} connection={connection} />
          </Setting>
          <Setting icon="country">
            <CountrySection
              country={country.country}
              changeableFrom={country.changeableFrom}
              refused={countryProblem === "soon"}
            />
          </Setting>
          <Setting icon="university">
            <UniversitySection
              university={university.university}
              changeableFrom={university.changeableFrom}
              problem={universityProblem}
              query={uq ?? ""}
              matches={matches}
            />
          </Setting>
        </Group>

        {showHook || pushSettingsNow !== null ? (
          <Group id="devices" title="Devices">
            {showHook ? (
              <Setting icon="agent">
                <AgentHookCard canAdd={hookGranted} devices={devices} />
              </Setting>
            ) : null}
            {/* P4-W24-S01 (Q-P4-13, ADR-0036): opt-in pushes, on a plan with push.notify. */}
            {pushSettingsNow === null ? null : (
              <Setting icon="notifications">
                <NotificationsCard
                  initial={pushSettingsNow}
                  pushKey={pushEnv()?.VAPID_PUBLIC_KEY ?? null}
                />
              </Setting>
            )}
          </Group>
        ) : null}

        {/* This device's theme (owner, 2026-10-26). */}
        <Group id="appearance" title="Appearance">
          <Setting icon="appearance">
            <form action={setThemeAction} aria-label="Appearance">
              <input type="hidden" name="back" value="/profile/settings" />
              <h3 className="text-section">Theme</h3>
              <p className="mt-1 text-sm text-ink-muted">
                For this device only.
              </p>
              <div className="mt-3 flex gap-1 rounded-2xl bg-well p-1">
                {THEMES.map((option) => (
                  <button
                    key={option}
                    type="submit"
                    name="theme"
                    value={option}
                    aria-pressed={option === theme}
                    className={`flex-1 cursor-pointer rounded-xl py-2 text-sm font-semibold ${option === theme ? "bg-lift shadow-card" : "text-ink-muted"}`}
                  >
                    {THEME_LABELS[option]}
                  </button>
                ))}
              </div>
            </form>
          </Setting>
        </Group>

        <form action={signOutAction}>
          <button
            type="submit"
            className="w-full cursor-pointer rounded-3xl border border-hairline bg-card px-5 py-4 text-left font-semibold text-wrong shadow-card hover:bg-well"
          >
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}

function Banner({ children }: { children: ReactNode }) {
  return <Card className="px-5 py-3">{children}</Card>;
}

// A group of settings under its heading (owner, 2026-12-03): Feed, Account, Devices,
// Appearance.
function Group({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`group-${id}`} className="flex flex-col gap-3">
      <h2
        id={`group-${id}`}
        className="px-1 text-[13px] font-semibold tracking-[0.06em] text-ink-muted uppercase"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

// Each setting's mark, in the design's topic tints.
const SETTING_ICONS = {
  choices: {
    tint: "bg-(--system-design-tint) text-(--system-design-line)",
    path: (
      <>
        <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
        <circle cx="15" cy="6" r="2" />
        <circle cx="9" cy="12" r="2" />
        <circle cx="17" cy="18" r="2" />
      </>
    ),
  },
  inferred: {
    tint: "bg-(--review-tint) text-(--review-line)",
    path: (
      <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z" />
    ),
  },
  hidden: {
    tint: "bg-well text-ink-soft",
    path: (
      <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-2.6 3.5M6.6 6.6A17 17 0 0 0 2.5 12s3.5 7 9.5 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    ),
  },
  agent: {
    tint: "bg-live/10 text-live",
    path: <path d="M3 4h18v12H3zM8 20h8M12 16v4" />,
  },
  notifications: {
    tint: "bg-(--distributed-systems-tint) text-(--distributed-systems-line)",
    path: (
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" />
    ),
  },
  github: {
    tint: "bg-(--databases-tint) text-(--databases-line)",
    path: (
      <>
        <circle cx="6" cy="6" r="2" />
        <circle cx="6" cy="18" r="2" />
        <circle cx="18" cy="8" r="2" />
        <path d="M6 8v8M18 10c0 4-6 3-10 6" />
      </>
    ),
  },
  appearance: {
    tint: "bg-well text-ink-soft",
    path: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  country: {
    tint: "bg-(--system-design-tint) text-(--system-design-line)",
    path: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </>
    ),
  },
  university: {
    tint: "bg-(--review-tint) text-(--review-line)",
    path: <path d="M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6" />,
  },
};

// One setting: a card with its mark beside the section (beside it from small tablets up;
// phones give the forms the full width). `id` makes it a link target, as #choices is.
function Setting({
  icon,
  id,
  children,
}: {
  icon: keyof typeof SETTING_ICONS;
  id?: string;
  children: ReactNode;
}) {
  const mark = SETTING_ICONS[icon];
  return (
    <div id={id} className="scroll-mt-6">
      <Card className="p-5 sm:flex sm:gap-4 lg:p-6">
        <span
          aria-hidden="true"
          className={`hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex ${mark.tint}`}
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
            {mark.path}
          </svg>
        </span>
        <div className="min-w-0 sm:flex-1">{children}</div>
      </Card>
    </div>
  );
}

function Inferred({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-well px-4 py-3">
      <h4 className="text-[13px] font-semibold text-ink-muted">{title}</h4>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function TitleList({ items }: { items: { key: string; text: string }[] }) {
  if (items.length === 0)
    return <p className="text-sm text-ink-muted">None.</p>;
  return (
    <ul className="flex flex-col gap-0.5 text-[15px]">
      {items.map((item) => (
        <li key={item.key}>{item.text}</li>
      ))}
    </ul>
  );
}
