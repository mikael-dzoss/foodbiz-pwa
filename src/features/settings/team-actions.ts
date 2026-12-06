"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getServerEnv } from "@/config/env";
import { getSiteUrl, resolveAuthBaseUrl } from "@/config/site-url";
import { ManagerRequiredError, OwnerRequiredError } from "@/domain/auth";
import type { BusinessMemberRole } from "@/domain/business";
import type { SupportedLocale } from "@/domain/i18n/types";
import {
  buildInvitationLink,
  buildInvitationSharePayload,
  canInviteRole,
  createInvitationInputSchema,
  INVITATION,
  INVITATION_ACTION_REASONS,
  InvitationRepoError,
  reshareInvitationInputSchema,
  revokeInvitationInputSchema,
  sendInvitationEmailInputSchema,
  type BusinessInvitation,
  type InvitableMemberRole,
  type InvitationSharePayload,
} from "@/domain/invitations";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";
import { defineAction } from "@/lib/actions/define-action";
import { ActionError } from "@/lib/actions/types";
import { logAntiAbuseRejection } from "@/lib/anti-abuse-log";
import { EmailSendError, isInvitationEmailEnabled, sendInvitationEmail } from "@/lib/email/resend";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getRepositories } from "@/lib/repositories";
import { readClientIp } from "@/lib/request/client-ip";

export interface IssuedInvitationData {
  readonly invitationId: string;
  readonly email: string;
  readonly role: InvitableMemberRole;
  readonly expiresAt: string;
  /** Plain single-use link returned once (`<origin>/manage/invite/<token>`). */
  readonly link: string;
  readonly share: InvitationSharePayload;
}

export interface RevokedInvitationData {
  readonly invitationId: string;
}

function revalidateTeamPaths(): void {
  revalidatePath("/manage/settings/team");
  revalidatePath("/manage/settings");
}

function assertHttpOrigin(rawOrigin: string): string {
  try {
    const parsed = new URL(rawOrigin.trim());
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin !== "null") {
      return parsed.origin;
    }
  } catch {
    // Fall through to typed fail-closed error below.
  }
  throw new ActionError("INTERNAL", "Site URL is not configured for invitation links.", {
    reason: INVITATION_ACTION_REASONS.SITE_URL_UNAVAILABLE,
  });
}

async function resolveInvitationSiteOrigin(): Promise<string> {
  const env = getServerEnv();
  const configured = getSiteUrl();
  const siteUrl = configured && configured.origin !== "null" ? configured.origin : undefined;
  const needsOriginHeader =
    !siteUrl &&
    (env.VERCEL_ENV === "preview" ||
      (env.NODE_ENV !== "production" && env.VERCEL_ENV !== "production"));
  const requestOrigin = needsOriginHeader ? (await headers()).get("origin") : null;

  const baseUrl = resolveAuthBaseUrl({
    siteUrl,
    nodeEnv: env.NODE_ENV,
    vercelEnv: env.VERCEL_ENV,
    vercelUrl: env.VERCEL_URL,
    vercelBranchUrl: env.VERCEL_BRANCH_URL,
    requestOrigin,
  });

  if (!baseUrl) {
    throw new ActionError("INTERNAL", "Site URL is not configured for invitation links.", {
      reason: INVITATION_ACTION_REASONS.SITE_URL_UNAVAILABLE,
    });
  }

  return assertHttpOrigin(baseUrl);
}

function mapInvitationError(err: unknown): never {
  if (err instanceof OwnerRequiredError) {
    throw new ActionError("FORBIDDEN", "Only an owner can manage manager invitations.", {
      reason: INVITATION_ACTION_REASONS.OWNER_REQUIRED,
    });
  }
  if (err instanceof ManagerRequiredError) {
    throw new ActionError("FORBIDDEN", "Only a manager or owner can manage team invitations.", {
      reason: INVITATION_ACTION_REASONS.MANAGER_REQUIRED,
    });
  }
  if (err instanceof InvitationRepoError) {
    switch (err.code) {
      case "INVITATION_INVALID":
        throw new ActionError("VALIDATION", err.message, { reason: err.code });
      case "INVITATION_NOT_FOUND":
        throw new ActionError("NOT_FOUND", err.message, { reason: err.code });
      case "INVITATION_MEMBER_EXISTS":
      case "INVITATION_NOT_PENDING":
        throw new ActionError("CONFLICT", err.message, { reason: err.code });
      case "RATE_LIMITED":
        throw new ActionError("RATE_LIMITED", err.message, { reason: err.code });
      case "INTERNAL_ERROR":
        throw new ActionError("INTERNAL");
    }
  }
  throw err;
}

