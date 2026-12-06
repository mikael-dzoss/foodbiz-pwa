import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cacheLife } from "next/cache";
import { ADDRESS_SUGGESTIONS_RATE_LIMIT_MAX_REQUESTS } from "@/domain/address-suggestion";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { unknownLocaleRewrite } from "@/proxy";
import { GET } from "../route";

function makeRequest(query?: string, headers?: Record<string, string>): NextRequest {
  const url = new URL("http://localhost:3000/api/address-suggestions");
  if (query !== undefined) {
    url.searchParams.set("q", query);
  }
  return new NextRequest(url, { headers });
}

describe("GET /api/address-suggestions", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    getGlobalRateLimiter().reset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ["missing q", undefined],
    ["empty q", ""],
    ["too short", "ab"],
    ["too short after trim", "  ab  "],
    ["too long", "a".repeat(201)],
  ])("returns 400 with no-store when query is invalid (%s)", async (_label, query) => {
    const response = await GET(makeRequest(query));
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns suggestions with private max-age=300 and does not cache typed text server-side", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [2.325983, 48.876142] },
              properties: {
                label: "8 Rue de Londres 75009 Paris",
                postcode: "75009",
                city: "Paris",
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const response = await GET(
      makeRequest("  8   Rue de  Londres ", { "x-forwarded-for": "203.0.113.10, 10.0.0.1" }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(cacheLife).not.toHaveBeenCalled();
    const [calledUrl] = fetchMock.mock.calls[0]!;
    expect(new URL(String(calledUrl)).searchParams.get("q")).toBe("8   Rue de  Londres");
    expect(body).toEqual({
      suggestions: [
        {
          label: "8 Rue de Londres 75009 Paris",
          postcode: "75009",
          city: "Paris",
          lat: 48.876142,
          lng: 2.325983,
        },
      ],
    });
  });

  it("returns 200 no-store with empty suggestions when upstream fails, without logging query text", async () => {
    const logSpy = vi.spyOn(console, "log");
    const warnSpy = vi.spyOn(console, "warn");
    const errorSpy = vi.spyOn(console, "error");
    const infoSpy = vi.spyOn(console, "info");

    fetchMock.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));

    const secretQuery = "15 Rue Confidentielle 75001 Paris";
    const response = await GET(makeRequest(secretQuery));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ suggestions: [] });

    const allLogged = [
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
      ...infoSpy.mock.calls,
    ]
      .flat()
      .map(String)
      .join(" ");
    expect(allLogged).not.toContain("Confidentielle");
  });

  it("returns 200 no-store with empty suggestions when upstream times out", async () => {
    vi.useFakeTimers();

    fetchMock.mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError"));
          });
        }),
    );

    const responsePromise = GET(makeRequest("10 Rue de Rivoli"));
    await vi.advanceTimersByTimeAsync(3000);
    const response = await responsePromise;

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ suggestions: [] });
  });

  it("rate limits per client IP with 429 no-store when exceeded while keeping distinct IPs isolated", async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200 }),
    );

    for (let i = 0; i < ADDRESS_SUGGESTIONS_RATE_LIMIT_MAX_REQUESTS; i++) {
      const okRes = await GET(
        makeRequest("8 Rue de Londres", { "x-forwarded-for": "198.51.100.42, 10.0.0.1" }),
      );
      expect(okRes.status).toBe(200);
    }

    const blockedRes = await GET(
      makeRequest("8 Rue de Londres", { "x-forwarded-for": "198.51.100.42" }),
    );
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get("cache-control")).toBe("no-store");
    expect(blockedRes.headers.get("retry-after")).toBeTruthy();

    // Another client IP using x-real-ip is unaffected.
    const otherIpRes = await GET(makeRequest("8 Rue de Londres", { "x-real-ip": "198.51.100.99" }));
    expect(otherIpRes.status).toBe(200);
    expect(otherIpRes.headers.get("cache-control")).toBe("private, max-age=300");
  });

  it("prefers x-real-ip over spoofed x-forwarded-for and rate-limits unresolvable IPs in a shared bucket", async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200 }),
    );

    // Spoofed x-forwarded-for cannot bypass x-real-ip.
    for (let i = 0; i < ADDRESS_SUGGESTIONS_RATE_LIMIT_MAX_REQUESTS; i++) {
      const okRes = await GET(
        makeRequest("8 Rue de Londres", {
          "x-real-ip": "198.51.100.55",
          "x-forwarded-for": `203.0.113.${i + 1}`,
        }),
      );
      expect(okRes.status).toBe(200);
    }

    const spoofBlockedRes = await GET(
      makeRequest("8 Rue de Londres", {
        "x-real-ip": "198.51.100.55",
        "x-forwarded-for": "203.0.113.250",
      }),
    );
    expect(spoofBlockedRes.status).toBe(429);

    // Missing headers share the unknown bucket instead of being unlimited.
    for (let i = 0; i < ADDRESS_SUGGESTIONS_RATE_LIMIT_MAX_REQUESTS; i++) {
      const okRes = await GET(makeRequest("8 Rue de Londres"));
      expect(okRes.status).toBe(200);
    }

    const unknownBlockedRes = await GET(makeRequest("8 Rue de Londres"));
    expect(unknownBlockedRes.status).toBe(429);
    expect(unknownBlockedRes.headers.get("cache-control")).toBe("no-store");

    // Known IPs stay isolated from the unknown bucket.
    const knownIpRes = await GET(makeRequest("8 Rue de Londres", { "x-real-ip": "198.51.100.77" }));
    expect(knownIpRes.status).toBe(200);
  });

  it("is excluded from storefront locale rewriting in proxy", () => {
    expect(unknownLocaleRewrite("/api/address-suggestions")).toBeNull();
  });
});
