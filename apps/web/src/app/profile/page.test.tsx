import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  Actor,
  Follows,
  Leagues,
  PlayerCountries,
  PlayerUniversities,
  Preferences,
  Progress,
  Usernames,
} from "../../server/ports";

// Profile (owner, 2026-12-03): who the player is, what they know, their goals and their
// friends; the settings are on /profile/settings.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const get = vi.fn<(userId: string) => Promise<Preferences | null>>();
const explored = vi.fn<Progress["concepts"]>(() => Promise.resolve([]));
const peopleSearch = vi.fn<Usernames["search"]>(() => Promise.resolve([]));
const following = vi.fn<Follows["following"]>(() => Promise.resolve([]));
const followers = vi.fn<Follows["followers"]>(() => Promise.resolve([]));
const usernameGet = vi.fn<Usernames["get"]>(() =>
  Promise.resolve({ username: "ada", searchable: true }),
);
// ADR-0036: what the plan grants (all, unless a test says not).
const can = vi.fn<(userId: string, capability: string) => Promise<boolean>>(
  () => Promise.resolve(true),
);
const leagueTier = vi.fn<Leagues["tier"]>(() => Promise.resolve(null));
const universityGet = vi.fn<PlayerUniversities["get"]>(() =>
  Promise.resolve({ university: null, changeableFrom: null }),
);
const countryGet = vi.fn<PlayerCountries["get"]>(() =>
  Promise.resolve({ country: null, changeableFrom: null }),
);
vi.mock("../../server/container", () => ({
  entitlements: () => ({ can }),
  usernames: () => ({ get: usernameGet, search: peopleSearch }),
  follows: () => ({ following, followers }),
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
  progress: () => ({ concepts: explored }),
  playerCountries: () => ({ get: countryGet }),
  playerUniversities: () => ({ get: universityGet }),
  leagues: () => ({ tier: leagueTier }),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const guest: Actor = { userId: "g1", isGuest: true, betaGroup: "student" };
const user: Actor = { ...guest, userId: "u1", isGuest: false };
const competitive = vi.hoisted(() => ({ shown: true }));
vi.mock("../competitive", () => ({
  get LEAGUES_AND_RANKED_SHOWN() {
    return competitive.shown;
  },
}));

const preferences = {
  goals: ["stay-sharp" as const],
  topics: ["databases" as const],
  level: "beginner" as const,
  firstName: null,
};

afterEach(() => {
  vi.clearAllMocks();
  competitive.shown = true;
});

async function page(query: Record<string, string> = {}): Promise<string> {
  const { default: ProfilePage } = await import("./page");
  return renderToStaticMarkup(
    await ProfilePage({ searchParams: Promise.resolve(query) }),
  );
}

// P3-W14-S05 (owner, 2026-11-02): an account picks its username before anything else.
test("an account with no username is sent to choose one, then back to Profile", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  usernameGet.mockResolvedValueOnce(null);
  await expect(page()).rejects.toThrow("redirect:/username?next=%2Fprofile");
});

test("no session goes to /join, a guest to /sign-up, not onboarded to /onboarding", async () => {
  current.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/join");
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/onboarding");
  // ADR-0029: guests play, and only play.
  current.mockResolvedValue(guest);
  await expect(page()).rejects.toThrow("redirect:/sign-up");
});

// Owner, 2026-12-03: the header names the player; Settings is a link from it.
test("the header: the first name and @username, a Settings link, and the way back", async () => {
  current.mockResolvedValue(user);
  const named = { ...preferences, firstName: "Ada" };
  get.mockResolvedValue(named);
  const html = await page();
  expect(html).toMatch(/<h1[^>]*>Ada<\/h1>/);
  expect(html).toContain("@ada");
  expect(html).toMatch(
    /<a[^>]*href="\/profile\/settings"[^>]*>[^]*?Settings<\/a>/,
  );
  expect(html).toMatch(
    /<a[^>]*href="\/"[^>]*aria-label="Back to your feed"|<a[^>]*aria-label="Back to your feed"[^>]*href="\/"/,
  );
  // The sidebar marks the profile row.
  expect(html).toMatch(
    /<a(?=[^>]*href="\/profile")(?=[^>]*aria-current="page")[^>]*>/,
  );
  // No first name: the username heads the page.
  get.mockResolvedValue(preferences);
  expect(await page()).toMatch(/<h1[^>]*>@ada<\/h1>/);
});

// P3-W14-S02, P3-W14-S03: the boards' country and university, once set.
test("the header shows the country and university by name once set", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const bare = await page();
  expect(bare).not.toContain("India");
  countryGet.mockResolvedValueOnce({ country: "IN", changeableFrom: null });
  universityGet.mockResolvedValueOnce({
    university: {
      id: "7",
      name: "Indian Institute of Technology Delhi",
      country: "IN",
      listed: true,
    },
    changeableFrom: null,
  });
  const html = await page();
  expect(html).toContain("India");
  expect(html).toContain("Indian Institute of Technology Delhi");
});

// The settings moved off Profile (owner, 2026-12-03).
test("Profile holds no settings", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  for (const gone of [
    "Save choices",
    "Hidden sources",
    "Connect GitHub",
    'name="theme"',
    'name="country"',
    "Sign out",
  ])
    expect(html).not.toContain(gone);
});

