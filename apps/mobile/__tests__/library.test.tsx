import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { LIBRARY_LIMIT } from "@interval/api-client";
import { renderRouter } from "expo-router/testing-library";
import { AccessibilityInfo, Animated } from "react-native";
import { readLibrary } from "../lib/library";
import { listen } from "../lib/listen";

// Owner, 2026-12-03: Library as the web's: counts, what's due, then Saved, Notes, Audio
// and History, each with its search where it has one.
const SITE = "http://localhost:3100";
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
const counts = { saved: 2, notes: 1, audio: 0, due: 3 };
const saved = {
  counts,
  reviewMinutes: 1,
  items: [
    {
      kind: "saved",
      itemId: "5",
      title: "How Raft elects a leader",
      sourceName: "Example Weekly",
      minutes: 8,
      state: "continue_reading",
      linkBroken: false,
    },
    {
      kind: "saved",
      itemId: "6",
      title: "Write-ahead logs",
      sourceName: "DB Notes",
      minutes: null,
      state: "unread",
      linkBroken: false,
    },
  ],
};
const notes = {
  counts,
  reviewMinutes: 1,
  items: [
    {
      kind: "note",
      noteId: "90",
      itemId: "5",
      title: "How Raft elects a leader",
      sourceName: "Example Weekly",
      note: "Terms are logical clocks.",
      updatedAt: "2026-11-30T10:00:00.000Z",
      linkBroken: false,
    },
  ],
};
const history = {
  counts,
  reviewMinutes: 1,
  items: [
    {
      kind: "history",
      itemId: "7",
      title: "Gossip protocols",
      sourceName: "Example Weekly",
      openedAt: "2026-12-01T10:00:00.000Z",
      state: "completed",
      linkBroken: false,
    },
  ],
};
const none = { counts: { ...counts, due: 0 }, reviewMinutes: null, items: [] };

type Answer = () => Response;
// Each route (with its query) takes its next answer, the last one repeating; anything
// else is unavailable.
const serve = (routes: Record<string, Answer[]>) => {
  fetchMock.mockImplementation((url, init) => {
    const key = `${init.method ?? "GET"} ${url.slice(SITE.length)}`;
    const answers = routes[key];
    if (answers === undefined)
      return Promise.resolve(new Response(null, { status: 503 }));
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    return Promise.resolve(
      answer === undefined ? new Response(null, { status: 503 }) : answer(),
    );
  });
};
const asked = (key: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) =>
      `${init.method ?? "GET"} ${url.slice(SITE.length)}` === key,
  );

beforeEach(() => {
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  listen().reset();
});
afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe("the client", () => {
  test("readLibrary asks for a tab and its search, from the app", async () => {
    serve({
      "GET /api/library?tab=notes&q=raft+log": [() => Response.json(notes)],
    });
    expect(await readLibrary("notes", "raft log")).toEqual({
      status: "ok",
      value: notes,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `${SITE}/api/library?tab=notes&q=raft+log`,
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          "expo-origin": "interval://",
        }) as unknown,
      }),
    );
  });

  test("readLibrary: no search sends no q; a 409 is setup; a bad shape fails", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "GET /api/library?tab=history": [
        () => new Response(null, { status: 409 }),
        () => Response.json({ counts, items: "nope" }),
      ],
    });
    expect(await readLibrary("history", "")).toEqual({ status: "conflict" });
    expect(await readLibrary("history", "")).toEqual({ status: "failed" });
    expect(warn).toHaveBeenCalled();
  });
});

