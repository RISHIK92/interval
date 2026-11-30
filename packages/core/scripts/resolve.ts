// `npx tsx scripts/resolve.ts <spec.json>`: the resolved (general, core) narration per beat and
// each geometry beat's resolved scene params, as JSON. The generate pipeline uses it to fact-check
// the text a learner hears and to call the Manim exporter with numeric params.
import { readFileSync } from "node:fs";
import { Explainer, Learner, estimateTiming, personalize } from "../src/index.ts";

const spec = Explainer.parse(JSON.parse(readFileSync(process.argv[2]!, "utf8")));
const res = personalize(spec, Learner.parse({ level: "core", domain: "general" }));
const t = estimateTiming(res);
console.log(
  JSON.stringify({
    seconds: Math.round(t.total * 10) / 10,
    beats: res.beats.map((b) => ({ id: b.id, kind: b.visual.kind, narration: b.narration, words: b.words.length })),
    geometry: res.beats.flatMap((b) => (b.visual.kind === "geometry" ? [{ beat: b.id, scene: b.visual.scene, params: b.visual.params }] : [])),
  }),
);
