import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { preferences, sessionReader } from "../../server/container";
import { requireUsername } from "../username/gate";

// Profile's three tabs (owner, 2026-12-03) are for onboarded accounts with a
// username; `back` is where choosing a username returns to.
export async function profileAccount(
  back: "/profile" | "/profile/preferences" | "/profile/settings",
) {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play; the rest is for accounts.
  if (actor.isGuest) redirect("/sign-up");
  const chosen = await preferences().get(actor.userId);
  if (chosen === null) redirect("/onboarding");
  const me = await requireUsername(actor.userId, back);
  return { actor, chosen, me };
}
