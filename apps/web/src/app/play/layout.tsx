import type { ReactNode } from "react";

// Owner, 2026-12-03: Play's pages, with room for a card opened over them (the @modal
// slot: "Challenge a friend").
export default function PlayLayout({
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
