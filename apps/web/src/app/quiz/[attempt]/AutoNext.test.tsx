// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AutoNext } from "./AutoNext";

// Owner, 2026-12-05: a sprint's answer shows for a glimpse, then the next question
// opens by itself; opening "Report a problem" holds it.
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const assign = vi.fn();
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { assign });
  assign.mockClear();
  host = document.createElement("div");
  host.innerHTML = "<details><summary>Report</summary></details>";
  document.body.append(host);
  const mount = document.createElement("div");
  host.append(mount);
  root = createRoot(mount);
  act(() => {
    root.render(<AutoNext href="/quiz/7" ms={900} />);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("after the glimpse, the next question opens", () => {
  act(() => {
    vi.advanceTimersByTime(899);
  });
  expect(assign).not.toHaveBeenCalled();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(assign).toHaveBeenCalledWith("/quiz/7");
});

test("opening a report holds it", () => {
  const details = host.querySelector("details");
  act(() => {
    if (details === null) throw new Error("no details");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
  });
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(assign).not.toHaveBeenCalled();
});

test("opening the exit dialog holds it; a toggle to closed doesn't", () => {
  const closed = new Event("toggle");
  Object.assign(closed, { newState: "closed" });
  act(() => {
    document.body.dispatchEvent(closed);
  });
  const opened = new Event("toggle");
  Object.assign(opened, { newState: "open" });
  act(() => {
    document.body.dispatchEvent(opened);
  });
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(assign).not.toHaveBeenCalled();
});

test("leaving the page first moves nowhere", () => {
  act(() => {
    root.unmount();
  });
  root = createRoot(document.createElement("div"));
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(assign).not.toHaveBeenCalled();
});
