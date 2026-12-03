// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { AcceptedBanner } from "./Presence";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Owner, 2026-12-03: a route card (Challenge a friend) makes the page behind it inert, so
// an accepted challenge closes it first: Join now must be reachable. Other dialogs stay.
test("an accepted challenge closes an open route card, and only that", () => {
  const card = document.createElement("dialog");
  card.setAttribute("data-route-modal", "");
  card.setAttribute("open", "");
  const other = document.createElement("dialog");
  other.setAttribute("open", "");
  const close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  HTMLDialogElement.prototype.close = close;
  document.body.append(card, other);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(<AcceptedBanner accepted={null} onDone={vi.fn()} />);
  });
  expect(card.open).toBe(true);
  act(() => {
    root.render(
      <AcceptedBanner
        accepted={{ matchId: "m-1", mode: "sprint" }}
        onDone={vi.fn()}
      />,
    );
  });
  expect(card.open).toBe(false);
  expect(other.open).toBe(true);
  expect(host.textContent).toContain("Join now");
  act(() => {
    root.unmount();
  });
});
