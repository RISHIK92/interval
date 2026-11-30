import React from "react";
import { describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import type { DisplayList } from "@interval/video-core";

// react-native can't run in Node: map each react-native-svg export to a host element named like its tag.
vi.mock("react-native-svg", () => {
  const h = (tag: string) => (props: any) => React.createElement(tag, props);
  return {
    default: h("svg"), Path: h("path"), Circle: h("circle"), Text: h("text"), TSpan: h("tspan"),
    G: h("g"), Rect: h("rect"), ClipPath: h("clipPath"), Defs: h("defs"),
  };
});
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const { DisplayListNative } = await import("./DisplayListNative");
const { toTree, pathLength } = await import("./index");
import type { TNode } from "./tree";

const measure = (t: string, _f: string, s: number) => t.length * s * 0.5;

const list: DisplayList = {
  width: 1000, height: 600, background: "#101010",
  nodes: [
    { t: "path", d: "M10 10 L110 10", paint: { stroke: "#fff", strokeWidth: 3, opacity: 0.8 }, draw: 0.25 },
    { t: "path", d: "M0 0 C 10 0 20 10 30 10", paint: { stroke: "#0f0", fill: "#123" } },
    { t: "circle", cx: 50, cy: 60, r: 12, paint: { fill: "#f00", opacity: 0.5 } },
    { t: "text", x: 100, y: 200, text: "hello", size: 20, weight: 700, font: "hand", color: "#abc", anchor: "middle", reveal: 0.5, opacity: 0.9 },
    { t: "text", x: 5, y: 40, text: "plain", size: 16, weight: 400, font: "mono", color: "#eee", anchor: "start" },
    { t: "group", opacity: 0.7, translate: [10, 20], children: [
      { t: "circle", cx: 1, cy: 2, r: 3, paint: { stroke: "#00f", strokeWidth: 1 } },
      { t: "group", children: [{ t: "path", d: "M0 0 L1 1", paint: { stroke: "#fff" }, draw: 1 }] },
    ] },
    { t: "choice", id: "a", x: 10, y: 300, w: 200, h: 60, label: "Option A", correct: true },
  ],
};

// Interpret rendered host elements (toJSON) back into the normalised tree shape.
type J = TestRenderer.ReactTestRendererJSON;
const els = (j: J): J[] => (j.children ?? []).filter((c): c is J => typeof c !== "string");
const find = (j: J, type: string): J => (j.type === type ? j : els(j).map((c) => { try { return find(c, type); } catch { return undefined; } }).find(Boolean)!) ?? (() => { throw new Error("missing " + type); })();
const txt = (j: J) => (j.children ?? []).join("");
function norm(list: J[]): TNode[] {
  const out: TNode[] = [];
  for (const e of list) {
    const p = e.props as any;
    const kids = els(e);
    if (e.type === "path") {
      const da = p.strokeDasharray ? String(p.strokeDasharray).split(" ").map(Number) : undefined;
      const draw = p.strokeDashoffset !== undefined && da ? 1 - p.strokeDashoffset / da[0]! : 1;
      out.push({ kind: "path", d: p.d, stroke: p.stroke, strokeWidth: p.strokeWidth, fill: p.fill === "none" ? undefined : p.fill,
        opacity: p.opacity, draw, lineCap: p.strokeLinecap } as TNode);
    } else if (e.type === "circle") {
      out.push({ kind: "circle", cx: p.cx, cy: p.cy, r: p.r, stroke: p.stroke, strokeWidth: p.strokeWidth,
        fill: p.fill === "none" ? undefined : p.fill, opacity: p.opacity });
    } else if (e.type === "text") {
      out.push(textNode(e, undefined));
    } else if (e.type === "g") {
      if (p.onPress) {
        const r = find(e, "rect").props;
        out.push({ kind: "choice", id: "a", x: r.x, y: r.y, w: r.width, h: r.height, label: txt(find(e, "tspan")) });
      } else if (kids.some((k) => k.type === "defs")) {
        const clip = find(kids.find((k) => k.type === "defs")!, "rect").props;
        out.push(textNode(kids.find((k) => k.type === "text")!, clip.width));
      } else {
        const m = /translate\((\S+) (\S+)\)/.exec(p.transform ?? "");
        out.push({ kind: "group", opacity: p.opacity, translate: m ? [Number(m[1]), Number(m[2])] : [0, 0], children: norm(kids) });
      }
    }
  }
  return out;
}
function textNode(e: J, clipWidth: number | undefined): TNode {
  const p = e.props as any, text = txt(find(e, "tspan"));
  return { kind: "text", x: p.x, y: p.y, text, size: p.fontSize, weight: p.fontWeight,
    font: ({ Outfit: "sans", "JetBrains Mono": "mono", Kalam: "hand" } as any)[p.fontFamily], color: p.fill,
    anchor: p.textAnchor, opacity: p.opacity, reveal: clipWidth === undefined ? 1 : clipWidth / measure(text, "", p.fontSize),
    letterSpacing: p.letterSpacing ?? 0 };
}

describe("DisplayListNative", () => {
  it("matches toTree for every node kind", () => {
    let r!: TestRenderer.ReactTestRenderer;
    act(() => { r = TestRenderer.create(<DisplayListNative list={list} measure={measure} />); });
    const svg = r.toJSON() as J;
    expect(svg.props.viewBox).toBe("0 0 1000 600");
    const kids = els(svg);
    expect(kids[0]!.props.fill).toBe(list.background);
    const got = norm(kids.slice(1));
    const want = toTree(list).nodes;
    // Renderer does not carry optional paint fields it never uses (dash only matters when not drawing on).
    const strip = (ns: TNode[]): any[] => ns.map((n) => {
      if (n.kind === "group") return { ...n, children: strip(n.children) };
      if (n.kind === "path") { const { dash, ...rest } = n; return { ...rest, lineCap: "round" }; }
      return n;
    });
    const cleanGot = JSON.parse(JSON.stringify(strip(got)));
    const cleanWant = JSON.parse(JSON.stringify(strip(want)));
    expect(cleanGot).toEqual(cleanWant);
  });

  it("draw-on uses computed length", () => {
    let r!: TestRenderer.ReactTestRenderer;
    act(() => { r = TestRenderer.create(<DisplayListNative list={list} measure={measure} />); });
    const p = r.root.findAllByType("path")[0]!.props;
    expect(p.strokeDasharray).toBe("100 100");
    expect(p.strokeDashoffset).toBeCloseTo(75);
    expect(pathLength("M10 10 L110 10")).toBe(100);
  });

  it("choice press fires onChoose", () => {
    const onChoose = vi.fn();
    let r!: TestRenderer.ReactTestRenderer;
    act(() => { r = TestRenderer.create(<DisplayListNative list={list} onChoose={onChoose} />); });
    r.root.findAll((x) => x.type === "g" && !!x.props.onPress)[0]!.props.onPress();
    expect(onChoose).toHaveBeenCalledWith("a", true);
  });
});
