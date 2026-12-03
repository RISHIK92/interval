import Link from "next/link";
import { TabBar } from "../../TabBar";
import { Card } from "../../ui/Card";
import { loadNewBook, NewBook } from "./NewBook";

export const dynamic = "force-dynamic";

// §5F, Q-P2-34, Q-P2-38 (P2-W11-S01): add a PDF book, as a page. A direct visit and the
// upload's refusals land here; from Paths and Explore it opens as a card over the page
// instead (@modal/(..)books/new; owner, 2026-12-03).
export default async function NewBookPage(props: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { firstName, maxMb, message } = await loadNewBook(props.searchParams);
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:mx-0 lg:max-w-[50.5rem] lg:pt-10 lg:pl-58">
      <TabBar current="paths" firstName={firstName} />
      <h1 className="text-display">Add a book</h1>
      <Card className="flex flex-col gap-4 p-5">
        <NewBook
          maxMb={maxMb}
          message={message}
          cancel={
            <Link href="/paths" className="text-sm font-semibold text-select">
              Cancel
            </Link>
          }
        />
      </Card>
    </main>
  );
}
