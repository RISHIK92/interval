import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import type { Reel } from "@interval/api-client";
import { renderRouter } from "expo-router/testing-library";
import { AppState } from "react-native";
import { listen } from "../lib/listen";
import { feedItems, readReels } from "../lib/reels";

// ADR-0064: Reels, a vertical feed of concept videos played live from their published
// spec and audio, with a quiz card closing each window.
// A cut of a published video: hook (0 s), predict (7 s, held at ~13 s), recap (19 s).
const spec = jest.requireActual<object>("../test/fixtures/reel-spec.json");
const timing = jest.requireActual<{ total: number }>(
  "../test/fixtures/reel-timing.json",
);
const VERSION = "0123456789ab";
const SITE = "http://localhost:3100";

const reel = (slug: string): Reel => ({
  slug,
  name: `Concept ${slug}`,
  version: VERSION,
  seconds: timing.total,
  base: `/media/videos/${slug}/${VERSION}/`,
  files: [
    "timing.json",
    "audio/hook.mp3",
    "audio/predict.mp3",
    "audio/recap.mp3",
  ],
});
const reels = (...slugs: string[]) => slugs.map(reel);

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>();
const bodyOf = (init?: RequestInit): unknown =>
  typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : null;
const posts = (path: string) =>
  fetchMock.mock.calls
    .filter(
      ([url, init]) => url === `${SITE}${path}` && init?.method === "POST",
    )
    .map(([, init]) => bodyOf(init));
const views = (slug: string) =>
  posts("/api/reels/view")
    .filter(
      (b): b is { slug: string; event: string } =>
        typeof b === "object" && b !== null && "slug" in b && b.slug === slug,
    )
    .map((b) => b.event);
const sessions = () =>
  fetchMock.mock.calls
    .filter(([url]) => url.startsWith(`${SITE}/api/reels?session=`))
    .map(([url]) => new URL(url).searchParams.get("session"));

type Routes = Record<string, (body: unknown) => Response>;
const serve = (
  feed: { reels: Reel[]; quizAfter: number[] },
  routes: Routes = {},
  viewsLand: Promise<void> = Promise.resolve(),
) => {
  fetchMock.mockImplementation(async (url, init) => {
    const path = url.replace(SITE, "");
    const method = init?.method ?? "GET";
    if (method === "GET" && path.startsWith("/api/reels?session="))
      return Response.json(feed);
    if (path.endsWith("/spec.json")) return Response.json(spec);
    if (path.endsWith("/timing.json")) return Response.json(timing);
    if (method === "POST" && path === "/api/reels/view") {
      await viewsLand;
      return Response.json({ qualified: false });
    }
    // A route named without its query answers any query.
    const route =
      routes[`${method} ${path}`] ??
      routes[`${method} ${path.replace(/\?.*$/, "")}`];
    return route === undefined
      ? new Response(null, { status: 404 })
      : route(bodyOf(init));
  });
};

// The frames: queued by the players (and navigation), run when a test says, at a time.
let ticks: FrameRequestCallback[] = [];
const frames = async (...ats: number[]) => {
  for (const at of ats)
    await act(async () => {
      for (const tick of ticks.splice(0)) tick(at * 1000);
      await Promise.resolve();
    });
};
let cancelled: jest.SpyInstance;

// The players expo-audio made for a reel's beats.
type FakePlayer = { play: jest.Mock; seekTo: jest.Mock; remove: jest.Mock };
const players = (slug: string) => {
  const made = jest.requireMock<{
    createAudioPlayer: jest.Mock<FakePlayer, [{ uri: string } | null]>;
  }>("expo-audio").createAudioPlayer.mock;
  return made.calls.flatMap(([source], i) => {
    const uri = source?.uri ?? "";
    const player = made.results[i]?.value as FakePlayer;
    return uri.includes(`/videos/${slug}/`)
      ? [{ beat: uri.slice(uri.lastIndexOf("/") + 1), player }]
      : [];
  });
};

