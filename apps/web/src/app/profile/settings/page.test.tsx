import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  AgentHook,
  Actor,
  Follows,
  GitHubAccounts,
  PlayerCountries,
  PlayerUniversities,
  Preferences,
  University,
  Usernames,
} from "../../../server/ports";

// Profile's Settings tab (owner, 2026-12-03): the display name, country and university;
// GitHub, the agent hook, notifications, the theme and friends; then Sign out.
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
const peopleSearch = vi.fn<Usernames["search"]>(() => Promise.resolve([]));
const following = vi.fn<Follows["following"]>(() => Promise.resolve([]));
const followers = vi.fn<Follows["followers"]>(() => Promise.resolve([]));
let githubOffered = true;
const githubConnection = vi.fn<GitHubAccounts["get"]>(() =>
  Promise.resolve(null),
);
const usernameGet = vi.fn<Usernames["get"]>(() =>
  Promise.resolve({ username: "ada", searchable: true }),
);
const agentDevices = vi.fn<AgentHook["devices"]>(() => Promise.resolve([]));
const pushGet = vi.fn(() =>
  Promise.resolve({
    digest: true,
    pathReminder: false,
    dailyChallenge: false,
    hour: 9,
  }),
);
let pushKey: string | null = null;
vi.mock("../../../env", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushEnv: () => (pushKey === null ? null : { VAPID_PUBLIC_KEY: pushKey }),
}));
// ADR-0036: what the plan grants (all, unless a test says not).
const can = vi.fn<(userId: string, capability: string) => Promise<boolean>>(
  () => Promise.resolve(true),
);
vi.mock("../../../server/container", () => ({
  entitlements: () => ({ can }),
  pushSettings: () => ({ get: pushGet }),
  agentHook: () => ({ devices: agentDevices }),
  usernames: () => ({ get: usernameGet, search: peopleSearch }),
  follows: () => ({ following, followers }),
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
  githubApp: () => (githubOffered ? {} : null),
  githubAccounts: () => ({ get: githubConnection }),
  playerCountries: () => ({ get: countryGet }),
  playerUniversities: () => ({ get: universityGet, search: universitySearch }),
}));
const universityGet = vi.fn<PlayerUniversities["get"]>(() =>
  Promise.resolve({ university: null, changeableFrom: null }),
);
const universitySearch = vi.fn<PlayerUniversities["search"]>(() =>
  Promise.resolve([]),
);
const countryGet = vi.fn<PlayerCountries["get"]>(() =>
  Promise.resolve({ country: null, changeableFrom: null }),
);
const themeCookie = vi.fn<(name: string) => { value: string } | undefined>();
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: themeCookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const guest: Actor = { userId: "g1", isGuest: true, betaGroup: "student" };
const user: Actor = { ...guest, userId: "u1", isGuest: false };
const competitive = vi.hoisted(() => ({ shown: true }));
vi.mock("../../competitive", () => ({
  get LEAGUES_AND_RANKED_SHOWN() {
    return competitive.shown;
  },
}));
afterEach(() => {
  competitive.shown = true;
});

const preferences = {
  goals: ["stay-sharp" as const],
  topics: ["databases" as const],
  level: "beginner" as const,
  firstName: null,
  name: null,
};

afterEach(() => {
  vi.clearAllMocks();
  githubOffered = true;
});

async function page(query: Record<string, string> = {}): Promise<string> {
  const { default: SettingsPage } = await import("./page");
  return renderToStaticMarkup(
    await SettingsPage({ searchParams: Promise.resolve(query) }),
  );
}

// P3-W14-S05 (owner, 2026-11-02): an account picks its username before anything else.
test("an account with no username is sent to choose one, then back to Settings", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  usernameGet.mockResolvedValueOnce(null);
  await expect(page()).rejects.toThrow(
    "redirect:/username?next=%2Fprofile%2Fsettings",
  );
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

test("the header and the tabs, Settings marked", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  expect(html).toMatch(/<h1[^>]*>@ada<\/h1>/);
  expect(html).toMatch(
    /<a(?=[^>]*href="\/profile\/settings")(?=[^>]*aria-current="page")[^>]*>Settings<\/a>/,
  );
  // The sidebar marks the profile row here too.
  expect(html).toMatch(
    /<a(?=[^>]*href="\/profile")(?=[^>]*aria-current="page")[^>]*>/,
  );
  // The choices are on Preferences now.
  expect(html).not.toContain("Save choices");
  expect(html).not.toContain("Hidden sources");
});

