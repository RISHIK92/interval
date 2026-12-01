// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Reel, ReelViewBody } from "@interval/api-client";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ReelRecord } from "./feed";
import { ReelPlayer } from "./ReelPlayer";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Tests run from apps/web: a published, voiced video with a predict beat.
const published = (file: string): unknown =>
  JSON.parse(
    readFileSync(
      path.resolve("../../video/examples/generated/caching", file),
      "utf8",
    ),
  );
const timing = published("timing.json") as {
  beats: { id: string; start: number }[];
};

const reel: Reel = {
  slug: "caching",
  name: "Caching",
  version: "0123456789ab",
  seconds: 60,
  base: "/media/videos/caching/0123456789ab",
  files: ["spec.json", "timing.json", "audio/hook.mp3", "audio/predict.mp3"],
};

let posts: { url: string; body: unknown }[] = [];
function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  if (init?.method === "POST") {
    posts.push({
      url,
      body: JSON.parse(typeof init.body === "string" ? init.body : "null"),
    });
    return Promise.resolve(
      Response.json({ correct: true, correctOption: 1, explain: "" }),
    );
  }
  if (url === "/media/videos/caching/0123456789ab/spec.json")
    return Promise.resolve(Response.json(published("spec.json")));
  if (url === "/media/videos/caching/0123456789ab/timing.json")
    return Promise.resolve(Response.json(timing));
  return Promise.resolve(new Response(null, { status: 404 }));
}

