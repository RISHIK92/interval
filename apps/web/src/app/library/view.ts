import { LIBRARY_LIMIT, type ListenExplainer } from "@interval/api-client";
import { library, listening, notes, quizzes } from "../../server/container";
import type { HistoryItem, NoteEntry, SavedItem } from "../../server/ports";
import { reviewMinutes } from "../reviewTime";

type DueConcept = { conceptId: string; name: string };

export type LibraryView = {
  // Of everything listed, whatever the search.
  counts: { saved: number; notes: number; audio: number; due: number };
  due: DueConcept[];
  // About how long the due review takes (wireframe 08); null when nothing is due.
  reviewMinutes: number | null;
  audio: ListenExplainer[];
  // Narrowed by the search, when there is one.
  saved: SavedItem[];
  notes: NoteEntry[];
  history: HistoryItem[];
};

// Owner, 2026-12-03: what the web's /library and the app's /api/library both show, read
// once from the same ports. Everything, hidden sources included: it is the reader's own
// record, not the feed (§5I, C-06). The search narrows Saved and History by title or
// source, Notes by the note or its article's title, ignoring case.
export async function libraryView(
  userId: string,
  query: string,
): Promise<LibraryView> {
  const [saved, history, written, due, listen] = await Promise.all([
    library().saves(userId, LIBRARY_LIMIT),
    library().history(userId, LIBRARY_LIMIT),
    notes().list(userId, LIBRARY_LIMIT),
    quizzes().dueReviews(userId),
    listening().queue(userId),
  ]);
  const needle = query.trim().toLowerCase();
  const found = (...fields: string[]) =>
    needle === "" || fields.some((f) => f.toLowerCase().includes(needle));
  return {
    counts: {
      saved: saved.length,
      notes: written.length,
      audio: listen.queue.length,
      due: due.length,
    },
    due: due.map(({ conceptId, name }) => ({ conceptId, name })),
    reviewMinutes: due.length === 0 ? null : reviewMinutes(due.length),
    audio: listen.queue,
    saved: saved.filter((s) => found(s.articleTitle, s.sourceName)),
    notes: written.filter((n) => found(n.body, n.articleTitle)),
    history: history.filter((h) => found(h.articleTitle, h.sourceName)),
  };
}
