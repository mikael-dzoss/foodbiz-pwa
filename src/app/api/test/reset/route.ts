import { testHooksEnabled } from "@/lib/test-hooks";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { resetMockData } from "@/lib/repositories/mock";

/** E2E only: resets the in-memory mock data and rate-limiter buckets to seed state. 404 unless `testHooksEnabled`. */
export function POST(): Response {
  if (!testHooksEnabled(process.env)) return new Response(null, { status: 404 });
  resetMockData();
  getGlobalRateLimiter().reset();
  return new Response(null, { status: 204 });
}
