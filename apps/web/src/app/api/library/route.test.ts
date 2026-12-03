import { FeedSetup, LibraryResponse } from "@interval/api-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  Actor,
  Library,
  Listening,
  NoteEntry,
  Notes,
  Preferences,
  Quizzes,
} from "../../../server/ports";

// Owner, 2026-12-03: the app's Library, read as the web's /library reads it.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const prefs = vi.fn<(userId: string) => Promise<Preferences | null>>();
const saves = vi.fn<Library["saves"]>();
const history = vi.fn<Library["history"]>();
const list = vi.fn<Notes["list"]>();
const dueReviews = vi.fn<Quizzes["dueReviews"]>();
const queue = vi.fn<Listening["queue"]>();
vi.mock("../../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get: prefs }),
  library: () => ({ saves, history }),
  notes: () => ({ list }),
  quizzes: () => ({ dueReviews }),
  listening: () => ({ queue }),
}));

const account: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
const progress = { frameable: true, linkBroken: false };
const note: NoteEntry = {
  noteId: "42",
  itemId: "70",
  articleTitle: "Consensus in practice",
  sourceName: "Example Engineering",
  body: "Terms are epochs",
  updatedAt: new Date("2026-12-02T08:00:00Z"),
  ...progress,
};

beforeEach(() => {
  current.mockResolvedValue(account);
  prefs.mockResolvedValue({
    goals: ["system-design-interviews"],
    topics: ["distributed-systems"],
    level: "intermediate",
  });
  saves.mockResolvedValue([
    {
      itemId: "7",
      articleTitle: "Raft in practice",
      sourceName: "Example Engineering",
      savedAt: new Date("2026-12-01T00:00:00Z"),
      minutes: 12,
      state: "continue_reading",
      ...progress,
    },
    {
      itemId: "8",
      articleTitle: "B-trees",
      sourceName: "Other Blog",
      savedAt: new Date("2026-11-30T00:00:00Z"),
      minutes: null,
      state: "unread",
      ...progress,
      linkBroken: true,
    },
  ]);
  history.mockResolvedValue([
    {
      itemId: "9",
      articleTitle: "Paxos made plain",
      sourceName: "Other Blog",
      lastReadAt: new Date("2026-12-03T09:30:00Z"),
      state: "completed",
      ...progress,
    },
  ]);
  list.mockResolvedValue([
    note,
    {
      ...note,
      noteId: "43",
      itemId: "71",
      articleTitle: "Leases",
      body: "On leases",
    },
  ]);
  dueReviews.mockResolvedValue([
    { conceptId: "1", name: "Raft", daysSince: 2 },
    { conceptId: "2", name: "Quorum", daysSince: 3 },
    { conceptId: "3", name: "MVCC", daysSince: null },
    { conceptId: "4", name: "Gossip", daysSince: 1 },
  ]);
  queue.mockResolvedValue({ queue: [], upNext: null });
});
afterEach(() => {
  vi.clearAllMocks();
});

const get = async (search = "") => {
  const { GET } = await import("./route");
  return GET(
    new Request(`http://localhost:3100/api/library${search}`, {
      headers: { "expo-origin": "interval://" },
    }),
  );
};
const body = async (search = "") => {
  const response = await get(search);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return LibraryResponse.parse(await response.json());
};

test("Saved is the default tab: counts, the review time and the saves", async () => {
  expect(await body()).toEqual({
    counts: { saved: 2, notes: 2, audio: 0, due: 4 },
    // Four concepts at about 20 seconds each (wireframe 08).
    reviewMinutes: 2,
    items: [
      {
        kind: "saved",
        itemId: "7",
        title: "Raft in practice",
        sourceName: "Example Engineering",
        minutes: 12,
        state: "continue_reading",
        linkBroken: false,
      },
      {
        kind: "saved",
        itemId: "8",
        title: "B-trees",
        sourceName: "Other Blog",
        minutes: null,
        state: "unread",
        // The weekly check found it gone (P1-W6-S03): listed, with no link.
        linkBroken: true,
      },
    ],
  });
  expect(saves).toHaveBeenCalledWith("u1", 50);
  expect(await body("?tab=saved")).toEqual(await body());
});

test("Notes and History list their own rows", async () => {
  const notes = await body("?tab=notes");
  expect(notes.items).toEqual([
    {
      kind: "note",
      noteId: "42",
      itemId: "70",
      title: "Consensus in practice",
      sourceName: "Example Engineering",
      note: "Terms are epochs",
      updatedAt: "2026-12-02T08:00:00.000Z",
      linkBroken: false,
    },
    expect.objectContaining({ kind: "note", noteId: "43", note: "On leases" }),
  ]);
  expect((await body("?tab=history")).items).toEqual([
    {
      kind: "history",
      itemId: "9",
      title: "Paxos made plain",
      sourceName: "Other Blog",
      openedAt: "2026-12-03T09:30:00.000Z",
      state: "completed",
      linkBroken: false,
    },
  ]);
});

test("q narrows the tab, ignoring case; the counts stay whole", async () => {
  const bySource = await body("?tab=saved&q=other%20BLOG");
  expect(bySource.items.map((i) => i.itemId)).toEqual(["8"]);
  expect(bySource.counts.saved).toBe(2);
  // Notes match the note's text or its article's title.
  expect(
    (await body("?tab=notes&q=epochs")).items.map((i) => i.itemId),
  ).toEqual(["70"]);
  expect(
    (await body("?tab=notes&q=leases")).items.map((i) => i.itemId),
  ).toEqual(["71"]);
  expect((await body("?tab=history&q=raft")).items).toEqual([]);
  expect((await body("?tab=history&q=%20%20")).items).toHaveLength(1);
});

// As the web's search box: a long search is cut, never refused.
test("a search past 200 characters is cut to them", async () => {
  saves.mockResolvedValueOnce([
    {
      itemId: "7",
      articleTitle: `${"x".repeat(200)} and more`,
      sourceName: "Example Engineering",
      savedAt: new Date(),
      minutes: null,
      state: "unread",
      ...progress,
    },
  ]);
  const answer = await body(`?q=${"x".repeat(200)}${"y".repeat(50)}`);
  expect(answer.items.map((i) => i.itemId)).toEqual(["7"]);
});

test("nothing due: no review time", async () => {
  dueReviews.mockResolvedValueOnce([]);
  const answer = await body();
  expect(answer.reviewMinutes).toBeNull();
  expect(answer.counts.due).toBe(0);
});

test("an unknown tab, or Audio (the app's own queue), is refused", async () => {
  expect((await get("?tab=audio")).status).toBe(400);
  expect((await get("?tab=finished")).status).toBe(400);
});

test("a guest or no session gets 401; not onboarded gets 409", async () => {
  current.mockResolvedValueOnce(null);
  const none = await get();
  expect(none.status).toBe(401);
  expect(none.headers.get("Cache-Control")).toBe("no-store");
  // ADR-0029: guests play, and only play.
  current.mockResolvedValueOnce({ ...account, isGuest: true });
  expect((await get()).status).toBe(401);
  prefs.mockResolvedValueOnce(null);
  const setup = await get();
  expect(setup.status).toBe(409);
  expect(setup.headers.get("Cache-Control")).toBe("no-store");
  expect(FeedSetup.parse(await setup.json())).toEqual({ setup: "onboarding" });
  expect(saves).not.toHaveBeenCalled();
});
