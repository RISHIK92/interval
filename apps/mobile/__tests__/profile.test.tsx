import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { AccessibilityInfo, Animated } from "react-native";
import {
  readPreferences,
  resetInferred,
  savePreferences,
  showSourceAgain,
} from "../lib/preferences";
import { readProfile, saveName } from "../lib/profile";

// Owner, 2026-12-03: Profile in three tabs, as the web's: Progress, Preferences and
// Settings under one header. /settings opens it on Settings.
const SITE = "http://localhost:3100";
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
const profile = {
  firstName: "Ada",
  displayName: "Ada Lovelace",
  username: "ada",
  league: "Gold",
  country: { code: "DE", name: "Germany" },
  university: { name: "TU Berlin" },
  goals: [
    {
      id: "system-design-interviews",
      text: "Pass system design interviews",
      topic: "system-design",
    },
  ],
  stats: { mastered: 1, practiced: 1, explored: 0, due: 2 },
  topics: [
    {
      topic: "distributed-systems",
      name: "Distributed systems",
      mastered: 1,
      total: 3,
      concepts: [
        { slug: "raft", name: "Raft", state: "mastered", due: false },
        { slug: "paxos", name: "Paxos", state: "practiced", due: true },
        { slug: "gossip", name: "Gossip", state: "due_for_review", due: false },
      ],
    },
    {
      topic: "databases",
      name: "Databases",
      mastered: 0,
      total: 1,
      concepts: [
        { slug: "wal", name: "Write-ahead log", state: "explored", due: false },
      ],
    },
  ],
  following: 2,
  followers: 1,
  level: "intermediate",
  topicsChosen: [
    { id: "distributed-systems", name: "Distributed systems" },
    { id: "backend", name: "Backend" },
  ],
  github: { login: "ada-l", repositories: 5 },
};
const preferences = {
  goals: ["system-design-interviews"],
  topics: ["distributed-systems"],
  level: "intermediate",
  goalOptions: [
    {
      id: "system-design-interviews",
      title: "Pass system design interviews",
      detail: "Battles, estimation, real trade-offs",
      topic: "system-design",
    },
    {
      id: "stay-sharp",
      title: "Stay sharp, nothing formal",
      detail: "A good mix, no syllabus",
      topic: "review",
    },
  ],
  topicOptions: [
    { id: "distributed-systems", name: "Distributed systems" },
    { id: "databases", name: "Databases" },
  ],
  inferred: {
    more: [{ itemId: "11", title: "How Raft elects a leader" }],
    less: [],
    avoided: [{ slug: "css", name: "CSS" }],
  },
  hidden: [{ sourceId: "7", name: "Example Weekly" }],
};

type Answer = () => Response;
// Each route takes its next answer (the last one repeats); anything else answers as a
// plan without it (the push settings).
const serve = (routes: Record<string, Answer[]>) => {
  fetchMock.mockImplementation((url, init) => {
    const key = `${init.method ?? "GET"} ${url.slice(SITE.length)}`;
    const answers = routes[key];
    if (answers === undefined)
      return Promise.resolve(new Response(null, { status: 403 }));
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    return Promise.resolve(
      answer === undefined ? new Response(null, { status: 503 }) : answer(),
    );
  });
};
const sent = (key: string) =>
  fetchMock.mock.calls
    .filter(
      ([url, init]) =>
        `${init.method ?? "GET"} ${url.slice(SITE.length)}` === key,
    )
    .map(([, init]) =>
      typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : null,
    );

