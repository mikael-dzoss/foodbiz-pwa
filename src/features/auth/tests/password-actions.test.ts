import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_PASSWORD_ACTION_STATE, MOCK_AUTH_COOKIE_NAME } from "@/domain/auth";
import { INVITE_TOKEN_COOKIE_NAME } from "@/domain/invitations";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import {
  requestPasswordCodeAction,
  resetPasswordWithCodeAction,
  signInWithPasswordAction,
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

const mockSignInWithPassword = vi.fn();
const mockResetPasswordForEmail = vi.fn();
const mockVerifyOtp = vi.fn();
const mockUpdateUser = vi.fn();
const mockSignOut = vi.fn();
const mockRpc = vi.fn();
const mockCreateClient = vi.fn(async () => ({
  auth: {
    signInWithPassword: mockSignInWithPassword,
    resetPasswordForEmail: mockResetPasswordForEmail,
    verifyOtp: mockVerifyOtp,
    updateUser: mockUpdateUser,
    signOut: mockSignOut,
  },
  rpc: mockRpc,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

const mockGetManagerSession = vi.fn();
vi.mock("@/lib/auth", () => ({
  getManagerSession: () => mockGetManagerSession(),
}));

const VALID_PASSWORD = "StrongPassword123!";
const ALT_PASSWORD = "AnotherPassword456#";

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

function stubClientIp(
  ip: string | null,
  headerName: "x-forwarded-for" | "x-real-ip" = "x-forwarded-for",
): void {
  mockHeadersGet.mockImplementation((name: string) => {
    if (name === headerName) return ip;
    return null;
  });
}

describe("features: auth password actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    getGlobalRateLimiter().reset();
    mockHeadersGet.mockReturnValue(null);
    mockCookiesGet.mockReset().mockReturnValue(undefined);
    mockRpc.mockReset();
    mockSignInWithPassword.mockReset();
    mockResetPasswordForEmail.mockReset();
    mockVerifyOtp.mockReset();
    mockUpdateUser.mockReset();
    mockSignOut.mockReset();
    mockGetManagerSession.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("signInWithPasswordAction", () => {
    describe("supabase mode", () => {
      beforeEach(stubSupabaseEnv);

      it("signs in a member with normalized email, creates one client, and redirects to sanitized next", async () => {
        mockSignInWithPassword.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockGetManagerSession.mockResolvedValueOnce({ user: { id: "u1", role: "owner" } });

        const formData = buildFormData({
          email: "  Manager@FoodBiz.FR ",
          password: VALID_PASSWORD,
          next: "/manage/orders?status=pending",
        });

        await expect(
          signInWithPasswordAction(INITIAL_PASSWORD_ACTION_STATE, formData),
        ).rejects.toThrow("REDIRECT:/manage/orders?status=pending");

        expect(mockCreateClient).toHaveBeenCalledTimes(1);
        expect(mockSignInWithPassword).toHaveBeenCalledWith({
          email: "manager@foodbiz.fr",
          password: VALID_PASSWORD,
        });
        expect(mockGetManagerSession).toHaveBeenCalledTimes(1);
      });

      it("neutralizes open-redirect next values to /manage", async () => {
        mockSignInWithPassword.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockGetManagerSession.mockResolvedValueOnce({ user: { id: "u1", role: "manager" } });

        const formData = buildFormData({
          email: "manager@foodbiz.fr",
          password: VALID_PASSWORD,
          next: "https://evil.example/manage",
        });

        await expect(
          signInWithPasswordAction(INITIAL_PASSWORD_ACTION_STATE, formData),
        ).rejects.toThrow("REDIRECT:/manage");
      });

      it("signs out authenticated non-members and redirects to /manage/login?error=no_access", async () => {
        mockSignInWithPassword.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockGetManagerSession.mockResolvedValueOnce(null);

        const formData = buildFormData({
          email: "outsider@example.com",
          password: VALID_PASSWORD,
          next: "/manage/orders",
        });

        await expect(
          signInWithPasswordAction(INITIAL_PASSWORD_ACTION_STATE, formData),
        ).rejects.toThrow("REDIRECT:/manage/login?error=no_access");

        expect(mockSignOut).toHaveBeenCalledTimes(1);
      });

      it("accepts a pending invitation cookie after signInWithPassword and before getManagerSession, then clears cookie", async () => {
        const token = "c".repeat(64);
        const order: string[] = [];
        let accepted = false;
        mockCookiesGet.mockImplementation((name: string) =>
          name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
        );
        mockSignInWithPassword.mockImplementationOnce(async () => {
          order.push("signInWithPassword");
          return { data: { session: {} }, error: null };
        });
        mockRpc.mockImplementationOnce(async () => {
          order.push("accept_business_invitation");
          accepted = true;
          return { data: [{ business_id: "b1", role: "manager" }], error: null };
        });
        mockGetManagerSession.mockImplementationOnce(async () => {
          order.push("getManagerSession");
          return accepted ? { user: { id: "u1", role: "manager" } } : null;
        });

        await expect(
          signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "invitee@example.com", password: VALID_PASSWORD }),
          ),
        ).rejects.toThrow("REDIRECT:/manage");

        expect(order).toEqual([
          "signInWithPassword",
          "accept_business_invitation",
          "getManagerSession",
        ]);
        expect(mockRpc).toHaveBeenCalledWith("accept_business_invitation", { p_token: token });
        expect(mockCookiesSet).toHaveBeenCalledWith(
          INVITE_TOKEN_COOKIE_NAME,
          "",
          expect.objectContaining({ path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" }),
        );
      });

      it("does not clear invite cookie when signInWithPassword fails with invalid_credentials", async () => {
        const token = "c".repeat(64);
        mockCookiesGet.mockImplementation((name: string) =>
          name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
        );
        mockSignInWithPassword.mockResolvedValueOnce({
          data: { session: null },
          error: { code: "invalid_credentials", status: 400 },
        });

        const res = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "invitee@example.com", password: VALID_PASSWORD }),
        );

        expect(res).toEqual({ status: "error", error: "invalid_credentials" });
        expect(mockRpc).not.toHaveBeenCalled();
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });

      it.each([
        ["INVITATION_EMAIL_MISMATCH: wrong email", "invitation_email_mismatch", true],
        ["INVITATION_EXPIRED: expired", "invitation_expired", true],
        ["INVITATION_INVALID: revoked", "invitation_invalid", true],
        ["INVITATION_ALREADY_MEMBER: other biz", "invitation_already_member", false],
      ] as const)(
        "maps password sign-in invite failure (%s) -> /manage/login?error=%s and clears cookie",
        async (rpcMessage, expectedError, expectsSignOut) => {
          const token = "c".repeat(64);
          mockCookiesGet.mockImplementation((name: string) =>
            name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
          );
          mockSignInWithPassword.mockResolvedValueOnce({ data: { session: {} }, error: null });
          mockRpc.mockResolvedValueOnce({
            data: null,
            error: { code: "P0007", message: rpcMessage },
          });
          mockGetManagerSession.mockResolvedValueOnce(null);

          await expect(
            signInWithPasswordAction(
              INITIAL_PASSWORD_ACTION_STATE,
              buildFormData({ email: "wrong@example.com", password: VALID_PASSWORD }),
            ),
          ).rejects.toThrow(`REDIRECT:/manage/login?error=${expectedError}`);

          expect(mockCookiesSet).toHaveBeenCalledWith(
            INVITE_TOKEN_COOKIE_NAME,
            "",
            expect.objectContaining({ path: "/", maxAge: 0 }),
          );
          expect(mockSignOut).toHaveBeenCalledTimes(expectsSignOut ? 1 : 0);
        },
      );

      it("returns validation fieldErrors without calling Supabase on invalid input", async () => {
        const formData = buildFormData({
          email: "not-an-email",
          password: "",
        });

        const result = await signInWithPasswordAction(INITIAL_PASSWORD_ACTION_STATE, formData);

        expect(result).toEqual({
          status: "error",
          error: "invalid_credentials",
          fieldErrors: {
            email: ["invalid_email"],
            password: ["password_required"],
          },
        });
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it("rejects non-string FormData entries safely without leaking values", async () => {
        const formData = buildFormData({
          email: new File(["a"], "a.txt"),
          password: "x".repeat(73),
        });

        const result = await signInWithPasswordAction(INITIAL_PASSWORD_ACTION_STATE, formData);

        expect(result.status).toBe("error");
        if (result.status === "error") {
          expect(result.error).toBe("invalid_credentials");
          expect(result.fieldErrors?.email).toBeDefined();
          expect(result.fieldErrors?.password).toEqual(["password_too_long"]);
        }
        expect(JSON.stringify(result)).not.toContain("xxx");
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it.each([
        { code: "invalid_credentials", status: 400, message: "Invalid login credentials" },
        { code: "email_not_confirmed", status: 400, message: "Email not confirmed" },
        { code: "user_not_found", status: 400, message: "User not found" },
        { code: "over_request_rate_limit", status: 429, message: "Too many requests" },
      ])(
        "maps Supabase auth error ($code) to generic invalid_credentials without echoing password",
        async (supaError) => {
          const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
          const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
          mockSignInWithPassword.mockResolvedValueOnce({
            data: { session: null },
            error: supaError,
          });

          const result = await signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "manager@example.com", password: VALID_PASSWORD }),
          );

          expect(result).toEqual({ status: "error", error: "invalid_credentials" });
          expect(JSON.stringify(result)).not.toContain(VALID_PASSWORD);
          expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(VALID_PASSWORD);
          expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(VALID_PASSWORD);
          expect(mockGetManagerSession).not.toHaveBeenCalled();
        },
      );

      it("rate-limits after 5 attempts in 15 min per IP and logs hashed identifiers only", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        stubClientIp("198.51.100.7, 10.0.0.1");
        mockSignInWithPassword.mockResolvedValue({
          data: { session: null },
          error: { code: "invalid_credentials", status: 400 },
        });

        for (let i = 0; i < 5; i += 1) {
          const res = await signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: `user${i}@example.com`, password: VALID_PASSWORD }),
          );
          expect(res).toEqual({ status: "error", error: "invalid_credentials" });
        }

        const blocked = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "user5@example.com", password: VALID_PASSWORD }),
        );

        expect(blocked).toEqual({ status: "error", error: "rate_limited" });
        expect(mockSignInWithPassword).toHaveBeenCalledTimes(5);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        const logText = JSON.stringify(warnSpy.mock.calls[0]);
        expect(logText).toContain("auth_signin_rate_limit_ip");
        expect(logText).not.toContain("198.51.100.7");
        expect(logText).not.toContain("user5@example.com");
        expect(logText).not.toContain(VALID_PASSWORD);
      });

      it("rate-limits after 5 attempts in 15 min per normalized email across IPs and resets after 15 min", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-05T12:00:00.000Z"));
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        mockSignInWithPassword.mockResolvedValue({
          data: { session: null },
          error: { code: "invalid_credentials", status: 400 },
        });

        for (let i = 0; i < 5; i += 1) {
          stubClientIp(`198.51.100.${i + 1}`, "x-real-ip");
          const res = await signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({
              email: i % 2 === 0 ? "Target@Example.com" : " target@example.com ",
              password: VALID_PASSWORD,
            }),
          );
          expect(res).toEqual({ status: "error", error: "invalid_credentials" });
        }

        stubClientIp("198.51.100.99", "x-real-ip");
        const blocked = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "TARGET@EXAMPLE.COM", password: VALID_PASSWORD }),
        );
        expect(blocked).toEqual({ status: "error", error: "rate_limited" });
        expect(mockSignInWithPassword).toHaveBeenCalledTimes(5);
        expect(JSON.stringify(warnSpy.mock.calls[0])).toContain("auth_signin_rate_limit_email");
        expect(JSON.stringify(warnSpy.mock.calls[0])).not.toMatch(/target@example\.com/i);

        vi.advanceTimersByTime(15 * 60 * 1000);
        const afterWindow = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "target@example.com", password: VALID_PASSWORD }),
        );
        expect(afterWindow).toEqual({ status: "error", error: "invalid_credentials" });
        expect(mockSignInWithPassword).toHaveBeenCalledTimes(6);
      });

      it("pools sign-in requests without a client IP into the shared unknown bucket", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        stubClientIp(null);
        mockSignInWithPassword.mockResolvedValue({
          data: { session: null },
          error: { code: "invalid_credentials", status: 400 },
        });

        for (let i = 0; i < 5; i += 1) {
          const res = await signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: `noip${i}@example.com`, password: VALID_PASSWORD }),
          );
          expect(res).toEqual({ status: "error", error: "invalid_credentials" });
        }

        const blocked = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "noip5@example.com", password: VALID_PASSWORD }),
        );
        expect(blocked).toEqual({ status: "error", error: "rate_limited" });
        expect(warnSpy).toHaveBeenCalledTimes(1);

        // Known IP remains unaffected.
        stubClientIp("198.51.100.88", "x-real-ip");
        const knownIpRes = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "known@example.com", password: VALID_PASSWORD }),
        );
        expect(knownIpRes).toEqual({ status: "error", error: "invalid_credentials" });
      });

      it("ignores spoofed x-forwarded-for on sign-in when x-real-ip is present", async () => {
        mockSignInWithPassword.mockResolvedValue({
          data: { session: null },
          error: { code: "invalid_credentials", status: 400 },
        });

        for (let i = 0; i < 5; i += 1) {
          mockHeadersGet.mockImplementation((name: string) => {
            if (name === "x-real-ip") return "198.51.100.66";
            if (name === "x-forwarded-for") return `203.0.113.${i + 1}`;
            return null;
          });
          const res = await signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: `spoof${i}@example.com`, password: VALID_PASSWORD }),
          );
          expect(res).toEqual({ status: "error", error: "invalid_credentials" });
        }

        mockHeadersGet.mockImplementation((name: string) => {
          if (name === "x-real-ip") return "198.51.100.66";
          if (name === "x-forwarded-for") return "203.0.113.99";
          return null;
        });
        const blocked = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "spoof5@example.com", password: VALID_PASSWORD }),
        );
        expect(blocked).toEqual({ status: "error", error: "rate_limited" });
      });
    });

    describe("mock mode", () => {
      it("sets mock session cookie and redirects for any valid email + schema-valid password", async () => {
        stubMockEnv();

        const formData = buildFormData({
          email: "dev@example.com",
          password: VALID_PASSWORD,
          next: "/manage/products",
        });

        await expect(
          signInWithPasswordAction(INITIAL_PASSWORD_ACTION_STATE, formData),
        ).rejects.toThrow("REDIRECT:/manage/products");

        expect(mockCookiesSet).toHaveBeenCalledWith(
          MOCK_AUTH_COOKIE_NAME,
          "active",
          expect.objectContaining({ path: "/", httpOnly: true, sameSite: "lax" }),
        );
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it("rejects passwords that fail managerPasswordSchema in mock mode", async () => {
        stubMockEnv();

        const result = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "dev@example.com", password: "short" }),
        );

        expect(result.status).toBe("error");
        if (result.status === "error") {
          expect(result.error).toBe("invalid_credentials");
          expect(result.fieldErrors?.password).toContain("password_too_short");
        }
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });

      it("refuses mock mode when NODE_ENV is production", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "production");

        await expect(
          signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "dev@example.com", password: VALID_PASSWORD }),
          ),
        ).rejects.toThrow(/production/i);
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });

      it("refuses mock mode when APP_ENV is production", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "development");
        vi.stubEnv("APP_ENV", "production");

        await expect(
          signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "dev@example.com", password: VALID_PASSWORD }),
          ),
        ).rejects.toThrow(/production/i);
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });
    });
  });

  describe("requestPasswordCodeAction", () => {
    describe("supabase mode", () => {
      beforeEach(stubSupabaseEnv);

      it("calls resetPasswordForEmail with normalized email and returns code_sent", async () => {
        mockResetPasswordForEmail.mockResolvedValueOnce({ data: {}, error: null });

        const result = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "  Owner@FoodBiz.fr " }),
        );

        expect(result).toEqual({ status: "code_sent", email: "owner@foodbiz.fr" });
        expect(mockCreateClient).toHaveBeenCalledTimes(1);
        expect(mockResetPasswordForEmail).toHaveBeenCalledWith("owner@foodbiz.fr");
      });

      it("returns fieldErrors without calling Supabase when email is invalid", async () => {
        const result = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "bad-email" }),
        );

        expect(result).toEqual({
          status: "error",
          error: "invalid_credentials",
          fieldErrors: { email: ["invalid_email"] },
        });
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it("stays neutral on non-429 Supabase errors and logs without raw email", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        mockResetPasswordForEmail.mockResolvedValueOnce({
          data: null,
          error: {
            status: 500,
            code: "unexpected_failure",
            message: "SMTP failed for secret@example.com",
          },
        });

        const result = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "secret@example.com" }),
        );

        expect(result).toEqual({ status: "code_sent", email: "secret@example.com" });
        expect(warnSpy).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(warnSpy.mock.calls[0]);
        expect(logged).toContain("auth_password_code_request_failed");
        expect(logged).toContain("emailHash");
        expect(logged).not.toContain("secret@example.com");
      });

      it("stays neutral on Supabase 429 errors without logging a server failure", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        mockResetPasswordForEmail.mockResolvedValueOnce({
          data: null,
          error: { status: 429, code: "over_email_send_rate_limit", message: "Rate limit" },
        });

        const result = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "manager@example.com" }),
        );

        expect(result).toEqual({ status: "code_sent", email: "manager@example.com" });
        expect(warnSpy).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();
      });

      it("stays neutral when resetPasswordForEmail throws and logs without raw email", async () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        mockResetPasswordForEmail.mockRejectedValueOnce(new TypeError("fetch failed"));

        const result = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "secret@example.com" }),
        );

        expect(result).toEqual({ status: "code_sent", email: "secret@example.com" });
        expect(errorSpy).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(errorSpy.mock.calls[0]);
        expect(logged).toContain("auth_password_code_request_error");
        expect(logged).not.toContain("secret@example.com");
      });

      it("rate-limits after 3 requests in 15 min per IP, staying neutral without calling Supabase", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        stubClientIp("203.0.113.5");
        mockResetPasswordForEmail.mockResolvedValue({ data: {}, error: null });

        for (let i = 0; i < 3; i += 1) {
          const res = await requestPasswordCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: `mgr${i}@example.com` }),
          );
          expect(res).toEqual({ status: "code_sent", email: `mgr${i}@example.com` });
        }

        const fourth = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "mgr3@example.com" }),
        );

        expect(fourth).toEqual({ status: "code_sent", email: "mgr3@example.com" });
        expect(mockResetPasswordForEmail).toHaveBeenCalledTimes(3);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(warnSpy.mock.calls[0]);
        expect(logged).toContain("auth_code_request_rate_limit_ip");
        expect(logged).not.toContain("203.0.113.5");
        expect(logged).not.toContain("mgr3@example.com");
      });

      it("rate-limits after 3 requests in 15 min per email, staying neutral without calling Supabase", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        mockResetPasswordForEmail.mockResolvedValue({ data: {}, error: null });

        for (let i = 0; i < 3; i += 1) {
          stubClientIp(`203.0.113.${i + 10}`);
          const res = await requestPasswordCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "owner@example.com" }),
          );
          expect(res).toEqual({ status: "code_sent", email: "owner@example.com" });
        }

        stubClientIp("203.0.113.99");
        const fourth = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "OWNER@example.com" }),
        );

        expect(fourth).toEqual({ status: "code_sent", email: "owner@example.com" });
        expect(mockResetPasswordForEmail).toHaveBeenCalledTimes(3);
        expect(JSON.stringify(warnSpy.mock.calls[0])).toContain(
          "auth_code_request_rate_limit_email",
        );
      });

      it("pools code requests without a client IP into the shared unknown bucket", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        stubClientIp(null);
        mockResetPasswordForEmail.mockResolvedValue({ data: {}, error: null });

        for (let i = 0; i < 3; i += 1) {
          const res = await requestPasswordCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: `noip${i}@example.com` }),
          );
          expect(res).toEqual({ status: "code_sent", email: `noip${i}@example.com` });
        }

        const fourth = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "noip3@example.com" }),
        );
        expect(fourth).toEqual({ status: "code_sent", email: "noip3@example.com" });
        expect(mockResetPasswordForEmail).toHaveBeenCalledTimes(3);
        expect(warnSpy).toHaveBeenCalledTimes(1);

        // Known IP remains unaffected.
        stubClientIp("203.0.113.88", "x-real-ip");
        const knownIpRes = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "known@example.com" }),
        );
        expect(knownIpRes).toEqual({ status: "code_sent", email: "known@example.com" });
        expect(mockResetPasswordForEmail).toHaveBeenCalledTimes(4);
      });
    });

    describe("mock mode", () => {
      it("returns code_sent without calling Supabase", async () => {
        stubMockEnv();

        const result = await requestPasswordCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: " Dev@Example.com " }),
        );

        expect(result).toEqual({ status: "code_sent", email: "dev@example.com" });
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it("refuses mock mode in production", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "production");

        await expect(
          requestPasswordCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "dev@example.com" }),
          ),
        ).rejects.toThrow(/production/i);
      });
    });
  });

  describe("resetPasswordWithCodeAction", () => {
    describe("supabase mode", () => {
      beforeEach(stubSupabaseEnv);

      it("verifies recovery OTP, updates password on one client, checks membership, and redirects to /manage", async () => {
        mockVerifyOtp.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockUpdateUser.mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: null });
        mockGetManagerSession.mockResolvedValueOnce({ user: { id: "u1", role: "owner" } });

        await expect(
          resetPasswordWithCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({
              email: " Owner@Example.COM ",
              code: "482910",
              password: VALID_PASSWORD,
              confirm: VALID_PASSWORD,
            }),
          ),
        ).rejects.toThrow("REDIRECT:/manage");

        expect(mockCreateClient).toHaveBeenCalledTimes(1);
        expect(mockVerifyOtp).toHaveBeenCalledWith({
          email: "owner@example.com",
          token: "482910",
          type: "recovery",
        });
        expect(mockUpdateUser).toHaveBeenCalledWith({ password: VALID_PASSWORD });
        expect(mockGetManagerSession).toHaveBeenCalledTimes(1);
        expect(mockSignOut).not.toHaveBeenCalled();
      });

      it("signs out non-member after password update and redirects to /manage/login?error=no_access", async () => {
        mockVerifyOtp.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockUpdateUser.mockResolvedValueOnce({ data: { user: { id: "u2" } }, error: null });
        mockGetManagerSession.mockResolvedValueOnce(null);
        mockSignOut.mockResolvedValueOnce({ error: null });

        await expect(
          resetPasswordWithCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({
              email: "nonmember@example.com",
              code: "482910",
              password: VALID_PASSWORD,
              confirm: VALID_PASSWORD,
            }),
          ),
        ).rejects.toThrow("REDIRECT:/manage/login?error=no_access");

        expect(mockSignOut).toHaveBeenCalledTimes(1);
      });

      it("accepts a pending invitation cookie after signInWithPassword and before getManagerSession, then clears cookie", async () => {
        const token = "c".repeat(64);
        const order: string[] = [];
        let accepted = false;
        mockCookiesGet.mockImplementation((name: string) =>
          name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
        );
        mockSignInWithPassword.mockImplementationOnce(async () => {
          order.push("signInWithPassword");
          return { data: { session: {} }, error: null };
        });
        mockRpc.mockImplementationOnce(async () => {
          order.push("accept_business_invitation");
          accepted = true;
          return { data: [{ business_id: "b1", role: "manager" }], error: null };
        });
        mockGetManagerSession.mockImplementationOnce(async () => {
          order.push("getManagerSession");
          return accepted ? { user: { id: "u1", role: "manager" } } : null;
        });

        await expect(
          signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "invitee@example.com", password: VALID_PASSWORD }),
          ),
        ).rejects.toThrow("REDIRECT:/manage");

        expect(order).toEqual([
          "signInWithPassword",
          "accept_business_invitation",
          "getManagerSession",
        ]);
        expect(mockRpc).toHaveBeenCalledWith("accept_business_invitation", { p_token: token });
        expect(mockCookiesSet).toHaveBeenCalledWith(
          INVITE_TOKEN_COOKIE_NAME,
          "",
          expect.objectContaining({ path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" }),
        );
      });

      it("does not clear invite cookie when signInWithPassword fails with invalid_credentials", async () => {
        const token = "c".repeat(64);
        mockCookiesGet.mockImplementation((name: string) =>
          name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
        );
        mockSignInWithPassword.mockResolvedValueOnce({
          data: { session: null },
          error: { code: "invalid_credentials", status: 400 },
        });

        const res = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "invitee@example.com", password: VALID_PASSWORD }),
        );

        expect(res).toEqual({ status: "error", error: "invalid_credentials" });
        expect(mockRpc).not.toHaveBeenCalled();
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });

      it.each([
        ["INVITATION_EMAIL_MISMATCH: wrong email", "invitation_email_mismatch", true],
        ["INVITATION_EXPIRED: expired", "invitation_expired", true],
        ["INVITATION_INVALID: revoked", "invitation_invalid", true],
        ["INVITATION_ALREADY_MEMBER: other biz", "invitation_already_member", false],
      ] as const)(
        "maps password sign-in invite failure (%s) -> /manage/login?error=%s and clears cookie",
        async (rpcMessage, expectedError, expectsSignOut) => {
          const token = "c".repeat(64);
          mockCookiesGet.mockImplementation((name: string) =>
            name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
          );
          mockSignInWithPassword.mockResolvedValueOnce({ data: { session: {} }, error: null });
          mockRpc.mockResolvedValueOnce({
            data: null,
            error: { code: "P0007", message: rpcMessage },
          });
          mockGetManagerSession.mockResolvedValueOnce(null);

          await expect(
            signInWithPasswordAction(
              INITIAL_PASSWORD_ACTION_STATE,
              buildFormData({ email: "wrong@example.com", password: VALID_PASSWORD }),
            ),
          ).rejects.toThrow(`REDIRECT:/manage/login?error=${expectedError}`);

          expect(mockCookiesSet).toHaveBeenCalledWith(
            INVITE_TOKEN_COOKIE_NAME,
            "",
            expect.objectContaining({ path: "/", maxAge: 0 }),
          );
          expect(mockSignOut).toHaveBeenCalledTimes(expectsSignOut ? 1 : 0);
        },
      );

      it("returns validation errors for malformed code without calling Supabase", async () => {
        const result = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "owner@example.com",
            code: "12345",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(result).toEqual({
          status: "error",
          error: "invalid_code",
          fieldErrors: { code: ["invalid_code"] },
        });
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it("returns weak_password validation error when password fails rules or confirm mismatches", async () => {
        const weakResult = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "owner@example.com",
            code: "123456",
            password: "TooSh0rt!",
            confirm: "TooSh0rt!",
          }),
        );

        expect(weakResult.status).toBe("error");
        if (weakResult.status === "error") {
          expect(weakResult.error).toBe("weak_password");
          expect(weakResult.fieldErrors?.password).toContain("password_too_short");
        }
        expect(JSON.stringify(weakResult)).not.toContain("TooSh0rt!");

        const mismatchResult = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "owner@example.com",
            code: "123456",
            password: VALID_PASSWORD,
            confirm: ALT_PASSWORD,
          }),
        );

        expect(mismatchResult).toEqual({
          status: "error",
          error: "weak_password",
          fieldErrors: { confirm: ["password_mismatch"] },
        });
        expect(JSON.stringify(mismatchResult)).not.toContain(VALID_PASSWORD);
        expect(JSON.stringify(mismatchResult)).not.toContain(ALT_PASSWORD);
      });

      it("returns invalid_credentials validation error when only email is invalid", async () => {
        const result = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "invalid",
            code: "123456",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(result).toEqual({
          status: "error",
          error: "invalid_credentials",
          fieldErrors: { email: ["invalid_email"] },
        });
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it("maps verifyOtp failure to invalid_code and does not call updateUser", async () => {
        mockVerifyOtp.mockResolvedValueOnce({
          data: { session: null },
          error: { status: 403, code: "otp_expired", message: "Token has expired or is invalid" },
        });

        const result = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "owner@example.com",
            code: "999999",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(result).toEqual({ status: "error", error: "invalid_code" });
        expect(mockUpdateUser).not.toHaveBeenCalled();
      });

      it.each([
        { code: "weak_password", name: "AuthApiError", status: 422 },
        { code: undefined, name: "AuthWeakPasswordError", status: 422 },
      ])("maps Supabase weak password error (%o) to weak_password", async (supaError) => {
        mockVerifyOtp.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockUpdateUser.mockResolvedValueOnce({ data: { user: null }, error: supaError });

        const result = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "owner@example.com",
            code: "123456",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(result).toEqual({ status: "error", error: "weak_password" });
        expect(mockGetManagerSession).not.toHaveBeenCalled();
        expect(mockSignOut).toHaveBeenCalledTimes(1);
      });

      it("accepts a pending invitation cookie after signInWithPassword and before getManagerSession, then clears cookie", async () => {
        const token = "c".repeat(64);
        const order: string[] = [];
        let accepted = false;
        mockCookiesGet.mockImplementation((name: string) =>
          name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
        );
        mockSignInWithPassword.mockImplementationOnce(async () => {
          order.push("signInWithPassword");
          return { data: { session: {} }, error: null };
        });
        mockRpc.mockImplementationOnce(async () => {
          order.push("accept_business_invitation");
          accepted = true;
          return { data: [{ business_id: "b1", role: "manager" }], error: null };
        });
        mockGetManagerSession.mockImplementationOnce(async () => {
          order.push("getManagerSession");
          return accepted ? { user: { id: "u1", role: "manager" } } : null;
        });

        await expect(
          signInWithPasswordAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({ email: "invitee@example.com", password: VALID_PASSWORD }),
          ),
        ).rejects.toThrow("REDIRECT:/manage");

        expect(order).toEqual([
          "signInWithPassword",
          "accept_business_invitation",
          "getManagerSession",
        ]);
        expect(mockRpc).toHaveBeenCalledWith("accept_business_invitation", { p_token: token });
        expect(mockCookiesSet).toHaveBeenCalledWith(
          INVITE_TOKEN_COOKIE_NAME,
          "",
          expect.objectContaining({ path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" }),
        );
      });

      it("does not clear invite cookie when signInWithPassword fails with invalid_credentials", async () => {
        const token = "c".repeat(64);
        mockCookiesGet.mockImplementation((name: string) =>
          name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
        );
        mockSignInWithPassword.mockResolvedValueOnce({
          data: { session: null },
          error: { code: "invalid_credentials", status: 400 },
        });

        const res = await signInWithPasswordAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({ email: "invitee@example.com", password: VALID_PASSWORD }),
        );

        expect(res).toEqual({ status: "error", error: "invalid_credentials" });
        expect(mockRpc).not.toHaveBeenCalled();
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });

      it.each([
        ["INVITATION_EMAIL_MISMATCH: wrong email", "invitation_email_mismatch", true],
        ["INVITATION_EXPIRED: expired", "invitation_expired", true],
        ["INVITATION_INVALID: revoked", "invitation_invalid", true],
        ["INVITATION_ALREADY_MEMBER: other biz", "invitation_already_member", false],
      ] as const)(
        "maps password sign-in invite failure (%s) -> /manage/login?error=%s and clears cookie",
        async (rpcMessage, expectedError, expectsSignOut) => {
          const token = "c".repeat(64);
          mockCookiesGet.mockImplementation((name: string) =>
            name === INVITE_TOKEN_COOKIE_NAME ? { value: token } : undefined,
          );
          mockSignInWithPassword.mockResolvedValueOnce({ data: { session: {} }, error: null });
          mockRpc.mockResolvedValueOnce({
            data: null,
            error: { code: "P0007", message: rpcMessage },
          });
          mockGetManagerSession.mockResolvedValueOnce(null);

          await expect(
            signInWithPasswordAction(
              INITIAL_PASSWORD_ACTION_STATE,
              buildFormData({ email: "wrong@example.com", password: VALID_PASSWORD }),
            ),
          ).rejects.toThrow(`REDIRECT:/manage/login?error=${expectedError}`);

          expect(mockCookiesSet).toHaveBeenCalledWith(
            INVITE_TOKEN_COOKIE_NAME,
            "",
            expect.objectContaining({ path: "/", maxAge: 0 }),
          );
          expect(mockSignOut).toHaveBeenCalledTimes(expectsSignOut ? 1 : 0);
        },
      );

      it("maps unexpected updateUser error to auth_failed and logs without password or raw email", async () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        mockVerifyOtp.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockUpdateUser.mockResolvedValueOnce({
          data: { user: null },
          error: { code: "same_password", status: 422, message: "Same password" },
        });

        const result = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "owner@example.com",
            code: "123456",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(result).toEqual({ status: "error", error: "auth_failed" });
        expect(mockSignOut).toHaveBeenCalledTimes(1);
        expect(errorSpy).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(errorSpy.mock.calls[0]);
        expect(logged).toContain("auth_password_update_failed");
        expect(logged).not.toContain("owner@example.com");
        expect(logged).not.toContain(VALID_PASSWORD);
      });

      it("signs out the recovery session and rethrows when updateUser throws", async () => {
        mockVerifyOtp.mockResolvedValueOnce({ data: { session: {} }, error: null });
        mockUpdateUser.mockRejectedValueOnce(new Error("network down"));

        await expect(
          resetPasswordWithCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({
              email: "owner@example.com",
              code: "123456",
              password: VALID_PASSWORD,
              confirm: VALID_PASSWORD,
            }),
          ),
        ).rejects.toThrow("network down");

        expect(mockSignOut).toHaveBeenCalledTimes(1);
        expect(mockGetManagerSession).not.toHaveBeenCalled();
      });

      it("rate-limits after 5 verify attempts in 15 min per normalized email", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        stubClientIp("198.51.100.44");
        mockVerifyOtp.mockResolvedValue({
          data: { session: null },
          error: { status: 403, code: "otp_expired" },
        });

        for (let i = 0; i < 5; i += 1) {
          const res = await resetPasswordWithCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({
              email: "Owner@Example.com",
              code: `12345${i}`,
              password: VALID_PASSWORD,
              confirm: VALID_PASSWORD,
            }),
          );
          expect(res).toEqual({ status: "error", error: "invalid_code" });
        }

        const blocked = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: " owner@example.com ",
            code: "123459",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(blocked).toEqual({ status: "error", error: "rate_limited" });
        expect(mockVerifyOtp).toHaveBeenCalledTimes(5);
        const logged = JSON.stringify(warnSpy.mock.calls[0]);
        expect(logged).toContain("auth_code_verify_rate_limit_email");
        expect(logged).not.toMatch(/owner@example\.com/i);
        expect(logged).not.toContain("198.51.100.44");
      });
    });

    describe("mock mode", () => {
      it("accepts code 000000, sets mock session cookie, and redirects to /manage", async () => {
        stubMockEnv();

        await expect(
          resetPasswordWithCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({
              email: "dev@example.com",
              code: "000000",
              password: VALID_PASSWORD,
              confirm: VALID_PASSWORD,
            }),
          ),
        ).rejects.toThrow("REDIRECT:/manage");

        expect(mockCookiesSet).toHaveBeenCalledWith(
          MOCK_AUTH_COOKIE_NAME,
          "active",
          expect.objectContaining({ path: "/", httpOnly: true, sameSite: "lax" }),
        );
        expect(mockCreateClient).not.toHaveBeenCalled();
      });

      it("rejects any 6-digit code other than 000000 in mock mode", async () => {
        stubMockEnv();

        const result = await resetPasswordWithCodeAction(
          INITIAL_PASSWORD_ACTION_STATE,
          buildFormData({
            email: "dev@example.com",
            code: "123456",
            password: VALID_PASSWORD,
            confirm: VALID_PASSWORD,
          }),
        );

        expect(result).toEqual({ status: "error", error: "invalid_code" });
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });

      it("refuses mock mode in production", async () => {
        vi.stubEnv("DATA_SOURCE", "mock");
        vi.stubEnv("NODE_ENV", "production");

        await expect(
          resetPasswordWithCodeAction(
            INITIAL_PASSWORD_ACTION_STATE,
            buildFormData({
              email: "dev@example.com",
              code: "000000",
              password: VALID_PASSWORD,
              confirm: VALID_PASSWORD,
            }),
          ),
        ).rejects.toThrow(/production/i);
        expect(mockCookiesSet).not.toHaveBeenCalled();
      });
    });
  });
});
