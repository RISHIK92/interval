import { ReelAnswerBody, type ReelAnswerResult } from "@interval/api-client";
import { events, reels, sessionReader } from "../../../../server/container";
import { appPlatform, fromSiteOrApp } from "../../../../server/same-origin";

export const dynamic = "force-dynamic";

// ADR-0064: a quiz card's answer or a predict beat's, checked by the server: practice
// for its concept (mastery and spaced review). 409 for a second answer to the question
// or the card this visit; 404 for a key that can't be answered here.
export async function POST(request: Request): Promise<Response> {
  if (!fromSiteOrApp(request)) return new Response(null, { status: 403 });
  const actor = await sessionReader().current(request.headers);
  if (actor === null) return new Response(null, { status: 401 });
  const body = ReelAnswerBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400 });
  const { session, slot, key, chosen } = body.data;
  const got = await reels().answer(actor.userId, session, slot, key, chosen);
  if (got === null) return new Response(null, { status: 404 });
  if (got === "repeat") return new Response(null, { status: 409 });
  const source = appPlatform(request);
  events().emit(
    "reel_quiz_answered",
    {
      concept_id: got.conceptId,
      kind: got.kind,
      result: got.correct ? "right" : "wrong",
    },
    { ...actor, sessionId: null, ...(source === undefined ? {} : { source }) },
  );
  const result: ReelAnswerResult = {
    correct: got.correct,
    correctOption: got.correctOption,
    explain: got.explain,
  };
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
