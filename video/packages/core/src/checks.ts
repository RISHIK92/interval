// Programmatic frame checks on a display list: the same facts a vision model would be shown, read
// exactly. Pure functions over `Node[]` (see display.ts), used by scripts/qa.ts. Each message says
// what to change, because the drafting model reads it.
import type { DisplayList, Node } from "./display";
import { measure } from "./text";

export const MIN_TEXT_PX = 20; // at 1080 px wide, scaled with the canvas. The brief said about 22, but the frame shrinks labels to fit down to 14 and many clean specs use 20-21 (queue and copy labels); 20 keeps those quiet and flags the 14-19 px shrinks
export const MIN_CONTRAST = 3; // WCAG AA for large text
export const FADED = 0.6; // text drawn fainter than this on purpose (a dead shape's label, caption words not yet spoken) is not judged
export const HOP_S = 0.55; // a flow dot's time per hop (frame.ts HOP)

export type Finding = { kind: "unreadable" | "cut-off" | "dead-invariant" | "density"; message: string };
export type SettledText = { x0: number; y0: number; x1: number; y1: number; text: string; size: number; color: string; opacity: number; weight: 400 | 700; font: "sans" | "mono" | "hand" };

export function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  return [0, 2, 4].map((i) => Number.parseInt(f.slice(i, i + 2), 16)) as [number, number, number];
}
// WCAG 2.x relative luminance and contrast ratio.
export function luminance(hex: string): number {
  const [r, g, b] = hexRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
export function blend(fg: string, bg: string, alpha: number): string {
  const f = hexRgb(fg), b = hexRgb(bg);
  return `#${f.map((v, i) => Math.round(v * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

// Text that is fully drawn (not wiping in), with its box and its effective opacity.
export function settledTexts(nodes: Node[], dx = 0, dy = 0, op = 1, out: SettledText[] = []): SettledText[] {
  for (const n of nodes) {
    if (n.t === "group") settledTexts(n.children, dx + (n.translate?.[0] ?? 0), dy + (n.translate?.[1] ?? 0), op * (n.opacity ?? 1), out);
    else if (n.t === "text") {
      if (n.reveal !== undefined && n.reveal < 0.95) continue;
      const w = measure(n.text, n.size, n.font, n.weight);
      const x0 = n.anchor === "middle" ? n.x - w / 2 : n.x;
      out.push({ x0: x0 + dx, y0: n.y - n.size * 0.8 + dy, x1: x0 + w + dx, y1: n.y + n.size * 0.22 + dy, text: n.text, size: n.size, color: n.color, opacity: op * (n.opacity ?? 1), weight: n.weight, font: n.font });
    }
  }
  return out;
}

// unreadable: text smaller than MIN_TEXT_PX (at 1080 wide) or under 3:1 against the background.
// Contrast is not judged in the fixed layout (header tag, spoken-caption numbers): the drafter cannot change those colours.
export function checkReadable(list: DisplayList, texts = settledTexts(list.nodes)): (Finding & { text: string })[] {
  const out: (Finding & { text: string })[] = [];
  const min = MIN_TEXT_PX * (list.width / 1080);
  for (const t of texts) {
    if (t.opacity < FADED || t.text.trim() === "") continue;
    if (t.size < min - 0.01)
      out.push({ kind: "unreadable", text: t.text, message: `text "${t.text}" is drawn at ${Math.round(t.size)}px, under the ${MIN_TEXT_PX}px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit` });
    const fixedLayout = t.y1 < 330 * (list.height / 1920) || t.y0 > 1640 * (list.height / 1920);
    if (fixedLayout) continue;
    const ratio = contrast(blend(t.color, list.background, t.opacity), list.background);
    if (ratio < MIN_CONTRAST)
      out.push({ kind: "unreadable", text: t.text, message: `text "${t.text}" has contrast ${ratio.toFixed(1)}:1 against the background (at least ${MIN_CONTRAST}:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)` });
  }
  return out;
}

// cut-off: text past the canvas, or wider than the box it was fitted to (box = [x0, x1] it must stay in).
export function checkCutOff(list: DisplayList, texts: SettledText[], fitted: { text: string; x0: number; x1: number; what: string }[] = [], canvas = true): (Finding & { text: string })[] {
  const out: (Finding & { text: string })[] = [];
  const m = 4;
  for (const t of canvas ? texts : []) {
    if (t.opacity < 0.05) continue;
    if (t.x0 < -m || t.y0 < -m || t.x1 > list.width + m || t.y1 > list.height + m)
      out.push({ kind: "cut-off", text: t.text, message: `text "${t.text}" runs past the ${list.width}x${list.height} canvas (x ${Math.round(t.x0)}..${Math.round(t.x1)}, y ${Math.round(t.y0)}..${Math.round(t.y1)}); shorten it` });
  }
  for (const f of fitted) {
    const t = texts.find((x) => x.text === f.text && (x.x0 + x.x1) / 2 >= f.x0 - 20 && (x.x0 + x.x1) / 2 <= f.x1 + 20);
    if (t !== undefined && (t.x1 - t.x0 > f.x1 - f.x0 + 6 || t.x0 < f.x0 - 6 || t.x1 > f.x1 + 6))
      out.push({ kind: "cut-off", text: f.text, message: `${f.what} ("${f.text}") is ${Math.round(t.x1 - t.x0)}px wide but its box is ${Math.round(f.x1 - f.x0)}px; shorten the label or give the shape more columns` });
  }
  return out;
}

// dead-invariant: an arrow touching a dead shape must not be drawn solid (frame.ts dashes it), and a
// flow dot must not sit on a hop that touches a shape that has been dead for more than one hop time.
// `deadNow` is for arrows, `deadLong` for dots (a dot already on a hop into a shape that has just died finishes it).
export function checkDeadInvariant(nodes: Node[], deadNow: (id: string) => boolean, deadLong: (id: string) => boolean): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  const walk = (ns: Node[]) => {
    for (const n of ns) {
      if (n.t === "group") walk(n.children);
      else if ((n.t === "path" || n.t === "circle") && n.src !== undefined && !seen.has(n.src)) {
        if (n.src.startsWith("a:") && n.t === "path") {
          const [from, to] = n.src.slice(2).split("->") as [string, string];
          const dead = [from, to].filter(deadNow);
          if (dead.length > 0 && n.paint.dash === undefined && n.paint.stroke !== "none" && n.paint.fill === undefined) {
            seen.add(n.src);
            out.push({ kind: "dead-invariant", message: `arrow ${from}->${to} is drawn solid but ${dead.join(" and ")} is dead; make it dashed or remove the arrow in the step that kills ${dead[0]}, and route flows through the survivors` });
          }
        } else if (n.src.startsWith("dot:") && n.t === "circle") {
          const [from, to] = n.src.slice(4).split(">") as [string, string];
          const dead = [from, to].filter(deadLong);
          if (dead.length > 0) {
            seen.add(n.src);
            out.push({ kind: "dead-invariant", message: `a flow dot travels ${from}->${to} although ${dead.join(" and ")} is dead; end that flow (stop) or give it live targets in the step that kills ${dead[0]}` });
          }
        }
      }
    }
  };
  walk(nodes);
  return out;
}

// density: how many texts and shapes sit in one cell of a cols x rows grid over `area`.
export type Cell = { col: number; row: number; texts: number; shapes: number };
export function densityCells(area: { x: number; y: number; w: number; h: number }, texts: { x: number; y: number }[], shapes: { x: number; y: number }[], cols = 6, rows = 4): Cell[] {
  const cells: Cell[] = Array.from({ length: cols * rows }, (_, i) => ({ col: i % cols, row: Math.floor(i / cols), texts: 0, shapes: 0 }));
  const at = (p: { x: number; y: number }) => {
    const c = Math.floor(((p.x - area.x) / area.w) * cols), r = Math.floor(((p.y - area.y) / area.h) * rows);
    return c < 0 || r < 0 || c >= cols || r >= rows ? undefined : cells[r * cols + c];
  };
  for (const t of texts) { const c = at(t); if (c) c.texts++; }
  for (const s of shapes) { const c = at(s); if (c) c.shapes++; }
  return cells;
}
export const MAX_TEXTS_PER_CELL = 6;
export const MAX_SHAPES_PER_CELL = 4;
export function checkDensity(cells: Cell[], cols = 6, rows = 4): Finding[] {
  const out: Finding[] = [];
  for (const c of cells) {
    if (c.texts > MAX_TEXTS_PER_CELL || c.shapes > MAX_SHAPES_PER_CELL)
      out.push({ kind: "density", message: `one region of the diagram (grid columns ${Math.round((c.col * 24) / cols)}-${Math.round(((c.col + 1) * 24) / cols)}, rows ${Math.round((c.row * 16) / rows)}-${Math.round(((c.row + 1) * 16) / rows)}) holds ${c.shapes} shapes and ${c.texts} texts (at most ${MAX_SHAPES_PER_CELL} and ${MAX_TEXTS_PER_CELL}); spread the shapes over more of the grid, drop labels that repeat, or draw copies as one pool` });
  }
  return out;
}
