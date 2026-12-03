import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type {
  Actor,
  HistoryItem,
  Library,
  Listening,
  NoteEntry,
  Notes,
  Preferences,
  Quizzes,
  SavedItem,
} from "../../server/ports";

// §4.1, §5I, C-06, Q-P1-19, P1-W5-S05: what you saved and what you read. ADR-0058: an
// article's state is all it says of how far. Owner, 2026-12-03: a header of counts, the
// review queue as a banner when concepts are due, then one tab at a time.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const get = vi.fn<(userId: string) => Promise<Preferences | null>>(() =>
  Promise.resolve({
    goals: ["system-design-interviews"],
    topics: ["backend"],
    level: "beginner",
    firstName: null,
  }),
);
const saves = vi.fn<Library["saves"]>(() => Promise.resolve([]));
const history = vi.fn<Library["history"]>(() => Promise.resolve([]));
const list = vi.fn<Notes["list"]>(() => Promise.resolve([]));
const dueReviews = vi.fn<Quizzes["dueReviews"]>(() => Promise.resolve([]));
const queue = vi.fn<Listening["queue"]>(() =>
  Promise.resolve({ queue: [], upNext: null }),
);
vi.mock("../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
  library: () => ({ saves, history }),
  notes: () => ({ list }),
  quizzes: () => ({ dueReviews }),
  listening: () => ({ queue }),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const user: Actor = { userId: "g1", isGuest: false, betaGroup: "student" };

// Back to each port's default (empty) answer: some tests set one for several pages.
afterEach(() => {
  vi.resetAllMocks();
});

async function page(
  params: Record<string, string | string[]> = {},
): Promise<string> {
  const { default: LibraryPage } = await import("./page");
  return renderToStaticMarkup(
    await LibraryPage({ searchParams: Promise.resolve(params) }),
  );
}

// Unread, opens in the browser: the fields a test doesn't care about.
const fresh = {
  state: "unread" as const,
  frameable: false,
  linkBroken: false,
};
const saved = (over: Partial<SavedItem> & { itemId: string }): SavedItem => ({
  ...fresh,
  articleTitle: "Raft in practice",
  sourceName: "Example Engineering",
  savedAt: new Date(),
  minutes: null,
  ...over,
});
const read = (
  over: Partial<HistoryItem> & { itemId: string },
): HistoryItem => ({
  ...fresh,
  articleTitle: "Consensus in practice",
  sourceName: "Other Blog",
  lastReadAt: new Date(),
  ...over,
});
const note: NoteEntry = {
  noteId: "42",
  itemId: "70",
  articleTitle: "Consensus in practice",
  sourceName: "Example Engineering",
  body: "Terms are epochs",
  frameable: true,
  linkBroken: false,
  updatedAt: new Date(),
};

// The words a reader sees, whatever elements carry them.
const text = (html: string) => html.replace(/<[^>]+>/g, "");
// The open tab's panel: everything after the tabs.
const panel = (html: string) =>
  html.slice(html.indexOf('aria-label="Library sections"'));

test("empty states say so, each on its own tab", async () => {
  current.mockResolvedValue(user);
  const html = await page();
  expect(text(html)).toContain("Nothing saved yet.");
  expect(saves).toHaveBeenCalledWith("g1", 50);
  expect(history).toHaveBeenCalledWith("g1", 50);
  const done = await page({ tab: "history" });
  expect(text(done)).toContain("Nothing here yet.");
  // "History", not "Finished" (owner, 2026-10-26).
  expect(done).toMatch(/<h2[^>]*>History<\/h2>/);
  expect(done).not.toMatch(/<h2[^>]*>Finished<\/h2>/);
  expect(done).not.toContain("Nothing saved yet.");
});

// Owner, 2026-12-03: the tabs are links, so they work without script; the open one is
// marked, and anything else in ?tab= is Saved.
test("the tabs link to each other and mark the open one", async () => {
  current.mockResolvedValue(user);
  const tabs = (html: string) =>
    [
      ...(
        /<nav aria-label="Library sections".*?<\/nav>/.exec(html)?.[0] ?? ""
      ).matchAll(/<a([^>]*)href="([^"]*)">(\w+)<\/a>/g),
    ].map(([, attributes = "", href, name]) => ({
      href,
      name,
      current: attributes.includes('aria-current="page"'),
    }));
  expect(tabs(await page({ tab: "notes" }))).toEqual([
    { href: "/library", name: "Saved", current: false },
    { href: "/library?tab=notes", name: "Notes", current: true },
    { href: "/library?tab=audio", name: "Audio", current: false },
    { href: "/library?tab=history", name: "History", current: false },
  ]);
  // An unknown tab, or several, is Saved.
  for (const tab of ["nope", ["notes", "history"]]) {
    const html = await page({ tab });
    expect(tabs(html)[0]?.current).toBe(true);
    expect(html).toContain('<section id="saved"');
  }
});

