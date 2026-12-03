import { FeedSetup } from "@interval/api-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  Actor,
  Feedback,
  PreferencesStore,
} from "../../../../server/ports";

// Owner, 2026-12-03 (§5A): the app's Reset inferred interests, as the web's.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const prefs = vi.fn<PreferencesStore["get"]>();
const usernameOf = vi.fn();
const resetInferred = vi.fn<Feedback["resetInferred"]>(() => Promise.resolve());
const enqueue = vi.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve(),
);
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get: prefs }),
  usernames: () => ({ get: usernameOf }),
  feedback: () => ({ resetInferred }),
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
  headers: Record<string, string> = { "expo-origin": "interval://" },
) => {
  const { POST } = await import("./route");
  return POST(
    new Request("http://localhost:3100/api/preferences/reset-inferred", {
      method: "POST",
      headers,
    }),
  );
};

test("clears the inferred layer, queues a recompute: 204", async () => {
  expect((await post()).status).toBe(204);
  expect(resetInferred).toHaveBeenCalledExactlyOnceWith("u1");
  expect(enqueue).toHaveBeenCalledOnce();
  // The site's own pages may call it too.
  expect((await post({ origin: "http://localhost:3100" })).status).toBe(204);
});

test("refused: another site, signed out, a guest, not set up", async () => {
  expect((await post({ origin: "https://evil.example" })).status).toBe(403);
  current.mockResolvedValue(null);
  expect((await post()).status).toBe(401);
  current.mockResolvedValue({ ...account, isGuest: true });
  expect((await post()).status).toBe(401);
  current.mockResolvedValue(account);
  prefs.mockResolvedValue(null);
  const setup = await post();
  expect(setup.status).toBe(409);
  expect(FeedSetup.parse(await setup.json())).toEqual({ setup: "onboarding" });
  expect(resetInferred).not.toHaveBeenCalled();
});
