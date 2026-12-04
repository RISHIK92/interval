"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  events,
  feedReader,
  jobQueue,
  preferences,
  sessionReader,
} from "../../server/container";
import { queueRecompute } from "../../server/recompute";
import { completeOnboarding, offeredTopics } from "../../server/preferences";
import { visitId } from "../../server/visits";
import { textField } from "../form";

export async function onboardingAction(form: FormData): Promise<void> {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play.
  if (actor.isGuest) redirect("/sign-up");
  const result = await completeOnboarding(
    preferences(),
    actor.userId,
    {
      goals: form.getAll("goal").filter((v) => typeof v === "string"),
      topics: form.getAll("topic").filter((v) => typeof v === "string"),
      level: textField(form, "level"),
    },
    await offeredTopics(feedReader()),
  );
  if (!result.ok) redirect(`/onboarding?missing=${result.field}`);
  // Once per user: a resubmit (back button, double click) changes and counts nothing.
  if (result.created) {
    events().emit(
      "onboarding_completed",
      {},
      { ...actor, sessionId: visitId(await cookies()) },
    );
  }
  // The first feed (Q-P1-17, ADR-0008): the home page waits briefly for this job. If the
  // queue is down, the starter feed shows and the hourly pass computes it (LOAD-5).
  await queueRecompute(
    jobQueue(),
    actor.userId,
    `onboarding-recompute-${actor.userId}`,
    "feed: first recompute not queued",
  );
  // Owner, 2026-12-04: always home first; the book and GitHub steps (Q-P2-36,
  // P2-W12-S04) are offered from Explore, Paths and Profile.
  redirect("/");
}
