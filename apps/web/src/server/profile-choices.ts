import { randomUUID } from "node:crypto";
import type { PreferencesResponse } from "@interval/api-client";
import type { Topic } from "@interval/db";
import { GOAL_TEXT, TOPIC_NAMES } from "./choice-names";
import { feedback, feedReader, jobQueue, preferences } from "./container";
import { BIGINT_ID, LIVE_GOALS, type Preferences, TOPICS } from "./ports";
import {
  type OnboardingField,
  offeredTopics,
  updatePreferences,
} from "./preferences";
import { queueRecompute } from "./recompute";

// Profile's Preferences (owner, 2026-12-03; §5A, PER-1, Q-P1-36, P1-W4-S08), changed
// from the web's forms (app/profile/actions.ts) and the app's routes (api/preferences)
// alike: each change takes effect in the feed on the recompute it queues (Q-P1-17).

export async function recomputeFeed(userId: string): Promise<void> {
  await queueRecompute(
    jobQueue(),
    userId,
    `profile-${userId}-${randomUUID()}`,
    "feed: recompute after a profile change not queued",
  );
}

// The explicit choices replaced (nothing inferred is touched). "onboarding": there were
// no choices to edit yet; else what's missing, as onboarding names it.
export async function saveChoices(
  userId: string,
  input: { goals: string[]; topics: string[]; level: string },
): Promise<"saved" | "onboarding" | OnboardingField> {
  const result = await updatePreferences(
    preferences(),
    userId,
    input,
    await offeredTopics(feedReader()),
  );
  if (!result.ok) return result.field;
  if (!result.updated) return "onboarding";
  await recomputeFeed(userId);
  return "saved";
}

// §5A: "view, edit, or reset anything inferred"; the explicit choices stay.
export async function resetInferred(userId: string): Promise<void> {
  await feedback().resetInferred(userId);
  await recomputeFeed(userId);
}

// "malformed": not a source id at all; "not-hidden": nothing to show again.
export async function showSourceAgain(
  userId: string,
  sourceId: string,
): Promise<"shown" | "not-hidden" | "malformed"> {
  if (!BIGINT_ID.test(sourceId)) return "malformed";
  if (!(await feedback().unhideSource(userId, sourceId))) return "not-hidden";
  await recomputeFeed(userId);
  return "shown";
}

// What Preferences shows, on the web and in the app: the choices, the options to pick
// from, what was inferred and the hidden sources.
export async function preferencesView(userId: string, chosen: Preferences) {
  const [offered, inferred, hidden] = await Promise.all([
    offeredTopics(feedReader()),
    feedback().inferred(userId),
    feedback().hiddenSources(userId),
  ]);
  return {
    goals: chosen.goals,
    topics: chosen.topics,
    level: chosen.level,
    // ADR-0015: the goals that work now, each in its topic family's colour.
    goalOptions: LIVE_GOALS.map((id) => {
      const [title, detail, topic] = GOAL_TEXT[id];
      return { id, title, detail, topic };
    }),
    // ADR-0049: the offered topics, plus any the user already chose, so saving never
    // drops an explicit choice (PER-1).
    topicOptions: TOPICS.filter(
      (t: Topic) => offered.includes(t) || chosen.topics.includes(t),
    ).map((id) => ({ id, name: TOPIC_NAMES[id] })),
    inferred: {
      more: inferred.more,
      less: inferred.less,
      avoided: inferred.avoidedConcepts,
    },
    hidden,
  } satisfies PreferencesResponse;
}