// Owner, 2026-12-03: one row per section, in the design's order, then Sign out.
test("the sections: Profile, GitHub, Agent hook, Notifications, Appearance, Friends", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  const headings = [
    ...html.matchAll(/<h2 id="([^"]*)-title"[^>]*>(.*?)<\/h2>/g),
  ].map((match) => `${match[1] ?? ""}:${match[2] ?? ""}`);
  expect(headings).toEqual([
    "profile:Profile",
    "github:GitHub",
    "agent-hook:Agent hook",
    "notifications:Notifications",
    "appearance:Appearance",
    "friends:Friends",
  ]);
  expect(html).toMatch(/<section id="github"/);
  // Play's boards link straight to the country and university fields.
  expect(html).toMatch(/<section id="country"/);
  expect(html).toMatch(/<section id="university"/);
  expect(html).toMatch(/<section id="friends"/);
  expect(html.indexOf("Friends</h2>")).toBeLessThan(html.indexOf("Sign out"));
});

// Owner, 2026-12-03: the display name, with Save name; its limits are sign-up's.
test("Profile: the display name with Save name, then country and university", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    ...preferences,
    firstName: "Ada",
    name: "Ada Lovelace",
  });
  const html = await page({ saved: "name" });
  const profile =
    /<section id="profile"[^>]*>(.*?)<\/section><section id="github"/.exec(
      html,
    )?.[1] ?? "";
  expect(profile).toMatch(
    /<label[^>]*for="first-name"[^>]*>Display name<\/label>/,
  );
  const input = /<input[^>]*id="first-name"[^>]*>/.exec(profile)?.[0] ?? "";
  expect(input).toContain('name="firstName"');
  // The whole stored name, so saving it again keeps the surname.
  expect(input).toContain('value="Ada Lovelace"');
  expect(input).toContain('maxLength="80"');
  expect(input).toContain("required");
  expect(profile).toMatch(/<button[^>]*type="submit"[^>]*>Save name<\/button>/);
  expect(profile.indexOf("Save name")).toBeLessThan(profile.indexOf("Country"));
  expect(profile.indexOf("Country")).toBeLessThan(
    profile.indexOf("University"),
  );
  expect(html).toContain("Name saved.");
  // No first name yet: an empty field.
  get.mockResolvedValue(preferences);
  expect(await page()).toMatch(/<input[^>]*id="first-name"[^>]*value=""/);
});

test("a name outside the limits is explained", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page({ name: "invalid" });
  expect(html).toMatch(
    /<p id="name-problem" role="alert"[^>]*>Enter a name of up to 80 characters\.<\/p>/,
  );
  expect(html).toMatch(
    /<input[^>]*aria-invalid="true"[^>]*id="first-name"|<input[^>]*id="first-name"[^>]*aria-invalid="true"/,
  );
  expect(await page({ name: "<b>" })).not.toContain('role="alert"');
});

// The query string picks a fixed message; it is never shown itself.
test("notices come from fixed text, never from the query string", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const odd = await page({ saved: "<b>x</b>", github: "constructor" });
  expect(odd).not.toContain('role="status"');
  expect(odd).not.toContain('role="alert"');
  expect(odd).not.toContain("&lt;b&gt;x");
});

// The device's theme (owner, 2026-10-26): three choices, the current one pressed.
test("appearance offers light, dark and the device's own, this device's marked", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  themeCookie.mockReturnValue({ value: "dark" });
  const html = await page();
  for (const theme of ["light", "dark", "system"]) {
    expect(html).toMatch(
      new RegExp(
        `name="theme"[^>]*value="${theme}"|value="${theme}"[^>]*name="theme"`,
      ),
    );
  }
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(html).toMatch(
    /aria-pressed="true"[^>]*value="dark"|value="dark"[^>]*aria-pressed="true"/,
  );
  expect(html).toMatch(
    /<input[^>]*name="back"[^>]*value="\/profile\/settings"/,
  );
});

