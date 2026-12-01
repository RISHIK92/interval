import { ReelQuizBody, type ReelQuizResponse } from "@interval/api-client";
import { reels, sessionReader } from "../../../../server/container";
import { pickQuestion } from "../../../../server/reels";
import { fromSiteOrApp } from "../../../../server/same-origin";

export const dynamic = "force-dynamic";

// ADR-0064 (owner, 2026-12-01): the quiz card at `slot`, for the reels of the window it
// closes: one question from those watched this visit, never one answered right; the
// concept due for review first, then the weakest. Null: no card, the next window starts.
export async function POST(request: Request): Promise<Response> {
  if (!fromSiteOrApp(request)) return new Response(null, { status: 403 });
  const actor = await sessionReader().current(request.headers);
  if (actor === null) return new Response(null, { status: 401 });
  const body = ReelQuizBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400 });
  const { session, slot, slugs } = body.data;
  // Seeded by the card, and kept as the card's: a reload asks the same while it's
  // unanswered, and only that question can be answered there.
  const picked = await reels().quizCard(
    actor.userId,
    session,
    slot,
    slugs,
    (candidates) => pickQuestion(candidates, `${session}:${String(slot)}`),
  );
  const result: ReelQuizResponse = {
    question:
      picked === null
        ? null
        : {
            key: picked.key,
            slug: picked.slug,
            conceptName: picked.conceptName,
            stem: picked.stem,
            options: picked.options,
            citation: picked.citation,
          },
  };
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
