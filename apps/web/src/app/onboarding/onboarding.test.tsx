import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type {
  Actor,
  FeedReader,
  GitHubAccounts,
  Preferences,
} from "../../server/ports";

// §5A, PER-1, C-21, P1-W4-S01.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const get = vi.fn<(userId: string) => Promise<Preferences | null>>();
const createIfAbsent = vi.fn<
  (userId: string, preferences: Preferences) => Promise<boolean>
>(() => Promise.resolve(true));
const emit = vi.fn();
const enqueue = vi.fn<() => Promise<void>>(() => Promise.resolve());
vi.mock("../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get, createIfAbsent }),
  events: () => ({ emit }),
  jobQueue: () => ({ enqueue }),
  feedReader: () => ({ topicsWithReading }),
  githubApp: () => githubApp(),
  githubAccounts: () => ({ get: githubGet }),
}));
const githubApp = vi.fn<() => object | null>(() => null);
const githubGet = vi.fn<GitHubAccounts["get"]>(() => Promise.resolve(null));
const topicsWithReading = vi.fn<FeedReader["topicsWithReading"]>(() =>
  Promise.resolve([]),
);
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === "iv_visit" ? { name, value: "visit-1.1790000000" } : undefined,
    }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const user: Actor = { userId: "g1", isGuest: false, betaGroup: "student" };
const guest: Actor = { ...user, isGuest: true };

afterEach(() => {
  vi.clearAllMocks();
});

async function page(query: Record<string, string> = {}): Promise<string> {
  const { default: Onboarding } = await import("./page");
  return renderToStaticMarkup(
    await Onboarding({ searchParams: Promise.resolve(query) }),
  );
}

// A goal unless the test says otherwise (ADR-0015 needs one).
function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    goal: "system-design-interviews",
    ...fields,
  })) {
    for (const v of [value].flat()) data.append(key, v);
  }
  return data;
}

// The fieldset of each step, in order, with whether it is the one showing.
function steps(html: string): { shown: boolean; html: string }[] {
  return [...html.matchAll(/<fieldset([^>]*)>([\s\S]*?)<\/fieldset>/g)].map(
    ([, attrs = "", inner = ""]) => ({
      shown: !/\bhidden=""/.test(attrs),
      html: inner,
    }),
  );
}

// ADR-0058: no break-length step; three steps.
test("a new account gets three steps of one form, every field posted together", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  const html = await page();
  // One form holds every step, so the three answers post at once.
  expect(html.match(/<form/g)).toHaveLength(1);
  const form = html.slice(html.indexOf("<form"), html.indexOf("</form>"));
  expect(form.match(/name="goal"/g)).toHaveLength(4);
  expect(form.match(/name="topic"/g)).toHaveLength(4);
  expect(form.match(/name="level"/g)).toHaveLength(3);
  expect(form).not.toContain('name="breakLength"');
  expect(form).not.toMatch(/typical break/i);
  const all = steps(html);
  expect(all).toHaveLength(3);
  expect(all.map((step) => step.shown)).toEqual([true, false, false]);
  expect(all[0]?.html).toContain('name="goal"');
  expect(all[2]?.html).toContain('name="level"');
});

// ADR-0049 (option 2): software design is a topic, offered once it has reading.
test("software design is offered only once its starter feed has cards", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  expect(await page()).not.toContain('value="software-design"');
  topicsWithReading.mockResolvedValueOnce(["software-design"]);
  const html = await page();
  expect(html).toContain('value="software-design"');
  expect(html).toContain("Software design");
  // Its own mark, in its own colours (a class box).
  expect(html).toMatch(/<rect[^>]*fill="var\(--software-design-top\)"/);
});

// ADR-0016: the account exists before onboarding starts.
test("the first step says the account was created", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  expect(await page()).toContain("Account created");
});

test("a server refusal opens the step it names, with its message", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  const shown = steps(await page({ missing: "topic" })).filter(
    (step) => step.shown,
  );
  expect(shown).toHaveLength(1);
  expect(shown[0]?.html).toContain('name="topic"');
  expect(shown[0]?.html).toMatch(/role="alert"[^>]*>Pick at least one topic\./);
  expect(await page({ missing: "constructor" })).not.toContain('role="alert"');
});

