// The display list: everything a renderer needs for one frame, already decided. Web
// (SVG), app (react-native-svg) and MP4 (Remotion over the web renderer) draw only
// this, so they cannot disagree about what is on screen. Coordinates in px of `width`.

export type Paint = {
  stroke?: string;
  strokeWidth?: number;
  fill?: string;
  opacity?: number;
  dash?: number[];
  lineCap?: "round" | "butt";
};

export type Node =
  // A path drawn on: `draw` 0..1 is how much of its length shows (pathLength = 1).
  // `src` names what a node draws, for the programmatic QA only (renderers ignore it):
  // "a:<from>-><to>" an arrow, "dot:<from>><to>" a flow dot on that hop.
  | { t: "path"; d: string; paint: Paint; draw?: number; src?: string }
  | { t: "circle"; cx: number; cy: number; r: number; paint: Paint; src?: string }
  // One already-wrapped line of text; `reveal` 0..1 wipes it in left to right.
  | {
      t: "text";
      x: number;
      y: number; // baseline
      text: string;
      size: number;
      weight: 400 | 700;
      font: "sans" | "mono" | "hand";
      color: string;
      anchor: "start" | "middle";
      reveal?: number;
      opacity?: number;
      letterSpacing?: number; // em
    }
  | { t: "group"; children: Node[]; opacity?: number; translate?: [number, number] }
  // A predict option's tap target. frame() draws the option itself; renderers add only an
  // invisible hit area (label for screen readers). MP4 ignores it.
  | { t: "choice"; id: string; x: number; y: number; w: number; h: number; label: string; correct: boolean };

export type DisplayList = {
  width: number;
  height: number;
  background: string;
  nodes: Node[];
  // The predict beat waiting for an answer, if the live player should pause here.
  pauseFor?: { beat: string; question: string };
};

// Font families each renderer must map to the bundled files (same files everywhere).
export const FONTS = {
  sans: "Outfit",
  mono: "JetBrains Mono",
  hand: "Kalam",
} as const;
