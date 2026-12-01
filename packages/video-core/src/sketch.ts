import rough from "roughjs";
import type { Node, Paint } from "./display";

// Seeded hand-drawn geometry (rough.js). Seeds come from content (a key plus the
// geometry), never Math.random, so the same input always draws the same wobble.
export type Sketch = { d: string; paint: Paint };
export type SketchOpts = {
  stroke?: string;
  strokeWidth?: number;
  fill?: string | undefined;
  fillStyle?: "solid" | "hachure" | "cross-hatch";
  roughness?: number;
  bowing?: number;
  hachureGap?: number;
  fillWeight?: number;
  dash?: number[] | undefined;
};

const gen = rough.generator();

// FNV-1a over the parts, folded into rough.js's seed range.
export function seedOf(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  const s = parts.map((p) => (typeof p === "number" ? p.toFixed(1) : p)).join("|");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 2147483646) + 1;
}

type Drawable = ReturnType<typeof gen.line>;

function toSketch(dr: Drawable, o: SketchOpts): Sketch[] {
  return gen.toPaths(dr).map((p) => {
    const fill = p.fill !== undefined && p.fill !== "none" ? p.fill : null;
    const paint: Paint = fill !== null
      ? { fill, stroke: "none" }
      : { stroke: p.stroke, strokeWidth: p.strokeWidth, fill: "none", lineCap: "round" };
    if (fill === null && o.dash !== undefined) paint.dash = o.dash;
    return { d: p.d, paint };
  });
}

function opts(o: SketchOpts, key: string, ...geom: number[]) {
  return {
    roughness: o.roughness ?? 1.2,
    bowing: o.bowing ?? 1,
    strokeWidth: o.strokeWidth ?? 3,
    stroke: o.stroke ?? "#101217",
    // Left out when unset rather than set to undefined (the app compiles this with
    // exactOptionalPropertyTypes); rough.js has no default for either.
    ...(o.fill === undefined ? {} : { fill: o.fill }),
    fillStyle: o.fillStyle ?? "hachure",
    hachureGap: o.hachureGap ?? 9,
    fillWeight: o.fillWeight ?? 2,
    ...(o.dash === undefined ? {} : { strokeLineDash: o.dash }),
    fixedDecimalPlaceDigits: 1,
    seed: seedOf(key, ...geom),
  };
}

export const rRect = (key: string, x: number, y: number, w: number, h: number, o: SketchOpts = {}) =>
  toSketch(gen.rectangle(x, y, w, h, opts(o, key, x, y, w, h)), o);
export const rLine = (key: string, x1: number, y1: number, x2: number, y2: number, o: SketchOpts = {}) =>
  toSketch(gen.line(x1, y1, x2, y2, opts(o, key, x1, y1, x2, y2)), o);
export const rCircle = (key: string, cx: number, cy: number, d: number, o: SketchOpts = {}) =>
  toSketch(gen.circle(cx, cy, d, opts(o, key, cx, cy, d)), o);
export const rEllipse = (key: string, cx: number, cy: number, w: number, h: number, o: SketchOpts = {}) =>
  toSketch(gen.ellipse(cx, cy, w, h, opts(o, key, cx, cy, w, h)), o);
export const rPath = (key: string, d: string, o: SketchOpts = {}) => toSketch(gen.path(d, opts(o, key, d.length)), o);

export function rArrow(key: string, x1: number, y1: number, x2: number, y2: number, o: SketchOpts = {}): Sketch[] {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const L = 18;
  const head = { ...o, dash: undefined };
  return [
    ...rLine(key, x1, y1, x2, y2, o),
    ...rLine(`${key}<`, x2, y2, x2 - L * Math.cos(a - 0.45), y2 - L * Math.sin(a - 0.45), head),
    ...rLine(`${key}>`, x2, y2, x2 - L * Math.cos(a + 0.45), y2 - L * Math.sin(a + 0.45), head),
  ];
}

export function rCross(key: string, cx: number, cy: number, r: number, o: SketchOpts = {}): Sketch[] {
  return [...rLine(`${key}x1`, cx - r, cy - r, cx + r, cy + r, o), ...rLine(`${key}x2`, cx + r, cy - r, cx - r, cy + r, o)];
}

export function rTick(key: string, x: number, y: number, s: number, o: SketchOpts = {}): Sketch[] {
  return [...rLine(`${key}t1`, x, y + 30 * s, x + 20 * s, y + 55 * s, o), ...rLine(`${key}t2`, x + 20 * s, y + 55 * s, x + 60 * s, y, o)];
}

// Sketches as display nodes, drawn on to `draw` (0..1); fills fade in with it.
export function toNodes(s: Sketch[], draw = 1, opacity = 1): Node[] {
  if (draw <= 0) return [];
  return s.map((p) => {
    const paint: Paint = { ...p.paint };
    const isFill = paint.fill !== undefined && paint.fill !== "none";
    const o = (isFill ? draw : 1) * opacity;
    if (o < 1) paint.opacity = o;
    const n: Node = { t: "path", d: p.d, paint };
    if (!isFill && draw < 1) n.draw = draw;
    return n;
  });
}
