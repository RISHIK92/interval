import { profileAppAccount } from "../../../../server/app-account";
import { resetInferred } from "../../../../server/profile-choices";

export const dynamic = "force-dynamic";

// Owner, 2026-12-03 (§5A: "view, edit, or reset anything inferred"): the app's Reset
// inferred interests, as the web's; the explicit choices stay (PER-1).
export async function POST(request: Request): Promise<Response> {
  const account = await profileAppAccount(request, { changes: true });
  if (account instanceof Response) return account;
  await resetInferred(account.actor.userId);
  return new Response(null, { status: 204 });
}
