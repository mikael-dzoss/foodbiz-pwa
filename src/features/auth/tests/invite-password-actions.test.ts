import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_PASSWORD_ACTION_STATE, MOCK_AUTH_COOKIE_NAME } from "@/domain/auth";
import { INVITATION, INVITE_TOKEN_COOKIE_NAME } from "@/domain/invitations";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import {
  inviteSignUpAction,
  resendInviteSignupCodeAction,
  verifyInviteSignupCodeAction,
} from "../password-actions";

const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    mockRedirect(url);
    throw new Error(`REDIRECT:${url}`);
  },
}));

const mockCookiesGet = vi.fn();
const mockCookiesSet = vi.fn();
const mockHeadersGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookiesGet,
    set: mockCookiesSet,
  })),
  headers: vi.fn(async () => ({
    get: mockHeadersGet,
  })),
}));

const mockSignUp = vi.fn();
const mockResend = vi.fn();
const mockVerifyOtp = vi.fn();
const mockSignOut = vi.fn();
const mockRpc = vi.fn();
const mockPublicRpc = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      signUp: mockSignUp,
      resend: mockResend,
      verifyOtp: mockVerifyOtp,
      signOut: mockSignOut,
    },
    rpc: mockRpc,
  })),
  createPublicServerClient: vi.fn(() => ({
    rpc: mockPublicRpc,
  })),
}));

const mockGetManagerSession = vi.fn();
vi.mock("@/lib/auth", () => ({
  getManagerSession: () => mockGetManagerSession(),
}));

const mockPreviewMockRepo = vi.fn();
const mockAcceptMockRepo = vi.fn();
const mockHasMockAccount = vi.fn();
const mockRegisterMockAccount = vi.fn();
vi.mock("@/lib/repositories/mock", () => ({
  getMockRepositories: () => ({
    previewInvitationByToken: mockPreviewMockRepo,
    acceptInvitationByToken: mockAcceptMockRepo,
    hasMockAuthAccount: mockHasMockAccount,
    registerMockAuthAccount: mockRegisterMockAccount,
  }),
}));

const VALID_TOKEN = "a".repeat(64);
const ALT_TOKEN = "b".repeat(64);
const VALID_PASSWORD = "StrongPassword123!";
const INVITED_EMAIL = "invited-new@example.com";

function buildFormData(entries: Record<string, string | File>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(entries)) {
    formData.set(key, value);
  }
  return formData;
}

function stubSupabaseEnv(): void {
  vi.stubEnv("DATA_SOURCE", "supabase");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-publishable-key");
}

function stubMockEnv(): void {
  vi.stubEnv("DATA_SOURCE", "mock");
  vi.stubEnv("NODE_ENV", "development");
}

function stubClientIp(ip: string | null): void {
  mockHeadersGet.mockImplementation((name: string) => (name === "x-real-ip" ? ip : null));
}

function stubPreviewFound(email = INVITED_EMAIL) {
  mockPublicRpc.mockResolvedValue({
    data: [
      {
        email,
        role: "staff",
        business_name: "Les Saveurs",
        expires_at: "2026-12-14T12:00:00.000Z",
      },
    ],
    error: null,
  });
}

