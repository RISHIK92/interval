import type { Reel } from "@interval/api-client";
import type { GeometryClip, Published } from "@interval/video-core";
import { z } from "zod";

// What a reel needs to play, from the files published under its base (ADR-0064,
// video/docs/publishing.md): spec.json, timing.json when voiced, its clips, and one mp3
// per voiced beat.
const Timing = z.object({
  total: z.number().nonnegative(),
  beats: z.array(
    z.object({
      id: z.string(),
      start: z.number().nonnegative(),
      duration: z.number().nonnegative(),
      words: z.array(z.object({ start: z.number(), end: z.number() })),
    }),
  ),
});

// A clip's outer shape is checked here; its nodes are the published pipeline's own
// display-list output, drawn as they come (frame() places them).
const Clip = z.object({
  scene: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
  fps: z.number().positive(),
  duration: z.number().nonnegative(),
  box: z.object({ w: z.number(), h: z.number() }),
  frames: z.array(
    z.object({
      t: z.number(),
      nodes: z.array(z.looseObject({ t: z.string() })),
    }),
  ),
});

const url = (reel: Reel, file: string) =>
  `${reel.base.replace(/\/*$/, "/")}${file}`;

// The voiced beats' audio: beat id → its mp3's URL.
export function audioFiles(reel: Reel): Map<string, string> {
  const audio = new Map<string, string>();
  for (const file of reel.files) {
    const m = /^audio\/(.+)\.mp3$/.exec(file);
    if (m?.[1] !== undefined) audio.set(m[1], url(reel, file));
  }
  return audio;
}

export async function loadPublished(
  reel: Reel,
  signal: AbortSignal,
): Promise<Published> {
  const json = async (file: string): Promise<unknown> => {
    const res = await fetch(url(reel, file), { signal });
    if (!res.ok)
      throw new Error(`${file} of ${reel.slug}: HTTP ${String(res.status)}`);
    return res.json();
  };
  const clipFiles = reel.files.filter(
    (f) => f.startsWith("clips/") && f.endsWith(".clip.json"),
  );
  const [spec, timing, clips] = await Promise.all([
    json("spec.json"),
    reel.files.includes("timing.json")
      ? json("timing.json").then((t) => Timing.parse(t))
      : Promise.resolve(null),
    Promise.all(
      clipFiles.map(async (f) => Clip.parse(await json(f)) as GeometryClip),
    ),
  ]);
  return { spec, timing, clips };
}
