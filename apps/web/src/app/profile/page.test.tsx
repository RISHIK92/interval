import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type {
  Actor,
  Follows,
  GitHubAccounts,
  Leagues,
  Preferences,
  Progress,
  Usernames,
} from "../../server/ports";

// Profile's Progress tab (owner, 2026-12-03): who the player is, what they know and
// what's due, with their goals, GitHub and friends at a glance.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
// The store's read; Profile shows the first name and Settings the whole one.
const get =
  vi.fn<
    (
      userId: string,
    ) => Promise<
      (Preferences & { firstName: string | null; name: string | null }) | null
    >
  >();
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
let githubOffered = true;
const githubGet = vi.fn<GitHubAccounts["get"]>(() => Promise.resolve(null));
vi.mock("../../server/container", () => ({
  entitlements: () => ({ can }),
  usernames: () => ({ get: usernameGet, search: peopleSearch }),
  follows: () => ({ following, followers }),
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
  progress: () => ({ concepts: explored }),
  githubApp: () => (githubOffered ? {} : null),
  githubAccounts: () => ({ get: githubGet }),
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
  name: null,
};

// Start review is the quiz's own action (P2-W9-S05).
const startReviewAction = vi.hoisted(() => async () => {});
vi.mock("../quiz/actions", () => ({ startReviewAction }));

afterEach(() => {
  vi.clearAllMocks();
  competitive.shown = true;
  githubOffered = true;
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

// Owner, 2026-12-03: the header names the player, then @username, level and topics;
// the three tabs sit under it.
test("the header: the first name, @username · level · topics, and the tabs", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    ...preferences,
    topics: ["databases", "backend"],
    level: "intermediate",
    firstName: "Ada",
    name: "Ada",
  });
  const html = await page();
  expect(html).toMatch(/<h1[^>]*>Ada<\/h1>/);
  expect(html).toContain("@ada · Intermediate · 2 topics");
  expect(html).toMatch(
    /<a[^>]*href="\/profile\/preferences"[^>]*>Edit goals and topics<\/a>/,
  );
  const tabs =
    /<nav aria-label="Profile sections"[^>]*>(.*?)<\/nav>/.exec(html)?.[1] ??
    "";
  expect([...tabs.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
    "/profile",
    "/profile/preferences",
    "/profile/settings",
  ]);
  expect(tabs).toMatch(/<a[^>]*aria-current="page"[^>]*>Progress<\/a>/);
  expect(html).toMatch(
    /<a[^>]*href="\/"[^>]*aria-label="Back to your feed"|<a[^>]*aria-label="Back to your feed"[^>]*href="\/"/,
  );
  // The sidebar marks the profile row.
  expect(html).toMatch(
    /<a(?=[^>]*href="\/profile")(?=[^>]*aria-current="page")[^>]*>/,
  );
  // No first name: the username heads the page; one topic is one.
  get.mockResolvedValue(preferences);
  const bare = await page();
  expect(bare).toMatch(/<h1[^>]*>@ada<\/h1>/);
  expect(bare).toContain("@ada · Beginner · 1 topic<");
});

// The settings and the choices are on their own tabs (owner, 2026-12-03).
test("Progress holds no settings, choices or friends' forms", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  for (const gone of [
    "Save choices",
    "Hidden sources",
    "Connect GitHub",
    'name="theme"',
    'name="country"',
    'name="username"',
    'id="friends"',
    "Sign out",
  ])
    expect(html).not.toContain(gone);
});

// ADR-0015: the goals read as they were picked; Edit leads to Preferences.
test("Your goals: each goal, the topics and the level, with Edit", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    ...preferences,
    goals: ["system-design-interviews", "stay-sharp"],
    topics: ["databases", "distributed-systems"],
    level: "advanced",
  });
  const html = await page();
  const goals =
    /<section aria-labelledby="goals-heading"[^>]*>(.*?)<\/section>/.exec(
      html,
    )?.[1];
  expect(goals).toContain("Pass system design interviews");
  expect(goals).toContain("Battles, estimation, real trade-offs");
  expect(goals).toContain("Stay sharp, nothing formal");
  expect(goals).not.toContain("Finally finish that book");
  expect(goals).toMatch(/Databases[^]*?Distributed systems/);
  expect(goals).toMatch(/Level ·[^]*?Advanced/);
  expect(goals).toMatch(/<a[^>]*href="\/profile\/preferences"[^>]*>Edit<\/a>/);
});

