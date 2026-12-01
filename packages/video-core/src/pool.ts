import type { Diagram } from "./spec";

// Pools and hops: which arrow a flow dot or a pulse ping rides on. Shared by frame() (which
// refuses to draw a dot on no arrow) and validate.ts (which reports it).
type Shape = Diagram["shapes"][number];
type Arrow = Diagram["arrows"][number];
type FlowLike = { path: string[]; from?: string[]; targets?: string[]; pick?: string };

// The pool (group shape with members) a copy belongs to.
export const poolOf = (shapes: Shape[], id: string): string | undefined => shapes.find((s) => s.members?.includes(id))?.id;

// Ids an arrow end may be written as, for a hop end: itself and its pool.
const ends = (shapes: Shape[], id: string) => {
  const p = poolOf(shapes, id);
  return p === undefined ? [id] : [id, p];
};

// The arrow a hop a->b rides (a, b or their pools at the ends), if any; `either` also accepts b->a.
export function hopArrow(shapes: Shape[], arrows: Arrow[], a: string, b: string, either: boolean): Arrow | undefined {
  const as = ends(shapes, a);
  const bs = ends(shapes, b);
  return arrows.find((x) => (as.includes(x.from) && bs.includes(x.to)) || (either && as.includes(x.to) && bs.includes(x.from)));
}

// A pool and its own member are one place for a dot: "to the pool, then to member 3" (or
// member to pool) is one hop, ridden on the arrow into the pool plus the short leg inside its
// frame. Repeated ids collapse too. Drafts write both naturally (golden-1, 2026-12-01).
export function collapseHops(shapes: Shape[], hops: string[]): string[] {
  const out: string[] = [];
  for (const id of hops) {
    const prev = out[out.length - 1];
    if (prev === id) continue;
    if (prev !== undefined && poolOf(shapes, id) === prev) {
      out[out.length - 1] = id; // pool -> its member: the member is where the dot goes
      continue;
    }
    if (prev !== undefined && poolOf(shapes, prev) === id) continue; // member -> its pool: already there
    out.push(id);
  }
  return out;
}

// Every (from, to) hop pair a flow can take, before per-dot choices (round-robin members).
export function flowPairs(f: FlowLike, shapes: Shape[] = []): [string, string][] {
  const out: [string, string][] = [];
  const path = f.path;
  for (const start of f.from !== undefined && f.from.length > 0 ? f.from : [path[0]!]) {
    const hops = [start, ...path.slice(1)];
    const lasts = f.pick !== undefined && f.targets !== undefined && f.targets.length > 0 ? f.targets : [hops[hops.length - 1]!];
    for (const last of lasts) {
      const h = collapseHops(shapes, [...hops.slice(0, -1), last]);
      for (let i = 0; i + 1 < h.length; i++) out.push([h[i]!, h[i + 1]!]);
    }
  }
  const seen = new Set<string>();
  return out.filter(([a, b]) => (seen.has(`${a}>${b}`) ? false : (seen.add(`${a}>${b}`), true)));
}
