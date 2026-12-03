import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor, Entitlements } from "../../../server/ports";

// Owner, 2026-12-03: "Challenge a friend" from Play opens as a card over it
// (@modal/(.)challenge), with the page's content and guards (P3-W17-S03, Q-P3-16).
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const can = vi.fn<Entitlements["can"]>(() => Promise.resolve(true));
let gameConfigured = true;
vi.mock("../../../server/container", () => ({
  sessionReader: () => ({ current }),
  entitlements: () => ({ can }),
  preferences: () => ({ get: () => Promise.resolve(null) }),
}));
const requireUsername = vi.fn(() => Promise.resolve());
vi.mock("../../username/gate", () => ({ requireUsername }));
vi.mock("./actions", () => ({ createChallengeAction: vi.fn() }));
vi.mock("../../../env", () => ({
  gameEnv: () => (gameConfigured ? { GAME_TICKET_SECRET: "s" } : null),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  useRouter: () => ({ back: vi.fn() }),
}));

const guest: Actor = { userId: "g1", isGuest: true, betaGroup: "student" };
const user: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };

afterEach(() => {
  vi.clearAllMocks();
  gameConfigured = true;
});

async function modal(t?: string): Promise<string> {
  const { default: ChallengeModal } =
    await import("../@modal/(.)challenge/page");
  return renderToStaticMarkup(
    await ChallengeModal({
      searchParams: Promise.resolve(t === undefined ? {} : { t }),
    }),
  );
}

test("a dialog named by its heading, with the games, a made link, and no Back to Play", async () => {
  current.mockResolvedValue(guest);
  const choose = await modal();
  expect(choose).toMatch(/<dialog[^>]*aria-labelledby="challenge-title"/);
  expect(choose).toMatch(/<h2 id="challenge-title"[^>]*>Challenge a friend</);
  expect(choose).toContain('aria-label="Close"');
  expect(choose).toContain("60-second sprint");
  expect(choose).toContain("Fastest finger");
  expect(choose).not.toContain("Back to Play");
  const made = await modal("AbCdEfGhIjKlMnOpQrStUv");
  expect(made).toContain("/c/AbCdEfGhIjKlMnOpQrStUv");
  expect(made).not.toContain("Which game?");
  can.mockImplementation((_, c) => Promise.resolve(c !== "play.sprint"));
  expect(await modal()).not.toContain("60-second sprint");
});

test("the page's guards: signed in, a username for accounts, live games on the plan and configured", async () => {
  current.mockResolvedValue(null);
  await expect(modal()).rejects.toThrow("redirect:/play");
  current.mockResolvedValue(user);
  await modal();
  expect(requireUsername).toHaveBeenCalledWith("u1", "/play/challenge");
  current.mockResolvedValue(guest);
  requireUsername.mockClear();
  await modal();
  expect(requireUsername).not.toHaveBeenCalled();
  can.mockImplementation((_, c) => Promise.resolve(c !== "play.live"));
  await expect(modal()).rejects.toThrow("redirect:/play");
  can.mockImplementation(() => Promise.resolve(true));
  gameConfigured = false;
  await expect(modal()).rejects.toThrow("redirect:/play");
});
