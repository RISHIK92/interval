// Layout solver CLI: `npx tsx scripts/solve.ts <spec.json>` solves the diagram geometry in place
// (src/solve.ts) and prints {"changes": [...], "unsolved": [...]} as JSON. `unsolved` are the only
// layout problems left for the drafting model.
import { readFileSync, writeFileSync } from "node:fs";
import { solveLayout } from "../src/index.ts";

const file = process.argv[2];
if (!file) throw new Error("usage: solve.ts <spec.json>");
const r = solveLayout(JSON.parse(readFileSync(file, "utf8")));
if (r.changes.length > 0) writeFileSync(file, JSON.stringify(r.spec, null, 2) + "\n");
console.log(JSON.stringify({ changes: r.changes, unsolved: r.unsolved }));
