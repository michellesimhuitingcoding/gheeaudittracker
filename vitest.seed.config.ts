import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Builds the fictional sandbox firm. Run: SEED_DATABASE_URL=... npx vitest run --config vitest.seed.config.ts
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["scripts/sandbox-seed.seed.ts"], fileParallelism: false, testTimeout: 600_000, hookTimeout: 600_000 },
});
