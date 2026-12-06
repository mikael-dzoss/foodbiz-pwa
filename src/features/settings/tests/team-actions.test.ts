import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { INVITATION, INVITATION_ACTION_REASONS } from "@/domain/invitations";
import { EmailSendError } from "@/lib/email/resend";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import {
  createMockRepositories,
  DEMO_BUSINESS_ID,
  DEMO_MANAGER_USER_ID,
  DEMO_OWNER_USER_ID,
} from "@/lib/repositories/mock";
import {
  createInvitationAction,
  reshareInvitationAction,
  revokeInvitationAction,
  sendInvitationEmailAction,
} from "../team-actions";

const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";

const mockRevalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
}));

const state = vi.hoisted(() => ({
  repos: null as ReturnType<typeof createMockRepositories> | null,
  role: "owner" as "owner" | "manager" | "staff",
  unauthenticated: false,
  originHeader: "http://localhost:3000" as string | null,
  clientIp: "203.0.113.10" as string | null,
  locale: "en" as "en" | "fr",
  emailEnabled: true,
  sendInvitationEmail: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: (name: string) => (name.toLowerCase() === "origin" ? state.originHeader : null),
  })),
}));

vi.mock("@/lib/request/client-ip", () => ({
  readClientIp: vi.fn(async () => state.clientIp),
}));

vi.mock("@/lib/i18n/manager-locale", () => ({
  getManagerLocale: vi.fn(async () => state.locale),
}));

vi.mock("@/lib/email/resend", async () => {
  const actual = await vi.importActual<typeof import("@/lib/email/resend")>("@/lib/email/resend");
  return {
    ...actual,
    isInvitationEmailEnabled: () => state.emailEnabled,
    sendInvitationEmail: (...args: unknown[]) => state.sendInvitationEmail(...args),
  };
});

vi.mock("@/lib/repositories", () => ({
  getRepositories: () => {
    if (!state.repos) throw new Error("repos not initialized");
    return state.repos.withRole(state.role);
  },
}));

