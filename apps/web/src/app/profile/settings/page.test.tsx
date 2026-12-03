import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  AgentHook,
  Actor,
  Feedback,
  GitHubAccounts,
  PlayerCountries,
  PlayerUniversities,
  Preferences,
  University,
  Usernames,
} from "../../../server/ports";

// Settings (owner, 2026-12-03): §5A, Q-P1-36, P1-W4-S08: choices, hidden sources, and
// what was inferred; the account's connections, devices and theme.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const get = vi.fn<(userId: string) => Promise<Preferences | null>>();
const hiddenSources = vi.fn<Feedback["hiddenSources"]>(() =>
  Promise.resolve([{ sourceId: "7", name: "Example Engineering" }]),
);
const inferred = vi.fn<Feedback["inferred"]>(() =>
  Promise.resolve({
    more: [{ itemId: "1", title: "Raft in practice" }],
    less: [{ itemId: "2", title: "Yet another ORM" }],
    avoidedConcepts: [{ slug: "wal", name: "Write-ahead log" }],
  }),
);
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
  usernames: () => ({ get: usernameGet }),
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
  feedback: () => ({ hiddenSources, inferred }),
  githubApp: () => (githubOffered ? {} : null),
  githubAccounts: () => ({ get: githubConnection }),
  playerCountries: () => ({ get: countryGet }),
  playerUniversities: () => ({ get: universityGet, search: universitySearch }),
  feedReader: () => ({ topicsWithReading: () => Promise.resolve([]) }),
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

test("Settings leads back to Profile, under its own heading", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  expect(html).toMatch(/<a[^>]*href="\/profile"[^>]*>[^]*?Profile<\/a>/);
  expect(html).toMatch(/<h1[^>]*>Settings<\/h1>/);
  // The sidebar marks the profile row here too.
  expect(html).toMatch(
    /<a(?=[^>]*href="\/profile")(?=[^>]*aria-current="page")[^>]*>/,
  );
});

test("the choices form is filled in with the user's choices", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    goals: ["system-design-interviews"],
    topics: ["databases"],
    level: "advanced",
  });
  const html = await page();
  const checked = (value: string) =>
    (html.match(/<input[^>]*>/g) ?? []).some(
      (tag) => tag.includes(`value="${value}"`) && tag.includes("checked"),
    );
  expect(checked("system-design-interviews")).toBe(true); // ADR-0015
  expect(checked("stay-sharp")).toBe(false);
  expect(checked("databases")).toBe(true);
  expect(checked("backend")).toBe(false);
  expect(checked("advanced")).toBe(true);
  // ADR-0058: no break length to choose.
  expect(html).not.toContain('name="breakLength"');
});

test("hidden sources and inferred interests are listed with their actions", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    goals: ["system-design-interviews"],
    topics: ["databases"],
    level: "advanced",
  });
  const html = await page({ saved: "reset" });
  expect(html).toContain("Example Engineering");
  expect(html).toContain('name="sourceId" value="7"');
  expect(html).toContain("Raft in practice");
  expect(html).toContain("Yet another ORM");
  expect(html).toContain("Write-ahead log");
  expect(html).toContain("Reset inferred interests");
  expect(html).toContain("Inferred interests reset.");
});

// The wireframe: "Inferred interests show a count to review".
test("the inferred heading counts what there is to review", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const heading = (html: string) =>
    /<h3[^>]*>Inferred from your feedback(.*?)<\/h3>/.exec(html)?.[1] ?? "";
  // One more, one less and one avoided concept.
  expect(heading(await page())).toMatch(/>3<span[^>]*> to review<\/span>/);
  inferred.mockResolvedValueOnce({ more: [], less: [], avoidedConcepts: [] });
  expect(heading(await page())).toMatch(/>0<span[^>]*> to review<\/span>/);
});

// The query string picks a fixed message; it is never shown itself.
test("notices come from fixed text, never from the query string", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    goals: ["system-design-interviews"],
    topics: ["databases"],
    level: "advanced",
  });
  const odd = await page({ saved: "<b>x</b>", missing: "constructor" });
  expect(odd).not.toContain('role="status"');
  expect(odd).not.toContain('role="alert"');
  expect(odd).not.toContain("&lt;b&gt;x");
  expect(await page({ missing: "topic" })).toMatch(
    /<p role="alert"[^>]*>Pick at least one topic\.<\/p>/,
  );
});

// The device's theme (owner, 2026-10-26): three choices, the current one pressed.
test("appearance offers light, dark and the device's own, this device's marked", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    goals: ["system-design-interviews"],
    topics: ["databases"],
    level: "advanced",
  });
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

// Owner, 2026-12-03: the settings in groups, each under its heading, in this order;
// #choices is where Profile's goals card leads.
test("the settings come in groups: Feed, Account, Devices, Appearance, then Sign out", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  // The inferred heading's count is left out: its own test checks it.
  const headings = [...html.matchAll(/<h([23])[^>]*>(.*?)<\/h[23]>/g)].map(
    (match) =>
      `${match[1] ?? ""}:${(match[2] ?? "").replace(/<span[^]*$/, "").trim()}`,
  );
  expect(headings).toEqual([
    "2:Feed",
    "3:Your choices",
    "3:Inferred from your feedback",
    "3:Hidden sources",
    "2:Account",
    "3:GitHub",
    "3:Country",
    "3:University",
    "2:Devices",
    "3:Agent hook",
    "3:Notifications",
    "2:Appearance",
    "3:Theme",
  ]);
  expect(html).toMatch(/id="choices"[^]*?Your choices/);
  expect(html).toContain('id="github"');
  expect(html.indexOf("Theme")).toBeLessThan(html.indexOf("Sign out"));
});

// ADR-0049 (option 2): a topic is offered only once it has reading, though a choice the
// user already made stays (PER-1).
test("software design is offered only with reading, or once chosen", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  expect(await page()).not.toContain('value="software-design"');
  get.mockResolvedValue({ ...preferences, topics: ["software-design"] });
  expect(await page()).toContain('value="software-design"');
});

// P2-W12-S01 (§5H, ADR-0024): connecting GitHub, accounts only.
describe("GitHub", () => {
  test("an account not connected can connect, or link an App installed before", async () => {
    current.mockResolvedValue(user);
    get.mockResolvedValue(preferences);
    const html = await page();
    expect(html).toContain('href="/api/github/connect"');
    expect(html).toContain('href="/api/github/connect?link=1"');
    expect(html).toContain(
      "Interval reads your repositories&#x27; names and dependency files",
    );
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
    expect(html).toContain("On your account");
    expect(html).toContain("On acme");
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
    expect(tag(html, /<select/)).not.toContain("disabled");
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
    expect(tag(html, /<select/)).toContain("disabled");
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
    expect(tag(html, /<select/)).toContain("disabled");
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
  expect(html).toContain("Add a device");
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
  expect(noPush).not.toContain('aria-label="Notifications"');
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
  expect(html).not.toContain("Add a device");
  can.mockImplementation(() => Promise.resolve(true));
});

// P4-W24-S01 (Q-P4-13): which pushes and when, on a plan with push.notify.
test("Notifications: each kind with what it sends, the hour, and this browser", async () => {
  pushKey = `B${"a".repeat(86)}`;
  const html = await page();
  expect(html).toContain('aria-label="Notifications"');
  expect(html).toContain("never between 21:00 and 08:00");
  expect(html).toMatch(
    /role="switch"[^>]*checked=""[^>]*\/>.*?Your break is ready/,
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
  expect(html).toContain('aria-label="Notifications"');
  expect(html).not.toContain("Battle windows");
});
