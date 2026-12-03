import { FeedSetup, ProfileNameProblem } from "@interval/api-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  Accounts,
  Actor,
  PreferencesStore,
} from "../../../../server/ports";

// Owner, 2026-12-03: the app's Save name, as Settings' on the web, with sign-up's limits.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const prefs = vi.fn<PreferencesStore["get"]>();
const usernameOf = vi.fn();
const rename = vi.fn<Accounts["rename"]>(() => Promise.resolve(true));
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get: prefs }),
  usernames: () => ({ get: usernameOf }),
  accounts: () => ({ rename }),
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
    firstName: "Ada",
    name: "Ada",
  });
  usernameOf.mockResolvedValue({ username: "ada", searchable: true });
});
afterEach(() => {
  vi.clearAllMocks();
});

const put = async (
  body: unknown,
  headers: Record<string, string> = { "expo-origin": "interval://" },
) => {
  const { PUT } = await import("./route");
  return PUT(
    new Request("http://localhost:3100/api/profile/name", {
      method: "PUT",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};

test("a name is trimmed and saved: 204", async () => {
  expect((await put({ firstName: "  Grace " })).status).toBe(204);
  expect(rename).toHaveBeenCalledExactlyOnceWith("u1", "Grace");
});

test.each([
  ["empty", { firstName: "" }],
  ["blank", { firstName: "   " }],
  ["over 80 characters", { firstName: "x".repeat(81) }],
  ["not a string", { firstName: 7 }],
  ["missing", {}],
])("a name %s: 400 says so, and nothing is saved", async (_why, body) => {
  const got = await put(body);
  expect(got.status).toBe(400);
  expect(ProfileNameProblem.parse(await got.json())).toEqual({
    problem: "name",
  });
  expect(rename).not.toHaveBeenCalled();
});

// P6-W44: a route has no body limit of its own; past 1 KB it's refused unread.
test("a body over 1 KB: 413, and nothing is saved", async () => {
  expect((await put({ firstName: "x".repeat(2000) })).status).toBe(413);
  expect(rename).not.toHaveBeenCalled();
});

test("refused: another site, signed out, a guest, not set up", async () => {
  expect(
    (await put({ firstName: "Grace" }, { origin: "https://evil.example" }))
      .status,
  ).toBe(403);
  current.mockResolvedValue(null);
  expect((await put({ firstName: "Grace" })).status).toBe(401);
  current.mockResolvedValue({ ...account, isGuest: true });
  expect((await put({ firstName: "Grace" })).status).toBe(401);
  current.mockResolvedValue(account);
  prefs.mockResolvedValue(null);
  const setup = await put({ firstName: "Grace" });
  expect(setup.status).toBe(409);
  expect(FeedSetup.parse(await setup.json())).toEqual({ setup: "onboarding" });
  expect(rename).not.toHaveBeenCalled();
});