// The feed's list reports which item is in view, as a swipe would.
const show = async (index: number) => {
  await fireEvent(await screen.findByTestId("reels"), "viewableItemsChanged", {
    viewableItems: [{ index, isViewable: true, key: String(index) }],
    changed: [],
  });
};

// The app goes to the background, or comes back.
const appTo = async (state: string) => {
  Object.assign(AppState, { currentState: state });
  const added = (AppState.addEventListener as jest.Mock).mock.calls;
  await act(async () => {
    for (const [type, handler] of added)
      if (type === "change") (handler as (s: string) => void)(state);
    await Promise.resolve();
  });
};

const started = async (slug: string) => {
  await waitFor(() => {
    expect(views(slug)).toContain("started");
  });
};

beforeEach(() => {
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  Object.assign(AppState, { currentState: "active" });
  ticks = [];
  jest.spyOn(globalThis, "requestAnimationFrame").mockImplementation((tick) => {
    ticks.push(tick);
    return ticks.length;
  });
  cancelled = jest
    .spyOn(globalThis, "cancelAnimationFrame")
    .mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test("a quiz card follows each reel quizAfter names, asking from its window", () => {
  const items = feedItems({
    reels: reels("a", "b", "c", "d", "e"),
    quizAfter: [1, 4],
  });
  expect(
    items.map((i) =>
      i.kind === "reel" ? i.reel.slug : `quiz ${String(i.slot)}`,
    ),
  ).toEqual(["a", "b", "quiz 0", "c", "d", "e", "quiz 1"]);
  expect(items[2]).toMatchObject({ slugs: ["a", "b"] });
  expect(items[6]).toMatchObject({ slugs: ["c", "d", "e"] });
  // A window over 6 is said, and asked about its last 6.
  const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  const long = feedItems({
    reels: reels("a", "b", "c", "d", "e", "f", "g"),
    quizAfter: [6],
  });
  expect(long[7]).toMatchObject({ slugs: ["b", "c", "d", "e", "f", "g"] });
  expect(warn).toHaveBeenCalled();
});

test("the feed is read for the session and checked against the contract", async () => {
  const session = "8d1f6c1e-4f7a-4b8e-9a51-0c6f1d2e3a4b";
  fetchMock.mockResolvedValueOnce(
    Response.json({ reels: reels("a"), quizAfter: [0] }),
  );
  expect(await readReels(session)).toEqual({
    status: "ok",
    value: { reels: reels("a"), quizAfter: [0] },
  });
  expect(sessions()).toEqual([session]);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  fetchMock.mockResolvedValueOnce(Response.json({ reels: [{ slug: "a" }] }));
  expect(await readReels(session)).toEqual({ status: "failed" });
});

test("Reels plays the first reel, labelled AI, with the next two ready", async () => {
  serve({ reels: reels("a", "b", "c", "d"), quizAfter: [] });
  await renderRouter("./app", { initialUrl: "/reels" });
  expect(await screen.findByText("Concept a")).toBeOnTheScreen();
  expect(sessions()[0]).toMatch(/^[0-9a-f-]{36}$/);
  await started("a");
  expect(screen.getAllByText("AI video").length).toBeGreaterThan(0);
  // The next two: their files, and only their first beat's audio.
  await waitFor(() => {
    for (const slug of ["b", "c"])
      expect(players(slug).map((p) => p.beat)).toEqual(["hook.mp3"]);
  });
  expect(fetchMock).not.toHaveBeenCalledWith(
    `${SITE}/media/videos/d/${VERSION}/spec.json`,
  );
  // Swiped away long before it was watched: skipped; the next one plays.
  await show(1);
  await started("b");
  expect(views("a")).toEqual(["started", "skipped"]);
});

test("the clock sounds the beat under it, with only the next one ready", async () => {
  serve({ reels: reels("a"), quizAfter: [] });
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await waitFor(() => {
    expect(players("a").map((p) => p.beat)).toEqual([
      "hook.mp3",
      "predict.mp3",
    ]);
  });
  await frames(1, 7);
  await waitFor(() => {
    expect(posts("/api/reels/view")).toContainEqual(
      expect.objectContaining({
        slug: "a",
        event: "progress",
        played: 6,
        reached: 6,
      }),
    );
  });
  const [hook] = players("a");
  expect(hook?.player.seekTo).toHaveBeenCalledWith(6);
  await waitFor(() => {
    expect(hook?.player.play).toHaveBeenCalled();
  });
  // Into the predict beat: the hook's player goes, the recap's is made ready.
  await frames(9);
  expect(hook?.player.remove).toHaveBeenCalled();
  expect(players("a").map((p) => p.beat)).toEqual([
    "hook.mp3",
    "predict.mp3",
    "recap.mp3",
  ]);
});

test("a predict beat holds for an answer, taken once; the loop doesn't ask again", async () => {
  serve(
    { reels: reels("a"), quizAfter: [] },
    {
      "POST /api/reels/answer": () =>
        Response.json({
          correct: true,
          correctOption: 1,
          explain: "Misses only.",
        }),
    },
  );
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await frames(0, 20);
  expect(
    await screen.findByLabelText(
      "Concept a. Waiting for your answer; tap to see it",
    ),
  ).toBeOnTheScreen();
  const option = screen.getByLabelText("It drops to about 10% of the reads");
  await fireEvent.press(option);
  await fireEvent.press(option);
  await waitFor(() => {
    expect(posts("/api/reels/answer")).toEqual([
      expect.objectContaining({ slot: null, key: "a:p:predict", chosen: 1 }),
    ]);
  });
  // It plays on to the end, finished once, and loops back to the start (owner,
  // 2026-12-02): the hook sounds again from its beginning.
  const hooks = () => players("a").filter((p) => p.beat === "hook.mp3");
  await frames(30, 60);
  await waitFor(() => {
    expect(views("a")).toContain("finished");
  });
  expect(screen.getByLabelText("Concept a. Pause")).toBeOnTheScreen();
  expect(hooks().at(-1)?.player.seekTo).toHaveBeenCalledWith(0);
  await frames(100, 120);
  expect(
    screen.queryByLabelText(
      "Concept a. Waiting for your answer; tap to see it",
    ),
  ).toBeNull();
  await frames(200);
  expect(posts("/api/reels/answer")).toHaveLength(1);
  expect(views("a").filter((e) => e === "finished")).toHaveLength(1);
  // Seconds played again add nothing, so the loop sends nothing more.
  expect(views("a").at(-1)).toBe("finished");
});

test("a reel left once watched isn't skipped", async () => {
  serve({ reels: reels("a", "b"), quizAfter: [] });
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await frames(0, 20);
  // Passed over without an answer, then on to 25 s of 27.7.
  await fireEvent.press(
    await screen.findByLabelText(
      "Concept a. Waiting for your answer; tap to see it",
    ),
  );
  await frames(100, 112);
  await show(1);
  await started("b");
  expect(views("a").at(-1)).toBe("progress");
  expect(views("a")).not.toContain("skipped");
});

test("away from the tab or the app, a reel pauses (not skipped); back, a new visit", async () => {
  serve({ reels: reels("a", "b"), quizAfter: [] });
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await appTo("background");
  expect(cancelled).toHaveBeenCalled();
  await waitFor(() => {
    expect(views("a")).toEqual(["started", "progress"]);
  });
  await appTo("active");
  await waitFor(() => {
    expect(new Set(sessions()).size).toBe(2);
  });
  await started("a");
  // Another tab, then back: the same again.
  await fireEvent.press(screen.getByRole("button", { name: /^Play, tab/ }));
  await waitFor(() => {
    expect(views("a").filter((e) => e === "progress").length).toBeGreaterThan(
      1,
    );
  });
  await fireEvent.press(screen.getByRole("button", { name: /^Reels, tab/ }));
  await waitFor(() => {
    expect(new Set(sessions()).size).toBe(3);
  });
  expect(views("a")).not.toContain("skipped");
});

test("a tap pauses; a reel gone far lets its players go, and all go on unmount", async () => {
  serve({ reels: reels("a", "b", "c", "d", "e"), quizAfter: [] });
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await fireEvent.press(screen.getByLabelText("Concept a. Pause"));
  expect(cancelled).toHaveBeenCalled();
  expect(screen.getByText("Paused")).toBeOnTheScreen();
  await show(2);
  await started("c");
  for (const { player } of players("a"))
    expect(player.remove).toHaveBeenCalled();
  expect(
    players("c").every(({ player }) => !player.remove.mock.calls.length),
  ).toBe(true);
  await act(async () => {
    await screen.unmount();
  });
  for (const { player } of players("c"))
    expect(player.remove).toHaveBeenCalled();
});

test("Listen and a reel take turns", async () => {
  const shared = listen();
  const idle = shared.snapshot();
  const playing = { ...idle, playing: true };
  let now = playing;
  jest.spyOn(shared, "snapshot").mockImplementation(() => now);
  const toggle = jest.spyOn(shared, "toggle").mockResolvedValue(undefined);
  serve({ reels: reels("a", "b"), quizAfter: [] });
  await renderRouter("./app", { initialUrl: "/reels" });
  // Listen playing: the reel starting pauses it.
  await started("a");
  expect(toggle).toHaveBeenCalledTimes(1);
  now = idle;
  await act(async () => {
    shared.reset();
    await Promise.resolve();
  });
  // Listen started from the mini-player: the reel in view pauses.
  now = playing;
  await act(async () => {
    shared.reset();
    await Promise.resolve();
  });
  expect(await screen.findByLabelText("Concept a. Play")).toBeOnTheScreen();
  // The next one still plays when swiped to, and pauses Listen again.
  await show(1);
  await started("b");
  expect(toggle).toHaveBeenCalledTimes(2);
});

const question = {
  key: "a:0123456789ab:2",
  slug: "a",
  conceptName: "Caching",
  stem: "What does a hit skip?",
  options: ["The origin", "The cache"],
  citation: "A hit reads from the cache.",
};

test("a quiz card waits for the window's views, then asks and checks the answer", async () => {
  let land = () => {
    // Replaced below by the promise's resolve.
  };
  const viewsLand = new Promise<void>((resolve) => {
    land = resolve;
  });
  serve(
    { reels: reels("a", "b", "c"), quizAfter: [1] },
    {
      "POST /api/reels/quiz": () => Response.json({ question }),
      "POST /api/reels/answer": () =>
        Response.json({
          correct: true,
          correctOption: 0,
          explain: "A hit is served from the cache.",
        }),
    },
    viewsLand,
  );
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await show(1);
  await started("b");
  await show(2);
  await waitFor(() => {
    expect(views("b")).toEqual(["started", "skipped"]);
  });
  expect(posts("/api/reels/quiz")).toEqual([]);
  land();
  expect(await screen.findByText("What does a hit skip?")).toBeOnTheScreen();
  expect(screen.getByText("AI-drafted")).toBeOnTheScreen();
  // AI-3: the line it rests on, with it.
  expect(
    screen.getByText("From the video: “A hit reads from the cache.”"),
  ).toBeOnTheScreen();
  expect(posts("/api/reels/quiz")).toEqual([
    { session: sessions()[0], slot: 0, slugs: ["a", "b"] },
  ]);
  await fireEvent.press(screen.getByRole("button", { name: "The origin" }));
  expect(await screen.findByText("Right")).toBeOnTheScreen();
  expect(screen.getByText("A hit is served from the cache.")).toBeOnTheScreen();
  expect(posts("/api/reels/answer")).toEqual([
    { session: sessions()[0], slot: 0, key: question.key, chosen: 0 },
  ]);
});

test("a quiz card already answered closes its options, quietly", async () => {
  serve(
    { reels: reels("a", "b"), quizAfter: [0] },
    {
      // No source line: none shown.
      "POST /api/reels/quiz": () =>
        Response.json({ question: { ...question, citation: "" } }),
      "POST /api/reels/answer": () => new Response(null, { status: 409 }),
    },
  );
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await show(1);
  await fireEvent.press(
    await screen.findByRole("button", { name: "The origin" }),
  );
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "The cache" })).toBeDisabled();
  });
  expect(screen.queryByText(/Couldn't|isn't available/)).toBeNull();
  expect(screen.queryByText(/From the video/)).toBeNull();
});

