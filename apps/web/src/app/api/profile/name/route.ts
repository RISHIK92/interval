import { ProfileNameBody, type ProfileNameProblem } from "@interval/api-client";
import { rename } from "../../../../server/accounts";
import { profileAppAccount } from "../../../../server/app-account";
import { accounts } from "../../../../server/container";
import { jsonBody } from "../../../../server/json-body";

export const dynamic = "force-dynamic";

// Owner, 2026-12-03: the app's Save name, as Settings' on the web (saveNameAction), with
// sign-up's limits (server/accounts.ts).
export async function PUT(request: Request): Promise<Response> {
  const account = await profileAppAccount(request, { changes: true });
  if (account instanceof Response) return account;
  const raw = await jsonBody(request, 1024);
  if (!raw.ok) return new Response(null, { status: raw.status });
  const body = ProfileNameBody.safeParse(raw.value);
  if (
    !body.success ||
    !(await rename(accounts(), account.actor.userId, body.data.firstName))
  )
    return Response.json({ problem: "name" } satisfies ProfileNameProblem, {
      status: 400,
    });
  return new Response(null, { status: 204 });
}