// ADR-0064 (owner, 2026-12-01): Reels took Library's phone tab; phones reach Library
// from a row on Profile, which wide screens (Library in the sidebar) don't show.
test("on phones, a row leads to the Library", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  const row = [
    ...html.matchAll(
      /<a(?=[^>]*href="\/library")[^>]*class="([^"]*)"[^>]*>(.*?)<\/a>/g,
    ),
  ].find((m) => m[2]?.includes("Saved, history and notes"));
  expect(row?.[1]?.split(" ")).toContain("lg:hidden");
  expect(row?.[2]).toContain("Library");
});

const CONCEPTS = [
  {
    topic: "distributed-systems" as const,
    concepts: [
      { slug: "raft", name: "Raft", state: "mastered" as const, due: true },
      { slug: "paxos", name: "Paxos", state: "explored" as const, due: false },
      {
        slug: "gossip",
        name: "Gossip",
        state: "due_for_review" as const,
        due: false,
      },
    ],
  },
  {
    topic: "databases" as const,
    concepts: [
      { slug: "mvcc", name: "MVCC", state: "practiced" as const, due: true },
    ],
  },
  {
    topic: "system-design" as const,
    concepts: [
      { slug: "cdn", name: "CDNs", state: "explored" as const, due: false },
    ],
  },
];

// Owner, 2026-12-03: three tiles, counted from the concepts by topic.
test("the stats count concepts explored, due for review and practiced", async () => {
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
    "Concepts explored": 0,
    "Due for review": 0,
    Practiced: 0,
  });
  explored.mockResolvedValueOnce(CONCEPTS);
  // A due card, or a concept FSRS marked due for review, counts as due.
  expect(stats(await page())).toEqual({
    "Concepts explored": 5,
    "Due for review": 3,
    Practiced: 1,
  });
});

// P2-W9-S05: what's due, with Start review (the quiz's own action).
test("the due banner counts what's due, names its topics, and starts a review", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  expect(await page()).not.toContain("due for review</h2>");
  explored.mockResolvedValueOnce(CONCEPTS);
  const html = await page();
  const banner =
    /<section aria-labelledby="due-heading"[^>]*>(.*?)<\/section>/.exec(
      html,
    )?.[1] ?? "";
  expect(banner).toContain("3 concepts are due for review");
  expect(banner).toContain(
    "Across Distributed systems and Databases. Oldest first.",
  );
  expect(banner).toMatch(/<form[^>]*>[^]*?Start review<\/button><\/form>/);
  explored.mockResolvedValueOnce([
    {
      topic: "databases",
      concepts: [{ slug: "mvcc", name: "MVCC", state: "practiced", due: true }],
    },
  ]);
  const one = await page();
  expect(one).toContain("1 concept is due for review");
  expect(one).toContain("In Databases. Oldest first.");
});

// Q-P2-04, P2-W7-S02: what reading has explored, by topic (§3.1 learner state).
test("Your concepts: by topic, each with its stage and Due, and each topic's due count", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const empty = await page();
  expect(empty).toContain("Your concepts");
  expect(empty).toContain("Complete an article, or take Test 60s");
  expect(empty).not.toContain('aria-label="Show"');
  explored.mockResolvedValueOnce(CONCEPTS);
  const html = await page();
  const section = html.slice(html.indexOf("Your concepts</h2>"));
  expect(section.indexOf("Raft")).toBeLessThan(section.indexOf("Paxos"));
  expect(section.indexOf("Distributed systems")).toBeLessThan(
    section.indexOf("Databases"),
  );
  // P2-W9-S03: each concept's state in words (§3.1), not colour alone.
  expect(section).toMatch(/Paxos[^]*?Explored/);
  expect(section).toMatch(/MVCC[^]*?Practiced/);
  // P2-W9-S04: a due card says so beside the stage, which it doesn't replace.
  expect(section).toMatch(/Raft[^]*?Due[^]*?Mastered[^]*?Paxos/);
  const paxos = /<li[^>]*>(?:(?!<\/li>).)*Paxos(?:(?!<\/li>).)*<\/li>/.exec(
    section,
  )?.[0];
  expect(paxos).toContain("Explored");
  expect(paxos).not.toContain(">Due<");
  // Owner, 2026-12-03: plain rows, not links or buttons.
  const rows = section.slice(0, section.indexOf("</section>"));
  expect(rows).not.toMatch(/<(a|button)[^>]*>[^<]*Raft/);
  expect(section).toMatch(/Distributed systems[^]*?2 of 3 due/);
  expect(section).toMatch(/Databases[^]*?1 of 1 due/);
  expect(section).toMatch(/System design[^]*?Nothing due/);
  // All, or only Due: links, so they work without JavaScript.
  expect(section).toMatch(
    /<a(?=[^>]*href="\/profile")(?=[^>]*aria-current="true")[^>]*>All<span[^>]*>5<\/span><\/a>/,
  );
  expect(section).toMatch(
    /<a[^>]*href="\/profile\?show=due"[^>]*>Due<span[^>]*>3<\/span><\/a>/,
  );
  expect(explored).toHaveBeenCalledWith("u1");
});

