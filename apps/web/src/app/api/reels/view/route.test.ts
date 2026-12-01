import { ReelViewResult } from "@interval/api-client";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor, ReelViewed } from "../../../../server/ports";

// ADR-0064: a reel's watch this visit; watched is 60% played and 80% reached.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const view = vi.fn<() => Promise<ReelViewed | null>>();
const qualify = vi.fn<() => Promise<boolean>>();
const emit = vi.fn();
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  reels: () => ({ view, qualify }),
  events: () => ({ emit }),
}));
vi.mock("../../../../env", () => ({
  env: () => ({
    BETTER_AUTH_URL: "http://localhost:3100",
    NODE_ENV: "production",
  }),
}));

const account: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
const APP = { "expo-origin": "interval://", "interval-platform": "android" };
const SESSION = "3b1f8e0c-6a52-4d5e-9a3c-0f4f1b2c7d11";
afterEach(() => {
  vi.clearAllMocks();
});
const post = async (body: unknown, headers: Record<string, string> = APP) => {
  const { POST } = await import("./route");
  return POST(
    new Request("http://localhost:3100/api/reels/view", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};
const report = (event: string, played = 10, reached = 10) => ({
  session: SESSION,
  slug: "jwt",
  version: "0123456789ab",
  played,
  reached,
  event,
});
const seen = (
  played: number,
  reached: number,
  qualified = false,
  first = false,
) => ({
  conceptId: "7",
  seconds: 100,
  played,
  reached,
  qualified,
  first,
});

test("a start is recorded and counted; not yet watched", async () => {
  current.mockResolvedValue(account);
  view.mockResolvedValue(seen(1, 1, false, true));
  const response = await post(report("started", 1, 1));
  expect(ReelViewResult.parse(await response.json())).toEqual({
    qualified: false,
  });
  expect(view).toHaveBeenCalledWith("u1", SESSION, {
    slug: "jwt",
    version: "0123456789ab",
    played: 1,
    reached: 1,
  });
  expect(qualify).not.toHaveBeenCalled();
  expect(emit).toHaveBeenCalledWith(
    "reel_started",
    { concept_id: "7" },
    expect.objectContaining({
      userId: "u1",
      sessionId: null,
      source: "android",
    }),
  );
});

test("60% played and 80% reached qualifies, once; progress emits nothing", async () => {
  current.mockResolvedValue(account);
  view.mockResolvedValueOnce(seen(60, 79));
  expect(await (await post(report("progress"))).json()).toEqual({
    qualified: false,
  });
  view.mockResolvedValueOnce(seen(60, 80));
  expect(await (await post(report("progress"))).json()).toEqual({
    qualified: true,
  });
  expect(qualify).toHaveBeenCalledWith("u1", SESSION, "7");
  view.mockResolvedValueOnce(seen(100, 100, true));
  expect(await (await post(report("finished"))).json()).toEqual({
    qualified: true,
  });
  expect(qualify).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith(
    "reel_finished",
    { concept_id: "7" },
    expect.anything(),
  );
});

test("a start counts once a visit: a reel already reported isn't started again", async () => {
  current.mockResolvedValue(account);
  view.mockResolvedValue(seen(30, 30));
  await post(report("started"));
  expect(emit).not.toHaveBeenCalled();
});

test("a skip is counted, unless the reel was watched", async () => {
  current.mockResolvedValue(account);
  view.mockResolvedValueOnce(seen(5, 5));
  await post(report("skipped"));
  expect(emit).toHaveBeenCalledWith(
    "reel_skipped",
    { concept_id: "7" },
    expect.anything(),
  );
  view.mockResolvedValueOnce(seen(70, 90, true));
  await post(report("skipped"));
  // Watched just now, by this report: not a skip either.
  view.mockResolvedValueOnce(seen(70, 90));
  await post(report("skipped"));
  expect(emit).toHaveBeenCalledTimes(1);
});

test("refused: unknown reel, bad body, not from the site or app, signed out", async () => {
  current.mockResolvedValue(account);
  view.mockResolvedValue(null);
  expect((await post(report("progress"))).status).toBe(404);
  expect((await post({ ...report("progress"), played: -1 })).status).toBe(400);
  expect((await post({ ...report("progress"), version: "v1" })).status).toBe(
    400,
  );
  expect((await post({ ...report("progress"), slug: "../x" })).status).toBe(
    400,
  );
  expect(
    (await post({ ...report("progress"), slug: "a".repeat(81) })).status,
  ).toBe(400);
  expect((await post({ ...report("progress"), session: "x" })).status).toBe(
    400,
  );
  expect((await post(report("paused"))).status).toBe(400);
  expect((await post(report("progress"), {})).status).toBe(403);
  current.mockResolvedValue(null);
  expect((await post(report("progress"))).status).toBe(401);
  expect(emit).not.toHaveBeenCalled();
});
