// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Reel } from "@interval/api-client";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ReelsFeed } from "./ReelsFeed";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Tests run from apps/web.
const spec: unknown = JSON.parse(
  readFileSync(
    path.resolve("../../video/examples/generated/caching/spec.json"),
    "utf8",
  ),
);

const reel = (slug: string): Reel => ({
  slug,
  name: `Reel ${slug}`,
  version: "0123456789ab",
  seconds: 30,
  base: `/media/videos/${slug}/0123456789ab/`,
  files: ["spec.json"],
});

type Call = { url: string; body: unknown };
let posts: Call[] = [];
let fetched: string[] = [];
let quizzes: Record<number, unknown> = {};
let quizFails = 0;
// The bodies sent with keepalive (they outlive a page being left).
let keptAlive: unknown[] = [];

// The feed's items: a, quiz 0, b, c, quiz 1, d.
function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  fetched.push(url);
  if (init?.method === "POST") {
    const body: unknown = JSON.parse(
      typeof init.body === "string" ? init.body : "null",
    );
    posts.push({ url, body });
    if (init.keepalive === true) keptAlive.push(body);
    if (url === "/api/reels/quiz") {
      const { slot } = body as { slot: number };
      if (quizFails > 0) {
        quizFails -= 1;
        return Promise.resolve(new Response(null, { status: 500 }));
      }
      return Promise.resolve(
        Response.json({ question: quizzes[slot] ?? null }),
      );
    }
    if (url === "/api/reels/answer")
      return Promise.resolve(
        Response.json({
          correct: true,
          correctOption: 1,
          explain: "Reads hit the cache first.",
        }),
      );
    return Promise.resolve(Response.json({ qualified: false }));
  }
  if (url.startsWith("/api/reels?session="))
    return Promise.resolve(
      Response.json({
        reels: ["a", "b", "c", "d"].map(reel),
        quizAfter: [0, 2],
      }),
    );
  if (url.endsWith("/spec.json")) return Promise.resolve(Response.json(spec));
  return Promise.resolve(new Response(null, { status: 404 }));
}

// Which item is on screen is the test's to say.
let observed: Element[] = [];
let onSeen: IntersectionObserverCallback = () => undefined;
class FakeObserver {
  constructor(callback: IntersectionObserverCallback) {
    onSeen = callback;
  }
  observe(el: Element) {
    observed.push(el);
  }
  disconnect() {
    observed = [];
  }
}

const item = (host: HTMLElement, i: number) =>
  host.querySelector<HTMLElement>(`[data-item="${String(i)}"]`);

async function show(i: number) {
  const target = observed.find(
    (el) => el instanceof HTMLElement && el.dataset["item"] === String(i),
  );
  if (target === undefined) throw new Error(`item ${String(i)} not observed`);
  await act(async () => {
    onSeen(
      [
        {
          target,
          isIntersecting: true,
          intersectionRatio: 1,
        } as unknown as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    );
    await settle();
  });
}

const settle = () => new Promise((done) => setTimeout(done, 60));
async function until(done: () => boolean) {
  for (let i = 0; i < 50 && !done(); i += 1) await act(settle);
  expect(done()).toBe(true);
}

let root: Root;
let host: HTMLElement;
beforeEach(async () => {
  posts = [];
  fetched = [];
  quizzes = {};
  quizFails = 0;
  keptAlive = [];
  // A new visit: its history entry has no session yet.
  window.history.replaceState(null, "");
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
    window.setTimeout(() => {
      cb(performance.now());
    }, 10),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    window.clearTimeout(id);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<ReelsFeed />);
    await settle();
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

test("the reels come in order with a card after each window", () => {
  const items = [...host.querySelectorAll<HTMLElement>("[data-item]")];
  expect(items).toHaveLength(6);
  expect(
    items.map((el) =>
      el.querySelector('[aria-label="Quiz"]') !== null
        ? "quiz"
        : (el.querySelector("section")?.getAttribute("aria-label") ??
          el.textContent),
    ),
  ).toEqual(["Reel a", "quiz", "Reel b", "Reel c", "quiz", "Reel d"]);
  // The first reel, the next two preloaded: their specs fetched; d isn't yet.
  const specs = fetched.filter((url) => url.endsWith("spec.json"));
  expect(specs.sort()).toEqual([
    "/media/videos/a/0123456789ab/spec.json",
    "/media/videos/b/0123456789ab/spec.json",
    "/media/videos/c/0123456789ab/spec.json",
  ]);
  const session = /session=([^&]+)/.exec(fetched[0] ?? "")?.[1];
  expect(session).toMatch(/^[0-9a-f-]{36}$/);
});

test("the reel in view plays and says so; left early, it was skipped", async () => {
  const views = () =>
    posts.filter((p) => p.url === "/api/reels/view").map((p) => p.body);
  const sent = (slug: string, event: string) =>
    views().some((v) => {
      const body = v as { slug: string; event: string };
      return body.slug === slug && body.event === event;
    });
  await show(0);
  await until(() => sent("a", "started"));
  expect(views()).toEqual([
    expect.objectContaining({
      slug: "a",
      version: "0123456789ab",
      event: "started",
    }),
  ]);
  await show(2);
  expect(sent("a", "skipped")).toBe(true);
  await until(() => sent("b", "started"));
  const [first] = views() as { session: string; played: number }[];
  expect(first?.session).toMatch(/^[0-9a-f-]{36}$/);
});

test("a card with no question is dropped; one with a question is asked and answered", async () => {
  quizzes = {
    1: {
      key: "caching:q:0",
      slug: "c",
      conceptName: "Caching",
      stem: "Where do reads go first?",
      options: ["The database", "The cache"],
      citation: "Reads check the cache before the database.",
    },
  };
  await show(1);
  await until(() => item(host, 1)?.hidden === true);
  expect(posts).toContainEqual({
    url: "/api/reels/quiz",
    body: expect.objectContaining({ slot: 0, slugs: ["a"] }) as unknown,
  });
  expect(item(host, 1)?.hidden).toBe(true);

  await show(4);
  await until(
    () => item(host, 4)?.textContent.includes("Where do reads") === true,
  );
  expect(posts).toContainEqual({
    url: "/api/reels/quiz",
    body: expect.objectContaining({ slot: 1, slugs: ["b", "c"] }) as unknown,
  });
  const card = item(host, 4);
  expect(card?.hidden).toBe(false);
  expect(card?.textContent).toContain("Where do reads go first?");
  // AI-1: the question says a model drafted it.
  expect(card?.textContent).toContain("AI-drafted");
  // AI-3: with the source line it rests on.
  expect(card?.querySelector("blockquote")?.textContent).toBe(
    "\u201cReads check the cache before the database.\u201d",
  );
  const option = [...(card?.querySelectorAll("button") ?? [])].find((b) =>
    b.textContent.includes("The cache"),
  );
  await act(async () => {
    option?.click();
    await settle();
  });
  await until(() => item(host, 4)?.textContent.includes("Right.") === true);
  expect(posts).toContainEqual({
    url: "/api/reels/answer",
    body: expect.objectContaining({
      slot: 1,
      key: "caching:q:0",
      chosen: 1,
    }) as unknown,
  });
  expect(card?.textContent).toContain("Right.");
  expect(card?.textContent).toContain("Reads hit the cache first.");
  expect(card?.textContent).toContain("Correct answer");
});

test("j and ArrowDown move to the next item shown, k back", async () => {
  const scrolled: string[] = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push((this as HTMLElement).dataset["item"] ?? "");
  };
  await show(0);
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "j" }));
  });
  await show(2);
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" }));
  });
  expect(scrolled).toEqual(["1", "3", "1"]);
});

