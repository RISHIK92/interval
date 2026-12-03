import { loadNewBook, NewBookModal } from "../../../../books/new/NewBook";

export const dynamic = "force-dynamic";

// Owner, 2026-12-03: "Add a book" from Paths opens as a card over it, with the page's
// guards (P2-W11-S01).
export default async function AddBookOverPaths(props: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { maxMb, message } = await loadNewBook(props.searchParams);
  return <NewBookModal maxMb={maxMb} message={message} />;
}