// P2-W12-S01 (§5H, ADR-0024): connecting GitHub, accounts only.
describe("GitHub", () => {
  test("an account not connected can connect, or link an App installed before", async () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
    const html = await page();
    expect(html).toContain('href="/api/github/connect"');
    expect(html).toContain('href="/api/github/connect?link=1"');
    // §5H, ADR-0024: what's read, and never code, said once.
    expect(html).toContain(
      "Interval reads your repositories to tie examples to the stack you use.",
    );
    expect(html).toContain("Only names and dependency files, never your code.");
    expect(html.match(/Interval reads your repositories/g)).toHaveLength(1);
  });

  test("connected: who, where, and Disconnect with how to revoke on GitHub", async () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
    githubConnection.mockResolvedValueOnce({
      login: "octo",
      connectedAt: new Date(),
      installations: [
        { installationId: "11", accountLogin: "octo", accountType: "User" },
        {
          installationId: "12",
          accountLogin: "acme",
          accountType: "Organization",
        },
      ],
      syncedMinutesAgo: null,
      repositories: [],
    });
    const html = await page();
    expect(html).toContain("Connected as @octo");
    expect(html).toContain("Choose repositories on your account");
    expect(html).toContain("Choose repositories on acme");
    expect(html).toMatch(/popover[tT]arget="disconnect-github"/);
    expect(html).toContain("Disconnect GitHub");
    expect(html).toContain(
      'href="https://github.com/settings/installations/11"',
    );
    expect(html).toContain(
      'href="https://github.com/organizations/acme/settings/installations/12"',
    );
    expect(html).toContain('href="https://github.com/settings/installations"');
  });

  test("not configured says so", async () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
    githubOffered = false;
    const html = await page();
    expect(html).toContain("Connecting GitHub isn&#x27;t available yet.");
    expect(html).not.toContain("/api/github/connect");
  });

  test("the callback's outcomes are told in fixed words", async () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
    expect(await page({ saved: "github" })).toContain("GitHub connected.");
    expect(await page({ github: "failed" })).toContain(
      "GitHub couldn&#x27;t be connected. Try again.",
    );
    expect(await page({ github: "none" })).toContain(
      "Install Interval on at least one repository",
    );
    expect(await page({ github: "<b>x</b>" })).not.toContain("<b>x</b>");
  });
});

