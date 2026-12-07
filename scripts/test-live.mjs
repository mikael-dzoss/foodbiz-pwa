import { spawnSync } from "node:child_process";
import { LIVE_TEST_ENV_KEYS, readStatus, resolveLiveTestEnv } from "./supabase-status.mjs";

const hasExplicitEnv = LIVE_TEST_ENV_KEYS.some((key) => Object.hasOwn(process.env, key));
let liveEnv;
try {
  liveEnv = resolveLiveTestEnv(process.env, hasExplicitEnv ? {} : (readStatus() ?? {}));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
const env = { ...process.env, ...liveEnv };

const result = spawnSync(
  "npx",
  [
    "--no-install",
    "vitest",
    "run",
    "src/lib/repositories/tests/supabase-live.contract.test.ts",
    "src/lib/supabase/tests/storage-live.contract.test.ts",
    "src/lib/supabase/tests/realtime-live.contract.test.ts",
    "src/features/auth/tests/password-recovery-live.contract.test.ts",
    "src/features/auth/tests/invite-signup-live.contract.test.ts",
  ],
  { env, stdio: "inherit" },
);

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
