import { UnhideSourceBody } from "@interval/api-client";
import { profileAppAccount } from "../../../../server/app-account";
import { jsonBody } from "../../../../server/json-body";
import { showSourceAgain } from "../../../../server/profile-choices";

export const dynamic = "force-dynamic";

// Owner, 2026-12-03 (§5C hide source, Q-P1-36): the app's Show again on a hidden source,
// as the web's. 404 when it wasn't hidden.
export async function POST(request: Request): Promise<Response> {
  const account = await profileAppAccount(request, { changes: true });
  if (account instanceof Response) return account;
  const raw = await jsonBody(request, 1024);
  if (!raw.ok) return new Response(null, { status: raw.status });
  const body = UnhideSourceBody.safeParse(raw.value);
  if (!body.success) return new Response(null, { status: 400 });
  const shown = await showSourceAgain(account.actor.userId, body.data.sourceId);
  return new Response(null, {
    status: shown === "shown" ? 204 : shown === "malformed" ? 400 : 404,
  });
}
