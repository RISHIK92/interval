import type { Beat, Explainer, QuizItem } from "./spec";
import type { Node } from "./display";

// What personalize() returns and frame() draws. Every Text field is already filled
// ({slot}, {w:..}, {=expr|fmt} substituted) and every Expr field is a numeric literal
// string (e.g. "0.83"), so the frame function never evaluates anything.
export type ResolvedBeat = Beat & {
  // full: as written · recap: a mastered prerequisite, drawn as a short card from
  // `recap` · callback: inserted by personalize (series "last time" / due review).
  mode: "full" | "recap" | "callback";
  slow: boolean; // learner missed a question tagged in emphasisFor
  words: string[]; // narration split into the words steps are anchored to
};

// A quiz question as a learner sees it: filled text, and no citation (Q-P2-12).
export type ResolvedQuizItem = Omit<QuizItem, "citation">;

export type Resolved = {
  concept: string;
  title: string;
  family: Explainer["family"];
  scenario: string;
  theme: "light" | "dark";
  reducedMotion: boolean;
  language: string;
  beats: ResolvedBeat[];
  sources: Explainer["sources"];
  quiz?: ResolvedQuizItem[];
};

// When each beat and word plays. From TTS word timestamps (TTS-3) when voiced,
// estimated otherwise. Seconds from the start of the video.
export type Timing = {
  total: number;
  beats: { id: string; start: number; duration: number; words: { start: number; end: number }[] }[];
};

// A Manim geometry beat, exported by the fork as keyframes of display-list nodes in a
// box of box.w × box.h px; frame() places the box and picks the keyframe at t.
export type GeometryClip = {
  scene: string;
  params: Record<string, string | number>;
  fps: number;
  duration: number;
  box: { w: number; h: number };
  frames: { t: number; nodes: Node[] }[];
};
