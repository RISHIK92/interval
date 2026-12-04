import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { DisplayList, Node } from "@interval/video-core";
import { DisplayListSvg, fontFaceCss } from "./index";

const svg = (nodes: Node[], extra: Partial<DisplayList> = {}, props: object = {}) =>
  renderToStaticMarkup(<DisplayListSvg list={{ width: 100, height: 50, background: "#fff", nodes, ...extra }} {...props} />);
const text = (o: Partial<Extract<Node, { t: "text" }>> = {}): Node => ({
  t: "text", x: 10, y: 20, text: "Hi", size: 16, weight: 400, font: "sans", color: "#000", anchor: "start", ...o,
});

describe("DisplayListSvg", () => {
  it("sets viewBox and background", () => {
    const s = svg([], { background: "#123456" });
    expect(s).toContain('viewBox="0 0 100 50"');
    expect(s).toContain('fill="#123456"');
  });
  it("path: paint, dash and draw via pathLength", () => {
    const s = svg([{ t: "path", d: "M0 0L5 5", paint: { stroke: "#f00", strokeWidth: 3, lineCap: "round", dash: [4, 2] } }]);
    expect(s).toContain('d="M0 0L5 5"');
    expect(s).toContain('stroke="#f00"');
    expect(s).toContain('stroke-dasharray="4 2"');
    expect(s).toContain('stroke-linecap="round"');
    const half = svg([{ t: "path", d: "M0 0L5 5", paint: { stroke: "#f00" }, draw: 0.5 }]);
    expect(half).toContain('pathLength="1"');
    expect(half).toContain('stroke-dasharray="0.5 2"');
    expect(svg([{ t: "path", d: "M0 0", paint: {}, draw: 0 }])).not.toContain("<path");
    expect(svg([{ t: "path", d: "M0 0", paint: { dash: [3, 3] }, draw: 1 }])).toContain('stroke-dasharray="3 3"');
  });
  it("circle", () => {
    const s = svg([{ t: "circle", cx: 5, cy: 6, r: 7, paint: { fill: "#0f0", opacity: 0.5 } }]);
    expect(s).toContain('<circle cx="5" cy="6" r="7"');
    expect(s).toContain('fill="#0f0"');
    expect(s).toContain('opacity="0.5"');
  });
  it("text: font mapping, anchor, letterSpacing", () => {
    const s = svg([text({ font: "mono", weight: 700, anchor: "middle", letterSpacing: 0.1, opacity: 0.4 })]);
    expect(s).toContain("JetBrains Mono");
    expect(s).toContain('font-weight="700"');
    expect(s).toContain('text-anchor="middle"');
    expect(s).toContain('letter-spacing="0.1em"');
    expect(s).toContain('opacity="0.4"');
    expect(svg([text({ font: "hand" })])).toContain("Kalam");
    expect(svg([text()])).toContain("Outfit");
    expect(svg([text()])).not.toContain("clip-path");
  });
  it("text: no kerning, so words land where the engine measured them (no gap after \"Your\")", () => {
    expect(svg([text()])).toContain("font-kerning:none");
  });
  it("text: reveal uses clipPath, hidden at 0", () => {
    const s = svg([text({ reveal: 0.5 })]);
    expect(s).toContain("<clipPath");
    expect(s).toContain("clip-path=\"url(#");
    expect(svg([text({ reveal: 0 })])).not.toContain("<text");
    expect(svg([text({ reveal: 1 })])).not.toContain("clipPath");
  });
  it("group: opacity, translate, children", () => {
    const s = svg([{ t: "group", opacity: 0.3, translate: [4, 5], children: [{ t: "circle", cx: 1, cy: 1, r: 1, paint: {} }, text()] }]);
    expect(s).toContain('opacity="0.3"');
    expect(s).toContain('transform="translate(4 5)"');
    expect(s).toContain("<circle");
    expect(s).toContain(">Hi<");
  });
  it("choice: an invisible tap target (frame() draws the option); onChoose makes it a button", () => {
    const n: Node = { t: "choice", id: "a", x: 1, y: 2, w: 40, h: 20, label: "Option A", correct: true };
    const s = svg([n]);
    expect(s).toContain('<rect data-choice="a" x="1" y="2" width="40" height="20" fill="transparent" aria-label="Option A"');
    expect(s).toContain('data-choice="a"');
    expect(s).not.toContain('role="button"');
    expect(svg([n], {}, { onChoose: () => {} })).toContain('role="button"');
  });
  it("fontFaceCss maps all families", () => {
    const css = fontFaceCss("/fonts/");
    expect(css).toContain('"Outfit"');
    expect(css).toContain('"JetBrains Mono"');
    expect(css).toContain('url("/fonts/outfit-latin-wght-normal.woff2")');
    expect(css).toContain("kalam-400.woff2");
    expect(css).toContain("kalam-700.woff2");
    expect(svg([], {}, { fontCss: css })).toContain("@font-face");
  });
});
