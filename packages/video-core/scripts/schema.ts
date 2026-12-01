// Generates the JSON Schema files the Python worker checks model drafts against.
// The zod schemas in src/spec.ts are the single definition; nothing is hand-written here.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { Explainer, Learner } from "../src/spec.ts";

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "schema");
mkdirSync(outDir, { recursive: true });

const targets: Array<[string, z.ZodType]> = [
  ["explainer.schema.json", Explainer],
  ["learner.schema.json", Learner],
];

for (const [file, schema] of targets) {
  const json = z.toJSONSchema(schema, { io: "input" });
  writeFileSync(resolve(outDir, file), JSON.stringify(json, null, 2) + "\n");
  console.log(`wrote schema/${file}`);
}
