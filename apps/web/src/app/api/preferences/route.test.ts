import {
  FeedSetup,
  PreferencesProblem,
  PreferencesResponse,
} from "@interval/api-client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  Actor,
  Feedback,
  Preferences,
  PreferencesStore,
} from "../../../server/ports";

// Owner, 2026-12-03: the app's Preferences, read and saved as the web's.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const prefs = vi.fn<PreferencesStore["get"]>();
const update = vi.fn<PreferencesStore["update"]>(() => Promise.resolve(true));
const usernameOf =
  vi.fn<
    (
      userId: string,
    ) => Promise<{ username: string; searchable: boolean } | null>
  >();
const inferred = vi.fn<Feedback["inferred"]>();
const hiddenSources = vi.fn<Feedback["hiddenSources"]>();
const enqueue = vi.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve(),
);
vi.mock("../../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get: prefs, update }),
  usernames: () => ({ get: usernameOf }),
  feedback: () => ({ inferred, hiddenSources }),
  feedReader: () => ({ topicsWithReading: () => Promise.resolve([]) }),
  jobQueue: () => ({ enqueue }),
}));
vi.mock("../../../env", () => ({
  env: () => ({
    BETTER_AUTH_URL: "http://localhost:3100",
    NODE_ENV: "production",
  }),
}));

const account: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
const chosen: Preferences & {
  onboardedAt: Date;
  firstName: string | null;
  name: string | null;
} = {
  goals: ["stay-sharp"],
  topics: ["databases", "software-design"],
  level: "intermediate",
  onboardedAt: new Date(),
  firstName: "Ada",
  name: "Ada",
};
const APP = { "expo-origin": "interval://" };

beforeEach(() => {
  current.mockResolvedValue(account);
  prefs.mockResolvedValue(chosen);
  usernameOf.mockResolvedValue({ username: "ada", searchable: true });
  inferred.mockResolvedValue({
    more: [{ itemId: "1", title: "Raft in practice" }],
    less: [],
    avoidedConcepts: [{ slug: "wal", name: "Write-ahead log" }],
  });
  hiddenSources.mockResolvedValue([{ sourceId: "7", name: "Example Eng" }]);
});
afterEach(() => {
  vi.clearAllMocks();
});

