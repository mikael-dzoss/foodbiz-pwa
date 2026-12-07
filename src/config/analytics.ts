import "server-only";
import { testHooksEnabled } from "@/lib/test-hooks";
import { getServerEnv } from "./env";

/**
 * Returns whether cookieless product analytics recording is enabled on the server.
 * Disabled in dev, test, and E2E test-hook environments unless `ANALYTICS_ENABLED=true`.
 * Enabled in staging and production unless `ANALYTICS_ENABLED=false`.
 */
export function isProductAnalyticsEnabled(): boolean {
  const env = getServerEnv();
  if (env.ANALYTICS_ENABLED !== undefined) {
    return env.ANALYTICS_ENABLED;
  }
  if (testHooksEnabled(env) || env.E2E_TEST_HOOKS === "1") {
    return false;
  }
  const appEnv = env.APP_ENV ?? env.NODE_ENV;
  if (
    appEnv === "development" ||
    appEnv === "test" ||
    env.NODE_ENV === "development" ||
    env.NODE_ENV === "test"
  ) {
    return false;
  }
  return true;
}
