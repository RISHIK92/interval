import { describe, expect, it } from "vitest";
import { pathLength } from "./pathLength";

describe("pathLength", () => {
  it("lines", () => expect(pathLength("M0 0 L3 4")).toBeCloseTo(5));
  it("close", () => expect(pathLength("M0 0 L10 0 L10 10 Z")).toBeCloseTo(20 + Math.SQRT2 * 10));
  it("relative + H/V", () => expect(pathLength("m1 1 h5 v5")).toBeCloseTo(10));
  it("cubic straight", () => expect(pathLength("M0 0 C 10 0 20 0 30 0")).toBeCloseTo(30, 3));
  it("quadratic", () => expect(pathLength("M0 0 Q 50 0 100 0")).toBeCloseTo(100, 3));
  it("circle-ish cubic", () => {
    const k = 0.5522847498 * 50;
    expect(pathLength(`M50 0 C${50 + k} 0 100 ${50 - k} 100 50`)).toBeCloseTo((Math.PI * 100) / 4, 1);
  });
  it("implicit lineto and commas", () => expect(pathLength("M0,0 3,4 3,10")).toBeCloseTo(11));
});
