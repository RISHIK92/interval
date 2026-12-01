// `npx tsx workers/generate/scripts/keyframes.ts <spec.json>` (run with cwd packages/video-core): per beat, its start/end in
// the video and, for diagram beats, the time of each step and whether the step marks a failure or state change.
// Used by interval_generate/critic.py to pick frames to look at. Read-only use of packages/video-core.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const core = resolve(process.cwd(), "src/index.ts");
(async () => {
const { Explainer, Learner, estimateTiming, personalize, withLead } = await import(core);

const spec = Explainer.parse(JSON.parse(readFileSync(process.argv[2]!, "utf8")));
const res = personalize(spec, Learner.parse({ level: "core", domain: "general" }));
const t = estimateTiming(res);
const beats = res.beats.map((b: any) => {
  const bt = t.beats.find((x: any) => x.id === b.id)!;
  const out: any = { id: b.id, kind: b.visual.kind, narration: b.narration, start: bt.start, end: bt.start + bt.duration, steps: [] };
  if (b.visual.kind === "diagram") {
    const w = withLead(b, bt);
    out.steps = b.visual.steps.map((s: any) => ({
      t: w.lead !== undefined && s.at === w.lead.at ? w.lead.t : w.words[Math.min(s.at, w.words.length - 1)].start,
      change: Boolean((s.state && s.state.length) || (s.cross && s.cross.length)),
      describe: s.describe ?? "",
    }));
  }
  return out;
});
console.log(JSON.stringify({ total: t.total, beats }));
})();
