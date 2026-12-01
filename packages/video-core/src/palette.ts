import { colors, families } from "@interval/tokens";
import type { Explainer, Role } from "./spec";

// Role → hex for one theme and topic family, from Interval's tokens only.
export type Palette = Record<Role, string> & {
  paper: string;
  well: string;
  soft: string;
  faint: string; // dead shapes, quiet outlines
  wrong: string;
  familyTint: string;
  familyLeft: string;
  familyRight: string;
  familyLine: string;
};

export function palette(theme: "light" | "dark", family: Explainer["family"]): Palette {
  const f = families[family];
  const c = (k: keyof typeof colors) => colors[k][theme];
  return {
    ink: c("ink"),
    muted: c("ink-muted"),
    data: c("select"),
    go: c("go"),
    live: c("live"),
    control: families.review.line[theme],
    family: f.left[theme],
    paper: c("page"),
    well: c("well"),
    soft: c("ink-soft"),
    faint: c("hairline-strong"),
    wrong: c("wrong"),
    familyTint: f.tint[theme],
    familyLeft: f.left[theme],
    familyRight: f.right[theme],
    familyLine: f.line[theme],
  };
}