// P2-W12-S02: what the worker read, and Refresh.
test("connected and read: the repositories with their languages and dependencies, and Refresh", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  githubConnection.mockResolvedValueOnce({
    login: "octo",
    connectedAt: new Date(),
    installations: [
      { installationId: "11", accountLogin: "octo", accountType: "User" },
    ],
    syncedMinutesAgo: 5,
    repositories: [
      {
        fullName: "octo/api",
        languages: ["TypeScript", "Go"],
        dependencies: 12,
        technologies: ["PostgreSQL", "Redis"],
      },
    ],
  });
  const html = await page();
  expect(html).toContain("octo/api");
  expect(html).toContain("TypeScript, Go · 12 dependencies");
  // P2-W12-S04: what the repository's dependencies map to.
  expect(html).toContain("Uses PostgreSQL, Redis");
  expect(html).toMatch(/Read \d+ min ago/);
  expect(html).toMatch(/<form[^>]*>[^]*?Refresh<\/button>/);
  // Before the first read.
  githubConnection.mockResolvedValueOnce({
    login: "octo",
    connectedAt: new Date(),
    installations: [
      { installationId: "11", accountLogin: "octo", accountType: "User" },
    ],
    syncedMinutesAgo: null,
    repositories: [],
  });
  expect(await page()).toContain("Reading your repositories…");
});
// P3-W14-S02 (§6.7, Q-P3-08; owner, 2026-11-02).
describe("country", () => {
  const signedIn = () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
  };
  const tag = (html: string, pattern: RegExp) =>
    (html.match(/<(select|option|button)[^>]*>/g) ?? []).find((t) =>
      pattern.test(t),
    ) ?? "";

  test("not set: every country by name, none chosen, and no Remove", async () => {
    signedIn();
    const html = await page();
    expect(html).toContain("Country");
    expect(html).toMatch(/<option value="IN"[^>]*>India<\/option>/);
    expect(html).toMatch(/<option value="DE"[^>]*>Germany<\/option>/);
    expect(html).not.toMatch(/<option value="EU"/);
    expect(tag(html, /value="IN"/)).not.toContain("selected");
    expect(tag(html, /<select/)).not.toContain('disabled=""');
    // "Not set" can't be saved.
    expect(tag(html, /<select/)).toContain("required");
    expect(html).not.toContain("Remove country");
  });

  test("set and changeable: chosen in the list, with Remove", async () => {
    signedIn();
    countryGet.mockResolvedValueOnce({ country: "IN", changeableFrom: null });
    const html = await page({ saved: "country" });
    expect(tag(html, /value="IN"/)).toContain("selected");
    expect(html).toContain("Remove country");
    expect(html).toContain("Country saved. Country boards update in a moment.");
  });

  test("inside the month: the list is locked until a given day, Remove still there", async () => {
    signedIn();
    countryGet.mockResolvedValueOnce({
      country: "IN",
      changeableFrom: new Date("2026-12-02T10:00:00Z"),
    });
    const html = await page({ country: "soon" });
    expect(tag(html, /<select/)).toContain('disabled=""');
    // It opens at 10:00 UTC on the 2nd, so the first whole day is the 3rd.
    expect(html).toContain("You can change it again from 3 December 2026.");
    expect(html).toContain("Remove country");
    expect(html).toContain("A country can be changed once a month.");
  });

  test("removed inside the month: Not set, locked, and no Remove", async () => {
    signedIn();
    countryGet.mockResolvedValueOnce({
      country: null,
      changeableFrom: new Date("2026-12-02T10:00:00Z"),
    });
    const html = await page();
    expect(tag(html, /<select/)).toContain('disabled=""');
    expect(html).toContain("You can change it again from 3 December 2026.");
    expect(html).not.toContain("Remove country");
  });
});
// P3-W14-S03 (§6.7, ADR-0032): picked from the list or typed; once a month.
describe("university", () => {
  const signedIn = () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
  };
  const DELHI: University = {
    id: "7",
    name: "Indian Institute of Technology Delhi",
    country: "IN",
    listed: true,
  };
  const TYPED: University = {
    id: "9",
    name: "Night School",
    country: null,
    listed: false,
  };

  test("not set: a search and a typed name, no results until searched, no Remove", async () => {
    signedIn();
    const html = await page();
    expect(html).toContain('aria-label="University"');
    expect(html).toMatch(
      /<form[^>]*action="\/profile\/settings#university"[^>]*method="get"/,
    );
    expect(html).toMatch(/<input[^>]*name="uq"/);
    expect(html).toMatch(/<input[^>]*required[^>]*name="name"/);
    expect(html).toContain("Use this name");
    expect(universitySearch).not.toHaveBeenCalled();
    expect(html).not.toContain("Remove university");
  });

  test("searching lists matches, each with its country and a Choose button", async () => {
    signedIn();
    universitySearch.mockResolvedValueOnce([DELHI, TYPED]);
    const html = await page({ uq: " delhi " });
    expect(universitySearch).toHaveBeenCalledExactlyOnceWith("delhi", 20);
    expect(html).toMatch(/<input[^>]*name="uq"[^>]*value=" delhi "/);
    expect(html).toContain("Indian Institute of Technology Delhi");
    expect(html).toContain("India");
    expect(html).toContain(
      'aria-label="Choose Indian Institute of Technology Delhi"',
    );
    expect(html).toMatch(/<input[^>]*name="universityId"[^>]*value="7"/);
    expect(html).toContain("Added by players");
  });

  test("a search with no match says so; one letter isn't searched", async () => {
    signedIn();
    const none = await page({ uq: "zzzz" });
    expect(none).toContain("No university matches");
    await page({ uq: "z" });
    expect(universitySearch).toHaveBeenCalledOnce();
  });

  test("set: shown with its country, with Remove", async () => {
    signedIn();
    universityGet.mockResolvedValueOnce({
      university: DELHI,
      changeableFrom: null,
    });
    const html = await page({ saved: "university" });
    expect(html).toContain("Indian Institute of Technology Delhi");
    expect(html).toContain("Remove university");
    expect(html).toContain(
      "University saved. University boards update in a moment.",
    );
  });

  test("inside the month: no search or typing, the day it opens, Remove still there", async () => {
    signedIn();
    universityGet.mockResolvedValueOnce({
      university: TYPED,
      changeableFrom: new Date("2026-12-02T10:00:00Z"),
    });
    const html = await page({ university: "soon", uq: "delhi" });
    expect(html).not.toMatch(/name="uq"/);
    expect(html).not.toContain("Use this name");
    expect(universitySearch).not.toHaveBeenCalled();
    expect(html).toContain("Night School");
    expect(html).toContain("You can change it again from 3 December 2026.");
    expect(html).toContain("Remove university");
    expect(html).toContain("A university can be changed once a month.");
  });

  test("a typed name of the wrong length is explained", async () => {
    signedIn();
    const html = await page({ university: "name" });
    expect(html).toContain(
      "A university&#x27;s name is 2 to 120 letters, without hidden characters.",
    );
  });
});
// P3-W17-S04 (§7, Q-P3-28): the agent hook's devices, with Revoke, and a way to add one.
test("the agent hook card lists devices with Revoke, and adds one", async () => {
  agentDevices.mockResolvedValueOnce([
    {
      id: "d1",
      name: "Work laptop",
      createdAt: new Date("2026-11-01T00:00:00Z"),
      lastUsedAt: new Date("2026-11-02T00:00:00Z"),
    },
  ]);
  const html = await page();
  expect(html).toContain("Agent hook");
  expect(html).toContain("Work laptop");
  expect(html).toContain("Last used 2 Nov 2026");
  expect(html).toContain('name="device" value="d1"');
  expect(html).toContain("Revoke");
  expect(html).toContain("Add device");
  expect(html).toContain("never prompts or code");
});

