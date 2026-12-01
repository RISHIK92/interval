// Collision-free placement for diagram text: pure geometry, no clock, no reveal state.
export type Rect = { x0: number; y0: number; x1: number; y1: number };
export type Seg = [[number, number], [number, number]];

// A text node's box, as qa.ts measures it (baseline y, anchor start|middle).
export function textRect(x: number, y: number, w: number, size: number, anchor: "start" | "middle"): Rect {
  const x0 = anchor === "middle" ? x - w / 2 : x;
  return { x0, y0: y - size * 0.8, x1: x0 + w, y1: y + size * 0.22 };
}

export const inflate = (r: Rect, d: number): Rect => ({ x0: r.x0 - d, y0: r.y0 - d, x1: r.x1 + d, y1: r.y1 + d });

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0;
}

// Does the segment touch the rect? (Liang-Barsky clip.)
export function segHitsRect(s: Seg, r: Rect): boolean {
  const [[ax, ay], [bx, by]] = s;
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const p = [-dx, dx, -dy, dy];
  const q = [ax - r.x0, r.x1 - ax, ay - r.y0, r.y1 - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i]! < 0) return false;
    } else {
      const k = q[i]! / p[i]!;
      if (p[i]! < 0) t0 = Math.max(t0, k);
      else t1 = Math.min(t1, k);
      if (t0 > t1) return false;
    }
  }
  return true;
}

// Do two segments properly cross (an interior point shared)? Segments meeting at an end do not count.
export function segsCross(p: Seg, q: Seg): boolean {
  const [[ax, ay], [bx, by]] = p;
  const [[cx, cy], [dx, dy]] = q;
  const near = (x0: number, y0: number, x1: number, y1: number) => Math.hypot(x0 - x1, y0 - y1) < 10;
  if (near(ax, ay, cx, cy) || near(ax, ay, dx, dy) || near(bx, by, cx, cy) || near(bx, by, dx, dy)) return false;
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98;
}

// The segment with `d` px cut off each end (empty if shorter): where an arrow's own
// label may not sit, while its ends (touching the shapes) are allowed.
export function trimSeg(s: Seg, d: number): Seg | undefined {
  const [[ax, ay], [bx, by]] = s;
  const len = Math.hypot(bx - ax, by - ay);
  if (len <= 2 * d + 1) return undefined;
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  return [[ax + ux * d, ay + uy * d], [bx - ux * d, by - uy * d]];
}

// Candidates for an arrow's label box: the midpoint pushed off the line to either
// side at growing distances, then the same at 1/3 and 2/3 along the arrow.
export function wireCandidates(s: Seg, w: number, h: number): { cx: number; cy: number }[] {
  const [[ax, ay], [bx, by]] = s;
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len;
  const ny = (bx - ax) / len;
  const half = Math.abs(nx) * (w / 2) + Math.abs(ny) * (h / 2);
  const out: { cx: number; cy: number }[] = [];
  for (const u of [0.5, 1 / 3, 2 / 3, 0.22, 0.78])
    for (let k = 0; k < 6; k++)
      for (const side of [1, -1]) {
        const d = half + 8 + k * 14;
        out.push({ cx: ax + (bx - ax) * u + nx * d * side, cy: ay + (by - ay) * u + ny * d * side });
      }
  return out;
}

// First candidate with no hard hits (and, preferably, no soft ones); else the fewest hits.
export function pick<T>(cands: T[], hits: (c: T) => { hard: number; soft: number }): T {
  let best = cands[0] as T;
  let bestScore = Infinity;
  for (const c of cands) {
    const h = hits(c);
    if (h.hard === 0 && h.soft === 0) return c;
    const score = h.hard * 100 + h.soft;
    if (score < bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

// A rounded-rect path (M L Q Z only, so scalePath handles it).
export function roundRectPath(r: Rect, rad: number): string {
  const { x0, y0, x1, y1 } = r;
  const f = (n: number) => Math.round(n * 10) / 10;
  return `M${f(x0 + rad)} ${f(y0)} L${f(x1 - rad)} ${f(y0)} Q${f(x1)} ${f(y0)} ${f(x1)} ${f(y0 + rad)} L${f(x1)} ${f(y1 - rad)} Q${f(x1)} ${f(y1)} ${f(x1 - rad)} ${f(y1)} L${f(x0 + rad)} ${f(y1)} Q${f(x0)} ${f(y1)} ${f(x0)} ${f(y1 - rad)} L${f(x0)} ${f(y0 + rad)} Q${f(x0)} ${f(y0)} ${f(x0 + rad)} ${f(y0)} Z`;
}
