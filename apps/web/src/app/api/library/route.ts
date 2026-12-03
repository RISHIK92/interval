import {
  type FeedSetup,
  LIBRARY_TABS,
  type LibraryItem,
  type LibraryResponse,
} from "@interval/api-client";
import { z } from "zod";
import { preferences, sessionReader } from "../../../server/container";
import { libraryView } from "../../library/view";

export const dynamic = "force-dynamic";

// Every answer depends on the session, so none is stored by a cache.
const NO_STORE = { "Cache-Control": "no-store" };

const Query = z.object({
  tab: z.enum(LIBRARY_TABS).default("saved"),
  // Cut, never refused, as the web's search box (QUERY_MAX there).
  q: z
    .string()
    .default("")
    .transform((q) => q.slice(0, 200)),
});

// Owner, 2026-12-03: the app's Library, read from the same view as the web's /library
// (library/view.ts). A read only: a browser sends no Origin on a same-origin GET, and
// another site can't read the answer (no CORS), so the session alone decides. Unsaving
// is the feed's own control (/api/feed/control); the Audio tab is /api/listen's queue.
export async function GET(request: Request): Promise<Response> {
  const actor = await sessionReader().current(request.headers);
  // ADR-0029: guests play, and only play; the Library is for accounts.
  if (actor === null || actor.isGuest)
    return new Response(null, { status: 401, headers: NO_STORE });
  if ((await preferences().get(actor.userId)) === null)
    return Response.json({ setup: "onboarding" } satisfies FeedSetup, {
      status: 409,
      headers: NO_STORE,
    });
  const params = new URL(request.url).searchParams;
  const query = Query.safeParse({
    tab: params.get("tab") ?? undefined,
    q: params.get("q") ?? undefined,
  });
  if (!query.success)
    return new Response(null, { status: 400, headers: NO_STORE });
  const { tab, q } = query.data;
  const view = await libraryView(actor.userId, q);
  // ADR-0058: titles, source names and the reader's own notes; never the article's text.
  const items: LibraryItem[] =
    tab === "saved"
      ? view.saved.map((item) => ({
          kind: "saved",
          itemId: item.itemId,
          title: item.articleTitle,
          sourceName: item.sourceName,
          minutes: item.minutes,
          state: item.state,
          linkBroken: item.linkBroken,
        }))
      : tab === "notes"
        ? view.notes.map((note) => ({
            kind: "note",
            noteId: note.noteId,
            itemId: note.itemId,
            title: note.articleTitle,
            sourceName: note.sourceName,
            note: note.body,
            updatedAt: note.updatedAt.toISOString(),
            linkBroken: note.linkBroken,
          }))
        : view.history.map((item) => ({
            kind: "history",
            itemId: item.itemId,
            title: item.articleTitle,
            sourceName: item.sourceName,
            openedAt: item.lastReadAt.toISOString(),
            state: item.state,
            linkBroken: item.linkBroken,
          }));
  const body: LibraryResponse = {
    counts: view.counts,
    reviewMinutes: view.reviewMinutes,
    items,
  };
  return Response.json(body, { headers: NO_STORE });
}
