import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { AccessibilityInfo, Animated } from "react-native";
import { readProfile } from "../lib/profile";

// Owner, 2026-12-03: Profile, split from Settings. Who the player is and what they've
// learned on Profile; the email, notifications and Sign out in Settings, behind a gear.
const SITE = "http://localhost:3100";
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
const profile = {
  firstName: "Ada",
  username: "ada",
  league: "Gold",
  country: { code: "DE", name: "Germany" },
  university: { name: "TU Berlin" },
  goals: [
    { id: "system-design-interviews", text: "Pass system design interviews" },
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
  ],
  following: 2,
  followers: 1,
};
// Each read of /api/profile takes the next answer; the push settings answer as a plan
// without push.
const serve = (...answers: (() => Response)[]) => {
  fetchMock.mockImplementation((url) => {
    if (url === `${SITE}/api/profile`) {
      const answer = answers.shift() ?? answers.at(-1);
      return Promise.resolve(
        answer === undefined ? new Response(null, { status: 503 }) : answer(),
      );
    }
    return Promise.resolve(new Response(null, { status: 403 }));
  });
};

beforeEach(() => {
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

test("readProfile reads /api/profile from the app and checks its shape", async () => {
  serve(() => Response.json(profile));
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
  const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  serve(() => Response.json({ ...profile, username: 7 }));
  expect(await readProfile()).toEqual({ status: "failed" });
  serve(() => Response.json({ setup: "username" }, { status: 409 }));
  expect(await readProfile()).toEqual({ status: "conflict" });
  expect(warn).toHaveBeenCalledTimes(1);
});

test("Profile shows who, the stats, goals, follows and concepts by topic", async () => {
  serve(() => Response.json(profile));
  await renderRouter("./app", { initialUrl: "/profile" });
  expect(await screen.findByRole("header", { name: "Ada" })).toBeOnTheScreen();
  expect(screen.getByText("@ada")).toBeOnTheScreen();
  expect(screen.getByLabelText("Gold league")).toBeOnTheScreen();
  expect(screen.getByLabelText("Country: Germany")).toBeOnTheScreen();
  expect(screen.getByLabelText("University: TU Berlin")).toBeOnTheScreen();
  expect(screen.getByLabelText("1 mastered")).toBeOnTheScreen();
  expect(screen.getByLabelText("2 due for review")).toBeOnTheScreen();
  expect(screen.getByLabelText("1 follower")).toBeOnTheScreen();
  expect(screen.getByLabelText("2 following")).toBeOnTheScreen();
  expect(screen.getByText("Pass system design interviews")).toBeOnTheScreen();
  const bar = screen.getByRole("progressbar", {
    name: "Distributed systems: 1 of 3 mastered",
  });
  expect(bar).toHaveProp("accessibilityValue", { min: 0, max: 3, now: 1 });
  // A state in words, never colour alone; a due card beside it.
  expect(screen.getByLabelText("Raft: Mastered")).toBeOnTheScreen();
  expect(
    screen.getByLabelText("Paxos: Practiced · Due for review"),
  ).toBeOnTheScreen();
  expect(screen.getByLabelText("Gossip: Due for review")).toBeOnTheScreen();
  expect(screen.getByRole("link", { name: "Library" })).toBeOnTheScreen();
});

test("a new account: no chips, no goals, and how concepts start", async () => {
  serve(() =>
    Response.json({
      ...profile,
      firstName: null,
      league: null,
      country: null,
      university: null,
      goals: [],
      topics: [],
    }),
  );
  await renderRouter("./app", { initialUrl: "/profile" });
  expect(await screen.findByRole("header", { name: "ada" })).toBeOnTheScreen();
  expect(screen.queryByLabelText(/league|Country|University/)).toBeNull();
  expect(screen.getByText(/No goals yet/)).toBeOnTheScreen();
  expect(
    screen.getByText(/Complete an article, or take Test 60s/),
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
  // The gear and Library don't wait for the profile.
  expect(screen.getByRole("link", { name: "Settings" })).toBeOnTheScreen();
  expect(screen.getByRole("link", { name: "Library" })).toBeOnTheScreen();
  await act(async () => {
    answer(Response.json(profile));
    await Promise.resolve();
  });
  expect(await screen.findByRole("header", { name: "Ada" })).toBeOnTheScreen();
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
  const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  serve(
    () => new Response(null, { status: 500 }),
    () => Response.json(profile),
  );
  await renderRouter("./app", { initialUrl: "/profile" });
  expect(
    await screen.findByText("Couldn't load your profile."),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("header", { name: "Ada" })).toBeOnTheScreen();
  expect(warn).toHaveBeenCalledWith("profile: not read", 500);
});

test("an account still to set up is sent to the web", async () => {
  serve(() => Response.json({ setup: "onboarding" }, { status: 409 }));
  await renderRouter("./app", { initialUrl: "/profile" });
  expect(
    await screen.findByText(/Finish setting up on the web/),
  ).toBeOnTheScreen();
});

test("the gear opens Settings: who, notifications, the web's settings, Sign out", async () => {
  serve(() => Response.json(profile));
  await renderRouter("./app", { initialUrl: "/profile" });
  await fireEvent.press(await screen.findByRole("link", { name: "Settings" }));
  expect(await screen.findByText("Signed in as")).toBeOnTheScreen();
  expect(screen.getByText("ada@example.test")).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Notify me on this phone" }),
  ).toBeOnTheScreen();
  expect(
    screen.getByText(
      /choices, GitHub, country and university are set in Settings on the web/,
    ),
  ).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
  expect(
    await screen.findByRole("header", { name: "Sign in" }),
  ).toBeOnTheScreen();
});
