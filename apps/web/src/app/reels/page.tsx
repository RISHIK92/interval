import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { preferences, sessionReader } from "../../server/container";
import { TabBar } from "../TabBar";
import { ReelsFeed } from "./ReelsFeed";

export const dynamic = "force-dynamic";

// ADR-0064: Reels, a vertical feed of concept videos with a quiz card every few. Guests
// watch too, their views and answers kept on the guest account; a signed-out visitor
// goes to /join (owner, 2026-12-01).
export default async function ReelsPage() {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  const chosen = actor.isGuest ? null : await preferences().get(actor.userId);
  // An account picks its interests first, as for Library and Explore: the order reads
  // them (ADR-0064). Guests have none to pick.
  if (!actor.isGuest && chosen === null) redirect("/onboarding");
  return (
    <div className="lg:pl-50">
      <main>
        <h1 className="sr-only">Reels</h1>
        <ReelsFeed />
      </main>
      <TabBar current="reels" firstName={chosen?.firstName ?? null} />
    </div>
  );
}