const call = async (
  method: "GET" | "PUT",
  body?: unknown,
  headers: Record<string, string> = APP,
) => {
  const route = await import("./route");
  const request = new Request("http://localhost:3100/api/preferences", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined || method === "GET"
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  return method === "GET" ? route.GET(request) : route.PUT(request);
};

const EXPECTED = {
  goals: ["stay-sharp"],
  topics: ["databases", "software-design"],
  level: "intermediate",
  goalOptions: [
    {
      id: "system-design-interviews",
      title: "Pass system design interviews",
      detail: "Battles, estimation, real trade-offs",
      topic: "system-design",
    },
    {
      id: "stack-i-use",
      title: "Get better at the stack I use",
      detail: "Picks tied to your real projects",
      topic: "databases",
    },
    {
      id: "finish-that-book",
      title: "Finally finish that book",
      detail: "Split into 4-minute sessions",
      topic: "distributed-systems",
    },
    {
      id: "stay-sharp",
      title: "Stay sharp, nothing formal",
      detail: "A good mix, no syllabus",
      topic: "backend",
    },
  ],
  // ADR-0049: the launch four, and software design because it's already chosen.
  topicOptions: [
    { id: "system-design", name: "System design" },
    { id: "databases", name: "Databases" },
    { id: "distributed-systems", name: "Distributed systems" },
    { id: "backend", name: "Backend" },
    { id: "software-design", name: "Software design" },
  ],
  inferred: {
    more: [{ itemId: "1", title: "Raft in practice" }],
    less: [],
    avoided: [{ slug: "wal", name: "Write-ahead log" }],
  },
  hidden: [{ sourceId: "7", name: "Example Eng" }],
};

test("read: the choices, the options, what was inferred and the hidden sources", async () => {
  const got = await call("GET", undefined, {});
  expect(got.status).toBe(200);
  expect(got.headers.get("Cache-Control")).toBe("no-store");
  expect(PreferencesResponse.parse(await got.json())).toEqual(EXPECTED);
  expect(inferred).toHaveBeenCalledWith("u1");
});

// ADR-0029: guests play, and only play; onboarding and the username are on the web.
describe.each(["GET", "PUT"] as const)("%s refused", (method) => {
  const body = {
    goals: ["stay-sharp"],
    topics: ["databases"],
    level: "beginner",
  };
  test("signed out or a guest: 401", async () => {
    current.mockResolvedValue(null);
    expect((await call(method, body)).status).toBe(401);
    current.mockResolvedValue({ ...account, isGuest: true });
    expect((await call(method, body)).status).toBe(401);
    expect(update).not.toHaveBeenCalled();
  });

  test("not onboarded, or no username: 409 says which", async () => {
    prefs.mockResolvedValue(null);
    const onboarding = await call(method, body);
    expect(onboarding.status).toBe(409);
    expect(FeedSetup.parse(await onboarding.json())).toEqual({
      setup: "onboarding",
    });
    prefs.mockResolvedValue(chosen);
    usernameOf.mockResolvedValue(null);
    const username = await call(method, body);
    expect(username.status).toBe(409);
    expect(FeedSetup.parse(await username.json())).toEqual({
      setup: "username",
    });
    expect(update).not.toHaveBeenCalled();
  });
});

describe("save", () => {
  test("replaces the choices, queues a recompute, and answers Preferences", async () => {
    const after = {
      ...chosen,
      goals: ["system-design-interviews" as const],
      topics: ["backend" as const],
      level: "advanced" as const,
    };
    prefs.mockResolvedValueOnce(chosen).mockResolvedValueOnce(chosen);
    prefs.mockResolvedValue(after);
    const got = await call("PUT", {
      goals: ["system-design-interviews"],
      topics: ["backend"],
      level: "advanced",
    });
    expect(got.status).toBe(200);
    expect(update).toHaveBeenCalledExactlyOnceWith("u1", {
      goals: ["system-design-interviews"],
      topics: ["backend"],
      level: "advanced",
    });
    expect(enqueue).toHaveBeenCalledOnce();
    expect(enqueue.mock.calls[0]?.[0]).toBe("recompute_feed");
    expect(PreferencesResponse.parse(await got.json())).toMatchObject({
      goals: ["system-design-interviews"],
      topics: ["backend"],
      level: "advanced",
    });
  });

  test.each([
    [{ goals: [], topics: ["databases"], level: "beginner" }, "goal"],
    [{ goals: ["stay-sharp"], topics: [], level: "beginner" }, "topic"],
    [
      { goals: ["stay-sharp"], topics: ["databases"], level: "expert" },
      "level",
    ],
    // ADR-0049: a topic not offered (and not already chosen).
    [
      { goals: ["stay-sharp"], topics: ["no-such-topic"], level: "beginner" },
      "topic",
    ],
  ])(
    "%o is refused: missing %s, and nothing changes",
    async (body, missing) => {
      const got = await call("PUT", body);
      expect(got.status).toBe(400);
      expect(PreferencesProblem.parse(await got.json())).toEqual({ missing });
      expect(update).not.toHaveBeenCalled();
      expect(enqueue).not.toHaveBeenCalled();
    },
  );

  test("a topic that isn't offered is refused as unavailable", async () => {
    prefs.mockResolvedValue({ ...chosen, topics: ["databases"] });
    const got = await call("PUT", {
      goals: ["stay-sharp"],
      topics: ["software-design"],
      level: "beginner",
    });
    expect(got.status).toBe(400);
    expect(PreferencesProblem.parse(await got.json())).toEqual({
      missing: "topic-unavailable",
    });
    expect(update).not.toHaveBeenCalled();
  });

  test("a body that isn't the shape, or isn't JSON, is a 400 with no change", async () => {
    expect((await call("PUT", { goals: "stay-sharp" })).status).toBe(400);
    expect((await call("PUT", "not json")).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  test("choices gone meanwhile (the account deleted): 409, set up first", async () => {
    const body = {
      goals: ["stay-sharp"],
      topics: ["databases"],
      level: "beginner",
    };
    update.mockResolvedValueOnce(false);
    const before = await call("PUT", body);
    expect(before.status).toBe(409);
    expect(FeedSetup.parse(await before.json())).toEqual({
      setup: "onboarding",
    });
    expect(enqueue).not.toHaveBeenCalled();
    prefs
      .mockResolvedValueOnce(chosen)
      .mockResolvedValueOnce(chosen)
      .mockResolvedValueOnce(null);
    const after = await call("PUT", body);
    expect(after.status).toBe(409);
    expect(FeedSetup.parse(await after.json())).toEqual({
      setup: "onboarding",
    });
  });

  // P6-W44: a route has no body limit of its own; past 4 KB it's refused unread.
  test("a body over 4 KB: 413, and nothing changes", async () => {
    const got = await call("PUT", {
      goals: ["stay-sharp"],
      topics: ["databases"],
      level: "beginner",
      padding: "x".repeat(5000),
    });
    expect(got.status).toBe(413);
    expect(update).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  test("from another site: 403, and nothing changes", async () => {
    const got = await call(
      "PUT",
      { goals: ["stay-sharp"], topics: ["databases"], level: "beginner" },
      { origin: "https://evil.example" },
    );
    expect(got.status).toBe(403);
    expect(current).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
