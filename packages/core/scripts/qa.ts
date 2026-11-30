// Frame-level QA: `npx tsx scripts/qa.ts <spec.json> [--clips '{"HashRing":"path/clip.json"}']`.
// Renders frame() at every diagram step's start and every beat's midpoint, for each
// scenario x level, and flags: text nodes that overlap each other or leave the canvas (overlap,
// offcanvas), text piled on a shape (clutter), shapes or labels that do not fit (offcanvas,
// crowded: repeated shapes), and a beat whose visual stays empty after its header (blank-visual).
// Prints {"ok", "frames", "issues": [...]} as JSON.
import { readFileSync } from "node:fs";
import { Explainer, Learner, diagramBox, diagramState, estimateTiming, frame, measure, personalize, shapeBox, withLead } from "../src/index.ts";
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

// Does the visual area (below the header, above the captions) hold anything drawn yet?
function visualNodes(nodes: Node[], sy: number, lo = 330, hi = 1600): number {
  let n = 0;
  const inside = (y: number) => y >= lo * sy && y <= hi * sy;
  const walk = (ns: Node[], op: number) => {
    for (const x of ns) {
      if (x.t === "group") walk(x.children, op * (x.opacity ?? 1));
      else if (op * ((x as { opacity?: number }).opacity ?? 1) < 0.2) continue;
      else if (x.t === "text") {
        if (x.reveal !== undefined && x.reveal <= 0.05) continue;
        if (inside(x.y)) n++;
      } else if (x.t === "circle") {
        if (inside(x.cy)) n++;
      } else if (x.t === "path") {
        if (x.draw !== undefined && x.draw <= 0.05) continue;
        const nums = (x.d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
        for (let i = 1; i < nums.length; i += 2) if (inside(nums[i]!)) { n++; break; }
      }
    }
  };
  walk(nodes, 1);
  return n;
}
const CLUTTER_MAX = 2; // foreign text nodes allowed over one shape's box
// A repeated shape's copies: ids "<group><n>" and "<group>-more".
const groups = new Set<string>();
for (const b of spec.beats) if (b.visual.kind === "diagram") for (const sh of b.visual.diagram.shapes) if (sh.repeat) groups.add(sh.id);
const groupOf = (id: string) => [...groups].find((g) => id === `${g}-more` || new RegExp(`^${g}\\d+$`).test(id));

const seen = new Set<string>();
const BLANK_AFTER = 1.5; // s a beat's visual may stay empty after the beat starts
for (const sc of spec.scenarios) {
  for (const level of ["intro", "core", "deep"] as const) {
    const res = personalize(spec, Learner.parse({ level, domain: sc.domain }));
    const timing = estimateTiming(res);
    const times: [string, number, "step" | "mid" | "start" | "blank"][] = [];
    for (const bt of timing.beats) {
      const beat = res.beats.find((b) => b.id === bt.id)!;
      times.push([bt.id, bt.start + 0.15, "start"]);
      times.push([bt.id, bt.start + bt.duration / 2, "mid"]);
      if (beat.header !== undefined && beat.mode === "full" && bt.duration > BLANK_AFTER + 0.5) times.push([bt.id, bt.start + BLANK_AFTER, "blank"]);
      if (beat.visual.kind === "diagram") for (const s of beat.visual.steps) times.push([bt.id, bt.words[Math.min(s.at, bt.words.length - 1)]!.start + 0.9, "step"]);
    }
    for (const [id, t, why] of times) {
      const list = frame(res, timing, t, { clips });
      frames++;
      const bx = boxes(list.nodes);
      const beat = res.beats.find((b) => b.id === id)!;
      const bt = timing.beats.find((b) => b.id === id)!;
      const rec = (kind: string, message: string) => {
        const key = `${id}|${kind}|${message}`;
        if (seen.has(key)) return;
        seen.add(key);
        issues.push({ beat: id, t: Math.round(t * 100) / 100, scenario: sc.id, level, kind, message });
      };
      if (why === "blank" && visualNodes(list.nodes, list.height / 1920) === 0)
        rec("blank-visual", `the visual area is still empty ${BLANK_AFTER}s after the beat starts (${beat.visual.kind}); make the first step/line/card/item show something and anchor it to one of the first 3 narration words (at 0..2)`);
      if (why === "start" && beat.header !== undefined && beat.mode === "full" && beat.visual.kind === "diagram") {
        const first = beat.visual.steps[0]!;
        const late = bt.words[Math.min(first.at, bt.words.length - 1)]!.start - bt.start;
        if (late > BLANK_AFTER && !(first.show ?? []).length) rec("blank-visual", `the first step of the diagram only starts at word ${first.at} (${late.toFixed(1)}s in) and shows no shape; put the shapes in a step at 0..2`);
      }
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
      if (beat.visual.kind === "diagram" && why !== "blank") {
        const v = beat.visual;
        const area = diagramBox(list.width, list.height);
        const shown = diagramState(v, withLead(beat, bt), t).shown;
        const visible = v.diagram.shapes.filter((sh) => shown.has(sh.id));
        for (const sh of visible) {
          const b = shapeBox(area, sh);
          const g = groupOf(sh.id);
          const where = g !== undefined ? `copy ${sh.id} of the repeated shape ${g}` : `shape ${sh.id}`;
          if (b.x < area.x - 1 || b.x + b.w > area.x + area.w + 1 || b.y < area.y - 1 || b.y + b.h > area.y + area.h + 1)
            rec("offcanvas", `${where} leaves the diagram area; ${g !== undefined ? `keep ${g}'s at+size box inside the 24x16 grid` : "move it inside the grid"}`);
          // Copies are squeezed to fit their box: their label must still fit across them.
          if (g !== undefined && sh.kind !== "note") {
            const w = measure(sh.label, 14, "sans", 700);
            if (w > b.w + 6) rec("crowded", `label "${sh.label}" is wider than its copy of ${g} (${Math.round(b.w)}px); there are too many copies for the width: widen ${g}'s size box, use dir "column", shorten the label, or lower repeat.max`);
          }
          // Clutter: text that is not this shape's own label but sits over its box.
          const foreign = bx.filter((x) => {
            if (sh.label.includes(x.text) || x.text.includes(sh.label)) return false;
            const ox = Math.min(x.x1, b.x + b.w) - Math.max(x.x0, b.x);
            const oy = Math.min(x.y1, b.y + b.h) - Math.max(x.y0, b.y);
            return ox > 4 && oy > 6 && (ox * oy) / Math.max(1, (x.x1 - x.x0) * (x.y1 - x.y0)) > 0.3;
          });
          if (foreign.length > CLUTTER_MAX)
            rec("clutter", `${foreign.length} text nodes sit over ${where} (${foreign.slice(0, 3).map((x) => `"${x.text}"`).join(", ")}); show fewer labels at once, hide earlier ones or move the shape`);
        }
      }
    }
  }
}
console.log(JSON.stringify({ ok: issues.length === 0, frames, issues: issues.slice(0, 30) }));
