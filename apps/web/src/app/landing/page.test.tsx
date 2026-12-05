import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import LandingPage from "./page";

const competitive = vi.hoisted(() => ({ shown: true }));
vi.mock("../competitive", () => ({
  get LEAGUES_AND_RANKED_SHOWN() {
    return competitive.shown;
  },
}));
afterEach(() => {
  competitive.shown = true;
});

// Public: renders with no session or server. Every way in is /join, except "Open the
// web app" and the footer's "Web games", which go to the app (owner, 2026-10-26).
test("the landing page sends visitors to join, and members to the app", () => {
  const html = renderToStaticMarkup(<LandingPage />);
  const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1] ?? "");
  const anchors = hrefs.filter((h) => h.startsWith("#"));
  expect(hrefs.filter((h) => h === "/")).toHaveLength(2);
  expect(hrefs.filter((h) => h === "/join").length).toBeGreaterThan(0);
  expect(
    hrefs.filter((h) => h !== "/" && h !== "/join" && !h.startsWith("#")),
  ).toEqual([]);
  for (const a of anchors) expect(html).toContain(`id="${a.slice(1)}"`);
});

// Owner (2026-12-01, ADR-0063): with leagues hidden, the page promises the season board
// instead (owner-approved copy).
test("with leagues hidden, the landing page names no league", () => {
  competitive.shown = false;
  const html = renderToStaticMarkup(<LandingPage />);
  expect(html).not.toMatch(/league/i);
  expect(html).toContain(
    "Rated 1v1s any time, and a season board that shows you climbing.",
  );
  expect(html).toContain("Your season board this week");
  expect(html).toContain("Season board · 8th → 5th");
  expect(html).toContain("Climb the season board");
});

// Owner, 2026-12-05: the preloader once per session, decided before it paints.
test("the page checks for a seen preloader before painting it", () => {
  const html = renderToStaticMarkup(<LandingPage />);
  expect(html.indexOf("iv_landing_intro")).toBeGreaterThan(0);
  expect(html.indexOf("iv_landing_intro")).toBeLessThan(
    html.indexOf('class="pre '),
  );
});
