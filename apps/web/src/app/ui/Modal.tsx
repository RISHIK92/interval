"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

// Owner, 2026-12-03: a flow asked for from a page opens as a card over it (an
// intercepted route) and a direct visit still gets the full page. A native modal
// dialog: the browser traps focus, closes it on Esc and puts it in the top layer.
// However it closes (Esc, the close button, the backdrop, a form with method
// "dialog"), the router goes back, so the URL and history follow the card.
export function Modal({
  labelledBy,
  children,
}: {
  labelledBy: string; // the id of the content's heading
  children: ReactNode;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    // Strict mode runs effects twice; showModal on an open dialog throws.
    if (element !== null && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      // Found by Presence, which closes a route card when a challenge is accepted.
      data-route-modal=""
      aria-labelledby={labelledBy}
      onClose={() => {
        router.back();
      }}
      onClick={(event) => {
        // The content fills the dialog's box, so a click on the box itself is outside it.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="mx-0 mt-auto mb-0 max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-[28px] border border-b-0 border-hairline bg-card text-ink shadow-card backdrop:bg-black/40 backdrop:backdrop-blur-sm motion-safe:animate-sheet-up sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-[36rem] sm:rounded-[28px] sm:border-b sm:motion-safe:animate-modal-in"
    >
      <div className="relative flex flex-col gap-6 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6">
        {/* First, so showModal focuses it rather than the content's first action. */}
        <button
          type="button"
          aria-label="Close"
          onClick={() => {
            dialog.current?.close();
          }}
          className="absolute top-3 right-3 flex size-11 cursor-pointer items-center justify-center rounded-full text-ink-muted hover:bg-well hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
        {children}
      </div>
    </dialog>
  );
}
