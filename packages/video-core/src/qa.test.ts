import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Shape = { id: string; at: { col: number; row: number }; label: string };
type Issue = { beat: string; kind: string; message: string };
const base = JSON.parse(readFileSync(new URL("../../../video/examples/load-balancer.json", import.meta.url), "utf8"));
const dir = mkdtempSync(join(tmpdir(), "qa-"));

function qa(mutate: (shapes: Shape[]) => void, name: string): { ok: boolean; issues: Issue[] } {
  const spec = structuredClone(base);
  mutate(spec.beats.find((b: { id: string }) => b.id === "one-server").visual.diagram.shapes);
  const f = join(dir, `${name}.json`);
  writeFileSync(f, JSON.stringify(spec));
  return JSON.parse(execFileSync("npx", ["tsx", "scripts/qa.ts", f], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!);
}

describe("qa.ts text collisions", () => {
  it("passes the untouched example", () => {
    expect(qa(() => {}, "clean").issues.filter((i) => i.kind === "overlap" || i.kind === "line-through-text")).toEqual([]);
  });

  it("flags a crowded spec whose labels cannot all be placed, with an actionable message", () => {
    const spec = structuredClone(base);
    for (const a of spec.beats.find((b: { id: string }) => b.id === "one-server").visual.diagram.arrows) a.label = "auth, rate limits";
    const f = join(dir, "crowded.json");
    writeFileSync(f, JSON.stringify(spec));
    const r = JSON.parse(execFileSync("npx", ["tsx", "scripts/qa.ts", f], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!);
    const hits = (r.issues as Issue[]).filter((i) => i.beat === "one-server" && (i.kind === "overlap" || i.kind === "line-through-text"));
    expect(hits.length, JSON.stringify(r.issues)).toBeGreaterThan(0);
    expect(hits[0]!.message).toMatch(/shorten|move/);
  });

  it("flags an arrow running through another shape", () => {
    const r = qa((sh) => (sh.find((s) => s.id === "c4")!.at = { col: 10, row: 5 }), "through");
    expect(r.issues.some((i) => i.kind === "line-through-text" && /runs through/.test(i.message)), JSON.stringify(r.issues)).toBe(true);
  });

  it("resolve.ts --screen-facts lists group member counts, status labels and the example's numbers", () => {
    const f = new URL("../../../video/examples/generated/autoscaling/spec.json", import.meta.url).pathname;
    const out = JSON.parse(execFileSync("npx", ["tsx", "scripts/resolve.ts", f, "--screen-facts"], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!);
    expect(out.numbers.users).toBe(50000);
    const lines: string[] = out.facts.find((x: { beat: string }) => x.beat === "scaling").steps[0].lines;
    expect(lines).toContain('status label under grp ("autoscaling group"): "2 running"');
    expect(lines).toContain('count: 6 "server" shapes drawn (6 alive, 0 dead, 0 hot)');
    expect(lines.some((l) => l.startsWith('count: group "autoscaling group"'))).toBe(true);
  });
}, 120_000);
