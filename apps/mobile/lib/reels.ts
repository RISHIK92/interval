import {
  type Reel,
  ReelAnswerResult,
  type ReelAnswerBody,
  type ReelQuizBody,
  ReelQuizResponse,
  ReelRelatedResponse,
  ReelsResponse,
  type ReelViewBody,
  ReelViewResult,
} from "@interval/api-client";
import {
  Coverage,
  type GeometryClip,
  type Published,
  type Timing,
} from "@interval/video-core";
import { uuid } from "expo";
import { api, got } from "./api";
import { SITE } from "./auth";

// ADR-0064: Reels, the feed of concept videos with a quiz card closing each window,
// from the site's API. A session is one visit to the tab.

// Expo's native generator: Hermes has no crypto.randomUUID.
export const newSession = (): string => uuid.v4();

export const readReels = async (session: string) =>
  got(
    await api(`/api/reels?session=${encodeURIComponent(session)}`, {
      method: "GET",
    }),
    ReelsResponse,
    "reels",
  );

// Owner, 2026-12-02: articles on the concepts this visit watched, for the caught-up card
// (ADR-0058: each a deep link through the reader); none for a guest.
export const readRelated = async (session: string) =>
  got(
    await api(`/api/reels/related?session=${encodeURIComponent(session)}`, {
      method: "GET",
    }),
    ReelRelatedResponse,
    "reels related",
  );

const sendView = async (body: ReelViewBody) =>
  got(
    await api("/api/reels/view", { method: "POST", body }),
    ReelViewResult,
    "reel view",
  );

export const readReelQuiz = async (body: ReelQuizBody) =>
  got(
    await api("/api/reels/quiz", { method: "POST", body }),
    ReelQuizResponse,
    "reel quiz",
  );

export const answerReel = async (body: ReelAnswerBody) =>
  got(
    await api("/api/reels/answer", { method: "POST", body }),
    ReelAnswerResult,
    "reel answer",
  );

// What's been watched of one reel this visit. The screen keeps it, not the player, so a
// reel scrolled out of the list's window and back neither starts over nor sends its
// events again.
export type ReelWatch = {
  clock: number;
  coverage: Coverage;
  sent: { started: boolean; finished: boolean; skipped: boolean };
  // Predict beats answered: never asked again, a replay included.
  answered: Set<string>;
  // Predict beats passed over without an answer: asked again on a replay.
  passed: Set<string>;
};

// One visit to Reels (ADR-0064: a new seed each time it's opened): its session id, each
// reel's watch, and the view reports on their way, which a quiz card waits for so the
// window's last reel counts.
export function reelVisit(session: string) {
  const watches = new Map<string, ReelWatch>();
  const pending = new Set<Promise<void>>();
  return {
    session,
    watch(slug: string): ReelWatch {
      let watch = watches.get(slug);
      if (watch === undefined) {
        watch = {
          clock: 0,
          coverage: new Coverage(),
          sent: { started: false, finished: false, skipped: false },
          answered: new Set(),
          passed: new Set(),
        };
        watches.set(slug, watch);
      }
      return watch;
    },
    view(body: Omit<ReelViewBody, "session">): void {
      const sent: Promise<void> = sendView({ session, ...body })
        .then(
          () => undefined,
          (error: unknown) => {
            console.warn("reel view: not sent", error);
          },
        )
        .then(() => {
          pending.delete(sent);
        });
      pending.add(sent);
    },
    async flush(): Promise<void> {
      await Promise.all([...pending]);
    },
  };
}
export type ReelVisit = ReturnType<typeof reelVisit>;

// The feed with a quiz card after each reel quizAfter names; a card's slot is which
// card of the session it is, and it asks from the reels since the previous card.
export type ReelItem =
  | { kind: "reel"; key: string; reel: Reel; index: number }
  | { kind: "quiz"; key: string; slot: number; slugs: string[] };

export function feedItems(feed: ReelsResponse): ReelItem[] {
  const after = new Set(feed.quizAfter);
  const items: ReelItem[] = [];
  let window: string[] = [];
  let slot = 0;
  feed.reels.forEach((reel, index) => {
    items.push({ kind: "reel", key: `reel:${reel.slug}`, reel, index });
    window.push(reel.slug);
    if (after.has(index)) {
      // The contract takes at most 6 reels per card (windows are 4 to 6): a longer
      // window is the server's mistake, asked about its last 6.
      if (window.length > 6)
        console.warn(
          `reels: quiz card ${String(slot)} closes ${String(window.length)} reels; asking about the last 6`,
        );
      items.push({
        kind: "quiz",
        key: `quiz:${String(slot)}`,
        slot,
        slugs: window.slice(-6),
      });
      slot += 1;
      window = [];
    }
  });
  return items;
}

// A reel's published files sit under its base; a relative base is on the site.
export const mediaUrl = (reel: Reel, file: string): string =>
  `${reel.base.startsWith("/") ? SITE : ""}${reel.base}${file}`;

export const beatAudio = (reel: Reel, beatId: string): string | null => {
  const file = `audio/${beatId}.mp3`;
  return reel.files.includes(file) ? mediaUrl(reel, file) : null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

// The spec is checked by playback() (its schema); timing and clips have none in
// video-core, so their shape is checked here, where they come in.
const isTiming = (v: unknown): v is Timing =>
  isRecord(v) &&
  typeof v["total"] === "number" &&
  Array.isArray(v["beats"]) &&
  v["beats"].every(
    (b) =>
      isRecord(b) &&
      typeof b["id"] === "string" &&
      typeof b["start"] === "number" &&
      typeof b["duration"] === "number" &&
      Array.isArray(b["words"]),
  );

const isClip = (v: unknown): v is GeometryClip =>
  isRecord(v) &&
  typeof v["scene"] === "string" &&
  isRecord(v["box"]) &&
  Array.isArray(v["frames"]);

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
  return response.json();
}

// What playback() takes: spec.json, timing.json when the reel is voiced, its clips.
export async function readPublished(reel: Reel): Promise<Published> {
  const clipFiles = reel.files.filter(
    (f) => f.startsWith("clips/") && f.endsWith(".clip.json"),
  );
  const [spec, timing, clips] = await Promise.all([
    readJson(mediaUrl(reel, "spec.json")),
    reel.files.includes("timing.json")
      ? readJson(mediaUrl(reel, "timing.json"))
      : Promise.resolve(null),
    Promise.all(clipFiles.map((f) => readJson(mediaUrl(reel, f)))),
  ]);
  if (timing !== null && !isTiming(timing))
    throw new Error(`${reel.slug}: timing.json isn't a timing`);
  const bad = clips.findIndex((c) => !isClip(c));
  if (bad !== -1)
    throw new Error(`${reel.slug}: ${clipFiles[bad] ?? "a clip"} isn't a clip`);
  return { spec, timing, clips: clips.filter(isClip) };
}
