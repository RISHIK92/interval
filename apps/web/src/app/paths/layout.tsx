import type { ReactNode } from "react";

// Owner, 2026-12-03: Paths' pages, with room for a card opened over them (the @modal
// slot: "Add a book").
export default function PathsLayout({
  children,
  modal,
}: {
  children: ReactNode;
  modal: ReactNode;
}) {
  return (
    <>
      {children}
      {modal}
    </>
  );
}
