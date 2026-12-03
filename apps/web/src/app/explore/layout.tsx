import type { ReactNode } from "react";

// Owner, 2026-12-03: Explore's pages, with room for a card opened over them (the @modal
// slot: "Add a book").
export default function ExploreLayout({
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
