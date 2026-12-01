import { createHash } from "node:crypto";
import { reelPredictKey } from "@interval/api-client";
import { Explainer, Learner, personalize } from "@interval/video-core";
import { z } from "zod";
import type {
  FileStore,
  ReelCatalogueEntry,
  ReelQuestionEntry,
  Reels,
} from "./ports";

// ADR-0064: a published video as the Reels catalogue keeps it, from the media bucket's
// files (video/docs/publishing.md): `latest.json` names the version; that version's
// `manifest.json` and `spec.json` give its length, files and questions.

const Version = z.string().regex(/^[0-9a-f]{12}$/);
const Latest = z.object({ version: Version });
const Manifest = z.object({
  concept: z.string(),
  version: Version,
  status: z.string(),
  video_seconds: z.number().positive(),
  files: z.array(z.string()),
});

// A quiz item's key stays the same while its stem does, across versions, so "never
// one answered right" survives a re-render that keeps the question.
const quizKey = (slug: string, stem: string): string =>
  `${slug}:q:${createHash("sha256").update(stem).digest("hex").slice(0, 12)}`;

// Null when the video isn't one to show (not ready: owner, ADR-0064). Throws when the
// files don't parse or don't agree.
export function catalogueEntry(
  slug: string,
  latest: unknown,
  manifest: unknown,
  spec: unknown,
): ReelCatalogueEntry | null {
  const { version } = Latest.parse(latest);
  const published = Manifest.parse(manifest);
  if (published.concept !== slug || published.version !== version)
    throw new Error(
      `${slug}: manifest is ${published.concept}@${published.version}, latest ${version}`,
    );
  if (published.status !== "ready") return null;
  const raw = Explainer.parse(spec);
  // As a reel plays (video-core's playback): the canonical variant, so the text
  // matches the narration.
  const shown = personalize(
    raw,
    Learner.parse({ level: "core", domain: "general" }),
  );
  const quiz: ReelQuestionEntry[] = (raw.quiz ?? []).map((item, i) => {
    const filled = shown.quiz?.[i] ?? item;
    return {
      key: quizKey(slug, item.stem),
      kind: "quiz",
      stem: filled.stem,
      options: filled.options,
      correct: filled.correct,
      explain: filled.explain,
      beat: item.beat,
      citation: item.citation,
    };
  });
  // Every predict beat of the spec, as playback lists them, filled where the canonical
  // variant plays it.
  const predicts: ReelQuestionEntry[] = raw.beats.flatMap((beat) => {
    if (beat.visual.kind !== "predict") return [];
    const played = shown.beats.find((b) => b.id === beat.id)?.visual;
    const visual = played?.kind === "predict" ? played : beat.visual;
    return [
      {
        key: reelPredictKey(slug, beat.id),
        kind: "predict",
        stem: visual.question,
        options: visual.options,
        correct: visual.answer,
        explain: visual.explain,
        beat: beat.id,
        citation: null,
      },
    ];
  });
  const questions = [...quiz, ...predicts];
  // A key names one question: two stems alike would share their right answers.
  const keys = new Set(questions.map((q) => q.key));
  if (keys.size !== questions.length)
    throw new Error(`${slug}: two questions share a key`);
  return {
    slug,
    version,
    seconds: published.video_seconds,
    // A reel plays live (owner, 2026-12-01): the rendered MP4 is never fetched, so it
    // isn't listed for preloading.
    files: published.files.filter((f) => !f.endsWith(".mp4")),
    questions,
  };
}

// Each live concept's published video, read from the media bucket and written to the
// catalogue. A concept with no latest.json, or whose video isn't ready, leaves it; one
// whose files can't be read or don't check keeps its row as it was (reported in
// `failed`), so a bad upload never empties the feed.
export async function syncCatalogue(deps: {
  media: FileStore;
  reels: Reels;
}): Promise<{
  upserted: number;
  removed: number;
  failed: { slug: string; error: string }[];
}> {
  const read = async (key: string): Promise<unknown> => {
    const got = await deps.media.get(key);
    if (got === null) return null;
    if (got === "unchanged") throw new Error(`${key}: unexpected "unchanged"`);
    return JSON.parse(await new Response(got.body).text()) as unknown;
  };
  const published: ReelCatalogueEntry[] = [];
  const failed: { slug: string; error: string }[] = [];
  for (const slug of await deps.reels.liveSlugs()) {
    const dir = `media/videos/${slug}`;
    try {
      const latest = await read(`${dir}/latest.json`);
      if (latest === null) continue;
      const { version } = Latest.parse(latest);
      const entry = catalogueEntry(
        slug,
        latest,
        await read(`${dir}/${version}/manifest.json`),
        await read(`${dir}/${version}/spec.json`),
      );
      if (entry !== null) published.push(entry);
    } catch (error) {
      failed.push({
        slug,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const written = await deps.reels.sync(
    published,
    failed.map((f) => f.slug),
  );
  return { ...written, failed };
}
