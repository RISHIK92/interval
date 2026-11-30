import { METRICS } from "./metrics";

// Deterministic text measurement and wrapping with no DOM: static advance widths
// generated from the bundled fonts (scripts/gen-metrics.mjs).
export type Font = "sans" | "mono" | "hand";
export type Weight = 400 | 700;

export const LETTER_SPACING: Record<Font, number> = { sans: -0.02, mono: 0, hand: 0 }; // em
export const LINE_HEIGHT = 1.15;

const FALLBACK = 620; // thousandths of an em, for a glyph the tables lack (e.g. → in Outfit's latin subset)

function table(font: Font, weight: Weight): Record<string, number> {
  return METRICS[`${font}-${weight}`] ?? {};
}

// Width in px of one line, including letter spacing.
export function measure(text: string, size: number, font: Font, weight: Weight = 400): number {
  const t = table(font, weight);
  let units = 0;
  let n = 0;
  for (const ch of text) {
    units += t[ch] ?? FALLBACK;
    n += 1;
  }
  return (units / 1000) * size + LETTER_SPACING[font] * size * n;
}

// Greedy wrap on spaces; a word wider than the line is broken by characters.
// The static tables and a browser's shaping disagree by a few percent (kerning, hinting):
// a line measured at 898 of 900 px ran off a 1080-wide frame (owner, 2026-11-30). Lines
// are fitted to this share of the box so that error can't push glyphs off the canvas.
export const SAFE_WIDTH = 0.96;

export function wrap(text: string, maxWidth: number, size: number, font: Font, weight: Weight = 400): string[] {
  const lines: string[] = [];
  let cur = "";
  const fits = (s: string) => measure(s, size, font, weight) <= maxWidth * SAFE_WIDTH;
  for (const raw of text.split(/\s+/).filter((w) => w.length > 0)) {
    let word = raw;
    const joined = cur === "" ? word : `${cur} ${word}`;
    if (fits(joined)) {
      cur = joined;
      continue;
    }
    if (cur !== "") lines.push(cur);
    cur = "";
    while (!fits(word)) {
      let i = 1;
      const chars = Array.from(word);
      while (i < chars.length && fits(chars.slice(0, i + 1).join(""))) i += 1;
      lines.push(chars.slice(0, i).join(""));
      word = chars.slice(i).join("");
      if (word === "") break;
    }
    cur = word;
  }
  if (cur !== "") lines.push(cur);
  return lines;
}

// Wrap, shrinking the size (down to minSize) until at most maxLines lines.
export function fit(
  text: string,
  maxWidth: number,
  size: number,
  font: Font,
  weight: Weight,
  maxLines: number,
  minSize = Math.round(size * 0.5),
): { lines: string[]; size: number } {
  let s = size;
  let lines = wrap(text, maxWidth, s, font, weight);
  while (lines.length > maxLines && s > minSize) {
    s = Math.max(minSize, Math.round(s * 0.9));
    lines = wrap(text, maxWidth, s, font, weight);
  }
  return { lines, size: s };
}
