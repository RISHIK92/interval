import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Explainer } from "./spec";

const files = ["load-balancer", "consistent-hashing", "pool-failover"];

describe.each(files)("example %s", (name) => {
  const raw = JSON.parse(readFileSync(new URL(`../../../video/examples/${name}.json`, import.meta.url), "utf8"));

  it("parses as an Explainer v2", () => {
    const r = Explainer.safeParse(raw);
    expect(r.success, r.success ? "" : JSON.stringify(r.error.issues, null, 1)).toBe(true);
  });

  // Nothing shows before a step shows it (TTS-5), so an arrow no step shows never
  // appears and its flow dots float (seen in the first end-to-end render).
  it("shows every arrow at some step", () => {
    for (const b of Explainer.parse(raw).beats) {
      if (b.visual.kind !== "diagram") continue;
      const shown = new Set(b.visual.steps.flatMap((s) => s.show ?? []));
      for (const a of b.visual.diagram.arrows) expect(shown, `${b.id}: ${a.from}->${a.to}`).toContain(`${a.from}->${a.to}`);
    }
  });

  it("anchors every step inside its beat narration", () => {
    const ex = Explainer.parse(raw);
    for (const b of ex.beats) {
      const words = b.narration.trim().split(/\s+/).length;
      const v = b.visual;
      const ats: number[] = [];
      if (v.kind === "diagram") ats.push(...v.steps.map((s) => s.at));
      if (v.kind === "hook" || v.kind === "math") ats.push(...v.lines.map((l) => l.at));
      if (v.kind === "math" && v.callout) ats.push(v.callout.at);
      if (v.kind === "cards") ats.push(...v.cards.map((c) => c.at));
      if (v.kind === "checklist") ats.push(...v.items.map((i) => i.at));
      for (const at of ats) expect(at, `${b.id} (${words} words)`).toBeLessThan(words);
    }
  });
});