// The link follows the article's state (ADR-0058): Open article when unread, Continue
// reading when opened, Read again when completed; in Interval's reader when the page
// can be framed, else the browser.
test("saves link by state, in the browser when the page can't be framed", async () => {
  current.mockResolvedValue(user);
  saves.mockResolvedValueOnce([
    saved({ itemId: "7", minutes: 12 }),
    saved({
      itemId: "10",
      articleTitle: "Paxos made plain",
      state: "continue_reading",
    }),
  ]);
  const html = await page();
  const words = text(html);
  expect(words).toContain("Raft in practice");
  expect(words).toContain("Example Engineering · 12 min");
  // Unread, not framable: the article in a new tab.
  expect(html).toMatch(
    /<a href="\/out\?item=7&amp;from=library&amp;target=original" data-item="7" target="_blank" rel="noopener noreferrer" aria-label="Open article: Raft in practice"[^>]*>Open article<\/a>/,
  );
  // Opened, not framable: the article again, in a new tab, marked so coming back to
  // this tab asks, as on Home (owner, 2026-10-26).
  expect(html).toMatch(
    /<a href="\/out\?item=10&amp;from=library&amp;target=original" data-item="10" target="_blank"[^>]*>Continue reading<\/a>/,
  );
  expect(html).not.toMatch(/<p[^>]*>Completed<\/p>/);
  expect(text(html)).not.toContain("sections");
  expect(html).toMatch(/<input[^>]*name="itemId"[^>]*value="7"/);
  expect(html).toContain('aria-label="Unsave Raft in practice"');
  expect(html).toContain("Unsave");
  expect(html).not.toContain("Open original website");
});

test("history links by state, in the reader when the page allows", async () => {
  current.mockResolvedValue(user);
  history.mockResolvedValueOnce([
    read({ itemId: "8", state: "completed", frameable: true }),
    read({
      itemId: "9",
      articleTitle: "Half read",
      state: "continue_reading",
      frameable: true,
    }),
  ]);
  const html = await page({ tab: "history" });
  expect(text(html)).toContain("Other Blog");
  // Completed, framable: in the reader, this tab, marked for Back.
  expect(html).toMatch(
    /<a href="\/read\/8\?from=library&amp;tab=history" data-read-item="8" aria-label="Read again: Consensus in practice"[^>]*>Read again<\/a>/,
  );
  expect(html).toMatch(
    /<a href="\/read\/9\?from=library&amp;tab=history" data-read-item="9"[^>]*>Continue reading<\/a>/,
  );
  expect(html.match(/<p[^>]*>Completed<\/p>/g)).toHaveLength(1);
  // History is a record: nothing to unsave there.
  expect(html).not.toContain("Unsave");
});

// Closing a reader opened here comes back asking (owner, 2026-10-26).
test("ask= opens the finish prompt, which comes back to the Library", async () => {
  current.mockResolvedValue(user);
  const html = await page({ ask: "9" });
  expect(html).toContain('name="back" value="/library"');
  expect(html).toMatch(/name="itemId" value="9"/);
  expect(html).not.toContain("momentId");
  expect(await page({ ask: "nope" })).not.toMatch(/name="itemId" value=/);
});

