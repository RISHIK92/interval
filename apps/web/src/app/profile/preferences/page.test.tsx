import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type {
  Actor,
  Feedback,
  Preferences,
  Usernames,
} from "../../../server/ports";

// Profile's Preferences tab (owner, 2026-12-03; §5A, PER-1, Q-P1-36, P1-W4-S08): the
// choices, what was inferred, and the hidden sources.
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
const usernameGet = vi.fn<Usernames["get"]>(() =>
  Promise.resolve({ username: "ada", searchable: true }),
);
vi.mock("../../../server/container", () => ({
  usernames: () => ({ get: usernameGet }),
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
  feedback: () => ({ hiddenSources, inferred }),
  feedReader: () => ({ topicsWithReading: () => Promise.resolve([]) }),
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
const preferences = {
  goals: ["system-design-interviews" as const],
  topics: ["databases" as const],
  level: "advanced" as const,
  firstName: "Ada",
  name: "Ada",
};

afterEach(() => {
  vi.clearAllMocks();
});

async function page(query: Record<string, string> = {}): Promise<string> {
  const { default: PreferencesPage } = await import("./page");
  return renderToStaticMarkup(
    await PreferencesPage({ searchParams: Promise.resolve(query) }),
  );
}

test("no session goes to /join, a guest to /sign-up, not onboarded to /onboarding, no username to choose one", async () => {
  current.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/join");
  current.mockResolvedValue(guest);
  await expect(page()).rejects.toThrow("redirect:/sign-up");
  current.mockResolvedValue(user);
  get.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/onboarding");
  get.mockResolvedValue(preferences);
  usernameGet.mockResolvedValueOnce(null);
  await expect(page()).rejects.toThrow(
    "redirect:/username?next=%2Fprofile%2Fpreferences",
  );
});

test("the header and the tabs, Preferences marked", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  expect(html).toMatch(/<h1[^>]*>Ada<\/h1>/);
  expect(html).toContain("@ada · Advanced · 1 topic");
  expect(html).toMatch(
    /<a(?=[^>]*href="\/profile\/preferences")(?=[^>]*aria-current="page")[^>]*>Preferences<\/a>/,
  );
  // Only Progress offers "Edit goals and topics".
  expect(html).not.toContain("Edit goals and topics");
});

// PER-1: a plain form, filled in with the saved choices, that saves without JavaScript.
test("the choices form is filled in with the user's choices", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page();
  const checked = (name: string, value: string) =>
    (html.match(/<input[^>]*>/g) ?? []).some(
      (tag) =>
        tag.includes(`name="${name}"`) &&
        tag.includes(`value="${value}"`) &&
        tag.includes("checked"),
    );
  expect(checked("goal", "system-design-interviews")).toBe(true); // ADR-0015
  expect(checked("goal", "stay-sharp")).toBe(false);
  expect(checked("topic", "databases")).toBe(true);
  expect(checked("topic", "backend")).toBe(false);
  expect(checked("level", "advanced")).toBe(true);
  expect(checked("level", "beginner")).toBe(false);
  expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*name="goal"/);
  expect(html).toMatch(/<input[^>]*type="radio"[^>]*name="level"/);
  expect(html).toContain("What should your breaks add up to?");
  expect(html).toMatch(/<form id="choices"[^>]*>[^]*?Save choices<\/button>/);
  // ADR-0058: no break length to choose.
  expect(html).not.toContain('name="breakLength"');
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

test("inferred interests and hidden sources are listed with their actions", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const html = await page({ saved: "reset" });
  expect(html).toContain("Example Engineering");
  expect(html).toContain('name="sourceId" value="7"');
  expect(html).toContain("Show again");
  expect(html).toContain("Raft in practice");
  expect(html).toContain("Yet another ORM");
  expect(html).toContain("Write-ahead log");
  expect(html).toMatch(/<button[^>]*>Reset inferred interests<\/button>/);
  expect(html).toContain("Inferred interests reset.");
});

// The wireframe: "Inferred interests show a count to review"; nothing to reset, no Reset.
test("the inferred heading counts what there is to review", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const heading = (html: string) =>
    /<h2[^>]*>Inferred from your feedback(.*?)<\/h2>/.exec(html)?.[1] ?? "";
  expect(heading(await page())).toMatch(/>3<span[^>]*> to review<\/span>/);
  inferred.mockResolvedValueOnce({ more: [], less: [], avoidedConcepts: [] });
  hiddenSources.mockResolvedValueOnce([]);
  const none = await page();
  expect(heading(none)).toMatch(/>0<span[^>]*> to review<\/span>/);
  expect(none).toMatch(/<button[^>]*disabled=""[^>]*>Reset inferred interests/);
  expect(none).toContain("Nothing yet");
  expect(none).toContain("No topics pushed down");
  expect(none).toContain("No hidden sources.");
});

// The query string picks a fixed message; it is never shown itself.
test("notices come from fixed text, never from the query string", async () => {
  current.mockResolvedValue(user);
  get.mockResolvedValue(preferences);
  const odd = await page({ saved: "<b>x</b>", missing: "constructor" });
  expect(odd).not.toContain('role="status"');
  expect(odd).not.toContain('role="alert"');
  expect(odd).not.toContain("&lt;b&gt;x");
  expect(await page({ missing: "topic" })).toMatch(
    /<p role="alert"[^>]*>Pick at least one topic\.<\/p>/,
  );
  expect(await page({ saved: "choices" })).toMatch(
    /<p role="status"[^>]*>Your choices are saved\. Your feed updates in a moment\.<\/p>/,
  );
  expect(await page({ saved: "unhidden" })).toContain(
    "Source shown again. Your feed updates in a moment.",
  );
});
