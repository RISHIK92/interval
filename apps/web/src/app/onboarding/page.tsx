import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Topic } from "@interval/db";
import {
  feedReader,
  githubAccounts,
  githubApp,
  preferences,
  sessionReader,
} from "../../server/container";
import { offeredTopics } from "../../server/preferences";
import { GoalChoices, LevelChoices, TopicChoices } from "../ChoiceGroups";
import { onboardingAction } from "./actions";
import { GitHubNudge } from "./GitHubNudge";
import { GitHubStep } from "./GitHubStep";
import { OnboardingSteps, type Step } from "./OnboardingSteps";

export const dynamic = "force-dynamic";

// Fixed text per field: the query string picks which, never what it says.
const MISSING: Record<string, string> = {
  goal: "Pick at least one goal.",
  topic: "Pick at least one topic.",
  level: "Pick a level.",
  // ADR-0049: a topic that isn't offered, from a stale or forged form.
  "topic-unavailable": "That topic isn't available yet.",
};
// The step each refusal opens, by its name.
const STEP_OF: Record<string, string> = {
  goal: "Goal",
  topic: "Topics",
  "topic-unavailable": "Topics",
  level: "Level",
};

const steps = (topics: readonly Topic[]): Step[] => [
  {
    title: "What should your breaks add up to?",
    accent: "add up to?",
    tone: "system-design",
    subtitle: "We'll shape every pick around this.",
    plan: "Goal",
    fields: <GoalChoices />,
  },
  {
    title: "What do you want to learn?",
    accent: "learn?",
    accentOwnLine: true,
    tone: "databases",
    subtitle: "Pick as many as you like. Your feed mixes them.",
    // The goals picked a step ago, so the topics are chosen with them in view.
    recap: { plan: "Goal", label: "Your goals" },
    plan: "Topics",
    fields: <TopicChoices offered={topics} />,
  },
  {
    title: "Where are you now?",
    accent: "now?",
    accentOwnLine: true,
    tone: "distributed-systems",
    // The topics picked a step ago: the level is for them.
    recap: { plan: "Topics", label: "Your topics" },
    plan: "Level",
    fields: <LevelChoices />,
  },
];

// §5A, C-21, P1-W4-S01, ADR-0015: three steps of one form, then the feed. ADR-0058: no
// break length is asked. Owner, 2026-12-04: with the GitHub App set up, connecting GitHub
// comes first, and can be skipped.
export default async function OnboardingPage(props: {
  searchParams: Promise<{ missing?: string; github?: string }>;
}) {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play; the rest is for accounts.
  if (actor.isGuest) redirect("/sign-up");
  // A returning user skips onboarding; the Profile page edits these (P1-W4-S08).
  if ((await preferences().get(actor.userId)) !== null) redirect("/");
  const { missing, github } = await props.searchParams;
  const refused =
    missing !== undefined && Object.hasOwn(MISSING, missing) ? missing : null;
  const topics = await offeredTopics(feedReader());
  const connection =
    githubApp() === null ? undefined : await githubAccounts().get(actor.userId);
  const all: Step[] = [
    ...(connection === undefined
      ? []
      : [
          {
            title: "Got projects on GitHub?",
            accent: "GitHub?",
            tone: "software-design" as const,
            subtitle:
              "Connect it and your feed follows the stack you really use.",
            plan: "GitHub",
            done: connection !== null && connection.installations.length > 0,
            nudge: (
              <GitHubNudge
                href="/api/github/connect?from=onboarding"
                action={
                  connection === null ? "Connect GitHub" : "Choose repositories"
                }
              />
            ),
            fields: (
              <GitHubStep
                connected={
                  connection === null
                    ? null
                    : {
                        login: connection.login,
                        installed: connection.installations.length > 0,
                        repositories: connection.repositories.map(
                          (r) => r.fullName,
                        ),
                      }
                }
                failed={github === "failed"}
              />
            ),
          },
        ]),
    ...steps(topics),
  ];
  const opens =
    refused === null
      ? 0
      : Math.max(
          0,
          all.findIndex((s) => s.plan === STEP_OF[refused]),
        );
  return (
    <main className="mx-auto max-w-md px-4 pt-6 lg:max-w-none lg:px-0 lg:pt-0">
      <form action={onboardingAction}>
        <OnboardingSteps
          steps={all}
          start={opens}
          alert={refused === null ? null : (MISSING[refused] ?? null)}
        />
      </form>
    </main>
  );
}
