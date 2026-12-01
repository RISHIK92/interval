import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// golden-2 (2026-12-01): "nodes ×8" drawn as 4 copies + "+4 more" was reported as "7 member
// shapes drawn", counting the overflow marker and an unrelated shape inside the frame, and
// three videos went to review for a count that was right.
describe("resolve.ts --screen-facts pool counts", () => {
  it("reports copies shown, the overflow marker's share and the total, and nothing else", () => {
    const spec = JSON.parse(readFileSync(new URL("../../../video/examples/load-balancer.json", import.meta.url), "utf8"));
    spec.scenarios = spec.scenarios.slice(0, 1);
    const b = spec.beats.find((x: { visual: { kind: string } }) => x.visual.kind === "diagram");
    spec.beats = [b];
    b.visual = {
      kind: "diagram",
      diagram: {
        title: "ring",
        shapes: [
          { id: "n", kind: "service", label: "n{i}", at: { col: 2, row: 4 }, size: { cols: 20, rows: 2 }, repeat: { count: "8", max: 5, dir: "row", pool: "nodes ×{n}" } },
          { id: "keys", kind: "note", label: "keys", at: { col: 9, row: 9 } },
        ],
        arrows: [],
      },
      steps: [{ at: 0, show: ["n", "keys"], describe: "all" }],
    };
    const f = join(mkdtempSync(join(tmpdir(), "facts-")), "s.json");
    writeFileSync(f, JSON.stringify(spec));
    const out = JSON.parse(execFileSync("npx", ["tsx", "scripts/resolve.ts", f, "--screen-facts"], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!);
    const text = (out.facts as { steps: { lines: string[] }[] }[]).flatMap((b) => b.steps.flatMap((st) => st.lines)).join("\n");
    expect(text).toMatch(/group "nodes ×8" \(n-pool\) shows 4 of its 8 members \(n1, n2, n3, n4\) plus a "\+4 more" marker/);
    expect(text).not.toMatch(/member shapes drawn/);
  });
});