test("a quiz card's question gone says so", async () => {
  serve(
    { reels: reels("a", "b"), quizAfter: [0] },
    {
      "POST /api/reels/quiz": () => Response.json({ question }),
      "POST /api/reels/answer": () => new Response(null, { status: 404 }),
    },
  );
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await show(1);
  await fireEvent.press(
    await screen.findByRole("button", { name: "The cache" }),
  );
  expect(
    await screen.findByText(
      "This question isn't available any more. Swipe on.",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "The origin" })).toBeDisabled();
});

test("a window with nothing to ask has no card: the next reel takes its place", async () => {
  serve(
    { reels: reels("a", "b", "c"), quizAfter: [1] },
    { "POST /api/reels/quiz": () => Response.json({ question: null }) },
  );
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await show(2);
  await started("c");
  expect(posts("/api/reels/quiz")).toHaveLength(1);
  expect(screen.queryByText("AI-drafted")).toBeNull();
});

test("Reels says when the feed can't be read", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(null, { status: 503 })),
  );
  await renderRouter("./app", { initialUrl: "/reels" });
  expect(await screen.findByText("Couldn't load Reels.")).toBeOnTheScreen();
});

test("while the feed and then a reel load, a skeleton says so", async () => {
  let feedLands = (): void => undefined;
  let specLands = (): void => undefined;
  const feedGate = new Promise<void>((done) => {
    feedLands = done;
  });
  const specGate = new Promise<void>((done) => {
    specLands = done;
  });
  serve({ reels: reels("a"), quizAfter: [] });
  const served = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/reels?session=")) await feedGate;
    if (url.endsWith("/spec.json")) await specGate;
    return served?.(url, init) ?? new Response(null, { status: 404 });
  });
  await renderRouter("./app", { initialUrl: "/reels" });
  expect(await screen.findByLabelText("Loading reels")).toBeOnTheScreen();
  await act(async () => {
    feedLands();
    await Promise.resolve();
  });
  expect(await screen.findByLabelText("Concept a. Loading")).toBeOnTheScreen();
  await act(async () => {
    specLands();
    await Promise.resolve();
  });
  await started("a");
  expect(screen.queryByLabelText("Concept a. Loading")).toBeNull();
});

