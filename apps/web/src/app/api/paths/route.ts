import type { PathsResponse } from "@interval/api-client";
import { paths } from "../../../server/container";
import { appAccount } from "../../../server/app-account";

export const dynamic = "force-dynamic";

// P4-W21-S03 (§5F): the live paths, with the user's status on each (several may be
// active, ADR-0066).
export async function GET(request: Request): Promise<Response> {
  const context = await appAccount(request);
  if (context instanceof Response) return context;
  const live = await paths().live(context.userId);
  const body: PathsResponse = {
    paths: live.map((p) => ({
      pathId: p.pathId,
      name: p.name,
      why: p.why,
      sections: p.sections,
      readings: p.readings,
      minutes: p.minutes,
      mine: p.mine,
      retired: p.retired,
      topic: p.topic,
      progress: p.progress,
      finished: p.finished,
    })),
  };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
