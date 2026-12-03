import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import {
  entitlements,
  preferences,
  sessionReader,
} from "../../../server/container";
import { Modal } from "../../ui/Modal";

type NewBookView = {
  firstName: string | null;
  maxMb: number | null;
  message: string | null;
};

// §5F, Q-P2-34, Q-P2-38 (P2-W11-S01): who may add a book and the plan's limits, for the
// page and for its card over Paths and Explore (owner, 2026-12-03).
export async function loadNewBook(
  searchParams: Promise<{ error?: string }>,
): Promise<NewBookView> {
  const actor = await sessionReader().current(await headers());
  if (actor === null) redirect("/join");
  // ADR-0029: guests play, and only play; the rest is for accounts.
  if (actor.isGuest) redirect("/sign-up");
  const chosen = await preferences().get(actor.userId);
  if (chosen === null) redirect("/onboarding");
  const { error } = await searchParams;
  // OPS-3: the plan's limits, as the upload checks them (null: no limit).
  const [maxMb, count] = await Promise.all([
    entitlements().limit(actor.userId, "books.max_mb"),
    entitlements().limit(actor.userId, "books.count"),
  ]);
  const errors: Record<string, string> = {
    not_pdf: "That file isn't a PDF.",
    too_large: `That PDF is over ${String(maxMb)} MB.`,
    limit: `You have ${String(count)} books, the most for now. Delete one to add another.`,
  };
  const message = error === undefined ? null : (errors[error] ?? null);
  return { firstName: chosen.firstName, maxMb, message };
}

// §5F, Q-P2-34, Q-P2-38 (P2-W11-S01): add a PDF book. It stays private; the notice says
// what leaves for the AI providers before anything is sent. The form posts to the
// upload route, which answers with a full page (Paths' books, or this form's refusal).
export function NewBook({
  maxMb,
  message,
  cancel,
}: {
  maxMb: number | null;
  message: string | null;
  cancel: ReactNode;
}) {
  return (
    <>
      <p className="text-ink-muted">
        Upload a PDF you&apos;re allowed to use. We split it into chapters and
        short sessions.{" "}
        {maxMb === null
          ? "Protected (DRM) PDFs can't be read."
          : `Up to ${String(maxMb)} MB; protected (DRM) PDFs can't be read.`}
      </p>
      <p className="text-sm">
        Your PDF stays private. Checkpoints send a chapter&apos;s text to our AI
        providers to write questions.
      </p>
      {message === null ? null : (
        <p role="alert" className="text-sm font-semibold text-wrong">
          {message}
        </p>
      )}
      <form
        action="/api/books"
        method="post"
        encType="multipart/form-data"
        className="flex flex-col gap-4"
      >
        <label className="flex flex-col gap-2 font-semibold">
          PDF file
          <input
            type="file"
            name="file"
            accept="application/pdf,.pdf"
            required
            className="text-sm font-normal"
          />
        </label>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="cursor-pointer rounded-full bg-ink px-5 py-2.5 font-semibold text-page"
          >
            Upload
          </button>
          {cancel}
        </div>
      </form>
    </>
  );
}

// Owner, 2026-12-03: "Add a book" from Paths or Explore opens as a card over the page,
// after the page's guards (loadNewBook). Cancel closes the card (a "dialog" form submission, which
// skips the file's required check), like the close button.
export function NewBookModal({
  maxMb,
  message,
}: {
  maxMb: number | null;
  message: string | null;
}) {
  return (
    <Modal labelledBy="new-book-title">
      <h2 id="new-book-title" className="pr-12 text-display">
        Add a book
      </h2>
      <div className="flex flex-col gap-4">
        <NewBook
          maxMb={maxMb}
          message={message}
          cancel={
            <button
              type="submit"
              formMethod="dialog"
              formNoValidate
              className="cursor-pointer text-sm font-semibold text-select"
            >
              Cancel
            </button>
          }
        />
      </div>
    </Modal>
  );
}