test("a predict passed over doesn't hold again when the reel loops", async () => {
  serve({ reels: reels("a"), quizAfter: [] });
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await frames(0, 20);
  const waiting = "Concept a. Waiting for your answer; tap to see it";
  await fireEvent.press(await screen.findByLabelText(waiting));
  await frames(30, 60);
  await waitFor(() => {
    expect(views("a")).toContain("finished");
  });
  await frames(100, 120);
  expect(screen.queryByLabelText(waiting)).toBeNull();
  expect(posts("/api/reels/answer")).toEqual([]);
});

// Owner, 2026-12-02: the feed's last card, caught up, offers a sprint, a live match and
// articles on what this visit watched (ADR-0058: opened as Home opens a card's).
const related = {
  articles: [
    {
      itemId: "6",
      title: "Caching at the edge",
      sourceName: "Acme",
      minutes: 7,
    },
    {
      itemId: "9",
      title: "Cache stampedes",
      sourceName: "Blog",
      minutes: null,
    },
  ],
};
const relatedReads = () =>
  fetchMock.mock.calls
    .filter(([url]) => url.startsWith(`${SITE}/api/reels/related?`))
    .map(([url, init]) => ({
      session: new URL(url).searchParams.get("session"),
      method: init?.method,
    }));

const toTheEnd = async (routes: Routes) => {
  serve({ reels: reels("a"), quizAfter: [] }, routes);
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  expect(relatedReads()).toEqual([]);
  await show(1);
  expect(await screen.findByText("You're caught up")).toBeOnTheScreen();
};

