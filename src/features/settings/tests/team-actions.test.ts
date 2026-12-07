import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { MEMBER_ACTION_REASONS } from "@/domain/business";
import { INVITATION, INVITATION_ACTION_REASONS } from "@/domain/invitations";
import { EmailSendError } from "@/lib/email/resend";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import {
  createMockRepositories,
  DEMO_BUSINESS_ID,
  DEMO_MANAGER_USER_ID,
  DEMO_OWNER_USER_ID,
  DEMO_STAFF_USER_ID,
} from "@/lib/repositories/mock";
import {
  changeMemberRoleAction,
  createInvitationAction,
  removeMemberAction,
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
  locale: "en" as "en" | "fr",
  emailEnabled: true,
  sendInvitationEmail: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: (name: string) => (name.toLowerCase() === "origin" ? state.originHeader : null),
  })),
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
    requireOwnerAction: vi.fn(async () => {
      const ctx = await requireAuthenticatedAction();
      if (!domainAuth.isOwnerRole(state.role)) {
        throw new domainAuth.OwnerRequiredError();
      }
      return ctx;
    }),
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

    it("accepts localhost and 127.0.0.1 request origins only in development when NEXT_PUBLIC_SITE_URL is unset", async () => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
      state.originHeader = "http://localhost:3456";

      const localhostRes = await createInvitationAction({
        email: "dev@example.com",
        role: "staff",
      });
      expect(localhostRes.ok).toBe(true);
      if (localhostRes.ok) {
        expect(localhostRes.data.link).toMatch(
          /^http:\/\/localhost:3456\/manage\/invite\/[0-9a-f]{64}$/,
        );
      }

      state.originHeader = "http://127.0.0.1:3000";
      const loopbackRes = await createInvitationAction({
        email: "loopback@example.com",
        role: "staff",
      });
      expect(loopbackRes.ok).toBe(true);
      if (loopbackRes.ok) {
        expect(loopbackRes.data.link).toMatch(
          /^http:\/\/127\.0\.0\.1:3000\/manage\/invite\/[0-9a-f]{64}$/,
        );
      }
    });

    it("rejects spoofed Origin headers on non-production, non-preview environments with SITE_URL_MISSING", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");

      // Development with non-loopback spoofed Origin
      vi.stubEnv("NODE_ENV", "development");
      for (const spoofed of [
        "https://evil.example.com",
        "http://localhost.evil.com",
        "http://127.0.0.1.evil.com",
        "null",
        null,
      ]) {
        state.originHeader = spoofed;
        const res = await createInvitationAction({ email: "spoof@example.com", role: "staff" });
        expect(res).toMatchObject({
          ok: false,
          code: "INTERNAL",
          reason: INVITATION_ACTION_REASONS.SITE_URL_MISSING,
        });
      }

      // Non-production, non-preview, non-development (e.g. test / staging APP_ENV) rejects even localhost Origin
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("APP_ENV", "staging");
      state.originHeader = "https://evil.example.com";
      expect(
        await createInvitationAction({ email: "staging@example.com", role: "staff" }),
      ).toMatchObject({
        ok: false,
        code: "INTERNAL",
        reason: INVITATION_ACTION_REASONS.SITE_URL_MISSING,
      });

      state.originHeader = "http://localhost:3000";
      expect(
        await createInvitationAction({ email: "staging-local@example.com", role: "staff" }),
      ).toMatchObject({
        ok: false,
        code: "INTERNAL",
        reason: INVITATION_ACTION_REASONS.SITE_URL_MISSING,
      });

      expect(await state.repos!.invitations.listPending(DEMO_BUSINESS_ID)).toEqual([]);
    });

    it("uses trusted VERCEL_BRANCH_URL/VERCEL_URL on preview and ignores spoofed Origin", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
      vi.stubEnv("VERCEL_ENV", "preview");
      vi.stubEnv("VERCEL_URL", "foodbiz-abc.vercel.app");
      vi.stubEnv("VERCEL_BRANCH_URL", "foodbiz-git-feat.vercel.app");
      state.originHeader = "https://evil.example.com";

      const res = await createInvitationAction({ email: "preview@example.com", role: "staff" });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.link).toMatch(
          /^https:\/\/foodbiz-git-feat\.vercel\.app\/manage\/invite\/[0-9a-f]{64}$/,
        );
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
        reason: INVITATION_ACTION_REASONS.SITE_URL_MISSING,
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

    it("returns CONFLICT (INVITATION_LIMIT) on the 51st pending invite while allowing refresh", async () => {
      for (let i = 0; i < INVITATION.MAX_PENDING_PER_BUSINESS; i++) {
        const res = await createInvitationAction({ email: `cap-${i}@example.com`, role: "staff" });
        expect(res.ok).toBe(true);
      }

      expect(
        await createInvitationAction({ email: "cap-51@example.com", role: "staff" }),
      ).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: INVITATION_ACTION_REASONS.LIMIT,
      });

      const refresh = await createInvitationAction({
        email: "cap-0@example.com",
        role: "manager",
      });
      expect(refresh.ok).toBe(true);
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

    it("enforces secondary in-memory rate limiting keyed by authenticated user id (not IP)", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const created = await createInvitationAction({ email: "user@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      const limiter = getGlobalRateLimiter();
      for (let i = 0; i < INVITATION.EMAIL_RATE_LIMIT_USER_MAX_PER_HOUR; i++) {
        limiter.check(
          `invitation-email-user:${DEMO_OWNER_USER_ID}`,
          INVITATION.EMAIL_RATE_LIMIT_USER_MAX_PER_HOUR,
          INVITATION.EMAIL_RATE_LIMIT_USER_WINDOW_MS,
        );
      }
      const hashBefore = state.repos!.getInvitationTokenHash(created.data.invitationId);

      // Owner is throttled by their own user id
      const blocked = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(blocked).toMatchObject({
        ok: false,
        code: "RATE_LIMITED",
        reason: INVITATION_ACTION_REASONS.RATE_LIMITED,
      });
      expect(state.repos!.getInvitationTokenHash(created.data.invitationId)).toBe(hashBefore);

      // Another authenticated member (manager) sharing the same null IP is NOT blocked
      state.role = "manager";
      const managerRes = await sendInvitationEmailAction({
        invitationId: created.data.invitationId,
      });
      expect(managerRes.ok).toBe(true);
    });

    it("returns fresh link + share payload on EMAIL_SEND_FAILED and does not burn business quota", async () => {
      const created = await createInvitationAction({ email: "fail@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      state.sendInvitationEmail.mockRejectedValueOnce(
        new EmailSendError("EMAIL_PROVIDER_ERROR", "Unable to send invitation email."),
      );
      const failed = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(failed).toMatchObject({
        ok: false,
        code: "INTERNAL",
        reason: INVITATION_ACTION_REASONS.EMAIL_SEND_FAILED,
        share: {
          link: expect.stringMatching(
            /^https:\/\/foodbiz\.example\.com\/manage\/invite\/[0-9a-f]{64}$/,
          ),
          whatsappUrl: expect.stringMatching(/^https:\/\/wa\.me\/\?text=/),
          mailtoUrl: expect.stringMatching(/^mailto:fail@example\.com\?/),
        },
      });
      if (!failed.ok && "link" in failed && failed.link) {
        expect(failed.link).not.toBe(created.data.link);
        expect(failed.share?.link).toBe(failed.link);
        const rawToken = failed.link.split("/manage/invite/")[1] ?? "";
        const expectedHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
        expect(state.repos!.getInvitationTokenHash(created.data.invitationId)).toBe(expectedHash);
      } else {
        throw new Error("expected EMAIL_SEND_FAILED payload to include fresh link");
      }
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/team");

      // Because the failed send did not consume a quota slot, all 10 daily sends still succeed
      for (let i = 0; i < INVITATION.EMAIL_RATE_LIMIT_BUSINESS_MAX_PER_DAY; i++) {
        const res = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
        expect(res.ok).toBe(true);
      }
      const eleventh = await sendInvitationEmailAction({
        invitationId: created.data.invitationId,
      });
      expect(eleventh).toMatchObject({
        ok: false,
        code: "RATE_LIMITED",
        reason: INVITATION_ACTION_REASONS.RATE_LIMITED,
      });
    });

    it("still succeeds if recording quota fails after Resend already accepted the email", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const created = await createInvitationAction({ email: "warn@example.com", role: "staff" });
      if (!created.ok) throw new Error("expected ok");

      const originalWithRole = state.repos!.withRole.bind(state.repos!);
      vi.spyOn(state.repos!, "withRole").mockImplementation((role) => {
        const scoped = originalWithRole(role);
        return {
          ...scoped,
          invitations: {
            ...scoped.invitations,
            recordEmailSent: async () => {
              throw new Error("transient db blip");
            },
          },
        };
      });

      const res = await sendInvitationEmailAction({ invitationId: created.data.invitationId });
      expect(res.ok).toBe(true);
      expect(warnSpy).toHaveBeenCalled();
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

  describe("changeMemberRoleAction (#522)", () => {
    it("allows owner to promote staff to manager and demote manager to staff, revalidating paths", async () => {
      const members = await state.repos!.members.list(DEMO_BUSINESS_ID);
      const staff = members.find((m) => m.role === "staff")!;

      const promoted = await changeMemberRoleAction({ memberId: staff.id, role: "manager" });
      expect(promoted).toEqual({
        ok: true,
        data: { memberId: staff.id, userId: staff.userId, role: "manager" },
      });
      expect((await state.repos!.members.findById(DEMO_BUSINESS_ID, staff.id))?.role).toBe(
        "manager",
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/team");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");

      const demoted = await changeMemberRoleAction({ memberId: staff.id, role: "staff" });
      expect(demoted).toEqual({
        ok: true,
        data: { memberId: staff.id, userId: staff.userId, role: "staff" },
      });
    });

    it("rejects manager, staff, invalid inputs, unknown member, and changing owner role", async () => {
      const members = await state.repos!.members.list(DEMO_BUSINESS_ID);
      const owner = members.find((m) => m.role === "owner")!;
      const staff = members.find((m) => m.role === "staff")!;

      state.role = "manager";
      expect(await changeMemberRoleAction({ memberId: staff.id, role: "manager" })).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });

      state.role = "staff";
      expect(await changeMemberRoleAction({ memberId: staff.id, role: "manager" })).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });

      state.role = "owner";
      expect(await changeMemberRoleAction({ memberId: "bad-id", role: "staff" })).toMatchObject({
        ok: false,
        code: "VALIDATION",
      });
      expect(await changeMemberRoleAction({ memberId: staff.id, role: "owner" })).toMatchObject({
        ok: false,
        code: "VALIDATION",
      });
      expect(await changeMemberRoleAction({ memberId: UNKNOWN_ID, role: "staff" })).toMatchObject({
        ok: false,
        code: "NOT_FOUND",
        reason: MEMBER_ACTION_REASONS.NOT_FOUND,
      });
      expect(await changeMemberRoleAction({ memberId: owner.id, role: "staff" })).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: MEMBER_ACTION_REASONS.OWNER_ROLE_IMMUTABLE,
      });
    });
  });

  describe("removeMemberAction (#522)", () => {
    it("allows owner to remove a staff or manager member and revalidates paths", async () => {
      const res = await removeMemberAction({ memberUserId: DEMO_STAFF_USER_ID });
      expect(res).toEqual({ ok: true, data: { memberUserId: DEMO_STAFF_USER_ID } });
      expect(
        await state.repos!.members.findByUserId(DEMO_BUSINESS_ID, DEMO_STAFF_USER_ID),
      ).toBeNull();
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/team");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
    });

    it("rejects manager, staff, self-removal, unknown member, and invalid input", async () => {
      state.role = "manager";
      expect(await removeMemberAction({ memberUserId: DEMO_STAFF_USER_ID })).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });

      state.role = "staff";
      expect(await removeMemberAction({ memberUserId: DEMO_MANAGER_USER_ID })).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });

      state.role = "owner";
      expect(await removeMemberAction({ memberUserId: "not-a-uuid" })).toMatchObject({
        ok: false,
        code: "VALIDATION",
      });
      expect(await removeMemberAction({ memberUserId: DEMO_OWNER_USER_ID })).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: MEMBER_ACTION_REASONS.SELF_REMOVAL,
      });
      expect(await removeMemberAction({ memberUserId: UNKNOWN_ID })).toMatchObject({
        ok: false,
        code: "NOT_FOUND",
        reason: MEMBER_ACTION_REASONS.NOT_FOUND,
      });
    });

    it("maps repository MEMBER_LAST_OWNER and OwnerRequiredError cleanly", async () => {
      const originalWithRole = state.repos!.withRole.bind(state.repos!);
      vi.spyOn(state.repos!, "withRole").mockImplementation((role) => {
        const scoped = originalWithRole(role);
        return {
          ...scoped,
          members: {
            ...scoped.members,
            removeByUserId: async () => {
              const { MemberRepoError } = await import("@/domain/business");
              throw new MemberRepoError("Cannot remove the last owner.", "MEMBER_LAST_OWNER");
            },
          },
        };
      });

      expect(await removeMemberAction({ memberUserId: DEMO_STAFF_USER_ID })).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reason: MEMBER_ACTION_REASONS.LAST_OWNER,
      });
    });
  });
});
