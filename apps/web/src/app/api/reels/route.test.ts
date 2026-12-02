import { ReelsResponse } from "@interval/api-client";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor, ReelCard } from "../../../server/ports";

// ADR-0064: the Reels feed for one visit; guests watch too.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const catalogue =
  vi.fn<(userId: string, sessionId: string) => Promise<ReelCard[]>>();
vi.mock("../../../server/container", () => ({
  sessionReader: () => ({ current }),
  reels: () => ({ catalogue }),
}));
vi.mock("../../../env", () => ({
  env: () => ({
    BETTER_AUTH_URL: "http://localhost:3100",
    NODE_ENV: "production",
  }),
}));

const guest: Actor = { userId: "g1", isGuest: true, betaGroup: "student" };
const APP = { "expo-origin": "interval://", "interval-platform": "ios" };
const SESSION = "3b1f8e0c-6a52-4d5e-9a3c-0f4f1b2c7d11";
afterEach(() => {
  vi.clearAllMocks();
});
const get = async (query: string, headers: Record<string, string> = APP) => {
  const { GET } = await import("./route");
  return GET(
    new Request(`http://localhost:3100/api/reels${query}`, { headers }),
  );
};
const card = (slug: string, signals: Partial<ReelCard> = {}): ReelCard => ({
  conceptId: slug,
  slug,
  name: slug.toUpperCase(),
  version: "0123456789ab",
  seconds: 90,
  files: ["timing.json"],
  due: false,
  probability: null,
  mastered: false,
  interest: false,
  watchedRecently: false,
  prerequisites: [],
  ...signals,
});

test("the feed in order with its quiz cards, the same on a reload", async () => {
  current.mockResolvedValue(guest);
  catalogue.mockResolvedValue([
    card("plain"),
    card("due", { due: true }),
    ...Array.from({ length: 10 }, (_, i) => card(`c${String(i)}`)),
  ]);
  const response = await get(`?session=${SESSION}`);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const body = ReelsResponse.parse(await response.json());
  expect(catalogue).toHaveBeenCalledWith("g1", SESSION);
  expect(body.reels).toHaveLength(12);
  expect(body.reels[0]).toEqual({
    slug: "due",
    name: "DUE",
    version: "0123456789ab",
    seconds: 90,
    base: "/media/videos/due/0123456789ab/",
    files: ["timing.json"],
  });
  expect(body.quizAfter.length).toBeGreaterThan(0);
  expect(body.quizAfter[0]).toBeGreaterThanOrEqual(3);
  expect(body.quizAfter[0]).toBeLessThanOrEqual(5);
  const again = ReelsResponse.parse(
    await (await get(`?session=${SESSION}`)).json(),
  );
  expect(again).toEqual(body);
});

// A browser sends no Origin on a same-origin GET: the site's own read carries none.
test("the site's own read, with no Origin, gets the feed", async () => {
  current.mockResolvedValue(guest);
  catalogue.mockResolvedValue([card("plain")]);
  expect((await get(`?session=${SESSION}`, {})).status).toBe(200);
});

test("refused: signed out, or no session", async () => {
  current.mockResolvedValue(guest);
  expect((await get("")).status).toBe(400);
  expect((await get("?session=nope")).status).toBe(400);
  current.mockResolvedValue(null);
  expect((await get(`?session=${SESSION}`)).status).toBe(401);
  expect(catalogue).not.toHaveBeenCalled();
});