beforeEach(() => {
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe("the client", () => {
  test("readProfile reads /api/profile from the app and checks its shape", async () => {
    serve({ "GET /api/profile": [() => Response.json(profile)] });
    expect(await readProfile()).toEqual({ status: "ok", value: profile });
    expect(fetchMock).toHaveBeenCalledWith(
      `${SITE}/api/profile`,
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          "expo-origin": "interval://",
        }) as unknown,
      }),
    );
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "GET /api/profile": [
        () => Response.json({ ...profile, level: "expert" }),
      ],
    });
    expect(await readProfile()).toEqual({ status: "failed" });
    serve({
      "GET /api/profile": [
        () => Response.json({ setup: "username" }, { status: 409 }),
      ],
    });
    expect(await readProfile()).toEqual({ status: "conflict" });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("saveName puts the name, and tells a refused name from a failure", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "PUT /api/profile/name": [() => new Response(null, { status: 204 })],
    });
    expect(await saveName("Ada L")).toBe("saved");
    expect(sent("PUT /api/profile/name")).toEqual([{ firstName: "Ada L" }]);
    serve({
      "PUT /api/profile/name": [
        () => Response.json({ problem: "name" }, { status: 400 }),
      ],
    });
    expect(await saveName("")).toBe("name");
    expect(warn).not.toHaveBeenCalled();
    serve({
      "PUT /api/profile/name": [() => new Response(null, { status: 500 })],
    });
    expect(await saveName("Ada")).toBe("failed");
    expect(warn).toHaveBeenCalledWith("name: not saved", 500);
  });

  test("readPreferences reads and checks /api/preferences", async () => {
    serve({ "GET /api/preferences": [() => Response.json(preferences)] });
    expect(await readPreferences()).toEqual({
      status: "ok",
      value: preferences,
    });
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "GET /api/preferences": [
        () => Response.json({ ...preferences, hidden: 3 }),
      ],
    });
    expect(await readPreferences()).toEqual({ status: "failed" });
    serve({
      "GET /api/preferences": [
        () => Response.json({ setup: "onboarding" }, { status: 409 }),
      ],
    });
    expect(await readPreferences()).toEqual({ status: "conflict" });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("savePreferences puts the choices; a 400 names what's missing", async () => {
    const body = { goals: [], topics: ["databases"], level: "advanced" };
    serve({ "PUT /api/preferences": [() => Response.json(preferences)] });
    expect(await savePreferences(body)).toEqual({
      status: "ok",
      value: preferences,
    });
    expect(sent("PUT /api/preferences")).toEqual([body]);
    serve({
      "PUT /api/preferences": [
        () => Response.json({ missing: "goal" }, { status: 400 }),
      ],
    });
    expect(await savePreferences(body)).toEqual({
      status: "missing",
      missing: "goal",
    });
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "PUT /api/preferences": [
        () => Response.json({ missing: "everything" }, { status: 400 }),
      ],
    });
    expect(await savePreferences(body)).toEqual({ status: "failed" });
    // Not the shape at all: a 400 with no body.
    serve({
      "PUT /api/preferences": [() => new Response(null, { status: 400 })],
    });
    expect(await savePreferences(body)).toEqual({ status: "failed" });
    serve({
      "PUT /api/preferences": [() => new Response(null, { status: 500 })],
    });
    expect(await savePreferences(body)).toEqual({ status: "failed" });
    expect(warn).toHaveBeenCalledTimes(3);
  });

  test("resetInferred and showSourceAgain post, and say whether it took", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "POST /api/preferences/reset-inferred": [
        () => new Response(null, { status: 204 }),
        () => new Response(null, { status: 500 }),
      ],
      "POST /api/preferences/unhide": [
        () => new Response(null, { status: 204 }),
        () => new Response(null, { status: 404 }),
      ],
    });
    expect(await resetInferred()).toBe(true);
    expect(await resetInferred()).toBe(false);
    expect(await showSourceAgain("7")).toBe(true);
    expect(await showSourceAgain("8")).toBe(false);
    expect(sent("POST /api/preferences/unhide")).toEqual([
      { sourceId: "7" },
      { sourceId: "8" },
    ]);
    expect(warn).toHaveBeenCalledWith("preferences: not reset", 500);
    expect(warn).toHaveBeenCalledWith("source: not shown again", 404);
  });
});

