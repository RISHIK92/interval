// Draw a geometry clip through core frame(): tsx preview/frames.ts <clip.json> <out.json> t1 t2 ...
// Writes the DisplayLists at those beat-local times; preview/render.py rasterises them to PNG.
import { readFileSync, writeFileSync } from "node:fs";
import { frame, type GeometryClip, type Resolved, type Timing } from "@interval/video-core";

const [clipPath, outPath, ...ts] = process.argv.slice(2);
const clip = JSON.parse(readFileSync(clipPath!, "utf8")) as GeometryClip;
const dur = clip.duration + 1;
const resolved = {
  concept: "preview", title: "preview", family: "system-design", scenario: "general", theme: "light",
  reducedMotion: false, language: "en", sources: [],
  beats: [{
    id: "geo", priority: 1, levels: ["intro", "core", "deep"], narration: "preview", describe: "preview",
    mode: "full", slow: false, words: ["preview"], header: { tag: "preview", title: clip.scene },
    visual: { kind: "geometry", scene: clip.scene, params: clip.params },
  }],
} as unknown as Resolved;
const timing: Timing = { total: dur + 5, beats: [{ id: "geo", start: 0, duration: dur + 5, words: [{ start: 0, end: 1 }] }] };
const lists = ts.map((t) => frame(resolved, timing, Number(t), { clips: { [clip.scene]: clip } }));
writeFileSync(outPath!, JSON.stringify(lists));
