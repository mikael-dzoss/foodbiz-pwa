import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../route";
import { MOCK_MANAGER_SESSION } from "@/domain/auth";
import { INVITE_TOKEN_COOKIE_NAME } from "@/domain/invitations";

const mockExchangeCodeForSession = vi.fn();
const mockRpc = vi.fn();
const mockSignOut = vi.fn();
const mockCreateClient = vi.fn(() => ({
  auth: {
    exchangeCodeForSession: mockExchangeCodeForSession,
    signOut: mockSignOut,
  },
  rpc: mockRpc,
}));

const mockGetManagerSession = vi.fn();
const INVITE_TOKEN = "b".repeat(64);

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/auth", () => ({
  getManagerSession: () => mockGetManagerSession(),
}));

describe("GET /auth/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
    mockRpc.mockReset();
    mockSignOut.mockReset().mockResolvedValue({ error: null });
    mockGetManagerSession.mockResolvedValue(MOCK_MANAGER_SESSION);
  });

  it("exchanges valid code for session and redirects to default /manage", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });

    const request = new NextRequest("http://localhost:3000/auth/callback?code=valid-auth-code");
    const response = await GET(request);

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith("valid-auth-code");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/manage");
  });

  it("exchanges valid code and redirects to sanitized safe next path", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });

    const request = new NextRequest(
      "http://localhost:3000/auth/callback?code=valid-auth-code&next=%2Fmanage%2Forders%3Fstatus%3DNEW",
    );
    const response = await GET(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/manage/orders?status=NEW");
  });

  it("sanitizes malicious open-redirect next target to /manage", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });

    const request = new NextRequest(
      "http://localhost:3000/auth/callback?code=valid-auth-code&next=%2F%2Fevil.com",
    );
    const response = await GET(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/manage");
  });

  it("redirects to login with auth_failed error if code is missing", async () => {
    const request = new NextRequest("http://localhost:3000/auth/callback");
    const response = await GET(request);

    expect(mockExchangeCodeForSession).not.toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/manage/login?error=auth_failed",
    );
  });

  it("redirects to login with auth_failed when exchangeCodeForSession fails", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      error: new Error("Invalid or expired authorization code"),
    });

    const request = new NextRequest("http://localhost:3000/auth/callback?code=expired-code");
    const response = await GET(request);

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith("expired-code");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/manage/login?error=auth_failed",
    );
  });

  it("redirects to login with denied error when access_denied is returned", async () => {
    const request = new NextRequest("http://localhost:3000/auth/callback?error=access_denied");
    const response = await GET(request);

    expect(mockExchangeCodeForSession).not.toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/manage/login?error=denied",
    );
  });

  it("redirects to login with cancelled error when cancellation is detected in description", async () => {
    const request = new NextRequest(
      "http://localhost:3000/auth/callback?error=access_denied&error_description=User+cancelled+sign-in",
    );
    const response = await GET(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/manage/login?error=cancelled",
    );
  });

  it("redirects to login with no_access error when forbidden/unauthorized", async () => {
    const request = new NextRequest("http://localhost:3000/auth/callback?error=forbidden");
    const response = await GET(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/manage/login?error=no_access",
    );
  });

  it("redirects to login with no_access when code exchange succeeds but user has no manager membership", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });
    mockGetManagerSession.mockResolvedValueOnce(null);

    const request = new NextRequest(
      "http://localhost:3000/auth/callback?code=valid-auth-code&next=%2Fmanage%2Forders",
    );
    const response = await GET(request);

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith("valid-auth-code");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/manage/login?error=no_access",
    );
  });

  describe("team invitation cookie acceptance (#521)", () => {
    it("accepts the invitation BEFORE getManagerSession() so newly joined members are not rejected with no_access, and clears cookie", async () => {
      const callOrder: string[] = [];
      let accepted = false;
      mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });
      mockRpc.mockImplementationOnce(async () => {
        callOrder.push("accept_business_invitation");
        accepted = true;
        return { data: [{ business_id: "b1", role: "staff" }], error: null };
      });
      mockGetManagerSession.mockImplementationOnce(async () => {
        callOrder.push("getManagerSession");
        return accepted ? MOCK_MANAGER_SESSION : null;
      });

      const request = new NextRequest("http://localhost:3000/auth/callback?code=valid-auth-code", {
        headers: { cookie: `${INVITE_TOKEN_COOKIE_NAME}=${INVITE_TOKEN}` },
      });
      const response = await GET(request);

      expect(callOrder).toEqual(["accept_business_invitation", "getManagerSession"]);
      expect(mockRpc).toHaveBeenCalledWith("accept_business_invitation", {
        p_token: INVITE_TOKEN,
      });
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("http://localhost:3000/manage");
      expect(response.cookies.get(INVITE_TOKEN_COOKIE_NAME)).toMatchObject({
        value: "",
        maxAge: 0,
        path: "/",
      });
    });

    it.each([
      ["INVITATION_INVALID: revoked", "invitation_invalid", true],
      ["INVITATION_EXPIRED: expired", "invitation_expired", true],
      ["INVITATION_EMAIL_MISMATCH: wrong user", "invitation_email_mismatch", true],
      ["INVITATION_ALREADY_MEMBER: other biz", "invitation_already_member", false],
    ] as const)(
      "maps RPC error %s -> /manage/login?error=%s and clears cookie",
      async (rpcMessage, expectedError, expectsSignOut) => {
        mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });
        mockRpc.mockResolvedValueOnce({
          data: null,
          error: { code: "P0007", message: rpcMessage },
        });
        mockGetManagerSession.mockResolvedValueOnce(null);

        const request = new NextRequest(
          "http://localhost:3000/auth/callback?code=valid-auth-code",
          { headers: { cookie: `${INVITE_TOKEN_COOKIE_NAME}=${INVITE_TOKEN}` } },
        );
        const response = await GET(request);

        expect(response.status).toBe(307);
        expect(response.headers.get("location")).toBe(
          `http://localhost:3000/manage/login?error=${expectedError}`,
        );
        expect(response.cookies.get(INVITE_TOKEN_COOKIE_NAME)).toMatchObject({
          value: "",
          maxAge: 0,
          path: "/",
        });
        expect(mockSignOut).toHaveBeenCalledTimes(expectsSignOut ? 1 : 0);
      },
    );

    it("clears cookie and redirects to invitation_invalid on malformed cookie token without calling RPC", async () => {
      mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });
      mockGetManagerSession.mockResolvedValueOnce(null);

      const request = new NextRequest("http://localhost:3000/auth/callback?code=valid-auth-code", {
        headers: { cookie: `${INVITE_TOKEN_COOKIE_NAME}=bad-token` },
      });
      const response = await GET(request);

      expect(mockRpc).not.toHaveBeenCalled();
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/manage/login?error=invitation_invalid",
      );
      expect(response.cookies.get(INVITE_TOKEN_COOKIE_NAME)).toMatchObject({
        value: "",
        maxAge: 0,
        path: "/",
      });
    });

    it("clears cookie even when accept succeeds but getManagerSession returns null (no_access)", async () => {
      mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });
      mockRpc.mockResolvedValueOnce({
        data: [{ business_id: "b1", role: "staff" }],
        error: null,
      });
      mockGetManagerSession.mockResolvedValueOnce(null);

      const request = new NextRequest("http://localhost:3000/auth/callback?code=valid-auth-code", {
        headers: { cookie: `${INVITE_TOKEN_COOKIE_NAME}=${INVITE_TOKEN}` },
      });
      const response = await GET(request);

      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/manage/login?error=no_access",
      );
      expect(response.cookies.get(INVITE_TOKEN_COOKIE_NAME)).toMatchObject({
        value: "",
        maxAge: 0,
        path: "/",
      });
    });
  });
});
