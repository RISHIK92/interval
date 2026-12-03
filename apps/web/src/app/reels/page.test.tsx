import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor, PreferencesStore } from "../../server/ports";

const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const get = vi.fn<PreferencesStore["get"]>();
vi.mock("../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

afterEach(() => {
  vi.clearAllMocks();
});

async function page(): Promise<string> {
  const { default: ReelsPage } = await import("./page");
  return renderToStaticMarkup(await ReelsPage());
}

// ADR-0064 (owner, 2026-12-01): a signed-out visitor goes to /join; guests watch too.
test("signed out goes to /join", async () => {
  current.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/join");
});

test("a guest gets the feed, with Reels the current tab", async () => {
  current.mockResolvedValue({
    userId: "g1",
    isGuest: true,
    betaGroup: "student",
  });
  const html = await page();
  expect(get).not.toHaveBeenCalled();
  expect(html).toContain("Loading reels");
  expect(html).toContain("motion-safe:animate-pulse");
  expect(html).not.toContain("Loading reels…");
  expect(html).toMatch(
    /<a(?=[^>]*href="\/reels")(?=[^>]*aria-current="page")[^>]*>/,
  );
});

test("an account's sidebar names it", async () => {
  current.mockResolvedValue({
    userId: "u1",
    isGuest: false,
    betaGroup: "student",
  });
  get.mockResolvedValue({
    goals: ["stay-sharp"],
    topics: ["databases"],
    level: "beginner",
    firstName: "ada",
    name: "ada",
    onboardedAt: new Date(0),
  });
  const html = await page();
  expect(html).toMatch(/<h1[^>]*>Reels<\/h1>/);
  expect(html).toContain(">ada<");
});

test("an account not onboarded goes to /onboarding", async () => {
  current.mockResolvedValue({
    userId: "u1",
    isGuest: false,
    betaGroup: "student",
  });
  get.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/onboarding");
});
