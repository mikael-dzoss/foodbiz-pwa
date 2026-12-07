import { describe, expect, it } from "vitest";
import {
  buildInvitationLink,
  buildInvitationMailtoUrl,
  buildInvitationShareMessage,
  buildInvitationSharePayload,
  buildInvitationShareSubject,
  buildInvitationWhatsAppUrl,
  businessInvitationSchema,
  canInviteRole,
  createInvitationInputSchema,
  getInvitationStatus,
  INVITABLE_MEMBER_ROLES,
  invitableMemberRoleSchema,
  INVITATION,
  INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS,
  INVITE_TOKEN_COOKIE_NAME,
  invitationEmailSchema,
  invitationPreviewSchema,
  InvitationRepoError,
  invitationTokenSchema,
  isPublicInvitePath,
  mapAcceptInvitationErrorCode,
  normalizeInvitationEmail,
  revokeInvitationInputSchema,
  sendInvitationEmailInputSchema,
} from "../invitations";

const VALID_TOKEN = "a".repeat(64);
const VALID_UUID = "11111111-1111-4111-8111-111111111111";
const OTHER_UUID = "22222222-2222-4222-8222-222222222222";
const EXPIRES_AT = "2026-12-13T18:00:00.000Z";

describe("domain/invitations (#520)", () => {
  describe("constants and roles", () => {
    it("exposes expected invitation limits matching migration 050", () => {
      expect(INVITABLE_MEMBER_ROLES).toEqual(["manager", "staff"]);
      expect(INVITATION.TTL_DAYS).toBe(7);
      expect(INVITATION.TOKEN_BYTES).toBe(32);
      expect(INVITATION.TOKEN_HEX_LENGTH).toBe(64);
      expect(INVITATION.MAX_PENDING_PER_BUSINESS).toBe(50);
      expect(INVITATION.EMAIL_RATE_LIMIT_BUSINESS_MAX_PER_DAY).toBe(10);
      expect(INVITATION.EMAIL_RATE_LIMIT_USER_MAX_PER_HOUR).toBe(20);
      expect(INVITATION.LOOKUP_RATE_LIMIT_IP_MAX_REQUESTS).toBe(20);
      expect(INVITATION.LOOKUP_RATE_LIMIT_IP_WINDOW_MS).toBe(15 * 60 * 1000);
      expect(INVITATION.INVITE_PATH_PREFIX).toBe("/manage/invite/");
      expect(INVITATION.ACCEPT_PATH).toBe("/manage/invite/accept");
      expect(INVITATION.SIGNUP_RATE_LIMIT_WINDOW_MS).toBe(15 * 60 * 1000);
      expect(INVITATION.SIGNUP_RATE_LIMIT_IP_MAX_REQUESTS).toBe(10);
      expect(INVITATION.SIGNUP_RATE_LIMIT_TOKEN_MAX_REQUESTS).toBe(5);
      expect(INVITATION.VERIFY_RATE_LIMIT_IP_MAX_REQUESTS).toBe(10);
      expect(INVITATION.VERIFY_RATE_LIMIT_TOKEN_MAX_REQUESTS).toBe(5);
      expect(INVITATION.RESEND_RATE_LIMIT_IP_MAX_REQUESTS).toBe(5);
      expect(INVITATION.RESEND_RATE_LIMIT_TOKEN_MAX_REQUESTS).toBe(3);
      expect(INVITE_TOKEN_COOKIE_NAME).toBe("foodbiz_invite_token");
      expect(INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS).toBe(30 * 60);
    });

    it("recognizes only /manage/invite/accept and /manage/invite/<64-hex> as public invite paths", () => {
      expect(isPublicInvitePath("/manage/invite/accept")).toBe(true);
      expect(isPublicInvitePath(`/manage/invite/${VALID_TOKEN}`)).toBe(true);
      expect(isPublicInvitePath("/manage/invite/")).toBe(false);
      expect(isPublicInvitePath("/manage/invite")).toBe(false);
      expect(isPublicInvitePath("/manage/invite/accept/extra")).toBe(false);
      expect(isPublicInvitePath("/manage/invite/short")).toBe(false);
      expect(isPublicInvitePath(`/manage/invite/${"A".repeat(64)}`)).toBe(false);
      expect(isPublicInvitePath(`/manage/invite/${VALID_TOKEN}/extra`)).toBe(false);
    });

    it("allows only manager and staff roles, never owner", () => {
      expect(invitableMemberRoleSchema.parse("manager")).toBe("manager");
      expect(invitableMemberRoleSchema.parse("staff")).toBe("staff");
      expect(invitableMemberRoleSchema.safeParse("owner").success).toBe(false);
      expect(invitableMemberRoleSchema.safeParse("admin").success).toBe(false);
    });

    it("enforces role hierarchy via canInviteRole", () => {
      expect(canInviteRole("owner", "manager")).toBe(true);
      expect(canInviteRole("owner", "staff")).toBe(true);
      expect(canInviteRole("manager", "staff")).toBe(true);
      expect(canInviteRole("manager", "manager")).toBe(false);
      expect(canInviteRole("staff", "staff")).toBe(false);
      expect(canInviteRole("staff", "manager")).toBe(false);
    });
  });

  describe("schemas and normalization", () => {
    it("normalizes email addresses to trimmed lowercase and rejects invalid inputs", () => {
      expect(invitationEmailSchema.parse("  Alice+Team@Example.COM  ")).toBe(
        "alice+team@example.com",
      );
      expect(normalizeInvitationEmail("  Bob@Shop.FR ")).toBe("bob@shop.fr");

      expect(invitationEmailSchema.safeParse("not-an-email").success).toBe(false);
      expect(invitationEmailSchema.safeParse("a<b>@example.com").success).toBe(false);
      expect(invitationEmailSchema.safeParse('a"b@example.com').success).toBe(false);
      expect(invitationEmailSchema.safeParse("a,b@example.com").success).toBe(false);
      expect(invitationEmailSchema.safeParse("a;b@example.com").success).toBe(false);
      expect(invitationEmailSchema.safeParse("a b@example.com").success).toBe(false);
      expect(invitationEmailSchema.safeParse("alice\r\n@example.com").success).toBe(false);
      expect(invitationEmailSchema.safeParse("alice\u0000@example.com").success).toBe(false);
      expect(invitationEmailSchema.safeParse(`${"a".repeat(245)}@example.com`).success).toBe(false);
    });

    it("accepts only 64-char lowercase hex tokens (32 bytes)", () => {
      expect(invitationTokenSchema.parse(VALID_TOKEN)).toBe(VALID_TOKEN);
      expect(invitationTokenSchema.safeParse("A".repeat(64)).success).toBe(false);
      expect(invitationTokenSchema.safeParse("a".repeat(63)).success).toBe(false);
      expect(invitationTokenSchema.safeParse("g".repeat(64)).success).toBe(false);
    });

    it("parses BusinessInvitation rows without tokenHash and rejects owner role", () => {
      const parsed = businessInvitationSchema.parse({
        id: VALID_UUID,
        businessId: OTHER_UUID,
        email: "Chef@Example.com",
        role: "staff",
        invitedBy: OTHER_UUID,
        lastSentBy: VALID_UUID,
        lastSentAt: "2026-12-07T10:00:00.000Z",
        createdAt: "2026-12-06T18:00:00.000Z",
        expiresAt: EXPIRES_AT,
        acceptedAt: null,
        acceptedBy: null,
        revokedAt: null,
      });
      expect(parsed.email).toBe("chef@example.com");
      expect(parsed.invitedBy).toBe(OTHER_UUID);
      expect(parsed.lastSentBy).toBe(VALID_UUID);
      expect(parsed.lastSentAt).toBe("2026-12-07T10:00:00.000Z");
      expect("tokenHash" in parsed).toBe(false);

      expect(
        businessInvitationSchema.safeParse({
          ...parsed,
          role: "owner",
        }).success,
      ).toBe(false);
    });

    it("parses action input schemas", () => {
      expect(
        createInvitationInputSchema.parse({ email: " NEW@Shop.FR ", role: "manager" }),
      ).toEqual({
        email: "new@shop.fr",
        role: "manager",
      });
      expect(
        sendInvitationEmailInputSchema.parse({ invitationId: VALID_UUID, locale: "fr" }),
      ).toEqual({
        invitationId: VALID_UUID,
        locale: "fr",
      });
      expect(revokeInvitationInputSchema.safeParse({ invitationId: "bad-id" }).success).toBe(false);
    });
  });

  describe("getInvitationStatus", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");

    it("distinguishes pending, expired, accepted and revoked states", () => {
      expect(
        getInvitationStatus(
          { acceptedAt: null, revokedAt: null, expiresAt: "2026-12-13T12:00:00.000Z" },
          now,
        ),
      ).toBe("pending");
      expect(
        getInvitationStatus(
          { acceptedAt: null, revokedAt: null, expiresAt: "2026-12-10T12:00:00.000Z" },
          now,
        ),
      ).toBe("expired");
      expect(
        getInvitationStatus(
          {
            acceptedAt: "2026-12-09T12:00:00.000Z",
            revokedAt: null,
            expiresAt: "2026-12-08T12:00:00.000Z",
          },
          now,
        ),
      ).toBe("accepted");
      expect(
        getInvitationStatus(
          {
            acceptedAt: null,
            revokedAt: "2026-12-09T12:00:00.000Z",
            expiresAt: "2026-12-13T12:00:00.000Z",
          },
          now,
        ),
      ).toBe("revoked");
    });
  });

  describe("share payload builders", () => {
    it("builds <origin>/manage/invite/<token> and rejects unsafe origins or tokens", () => {
      expect(buildInvitationLink("https://shop.example.com///", VALID_TOKEN)).toBe(
        `https://shop.example.com/manage/invite/${VALID_TOKEN}`,
      );
      expect(buildInvitationLink("http://localhost:3000/extra?x=1", VALID_TOKEN)).toBe(
        `http://localhost:3000/manage/invite/${VALID_TOKEN}`,
      );
      expect(() => buildInvitationLink("javascript:alert(1)", VALID_TOKEN)).toThrow();
      expect(() => buildInvitationLink("not-a-url", VALID_TOKEN)).toThrow();
      expect(() => buildInvitationLink("https://shop.example.com", "short")).toThrow();
    });

    it("strips control characters from invitation subjects in EN and FR", () => {
      expect(buildInvitationShareSubject("Chez\r\nMarie", "en")).toBe(
        "You're invited to join Chez Marie on FoodBiz",
      );
      expect(buildInvitationShareSubject("Chez\tMarie", "fr")).toBe(
        "Vous êtes invité(e) à rejoindre Chez Marie sur FoodBiz",
      );
    });

    it("builds localized EN and FR messages naming the sign-in address, role, expiry and link", () => {
      const link = buildInvitationLink("https://shop.example.com", VALID_TOKEN);

      const enMessage = buildInvitationShareMessage({
        businessName: "Les Saveurs",
        inviterName: "Marie Dupont",
        email: "Alice@Example.COM",
        role: "manager",
        link,
        expiresAt: EXPIRES_AT,
        locale: "en",
        timeZone: "Europe/Paris",
      });
      expect(enMessage).toContain("Marie Dupont");
      expect(enMessage).toContain("Les Saveurs");
      expect(enMessage).toContain("manager");
      expect(enMessage).toContain("alice@example.com");
      expect(enMessage).toContain("13 December 2026");
      expect(enMessage).toContain(link);

      const frMessage = buildInvitationShareMessage({
        businessName: "Les Saveurs",
        email: "bob@example.fr",
        role: "staff",
        link,
        expiresAt: EXPIRES_AT,
        locale: "fr",
        timeZone: "Europe/Paris",
      });
      expect(frMessage).toContain("Les Saveurs");
      expect(frMessage).toContain("membre du personnel");
      expect(frMessage).toContain("bob@example.fr");
      expect(frMessage).toContain("13 décembre 2026");
      expect(frMessage).toContain(link);
    });

    it("builds a WhatsApp wa.me/?text= URL and RFC 6068 mailto: URL", () => {
      const msg = "Hello\nJoin here: https://shop.example.com/manage/invite/abc";
      const wa = buildInvitationWhatsAppUrl(msg);
      expect(wa).toBe(`https://wa.me/?text=${encodeURIComponent(msg)}`);

      const mailto = buildInvitationMailtoUrl("Alice+Team@Example.com", "Invite & more", msg);
      expect(mailto.startsWith("mailto:alice+team@example.com?")).toBe(true);
      expect(mailto).toContain(`subject=${encodeURIComponent("Invite & more")}`);
      expect(mailto).toContain(`body=${encodeURIComponent(msg)}`);
    });

    it("assembles the complete share payload consistently", () => {
      const link = buildInvitationLink("https://shop.example.com", VALID_TOKEN);
      const payload = buildInvitationSharePayload({
        businessName: "Bakery",
        email: "staff@bakery.fr",
        role: "staff",
        link,
        expiresAt: EXPIRES_AT,
        locale: "en",
        timeZone: "UTC",
      });
      expect(payload.link).toBe(link);
      expect(payload.subject).toContain("Bakery");
      expect(payload.message).toContain("staff@bakery.fr");
      expect(payload.message).toContain("staff member");
      expect(payload.whatsappUrl).toBe(
        `https://wa.me/?text=${encodeURIComponent(payload.message)}`,
      );
      expect(payload.mailtoUrl).toBe(
        `mailto:staff@bakery.fr?subject=${encodeURIComponent(payload.subject)}&body=${encodeURIComponent(payload.message)}`,
      );
    });
  });

  describe("InvitationRepoError", () => {
    it("sets name, message and default/explicit error codes", () => {
      const err = new InvitationRepoError("Already a member", "INVITATION_MEMBER_EXISTS");
      expect(err).toBeInstanceOf(Error);
      expect(err.name).toBe("InvitationRepoError");
      expect(err.code).toBe("INVITATION_MEMBER_EXISTS");
      expect(err.message).toBe("Already a member");

      const fallback = new InvitationRepoError("Failed");
      expect(fallback.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("mapAcceptInvitationErrorCode (#521)", () => {
    it.each([
      [{ code: "22023", message: "INVITATION_INVALID: bad token" }, "invitation_invalid"],
      [
        { code: "P0007", message: "INVITATION_INVALID: invitation is not valid" },
        "invitation_invalid",
      ],
      [
        { code: "P0007", message: "INVITATION_EXPIRED: invitation has expired" },
        "invitation_expired",
      ],
      [
        {
          code: "P0007",
          message: "INVITATION_EMAIL_MISMATCH: alice@example.com != bob@example.com",
        },
        "invitation_email_mismatch",
      ],
      [
        { code: "P0007", message: "INVITATION_ALREADY_MEMBER: user belongs elsewhere" },
        "invitation_already_member",
      ],
      [{ code: "22023", message: "invalid input syntax" }, "invitation_invalid"],
      [
        { code: "42501", message: "AUTHENTICATION_REQUIRED: authentication required" },
        "auth_failed",
      ],
      [{ code: "XX000", message: "unexpected internal postgres detail" }, "auth_failed"],
    ] as const)("maps %o to %s", (err, expected) => {
      expect(mapAcceptInvitationErrorCode(err)).toBe(expected);
    });
  });

  describe("invitationPreviewSchema (#523)", () => {
    it("parses valid preview metadata and rejects owner role or blank businessName", () => {
      const parsed = invitationPreviewSchema.parse({
        email: "  New.Member@Example.COM ",
        role: "staff",
        businessName: "  Les Saveurs du Continent  ",
        expiresAt: EXPIRES_AT,
      });
      expect(parsed).toEqual({
        email: "new.member@example.com",
        role: "staff",
        businessName: "Les Saveurs du Continent",
        expiresAt: EXPIRES_AT,
      });

      expect(
        invitationPreviewSchema.safeParse({
          email: "owner@example.com",
          role: "owner",
          businessName: "Shop",
          expiresAt: EXPIRES_AT,
        }).success,
      ).toBe(false);
      expect(
        invitationPreviewSchema.safeParse({
          email: "staff@example.com",
          role: "staff",
          businessName: "   ",
          expiresAt: EXPIRES_AT,
        }).success,
      ).toBe(false);
    });
  });
});