// A session is one visit (owner, 2026-12-01): its history entry keeps the id, so a
// reload asks for the same feed; a new visit to Reels gets a new one.
test("a reload keeps the visit's session; a new visit starts another", async () => {
  const first = /session=([^&]+)/.exec(fetched[0] ?? "")?.[1];
  expect(
    (window.history.state as Record<string, unknown> | null)?.[
      "ivReelsSession"
    ],
  ).toBe(first);
  const remount = async () => {
    act(() => {
      root.unmount();
    });
    root = createRoot(host);
    fetched = [];
    await act(async () => {
      root.render(<ReelsFeed />);
      await settle();
    });
    return /session=([^&]+)/.exec(
      fetched.find((u) => u.startsWith("/api/reels?")) ?? "",
    )?.[1];
  };
  expect(await remount()).toBe(first); // the same entry: a reload
  window.history.replaceState(null, "");
  const next = await remount(); // a new entry: a new visit
  expect(next).toMatch(/^[0-9a-f-]{36}$/);
  expect(next).not.toBe(first);
});

test("leaving the page sends the reel's view with keepalive", async () => {
  await show(0);
  await until(() => posts.some((p) => p.url === "/api/reels/view"));
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(keptAlive).toContainEqual(
    expect.objectContaining({ slug: "a", event: "skipped" }),
  );
});

test("only the reel in view plays", async () => {
  const playing = () =>
    [...host.querySelectorAll("section[data-playing]")].map((el) =>
      el.getAttribute("aria-label"),
    );
  await show(0);
  await until(() => playing().length > 0);
  expect(playing()).toEqual(["Reel a"]);
  await show(2);
  await until(() => playing()[0] === "Reel b");
  expect(playing()).toEqual(["Reel b"]);
});

test("a quiz card that failed to load offers Try again, which asks again", async () => {
  quizFails = 1;
  await show(1);
  await until(
    () => item(host, 1)?.textContent.includes("didn't load") === true,
  );
  const again = [...(item(host, 1)?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === "Try again",
  );
  await act(async () => {
    again?.click();
    await settle();
  });
  await until(() => item(host, 1)?.hidden === true);
  expect(posts.filter((p) => p.url === "/api/reels/quiz")).toHaveLength(2);
});

test("on a dropped card, ArrowDown still moves on", async () => {
  const scrolled: string[] = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push((this as HTMLElement).dataset["item"] ?? "");
  };
  await show(1);
  await until(() => item(host, 1)?.hidden === true);
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
  });
  expect(scrolled).toEqual(["2", "0"]);
});