describe("Progress", () => {
  test("the header, tiles, what's due, goals, GitHub, friends and Library", async () => {
    serve({ "GET /api/profile": [() => Response.json(profile)] });
    await renderRouter("./app", { initialUrl: "/profile" });
    expect(
      await screen.findByRole("header", { name: "Ada" }),
    ).toBeOnTheScreen();
    expect(
      screen.getByText("@ada · Intermediate · 2 topics"),
    ).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Progress" })).toBeSelected();
    expect(screen.getByLabelText("Gold league")).toBeOnTheScreen();
    expect(screen.getByLabelText("4 concepts explored")).toBeOnTheScreen();
    expect(screen.getByLabelText("2 due for review")).toBeOnTheScreen();
    expect(screen.getByLabelText("1 practiced")).toBeOnTheScreen();
    expect(screen.getByText("2 concepts are due for review")).toBeOnTheScreen();
    expect(
      screen.getByText("Across Distributed systems. Oldest first."),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole("button", { name: "Start review" }),
    ).toBeOnTheScreen();
    expect(screen.getByText("Pass system design interviews")).toBeOnTheScreen();
    // The chosen topics by name, concepts there or not.
    expect(screen.getByText("Backend")).toBeOnTheScreen();
    expect(
      screen.getByLabelText("GitHub connected as ada-l, 5 repositories"),
    ).toBeOnTheScreen();
    expect(screen.getByText("2 following · 1 follower")).toBeOnTheScreen();
    expect(screen.getByRole("link", { name: "Library" })).toBeOnTheScreen();
    // Country and university are Settings on the web now, not header chips.
    expect(screen.queryByText("Germany")).toBeNull();
  });

  test("concepts by topic, in words, with All and Due", async () => {
    serve({ "GET /api/profile": [() => Response.json(profile)] });
    await renderRouter("./app", { initialUrl: "/profile" });
    await screen.findByRole("header", { name: "Your concepts" });
    expect(screen.getByRole("radio", { name: "All, 4" })).toBeChecked();
    expect(screen.getByText("2 of 3 due")).toBeOnTheScreen();
    expect(screen.getByText("Nothing due")).toBeOnTheScreen();
    // A state in words, never colour alone; a due card beside it.
    expect(screen.getByLabelText("Raft: Mastered")).toBeOnTheScreen();
    expect(
      screen.getByLabelText("Paxos: Practiced · Due for review"),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText("Gossip: Due for review")).toBeOnTheScreen();
    expect(
      screen.getByLabelText("Write-ahead log: Explored"),
    ).toBeOnTheScreen();
    // Plain rows: nothing to press.
    expect(screen.queryByRole("button", { name: /Raft/ })).toBeNull();

    await fireEvent.press(screen.getByRole("radio", { name: "Due, 2" }));
    expect(screen.getByRole("radio", { name: "Due, 2" })).toBeChecked();
    expect(screen.queryByLabelText("Raft: Mastered")).toBeNull();
    expect(screen.queryByText("Databases")).toBeNull();
    expect(
      screen.getByLabelText("Paxos: Practiced · Due for review"),
    ).toBeOnTheScreen();
  });

  test("Start review starts the review session and opens its quiz", async () => {
    serve({
      "GET /api/profile": [() => Response.json(profile)],
      "POST /api/quiz": [
        () => Response.json({ attemptId: "40" }, { status: 201 }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Start review" }),
    );
    await waitFor(() => {
      expect(screen).toHavePathname("/quiz/40");
    });
    expect(sent("POST /api/quiz")).toEqual([{ review: true }]);
  });

  test("Start review with nothing due says so and reads the profile again", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "GET /api/profile": [
        () => Response.json(profile),
        () =>
          Response.json({
            ...profile,
            stats: { ...profile.stats, due: 0 },
          }),
      ],
      "POST /api/quiz": [
        () => new Response(null, { status: 500 }),
        () => new Response(null, { status: 404 }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    const start = await screen.findByRole("button", { name: "Start review" });
    await fireEvent.press(start);
    expect(
      await screen.findByRole("alert", {
        name: "Couldn't start the review. Try again.",
      }),
    ).toBeOnTheScreen();
    await fireEvent.press(start);
    // The re-read finds nothing due, and the banner goes.
    await waitFor(() => {
      expect(sent("GET /api/profile")).toHaveLength(2);
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Start review" })).toBeNull();
    });
    expect(screen.getByLabelText("0 due for review")).toBeOnTheScreen();
    expect(warn).toHaveBeenCalledWith("quiz: not read", 500);
  });

  test("a new account: no league, goals, GitHub or concepts yet", async () => {
    serve({
      "GET /api/profile": [
        () =>
          Response.json({
            ...profile,
            firstName: null,
            displayName: null,
            league: null,
            goals: [],
            topics: [],
            stats: { mastered: 0, practiced: 0, explored: 0, due: 0 },
            topicsChosen: [{ id: "databases", name: "Databases" }],
            github: null,
          }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    expect(
      await screen.findByRole("header", { name: "ada" }),
    ).toBeOnTheScreen();
    expect(screen.getByText("@ada · Intermediate · 1 topic")).toBeOnTheScreen();
    expect(screen.queryByLabelText(/league/)).toBeNull();
    expect(screen.queryByText(/due for review$/)).toBeNull();
    expect(screen.getByText("No goals yet.")).toBeOnTheScreen();
    expect(
      screen.getByText(/Complete an article, or take Test 60s/),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText(
        "GitHub not connected. Connect it in Settings on the web.",
      ),
    ).toBeOnTheScreen();
  });

  test("Edit goals and topics opens Preferences", async () => {
    serve({
      "GET /api/profile": [() => Response.json(profile)],
      "GET /api/preferences": [() => Response.json(preferences)],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Edit goals and topics" }),
    );
    expect(screen.getByRole("tab", { name: "Preferences" })).toBeSelected();
    expect(
      await screen.findByRole("header", {
        name: "What should your breaks add up to?",
      }),
    ).toBeOnTheScreen();
  });

  test("a skeleton while it loads, then the profile", async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation((url) =>
      url === `${SITE}/api/profile`
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : Promise.resolve(new Response(null, { status: 403 })),
    );
    await renderRouter("./app", { initialUrl: "/profile" });
    expect(
      await screen.findByRole("progressbar", { name: "Loading your profile" }),
    ).toBeOnTheScreen();
    // The tabs and Library don't wait for the profile.
    expect(screen.getByRole("tab", { name: "Settings" })).toBeOnTheScreen();
    expect(screen.getByRole("link", { name: "Library" })).toBeOnTheScreen();
    await act(async () => {
      answer(Response.json(profile));
      await Promise.resolve();
    });
    expect(
      await screen.findByRole("header", { name: "Ada" }),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText("Loading your profile")).toBeNull();
  });

  // The skeleton pulses unless Reduce Motion is on: a pulse begun before the setting was
  // read is stopped once it is.
  test.each([
    [false, "pulses"],
    [true, "holds still"],
  ])("Reduce Motion %s: the skeleton %s", async (reduced) => {
    const asked = jest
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
    await renderRouter("./app", { initialUrl: "/profile" });
    await screen.findByRole("progressbar", { name: "Loading your profile" });
    await waitFor(() => {
      expect(asked).toHaveBeenCalled();
    });
    await act(async () => {
      await Promise.resolve();
    });
    const running = start.mock.calls.length - stop.mock.calls.length;
    expect(running).toBe(reduced ? 0 : 1);
  });

  test("a failed read says so, and Try again reads again", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "GET /api/profile": [
        () => new Response(null, { status: 500 }),
        () => Response.json(profile),
      ],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    expect(
      await screen.findByText("Couldn't load your profile."),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("header", { name: "Ada" }),
    ).toBeOnTheScreen();
    expect(warn).toHaveBeenCalledWith("profile: not read", 500);
  });

  test("an account still to set up is sent to the web", async () => {
    serve({
      "GET /api/profile": [
        () => Response.json({ setup: "onboarding" }, { status: 409 }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    expect(
      await screen.findByText(/Finish setting up on the web/),
    ).toBeOnTheScreen();
  });
});

describe("Preferences", () => {
  const open = async (routes: Record<string, Answer[]>) => {
    serve({ "GET /api/profile": [() => Response.json(profile)], ...routes });
    await renderRouter("./app", { initialUrl: "/profile" });
    await fireEvent.press(
      await screen.findByRole("tab", { name: "Preferences" }),
    );
  };

  test("goals, topics and level as saved; Save choices puts the edit", async () => {
    const after = {
      ...preferences,
      goals: ["system-design-interviews", "stay-sharp"],
      topics: ["distributed-systems", "databases"],
      level: "advanced",
    };
    await open({
      "GET /api/preferences": [() => Response.json(preferences)],
      "PUT /api/preferences": [() => Response.json(after)],
    });
    expect(
      await screen.findByRole("checkbox", {
        name: "Pass system design interviews",
      }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Stay sharp, nothing formal" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Distributed systems" }),
    ).toBeChecked();
    expect(screen.getByRole("radio", { name: "Intermediate" })).toBeChecked();
    expect(screen.getByText("All changes saved")).toBeOnTheScreen();

    await fireEvent.press(
      screen.getByRole("checkbox", { name: "Stay sharp, nothing formal" }),
    );
    await fireEvent.press(screen.getByRole("checkbox", { name: "Databases" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Advanced" }));
    expect(screen.getByText("You have unsaved changes")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Save choices" }));
    expect(
      await screen.findByText("Saved. Your feed updates on the next break."),
    ).toBeOnTheScreen();
    expect(sent("PUT /api/preferences")).toEqual([
      {
        goals: ["system-design-interviews", "stay-sharp"],
        topics: ["distributed-systems", "databases"],
        level: "advanced",
      },
    ]);
    expect(screen.getByRole("radio", { name: "Advanced" })).toBeChecked();
    // The header follows: the profile is read again.
    await waitFor(() => {
      expect(sent("GET /api/profile")).toHaveLength(2);
    });
  });

  test("a refused save says what's missing; a failed one, or one before setup, says so", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    await open({
      "GET /api/preferences": [() => Response.json(preferences)],
      "PUT /api/preferences": [
        () => Response.json({ missing: "goal" }, { status: 400 }),
        () => new Response(null, { status: 500 }),
        () => Response.json({ setup: "onboarding" }, { status: 409 }),
      ],
    });
    await fireEvent.press(
      await screen.findByRole("checkbox", {
        name: "Pass system design interviews",
      }),
    );
    await fireEvent.press(screen.getByRole("button", { name: "Save choices" }));
    expect(
      await screen.findByRole("alert", { name: "Pick at least one goal." }),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Save choices" }));
    expect(
      await screen.findByText("Couldn't save your choices. Try again."),
    ).toBeOnTheScreen();
    // A 409, as Profile says it.
    await fireEvent.press(screen.getByRole("button", { name: "Save choices" }));
    expect(
      await screen.findByRole("alert", {
        name: "Finish setting up on the web (topics, level and username), then come back.",
      }),
    ).toBeOnTheScreen();
    expect(warn).toHaveBeenCalledWith("preferences: not read", 500);
  });

  test("what was inferred, and Reset reads them again", async () => {
    const cleared = {
      ...preferences,
      inferred: { more: [], less: [], avoided: [] },
    };
    await open({
      "GET /api/preferences": [
        () => Response.json(preferences),
        () => Response.json(cleared),
      ],
      "POST /api/preferences/reset-inferred": [
        () => new Response(null, { status: 204 }),
      ],
    });
    expect(
      await screen.findByLabelText("More like these: How Raft elects a leader"),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText("Less like these: Nothing yet"),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText("Not interested: CSS")).toBeOnTheScreen();
    await fireEvent.press(
      screen.getByRole("button", { name: "Reset inferred interests" }),
    );
    expect(
      await screen.findByLabelText("More like these: Nothing yet"),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText("Not interested: No topics pushed down"),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole("button", { name: "Reset inferred interests" }),
    ).toBeDisabled();
  });

  test("a hidden source can be shown again", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    await open({
      "GET /api/preferences": [() => Response.json(preferences)],
      "POST /api/preferences/unhide": [
        () => new Response(null, { status: 500 }),
        () => new Response(null, { status: 204 }),
      ],
    });
    const show = await screen.findByRole("button", {
      name: "Show Example Weekly again",
    });
    await fireEvent.press(show);
    expect(
      await screen.findByText("Couldn't show it again. Try again."),
    ).toBeOnTheScreen();
    await fireEvent.press(show);
    expect(await screen.findByText("No hidden sources.")).toBeOnTheScreen();
    expect(sent("POST /api/preferences/unhide")).toEqual([
      { sourceId: "7" },
      { sourceId: "7" },
    ]);
    expect(warn).toHaveBeenCalledWith("source: not shown again", 500);
  });

  test("a skeleton while they load; a failed read offers Try again", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation((url) =>
      url === `${SITE}/api/profile`
        ? Promise.resolve(Response.json(profile))
        : url === `${SITE}/api/preferences`
          ? new Promise((resolve) => {
              answer = resolve;
            })
          : Promise.resolve(new Response(null, { status: 403 })),
    );
    await renderRouter("./app", { initialUrl: "/profile" });
    await fireEvent.press(
      await screen.findByRole("tab", { name: "Preferences" }),
    );
    expect(
      screen.getByRole("progressbar", { name: "Loading your preferences" }),
    ).toBeOnTheScreen();
    await act(async () => {
      answer(new Response(null, { status: 500 }));
      await Promise.resolve();
    });
    expect(
      await screen.findByText("Couldn't load your preferences."),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await act(async () => {
      answer(Response.json(preferences));
      await Promise.resolve();
    });
    expect(
      await screen.findByRole("header", { name: "Hidden sources" }),
    ).toBeOnTheScreen();
    expect(warn).toHaveBeenCalledWith("preferences: not read", 500);
  });
});

describe("Settings", () => {
  test("/settings opens Profile on Settings: who, the name, notifications, the web's settings", async () => {
    serve({ "GET /api/profile": [() => Response.json(profile)] });
    await renderRouter("./app", { initialUrl: "/settings" });
    expect(await screen.findByRole("tab", { name: "Settings" })).toBeSelected();
    expect(screen.getByText("Signed in as")).toBeOnTheScreen();
    expect(screen.getByText("ada@example.test")).toBeOnTheScreen();
    expect(await screen.findByLabelText("Display name")).toHaveDisplayValue(
      "Ada Lovelace",
    );
    expect(
      screen.getByRole("button", { name: "Notify me on this phone" }),
    ).toBeOnTheScreen();
    expect(
      screen.getByText(
        /GitHub, country, university, the agent hook and friends are managed in Settings on the web/,
      ),
    ).toBeOnTheScreen();
    // The app follows the device's light or dark: no Appearance here.
    expect(screen.queryByText("Appearance")).toBeNull();
  });

  test("Save name puts it, says so, and the header follows", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "GET /api/profile": [
        () => Response.json(profile),
        () =>
          Response.json({
            ...profile,
            firstName: "Augusta",
            displayName: "Augusta",
          }),
      ],
      "PUT /api/profile/name": [
        () => Response.json({ problem: "name" }, { status: 400 }),
        () => new Response(null, { status: 204 }),
      ],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    await fireEvent.press(await screen.findByRole("tab", { name: "Settings" }));
    const field = await screen.findByLabelText("Display name");
    await fireEvent.changeText(field, " ");
    await fireEvent.press(screen.getByRole("button", { name: "Save name" }));
    expect(
      await screen.findByRole("alert", {
        name: "Enter a name of 1 to 80 characters.",
      }),
    ).toBeOnTheScreen();
    await fireEvent.changeText(field, "Augusta");
    await fireEvent.press(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("Name saved.")).toBeOnTheScreen();
    expect(sent("PUT /api/profile/name")).toEqual([
      { firstName: " " },
      { firstName: "Augusta" },
    ]);
    expect(
      await screen.findByRole("header", { name: "Augusta" }),
    ).toBeOnTheScreen();
    expect(warn).not.toHaveBeenCalled();
  });

  test("Settings works without the profile, and Sign out goes to sign-in", async () => {
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    serve({
      "GET /api/profile": [() => new Response(null, { status: 500 })],
    });
    await renderRouter("./app", { initialUrl: "/profile" });
    await fireEvent.press(await screen.findByRole("tab", { name: "Settings" }));
    expect(
      await screen.findByText("Couldn't load your profile."),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText("Display name")).toBeNull();
    expect(screen.getByRole("tab", { name: "Settings" })).toBeSelected();
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(
      await screen.findByRole("header", { name: "Sign in" }),
    ).toBeOnTheScreen();
    expect(warn).toHaveBeenCalledWith("profile: not read", 500);
  });
});
