import { describe, expect, it, vi, beforeEach } from "vitest";
import { signOutAction, signInMockAction, signInWithGoogleAction } from "../actions";
import { MOCK_AUTH_COOKIE_NAME } from "@/domain/auth";
import { LOCALE_COOKIE } from "@/domain/i18n";
import { getManagerStorefrontEntryAction } from "../manager-entry-action";

const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    mockRedirect(url);
    throw new Error(`REDIRECT:${url}`);
  },
}));

const mockCookiesSet = vi.fn();
const mockHeadersGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    set: mockCookiesSet,
  })),
  headers: vi.fn(async () => ({
    get: mockHeadersGet,
  })),
}));

const mockSignOut = vi.fn();
const mockSignInWithOAuth = vi.fn();
const mockCreateClient = vi.fn(() => ({
  auth: {
    signOut: mockSignOut,
    signInWithOAuth: mockSignInWithOAuth,
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

const mockGetManagerSession = vi.fn();
vi.mock("@/lib/auth", () => ({
  getManagerSession: () => mockGetManagerSession(),
}));

describe("features: auth actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    mockSignInWithOAuth.mockReset();
    mockSignOut.mockReset();
    mockGetManagerSession.mockReset();
    mockHeadersGet.mockReturnValue(null);
  });

  describe("getManagerStorefrontEntryAction", () => {
    it("returns the manager target after re-checking an active manager session", async () => {
      mockGetManagerSession.mockResolvedValueOnce({ user: { role: "manager" } });

      await expect(getManagerStorefrontEntryAction({ source: "manager-more" })).resolves.toEqual({
        ok: true,
        data: { show: true, redirectTarget: "/manage/more" },
      });
    });

    it("returns no target for an unauthenticated visitor or customer", async () => {
      mockGetManagerSession.mockResolvedValueOnce(null);

      await expect(getManagerStorefrontEntryAction({ source: "manager-more" })).resolves.toEqual({
        ok: true,
        data: { show: false, redirectTarget: null },
      });
    });

    it("rejects invalid client input before checking the session", async () => {
      const result = await getManagerStorefrontEntryAction({ source: "storefront" });

      expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(mockGetManagerSession).not.toHaveBeenCalled();
    });
  });

  describe("signOutAction", () => {
    it("sets mock cookie to signed-out and redirects to /manage/login in mock mode", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      vi.stubEnv("NODE_ENV", "development");

      await expect(signOutAction()).rejects.toThrow("REDIRECT:/manage/login");
      expect(mockCookiesSet).toHaveBeenCalledWith(
        LOCALE_COOKIE,
        "",
        expect.objectContaining({ path: "/", maxAge: 0 }),
      );
      expect(mockCookiesSet).toHaveBeenCalledWith(
        MOCK_AUTH_COOKIE_NAME,
        "signed-out",
        expect.objectContaining({ path: "/" }),
      );
      expect(mockRedirect).toHaveBeenCalledWith("/manage/login");
      expect(mockSignOut).not.toHaveBeenCalled();
    });

    it("calls supabase.auth.signOut and redirects to /manage/login in supabase mode", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

      mockSignOut.mockResolvedValueOnce({ error: null });

      await expect(signOutAction()).rejects.toThrow("REDIRECT:/manage/login");
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockCookiesSet).toHaveBeenCalledWith(
        LOCALE_COOKIE,
        "",
        expect.objectContaining({ path: "/", maxAge: 0 }),
      );
      expect(mockRedirect).toHaveBeenCalledWith("/manage/login");
    });

    it("keeps a supported locale on the login redirect and ignores unsupported ones (#512)", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      vi.stubEnv("NODE_ENV", "development");

      const fr = new FormData();
      fr.set("locale", "fr");
      await expect(signOutAction(fr)).rejects.toThrow("REDIRECT:/manage/login?locale=fr");

      const bogus = new FormData();
      bogus.set("locale", "https://evil.example");
      await expect(signOutAction(bogus)).rejects.toThrow(/REDIRECT:\/manage\/login$/);
    });
  });

  describe("signInMockAction", () => {
    it("sets mock cookie to active and redirects to /manage in development", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      vi.stubEnv("NODE_ENV", "development");

      await expect(signInMockAction()).rejects.toThrow("REDIRECT:/manage");
      expect(mockCookiesSet).toHaveBeenCalledWith(
        MOCK_AUTH_COOKIE_NAME,
        "active",
        expect.objectContaining({ path: "/" }),
      );
      expect(mockRedirect).toHaveBeenCalledWith("/manage");
    });

    it("throws error in production", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      vi.stubEnv("NODE_ENV", "production");

      await expect(signInMockAction()).rejects.toThrow(/cannot be enabled in production/i);
      expect(mockCookiesSet).not.toHaveBeenCalled();
    });
  });

  describe("signInWithGoogleAction", () => {
    describe("mock mode", () => {
      it("sets mock cookie to active and redirects to /manage when next is not provided", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "development");

        await expect(signInWithGoogleAction()).rejects.toThrow("REDIRECT:/manage");
        expect(mockCookiesSet).toHaveBeenCalledWith(
          MOCK_AUTH_COOKIE_NAME,
          "active",
          expect.objectContaining({ path: "/" }),
        );
        expect(mockRedirect).toHaveBeenCalledWith("/manage");
      });

      it("respects sanitized safeNext redirect from formData", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "development");

        const formData = new FormData();
        formData.set("next", "/manage/orders");

        await expect(signInWithGoogleAction(formData)).rejects.toThrow("REDIRECT:/manage/orders");
        expect(mockRedirect).toHaveBeenCalledWith("/manage/orders");
      });

      it("sanitizes open-redirect next parameter to fallback", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "development");

        const formData = new FormData();
        formData.set("next", "//evil.com");

        await expect(signInWithGoogleAction(formData)).rejects.toThrow("REDIRECT:/manage");
        expect(mockRedirect).toHaveBeenCalledWith("/manage");
      });

      it("throws error in production", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "production");

        await expect(signInWithGoogleAction()).rejects.toThrow(/cannot be 'mock' in production/i);
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });
    });

    describe("supabase mode", () => {
      beforeEach(() => {
        vi.stubEnv("DATA_SOURCE", "supabase");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
      });

      it("prefers configured NEXT_PUBLIC_SITE_URL canonical origin and handles trailing slashes", async () => {
        vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://canonical.foodbiz.app/");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://spoofed.app";
          return null;
        });

        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=123" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/o/oauth2/v2/auth?client_id=123",
        );

        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "https://canonical.foodbiz.app/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("in non-production without configured site URL, calls signInWithOAuth using origin header", async () => {
        vi.stubEnv("NODE_ENV", "development");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://foodbiz.app";
          return null;
        });

        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=123" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/o/oauth2/v2/auth?client_id=123",
        );

        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "https://foodbiz.app/auth/callback?next=%2Fmanage",
          },
        });
        expect(mockRedirect).toHaveBeenCalledWith(
          "https://accounts.google.com/o/oauth2/v2/auth?client_id=123",
        );
      });

      it("in non-production falls back to localhost:3000 when headers are absent", async () => {
        vi.stubEnv("NODE_ENV", "development");
        mockHeadersGet.mockReturnValue(null);
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/oauth" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/oauth",
        );

        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "http://localhost:3000/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("in production without configured site URL, redirects to auth_failed error and refuses forwarded headers", async () => {
        vi.stubEnv("NODE_ENV", "production");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "x-forwarded-host") return "forwarded.foodbiz.app";
          if (header === "host") return "forwarded.foodbiz.app";
          if (header === "origin") return "https://forwarded.foodbiz.app";
          return null;
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:/manage/login?error=auth_failed",
        );
        expect(mockRedirect).toHaveBeenCalledWith("/manage/login?error=auth_failed");
        expect(mockSignInWithOAuth).not.toHaveBeenCalled();
      });

      it("on Vercel preview (VERCEL_ENV=preview), prefers NEXT_PUBLIC_SITE_URL when set (staging branch override)", async () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("VERCEL_ENV", "preview");
        vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://foodbiz-pwa-git-staging-team.vercel.app");
        vi.stubEnv("VERCEL_URL", "foodbiz-pwa-abc123-team.vercel.app");
        vi.stubEnv("VERCEL_BRANCH_URL", "foodbiz-pwa-git-other-team.vercel.app");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://foodbiz-pwa-abc123-team.vercel.app";
          return null;
        });
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/oauth-staging" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/oauth-staging",
        );
        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo:
              "https://foodbiz-pwa-git-staging-team.vercel.app/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("on Vercel preview (VERCEL_ENV=preview), accepts origin matching VERCEL_URL", async () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("VERCEL_ENV", "preview");
        vi.stubEnv("VERCEL_URL", "foodbiz-pwa-abc123-team.vercel.app");
        vi.stubEnv("VERCEL_BRANCH_URL", "foodbiz-pwa-git-feat-team.vercel.app");

        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://foodbiz-pwa-abc123-team.vercel.app";
          return null;
        });
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/oauth-preview-1" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/oauth-preview-1",
        );
        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "https://foodbiz-pwa-abc123-team.vercel.app/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("on Vercel preview (VERCEL_ENV=preview), accepts origin matching VERCEL_BRANCH_URL", async () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("VERCEL_ENV", "preview");
        vi.stubEnv("VERCEL_URL", "foodbiz-pwa-abc123-team.vercel.app");
        vi.stubEnv("VERCEL_BRANCH_URL", "foodbiz-pwa-git-feat-team.vercel.app");

        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://foodbiz-pwa-git-feat-team.vercel.app";
          return null;
        });
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/oauth-preview-2" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/oauth-preview-2",
        );
        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "https://foodbiz-pwa-git-feat-team.vercel.app/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("on Vercel preview with spoofed origin, falls back to VERCEL_BRANCH_URL", async () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("VERCEL_ENV", "preview");
        vi.stubEnv("VERCEL_URL", "foodbiz-pwa-abc123-team.vercel.app");
        vi.stubEnv("VERCEL_BRANCH_URL", "foodbiz-pwa-git-feat-team.vercel.app");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "x-forwarded-host") return "evil.example.com";
          if (header === "host") return "evil.example.com";
          if (header === "origin") return "https://evil.example.com";
          return null;
        });
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/oauth-branch" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/oauth-branch",
        );
        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "https://foodbiz-pwa-git-feat-team.vercel.app/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("on Vercel preview without VERCEL_BRANCH_URL, falls back to VERCEL_URL when origin is spoofed", async () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("VERCEL_ENV", "preview");
        vi.stubEnv("VERCEL_URL", "foodbiz-pwa-abc123-team.vercel.app");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://evil.example.com";
          return null;
        });
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/oauth-deploy" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/oauth-deploy",
        );
        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "https://foodbiz-pwa-abc123-team.vercel.app/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("on Vercel preview without VERCEL_URL or VERCEL_BRANCH_URL, redirects to auth_failed", async () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("VERCEL_ENV", "preview");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://evil.example.com";
          return null;
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:/manage/login?error=auth_failed",
        );
        expect(mockRedirect).toHaveBeenCalledWith("/manage/login?error=auth_failed");
        expect(mockSignInWithOAuth).not.toHaveBeenCalled();
      });

      it("on Vercel production (VERCEL_ENV=production) without site URL, refuses preview fallback and fails closed", async () => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("VERCEL_ENV", "production");
        vi.stubEnv("VERCEL_URL", "foodbiz-pwa-prod.vercel.app");
        vi.stubEnv("VERCEL_BRANCH_URL", "foodbiz-pwa-git-main.vercel.app");
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "https://foodbiz-pwa-prod.vercel.app";
          return null;
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:/manage/login?error=auth_failed",
        );
        expect(mockRedirect).toHaveBeenCalledWith("/manage/login?error=auth_failed");
        expect(mockSignInWithOAuth).not.toHaveBeenCalled();
      });

      it("sanitizes open-redirect target from next form data", async () => {
        mockHeadersGet.mockImplementation((header: string) => {
          if (header === "origin") return "http://localhost:3000";
          return null;
        });

        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "https://accounts.google.com/oauth" },
          error: null,
        });

        const formData = new FormData();
        formData.set("next", "https://phishing.com");

        await expect(signInWithGoogleAction(formData)).rejects.toThrow(
          "REDIRECT:https://accounts.google.com/oauth",
        );

        expect(mockSignInWithOAuth).toHaveBeenCalledWith({
          provider: "google",
          options: {
            redirectTo: "http://localhost:3000/auth/callback?next=%2Fmanage",
          },
        });
      });

      it("redirects to /manage/login?error=auth_failed when signInWithOAuth returns error", async () => {
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: null,
          error: new Error("OAuth provider error"),
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:/manage/login?error=auth_failed",
        );
        expect(mockRedirect).toHaveBeenCalledWith("/manage/login?error=auth_failed");
      });

      it("redirects to /manage/login?error=auth_failed when url is missing from data", async () => {
        mockSignInWithOAuth.mockResolvedValueOnce({
          data: { url: "" },
          error: null,
        });

        await expect(signInWithGoogleAction()).rejects.toThrow(
          "REDIRECT:/manage/login?error=auth_failed",
        );
        expect(mockRedirect).toHaveBeenCalledWith("/manage/login?error=auth_failed");
      });
    });
  });
});