// P3-W17-S05b (Q-P3-18): "Notify me on this device" once web push is configured, in the
// Notifications card since P4-W24-S01 (the agent hook's nudge uses the same browser).
test("this browser's notifications are offered only when push is configured", async () => {
  pushKey = null;
  expect(await page()).not.toContain("Notify me on this device");
  pushKey = `B${"a".repeat(86)}`;
  expect(await page()).toContain("Notify me on this device");
  pushKey = null;
});

// ADR-0036 (OPS-3): the agent hook and web push show only on a plan that has them.
test("without agent.hook the card is gone; without push.notify, no notifications", async () => {
  pushKey = `B${"a".repeat(86)}`;
  can.mockImplementation((_user, capability) =>
    Promise.resolve(capability !== "push.notify"),
  );
  const noPush = await page();
  expect(noPush).toContain("Agent hook");
  expect(noPush).not.toContain("Notify me on this device");
  // P4-W24-S01: nor the push settings.
  expect(noPush).not.toContain('<section id="notifications"');
  can.mockImplementation((_user, capability) =>
    Promise.resolve(capability !== "agent.hook"),
  );
  expect(await page()).not.toContain("Agent hook");
  can.mockImplementation(() => Promise.resolve(true));
  pushKey = null;
});

// A downgraded user still sees their devices, to revoke them; adding is gone.
test("without agent.hook, existing devices stay revocable and nothing can be added", async () => {
  can.mockImplementation((_user, capability) =>
    Promise.resolve(capability !== "agent.hook"),
  );
  agentDevices.mockResolvedValueOnce([
    {
      id: "d1",
      name: "Work laptop",
      createdAt: new Date("2026-11-01T00:00:00Z"),
      lastUsedAt: null,
    },
  ]);
  const html = await page();
  expect(html).toContain("Work laptop");
  expect(html).toContain("Revoke");
  expect(html).not.toContain("Add device");
  can.mockImplementation(() => Promise.resolve(true));
});

// P4-W24-S01 (Q-P4-13): which pushes and when, on a plan with push.notify.
test("Notifications: each kind with what it sends, the hour, and this browser", async () => {
  pushKey = `B${"a".repeat(86)}`;
  const html = await page();
  expect(html).toContain('<section id="notifications"');
  expect(html).toContain("never between 21:00 and 08:00");
  const switchOf = (key: string) =>
    new RegExp(`<input[^>]*id="push-${key}"[^>]*>`).exec(html)?.[0] ?? "";
  expect(switchOf("digest")).toMatch(/role="switch"/);
  expect(switchOf("digest")).toContain('checked=""');
  expect(switchOf("pathReminder")).not.toContain('checked=""');
  expect(html).toMatch(
    /<label[^>]*for="push-digest"[^>]*>Your break is ready</,
  );
  expect(html).toMatch(/<option value="9" selected="">09:00<\/option>/);
  expect(html).toContain("This browser");
  pushKey = null;
});

