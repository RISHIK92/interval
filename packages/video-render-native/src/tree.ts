import { measure, type DisplayList, type Font, type Node, type Paint, type Weight } from "@interval/video-core";
import { pathLength } from "./pathLength";

export type Measure = (text: string, font: Font, size: number, weight: Weight) => number;

// Core's static metrics come from the same files the hosts bundle, so with those loaded
// a reveal's clip is as wide as the drawn text.
export const defaultMeasure: Measure = (text, font, size, weight) => measure(text, size, font, weight);

// The family name a host registered each bundled file under.
export type Families = Record<Font, Record<Weight, string>>;

// Normalised, renderer-neutral tree. Web and native renderers are both checked against this.
export type TNode =
  | { kind: "path"; d: string; stroke?: string | undefined; strokeWidth?: number | undefined; fill?: string | undefined; opacity: number; draw: number; dash?: number[] | undefined; lineCap?: string | undefined }
  | { kind: "circle"; cx: number; cy: number; r: number; stroke?: string | undefined; strokeWidth?: number | undefined; fill?: string | undefined; opacity: number }
  | { kind: "text"; x: number; y: number; text: string; size: number; weight: number; font: string; color: string; anchor: string; opacity: number; reveal: number; letterSpacing: number }
  | { kind: "group"; opacity: number; translate: [number, number]; children: TNode[] }
  | { kind: "choice"; id: string; x: number; y: number; w: number; h: number; label: string };
export type TTree = { width: number; height: number; background: string; nodes: TNode[] };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const paintFields = (p: Paint) => ({ stroke: p.stroke, strokeWidth: p.strokeWidth, fill: p.fill });

export function toNode(n: Node): TNode {
  switch (n.t) {
    case "path":
      return { kind: "path", d: n.d, ...paintFields(n.paint), opacity: n.paint.opacity ?? 1, draw: clamp01(n.draw ?? 1), dash: n.paint.dash, lineCap: n.paint.lineCap };
    case "circle":
      return { kind: "circle", cx: n.cx, cy: n.cy, r: n.r, ...paintFields(n.paint), opacity: n.paint.opacity ?? 1 };
    case "text":
      return { kind: "text", x: n.x, y: n.y, text: n.text, size: n.size, weight: n.weight, font: n.font, color: n.color, anchor: n.anchor, opacity: n.opacity ?? 1, reveal: clamp01(n.reveal ?? 1), letterSpacing: n.letterSpacing ?? 0 };
    case "group":
      return { kind: "group", opacity: n.opacity ?? 1, translate: n.translate ?? [0, 0], children: n.children.map(toNode) };
    case "choice":
      return { kind: "choice", id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, label: n.label };
  }
}

export function toTree(list: DisplayList): TTree {
  return { width: list.width, height: list.height, background: list.background, nodes: list.nodes.map(toNode) };
}

export { pathLength };
