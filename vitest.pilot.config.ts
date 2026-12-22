import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Prepares the 10 pilot accounts on a sandbox database. Run: SEED_DATABASE_URL=... PILOT_PASSWORD_FILE=... npx vitest run --config vitest.pilot.config.ts
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["scripts/pilot-accounts.seed.ts", "scripts/pilot-fixtures.seed.ts"], fileParallelism: false, testTimeout: 120_000, hookTimeout: 120_000 },
});
