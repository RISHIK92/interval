import { defineConfig } from "vitest/config";

// Several suites run scripts/validate.ts and qa.ts in a tsx subprocess; under a full parallel
// run each start can take several seconds, past vitest's 5 s default.
export default defineConfig({ test: { testTimeout: 30_000 } });
