// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GitHubNudge } from "./GitHubNudge";
import { OnboardingSteps, type Step } from "./OnboardingSteps";

// Owner, 2026-12-05: skipping the GitHub step first shows a card with what connecting
// adds; it still lets the user skip. jsdom has no showModal, so it is stood in for.
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const showModal = vi.fn(function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
});
let root: Root;
let host: HTMLDivElement;

const steps: Step[] = [
  {
    title: "Got projects on GitHub?",
    tone: "software-design",
    plan: "GitHub",
    done: false,
    nudge: (
      <GitHubNudge
        href="/api/github/connect?from=onboarding"
        action="Connect GitHub"
      />
    ),
    fields: <p>graph</p>,
  },
  {
    title: "What brings you here?",
    tone: "system-design",
    plan: "Goal",
    fields: <input type="radio" name="goal" value="interviews" />,
  },
];

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  showModal.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(<OnboardingSteps steps={steps} start={0} alert={null} />);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
});

const button = (name: RegExp) => {
  const found = [...host.querySelectorAll("button")].find((b) =>
    name.test(b.textContent),
  );
  if (found === undefined) throw new Error(`no button ${String(name)}`);
  return found;
};
const step = (i: number) =>
  host.querySelector<HTMLElement>(`[data-step="${String(i)}"]`);
const dialog = () => host.querySelector("dialog");

test("skipping GitHub first shows what connecting adds, and stays on the step", () => {
  act(() => {
    button(/Skip for now/).click();
  });
  expect(showModal).toHaveBeenCalledOnce();
  expect(dialog()?.hasAttribute("open")).toBe(true);
  expect(step(0)?.hidden).toBe(false);
  const text = dialog()?.textContent ?? "";
  expect(text).toMatch(/For your project/);
  expect(text).toMatch(/Never your code/i);
  const connect = dialog()?.querySelector("a");
  expect(connect?.getAttribute("href")).toBe(
    "/api/github/connect?from=onboarding",
  );
  expect(connect?.textContent).toMatch(/Connect GitHub/);
});

test("Skip anyway still skips", () => {
  act(() => {
    button(/Skip for now/).click();
  });
  act(() => {
    button(/Skip anyway/).click();
  });
  expect(dialog()?.hasAttribute("open") ?? false).toBe(false);
  expect(step(0)?.hidden).toBe(true);
  expect(step(1)?.hidden).toBe(false);
});

test("reaching for Skip anyway pleads once more, without trapping it", () => {
  act(() => {
    button(/Skip for now/).click();
  });
  const skip = button(/Skip anyway/);
  act(() => {
    skip.focus();
  });
  expect(dialog()?.querySelector("[aria-live]")?.textContent).not.toBe("");
  expect(dialog()?.textContent).toMatch(/Without GitHub/);
  // The note stays where it was (blurred, inert): a card that shrank would slide
  // Skip anyway away from the pointer and flicker (owner's recording, 2026-12-05).
  expect(dialog()?.querySelector("[inert]")?.textContent).toMatch(
    /For your project/,
  );
  expect(document.activeElement).toBe(skip);
  act(() => {
    skip.click();
  });
  expect(step(1)?.hidden).toBe(false);
});

test("Skip anyway closes the card first, so focus goes back to the stepper", () => {
  const close = vi.spyOn(HTMLDialogElement.prototype, "close");
  act(() => {
    button(/Skip for now/).click();
  });
  act(() => {
    button(/Skip anyway/).click();
  });
  expect(close).toHaveBeenCalled();
});

test("Esc closes the card and keeps the user on the GitHub step", () => {
  act(() => {
    button(/Skip for now/).click();
  });
  act(() => {
    dialog()?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  expect(dialog()?.hasAttribute("open")).toBe(false);
  expect(step(0)?.hidden).toBe(false);
});

test("reopened after Esc, the card starts calm again", () => {
  act(() => {
    button(/Skip for now/).click();
  });
  act(() => {
    button(/Skip anyway/).focus();
  });
  act(() => {
    dialog()?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  act(() => {
    button(/Skip for now/).click();
  });
  expect(dialog()?.textContent).not.toMatch(/Without GitHub/);
});

test("a step already done moves on with no card", () => {
  act(() => {
    root.render(
      <OnboardingSteps
        steps={steps.map((s, i) => (i === 0 ? { ...s, done: true } : s))}
        start={0}
        alert={null}
      />,
    );
  });
  act(() => {
    button(/Continue/).click();
  });
  expect(showModal).not.toHaveBeenCalled();
  expect(step(1)?.hidden).toBe(false);
});

test("reaching for Connect lights the card and the page, and letting go calms them", () => {
  act(() => {
    button(/Skip for now/).click();
  });
  const connect = dialog()?.querySelector("a");
  act(() => {
    connect?.focus();
  });
  expect(dialog()?.hasAttribute("data-keen")).toBe(true);
  expect(
    dialog()?.querySelectorAll(".fixed[aria-hidden] > span").length,
  ).toBeGreaterThan(0);
  act(() => {
    connect?.blur();
  });
  expect(dialog()?.hasAttribute("data-keen")).toBe(false);
  expect(dialog()?.querySelector(".fixed[aria-hidden]")).toBeNull();
});
