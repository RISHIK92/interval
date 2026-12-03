import { LibraryResponse, type LibraryTab } from "@interval/api-client";
import { api, got } from "./api";

// Owner, 2026-12-03: Library's Saved, Notes and History, as the web's /library reads
// them; its Audio tab is the player's queue (lib/listen.ts), and unsave is the card
// control the feed and the reader send (lib/feed.ts). A 409 (conflict) means onboarding
// or the username is still to do, on the web.
export const readLibrary = async (tab: LibraryTab, q: string) => {
  const query = new URLSearchParams({ tab });
  if (q !== "") query.set("q", q);
  return got(
    await api(`/api/library?${query.toString()}`, { method: "GET" }),
    LibraryResponse,
    "library",
  );
};