// ADR-0015: the goals read as they were picked; changing them is in Settings.
test("the user's goals are listed by their labels, with Change leading to the choices", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    goals: ["system-design-interviews", "stay-sharp"],
    topics: ["databases"],
    level: "advanced",
  });
  const html = await page();
  const goals =
    /<section aria-labelledby="goals-heading">(.*?)<\/section>/.exec(html)?.[1];
  expect(goals).toContain("Pass system design interviews");
  expect(goals).toContain("Stay sharp, nothing formal");
  expect(goals).not.toContain("Finally finish that book");
  expect(goals).toMatch(
    /<a[^>]*href="\/profile\/settings#choices"[^>]*>Change<\/a>/,
  );
});

// ADR-0064 (owner, 2026-12-01): Reels took Library's phone tab; phones reach Library
// from a row on Profile, which wide screens (Library in the sidebar) don't show.
test("on phones, a row leads to the Library", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  // The sidebar's Library tab is the other link there; the row is the one described.
  const row = [
    ...html.matchAll(
      /<a(?=[^>]*href="\/library")[^>]*class="([^"]*)"[^>]*>(.*?)<\/a>/g,
    ),
  ].find((m) => m[2]?.includes("Saved, history and notes"));
  expect(row?.[1]?.split(" ")).toContain("lg:hidden");
  expect(row?.[2]).toContain("Library");
});

// Owner, 2026-12-03: the concepts at a glance, counted from the concepts by topic.
test("the stats count mastered, practiced, explored and due concepts", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const stats = (html: string) =>
    Object.fromEntries(
      [
        ...(
          /<ul aria-label="Your concepts at a glance"[^>]*>(.*?)<\/ul>/.exec(
            html,
          )?.[1] ?? ""
        ).matchAll(/<li[^>]*>(.*?)<\/li>/g),
      ].map((m) => {
        const text = (m[1] ?? "").replace(/<[^>]*>/g, "");
        const match = /^(\d+)(.*)$/.exec(text);
        return [match?.[2] ?? "", Number(match?.[1])] as const;
      }),
    );
  expect(stats(await page())).toEqual({
    Mastered: 0,
    Practiced: 0,
    Explored: 0,
    "Due for review": 0,
  });
  explored.mockResolvedValueOnce([
    {
      topic: "distributed-systems",
      concepts: [
        { slug: "raft", name: "Raft", state: "mastered", due: true },
        { slug: "paxos", name: "Paxos", state: "explored", due: false },
        { slug: "gossip", name: "Gossip", state: "mastered", due: false },
      ],
    },
    {
      topic: "databases",
      concepts: [{ slug: "mvcc", name: "MVCC", state: "practiced", due: true }],
    },
  ]);
  expect(stats(await page())).toEqual({
    Mastered: 2,
    Practiced: 1,
    Explored: 1,
    "Due for review": 2,
  });
});