test("the feed ends caught up, with articles on what the visit watched", async () => {
  await toTheEnd({
    "GET /api/reels/related": () => Response.json(related),
  });
  expect(
    await screen.findByRole("link", { name: /^Caching at the edge/ }),
  ).toBeOnTheScreen();
  expect(relatedReads()).toEqual([{ session: sessions()[0], method: "GET" }]);
  expect(screen.getByText("Read related articles")).toBeOnTheScreen();
  expect(screen.getByText("Acme · 7 min")).toBeOnTheScreen();
  expect(screen.getByText("Blog")).toBeOnTheScreen();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await fireEvent.press(
    screen.getByRole("link", { name: /^Caching at the edge/ }),
  );
  expect(screen).toHavePathname("/read/6");
});

// The visit's views land first, so the reels just watched count toward the reading.
test("caught up, the reading waits for the visit's views to land", async () => {
  let land = (): void => undefined;
  const gate = new Promise<void>((done) => {
    land = done;
  });
  serve(
    { reels: reels("a"), quizAfter: [] },
    { "GET /api/reels/related": () => Response.json(related) },
    gate,
  );
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await show(1);
  expect(await screen.findByText("You're caught up")).toBeOnTheScreen();
  await act(async () => {
    await Promise.resolve();
  });
  expect(relatedReads()).toEqual([]);
  await act(async () => {
    land();
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(relatedReads()).toHaveLength(1);
  });
});