test("an item whose link broke stays, marked, with no link to follow", async () => {
  current.mockResolvedValue(user);
  saves.mockResolvedValue([
    saved({ itemId: "7", articleTitle: "Gone post", linkBroken: true }),
  ]);
  history.mockResolvedValue([
    read({
      itemId: "8",
      articleTitle: "Gone too",
      state: "completed",
      linkBroken: true,
    }),
  ]);
  for (const tab of ["saved", "history"]) {
    const html = await page({ tab });
    expect(text(html)).toContain(tab === "saved" ? "Gone post" : "Gone too");
    expect(html.match(/Link broken/g)).toHaveLength(1);
    expect(html).not.toContain("item=7");
    expect(html).not.toContain("item=8");
    expect(html).not.toContain("/read/");
  }
  expect(await page()).toContain("Unsave"); // it can still be removed
});

// Owner, 2026-12-03: the header counts what's kept: "N saved · N notes · N audio". Only
// the newest 50 are read, so a full page is "at least".
test("the header counts saves, notes and audio", async () => {
  current.mockResolvedValue(user);
  saves.mockResolvedValueOnce([saved({ itemId: "7" })]);
  list.mockResolvedValueOnce([note, { ...note, noteId: "43" }]);
  expect(text(await page())).toContain("1 saved · 2 notes · 0 audio");
  saves.mockResolvedValueOnce(
    Array.from({ length: 50 }, (_, i) => saved({ itemId: String(i + 1) })),
  );
  list.mockResolvedValueOnce([note]);
  expect(text(await page())).toContain("50+ saved · 1 note · 0 audio");
});

// P4-W23-S01 (§5I): the audio queue, counted in the header and listed with its controls
// on its tab.
test("the Audio tab lists each queued explainer with Play and Remove", async () => {
  current.mockResolvedValue(user);
  const raft = {
    explainerId: "7",
    conceptId: "3",
    concept: "Raft",
    src: "/media/explainers/3/7/r/index.m3u8",
    durationSeconds: 95,
    positionSeconds: 30,
    sources: [],
    captions: [],
    scene: null,
  };
  queue.mockResolvedValue({ queue: [raft], upNext: null });
  expect(text(await page())).toContain("0 saved · 0 notes · 1 audio");
  const html = await page({ tab: "audio" });
  expect(html).toContain('id="audio-queue"');
  expect(text(html)).toContain("RaftAI explainer · 1:35 · at 0:30");
  expect(html).toContain('aria-label="Play Raft"');
  expect(html).toContain('aria-label="Remove Raft"');
  // Nothing to search in a queue.
  expect(html).not.toContain('type="search"');
});

test("an empty audio queue says where it fills from", async () => {
  current.mockResolvedValue(user);
  const html = await page({ tab: "audio" });
  expect(text(html)).toContain("Nothing queued. Listen in the reader");
});

// Old links into the Library's sections land on their tab (owner, 2026-12-03).
test("each tab's panel keeps the id old links pointed at", async () => {
  current.mockResolvedValue(user);
  const id = /<section id="([a-z-]+)"/;
  expect(id.exec(panel(await page({ tab: "history" })))?.[1]).toBe("history");
  expect(id.exec(panel(await page({ tab: "audio" })))?.[1]).toBe("audio-queue");
  expect(id.exec(panel(await page({ tab: "notes" })))?.[1]).toBe("notes");
  expect(id.exec(panel(await page()))?.[1]).toBe("saved");
});

test("the Library tab is marked current", async () => {
  current.mockResolvedValue(user);
  const html = await page();
  expect(html).toMatch(
    /<a aria-current="page"[^>]*href="\/library">.*?Library<\/a>/,
  );
  expect(html).toMatch(/href="\/">.*?Home<\/a>/);
  // ADR-0064: phones reach the Library from Profile, and go back the same way.
  expect(html).toMatch(/<a[^>]*href="\/profile"[^>]*>Profile<\/a>/);
});