function assertPendingManageable(
  existing: BusinessInvitation | null,
  actorRole: BusinessMemberRole,
): asserts existing is BusinessInvitation {
  if (!existing) {
    throw new ActionError("NOT_FOUND", "Invitation not found.", {
      reason: INVITATION_ACTION_REASONS.NOT_FOUND,
    });
  }
  if (!canInviteRole(actorRole, existing.role)) {
    throw new ActionError("FORBIDDEN", "Only an owner can manage manager invitations.", {
      reason: INVITATION_ACTION_REASONS.OWNER_REQUIRED,
    });
  }
  if (existing.acceptedAt !== null || existing.revokedAt !== null) {
    throw new ActionError("CONFLICT", "This invitation is no longer pending.", {
      reason: INVITATION_ACTION_REASONS.NOT_PENDING,
    });
  }
}

async function resolveShareContext(
  businessId: string,
  requestedLocale?: SupportedLocale,
): Promise<{ readonly locale: SupportedLocale; readonly timeZone: string }> {
  const repos = getRepositories();
  const [locale, settings] = await Promise.all([
    requestedLocale ? Promise.resolve(requestedLocale) : getManagerLocale(),
    repos.business.getSettings(businessId),
  ]);
  return {
    locale,
    timeZone: settings?.timezone ?? DEFAULT_TIMEZONE,
  };
}

/**
 * Creates a new pending invitation (or refreshes an existing pending one for the same normalized
 * email) and returns the single-use share link and localized share payloads ONCE. Does NOT send an
 * email; email delivery is opt-in via `sendInvitationEmailAction`.
 */
export const createInvitationAction = defineAction(
  "createInvitation",
  { auth: "manager", input: createInvitationInputSchema },
  async ({ input, businessId, session }): Promise<IssuedInvitationData> => {
    if (!canInviteRole(session.user.role, input.role)) {
      throw new ActionError("FORBIDDEN", "Only an owner can invite a manager.", {
        reason: INVITATION_ACTION_REASONS.OWNER_REQUIRED,
      });
    }

    const siteOrigin = await resolveInvitationSiteOrigin();
    const repos = getRepositories();

    let created;
    try {
      created = await repos.invitations.create(businessId, {
        email: input.email,
        role: input.role,
      });
    } catch (err) {
      mapInvitationError(err);
    }

    const { locale, timeZone } = await resolveShareContext(businessId, input.locale);
    const link = buildInvitationLink(siteOrigin, created.token);
    const share = buildInvitationSharePayload({
      businessName: session.business.name,
      inviterName: session.user.name,
      email: input.email,
      role: input.role,
      link,
      expiresAt: created.expiresAt,
      locale,
      timeZone,
    });

    revalidateTeamPaths();
    return {
      invitationId: created.invitationId,
      email: input.email,
      role: input.role,
      expiresAt: created.expiresAt,
      link,
      share,
    };
  },
);

/**
 * Rotates a pending invitation's token (invalidating the prior link and resetting its 7-day
 * expiry) and returns fresh share payloads. Does not consume the email rate limit.
 */
export const reshareInvitationAction = defineAction(
  "reshareInvitation",
  { auth: "manager", input: reshareInvitationInputSchema },
  async ({ input, businessId, session }): Promise<IssuedInvitationData> => {
    const repos = getRepositories();
    const existing = await repos.invitations.findById(businessId, input.invitationId);
    assertPendingManageable(existing, session.user.role);

    const siteOrigin = await resolveInvitationSiteOrigin();

    let rotated;
    try {
      rotated = await repos.invitations.rotate(existing.id);
    } catch (err) {
      mapInvitationError(err);
    }

    const { locale, timeZone } = await resolveShareContext(businessId, input.locale);
    const link = buildInvitationLink(siteOrigin, rotated.token);
    const share = buildInvitationSharePayload({
      businessName: session.business.name,
      inviterName: session.user.name,
      email: existing.email,
      role: existing.role,
      link,
      expiresAt: rotated.expiresAt,
      locale,
      timeZone,
    });

    revalidateTeamPaths();
    return {
      invitationId: existing.id,
      email: existing.email,
      role: existing.role,
      expiresAt: rotated.expiresAt,
      link,
      share,
    };
  },
);