vi.mock("@/features/auth", async () => {
  const domainAuth = await vi.importActual<typeof import("@/domain/auth")>("@/domain/auth");
  const requireAuthenticatedAction = vi.fn(async () => {
    if (state.unauthenticated) {
      redirect("/manage/login");
    }
    return {
      businessId: DEMO_BUSINESS_ID,
      session: {
        user: {
          id: state.role === "owner" ? DEMO_OWNER_USER_ID : DEMO_MANAGER_USER_ID,
          email: state.role === "owner" ? "owner@example.com" : "manager@example.com",
          name: "Marie Dupont",
          role: state.role,
          businessId: DEMO_BUSINESS_ID,
          avatarUrl: null,
        },
        business: {
          id: DEMO_BUSINESS_ID,
          name: "Les Saveurs du Continent",
          slug: "les-saveurs-du-continent",
          currency: "EUR" as const,
        },
        expiresAt: "2099-01-01T00:00:00.000Z",
        loginSessionKey: "test-session",
      },
    };
  });
  return {
    requireAuthenticatedAction,
    requireManagerOrOwnerAction: vi.fn(async () => {
      const ctx = await requireAuthenticatedAction();
      if (!domainAuth.isManagerOrOwnerRole(state.role)) {
        throw new domainAuth.ManagerRequiredError();
      }
      return ctx;
    }),
    requireOwnerAction: vi.fn(),
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("DATA_SOURCE", "mock");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://foodbiz.example.com");
  getGlobalRateLimiter().reset();
  state.repos = createMockRepositories();
  state.role = "owner";
  state.unauthenticated = false;
  state.originHeader = "http://localhost:3000";
  state.clientIp = "203.0.113.10";
  state.locale = "en";
  state.emailEnabled = true;
  state.sendInvitationEmail.mockResolvedValue({ id: "resend_1" });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("team invitation Server Actions (#520)", () => {
  describe("auth tiers and zod validation", () => {
    it("propagates login redirect when unauthenticated", async () => {
      state.unauthenticated = true;
      await expect(
        createInvitationAction({ email: "a@example.com", role: "staff" }),
      ).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
    });

    it("refuses staff with FORBIDDEN (MANAGER_REQUIRED) on every action", async () => {
      state.role = "staff";
      const expected = { ok: false, code: "FORBIDDEN", reason: "MANAGER_REQUIRED" };
      expect(await createInvitationAction({ email: "a@example.com", role: "staff" })).toMatchObject(
        expected,
      );
      expect(await reshareInvitationAction({ invitationId: UNKNOWN_ID })).toMatchObject(expected);
      expect(await sendInvitationEmailAction({ invitationId: UNKNOWN_ID })).toMatchObject(expected);
      expect(await revokeInvitationAction({ invitationId: UNKNOWN_ID })).toMatchObject(expected);
    });

    it("returns VALIDATION with fieldErrors for invalid email, owner role, or bad UUID", async () => {
      expect(await createInvitationAction({ email: "not-an-email", role: "staff" })).toMatchObject({
        ok: false,
        code: "VALIDATION",
        fieldErrors: { email: [expect.any(String)] },
      });
      expect(
        await createInvitationAction({ email: "alice@example.com", role: "owner" }),
      ).toMatchObject({
        ok: false,
        code: "VALIDATION",
        fieldErrors: { role: [expect.any(String)] },
      });
      expect(await revokeInvitationAction({ invitationId: "bad" })).toMatchObject({
        ok: false,
        code: "VALIDATION",
        fieldErrors: { invitationId: [expect.any(String)] },
      });
    });
  });

  describe("createInvitationAction", () => {
    it("creates an invitation as owner and returns link and localized share payloads without sending email", async () => {
      const res = await createInvitationAction({
        email: "  Alice@Example.COM ",
        role: "manager",
        locale: "fr",
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data.email).toBe("alice@example.com");
      expect(res.data.role).toBe("manager");
      expect(res.data.link).toMatch(
        /^https:\/\/foodbiz\.example\.com\/manage\/invite\/[0-9a-f]{64}$/,
      );
      expect(res.data.share.link).toBe(res.data.link);
      expect(res.data.share.message).toContain("alice@example.com");
      expect(res.data.share.message).toContain("gérant");
      expect(res.data.share.whatsappUrl).toMatch(/^https:\/\/wa\.me\/\?text=/);
      expect(res.data.share.mailtoUrl).toMatch(/^mailto:alice@example\.com\?/);
      expect(state.sendInvitationEmail).not.toHaveBeenCalled();
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/team");
    });

    it("falls back to request origin in non-production when NEXT_PUBLIC_SITE_URL is unset", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
      state.originHeader = "http://localhost:3456";

      const res = await createInvitationAction({ email: "dev@example.com", role: "staff" });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.link).toMatch(/^http:\/\/localhost:3456\/manage\/invite\/[0-9a-f]{64}$/);
      }
    });

    it("fails closed in production when NEXT_PUBLIC_SITE_URL is unset without creating a row", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");

      const res = await createInvitationAction({ email: "prod@example.com", role: "staff" });
      expect(res).toMatchObject({
        ok: false,
        code: "INTERNAL",
        reason: INVITATION_ACTION_REASONS.SITE_URL_UNAVAILABLE,
      });
      expect(await state.repos!.invitations.listPending(DEMO_BUSINESS_ID)).toEqual([]);
    });

    it("allows a manager to invite staff but refuses inviting a manager", async () => {
      state.role = "manager";
      const okRes = await createInvitationAction({ email: "staff@example.com", role: "staff" });
      expect(okRes.ok).toBe(true);

      const denied = await createInvitationAction({ email: "mgr@example.com", role: "manager" });
      expect(denied).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
        reason: INVITATION_ACTION_REASONS.OWNER_REQUIRED,
      });

      // Manager also cannot overwrite an owner's pending manager invitation with staff
      state.role = "owner";
      await createInvitationAction({ email: "owner-mgr@example.com", role: "manager" });
      state.role = "manager";
      const overwriteDenied = await createInvitationAction({
        email: "owner-mgr@example.com",
        role: "staff",
      });
      expect(overwriteDenied).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
        reason: INVITATION_ACTION_REASONS.OWNER_REQUIRED,
      });
    });

    it("rejects non-http request origins before creating an invitation", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
      state.originHeader = "null";

      const res = await createInvitationAction({ email: "origin@example.com", role: "staff" });
      expect(res).toMatchObject({
        ok: false,
        code: "INTERNAL",
        reason: INVITATION_ACTION_REASONS.SITE_URL_UNAVAILABLE,
      });
      expect(await state.repos!.invitations.listPending(DEMO_BUSINESS_ID)).toEqual([]);
    });

    it("returns CONFLICT (INVITATION_MEMBER_EXISTS) when inviting an existing business member", async () => {
      const res = await createInvitationAction({ email: "MANAGER@example.com", role: "staff" });
      expect(res).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: INVITATION_ACTION_REASONS.MEMBER_EXISTS,
      });
    });

    it("refreshes a duplicate pending invitation instead of creating a second row", async () => {
      const first = await createInvitationAction({ email: "dup@example.com", role: "staff" });
      const second = await createInvitationAction({ email: "DUP@example.com", role: "manager" });
      expect(first.ok && second.ok).toBe(true);
      if (!first.ok || !second.ok) return;
      expect(second.data.invitationId).toBe(first.data.invitationId);
      expect(second.data.link).not.toBe(first.data.link);
      expect(await state.repos!.invitations.listPending(DEMO_BUSINESS_ID)).toHaveLength(1);
    });
  });

  describe("reshareInvitationAction", () => {
    it("rotates the token and returns a fresh share payload", async () => {
      const created = await createInvitationAction({ email: "share@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");
      const oldHash = state.repos!.getInvitationTokenHash(created.data.invitationId);

      const reshared = await reshareInvitationAction({ invitationId: created.data.invitationId });
      expect(reshared.ok).toBe(true);
      if (!reshared.ok) return;
      expect(reshared.data.link).not.toBe(created.data.link);
      expect(state.repos!.getInvitationTokenHash(created.data.invitationId)).not.toBe(oldHash);
    });

    it("refuses a manager trying to re-share an owner's pending manager invitation", async () => {
      const created = await createInvitationAction({ email: "mgr@example.com", role: "manager" });
      if (!created.ok) throw new Error("expected ok");

      state.role = "manager";
      const res = await reshareInvitationAction({ invitationId: created.data.invitationId });
      expect(res).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
        reason: INVITATION_ACTION_REASONS.OWNER_REQUIRED,
      });
    });

    it("returns NOT_FOUND for an unknown invitation id", async () => {
      expect(await reshareInvitationAction({ invitationId: UNKNOWN_ID })).toMatchObject({
        ok: false,
        code: "NOT_FOUND",
        reason: INVITATION_ACTION_REASONS.NOT_FOUND,
      });
    });
  });

  describe("sendInvitationEmailAction", () => {
    it("returns CONFLICT (EMAIL_DISABLED) without rotating the token when RESEND_API_KEY is absent", async () => {
      const created = await createInvitationAction({ email: "mail@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");
      const hashBefore = state.repos!.getInvitationTokenHash(created.data.invitationId);

      state.emailEnabled = false;
      const res = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(res).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: INVITATION_ACTION_REASONS.EMAIL_DISABLED,
      });
      expect(state.repos!.getInvitationTokenHash(created.data.invitationId)).toBe(hashBefore);
      expect(state.sendInvitationEmail).not.toHaveBeenCalled();
    });

    it("rotates the token, sends a localized email via Resend, and returns the updated share payload", async () => {
      state.locale = "fr";
      const created = await createInvitationAction({ email: "mail@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      const res = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data.link).not.toBe(created.data.link);
      expect(state.sendInvitationEmail).toHaveBeenCalledTimes(1);
      expect(state.sendInvitationEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "mail@example.com",
          role: "staff",
          link: res.data.link,
          locale: "fr",
          businessName: "Les Saveurs du Continent",
        }),
      );
    });

    it("enforces the per-business daily quota (10/24h) and preserves the prior token on RATE_LIMITED", async () => {
      const created = await createInvitationAction({ email: "burst@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      for (let i = 0; i < INVITATION.EMAIL_RATE_LIMIT_BUSINESS_MAX_PER_DAY; i++) {
        const res = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
        expect(res.ok).toBe(true);
      }
      const hashAtLimit = state.repos!.getInvitationTokenHash(created.data.invitationId);

      const blocked = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(blocked).toMatchObject({
        ok: false,
        code: "RATE_LIMITED",
        reason: INVITATION_ACTION_REASONS.RATE_LIMITED,
      });
      expect(state.repos!.getInvitationTokenHash(created.data.invitationId)).toBe(hashAtLimit);
      expect(state.sendInvitationEmail).toHaveBeenCalledTimes(
        INVITATION.EMAIL_RATE_LIMIT_BUSINESS_MAX_PER_DAY,
      );
    });

    it("enforces per-IP rate limiting via client-ip before calling the repository", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const created = await createInvitationAction({ email: "ip@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      const limiter = getGlobalRateLimiter();
      for (let i = 0; i < INVITATION.EMAIL_RATE_LIMIT_IP_MAX_PER_HOUR; i++) {
        limiter.check(
          `invitation-email-ip:${state.clientIp}`,
          INVITATION.EMAIL_RATE_LIMIT_IP_MAX_PER_HOUR,
          INVITATION.EMAIL_RATE_LIMIT_IP_WINDOW_MS,
        );
      }
      const hashBefore = state.repos!.getInvitationTokenHash(created.data.invitationId);

      const res = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(res).toMatchObject({
        ok: false,
        code: "RATE_LIMITED",
        reason: INVITATION_ACTION_REASONS.RATE_LIMITED,
      });
      expect(state.repos!.getInvitationTokenHash(created.data.invitationId)).toBe(hashBefore);
    });

    it("maps Resend transport failure to INTERNAL (EMAIL_SEND_FAILED) without leaking details", async () => {
      const created = await createInvitationAction({ email: "fail@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      state.sendInvitationEmail.mockRejectedValueOnce(
        new EmailSendError("EMAIL_PROVIDER_ERROR", "Unable to send invitation email."),
      );
      const res = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(res).toMatchObject({
        ok: false,
        code: "INTERNAL",
        reason: INVITATION_ACTION_REASONS.EMAIL_SEND_FAILED,
      });
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/team");
    });
  });

  describe("revokeInvitationAction", () => {
    it("revokes a pending invitation and rejects revoking or resharing it again", async () => {
      const created = await createInvitationAction({ email: "bye@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      expect(await revokeInvitationAction({ invitationId: created.data.invitationId })).toEqual({
        ok: true,
        data: { invitationId: created.data.invitationId },
      });
      expect(
        await revokeInvitationAction({ invitationId: created.data.invitationId }),
      ).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: INVITATION_ACTION_REASONS.NOT_PENDING,
      });
      expect(
        await reshareInvitationAction({ invitationId: created.data.invitationId }),
      ).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: INVITATION_ACTION_REASONS.NOT_PENDING,
      });
    });

    it("refuses a manager revoking a manager invitation", async () => {
      const created = await createInvitationAction({ email: "mgr@example.com", role: "manager" });
      if (!created.ok) throw new Error("expected ok");

      state.role = "manager";
      expect(
        await revokeInvitationAction({ invitationId: created.data.invitationId }),
      ).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
        reason: INVITATION_ACTION_REASONS.OWNER_REQUIRED,
      });
    });
  });
});