test("no session goes to /join; a guest to /sign-up; not onboarded to /onboarding", async () => {
  current.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/join");
  current.mockResolvedValue({ ...user, isGuest: true });
  await expect(page()).rejects.toThrow("redirect:/sign-up");
  current.mockResolvedValue(user);
  get.mockResolvedValueOnce(null);
  await expect(page()).rejects.toThrow("redirect:/onboarding");
});

// P2-W7-S04 (§5I, Q-P2-01): the Notes tab, each note back to its article.
test("Notes lists each note with its article and an edit by its id", async () => {
  current.mockResolvedValue(user);
  list.mockResolvedValue([note, { ...note, noteId: "43", body: "Older" }]);
  const html = await page({ tab: "notes" });
  const notes = panel(html);
  expect(text(notes)).toContain("Consensus in practice");
  expect(text(notes)).toContain("Example Engineering");
  expect(text(notes)).toContain("Terms are epochs");
  expect(text(notes)).toContain("Older");
  // The reader comes back to this tab (owner, 2026-12-03).
  expect(
    notes.match(/href="\/read\/70\?from=library&amp;tab=notes"/g),
  ).toHaveLength(2);
  expect(notes).toMatch(/<input[^>]*name="noteId"[^>]*value="43"/);
  expect(notes).toMatch(/<button[^>]*value="delete"/);
  // An edit comes back to this tab.
  expect(notes).toContain('name="back" value="/library?tab=notes"');
  expect(text(html)).toContain("0 saved · 2 notes · 0 audio");
});

test("no notes yet says how to start", async () => {
  current.mockResolvedValue(user);
  expect(text(await page({ tab: "notes" }))).toContain(
    "No notes yet. Add one from the note icon while you read.",
  );
});

test("note links follow the page: the browser when it can't be framed, or Link broken", async () => {
  current.mockResolvedValue(user);
  const unframed = { ...note, frameable: false };
  list.mockResolvedValueOnce([
    unframed,
    { ...unframed, noteId: "43" },
    { ...unframed, noteId: "44", linkBroken: true },
  ]);
  const notes = panel(await page({ tab: "notes" }));
  expect(notes).toContain(
    'href="/out?item=70&amp;from=library&amp;target=original"',
  );
  expect(text(notes)).toContain("Link broken");
  // Each row's controls are named by what the note is on (screen readers).
  expect(notes).toContain('aria-label="Open article: Consensus in practice"');
  expect(notes).toContain('aria-label="Note on Consensus in practice"');
});

// P2-W9-S05 (Q-P2-17, wireframe 08); owner, 2026-12-03: the review queue is a banner
// above the tabs, on every tab, when concepts are due.
test("the review banner comes before the tabs, with the count, the concepts and a time", async () => {
  current.mockResolvedValue(user);
  dueReviews.mockResolvedValue([
    { conceptId: "1", name: "Raft", daysSince: 2 },
    { conceptId: "2", name: "Quorum", daysSince: 3 },
    { conceptId: "3", name: "Write-ahead log", daysSince: 4 },
    { conceptId: "4", name: "MVCC", daysSince: 5 },
  ]);
  for (const tab of ["saved", "history"]) {
    const html = await page({ tab });
    expect(dueReviews).toHaveBeenCalledWith("g1");
    expect(html).toContain('id="review-queue"');
    const words = text(html);
    expect(words).toContain("◆ 4 concepts due · about 2 min");
    expect(words.indexOf("concepts due")).toBeLessThan(
      words.indexOf("Saved", words.indexOf("concepts due")),
    );
    expect(html.indexOf('id="review-queue"')).toBeLessThan(
      html.indexOf('aria-label="Library sections"'),
    );
    expect(words).toMatch(/Raft[^]*Quorum[^]*Write-ahead log[^]*MVCC/);
    expect(html).toMatch(/<form[^>]*>(?:(?!<\/form>)[^])*Start review/);
  }
});

test("one concept due reads in the singular", async () => {
  current.mockResolvedValue(user);
  dueReviews.mockResolvedValueOnce([
    { conceptId: "1", name: "Raft", daysSince: 2 },
  ]);
  expect(text(await page())).toContain("◆ 1 concept due · about 1 min");
});