/**
 * Explicit opt-in action to email a pending invitation via Resend (EN/FR).
 * Rotates the token atomically with the per-business daily quota (10/24h in `rate_limit_attempts`)
 * so the emailed link is fresh and any rate-limit / missing-key refusal leaves prior links intact.
 */
export const sendInvitationEmailAction = defineAction(
  "sendInvitationEmail",
  { auth: "manager", input: sendInvitationEmailInputSchema },
  async ({ input, businessId, session }): Promise<IssuedInvitationData> => {
    if (!isInvitationEmailEnabled()) {
      throw new ActionError("CONFLICT", "Invitation email sending is not enabled.", {
        reason: INVITATION_ACTION_REASONS.EMAIL_DISABLED,
      });
    }

    const clientIp = await readClientIp();
    const ipAllowed = getGlobalRateLimiter().check(
      `invitation-email-ip:${clientIp ?? "unknown"}`,
      INVITATION.EMAIL_RATE_LIMIT_IP_MAX_PER_HOUR,
      INVITATION.EMAIL_RATE_LIMIT_IP_WINDOW_MS,
    ).allowed;
    if (!ipAllowed) {
      logAntiAbuseRejection({ reason: "invitation_email_rate_limit_ip", ip: clientIp });
      throw new ActionError(
        "RATE_LIMITED",
        "Too many invitation emails sent. Please try again later.",
        {
          reason: INVITATION_ACTION_REASONS.RATE_LIMITED,
        },
      );
    }

    const siteOrigin = await resolveInvitationSiteOrigin();
    const repos = getRepositories();
    const existing = await repos.invitations.findById(businessId, input.invitationId);
    assertPendingManageable(existing, session.user.role);

    let rotated;
    try {
      rotated = await repos.invitations.rotateForEmail(existing.id);
    } catch (err) {
      mapInvitationError(err);
    }

    if (rotated.businessId !== businessId) {
      throw new ActionError("NOT_FOUND", "Invitation not found.", {
        reason: INVITATION_ACTION_REASONS.NOT_FOUND,
      });
    }

    const { locale, timeZone } = await resolveShareContext(businessId, input.locale);
    const link = buildInvitationLink(siteOrigin, rotated.token);
    const shareInput = {
      businessName: session.business.name,
      inviterName: session.user.name,
      email: rotated.email,
      role: rotated.role,
      link,
      expiresAt: rotated.expiresAt,
      locale,
      timeZone,
    };

    try {
      await sendInvitationEmail(shareInput);
    } catch (err) {
      revalidateTeamPaths();
      if (err instanceof EmailSendError && err.code === "EMAIL_DISABLED") {
        throw new ActionError("CONFLICT", "Invitation email sending is not enabled.", {
          reason: INVITATION_ACTION_REASONS.EMAIL_DISABLED,
        });
      }
      throw new ActionError(
        "INTERNAL",
        "Unable to send the invitation email. You can still share the link directly.",
        { reason: INVITATION_ACTION_REASONS.EMAIL_SEND_FAILED },
      );
    }

    const share = buildInvitationSharePayload(shareInput);
    revalidateTeamPaths();
    return {
      invitationId: rotated.invitationId,
      email: rotated.email,
      role: rotated.role,
      expiresAt: rotated.expiresAt,
      link,
      share,
    };
  },
);

/** Revokes a pending invitation so its link can no longer be accepted. */
export const revokeInvitationAction = defineAction(
  "revokeInvitation",
  { auth: "manager", input: revokeInvitationInputSchema },
  async ({ input, businessId, session }): Promise<RevokedInvitationData> => {
    const repos = getRepositories();
    const existing = await repos.invitations.findById(businessId, input.invitationId);
    assertPendingManageable(existing, session.user.role);

    try {
      await repos.invitations.revoke(existing.id);
    } catch (err) {
      mapInvitationError(err);
    }

    revalidateTeamPaths();
    return { invitationId: existing.id };
  },
);