describe("the screen", () => {
  test("the header's counts, what's due and Saved's rows", async () => {
    serve({ "GET /api/library?tab=saved": [() => Response.json(saved)] });
    await renderRouter("./app", { initialUrl: "/library" });
    expect(
      await screen.findByLabelText("2 saved, 1 note, 0 audio"),
    ).toBeOnTheScreen();
    expect(screen.getByText("2 saved · 1 note · 0 audio")).toBeOnTheScreen();
    expect(
      screen.getByRole("header", { name: "3 concepts due, about 1 minute" }),
    ).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Saved" })).toBeSelected();
    expect(
      screen.getByRole("link", {
        name: "Open article: How Raft elects a leader",
      }),
    ).toBeOnTheScreen();
    expect(screen.getByText("Example Weekly · 8 min")).toBeOnTheScreen();
    expect(screen.getByText("Continue reading")).toBeOnTheScreen();
    // No minutes, no state: just the source.
    expect(screen.getByText("DB Notes")).toBeOnTheScreen();
    expect(screen.getByLabelText("Search saved")).toHaveProp("maxLength", 200);
    // The stack's header already names the screen.
    expect(screen.queryByRole("header", { name: "Library" })).toBeNull();
    // The state in words for a screen reader too, as the web's labels have it.
    expect(
      screen.getByRole("link", {
        name: "Open article: How Raft elects a leader",
      }),
    ).toHaveProp(
      "accessibilityHint",
      "Example Weekly · 8 min. Continue reading",
    );
    expect(
      screen.getByRole("link", { name: "Open article: Write-ahead logs" }),
    ).toHaveProp("accessibilityHint", "DB Notes");
  });

  test("a broken link keeps its row, with no link to follow", async () => {
    serve({
      "GET /api/library?tab=history": [
        () =>
          Response.json({
            ...history,
            items: [{ ...history.items[0], linkBroken: true }],
          }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/library?tab=history" });
    expect(await screen.findByText("Link broken")).toBeOnTheScreen();
    expect(screen.getByText("Gossip protocols")).toBeOnTheScreen();
    expect(screen.queryByRole("link")).toBeNull();
  });

  test("a count of 50 reads 50+: the server counts the newest 50", async () => {
    serve({
      "GET /api/library?tab=saved": [
        () =>
          Response.json({
            ...none,
            counts: { saved: 50, notes: 50, audio: 2, due: 0 },
          }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    expect(
      await screen.findByText("50+ saved · 50+ notes · 2 audio"),
    ).toBeOnTheScreen();
  });

  test("nothing due: no banner", async () => {
    serve({ "GET /api/library?tab=saved": [() => Response.json(none)] });
    await renderRouter("./app", { initialUrl: "/library" });
    await screen.findByText("Nothing saved yet");
    expect(screen.queryByRole("button", { name: "Start review" })).toBeNull();
  });

  test("an article opens in the reader", async () => {
    serve({ "GET /api/library?tab=saved": [() => Response.json(saved)] });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(
      await screen.findByRole("link", {
        name: "Open article: Write-ahead logs",
      }),
    );
    expect(screen).toHavePathname("/read/6");
  });

  test("Unsave sends the card control and takes the row away", async () => {
    serve({
      "GET /api/library?tab=saved": [() => Response.json(saved)],
      "POST /api/feed/control": [() => new Response(null, { status: 204 })],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(
      await screen.findByRole("button", {
        name: "Unsave How Raft elects a leader",
      }),
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("link", {
          name: "Open article: How Raft elects a leader",
        }),
      ).toBeNull();
    });
    expect(
      asked("POST /api/feed/control").map(
        ([, init]) => JSON.parse(init.body as string) as unknown,
      ),
    ).toEqual([{ itemId: "5", control: "unsave" }]);
    expect(screen.getByText("1 saved · 1 note · 0 audio")).toBeOnTheScreen();
  });

  test("an unsave at the limit keeps 50+: the count was of the newest 50", async () => {
    serve({
      "GET /api/library?tab=saved": [
        () =>
          Response.json({
            ...saved,
            counts: { ...counts, saved: LIBRARY_LIMIT },
          }),
      ],
      "POST /api/feed/control": [() => new Response(null, { status: 204 })],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Unsave Write-ahead logs" }),
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: "Open article: Write-ahead logs" }),
      ).toBeNull();
    });
    expect(screen.getByText("50+ saved · 1 note · 0 audio")).toBeOnTheScreen();
  });

  test("an unsave that fails keeps the row and says so", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    serve({
      "GET /api/library?tab=saved": [() => Response.json(saved)],
      "POST /api/feed/control": [() => new Response(null, { status: 500 })],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Unsave Write-ahead logs" }),
    );
    expect(
      await screen.findByText("Couldn't unsave it. Try again."),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole("link", { name: "Open article: Write-ahead logs" }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole("button", { name: "Unsave Write-ahead logs" }),
    ).toBeEnabled();
  });

  test("Notes: the note under its article, and its empty state", async () => {
    serve({
      "GET /api/library?tab=saved": [() => Response.json(saved)],
      "GET /api/library?tab=notes": [() => Response.json(notes)],
      "GET /api/library?tab=notes&q=paxos": [() => Response.json(none)],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(await screen.findByRole("tab", { name: "Notes" }));
    expect(
      await screen.findByText("Terms are logical clocks."),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole("link", {
        name: "Open article: How Raft elects a leader",
      }),
    ).toBeOnTheScreen();
    expect(screen.getByText(/^Example Weekly · Edited /)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Search notes"), "paxos");
    expect(
      await screen.findByLabelText("No matches. Nothing here matches “paxos”."),
    ).toBeOnTheScreen();
  });

  test("History: what was opened, with its state", async () => {
    serve({ "GET /api/library?tab=history": [() => Response.json(history)] });
    await renderRouter("./app", { initialUrl: "/library?tab=history" });
    expect(
      await screen.findByRole("link", {
        name: "Open article: Gossip protocols",
      }),
    ).toBeOnTheScreen();
    expect(screen.getByText(/^Example Weekly · Opened /)).toBeOnTheScreen();
    expect(screen.getByText("Completed")).toBeOnTheScreen();
    expect(
      screen.getByRole("link", { name: "Open article: Gossip protocols" }),
    ).toHaveProp(
      "accessibilityHint",
      expect.stringMatching(/^Example Weekly · Opened .+\. Completed$/),
    );
  });

  test.each([
    ["saved", "Nothing saved yet"],
    ["notes", "No notes yet"],
    ["history", "Nothing read yet"],
  ])("an empty %s tab says how to fill it", async (tab, title) => {
    serve({ [`GET /api/library?tab=${tab}`]: [() => Response.json(none)] });
    await renderRouter("./app", { initialUrl: `/library?tab=${tab}` });
    expect(await screen.findByText(title)).toBeOnTheScreen();
  });

  test("Audio: the player's queue, with no search box", async () => {
    serve({
      "GET /api/library?tab=saved": [() => Response.json(none)],
      "GET /api/listen": [() => Response.json({ queue: [], upNext: null })],
    });
    await renderRouter("./app", { initialUrl: "/library?tab=audio" });
    expect(await screen.findByText("Nothing queued")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Audio" })).toBeSelected();
    expect(screen.queryByLabelText(/^Search/)).toBeNull();
  });

  test("switching to Audio asks the library nothing and keeps the counts", async () => {
    serve({
      "GET /api/library?tab=saved": [() => Response.json(saved)],
      "GET /api/listen": [() => Response.json({ queue: [], upNext: null })],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await screen.findByText("2 saved · 1 note · 0 audio");
    await fireEvent.press(screen.getByRole("tab", { name: "Audio" }));
    expect(await screen.findByText("Nothing queued")).toBeOnTheScreen();
    expect(screen.getByText("2 saved · 1 note · 0 audio")).toBeOnTheScreen();
    expect(
      screen.getByRole("header", { name: "3 concepts due, about 1 minute" }),
    ).toBeOnTheScreen();
    expect(
      fetchMock.mock.calls.filter(([url]) => url.includes("/api/library")),
    ).toHaveLength(1);
  });

  test("a slow earlier search can't overwrite a later one", async () => {
    let late: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation((url) => {
      const path = url.slice(SITE.length);
      if (path === "/api/library?tab=saved&q=raft")
        return new Promise<Response>((resolve) => {
          late = resolve;
        });
      if (path === "/api/library?tab=saved&q=log")
        return Promise.resolve(
          Response.json({ ...saved, items: saved.items.slice(1) }),
        );
      if (path === "/api/library?tab=saved")
        return Promise.resolve(Response.json(saved));
      return Promise.resolve(new Response(null, { status: 503 }));
    });
    await renderRouter("./app", { initialUrl: "/library" });
    const box = await screen.findByLabelText("Search saved");
    await fireEvent.changeText(box, "raft");
    await waitFor(() => {
      expect(asked("GET /api/library?tab=saved&q=raft")).toHaveLength(1);
    });
    await fireEvent.changeText(box, "log");
    await waitFor(() => {
      expect(
        screen.queryByRole("link", {
          name: "Open article: How Raft elects a leader",
        }),
      ).toBeNull();
    });
    await act(async () => {
      late(Response.json({ ...saved, items: saved.items.slice(0, 1) }));
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
    expect(
      screen.getByRole("link", { name: "Open article: Write-ahead logs" }),
    ).toBeOnTheScreen();
    expect(
      screen.queryByRole("link", {
        name: "Open article: How Raft elects a leader",
      }),
    ).toBeNull();
  });

  test("Try again, then another tab: the tab's rows show, not a skeleton", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    let late: (response: Response) => void = () => undefined;
    let reads = 0;
    fetchMock.mockImplementation((url) => {
      const path = url.slice(SITE.length);
      if (path === "/api/library?tab=saved") {
        reads += 1;
        if (reads === 1)
          return Promise.resolve(new Response(null, { status: 500 }));
        return new Promise<Response>((resolve) => {
          late = resolve;
        });
      }
      if (path === "/api/library?tab=history")
        return Promise.resolve(Response.json(history));
      return Promise.resolve(new Response(null, { status: 503 }));
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Try again" }),
    );
    await fireEvent.press(screen.getByRole("tab", { name: "History" }));
    expect(
      await screen.findByRole("link", {
        name: "Open article: Gossip protocols",
      }),
    ).toBeOnTheScreen();
    await act(async () => {
      late(Response.json(saved));
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
    expect(
      screen.getByRole("link", { name: "Open article: Gossip protocols" }),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId("library-skeleton")).toBeNull();
  });

  test("the search waits for typing to settle, then asks once", async () => {
    serve({
      "GET /api/library?tab=saved": [() => Response.json(saved)],
      "GET /api/library?tab=saved&q=raft": [
        () => Response.json({ ...saved, items: saved.items.slice(0, 1) }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    const box = await screen.findByLabelText("Search saved");
    await fireEvent.changeText(box, "r");
    await fireEvent.changeText(box, "ra");
    await fireEvent.changeText(box, "raft ");
    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: "Open article: Write-ahead logs" }),
      ).toBeNull();
    });
    expect(asked("GET /api/library?tab=saved&q=raft")).toHaveLength(1);
    expect(asked("GET /api/library?tab=saved&q=r")).toHaveLength(0);
    expect(asked("GET /api/library?tab=saved&q=ra")).toHaveLength(0);
  });

  test("switching tabs clears the search", async () => {
    serve({
      "GET /api/library?tab=saved": [() => Response.json(saved)],
      "GET /api/library?tab=history": [() => Response.json(history)],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.changeText(
      await screen.findByLabelText("Search saved"),
      "raft",
    );
    await fireEvent.press(screen.getByRole("tab", { name: "History" }));
    expect(await screen.findByLabelText("Search history")).toHaveDisplayValue(
      "",
    );
  });

  test("Start review starts the review session and opens its quiz", async () => {
    serve({
      "GET /api/library?tab=saved": [() => Response.json(saved)],
      "POST /api/quiz": [
        () => Response.json({ attemptId: "40" }, { status: 201 }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Start review" }),
    );
    await waitFor(() => {
      expect(screen).toHavePathname("/quiz/40");
    });
    expect(
      asked("POST /api/quiz").map(
        ([, init]) => JSON.parse(init.body as string) as unknown,
      ),
    ).toEqual([{ review: true }]);
  });

  test("Start review with nothing due says so and reads the library again", async () => {
    serve({
      "GET /api/library?tab=saved": [
        () => Response.json(saved),
        () => Response.json(none),
      ],
      "POST /api/quiz": [() => new Response(null, { status: 404 })],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Start review" }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Start review" })).toBeNull();
    });
    expect(asked("GET /api/library?tab=saved")).toHaveLength(2);
  });

  test("a failed read says so, and Try again reads again; a 409 is setup", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    serve({
      "GET /api/library?tab=saved": [
        () => new Response(null, { status: 500 }),
        () => new Response(null, { status: 409 }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/library" });
    expect(
      await screen.findByText("Couldn't load your library."),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(/^Finish setting up on the web/),
    ).toBeOnTheScreen();
  });

  test.each([
    [false, "pulses"],
    [true, "holds still"],
  ])("Reduce Motion %s: the skeleton %s", async (reduced) => {
    const read = jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(reduced);
    const start = jest.fn();
    const stop = jest.fn();
    jest.spyOn(Animated, "loop").mockReturnValue({
      start,
      stop,
      reset: jest.fn(),
    });
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    await renderRouter("./app", { initialUrl: "/library" });
    await screen.findByRole("progressbar", { name: "Loading your library" });
    await waitFor(() => {
      expect(read).toHaveBeenCalled();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(start.mock.calls.length - stop.mock.calls.length).toBe(
      reduced ? 0 : 1,
    );
  });
});
