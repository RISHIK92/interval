// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Owner, 2026-12-04: the username is asked on a card over home that can't be closed.
// jsdom has no showModal, so the browser's part is stood in for: showModal opens, close
// shuts and fires "close" (as Chrome does on a repeated Esc).
vi.mock("./actions", () => ({ chooseUsernameAction: vi.fn() }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const showModal = vi.fn(function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
});
let root: Root;
let host: HTMLDivElement;

beforeEach(async () => {
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  const { UsernameCard } = await import("./UsernameCard");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(<UsernameCard next="/play" problem={null} tried={null} />);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  showModal.mockClear();
});

const dialog = () => {
  const found = host.querySelector("dialog");
  if (found === null) throw new Error("no dialog");
  return found;
};

test("opens as a modal with no way to close it", () => {
  expect(showModal).toHaveBeenCalled();
  expect(dialog().open).toBe(true);
  expect(host.querySelector('[aria-label="Close"]')).toBeNull();
  expect(dialog().getAttribute("closedby")).toBe("none");
  // Esc's cancel is refused.
  const cancel = new Event("cancel", { cancelable: true });
  dialog().dispatchEvent(cancel);
  expect(cancel.defaultPrevented).toBe(true);
});

test("closed by the browser anyway, it opens again", () => {
  showModal.mockClear();
  act(() => {
    dialog().close();
  });
  expect(showModal).toHaveBeenCalledOnce();
  expect(dialog().open).toBe(true);
});
