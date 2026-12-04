import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Topic } from "@interval/db";
import { feedReader, preferences, sessionReader } from "../../server/container";
import { offeredTopics } from "../../server/preferences";
import { GoalChoices, LevelChoices, TopicChoices } from "../ChoiceGroups";
import { onboardingAction } from "./actions";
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
// The step each refusal opens.
const STEP_OF: Record<string, number> = {
  goal: 0,
  topic: 1,
  "topic-unavailable": 1,
  level: 2,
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
    recap: { step: 0, label: "Your goals" },
    plan: "Topics",
    fields: <TopicChoices offered={topics} />,
  },
  {
    title: "Where are you now?",
    accent: "now?",
    accentOwnLine: true,
    tone: "distributed-systems",
    // The topics picked a step ago: the level is for them.
    recap: { step: 1, label: "Your topics" },
    plan: "Level",
    fields: <LevelChoices />,
  },
];

// §5A, C-21, P1-W4-S01, ADR-0015: three steps of one form, then the feed. ADR-0058: no
// break length is asked.
export default async function OnboardingPage(props: {
  searchParams: Promise<{ missing?: string }>;
}) {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play; the rest is for accounts.
  if (actor.isGuest) redirect("/sign-up");
  // A returning user skips onboarding; the Profile page edits these (P1-W4-S08).
  if ((await preferences().get(actor.userId)) !== null) redirect("/");
  const { missing } = await props.searchParams;
  const refused =
    missing !== undefined && Object.hasOwn(MISSING, missing) ? missing : null;
  const topics = await offeredTopics(feedReader());
  return (
    <main className="mx-auto max-w-md px-4 pt-6 lg:max-w-none lg:px-0 lg:pt-0">
      <form action={onboardingAction}>
        <OnboardingSteps
          steps={steps(topics)}
          start={refused === null ? 0 : (STEP_OF[refused] ?? 0)}
          alert={refused === null ? null : (MISSING[refused] ?? null)}
        />
      </form>
    </main>
  );
}