test("with nothing due there is no banner and no review", async () => {
  current.mockResolvedValue(user);
  const html = await page();
  expect(html).not.toContain('id="review-queue"');
  expect(text(html)).not.toContain("Start review");
});

// Owner, 2026-12-03: ?q= searches the open tab, as a plain GET form: Saved and History
// by title or source, Notes by the note or its article's title.
test("q narrows the open tab and keeps the header's counts whole", async () => {
  current.mockResolvedValue(user);
  saves.mockResolvedValue([
    saved({ itemId: "7" }),
    saved({ itemId: "8", articleTitle: "B-trees", sourceName: "Other Blog" }),
  ]);
  const html = await page({ q: "other blog" });
  expect(text(html)).toContain("B-trees");
  expect(text(html)).not.toContain("Raft in practice");
  expect(text(html)).toContain("2 saved · 0 notes · 0 audio");
  // The box keeps the search, and the form stays on its tab.
  const form = /<form role="search"[^>]*>(?:(?!<\/form>)[^])*<\/form>/.exec(
    html,
  )?.[0];
  expect(form).toMatch(/^<form[^>]*action="\/library" method="get">/);
  expect(form).toContain('<input type="hidden" name="tab" value="saved"/>');
  expect(form).toMatch(/<input type="search"[^>]*name="q" value="other blog"/);
});

test("q searches notes by their text or their article's title, and history", async () => {
  current.mockResolvedValue(user);
  list.mockResolvedValue([
    note,
    { ...note, noteId: "43", articleTitle: "Leases", body: "Fencing tokens" },
  ]);
  history.mockResolvedValue([read({ itemId: "9", articleTitle: "Half read" })]);
  const byBody = text(panel(await page({ tab: "notes", q: "EPOCHS" })));
  expect(byBody).toContain("Terms are epochs");
  expect(byBody).not.toContain("Fencing tokens");
  const byTitle = text(panel(await page({ tab: "notes", q: "leases" })));
  expect(byTitle).toContain("Fencing tokens");
  expect(byTitle).not.toContain("Terms are epochs");
  expect(text(await page({ tab: "history", q: "half" }))).toContain(
    "Half read",
  );
});

test("a search that finds nothing says so and offers to clear it", async () => {
  current.mockResolvedValue(user);
  saves.mockResolvedValueOnce([saved({ itemId: "7" })]);
  const html = await page({ q: "zebra" });
  expect(text(html)).toContain("Nothing matches “zebra”.");
  expect(text(html)).not.toContain("Nothing saved yet.");
  expect(html).toMatch(/<a[^>]*href="\/library"[^>]*>Clear search<\/a>/);
});

// Owner, 2026-12-03: what's done on a tab comes back to it, search and all: the reader
// (through its link), a note's edit, an unsave and the finish prompt.
test("the reader, notes, unsave and the prompt come back to the tab and search", async () => {
  current.mockResolvedValue(user);
  saves.mockResolvedValue([saved({ itemId: "7", frameable: true })]);
  list.mockResolvedValue([note]);
  history.mockResolvedValue([read({ itemId: "9", frameable: true })]);
  const savedTab = await page({ q: "raft in" });
  expect(savedTab).toContain('href="/read/7?from=library&amp;q=raft+in"');
  expect(savedTab).toMatch(
    /<form[^>]*>(?:(?!<\/form>)[^])*name="back" value="\/library\?q=raft\+in"(?:(?!<\/form>)[^])*Unsave/,
  );
  const notesTab = await page({ tab: "notes", q: "epochs" });
  expect(notesTab).toContain(
    'name="back" value="/library?tab=notes&amp;q=epochs"',
  );
  expect(notesTab).toContain(
    'href="/read/70?from=library&amp;tab=notes&amp;q=epochs"',
  );
  // Closing a reader opened from History asks there.
  const asked = await page({ tab: "history", ask: "9" });
  expect(asked).toContain('name="back" value="/library?tab=history"');
  expect(asked).toMatch(/name="itemId" value="9"/);
});
