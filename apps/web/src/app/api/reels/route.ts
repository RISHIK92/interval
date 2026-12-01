import { ReelSession, type ReelsResponse } from "@interval/api-client";
import { reels, sessionReader } from "../../../server/container";
import { orderReels, quizAfter } from "../../../server/reels";
import { fromSiteOrApp } from "../../../server/same-origin";

export const dynamic = "force-dynamic";

// ADR-0064: the Reels feed for one visit (`session`, made by the client and kept for a
// reload), in order, with the places of its quiz cards. Guests watch reels too (owner,
// 2026-12-01).
export async function GET(request: Request): Promise<Response> {
  if (!fromSiteOrApp(request)) return new Response(null, { status: 403 });
  const actor = await sessionReader().current(request.headers);
  if (actor === null) return new Response(null, { status: 401 });
  const session = ReelSession.safeParse(
    new URL(request.url).searchParams.get("session"),
  );
  if (!session.success) return new Response(null, { status: 400 });
  const ordered = orderReels(
    await reels().catalogue(actor.userId, session.data),
    session.data,
  );
  const body: ReelsResponse = {
    reels: ordered.map(({ slug, name, version, seconds, files }) => ({
      slug,
      name,
      version,
      seconds,
      base: `/media/videos/${slug}/${version}/`,
      files,
    })),
    quizAfter: quizAfter(session.data, ordered.length),
  };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
