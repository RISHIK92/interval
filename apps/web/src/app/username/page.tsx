import { redirect } from "next/navigation";
import { askUsernameAt } from "./gate";
import { localPath } from "./next";

export const dynamic = "force-dynamic";

// P3-W14-S05 (§6.7, Q-P3-11). Owner, 2026-12-04: the username is asked on a card over
// home (UsernameCard); an old link here lands there, keeping where to go back.
export default async function UsernamePage(props: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await props.searchParams;
  redirect(askUsernameAt(localPath(next)));
}
