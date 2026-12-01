import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { diagramState, frame, withLead } from "./frame";
import { arrowKey, centre, diagramBox, edgePoint, shapeBox } from "./layout";
import { estimateTiming } from "./timing";
import { personalize } from "./personalize";
import { Explainer, Learner } from "./spec";
import { measure } from "./text";
import { inflate, rectsOverlap, segHitsRect, textRect, trimSeg } from "./place";
import type { Node } from "./display";

// The example has no arrow labels, so give every other arrow one (long enough to be awkward).
const spec = Explainer.parse(JSON.parse(readFileSync(new URL("../../../video/examples/load-balancer.json", import.meta.url), "utf8")));
for (const b of spec.beats) if (b.visual.kind === "diagram") b.visual.diagram.arrows.forEach((a, i) => { if (i % 2 === 0) a.label ??= ["auth, rate limits", "20k/s", "round robin"][(i / 2) % 3]; });

function* walk(ns: Node[]): Generator<Node> {
  for (const n of ns) {
    yield n;
    if (n.t === "group") yield* walk(n.children);
  }
}

describe("arrow label placement", () => {
  it("never puts an arrow label on an arrow segment or a shape box (load-balancer, all scenarios)", () => {
    let checked = 0;
    for (const sc of spec.scenarios)
      for (const level of ["intro", "core", "deep"] as const) {
        const res = personalize(spec, Learner.parse({ level, domain: sc.domain }));
        const timing = estimateTiming(res);
        for (const bt of timing.beats) {
          const beat = res.beats.find((b) => b.id === bt.id)!;
          if (beat.visual.kind !== "diagram") continue;
          const v = beat.visual;
          const times = [bt.start + bt.duration / 2, bt.start + bt.duration * 0.9, ...v.steps.map((st) => bt.words[Math.min(st.at, bt.words.length - 1)]!.start + 0.9)];
          for (const t of times) {
            const list = frame(res, timing, t);
            const area = diagramBox(list.width, list.height);
            const shown = diagramState(v, withLead(beat, bt), t).shown;
            const boxes = v.diagram.shapes.filter((s) => s.kind !== "group" && shown.has(s.id)).map((s) => shapeBox(area, s));
            const segs = v.diagram.arrows
              .filter((a) => shown.has(arrowKey(a)))
              .map((a) => ({ a, seg: [edgePoint(shapeBox(area, v.diagram.shapes.find((s) => s.id === a.from)!), ...centre(shapeBox(area, v.diagram.shapes.find((s) => s.id === a.to)!))), edgePoint(shapeBox(area, v.diagram.shapes.find((s) => s.id === a.to)!), ...centre(shapeBox(area, v.diagram.shapes.find((s) => s.id === a.from)!)))] as [[number, number], [number, number]] }));
            for (const a of v.diagram.arrows) {
              if (a.label === undefined || !shown.has(arrowKey(a))) continue;
              const n = [...walk(list.nodes)].find((x) => x.t === "text" && x.text === a.label && x.font === "hand" && x.size === 28);
              if (n === undefined || n.t !== "text") continue; // not yet wiped in
              const r = textRect(n.x, n.y, measure(a.label, n.size, "hand"), n.size, n.anchor);
              const here = `${bt.id} ${arrowKey(a)} "${a.label}" t=${t.toFixed(1)} ${sc.id}/${level}`;
              for (const b of boxes) expect(rectsOverlap(r, { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }), `${here} hits a shape`).toBe(false);
              for (const { a: o, seg } of segs) {
                const s = o === a ? trimSeg(seg, 22) : seg;
                if (s !== undefined) expect(segHitsRect(s, r), `${here} crosses ${arrowKey(o)}`).toBe(false);
              }
              checked++;
            }
          }
        }
      }
    expect(checked).toBeGreaterThan(0);
  });
});
