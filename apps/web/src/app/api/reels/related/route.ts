import { ReelSession, type ReelRelatedResponse } from "@interval/api-client";
import { reels, sessionReader } from "../../../../server/container";

export const dynamic = "force-dynamic";

// The Reels feed's last card (owner, 2026-12-02): this many articles at most.
const RELATED = 3;

// Articles on the concepts watched through this visit, as deep links (ADR-0058). A read
// only: a browser sends no Origin on a same-origin GET, and another site can't read the
// answer (no CORS), so the session alone decides. Guests only play (ADR-0029): none.
export async function GET(request: Request): Promise<Response> {
  const actor = await sessionReader().current(request.headers);
  if (actor === null) return new Response(null, { status: 401 });
  const session = ReelSession.safeParse(
    new URL(request.url).searchParams.get("session"),
  );
  if (!session.success) return new Response(null, { status: 400 });
  const body: ReelRelatedResponse = {
    articles: actor.isGuest
      ? []
      : await reels().related(actor.userId, session.data, RELATED),
  };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
