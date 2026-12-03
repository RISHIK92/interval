"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { feedback, jobQueue, sessionReader } from "../../server/container";
import { BIGINT_ID } from "../../server/ports";
import { queueRecompute } from "../../server/recompute";
import { sameSitePath, textField } from "../form";

// Unsave from the Library (§5I, P1-W5-S05): back to the Library, not the feed, and to
// the search it was made from (owner, 2026-12-03): the Library's own path only.
export async function libraryUnsaveAction(form: FormData): Promise<void> {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play.
  if (actor.isGuest) redirect("/sign-up");
  const asked = sameSitePath(textField(form, "back"), "/library");
  const back = /^\/library(?:\?|$)/.test(asked) ? asked : "/library";
  const itemId = textField(form, "itemId");
  if (!BIGINT_ID.test(itemId)) redirect(back);
  // Saves anchor similar picks (Q-P1-13): the feed follows on its next recompute.
  if (await feedback().unsave(actor.userId, itemId)) {
    await queueRecompute(
      jobQueue(),
      actor.userId,
      `library-${actor.userId}-${randomUUID()}`,
      "feed: recompute after an unsave not queued",
    );
  }
  redirect(back);
}
