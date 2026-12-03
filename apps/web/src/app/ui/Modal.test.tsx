// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Modal } from "./Modal";

// Owner, 2026-12-03: a flow over the page it was asked from, as a native modal dialog;
// every way out goes back. jsdom has no showModal, so the browser's part is stood in for:
// showModal opens, close shuts and fires "close" (as Esc does after "cancel").
const back = vi.fn<() => void>();
vi.mock("next/navigation", () => ({ useRouter: () => ({ back }) }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const showModal = vi.fn(function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
});
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(
      <Modal labelledBy="t">
        <h2 id="t">Add a book</h2>
        <p>Inside</p>
      </Modal>,
    );
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.clearAllMocks();
});

const dialog = () => {
  const found = host.querySelector("dialog");
  if (found === null) throw new Error("no dialog");
  return found;
};

test("it opens as a modal, named by its heading", () => {
  expect(showModal).toHaveBeenCalledTimes(1);
  expect(dialog().open).toBe(true);
  const name = dialog().getAttribute("aria-labelledby");
  expect(name).toBe("t");
  expect(document.getElementById("t")?.textContent).toBe("Add a book");
  expect(back).not.toHaveBeenCalled();
});

test("the close button, named Close, goes back", () => {
  const close = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Close"]',
  );
  act(() => {
    close?.click();
  });
  expect(back).toHaveBeenCalledTimes(1);
});

test("Esc (the dialog closing) goes back", () => {
  act(() => {
    dialog().close();
  });
  expect(back).toHaveBeenCalledTimes(1);
});

test("a click on the backdrop goes back; a click inside doesn't", () => {
  act(() => {
    host.querySelector("p")?.click();
  });
  expect(back).not.toHaveBeenCalled();
  act(() => {
    dialog().click();
  });
  expect(back).toHaveBeenCalledTimes(1);
});
