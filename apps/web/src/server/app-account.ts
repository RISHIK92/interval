import type { FeedSetup } from "@interval/api-client";
import { preferences, sessionReader, usernames } from "./container";
import type { EventContext } from "./events";
import { appPlatform, fromSiteOrApp } from "./same-origin";

// P4-W21-S03, S04 (§5F): who may use the app's path and book routes: an account
// (ADR-0029: guests play, and only play) that has finished onboarding, as the web's
// Paths and books pages require. Else the answer to send.
export async function appAccount(
  request: Request,
): Promise<Response | EventContext> {
  if (!fromSiteOrApp(request)) return new Response(null, { status: 403 });
  const actor = await sessionReader().current(request.headers);
  if (actor === null || actor.isGuest)
    return new Response(null, { status: 401 });
  if ((await preferences().get(actor.userId)) === null)
    return Response.json({ setup: "onboarding" } satisfies FeedSetup, {
      status: 409,
    });
  const source = appPlatform(request);
  return {
    ...actor,
    sessionId: null,
    ...(source === undefined ? {} : { source }),
  };
}

// Every Profile answer depends on the session, so none is stored by a cache.
const NO_STORE = { "Cache-Control": "no-store" };

// Owner, 2026-12-03: who may use the app's Profile routes: an account (ADR-0029) that
// has onboarded and picked a username, as the web's Profile requires (else 409 says
// which). Another site can't send a change for a signed-in user (`changes`); a read is
// safe without the check, as a cross-site page can't read the answer (no CORS).
export async function profileAppAccount(
  request: Request,
  { changes }: { changes: boolean },
) {
  if (changes && !fromSiteOrApp(request))
    return new Response(null, { status: 403, headers: NO_STORE });
  const actor = await sessionReader().current(request.headers);
  if (actor === null || actor.isGuest)
    return new Response(null, { status: 401, headers: NO_STORE });
  const setup = (due: FeedSetup["setup"]) =>
    Response.json({ setup: due } satisfies FeedSetup, {
      status: 409,
      headers: NO_STORE,
    });
  const chosen = await preferences().get(actor.userId);
  if (chosen === null) return setup("onboarding");
  const me = await usernames().get(actor.userId);
  if (me === null) return setup("username");
  return { actor, chosen, me };
}
