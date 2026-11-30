import type { Diagram } from "@interval/diagrams";
import { rCircle, rEllipse, rLine, rPath, rRect, type Sketch } from "./sketch";

// The shared 24×16 grid mapped to px inside the diagram box, and each kind's icon.
export type Box = { x: number; y: number; w: number; h: number };
export type Shape = Diagram["shapes"][number];
export type Kind = Shape["kind"];

// Mirrors @interval/diagrams' diagram.ts, whose index does not export these (yet).
export const COLS = 24;
export const ROWS = 16;
export const DEFAULT_SIZE: Record<Kind, { cols: number; rows: number }> = {
  client: { cols: 2, rows: 2 },
  service: { cols: 3, rows: 2 },
  database: { cols: 2, rows: 2 },
  cache: { cols: 3, rows: 2 },
  queue: { cols: 3, rows: 2 },
  group: { cols: 4, rows: 4 },
  note: { cols: 3, rows: 2 },
};
export const arrowKey = (a: { from: string; to: string }) => `${a.from}->${a.to}`;
export type ShapeState = "ok" | "hot" | "dead";

// For 1080×1920: x 40..1040, y 380..1560 (below the header, above the captions).
export function diagramBox(width: number, height: number): Box {
  const x = Math.round((40 / 1080) * width);
  const y = Math.round((380 / 1920) * height);
  return { x, y, w: width - 2 * x, h: Math.round((1560 / 1920) * height) - y };
}

export function cellBox(box: Box, at: { col: number; row: number }, size: { cols: number; rows: number }): Box {
  const cw = box.w / COLS;
  const rh = box.h / ROWS;
  return { x: box.x + at.col * cw, y: box.y + at.row * rh, w: size.cols * cw, h: size.rows * rh };
}

export const shapeBox = (box: Box, s: Shape, at = s.at): Box => cellBox(box, at, s.size ?? DEFAULT_SIZE[s.kind]);
export const centre = (b: Box): [number, number] => [b.x + b.w / 2, b.y + b.h / 2];

// Where a line from the box centre toward (tx, ty) leaves the box (plus a margin).
export function edgePoint(b: Box, tx: number, ty: number, margin = 6): [number, number] {
  const [cx, cy] = centre(b);
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return [cx, cy];
  const sx = dx === 0 ? Infinity : (b.w / 2 + margin) / Math.abs(dx);
  const sy = dy === 0 ? Infinity : (b.h / 2 + margin) / Math.abs(dy);
  const s = Math.min(sx, sy, 1);
  return [cx + dx * s, cy + dy * s];
}

// The icon area (top of the box) and the label line under it.
export function iconArea(b: Box, kind: Kind): { icon: Box; labelY: number } {
  if (kind === "group" || kind === "note") return { icon: b, labelY: b.y + 34 };
  const labelH = Math.min(40, b.h * 0.3);
  return { icon: { x: b.x + 4, y: b.y + 4, w: b.w - 8, h: b.h - labelH - 8 }, labelY: b.y + b.h - 8 };
}

export type IconColors = { ink: string; paper: string; tint: string; accent: string; led: string; faint: string };

// Hand-drawn icon for a kind, fitted in `b` (aspect kept, centred).
export function icon(kind: Kind, b: Box, key: string, c: IconColors, highlight = false): Sketch[] {
  const sw = highlight ? 4.5 : 3;
  const stroke = highlight ? c.accent : c.ink;
  const [cx, cy] = centre(b);
  const thin = { stroke, strokeWidth: 2, roughness: 0.8 };
  switch (kind) {
    case "client": {
      const s = Math.min(b.w / 90, b.h / 110);
      return [
        ...rCircle(`${key}h`, cx, cy - 22 * s, 40 * s, { stroke, strokeWidth: sw }),
        ...rPath(`${key}b`, `M ${cx - 36 * s} ${cy + 46 * s} Q ${cx} ${cy - 18 * s} ${cx + 36 * s} ${cy + 46 * s}`, { stroke, strokeWidth: sw }),
      ];
    }
    case "service":
    case "cache": {
      const w = Math.min(b.w, b.h * 1.2);
      const h = Math.min(b.h, w / 1.1);
      const x = cx - w / 2;
      const y = cy - h / 2;
      const out = [...rRect(`${key}r`, x, y, w, h, { stroke, strokeWidth: sw, fill: c.paper, fillStyle: "solid" })];
      const n = 3;
      const gap = h / (n + 0.4);
      for (let i = 0; i < n; i++) {
        const sy = y + gap * 0.2 + i * gap;
        const bh = gap * 0.75;
        out.push(...rRect(`${key}s${i}`, x + w * 0.08, sy, w * 0.84, bh, thin));
        out.push(...rCircle(`${key}l${i}`, x + w * 0.2, sy + bh / 2, Math.max(4, bh * 0.4), { stroke: c.ink, fill: c.led, fillStyle: "solid", strokeWidth: 1.5, roughness: 0.5 }));
        if (kind === "service") out.push(...rLine(`${key}k${i}`, x + w * 0.32, sy + bh / 2, x + w * 0.84, sy + bh / 2, { ...thin, strokeWidth: 2.5 }));
      }
      if (kind === "cache") {
        // A lightning bolt across the rack: fast reads.
        const lx = x + w * 0.62;
        out.push(...rPath(`${key}z`, `M ${lx + 10} ${y + h * 0.1} L ${lx - 8} ${y + h * 0.52} L ${lx + 8} ${y + h * 0.48} L ${lx - 6} ${y + h * 0.9}`, { stroke: c.accent, strokeWidth: 3.5 }));
      }
      return out;
    }
    case "database": {
      const w = Math.min(b.w * 0.8, b.h * 0.9);
      const h = Math.min(b.h, w * 1.1);
      const x = cx - w / 2;
      const y = cy - h / 2;
      const e = h * 0.22;
      return [
        ...rEllipse(`${key}t`, cx, y + e / 2, w, e, { stroke, strokeWidth: sw, fill: c.tint, fillStyle: "solid" }),
        ...rLine(`${key}l`, x, y + e / 2, x, y + h - e / 2, { stroke, strokeWidth: sw }),
        ...rLine(`${key}r`, x + w, y + e / 2, x + w, y + h - e / 2, { stroke, strokeWidth: sw }),
        ...rPath(`${key}b`, `M ${x} ${y + h - e / 2} Q ${cx} ${y + h + e / 2} ${x + w} ${y + h - e / 2}`, { stroke, strokeWidth: sw }),
        ...rPath(`${key}m`, `M ${x} ${y + h / 2} Q ${cx} ${y + h / 2 + e} ${x + w} ${y + h / 2}`, thin),
      ];
    }
    case "queue": {
      const w = b.w * 0.9;
      const h = Math.min(b.h * 0.7, w / 2);
      const x = cx - w / 2;
      const y = cy - h / 2;
      const out: Sketch[] = [];
      const n = 4;
      for (let i = 0; i < n; i++)
        out.push(...rRect(`${key}q${i}`, x + (i * w) / n + 3, y, w / n - 6, h, { stroke, strokeWidth: i === n - 1 ? sw : 2, fill: i === n - 1 ? c.tint : undefined, fillStyle: "solid" }));
      return out;
    }
    case "group":
      return rRect(`${key}g`, b.x, b.y, b.w, b.h, { stroke: highlight ? c.accent : c.faint, strokeWidth: 2.5, dash: [12, 10], roughness: 0.6 });
    case "note":
      return [];
  }
}
