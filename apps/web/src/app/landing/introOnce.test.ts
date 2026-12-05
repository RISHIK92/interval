// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import { INTRO_ONCE } from "./introOnce";

// Owner, 2026-12-05: the landing's preloader plays once per browser session; after
// that the page shows at once, its content without the preloader's wait.
// As the page runs it: an inline script (jsdom runs scripts in vitest).
const run = () => {
  const script = document.createElement("script");
  script.textContent = INTRO_ONCE;
  document.body.append(script);
  script.remove();
};
const hidden = () =>
  [...document.head.querySelectorAll("style")].some((s) =>
    s.textContent.includes(".landing .pre{display:none}"),
  );

afterEach(() => {
  sessionStorage.clear();
  document.head.innerHTML = "";
});

test("the first visit of a session plays the preloader", () => {
  run();
  expect(hidden()).toBe(false);
});

test("a later visit in the session skips it, and the content comes in at once", () => {
  run();
  run();
  expect(hidden()).toBe(true);
  const css = document.head.textContent;
  expect(css).toMatch(/\.landing \.d0\{animation-delay:0s\}/);
  expect(css).not.toMatch(/animation-delay:5/);
});
