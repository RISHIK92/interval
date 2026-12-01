// Frame-level QA: `npx tsx scripts/qa.ts <spec.json> [--clips '{"HashRing":"path/clip.json"}']`.
// The checks live in src/qa.ts (runQa), shared with the layout solver (src/solve.ts), so both judge the same frames.
// Prints {"ok", "frames", "issues": [...]} as JSON.
import { readFileSync } from "node:fs";
import { Explainer, runQa } from "../src/index.ts";
import type { GeometryClip } from "../src/index.ts";

const file = process.argv[2];
if (!file) throw new Error("usage: qa.ts <spec.json> [--clips json]");
const ci = process.argv.indexOf("--clips");
const clips: Record<string, GeometryClip> = {};
if (ci > 0) for (const [k, p] of Object.entries(JSON.parse(process.argv[ci + 1]!) as Record<string, string>)) clips[k] = JSON.parse(readFileSync(p, "utf8"));

const r = runQa(Explainer.parse(JSON.parse(readFileSync(file, "utf8"))), { clips });
console.log(JSON.stringify({ ok: r.ok, frames: r.frames, issues: r.issues.slice(0, 30).map(({ shapes: _s, arrow: _a, group: _g, ...i }) => i) }));
