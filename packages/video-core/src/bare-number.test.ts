import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// golden-4 (2026-12-01): jwt failed on "base64" read as a bare number 64. Digits inside a word
// (base64, SHA256, HTTP2, IPv6, L4) are part of a name; a standalone figure still is not allowed.
function issues(narration: string): string {
  const spec = JSON.parse(readFileSync(new URL("../../../video/examples/load-balancer.json", import.meta.url), "utf8"));
  spec.beats[0].narration = narration;
  const f = join(mkdtempSync(join(tmpdir(), "bare-")), "s.json");
  writeFileSync(f, JSON.stringify(spec));
  const out = JSON.parse(execFileSync("npx", ["tsx", "scripts/validate.ts", f], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").pop()!);
  return out.issues.map((i: { message: string }) => i.message).join("\n");
}

describe("bare numbers", () => {
  it("does not flag digits inside a name", () => {
    expect(issues("It travels base64 encoded, signed with SHA256 over HTTP2 or IPv6 at L4.")).not.toMatch(/bare number/);
  });
  it("still flags a standalone figure", () => {
    expect(issues("It handles 64 requests at once.")).toMatch(/bare number "64"/);
  });
});
