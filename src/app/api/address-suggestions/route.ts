import { cacheLife } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import {
  ADDRESS_SUGGESTIONS_RATE_LIMIT_MAX_REQUESTS,
  ADDRESS_SUGGESTIONS_RATE_LIMIT_WINDOW_MS,
  addressSuggestionQuerySchema,
  normalizeAddressSuggestionQuery,
  type AddressSuggestion,
} from "@/domain/address-suggestion";
import { searchAddressSuggestions } from "@/lib/geocoding/geoplateforme";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";

async function getCachedAddressSuggestions(normalizedQuery: string): Promise<AddressSuggestion[]> {
  "use cache";
  cacheLife("days");
  return searchAddressSuggestions(normalizedQuery);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const rawForwarded = request.headers.get("x-forwarded-for");
  // No shared fallback bucket: unknown IPs must not be able to lock each other out.
  const clientIp =
    (rawForwarded?.split(",")[0] ?? request.headers.get("x-real-ip"))?.trim() || null;

  if (clientIp) {
    const rateCheck = getGlobalRateLimiter().check(
      `address-suggestions-ip:${clientIp}`,
      ADDRESS_SUGGESTIONS_RATE_LIMIT_MAX_REQUESTS,
      ADDRESS_SUGGESTIONS_RATE_LIMIT_WINDOW_MS,
    );
    if (!rateCheck.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rateCheck.resetAt - Date.now()) / 1000));
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
      );
    }
  }

  const rawQuery = request.nextUrl.searchParams.get("q") ?? "";
  const parsed = addressSuggestionQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  try {
    const suggestions = await getCachedAddressSuggestions(
      normalizeAddressSuggestionQuery(parsed.data),
    );
    return NextResponse.json({ suggestions }, { status: 200 });
  } catch {
    return NextResponse.json({ suggestions: [] }, { status: 200 });
  }
}
