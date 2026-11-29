import type { ArticleState } from "../server/ports";

// ADR-0058: the two states an article shows once opened; an unread one shows none.
export function stateLabel(state: ArticleState): string | null {
  if (state === "continue_reading") return "Continue reading";
  if (state === "completed") return "Completed";
  return null;
}

// Owner's design (2026-11-29): a feed card's state chip, and its tab in the deck; an
// unread article was picked for you.
export function cardLabel(state: ArticleState): string {
  return stateLabel(state) ?? "Picked for you";
}
