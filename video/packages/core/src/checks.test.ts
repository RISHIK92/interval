import { describe, expect, it } from "vitest";
import { blend, checkCutOff, checkDeadInvariant, checkDensity, checkReadable, contrast, densityCells, settledTexts } from "./checks";
import type { DisplayList, Node } from "./display";

const list = (nodes: Node[], width = 1080): DisplayList => ({ width, height: width * (1920 / 1080), background: "#ffffff", nodes });
const txt = (o: Partial<Extract<Node, { t: "text" }>> & { text: string }): Node => ({ t: "text", x: 100, y: 800, size: 28, weight: 400, font: "sans", color: "#111111", anchor: "start", ...o });

describe("contrast", () => {
  it("follows the WCAG formula", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
  it("blends a faded colour toward the background", () => {
    expect(blend("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});

describe("unreadable", () => {
  it("flags text under the minimum size, scaled with the canvas", () => {
    expect(checkReadable(list([txt({ text: "tiny", size: 14 })])).map((f) => f.kind)).toEqual(["unreadable"]);
    expect(checkReadable(list([txt({ text: "ok", size: 28 })]))).toEqual([]);
    expect(checkReadable(list([txt({ text: "half", size: 12 })], 540))).toEqual([]); // 12 px on a 540 canvas is 24 px at 1080
  });
  it("flags contrast under 3:1 with a message that names the fix", () => {
    const f = checkReadable(list([txt({ text: "2 req/s", color: "#e0a060" })]));
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toMatch(/contrast 2\.\d:1.*ink or muted/);
  });
  it("judges a faded text by its blended colour, and skips deliberate fades and the fixed layout", () => {
    expect(checkReadable(list([txt({ text: "faint", color: "#888888", opacity: 0.7 })])).map((f) => f.text)).toEqual(["faint"]);
    expect(checkReadable(list([txt({ text: "dead label", color: "#333333", opacity: 0.45 })]))).toEqual([]);
    expect(checkReadable(list([txt({ text: "tag", color: "#e0a060", y: 150 })]))).toEqual([]);
  });
  it("sees text inside groups, with the group's opacity", () => {
    const g: Node = { t: "group", opacity: 0.3, children: [txt({ text: "hidden", size: 10 })] };
    expect(checkReadable(list([g]))).toEqual([]);
    const g2: Node = { t: "group", translate: [5, 5], children: [txt({ text: "shown", size: 10 })] };
    expect(settledTexts([g2])[0]!.x0).toBeGreaterThan(100);
    expect(checkReadable(list([g2]))).toHaveLength(1);
  });
});

describe("cut-off", () => {
  it("flags text past the canvas", () => {
    const l = list([txt({ text: "a rather long line that leaves the frame", x: 900, size: 40 })]);
    const f = checkCutOff(l, settledTexts(l.nodes));
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toMatch(/runs past the 1080x1920 canvas.*shorten it/);
  });
  it("flags a label wider than the box it was fitted to", () => {
    const l = list([txt({ text: "API gateway", x: 100, size: 40, weight: 700 })]);
    const t = settledTexts(l.nodes)[0]!;
    const f = checkCutOff(l, [t], [{ text: "API gateway", x0: 100, x1: 100 + (t.x1 - t.x0) / 2, what: "the label of shape gw" }], false);
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toMatch(/label of shape gw.*more columns/);
    expect(checkCutOff(l, [t], [{ text: "API gateway", x0: 90, x1: t.x1 + 20, what: "x" }], false)).toEqual([]);
  });
});

describe("dead-invariant", () => {
  const solid = { stroke: "#666", strokeWidth: 2.5 };
  const nodes: Node[] = [
    { t: "path", d: "M0 0 L10 10", paint: solid, src: "a:gw->s1" },
    { t: "path", d: "M0 0 L10 10", paint: { ...solid, dash: [10, 10] }, src: "a:gw->s2" },
    { t: "path", d: "M0 0 L10 10", paint: solid, src: "a:c1->s3" },
    { t: "circle", cx: 5, cy: 5, r: 10, paint: { fill: "#00f" }, src: "dot:gw>s1" },
    { t: "circle", cx: 5, cy: 5, r: 10, paint: { fill: "#00f" }, src: "dot:c1>s3" },
  ];
  it("flags a solid arrow and a dot on a dead hop, not a dashed arrow or a live hop", () => {
    const f = checkDeadInvariant([{ t: "group", children: nodes }], (id) => id === "gw", (id) => id === "gw");
    expect(f.map((x) => x.message)).toEqual([
      expect.stringMatching(/arrow gw->s1 is drawn solid but gw is dead; make it dashed/),
      expect.stringMatching(/flow dot travels gw->s1 although gw is dead/),
    ]);
  });
  it("is quiet when nothing is dead, and lets a dot finish a hop into a shape that just died", () => {
    expect(checkDeadInvariant(nodes, () => false, () => false)).toEqual([]);
    expect(checkDeadInvariant(nodes.slice(3), (id) => id === "s1", () => false)).toEqual([]);
  });
});

describe("density", () => {
  it("flags a cell with too many texts or shapes and names the grid region", () => {
    const area = { x: 0, y: 0, w: 600, h: 400 };
    const crowd = Array.from({ length: 8 }, (_, i) => ({ x: 10 + i, y: 10 }));
    const f = checkDensity(densityCells(area, crowd, crowd.slice(0, 5)));
    expect(f).toHaveLength(1);
    expect(f[0]!.message).toMatch(/columns 0-4, rows 0-4.*5 shapes and 8 texts/);
    expect(checkDensity(densityCells(area, crowd.slice(0, 3), crowd.slice(0, 2)))).toEqual([]);
  });
});