test("a returning user skips onboarding", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue({
    goals: ["system-design-interviews"],
    topics: ["backend"],
    level: "beginner",
  });
  await expect(page()).rejects.toThrow(/^redirect:\/$/);
});

test("without a session there is no onboarding", async () => {
  current.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/join");
});

// ADR-0029: guests play, and only play.
test("a guest is sent to sign up, from the page and the action", async () => {
  current.mockResolvedValue(guest);
  await expect(page()).rejects.toThrow("redirect:/sign-up");
  const { onboardingAction } = await import("./actions");
  await expect(
    onboardingAction(form({ topic: "backend", level: "beginner" })),
  ).rejects.toThrow("redirect:/sign-up");
  expect(createIfAbsent).not.toHaveBeenCalled();
});

test("choices are saved, onboarding_completed is emitted, and the feed follows", async () => {
  current.mockResolvedValue(user);
  const { onboardingAction } = await import("./actions");
  await expect(
    onboardingAction(
      form({
        topic: ["databases", "backend"],
        level: "intermediate",
        breakLength: "3-8",
      }),
    ),
  ).rejects.toThrow(/^redirect:\/$/);
  // ADR-0058: a break length an old form still posts is not kept.
  expect(createIfAbsent).toHaveBeenCalledWith("g1", {
    goals: ["system-design-interviews"],
    topics: ["databases", "backend"],
    level: "intermediate",
  });
  expect(emit).toHaveBeenCalledWith(
    "onboarding_completed",
    {},
    expect.objectContaining({ userId: "g1", sessionId: "visit-1" }),
  );
  // The first feed is computed now (ADR-0008); the home page waits briefly for it.
  expect(enqueue).toHaveBeenCalledWith(
    "recompute_feed",
    { user_id: "g1" },
    { idempotencyKey: "onboarding-recompute-g1" },
  );
});

test("a resubmit after onboarding changes and counts nothing", async () => {
  current.mockResolvedValue(user);
  createIfAbsent.mockResolvedValueOnce(false);
  const { onboardingAction } = await import("./actions");
  await expect(
    onboardingAction(form({ topic: "backend", level: "advanced" })),
  ).rejects.toThrow(/^redirect:\/$/);
  expect(emit).not.toHaveBeenCalled();
});

test("there is no way past it without a topic", async () => {
  current.mockResolvedValue(user);
  const { onboardingAction } = await import("./actions");
  await expect(onboardingAction(form({ level: "beginner" }))).rejects.toThrow(
    "redirect:/onboarding?missing=topic",
  );
  expect(createIfAbsent).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
  get.mockResolvedValue(null);
  expect(await page({ missing: "topic" })).toContain(
    "Pick at least one topic.",
  );
});

// ADR-0049: a hidden topic can't be added by a forged form (offeredTopics).
test("a topic that isn't offered is refused", async () => {
  current.mockResolvedValue(user);
  const { onboardingAction } = await import("./actions");
  await expect(
    onboardingAction(form({ topic: "software-design", level: "beginner" })),
  ).rejects.toThrow("redirect:/onboarding?missing=topic-unavailable");
  expect(createIfAbsent).not.toHaveBeenCalled();
  // The topic step opens, saying why.
  get.mockResolvedValue(null);
  const shown = steps(await page({ missing: "topic-unavailable" })).filter(
    (step) => step.shown,
  );
  expect(shown[0]?.html).toContain('name="topic"');
  expect(shown[0]?.html).toContain("That topic isn&#x27;t available yet.");
});

// LOAD-5: the queue being down must not lose the onboarding or its event; the starter
// feed shows meanwhile and the hourly pass computes the user's feed.
test("a failed recompute enqueue is logged, and onboarding still completes", async () => {
  current.mockResolvedValue(user);
  enqueue.mockRejectedValueOnce(new Error("valkey down"));
  const lines: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    lines.push(String(chunk));
    return true;
  });
  const { onboardingAction } = await import("./actions");
  await expect(
    onboardingAction(form({ topic: "databases", level: "beginner" })),
  ).rejects.toThrow(/^redirect:\/$/);
  expect(emit).toHaveBeenCalledWith(
    "onboarding_completed",
    {},
    expect.objectContaining({ userId: "g1" }),
  );
  expect(lines.join("")).toContain("feed: first recompute not queued");
  vi.restoreAllMocks();
});

