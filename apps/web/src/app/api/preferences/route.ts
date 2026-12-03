import {
  type FeedSetup,
  PreferencesBody,
  type PreferencesProblem,
} from "@interval/api-client";
import { profileAppAccount } from "../../../server/app-account";
import { preferences } from "../../../server/container";
import { jsonBody } from "../../../server/json-body";
import { preferencesView, saveChoices } from "../../../server/profile-choices";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const setupFirst = () =>
  Response.json({ setup: "onboarding" } satisfies FeedSetup, {
    status: 409,
    headers: NO_STORE,
  });

// Owner, 2026-12-03: the app's Preferences (§5A, PER-1, Q-P1-36), read and saved as the
// web's /profile/preferences does (server/profile-choices.ts).
export async function GET(request: Request): Promise<Response> {
  const account = await profileAppAccount(request, { changes: false });
  if (account instanceof Response) return account;
  return Response.json(
    await preferencesView(account.actor.userId, account.chosen),
    { headers: NO_STORE },
  );
}

// The explicit choices replaced, with onboarding's rules; the answer is Preferences as
// it now stands.
export async function PUT(request: Request): Promise<Response> {
  const account = await profileAppAccount(request, { changes: true });
  if (account instanceof Response) return account;
  const raw = await jsonBody(request, 4096);
  if (!raw.ok) return new Response(null, { status: raw.status });
  const body = PreferencesBody.safeParse(raw.value);
  if (!body.success) return new Response(null, { status: 400 });
  const userId = account.actor.userId;
  const saved = await saveChoices(userId, body.data);
  // profileAppAccount found the choices, but they can be gone by the time they're saved
  // or read back (the account deleted meanwhile): set up first, as before.
  if (saved === "onboarding") return setupFirst();
  if (saved !== "saved")
    return Response.json({ missing: saved } satisfies PreferencesProblem, {
      status: 400,
      headers: NO_STORE,
    });
  const chosen = await preferences().get(userId);
  if (chosen === null) return setupFirst();
  return Response.json(await preferencesView(userId, chosen), {
    headers: NO_STORE,
  });
}
