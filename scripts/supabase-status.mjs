// Reads the running local Supabase stack (`supabase status -o env`) for scripts that need its URL and keys.
import { spawnSync } from "node:child_process";
import { resolveLighthousePort } from "./lighthouse-port.mjs";

/** Parses `KEY="value"` lines from `supabase status -o env`. */
export function parseStatus(output) {
  return Object.fromEntries(
    [...output.matchAll(/^([A-Z0-9_]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]),
  );
}

/** Stack values, or undefined when the stack is not running. Tries the CLI on PATH, then the repo's. */
export function readStatus() {
  for (const cmd of [["supabase"], ["npx", "--no-install", "supabase"]]) {
    const run = spawnSync(cmd[0], [...cmd.slice(1), "status", "-o", "env"], { encoding: "utf8" });
    if (run.status === 0) return parseStatus(run.stdout);
  }
  return undefined;
}

/** Fixed id of the business created by supabase/seed.sql. */
export const SEED_BUSINESS_ID = "11111111-1111-4111-8111-111111111111";

export const LIVE_TEST_ENV_KEYS = [
  "SUPABASE_TEST_URL",
  "SUPABASE_TEST_SERVICE_ROLE_KEY",
  "SUPABASE_TEST_ANON_KEY",
];

/** Environment for the live contract tests. */
export function liveTestEnv(status) {
  return {
    SUPABASE_TEST_URL: status.API_URL,
    SUPABASE_TEST_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    SUPABASE_TEST_ANON_KEY: status.ANON_KEY,
  };
}

/** Resolve an all-or-nothing explicit target, or values from local Supabase status. */
export function resolveLiveTestEnv(environment, status = {}) {
  const explicitKeys = LIVE_TEST_ENV_KEYS.filter((key) => Object.hasOwn(environment, key));
  if (explicitKeys.length > 0) {
    if (
      explicitKeys.length !== LIVE_TEST_ENV_KEYS.length ||
      LIVE_TEST_ENV_KEYS.some((key) => !environment[key])
    ) {
      throw new Error(
        "Set all three SUPABASE_TEST_URL, SUPABASE_TEST_ANON_KEY, and SUPABASE_TEST_SERVICE_ROLE_KEY variables together with non-empty values; partial overrides are not allowed.",
      );
    }
  }

  const resolved =
    explicitKeys.length === 0
      ? liveTestEnv(status)
      : Object.fromEntries(LIVE_TEST_ENV_KEYS.map((key) => [key, environment[key]]));
  if (LIVE_TEST_ENV_KEYS.some((key) => !resolved[key])) {
    throw new Error(
      "Could not read the local Supabase stack. Run `npm run db:start` first, or export all three SUPABASE_TEST_* variables.",
    );
  }

  let target;
  try {
    target = new URL(resolved.SUPABASE_TEST_URL);
  } catch {
    throw new Error("SUPABASE_TEST_URL must be a valid URL.");
  }
  const hostname = target.hostname.toLowerCase();
  const isLoopback =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]";
  if (!isLoopback && environment.SUPABASE_TEST_ALLOW_REMOTE !== "1") {
    throw new Error(
      "Refusing to run destructive live contract tests against a non-loopback SUPABASE_TEST_URL. Set SUPABASE_TEST_ALLOW_REMOTE=1 only when intentional.",
    );
  }

  return resolved;
}

/**
 * Environment for a production build that prerenders the catalog from the local stack.
 * @param {Record<string, string>} status
 * @param {Record<string, string | undefined>} [environment]
 */
export function buildEnv(status, environment = process.env) {
  const port = resolveLighthousePort(environment);
  return {
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
    NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${port}`,
    STOREFRONT_BUSINESS_ID: SEED_BUSINESS_ID,
    DATA_SOURCE: "supabase",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}