// Q-P2-04, P2-W7-S02: what reading has explored, by topic (§3.1 learner state).
test("Profile lists the user's concepts by topic with their states, or says how to start", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    goals: [],
    topics: ["databases"],
    level: "beginner",
  });
  const empty = await page();
  expect(empty).toContain("Your concepts");
  expect(empty).toContain("Complete an article, or take Test 60s");
  explored.mockResolvedValueOnce([
    {
      topic: "distributed-systems",
      concepts: [
        { slug: "raft", name: "Raft", state: "mastered", due: true },
        { slug: "paxos", name: "Paxos", state: "explored", due: false },
      ],
    },
    {
      topic: "databases",
      concepts: [
        { slug: "mvcc", name: "MVCC", state: "practiced", due: false },
      ],
    },
  ]);
  const html = await page();
  const section = html.slice(html.indexOf("Your concepts</h2>"));
  expect(section.indexOf("Raft")).toBeLessThan(section.indexOf("Paxos"));
  expect(section.indexOf("Distributed systems")).toBeGreaterThan(-1);
  expect(section.indexOf("Distributed systems")).toBeLessThan(
    section.indexOf("Databases"),
  );
  expect(section).toContain("MVCC");
  // P2-W9-S03: each concept's state in words (§3.1), not colour alone.
  expect(section).toMatch(/Raft[^]*?Mastered[^]*?Paxos[^]*?Explored/);
  expect(section).toMatch(/MVCC[^]*?Practiced/);
  // P2-W9-S04: a due card says so beside the state, which it doesn't replace.
  expect(section).toMatch(/Raft[^]*?Mastered[^]*?Due for review[^]*?Paxos/);
  expect(section).not.toMatch(/Paxos[^]*?Due for review/);
  // Owner, 2026-12-03: each topic says how much of it is mastered.
  expect(section).toMatch(/Distributed systems[^]*?1 of 2 mastered/);
  expect(section).toMatch(/Databases[^]*?0 of 1 mastered/);
  expect(explored).toHaveBeenCalledWith("u1");
});

// ADR-0049 (option 2): software design's concepts show now.
test("software design: its concepts are listed", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  explored.mockResolvedValueOnce([
    {
      topic: "software-design",
      concepts: [
        {
          slug: "encapsulation",
          name: "Encapsulation",
          state: "explored",
          due: false,
        },
      ],
    },
  ]);
  const html = await page();
  expect(html.slice(html.indexOf("Your concepts</h2>"))).toMatch(
    /Software design[^]*?Encapsulation/,
  );
});

