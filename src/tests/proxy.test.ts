import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy, unknownLocaleRewrite } from "@/proxy";
import { NextRequest, NextResponse } from "next/server";
import { MOCK_AUTH_COOKIE_NAME } from "@/domain/auth";
import { updateSession } from "@/lib/supabase/proxy";

vi.mock("@/lib/supabase/proxy", () => ({
  updateSession: vi.fn(async () => NextResponse.next()),
}));

describe("proxy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["/manage/login", "/en", "/manage"])(
    "serves %s in mock mode without Supabase configuration or session refresh",
    async (path) => {
      const request = new NextRequest(`http://localhost:3000${path}`, {
        headers: { cookie: `${MOCK_AUTH_COOKIE_NAME}=active` },
      });

      const response = await proxy(request);

      expect(response.status).toBe(200);
      expect(updateSession).not.toHaveBeenCalled();
    },
  );

  it.each(["development", "production"])(
    "preserves Supabase session refresh in %s",
    async (nodeEnv) => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NODE_ENV", nodeEnv);
      const refreshed = NextResponse.next();
      vi.mocked(updateSession).mockResolvedValueOnce(refreshed);
      const request = new NextRequest("http://localhost:3000/manage/login");

      expect(await proxy(request)).toBe(refreshed);
      expect(updateSession).toHaveBeenCalledWith(request);
    },
  );

  it("delegates /manage/orders to updateSession when DATA_SOURCE is supabase", async () => {
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NODE_ENV", "development");
    const redirected = NextResponse.redirect(
      "http://localhost:3000/manage/login?next=%2Fmanage%2Forders",
    );
    vi.mocked(updateSession).mockResolvedValueOnce(redirected);

    const request = new NextRequest("http://localhost:3000/manage/orders");
    const response = await proxy(request);

    expect(updateSession).toHaveBeenCalledWith(request);
    expect(response).toBe(redirected);
  });

  it("rejects mock mode in production before redirecting or refreshing sessions", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const request = new NextRequest("http://localhost:3000/manage/orders");

    await expect(proxy(request)).rejects.toThrow("DATA_SOURCE cannot be 'mock' in production");
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("redirects to /manage/login when accessing /manage with missing mock cookie", async () => {
    const request = new NextRequest("http://localhost:3000/manage/orders");

    const response = await proxy(request);
    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/manage/login?next=%2Fmanage%2Forders");
  });

  it("redirects to /manage/login when accessing /manage with signed-out mock cookie", async () => {
    const request = new NextRequest("http://localhost:3000/manage/orders", {
      headers: {
        cookie: `${MOCK_AUTH_COOKIE_NAME}=signed-out`,
      },
    });

    const response = await proxy(request);
    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/manage/login?next=%2Fmanage%2Forders");
  });

  it("does not redirect /manage/login even if signed-out", async () => {
    const request = new NextRequest("http://localhost:3000/manage/login", {
      headers: {
        cookie: `${MOCK_AUTH_COOKIE_NAME}=signed-out`,
      },
    });

    const response = await proxy(request);
    expect(response.status).toBe(200);
  });

  it("does not redirect /manage/invite/<64-hex> or /manage/invite/accept when unauthenticated", async () => {
    const token = "a".repeat(64);
    for (const path of [`/manage/invite/${token}`, "/manage/invite/accept"]) {
      const request = new NextRequest(`http://localhost:3000${path}`);
      const response = await proxy(request);
      expect(response.status).toBe(200);
    }
  });

  it.each([
    "/manage/invite/",
    "/manage/invite/short",
    "/manage/invite/accept/extra",
    `/manage/invite/${"A".repeat(64)}`,
  ])("redirects non-allowlisted invite subpath %s when unauthenticated", async (path) => {
    const request = new NextRequest(`http://localhost:3000${path}`);
    const response = await proxy(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain(
      `/manage/login?next=${encodeURIComponent(path)}`,
    );
  });

  it("allows /manage when mock session is active", async () => {
    const request = new NextRequest("http://localhost:3000/manage", {
      headers: {
        cookie: `${MOCK_AUTH_COOKIE_NAME}=active`,
      },
    });

    const response = await proxy(request);
    expect(response.status).toBe(200);
  });
});

describe("unknownLocaleRewrite", () => {
  it.each([
    ["/zzz", "/en/__unknown/zzz"],
    ["/de/cart", "/en/__unknown/de/cart"],
  ])("rewrites %s under the default locale to an unmatched path", (path, expected) => {
    expect(unknownLocaleRewrite(path)).toBe(expected);
  });

  it.each([
    "/",
    "/en",
    "/fr/cart",
    "/manage",
    "/manage/orders",
    "/auth/callback",
    "/patterns",
    "/api/test/reset",
  ])("leaves %s alone", (path) => {
    expect(unknownLocaleRewrite(path)).toBeNull();
  });

  it("rewrites an unknown-locale request in the proxy", async () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    const response = await proxy(new NextRequest("http://localhost:3000/de/cart"));
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "http://localhost:3000/en/__unknown/de/cart",
    );
    vi.unstubAllEnvs();
  });
});

describe("proxy matcher", () => {
  it.each([
    "/manage/manifest.webmanifest",
    "/fr/manifest.webmanifest",
    "/en/manifest.webmanifest",
    "/manifest.webmanifest",
  ])("does not intercept %s so browsers can fetch manifests without auth cookies", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(false);
  });

  it.each([
    "/manage",
    "/manage/orders",
    "/manage/manifest.webmanifest/extra",
    "/manage/avatars/a1111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp",
    "/manage/avatars/a1111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png",
    "/manage/avatars/a1111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg",
    "/en",
    "/fr/cart",
  ])("still intercepts %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(true);
  });

  it("still skips public static image assets outside /manage/avatars", () => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: "/images/hero.webp" })).toBe(
      false,
    );
  });
});