// Audio as the player drives it: where each play() started, and pauses.
class FakeAudio {
  static made: FakeAudio[] = [];
  src = "";
  preload = "";
  muted = false;
  paused = true;
  currentTime = 0;
  duration = Number.NaN;
  ended = false;
  loads = 0;
  starts: number[] = [];
  // The browser's autoplay rule: no sound before a tap.
  static refuse = false;
  constructor() {
    FakeAudio.made.push(this);
  }
  play() {
    this.starts.push(this.currentTime);
    if (FakeAudio.refuse)
      return Promise.reject(new DOMException("No tap yet", "NotAllowedError"));
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  load() {
    this.loads += 1;
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
}
const audio = (beat: string) =>
  FakeAudio.made.find((a) => a.src.endsWith(`/audio/${beat}.mp3`));

let root: Root;
let host: HTMLElement;
let clock = 0;
let queued: FrameRequestCallback[] = [];
let records = new Map<string, ReelRecord>();
const onView = vi.fn<(body: ReelViewBody) => void>();
const onMuted = vi.fn<(muted: boolean) => void>();
const cancelFrame = vi.fn(() => {
  queued = [];
});
beforeEach(() => {
  posts = [];
  records = new Map();
  onView.mockReset();
  onMuted.mockReset();
  cancelFrame.mockClear();
  FakeAudio.made = [];
  FakeAudio.refuse = false;
  clock = 0;
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  // Frames run when the test says, a quarter second each (one loop runs at a time).
  queued = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    queued.push(cb);
    return queued.length;
  });
  vi.stubGlobal("cancelAnimationFrame", cancelFrame);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

const tick = () => new Promise((done) => setTimeout(done, 5));
async function render(active: boolean, muted = false) {
  await act(async () => {
    root.render(
      <ReelPlayer
        reel={reel}
        session="3f2b8a2e-6f0c-4d6c-9d1e-2a1b3c4d5e6f"
        active={active}
        muted={muted}
        onMuted={onMuted}
        onView={onView}
        records={records}
      />,
    );
    await tick();
  });
}
const events = () => onView.mock.calls.map(([body]) => body);
// Runs frames until `done`, checking after each.
async function until(done: () => boolean) {
  for (let i = 0; i < 2000 && !done(); i += 1)
    await act(async () => {
      const run = queued;
      queued = [];
      clock += 250;
      for (const cb of run) cb(clock);
      await tick();
    });
  expect(done()).toBe(true);
}
const seconds = () =>
  Number(
    host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow"),
  );

test("mounted out of view, it preloads each voiced beat's audio and waits", async () => {
  await render(false);
  expect(FakeAudio.made.map((a) => [a.src, a.preload])).toEqual([
    ["/media/videos/caching/0123456789ab/audio/hook.mp3", "auto"],
    ["/media/videos/caching/0123456789ab/audio/predict.mp3", "auto"],
  ]);
  expect(host.querySelector("svg")).not.toBeNull();
  expect(audio("hook")?.starts).toEqual([]);
});

test("each beat's audio starts as the clock crosses its start; Pause stops it", async () => {
  await render(true);
  await until(() => (audio("hook")?.starts.length ?? 0) > 0);
  expect(audio("hook")?.starts[0]).toBeLessThan(0.3);
  expect(audio("hook")?.paused).toBe(false);
  const pause = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Pause Caching"]',
  );
  act(() => {
    pause?.click();
  });
  expect(audio("hook")?.paused).toBe(true);
  expect(
    host.querySelector('button[aria-label="Play Caching"]'),
  ).not.toBeNull();
});

test("it holds before a predict beat's answer; a tap answers once and plays on", async () => {
  await render(true);
  const hint = () => host.textContent.includes("Pick an answer");
  await until(hint);
  const predict = timing.beats.find((b) => b.id === "predict");
  expect(seconds()).toBeGreaterThanOrEqual(Math.floor(predict?.start ?? 0));
  // The predict beat's narration started from its start, and is silent while held.
  expect(audio("predict")?.starts[0]).toBeLessThan(0.3);
  expect(audio("predict")?.paused).toBe(true);
  const held = seconds();
  await act(async () => {
    await tick();
  });
  expect(seconds()).toBe(held);

  const option = host.querySelector<SVGElement>('[data-choice="predict:1"]');
  await act(async () => {
    option?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
  });
  expect(posts).toEqual([
    {
      url: "/api/reels/answer",
      body: {
        session: "3f2b8a2e-6f0c-4d6c-9d1e-2a1b3c4d5e6f",
        slot: null,
        key: "caching:p:predict",
        chosen: 1,
      },
    },
  ]);
  await until(() => !hint() && seconds() > held + 1);
  // A second tap on an option is not a second answer.
  await act(async () => {
    host
      .querySelector('[data-choice="predict:0"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
  });
  expect(posts).toHaveLength(1);
});

// AI-1: the reel is a model-drafted explainer, and says so on screen.
test("the reel is tagged as an AI explainer", async () => {
  await render(false);
  expect(host.textContent).toContain("AI explainer");
});

// A player dropped and made again (swiped far away and back) continues the record.
test("remounted, it continues the reel's record: one start, the seconds kept", async () => {
  await render(true);
  await until(() => seconds() >= 3);
  act(() => {
    root.unmount();
  });
  const skipped = events().find((e) => e.event === "skipped");
  expect(skipped?.played).toBeGreaterThan(2);
  root = createRoot(host);
  await render(true);
  await until(() => seconds() >= 1);
  await render(false);
  expect(events().filter((e) => e.event === "started")).toHaveLength(1);
  const last = events().at(-1);
  expect(last?.event).toBe("progress");
  expect(last?.played).toBeGreaterThanOrEqual(skipped?.played ?? Infinity);
});

test("audio refused before a tap: muted and playing on; unmuted, it sounds at once", async () => {
  FakeAudio.refuse = true;
  await render(true);
  await until(() => onMuted.mock.calls.length > 0);
  expect(onMuted).toHaveBeenCalledWith(true);
  FakeAudio.refuse = false;
  await render(true, true);
  const refused = audio("hook")?.starts.length ?? 0;
  await until(() => seconds() >= 1);
  // Muted: not asked again (it would be refused again).
  expect(audio("hook")?.starts).toHaveLength(refused);
  await render(true, false);
  await until(() => (audio("hook")?.starts.length ?? 0) > refused);
  expect(audio("hook")?.paused).toBe(false);
  expect(audio("hook")?.starts.at(-1)).toBeGreaterThan(0.5);
});

test("unmounted, it stops its frames and releases its audio", async () => {
  await render(true);
  await until(() => (audio("hook")?.starts.length ?? 0) > 0);
  act(() => {
    root.unmount();
  });
  expect(cancelFrame).toHaveBeenCalled();
  for (const a of FakeAudio.made) {
    expect(a.paused).toBe(true);
    expect(a.src).toBe("");
    expect(a.loads).toBeGreaterThan(0);
  }
  root = createRoot(host);
});
