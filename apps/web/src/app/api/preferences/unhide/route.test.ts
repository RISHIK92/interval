import { FeedSetup } from "@interval/api-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  Actor,
  Feedback,
  PreferencesStore,
} from "../../../../server/ports";

// Owner, 2026-12-03: the app's Show again on a hidden source, as the web's.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const prefs = vi.fn<PreferencesStore["get"]>();
const usernameOf = vi.fn();
const unhideSource = vi.fn<Feedback["unhideSource"]>(() =>
  Promise.resolve(true),
);
const enqueue = vi.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve(),
);
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get: prefs }),
  usernames: () => ({ get: usernameOf }),
  feedback: () => ({ unhideSource }),
  jobQueue: () => ({ enqueue }),
}));
vi.mock("../../../../env", () => ({
  env: () => ({
    BETTER_AUTH_URL: "http://localhost:3100",
    NODE_ENV: "production",
  }),
}));

const account: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
beforeEach(() => {
  current.mockResolvedValue(account);
  prefs.mockResolvedValue({
    goals: ["stay-sharp"],
    topics: ["databases"],
    level: "beginner",
    onboardedAt: new Date(),
    firstName: null,
    name: null,
  });
  usernameOf.mockResolvedValue({ username: "ada", searchable: true });
});
afterEach(() => {
  vi.clearAllMocks();
});

const post = async (
  body: unknown,
  headers: Record<string, string> = { "expo-origin": "interval://" },
) => {
  const { POST } = await import("./route");
  return POST(
    new Request("http://localhost:3100/api/preferences/unhide", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};

test("a hidden source shows again on the next recompute: 204", async () => {
  expect((await post({ sourceId: "7" })).status).toBe(204);
  expect(unhideSource).toHaveBeenCalledExactlyOnceWith("u1", "7");
  expect(enqueue).toHaveBeenCalledOnce();
});

test("a source that wasn't hidden: 404, and no recompute", async () => {
  unhideSource.mockResolvedValueOnce(false);
  expect((await post({ sourceId: "8" })).status).toBe(404);
  expect(enqueue).not.toHaveBeenCalled();
});

test("a malformed id or body: 400, and nothing is touched", async () => {
  expect((await post({ sourceId: "7 or 1=1" })).status).toBe(400);
  expect((await post({})).status).toBe(400);
  expect(unhideSource).not.toHaveBeenCalled();
});

test("refused: another site, signed out, a guest, not set up", async () => {
  expect(
    (await post({ sourceId: "7" }, { origin: "https://evil.example" })).status,
  ).toBe(403);
  current.mockResolvedValue(null);
  expect((await post({ sourceId: "7" })).status).toBe(401);
  current.mockResolvedValue({ ...account, isGuest: true });
  expect((await post({ sourceId: "7" })).status).toBe(401);
  current.mockResolvedValue(account);
  usernameOf.mockResolvedValue(null);
  const setup = await post({ sourceId: "7" });
  expect(setup.status).toBe(409);
  expect(FeedSetup.parse(await setup.json())).toEqual({ setup: "username" });
  expect(unhideSource).not.toHaveBeenCalled();
});