// ADR-0015: goals first; every goal is live now (the book goal with W11, the stack goal
// with GitHub, P2-W12-S04).
test("onboarding asks for goals first, all of them live", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  const html = await page();
  expect(html.indexOf('name="goal"')).toBeLessThan(
    html.indexOf('name="topic"'),
  );
  expect(html.match(/name="goal"/g)).toHaveLength(4);
  expect(html).not.toMatch(/<input[^>]*name="goal"[^>]*disabled=""/);
  expect(html).not.toContain("Coming soon");
});

// Owner, 2026-12-04: onboarding always ends on home, whatever the goals; the book and
// GitHub steps (Q-P2-36, P2-W12-S04) are offered from Explore, Paths and Profile instead.
test("onboarding goes home for every goal, with no book or GitHub detour", async () => {
  const account: Actor = { ...user, userId: "a1" };
  current.mockResolvedValue(account);
  const { onboardingAction } = await import("./actions");
  for (const goal of [
    ["finish-that-book", "stay-sharp"],
    "stack-i-use",
    ["finish-that-book", "stack-i-use"],
  ]) {
    await expect(
      onboardingAction(form({ goal, topic: "backend", level: "beginner" })),
    ).rejects.toThrow(/^redirect:\/$/);
  }
  // The first feed is still queued.
  expect(enqueue).toHaveBeenCalledWith(
    "recompute_feed",
    { user_id: "a1" },
    expect.anything(),
  );
});

// Owner, 2026-12-04: with the GitHub App set up, connecting GitHub is its own step after
// the account and before the goals; it can be skipped, and GitHub's answer comes back.
test("with GitHub set up, it is asked first and skippable, then the three steps", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  githubApp.mockReturnValue({});
  const html = await page();
  const all = steps(html);
  expect(all).toHaveLength(4);
  expect(all.map((step) => step.shown)).toEqual([true, false, false, false]);
  expect(all[0]?.html).toContain('href="/api/github/connect?from=onboarding"');
  // Pointing at it lights the step and the page (the `connecting` variant).
  expect(all[0]?.html).toMatch(/<a[^>]*data-connect=""[^>]*>/);
  expect(all[0]?.html).not.toContain("<input");
  expect(all[1]?.html).toContain('name="goal"');
  // Skippable: nothing to pick, and the button isn't held back.
  expect(html).toMatch(/<button[^>]*>Skip for now/);
  expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Skip for now/);
  // A refusal still opens its own step.
  const shown = steps(await page({ missing: "topic" })).filter((s) => s.shown);
  expect(shown[0]?.html).toContain('name="topic"');
});

test("connected, the step says who; a failed connect says so; without the App, no step", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  githubApp.mockReturnValue({});
  githubGet.mockResolvedValue({
    login: "octo",
    connectedAt: new Date(),
    installations: [],
    syncedMinutesAgo: null,
    repositories: [],
  });
  githubGet.mockResolvedValueOnce({
    login: "octo",
    connectedAt: new Date(),
    installations: [
      {
        installationId: "11",
        accountLogin: "octo",
        accountType: "User",
      },
    ],
    syncedMinutesAgo: null,
    repositories: [],
  });
  const connected = await page({ saved: "github" });
  expect(connected).toContain("@octo");
  expect(connected).not.toContain("Skip for now");
  // Connected with nothing installed: asked to choose repositories, not told it's reading.
  githubGet.mockResolvedValue({
    login: "octo",
    connectedAt: new Date(),
    installations: [],
    syncedMinutesAgo: null,
    repositories: [],
  });
  const none = await page({ github: "none" });
  expect(none).not.toContain("Reading your repositories");
  expect(none).toContain('href="/api/github/connect?from=onboarding"');
  expect(none).toContain("Choose repositories");
  githubGet.mockResolvedValue(null);
  expect(await page({ github: "failed" })).toMatch(
    /role="alert"[^>]*>GitHub didn&#x27;t connect/,
  );
  githubApp.mockReturnValue(null);
  expect(steps(await page())).toHaveLength(3);
});