test("caught up, a sprint starts as Play starts one", async () => {
  await toTheEnd({
    "GET /api/reels/related": () => Response.json({ articles: [] }),
    "POST /api/quiz": () => Response.json({ attemptId: "40" }, { status: 201 }),
  });
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await fireEvent.press(
    screen.getByRole("button", { name: /^Test your knowledge/ }),
  );
  await waitFor(() => {
    expect(screen).toHavePathname("/quiz/40");
  });
  expect(posts("/api/quiz")).toEqual([{ game: "sprint" }]);
});

test("caught up, a sprint that can't start says why", async () => {
  await toTheEnd({
    "GET /api/reels/related": () => Response.json({ articles: [] }),
    "POST /api/quiz": () => new Response(null, { status: 403 }),
  });
  await fireEvent.press(
    screen.getByRole("button", { name: /^Test your knowledge/ }),
  );
  expect(
    await screen.findByText("Your plan doesn't include this game."),
  ).toBeOnTheScreen();
});

test("caught up, a battle opens the live fastest-finger match, as Play does", async () => {
  await toTheEnd({
    "GET /api/reels/related": () => Response.json({ articles: [] }),
  });
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await fireEvent.press(screen.getByRole("button", { name: /^Battle others/ }));
  expect(screen).toHavePathname("/live/fastest_finger");
});

test("caught up with nothing related, or for a guest, the reading goes", async () => {
  await toTheEnd({
    "GET /api/reels/related": () => Response.json({ articles: [] }),
  });
  await waitFor(() => {
    expect(relatedReads()).toHaveLength(1);
  });
  await waitFor(() => {
    expect(screen.queryByLabelText("Loading related reading")).toBeNull();
  });
  expect(screen.queryByText("Read related articles")).toBeNull();
  expect(
    screen.getByRole("button", { name: /^Test your knowledge/ }),
  ).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: /^Battle others/ }),
  ).toBeOnTheScreen();
});

test("caught up, related reading loads quietly and, failing, is left out", async () => {
  let land = (): void => undefined;
  const gate = new Promise<void>((done) => {
    land = done;
  });
  const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  serve({ reels: reels("a"), quizAfter: [] });
  const served = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/reels/related?")) {
      await gate;
      return new Response(null, { status: 503 });
    }
    return served?.(url, init) ?? new Response(null, { status: 404 });
  });
  await renderRouter("./app", { initialUrl: "/reels" });
  await started("a");
  await show(1);
  expect(
    await screen.findByLabelText("Loading related reading"),
  ).toBeOnTheScreen();
  await act(async () => {
    land();
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(screen.queryByLabelText("Loading related reading")).toBeNull();
  });
  expect(screen.queryByText("Read related articles")).toBeNull();
  expect(warn).toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: /^Battle others/ }),
  ).toBeOnTheScreen();
});
