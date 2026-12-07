import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS } from "@/domain/invitations";
import type { Database } from "@/lib/supabase/database.types";
import {
  buildClearInviteCookieOptions,
  buildSetInviteCookieOptions,
  isSecureInviteCookie,
  previewInvitationByToken,
  processInviteCookieOnSignIn,
} from "../accept-invitation";

const mockGetManagerSession = vi.fn();
vi.mock("@/lib/auth", () => ({
  getManagerSession: () => mockGetManagerSession(),
}));

const mockPublicRpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createPublicServerClient: () => ({
    rpc: mockPublicRpc,
  }),
}));

const mockPreviewMockRepo = vi.fn();
vi.mock("@/lib/repositories/mock", () => ({
  getMockRepositories: () => ({
    previewInvitationByToken: mockPreviewMockRepo,
  }),
}));

const VALID_TOKEN = "a".repeat(64);

function makeSupabaseMock({
  rpcResult = { data: [{ business_id: "b1", role: "staff" }], error: null },
  rpcImpl,
}: {
  rpcResult?: { data: unknown; error: { code?: string; message?: string } | null };
  rpcImpl?: () => Promise<unknown>;
} = {}) {
  const rpc = rpcImpl ? vi.fn(rpcImpl) : vi.fn().mockResolvedValue(rpcResult);
  const signOut = vi.fn().mockResolvedValue({ error: null });
  const client = {
    rpc,
    auth: { signOut },
  } as unknown as SupabaseClient<Database>;
  return { client, rpc, signOut };
}