describe("features: invite password signup actions (#523)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    getGlobalRateLimiter().reset();
    mockHeadersGet.mockReturnValue(null);
    mockCookiesGet.mockImplementation((name: string) =>
      name === INVITE_TOKEN_COOKIE_NAME ? { value: VALID_TOKEN } : undefined,
    );
    mockSignUp.mockReset();
    mockResend.mockReset();
    mockVerifyOtp.mockReset();
    mockSignOut.mockReset();
    mockRpc.mockReset();
    mockPublicRpc.mockReset();
    mockGetManagerSession.mockReset();
    mockPreviewMockRepo.mockReset();
    mockAcceptMockRepo.mockReset();
    mockHasMockAccount.mockReset().mockReturnValue(false);
    mockRegisterMockAccount.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("inviteSignUpAction", () => {
    describe("supabase mode", () => {
      beforeEach(stubSupabaseEnv);

      it("rejects weak or mismatched passwords with fieldErrors before reading invitation", async () => {
        const weakRes = await inviteSignUpAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ password: "Short1!a", confirm: "Short1!a" }),
        );
        expect(weakRes).toEqual({
          status: "error",
          error: "weak_password",
          fieldErrors: { password: ["password_too_short"] },
        });
        expect(mockPublicRpc).not.toHaveBeenCalled();
        expect(mockSignUp).not.toHaveBeenCalled();

        const mismatchRes = await inviteSignUpAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ password: VALID_PASSWORD, confirm: "OtherPass123!" }),
        );
        expect(mismatchRes).toEqual({
          status: "error",
          error: "weak_password",
          fieldErrors: { confirm: ["password_mismatch"] },
        });
      });

      it("rejects missing, malformed, or expired/unknown invite cookies with invitation_invalid", async () => {
        mockCookiesGet.mockReturnValue(undefined);
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "invitation_invalid" });

        mockCookiesGet.mockReturnValue({ value: "bad-token" });
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "invitation_invalid" });

        mockCookiesGet.mockReturnValue({ value: VALID_TOKEN });
        mockPublicRpc.mockResolvedValueOnce({ data: [], error: null });
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "invitation_invalid" });
        expect(mockSignUp).not.toHaveBeenCalled();
      });

      it("re-derives the email strictly from the server-side preview RPC and never trusts posted email", async () => {
        stubPreviewFound(INVITED_EMAIL);
        mockSignUp.mockResolvedValueOnce({
          data: { user: { id: "u1", identities: [{ id: "id1" }] }, session: null },
          error: null,
        });

        const res = await inviteSignUpAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "attacker@evil.example",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(res).toEqual({ status: "code_sent", email: INVITED_EMAIL });
        expect(mockSignUp).toHaveBeenCalledWith({
          email: INVITED_EMAIL,
          password: VALID_PASSWORD,
        });
        expect(mockSignUp).not.toHaveBeenCalledWith(
          expect.objectContaining({ email: "attacker@evil.example" }),
        );
      });

      it("maps obfuscated empty identities AND user_already_exists errors to account_already_exists without leaking details", async () => {
        stubPreviewFound(INVITED_EMAIL);

        // Hosted Supabase (autoconfirm off): returns 200 with identities: []
        mockSignUp.mockResolvedValueOnce({
          data: { user: { id: "fake-id", identities: [] }, session: null },
          error: null,
        });
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "account_already_exists" });

        // Local Supabase / SMS autoconfirm on: returns 422 user_already_exists
        mockSignUp.mockResolvedValueOnce({
          data: { user: null, session: null },
          error: { status: 422, code: "user_already_exists", message: "User already registered" },
        });
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "account_already_exists" });
      });

      it("maps hook 403 rejection, weak_password, and Supabase 429 rate limits cleanly", async () => {
        stubPreviewFound(INVITED_EMAIL);

        mockSignUp.mockResolvedValueOnce({
          data: { user: null, session: null },
          error: {
            status: 403,
            code: "unexpected_failure",
            message: "Sign-up is not permitted.",
          },
        });
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "invitation_invalid" });

        mockSignUp.mockResolvedValueOnce({
          data: { user: null, session: null },
          error: { status: 422, code: "weak_password" },
        });
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "weak_password" });

        mockSignUp.mockResolvedValueOnce({
          data: { user: null, session: null },
          error: { status: 429, code: "over_email_send_rate_limit" },
        });
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "rate_limited" });
      });

      it("rate-limits per IP and per invitation token without logging raw IP, token, email, or password", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        stubPreviewFound(INVITED_EMAIL);
        mockSignUp.mockResolvedValue({
          data: { user: { id: "u1", identities: [{ id: "id1" }] }, session: null },
          error: null,
        });

        // Per-invitation cap (5) on same token with varying IPs
        for (let i = 0; i < INVITATION.SIGNUP_RATE_LIMIT_TOKEN_MAX_REQUESTS; i++) {
          stubClientIp(`198.51.100.${i + 1}`);
          const res = await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          );
          expect(res.status).toBe("code_sent");
        }
        stubClientIp("198.51.100.99");
        const tokenBlocked = await inviteSignUpAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
        );
        expect(tokenBlocked).toEqual({ status: "error", error: "rate_limited" });
        expect(JSON.stringify(warnSpy.mock.calls)).toContain("invite_signup_rate_limit_token");
        expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(VALID_TOKEN);
        expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(INVITED_EMAIL);
        expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(VALID_PASSWORD);

        // Per-IP cap across distinct tokens
        getGlobalRateLimiter().reset();
        warnSpy.mockClear();
        stubClientIp("203.0.113.55");
        for (let i = 0; i < INVITATION.SIGNUP_RATE_LIMIT_IP_MAX_REQUESTS; i++) {
          mockCookiesGet.mockReturnValue({
            value: `${i.toString(16).padStart(2, "0")}${"c".repeat(62)}`,
          });
          const res = await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          );
          expect(res.status).toBe("code_sent");
        }
        mockCookiesGet.mockReturnValue({ value: ALT_TOKEN });
        const ipBlocked = await inviteSignUpAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
        );
        expect(ipBlocked).toEqual({ status: "error", error: "rate_limited" });
        expect(JSON.stringify(warnSpy.mock.calls)).toContain("invite_signup_rate_limit_ip");
        expect(JSON.stringify(warnSpy.mock.calls)).not.toContain("203.0.113.55");
        expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(ALT_TOKEN);
      });

      it("skips per-IP signup limiter when client IP is unknown while preserving per-token cap", async () => {
        stubPreviewFound(INVITED_EMAIL);
        stubClientIp(null);
        mockSignUp.mockResolvedValue({
          data: { user: { id: "u1", identities: [{ id: "id1" }] }, session: null },
          error: null,
        });

        for (let i = 0; i < INVITATION.SIGNUP_RATE_LIMIT_IP_MAX_REQUESTS + 3; i++) {
          mockCookiesGet.mockReturnValue({
            value: `${i.toString(16).padStart(2, "0")}${"d".repeat(62)}`,
          });
          const res = await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          );
          expect(res.status).toBe("code_sent");
        }

        // Per-token limit still enforces even with unknown client IP.
        mockCookiesGet.mockReturnValue({ value: VALID_TOKEN });
        for (let i = 0; i < INVITATION.SIGNUP_RATE_LIMIT_TOKEN_MAX_REQUESTS; i++) {
          expect(
            (
              await inviteSignUpAction(
                INITIAL_PASSWORD_ACTION_STATE,
                buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
              )
            ).status,
          ).toBe("code_sent");
        }
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "rate_limited" });
      });
    });

    describe("mock mode", () => {
      beforeEach(stubMockEnv);

      it("returns code_sent for new invitee and account_already_exists for existing mock account", async () => {
        mockPreviewMockRepo.mockResolvedValue({
          email: INVITED_EMAIL,
          role: "staff",
          businessName: "Les Saveurs du Continent",
          expiresAt: "2026-12-14T12:00:00.000Z",
        });

        mockHasMockAccount.mockReturnValueOnce(false);
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "code_sent", email: INVITED_EMAIL });

        mockHasMockAccount.mockReturnValueOnce(true);
        expect(
          await inviteSignUpAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ password: VALID_PASSWORD, confirm: VALID_PASSWORD }),
          ),
        ).toEqual({ status: "error", error: "account_already_exists" });
      });
    });
  });

  describe("resendInviteSignupCodeAction", () => {
    it("calls supabase.auth.resend({ type: 'signup', email }) with server-derived email", async () => {
      stubSupabaseEnv();
      stubPreviewFound(INVITED_EMAIL);
      mockResend.mockResolvedValueOnce({ data: {}, error: null });

      const res = await resendInviteSignupCodeAction(
        INITIAL_PASSWORD_ACTION_STATE,
        buildFormData({ email: "ignored@evil.example" }),
      );

      expect(res).toEqual({ status: "code_sent", email: INVITED_EMAIL });
      expect(mockResend).toHaveBeenCalledWith({
        type: "signup",
        email: INVITED_EMAIL,
      });
    });

    it("rate-limits resend per invitation token", async () => {
      stubSupabaseEnv();
      stubPreviewFound(INVITED_EMAIL);
      mockResend.mockResolvedValue({ data: {}, error: null });

      for (let i = 0; i < INVITATION.RESEND_RATE_LIMIT_TOKEN_MAX_REQUESTS; i++) {
        stubClientIp(`198.51.100.${10 + i}`);
        expect(
          (await resendInviteSignupCodeAction(INITIAL_PASSWORD_ACTION_STATE, new FormData()))
            .status,
        ).toBe("code_sent");
      }
      stubClientIp("198.51.100.99");
      expect(
        await resendInviteSignupCodeAction(INITIAL_PASSWORD_ACTION_STATE, new FormData()),
      ).toEqual({ status: "error", error: "rate_limited" });
    });

    it("skips per-IP resend limiter when client IP is unknown while preserving per-token cap", async () => {
      stubSupabaseEnv();
      stubPreviewFound(INVITED_EMAIL);
      stubClientIp(null);
      mockResend.mockResolvedValue({ data: {}, error: null });

      for (let i = 0; i < INVITATION.RESEND_RATE_LIMIT_IP_MAX_REQUESTS + 3; i++) {
        mockCookiesGet.mockReturnValue({
          value: `${i.toString(16).padStart(2, "0")}${"e".repeat(62)}`,
        });
        expect(
          (await resendInviteSignupCodeAction(INITIAL_PASSWORD_ACTION_STATE, new FormData()))
            .status,
        ).toBe("code_sent");
      }

      mockCookiesGet.mockReturnValue({ value: VALID_TOKEN });
      for (let i = 0; i < INVITATION.RESEND_RATE_LIMIT_TOKEN_MAX_REQUESTS; i++) {
        expect(
          (await resendInviteSignupCodeAction(INITIAL_PASSWORD_ACTION_STATE, new FormData()))
            .status,
        ).toBe("code_sent");
      }
      expect(
        await resendInviteSignupCodeAction(INITIAL_PASSWORD_ACTION_STATE, new FormData()),
      ).toEqual({ status: "error", error: "rate_limited" });
    });
  });

  describe("verifyInviteSignupCodeAction", () => {
    describe("supabase mode", () => {
      beforeEach(stubSupabaseEnv);

      it("validates 6-digit code shape with fieldErrors before calling verifyOtp", async () => {
        const res = await verifyInviteSignupCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ code: "12ab" }),
        );
        expect(res).toEqual({
          status: "error",
          error: "invalid_code",
          fieldErrors: { code: ["invalid_code"] },
        });
        expect(mockVerifyOtp).not.toHaveBeenCalled();
      });

      it("verifies OTP with type 'signup', processes invite cookie, verifies session, and redirects to /manage", async () => {
        stubPreviewFound(INVITED_EMAIL);
        const order: string[] = [];
        mockVerifyOtp.mockImplementationOnce(async () => {
          order.push("verifyOtp");
          return { data: { session: {} }, error: null };
        });
        mockRpc.mockImplementationOnce(async () => {
          order.push("accept_business_invitation");
          return { data: [{ business_id: "b1", role: "staff" }], error: null };
        });
        mockGetManagerSession.mockImplementationOnce(async () => {
          order.push("getManagerSession");
          return { user: { id: "u1", role: "staff" } };
        });

        await expect(
          verifyInviteSignupCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "spoofed@evil.example", code: "123456" }),
          ),
        ).rejects.toThrow("REDIRECT:/manage");

        expect(order).toEqual(["verifyOtp", "accept_business_invitation", "getManagerSession"]);
        expect(mockVerifyOtp).toHaveBeenCalledWith({
          email: INVITED_EMAIL,
          token: "123456",
          type: "signup",
        });
        expect(mockRpc).toHaveBeenCalledWith("accept_business_invitation", {
          p_token: VALID_TOKEN,
        });
        expect(mockCookiesSet).toHaveBeenCalledWith(
          INVITE_TOKEN_COOKIE_NAME,
          "",
          expect.objectContaining({ path: "/", maxAge: 0 }),
        );
      });

      it("keeps invite cookie intact when verifyOtp returns invalid_code so user can retry", async () => {
        stubPreviewFound(INVITED_EMAIL);
        mockVerifyOtp.mockResolvedValueOnce({
          data: { session: null },
          error: { status: 403, code: "otp_expired" },
        });

        const res = await verifyInviteSignupCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ code: "999999" }),
        );
        expect(res).toEqual({ status: "error", error: "invalid_code" });
        expect(mockCookiesSet).not.toHaveBeenCalled();
        expect(mockRpc).not.toHaveBeenCalled();
      });

      it("rate-limits verify attempts per invitation token", async () => {
        stubPreviewFound(INVITED_EMAIL);
        mockVerifyOtp.mockResolvedValue({
          data: { session: null },
          error: { status: 403, code: "otp_expired" },
        });

        for (let i = 0; i < INVITATION.VERIFY_RATE_LIMIT_TOKEN_MAX_REQUESTS; i++) {
          stubClientIp(`198.51.100.${30 + i}`);
          const res = await verifyInviteSignupCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ code: `12345${i}` }),
          );
          expect(res).toEqual({ status: "error", error: "invalid_code" });
        }

        stubClientIp("198.51.100.99");
        const blocked = await verifyInviteSignupCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ code: "000000" }),
        );
        expect(blocked).toEqual({ status: "error", error: "rate_limited" });
        expect(mockVerifyOtp).toHaveBeenCalledTimes(
          INVITATION.VERIFY_RATE_LIMIT_TOKEN_MAX_REQUESTS,
        );
      });

      it("skips per-IP verify limiter when client IP is unknown while preserving per-token cap", async () => {
        stubPreviewFound(INVITED_EMAIL);
        stubClientIp(null);
        mockVerifyOtp.mockResolvedValue({
          data: { session: null },
          error: { status: 403, code: "otp_expired" },
        });

        for (let i = 0; i < INVITATION.VERIFY_RATE_LIMIT_IP_MAX_REQUESTS + 3; i++) {
          mockCookiesGet.mockReturnValue({
            value: `${i.toString(16).padStart(2, "0")}${"f".repeat(62)}`,
          });
          const res = await verifyInviteSignupCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ code: "999999" }),
          );
          expect(res).toEqual({ status: "error", error: "invalid_code" });
        }

        mockCookiesGet.mockReturnValue({ value: VALID_TOKEN });
        for (let i = 0; i < INVITATION.VERIFY_RATE_LIMIT_TOKEN_MAX_REQUESTS; i++) {
          expect(
            await verifyInviteSignupCodeAction(
              INITIAL_PASSWORD_ACTION_STATE,
              buildFormData({ code: `65432${i}` }),
            ),
          ).toEqual({ status: "error", error: "invalid_code" });
        }
        expect(
          await verifyInviteSignupCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ code: "000000" }),
          ),
        ).toEqual({ status: "error", error: "rate_limited" });
      });
    });

    describe("mock mode", () => {
      beforeEach(stubMockEnv);

      it("rejects wrong code and accepts 000000, marks mock invite accepted, sets session cookie, and redirects to /manage", async () => {
        mockPreviewMockRepo.mockResolvedValue({
          email: INVITED_EMAIL,
          role: "staff",
          businessName: "Les Saveurs du Continent",
          expiresAt: "2026-12-14T12:00:00.000Z",
        });

        const wrong = await verifyInviteSignupCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ code: "123456" }),
        );
        expect(wrong).toEqual({ status: "error", error: "invalid_code" });
        expect(mockAcceptMockRepo).not.toHaveBeenCalled();

        await expect(
          verifyInviteSignupCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ code: "000000" }),
          ),
        ).rejects.toThrow("REDIRECT:/manage");

        expect(mockAcceptMockRepo).toHaveBeenCalledWith(VALID_TOKEN);
        expect(mockRegisterMockAccount).toHaveBeenCalledWith(INVITED_EMAIL);
        expect(mockCookiesSet).toHaveBeenCalledWith(
          INVITE_TOKEN_COOKIE_NAME,
          "",
          expect.objectContaining({ path: "/", maxAge: 0 }),
        );
        expect(mockCookiesSet).toHaveBeenCalledWith(
          MOCK_AUTH_COOKIE_NAME,
          "active",
          expect.objectContaining({ path: "/", httpOnly: true, sameSite: "lax" }),
        );
      });
    });
  });
});