test("?show=due lists only what's due, and drops the topics with nothing due", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  explored.mockResolvedValueOnce(CONCEPTS);
  const html = await page({ show: "due" });
  const section = html.slice(html.indexOf("Your concepts</h2>"));
  expect(section).toContain("Raft");
  expect(section).toContain("Gossip");
  expect(section).toContain("MVCC");
  expect(section).not.toContain("Paxos");
  expect(section).not.toContain("CDNs");
  expect(section).not.toContain("System design");
  expect(section).toMatch(
    /<a(?=[^>]*href="\/profile\?show=due")(?=[^>]*aria-current="true")[^>]*>/,
  );
  // Nothing due at all: said so.
  explored.mockResolvedValueOnce(CONCEPTS.slice(2));
  expect(await page({ show: "due" })).toContain("Nothing is due for review.");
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

// P2-W12-S01 (§5H, ADR-0024): GitHub at a glance, managed in Settings.
test("the GitHub card: connected with its repositories, or Connect; none if not offered", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const notConnected = await page();
  expect(notConnected).toMatch(
    /GitHub<\/h2>[^]*?<a[^>]*href="\/profile\/settings#github"[^>]*>Connect<\/a>/,
  );
  githubGet.mockResolvedValueOnce({
    login: "octo",
    connectedAt: new Date(),
    installations: [],
    syncedMinutesAgo: 3,
    repositories: [
      { fullName: "octo/a", languages: [], dependencies: 0, technologies: [] },
      { fullName: "octo/b", languages: [], dependencies: 0, technologies: [] },
    ],
  });
  const connected = await page();
  expect(connected).toContain("GitHub connected");
  expect(connected).toContain("@octo · 2 repositories");
  expect(connected).toMatch(
    /<a[^>]*href="\/profile\/settings#github"[^>]*>Manage<\/a>/,
  );
  githubOffered = false;
  githubGet.mockClear();
  expect(await page()).not.toContain("GitHub");
  expect(githubGet).not.toHaveBeenCalled();
});

// P3-W14-S05: friends at a glance; following and finding people is in Settings.
test("the friends card counts follows and leads to Settings' friends", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  following.mockResolvedValueOnce([{ userId: "b2", username: "bob" }]);
  followers.mockResolvedValueOnce([
    { userId: "b2", username: "bob" },
    { userId: "c3", username: "cat" },
  ]);
  const html = await page();
  expect(html).toContain("1 following · 2 followers");
  expect(html).toMatch(
    /<a[^>]*href="\/profile\/settings#friends"[^>]*>Find<\/a>/,
  );
  expect(peopleSearch).not.toHaveBeenCalled();
});

// ADR-0045 (Profile, web): the player's league once they have one, on a plan with it.
test("the player's league, on a plan with leagues", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  leagueTier.mockResolvedValue("sapphire");
  expect(await page()).toContain("Sapphire league");
  can.mockImplementation((_, capability) =>
    Promise.resolve(capability !== "play.league"),
  );
  expect(await page()).not.toContain("Sapphire league");
  can.mockImplementation(() => Promise.resolve(true));
  leagueTier.mockResolvedValue(null);
  expect(await page()).not.toContain(" league<");
});

// Owner (2026-12-01, ADR-0063): leagues and ranked hidden: no league, and no league read.
test("with leagues and ranked hidden, Progress names no league", async () => {
  competitive.shown = false;
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  leagueTier.mockResolvedValue("sapphire");
  expect(await page()).not.toMatch(/league/i);
  expect(leagueTier).not.toHaveBeenCalled();
  leagueTier.mockResolvedValue(null);
});