// P3-W14-S05 (§6.7, Q-P3-11; owner, 2026-11-02): following by username, one way.
describe("friends", () => {
  const signedIn = () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
  };
  const BOB = { userId: "b2", username: "bob" };
  const CAT = { userId: "c3", username: "cat" };

  test("your username, the search switch, a find form and a follow-by-name form", async () => {
    signedIn();
    const html = await page();
    expect(html).toContain('id="friends"');
    expect(html).toContain("@ada");
    expect(html).toMatch(/name="searchable" value="off"/);
    expect(html).toContain("Hide me from people search");
    expect(html).toMatch(
      /<form[^>]*action="\/profile#friends"[^>]*method="get"/,
    );
    expect(html).toMatch(/<input[^>]*name="pq"/);
    expect(html).toMatch(/<input[^>]*name="username"/);
    expect(html).toContain("You don&#x27;t follow anyone yet.");
    expect(html).toContain("Nobody follows you yet.");
    expect(peopleSearch).not.toHaveBeenCalled();
  });

  test("hidden from search: the switch offers to show you again", async () => {
    signedIn();
    usernameGet.mockResolvedValueOnce({ username: "ada", searchable: false });
    const html = await page();
    expect(html).toMatch(/name="searchable" value="on"/);
    expect(html).toContain("Show me in people search");
  });

  test("search lists others by prefix: Follow, or Following with Unfollow; never yourself", async () => {
    signedIn();
    following.mockResolvedValue([BOB]);
    peopleSearch.mockResolvedValueOnce([
      { userId: "u1", username: "ada" },
      BOB,
      CAT,
    ]);
    const html = await page({ pq: " Ca " });
    expect(peopleSearch).toHaveBeenCalledExactlyOnceWith("ca", 21);
    expect(html).toContain('aria-label="Follow @cat"');
    expect(html).toContain('aria-label="Unfollow @bob"');
    expect(html).not.toContain('aria-label="Follow @ada"');
    following.mockResolvedValue([]);
  });

  test("a search with no match says so", async () => {
    signedIn();
    expect(await page({ pq: "zz" })).toContain("Nobody by that name");
  });

  test("whom you follow, with Unfollow; your followers in full, with Follow back", async () => {
    signedIn();
    following.mockResolvedValue([BOB]);
    followers.mockResolvedValue([BOB, CAT]);
    const html = await page({ saved: "followed" });
    expect(html).toMatch(
      /<h3[^>]*>Following<span[^>]*>1<\/span><\/h3>[^]*?@bob/,
    );
    expect(html).toMatch(/name="userId" value="b2"[^]*?Unfollow/);
    expect(html).toContain('aria-label="Follow back @cat"');
    expect(html).not.toContain('aria-label="Follow back @bob"');
    following.mockResolvedValue([]);
    followers.mockResolvedValue([]);
  });

  test.each([
    ["nobody", "Nobody has that username."],
    ["self", "That&#x27;s you."],
  ])("a follow that couldn't happen (%s) says why", async (friend, text) => {
    signedIn();
    expect(await page({ friend })).toContain(text);
  });

  // The query string picks a fixed message; it is never shown itself.
  test("the friends' notices come from fixed text, in the friends section", async () => {
    signedIn();
    const html = await page({ saved: "search-off" });
    expect(html).toMatch(
      /id="friends"[^]*?role="status"[^>]*>You&#x27;re hidden from people search\./,
    );
    const odd = await page({ saved: "<b>x</b>", friend: "constructor" });
    expect(odd).not.toContain('role="status"');
    expect(odd).not.toContain('role="alert"');
    expect(odd).not.toContain("&lt;b&gt;x");
    // A settings notice isn't Profile's.
    expect(await page({ saved: "choices" })).not.toContain('role="status"');
  });
});
// ADR-0045 (Profile, web): the header names the player's league once they have one.
test("the header names the player's league, on a plan with leagues", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  leagueTier.mockResolvedValue("sapphire");
  expect(await page()).toMatch(/<li[^>]*>[^]*?Sapphire league[^]*?<\/li>/);
  can.mockImplementation((_, capability) =>
    Promise.resolve(capability !== "play.league"),
  );
  expect(await page()).not.toContain("Sapphire league");
  can.mockImplementation(() => Promise.resolve(true));
  leagueTier.mockResolvedValue(null);
  expect(await page()).not.toContain(" league</span>");
});

// Owner (2026-12-01, ADR-0063): leagues and ranked hidden: no league in the header, and
// no league read.
test("with leagues and ranked hidden, Profile names no league", async () => {
  competitive.shown = false;
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  leagueTier.mockResolvedValue("sapphire");
  expect(await page()).not.toMatch(/league/i);
  expect(leagueTier).not.toHaveBeenCalled();
  leagueTier.mockResolvedValue(null);
});