// Owner (2026-12-01, ADR-0063): leagues and ranked hidden: no push for a ranked window
// nobody can register for.
test("with leagues and ranked hidden, no battle-window push is offered", async () => {
  competitive.shown = false;
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  expect(html).toContain('<section id="notifications"');
  expect(html).not.toContain("Battle windows");
});

// P3-W14-S05 (§6.7, Q-P3-11; owner, 2026-11-02): following by username, one way. In
// Settings' Friends row since the redesign (owner, 2026-12-03).
describe("friends", () => {
  const signedIn = () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
  };
  const BOB = { userId: "b2", username: "bob" };
  const CAT = { userId: "c3", username: "cat" };
  const friends = (html: string) =>
    html.slice(html.indexOf('<section id="friends"'));

  test("your username, the search switch, one field to search or follow, and the lists", async () => {
    signedIn();
    const html = friends(await page());
    expect(html).toContain("@ada");
    expect(html).toMatch(/name="searchable" value="off"/);
    expect(html).toMatch(
      /<button(?=[^>]*role="switch")(?=[^>]*aria-checked="true")[^>]*>/,
    );
    expect(html).toContain("Show me in people search");
    expect(html).toMatch(
      /<form[^>]*action="\/profile\/settings#friends"[^>]*method="get"/,
    );
    expect(html).toMatch(/<input[^>]*name="username"/);
    expect(html).toMatch(/>Search<\/button>/);
    expect(html).toMatch(/<button[^>]*>Follow<\/button>/);
    expect(html).toContain("Following · 0");
    expect(html).toContain("Followers · 0");
    expect(html).toContain("You don&#x27;t follow anyone yet.");
    expect(html).toContain("Nobody follows you yet.");
    expect(peopleSearch).not.toHaveBeenCalled();
  });

  test("hidden from search: the switch is off and turns it back on", async () => {
    signedIn();
    usernameGet.mockResolvedValueOnce({ username: "ada", searchable: false });
    const html = friends(await page());
    expect(html).toMatch(/name="searchable" value="on"/);
    expect(html).toMatch(
      /<button(?=[^>]*role="switch")(?=[^>]*aria-checked="false")[^>]*>/,
    );
  });

  test("search lists others by prefix: Follow, or Unfollow; never yourself", async () => {
    signedIn();
    following.mockResolvedValue([BOB]);
    peopleSearch.mockResolvedValueOnce([
      { userId: "u1", username: "ada" },
      BOB,
      CAT,
    ]);
    const html = await page({ username: " Ca " });
    expect(peopleSearch).toHaveBeenCalledExactlyOnceWith("ca", 21);
    expect(html).toMatch(/<input[^>]*name="username"[^>]*value=" Ca "/);
    expect(html).toContain('aria-label="Follow @cat"');
    expect(html).toContain('aria-label="Unfollow @bob"');
    expect(html).not.toContain('aria-label="Follow @ada"');
    following.mockResolvedValue([]);
  });

  test("a search with no match says so", async () => {
    signedIn();
    expect(await page({ username: "zz" })).toContain("Nobody by that name");
  });

  test("whom you follow, with Unfollow; your followers in full, with Follow back", async () => {
    signedIn();
    following.mockResolvedValue([BOB]);
    followers.mockResolvedValue([BOB, CAT]);
    const html = await page({ saved: "followed" });
    expect(html).toMatch(/Following · 1<\/h3>[^]*?@bob/);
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
    expect(friends(await page({ friend }))).toContain(text);
  });

  // The query string picks a fixed message; it is never shown itself.
  test("the friends' notices come from fixed text, in the friends section", async () => {
    signedIn();
    const html = await page({ saved: "search-off" });
    expect(friends(html)).toMatch(
      /role="status"[^>]*>You&#x27;re hidden from people search\./,
    );
    const odd = await page({ saved: "<b>x</b>", friend: "constructor" });
    expect(odd).not.toContain('role="status"');
    expect(odd).not.toContain('role="alert"');
  });
});
