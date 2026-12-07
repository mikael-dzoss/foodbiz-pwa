import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  INVITATION,
  INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS,
  INVITE_TOKEN_COOKIE_NAME,
} from "@/domain/invitations";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { GET } from "../route";

const VALID_TOKEN = "0123456789abcdef".repeat(4);

function makeInviteRequest(token: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost:3000/manage/invite/${token}`, { headers });
}

describe("GET /manage/invite/[token] (#521)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    getGlobalRateLimiter().reset();
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stores a valid 64-char hex token in an httpOnly SameSite=Lax path=/ 30m cookie and redirects without token in URL", async () => {
    const request = makeInviteRequest(VALID_TOKEN);
    const response = await GET(request, { params: Promise.resolve({ token: VALID_TOKEN }) });

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/manage/login");
    expect(location).not.toContain(VALID_TOKEN);
    expect(location).not.toContain("next=");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");

    const cookie = response.cookies.get(INVITE_TOKEN_COOKIE_NAME);
    expect(cookie).toMatchObject({
      name: INVITE_TOKEN_COOKIE_NAME,
      value: VALID_TOKEN,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false,
      maxAge: INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS,
    });
  });

  it("marks the invite cookie Secure in real production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const request = makeInviteRequest(VALID_TOKEN);
    const response = await GET(request, { params: Promise.resolve({ token: VALID_TOKEN }) });

    const cookie = response.cookies.get(INVITE_TOKEN_COOKIE_NAME);
    expect(cookie?.secure).toBe(true);
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("lax");
    expect(cookie?.path).toBe("/");
  });

  it.each(["short", "A".repeat(64), "g".repeat(64), `${"a".repeat(63)}!`, "not-a-token"])(
    "rejects invalid token shape (%s) without setting a cookie",
    async (badToken) => {
      const request = makeInviteRequest(badToken);
      const response = await GET(request, { params: Promise.resolve({ token: badToken }) });

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/manage/login?error=invitation_invalid",
      );
      expect(response.cookies.get(INVITE_TOKEN_COOKIE_NAME)).toBeUndefined();
      expect(response.headers.get("set-cookie")).toBeNull();
    },
  );

  it("rate-limits lookups per IP, logs hashed IP only, and never sets cookie once exceeded", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const headers = { "x-real-ip": "203.0.113.42" };

    for (let i = 0; i < INVITATION.LOOKUP_RATE_LIMIT_IP_MAX_REQUESTS; i++) {
      const res = await GET(makeInviteRequest(VALID_TOKEN, headers), {
        params: Promise.resolve({ token: VALID_TOKEN }),
      });
      expect(res.headers.get("location")).toBe("http://localhost:3000/manage/login");
    }

    const blocked = await GET(makeInviteRequest(VALID_TOKEN, headers), {
      params: Promise.resolve({ token: VALID_TOKEN }),
    });
    expect(blocked.status).toBe(307);
    expect(blocked.headers.get("location")).toBe(
      "http://localhost:3000/manage/login?error=rate_limited",
    );
    expect(blocked.cookies.get(INVITE_TOKEN_COOKIE_NAME)).toBeUndefined();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warnSpy.mock.calls[0]);
    expect(logged).toContain("invite_lookup_rate_limit_ip");
    expect(logged).not.toContain("203.0.113.42");
    expect(logged).not.toContain(VALID_TOKEN);
  });

  it("skips rate limiting when client IP is unknown so visitors do not share an unknown bucket", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    for (let i = 0; i < INVITATION.LOOKUP_RATE_LIMIT_IP_MAX_REQUESTS + 5; i++) {
      const res = await GET(makeInviteRequest(VALID_TOKEN), {
        params: Promise.resolve({ token: VALID_TOKEN }),
      });
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("http://localhost:3000/manage/login");
      expect(res.cookies.get(INVITE_TOKEN_COOKIE_NAME)?.value).toBe(VALID_TOKEN);
    }

    // Invalid IP headers resolve to null and are likewise not pooled into a shared bucket.
    const invalidHeaderRes = await GET(
      makeInviteRequest(VALID_TOKEN, { "x-real-ip": "not-an-ip" }),
      { params: Promise.resolve({ token: VALID_TOKEN }) },
    );
    expect(invalidHeaderRes.status).toBe(307);
    expect(invalidHeaderRes.headers.get("location")).toBe("http://localhost:3000/manage/login");
    expect(invalidHeaderRes.cookies.get(INVITE_TOKEN_COOKIE_NAME)?.value).toBe(VALID_TOKEN);

    expect(warnSpy).not.toHaveBeenCalled();
  });
});
