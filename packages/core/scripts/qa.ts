// Frame-level QA: `npx tsx scripts/qa.ts <spec.json> [--clips '{"HashRing":"path/clip.json"}']`.
// Renders frame() at every diagram step's start and every beat's midpoint, for each
// scenario x level, and flags text nodes that overlap each other or leave the canvas.
// Prints {"ok", "frames", "issues": [...]} as JSON.
import { readFileSync } from "node:fs";
import { Explainer, Learner, estimateTiming, frame, measure, personalize } from "../src/index.ts";
import type { GeometryClip, Node } from "../src/index.ts";

type Issue = { beat: string; t: number; scenario: string; level: string; kind: string; message: string };
const file = process.argv[2];
if (!file) throw new Error("usage: qa.ts <spec.json> [--clips json]");
const ci = process.argv.indexOf("--clips");
const clips: Record<string, GeometryClip> = {};
if (ci > 0) for (const [k, p] of Object.entries(JSON.parse(process.argv[ci + 1]!) as Record<string, string>)) clips[k] = JSON.parse(readFileSync(p, "utf8"));

const spec = Explainer.parse(JSON.parse(readFileSync(file, "utf8")));
const issues: Issue[] = [];
let frames = 0;
type Box = { x0: number; y0: number; x1: number; y1: number; text: string };

function boxes(nodes: Node[], dx = 0, dy = 0, op = 1, outBoxes: Box[] = []): Box[] {
  for (const n of nodes) {
    if (n.t === "group") boxes(n.children, dx + (n.translate?.[0] ?? 0), dy + (n.translate?.[1] ?? 0), op * (n.opacity ?? 1), outBoxes);
    else if (n.t === "text") {
      if (op * (n.opacity ?? 1) < 0.3 || (n.reveal !== undefined && n.reveal < 0.95)) continue; // fading/wiping in: judged once settled
      const w = measure(n.text, n.size, n.font, n.weight);
      const x0 = n.anchor === "middle" ? n.x - w / 2 : n.x;
      outBoxes.push({ x0: x0 + dx, y0: n.y - n.size * 0.8 + dy, x1: x0 + w + dx, y1: n.y + n.size * 0.22 + dy, text: n.text });
    }
  }
  return outBoxes;
}

const seen = new Set<string>();
for (const sc of spec.scenarios) {
  for (const level of ["intro", "core", "deep"] as const) {
    const res = personalize(spec, Learner.parse({ level, domain: sc.domain }));
    const timing = estimateTiming(res);
    const times: [string, number][] = [];
    for (const bt of timing.beats) {
      const beat = res.beats.find((b) => b.id === bt.id)!;
      times.push([bt.id, bt.start + bt.duration / 2]);
      if (beat.visual.kind === "diagram") for (const s of beat.visual.steps) times.push([bt.id, bt.words[Math.min(s.at, bt.words.length - 1)]!.start + 0.9]);
    }
    for (const [id, t] of times) {
      const list = frame(res, timing, t, { clips });
      frames++;
      const bx = boxes(list.nodes);
      const rec = (kind: string, message: string) => {
        const key = `${id}|${kind}|${message}`;
        if (seen.has(key)) return;
        seen.add(key);
        issues.push({ beat: id, t: Math.round(t * 100) / 100, scenario: sc.id, level, kind, message });
      };
      for (const b of bx) {
        const m = 4;
        if (b.x0 < -m || b.y0 < -m || b.x1 > list.width + m || b.y1 > list.height + m) rec("offcanvas", `text "${b.text}" leaves the ${list.width}x${list.height} canvas (x ${Math.round(b.x0)}..${Math.round(b.x1)}, y ${Math.round(b.y0)}..${Math.round(b.y1)}); shorten it`);
      }
      for (let i = 0; i < bx.length; i++)
        for (let j = i + 1; j < bx.length; j++) {
          const a = bx[i]!, b = bx[j]!;
          const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
          const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
          if (ox > 2 && oy > 4) {
            const small = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
            if ((ox * oy) / small > 0.1) rec("overlap", `text "${a.text}" overlaps "${b.text}"; move shapes apart, shorten labels or split the step`);
          }
        }
    }
  }
}
console.log(JSON.stringify({ ok: issues.length === 0, frames, issues: issues.slice(0, 30) }));
