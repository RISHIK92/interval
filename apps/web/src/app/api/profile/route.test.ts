import { FeedSetup, ProfileResponse } from "@interval/api-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  Actor,
  ConceptsByTopic,
  Leagues,
  Person,
  Preferences,
} from "../../../server/ports";

// Owner, 2026-12-03: the app's Profile, read as the web's Profile reads it.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const prefs =
  vi.fn<
    (
      userId: string,
    ) => Promise<
      (Preferences & { onboardedAt: Date; firstName: string | null }) | null
    >
  >();
const usernameOf =
  vi.fn<
    (
      userId: string,
    ) => Promise<{ username: string; searchable: boolean } | null>
  >();
const concepts = vi.fn<(userId: string) => Promise<ConceptsByTopic[]>>();
const countryOf = vi.fn();
const universityOf = vi.fn();
const following = vi.fn<(userId: string) => Promise<Person[]>>();
const followers = vi.fn<(userId: string) => Promise<Person[]>>();
const can = vi.fn<(userId: string, capability: string) => Promise<boolean>>();
const tier = vi.fn<Leagues["tier"]>();
vi.mock("../../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get: prefs }),
  usernames: () => ({ get: usernameOf }),
  progress: () => ({ concepts }),
  playerCountries: () => ({ get: countryOf }),
  playerUniversities: () => ({ get: universityOf }),
  follows: () => ({ following, followers }),
  entitlements: () => ({ can }),
  leagues: () => ({ tier }),
}));
const competitive = vi.hoisted(() => ({ shown: false }));
vi.mock("../../competitive", () => ({
  get LEAGUES_AND_RANKED_SHOWN() {
    return competitive.shown;
  },
}));

const account: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
const chosen: Preferences & { onboardedAt: Date; firstName: string | null } = {
  goals: ["system-design-interviews"],
  topics: ["distributed-systems"],
  level: "intermediate",
  onboardedAt: new Date(),
  firstName: "Ada",
};
const person = (username: string): Person => ({ userId: username, username });

beforeEach(() => {
  current.mockResolvedValue(account);
  prefs.mockResolvedValue(chosen);
  usernameOf.mockResolvedValue({ username: "ada", searchable: true });
  concepts.mockResolvedValue([
    {
      topic: "distributed-systems",
      concepts: [
        { slug: "raft", name: "Raft", state: "mastered", due: false },
        { slug: "paxos", name: "Paxos", state: "practiced", due: true },
        { slug: "gossip", name: "Gossip", state: "due_for_review", due: false },
      ],
    },
    {
      topic: "databases",
      concepts: [
        { slug: "b-trees", name: "B-trees", state: "explored", due: false },
      ],
    },
  ]);
  countryOf.mockResolvedValue({ country: "DE", changeableFrom: null });
  universityOf.mockResolvedValue({
    university: { id: "7", name: "TU Berlin", country: "DE", listed: true },
    changeableFrom: null,
  });
  following.mockResolvedValue([person("grace"), person("linus")]);
  followers.mockResolvedValue([person("grace")]);
  can.mockResolvedValue(true);
  tier.mockResolvedValue("gold");
});
afterEach(() => {
  competitive.shown = false;
  vi.clearAllMocks();
});

const get = async () => {
  const { GET } = await import("./route");
  return GET(
    new Request("http://localhost:3100/api/profile", {
      headers: { "expo-origin": "interval://" },
    }),
  );
};

test("an account gets its profile, in the shape the app parses", async () => {
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(ProfileResponse.parse(await response.json())).toEqual({
    firstName: "Ada",
    username: "ada",
    // Leagues are hidden (ADR-0063): no tier, and none asked for.
    league: null,
    country: { code: "DE", name: "Germany" },
    university: { name: "TU Berlin" },
    goals: [
      { id: "system-design-interviews", text: "Pass system design interviews" },
    ],
    stats: { mastered: 1, practiced: 1, explored: 1, due: 2 },
    topics: [
      {
        topic: "distributed-systems",
        name: "Distributed systems",
        mastered: 1,
        total: 3,
        concepts: [
          { slug: "raft", name: "Raft", state: "mastered", due: false },
          { slug: "paxos", name: "Paxos", state: "practiced", due: true },
          {
            slug: "gossip",
            name: "Gossip",
            state: "due_for_review",
            due: false,
          },
        ],
      },
      {
        topic: "databases",
        name: "Databases",
        mastered: 0,
        total: 1,
        concepts: [
          { slug: "b-trees", name: "B-trees", state: "explored", due: false },
        ],
      },
    ],
    following: 2,
    followers: 1,
  });
  expect(concepts).toHaveBeenCalledWith("u1");
  expect(tier).not.toHaveBeenCalled();
});

test("with leagues shown, the tier's name on a plan with leagues only", async () => {
  competitive.shown = true;
  const shown = ProfileResponse.parse(await (await get()).json());
  expect(shown.league).toBe("Gold");
  expect(can).toHaveBeenCalledWith("u1", "play.league");
  can.mockResolvedValue(false);
  tier.mockClear();
  const unplanned = ProfileResponse.parse(await (await get()).json());
  expect(unplanned.league).toBeNull();
  expect(tier).not.toHaveBeenCalled();
});

test("no country, university, concepts or follows: empty, not missing", async () => {
  prefs.mockResolvedValue({
    ...chosen,
    goals: [],
    topics: [],
    firstName: null,
  });
  countryOf.mockResolvedValue({ country: null, changeableFrom: null });
  universityOf.mockResolvedValue({ university: null, changeableFrom: null });
  concepts.mockResolvedValue([]);
  following.mockResolvedValue([]);
  followers.mockResolvedValue([]);
  const body = ProfileResponse.parse(await (await get()).json());
  expect(body).toMatchObject({
    firstName: null,
    country: null,
    university: null,
    goals: [],
    topics: [],
    stats: { mastered: 0, practiced: 0, explored: 0, due: 0 },
    following: 0,
    followers: 0,
  });
});

// ADR-0029: guests play, and only play; onboarding and the username are on the web.
test("refused: signed out or a guest; set up first: not onboarded, no username", async () => {
  current.mockResolvedValue(null);
  expect((await get()).status).toBe(401);
  current.mockResolvedValue({ ...account, isGuest: true });
  expect((await get()).status).toBe(401);
  expect(prefs).not.toHaveBeenCalled();
  current.mockResolvedValue(account);
  prefs.mockResolvedValue(null);
  const onboarding = await get();
  expect(onboarding.status).toBe(409);
  expect(FeedSetup.parse(await onboarding.json())).toEqual({
    setup: "onboarding",
  });
  prefs.mockResolvedValue(chosen);
  usernameOf.mockResolvedValue(null);
  const username = await get();
  expect(username.status).toBe(409);
  expect(FeedSetup.parse(await username.json())).toEqual({
    setup: "username",
  });
  expect(concepts).not.toHaveBeenCalled();
});