describe("features/auth accept-invitation (#521)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
    mockGetManagerSession.mockReset();
  });

  describe("cookie option builders", () => {
    it("sets httpOnly, SameSite=Lax, path=/, 30m maxAge, and Secure only in real prod", () => {
      expect(isSecureInviteCookie()).toBe(false);
      expect(buildSetInviteCookieOptions()).toEqual({
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        maxAge: INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS,
      });
      expect(buildClearInviteCookieOptions()).toEqual({
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        maxAge: 0,
      });

      vi.stubEnv("NODE_ENV", "production");
      expect(isSecureInviteCookie()).toBe(true);
      expect(buildSetInviteCookieOptions().secure).toBe(true);
      expect(buildClearInviteCookieOptions().secure).toBe(true);

      // Local production builds over plain HTTP (e.g. e2e:supabase) use APP_ENV=test
      vi.stubEnv("APP_ENV", "test");
      expect(isSecureInviteCookie()).toBe(false);
    });
  });

  describe("processInviteCookieOnSignIn", () => {
    it("returns null without touching RPC or clearCookie when no cookie is present", async () => {
      const { client, rpc, signOut } = makeSupabaseMock();
      const clearCookie = vi.fn();

      const res = await processInviteCookieOnSignIn({
        supabase: client,
        rawToken: undefined,
        clearCookie,
      });

      expect(res).toBeNull();
      expect(rpc).not.toHaveBeenCalled();
      expect(clearCookie).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });

    it("clears empty cookie string without calling RPC or returning an error", async () => {
      const { client, rpc, signOut } = makeSupabaseMock();
      const clearCookie = vi.fn();

      const res = await processInviteCookieOnSignIn({
        supabase: client,
        rawToken: "",
        clearCookie,
      });

      expect(res).toBeNull();
      expect(clearCookie).toHaveBeenCalledTimes(1);
      expect(rpc).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });

    it("rejects malformed token shape before RPC, clears cookie, and signs out non-members", async () => {
      const { client, rpc, signOut } = makeSupabaseMock();
      const clearCookie = vi.fn();
      mockGetManagerSession.mockResolvedValueOnce(null);

      const res = await processInviteCookieOnSignIn({
        supabase: client,
        rawToken: "not-a-valid-hex-token",
        clearCookie,
      });

      expect(res).toBe("invitation_invalid");
      expect(rpc).not.toHaveBeenCalled();
      expect(clearCookie).toHaveBeenCalledTimes(1);
      expect(signOut).toHaveBeenCalledTimes(1);
    });

    it("accepts valid token via RPC, clears cookie, and never calls getManagerSession beforehand", async () => {
      const { client, rpc, signOut } = makeSupabaseMock();
      const clearCookie = vi.fn();

      const res = await processInviteCookieOnSignIn({
        supabase: client,
        rawToken: VALID_TOKEN,
        clearCookie,
      });

      expect(res).toBeNull();
      expect(rpc).toHaveBeenCalledWith("accept_business_invitation", { p_token: VALID_TOKEN });
      expect(clearCookie).toHaveBeenCalledTimes(1);
      expect(mockGetManagerSession).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });

    it("always signs out on INVITATION_EMAIL_MISMATCH and clears cookie", async () => {
      const { client, signOut } = makeSupabaseMock({
        rpcResult: {
          data: null,
          error: { code: "P0007", message: "INVITATION_EMAIL_MISMATCH: wrong user" },
        },
      });
      const clearCookie = vi.fn();

      const res = await processInviteCookieOnSignIn({
        supabase: client,
        rawToken: VALID_TOKEN,
        clearCookie,
      });

      expect(res).toBe("invitation_email_mismatch");
      expect(clearCookie).toHaveBeenCalledTimes(1);
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(mockGetManagerSession).not.toHaveBeenCalled();
    });

    it("preserves existing session on INVITATION_ALREADY_MEMBER and clears cookie", async () => {
      const { client, signOut } = makeSupabaseMock({
        rpcResult: {
          data: null,
          error: { code: "P0007", message: "INVITATION_ALREADY_MEMBER: other biz" },
        },
      });
      const clearCookie = vi.fn();

      const res = await processInviteCookieOnSignIn({
        supabase: client,
        rawToken: VALID_TOKEN,
        clearCookie,
      });

      expect(res).toBe("invitation_already_member");
      expect(clearCookie).toHaveBeenCalledTimes(1);
      expect(signOut).not.toHaveBeenCalled();
    });

    it.each([
      ["INVITATION_EXPIRED: expired", "invitation_expired"],
      ["INVITATION_INVALID: revoked", "invitation_invalid"],
    ] as const)(
      "maps %s -> %s, clears cookie, and signs out non-members while keeping existing members signed in",
      async (message, expected) => {
        const { client: nonMemberClient, signOut: nonMemberSignOut } = makeSupabaseMock({
          rpcResult: { data: null, error: { code: "P0007", message } },
        });
        mockGetManagerSession.mockResolvedValueOnce(null);
        const clear1 = vi.fn();

        expect(
          await processInviteCookieOnSignIn({
            supabase: nonMemberClient,
            rawToken: VALID_TOKEN,
            clearCookie: clear1,
          }),
        ).toBe(expected);
        expect(clear1).toHaveBeenCalledTimes(1);
        expect(nonMemberSignOut).toHaveBeenCalledTimes(1);

        const { client: memberClient, signOut: memberSignOut } = makeSupabaseMock({
          rpcResult: { data: null, error: { code: "P0007", message } },
        });
        mockGetManagerSession.mockResolvedValueOnce({ user: { id: "u1" } });
        const clear2 = vi.fn();

        expect(
          await processInviteCookieOnSignIn({
            supabase: memberClient,
            rawToken: VALID_TOKEN,
            clearCookie: clear2,
          }),
        ).toBe(expected);
        expect(clear2).toHaveBeenCalledTimes(1);
        expect(memberSignOut).not.toHaveBeenCalled();
      },
    );

    it("fails closed on unexpected RPC throw without logging the raw token and clears cookie", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const { client, signOut } = makeSupabaseMock({
        rpcImpl: async () => {
          throw new Error("connection reset");
        },
      });
      mockGetManagerSession.mockResolvedValueOnce(null);
      const clearCookie = vi.fn();

      const res = await processInviteCookieOnSignIn({
        supabase: client,
        rawToken: VALID_TOKEN,
        clearCookie,
      });

      expect(res).toBe("auth_failed");
      expect(clearCookie).toHaveBeenCalledTimes(1);
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(VALID_TOKEN);
    });
  });

  describe("previewInvitationByToken (#523)", () => {
    beforeEach(() => {
      mockPublicRpc.mockReset();
      mockPreviewMockRepo.mockReset();
    });

    it("returns null immediately for malformed or missing tokens without calling Supabase or mock store", async () => {
      expect(await previewInvitationByToken(undefined)).toBeNull();
      expect(await previewInvitationByToken("")).toBeNull();
      expect(await previewInvitationByToken("bad-token")).toBeNull();
      expect(mockPublicRpc).not.toHaveBeenCalled();
      expect(mockPreviewMockRepo).not.toHaveBeenCalled();
    });

    it("calls preview_business_invitation RPC in supabase mode and maps validated row", async () => {
      mockPublicRpc.mockResolvedValueOnce({
        data: [
          {
            email: "invitee@example.com",
            role: "manager",
            business_name: "Atelier Saveurs",
            expires_at: "2026-12-14T10:00:00+00:00",
          },
        ],
        error: null,
      });

      const preview = await previewInvitationByToken(VALID_TOKEN);
      expect(mockPublicRpc).toHaveBeenCalledWith("preview_business_invitation", {
        p_token: VALID_TOKEN,
      });
      expect(preview).toEqual({
        email: "invitee@example.com",
        role: "manager",
        businessName: "Atelier Saveurs",
        expiresAt: "2026-12-14T10:00:00.000Z",
      });
    });

    it("returns null on empty array, RPC error, or throw without logging raw token", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      mockPublicRpc.mockResolvedValueOnce({ data: [], error: null });
      expect(await previewInvitationByToken(VALID_TOKEN)).toBeNull();

      mockPublicRpc.mockResolvedValueOnce({
        data: null,
        error: { message: "rpc error" },
      });
      expect(await previewInvitationByToken(VALID_TOKEN)).toBeNull();

      mockPublicRpc.mockRejectedValueOnce(new Error("network down"));
      expect(await previewInvitationByToken(VALID_TOKEN)).toBeNull();
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(VALID_TOKEN);
    });

    it("delegates to mock repository when DATA_SOURCE is mock", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      const mockPreview = {
        email: "mock@example.com",
        role: "staff" as const,
        businessName: "Mock Shop",
        expiresAt: "2026-12-14T10:00:00.000Z",
      };
      mockPreviewMockRepo.mockResolvedValueOnce(mockPreview);

      expect(await previewInvitationByToken(VALID_TOKEN)).toEqual(mockPreview);
      expect(mockPreviewMockRepo).toHaveBeenCalledWith(VALID_TOKEN);
      expect(mockPublicRpc).not.toHaveBeenCalled();
    });
  });
});
