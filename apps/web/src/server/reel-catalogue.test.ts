import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import type { FileStore, Reels } from "./ports";
import { catalogueEntry, syncCatalogue } from "./reel-catalogue";

// ADR-0064: a published video as the Reels catalogue keeps it.

const example = JSON.parse(
  readFileSync(
    new URL("../../../../video/examples/load-balancer.json", import.meta.url),
    "utf8",
  ),
) as Record<string, unknown>;
const quizItem = (stem: string, correct: number) => ({
  stem,
  options: ["one", "two", "three", "four"],
  correct,
  explain: `Because of {lb}: ${stem}`,
  beat: "the-math",
  citation: "quoted",
});
const spec = {
  ...example,
  quiz: [
    quizItem("What does a {lb} spread?", 1),
    quizItem("Second?", 0),
    quizItem("Third?", 2),
    quizItem("Fourth?", 3),
  ],
};
const VERSION = "796307257826";
const latest = { version: VERSION, published_at: "2026-12-01T19:25:02Z" };
const manifest = {
  concept: "load-balancer",
  title: "load-balancer",
  version: VERSION,
  status: "ready",
  video_seconds: 104.3,
  quiz: true,
  files: [
    "audio/hook.mp3",
    "clips/pool.clip.json",
    "load-balancer.mp4",
    "spec.json",
    "timing.json",
  ],
};
const hash12 = (s: string) =>
  createHash("sha256").update(s).digest("hex").slice(0, 12);

test("a ready video: its length, files to fetch and keyed questions, text filled", () => {
  const entry = catalogueEntry("load-balancer", latest, manifest, spec);
  expect(entry).toMatchObject({
    slug: "load-balancer",
    version: VERSION,
    seconds: 104.3,
    // Played live: the MP4 is never fetched.
    files: [
      "audio/hook.mp3",
      "clips/pool.clip.json",
      "spec.json",
      "timing.json",
    ],
  });
  expect(entry?.questions).toHaveLength(5);
  expect(entry?.questions[0]).toEqual({
    // Keyed by the stem as written, so it survives a new version of the video.
    key: `load-balancer:q:${hash12("What does a {lb} spread?")}`,
    kind: "quiz",
    stem: "What does a load balancer spread?",
    options: ["one", "two", "three", "four"],
    correct: 1,
    explain: "Because of load balancer: What does a load balancer spread?",
    beat: "the-math",
    // AI-3: the source line the question rests on, shown with it.
    citation: "quoted",
  });
  expect(entry?.questions[4]).toMatchObject({
    key: "load-balancer:p:predict-failover",
    kind: "predict",
    beat: "predict-failover",
    citation: null,
  });
});

test("two questions with the same key are refused", () => {
  expect(() =>
    catalogueEntry("load-balancer", latest, manifest, {
      ...spec,
      quiz: [
        quizItem("Same?", 0),
        quizItem("Same?", 1),
        quizItem("Third?", 2),
        quizItem("Fourth?", 3),
      ],
    }),
  ).toThrow(/share a key/);
});

test("a video that isn't ready is not shown", () => {
  expect(
    catalogueEntry(
      "load-balancer",
      latest,
      { ...manifest, status: "needs_review" },
      spec,
    ),
  ).toBeNull();
});

test("files that disagree or don't parse are refused", () => {
  expect(() => catalogueEntry("other", latest, manifest, spec)).toThrow(
    /manifest/,
  );
  expect(() =>
    catalogueEntry(
      "load-balancer",
      { version: "000000000000" },
      manifest,
      spec,
    ),
  ).toThrow(/latest/);
  expect(() =>
    catalogueEntry("load-balancer", latest, manifest, { beats: [] }),
  ).toThrow();
  expect(() =>
    catalogueEntry("load-balancer", { version: "nope" }, manifest, spec),
  ).toThrow();
});

test("the sync publishes ready videos, drops the rest and keeps what it couldn't read", async () => {
  const files = new Map<string, unknown>([
    ["media/videos/load-balancer/latest.json", latest],
    [`media/videos/load-balancer/${VERSION}/manifest.json`, manifest],
    [`media/videos/load-balancer/${VERSION}/spec.json`, spec],
    // Not ready.
    ["media/videos/draft/latest.json", latest],
    [
      `media/videos/draft/${VERSION}/manifest.json`,
      { ...manifest, concept: "draft", status: "needs_review" },
    ],
    [`media/videos/draft/${VERSION}/spec.json`, spec],
    // Its manifest is missing.
    ["media/videos/broken/latest.json", latest],
  ]);
  const media: FileStore = {
    put: () => Promise.reject(new Error("read only")),
    remove: () => Promise.reject(new Error("read only")),
    get: (key) => {
      const json = files.get(key);
      return Promise.resolve(
        json === undefined
          ? null
          : {
              body: new Blob([JSON.stringify(json)]).stream(),
              etag: null,
              size: null,
            },
      );
    },
  };
  const sync = vi.fn<Reels["sync"]>(() =>
    Promise.resolve({ upserted: 1, removed: 2 }),
  );
  const reels = {
    liveSlugs: () =>
      Promise.resolve(["broken", "draft", "load-balancer", "unpublished"]),
    sync,
  } as Pick<Reels, "liveSlugs" | "sync"> as Reels;
  const report = await syncCatalogue({ media, reels });
  expect(report).toMatchObject({
    upserted: 1,
    removed: 2,
    failed: [{ slug: "broken" }],
  });
  const [published, kept] = sync.mock.calls[0] ?? [];
  expect(published?.map((e) => e.slug)).toEqual(["load-balancer"]);
  expect(kept).toEqual(["broken"]);
});
