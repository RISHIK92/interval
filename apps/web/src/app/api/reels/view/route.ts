import { ReelViewBody, type ReelViewResult } from "@interval/api-client";
import { watched } from "@interval/video-core";
import { events, reels, sessionReader } from "../../../../server/container";
import { appPlatform, fromSiteOrApp } from "../../../../server/same-origin";

export const dynamic = "force-dynamic";

// DB-5 (ADR-0064): what a report's event records; progress records nothing.
const EVENTS = {
  started: "reel_started",
  finished: "reel_finished",
  skipped: "reel_skipped",
} as const;

// ADR-0064: what the viewer has watched of a reel this visit. Watched (owner,
// 2026-12-01: 60% played, 80% reached) makes it one a quiz card may ask about, and a
// first watch of the concept ever credits it explored.
export async function POST(request: Request): Promise<Response> {
  if (!fromSiteOrApp(request)) return new Response(null, { status: 403 });
  const actor = await sessionReader().current(request.headers);
  if (actor === null) return new Response(null, { status: 401 });
  const body = ReelViewBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400 });
  const { session, slug, version, played, reached, event } = body.data;
  const seen = await reels().view(actor.userId, session, {
    slug,
    version,
    played,
    reached,
  });
  if (seen === null) return new Response(null, { status: 404 });
  let { qualified } = seen;
  if (!qualified && watched(seen.played, seen.reached, seen.seconds)) {
    await reels().qualify(actor.userId, session, seen.conceptId);
    qualified = true;
  }
  // DB-5: a reel starts once a visit, and a skip is a reel left before it was watched.
  const counted =
    event === "started" ? seen.first : event === "skipped" ? !qualified : true;
  if (event !== "progress" && counted) {
    const source = appPlatform(request);
    events().emit(
      EVENTS[event],
      { concept_id: seen.conceptId },
      {
        ...actor,
        sessionId: null,
        ...(source === undefined ? {} : { source }),
      },
    );
  }
  const result: ReelViewResult = { qualified };
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
