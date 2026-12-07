"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getServerEnv } from "@/config/env";
import { getSiteUrl, resolveAuthBaseUrl } from "@/config/site-url";
import { ManagerRequiredError, OwnerRequiredError } from "@/domain/auth";
import {
  changeMemberRoleInputSchema,
  MEMBER_ACTION_REASONS,
  MemberRepoError,
  removeMemberInputSchema,
  type BusinessMemberRole,
  type ManageableMemberRole,
} from "@/domain/business";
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
import { ActionError, type ActionFailure } from "@/lib/actions/types";
import { hashIdentifier, logAntiAbuseRejection } from "@/lib/anti-abuse-log";
import { EmailSendError, isInvitationEmailEnabled, sendInvitationEmail } from "@/lib/email/resend";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { logEvent } from "@/lib/log";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getRepositories } from "@/lib/repositories";

export interface IssuedInvitationData {
  readonly invitationId: string;
  readonly email: string;
  readonly role: InvitableMemberRole;
  readonly expiresAt: string;
  /** Plain single-use link returned once (`<origin>/manage/invite/<token>`). */
  readonly link: string;
  readonly share: InvitationSharePayload;
}

/**
 * Failure returned when the invitation token was already rotated for emailing (invalidating the
 * prior link) before email delivery failed, so the UI (#522) can offer the fresh share payload.
 */
export interface InvitationEmailSendFailure extends ActionFailure {
  readonly code: "INTERNAL" | "CONFLICT";
  readonly reason: "EMAIL_SEND_FAILED" | "EMAIL_DISABLED";
  readonly link: string;
  readonly expiresAt: string;
  readonly share: InvitationSharePayload;
}

export type SendInvitationEmailResult =
  | { readonly ok: true; readonly data: IssuedInvitationData }
  | InvitationEmailSendFailure
  | ActionFailure;

export interface RevokedInvitationData {
  readonly invitationId: string;
}

export interface ChangedMemberRoleData {
  readonly memberId: string;
  readonly userId: string;
  readonly role: ManageableMemberRole;
}

export interface RemovedMemberData {
  readonly memberUserId: string;
}

function revalidateTeamPaths(): void {
  revalidatePath("/manage/settings/team");
  revalidatePath("/manage/settings");
}

function siteUrlMissingError(): ActionError {
  return new ActionError("INTERNAL", "Site URL is not configured for invitation links.", {
    reason: INVITATION_ACTION_REASONS.SITE_URL_MISSING,
  });
}

function parseHttpOrigin(rawOrigin: string | null | undefined): string | null {
  if (!rawOrigin?.trim()) return null;
  try {
    const parsed = new URL(rawOrigin.trim());
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin !== "null") {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

function parseTrustedLoopbackOrigin(rawOrigin: string | null): string | null {
  const origin = parseHttpOrigin(rawOrigin);
  if (!origin) return null;
  const { hostname } = new URL(origin);
  return hostname === "localhost" || hostname === "127.0.0.1" ? origin : null;
}

/**
 * Resolves a trusted base origin for invitation links without trusting arbitrary request headers:
 *   1. `NEXT_PUBLIC_SITE_URL` when configured;
 *   2. Vercel preview (`VERCEL_ENV === "preview"`): validated against `VERCEL_URL` /
 *      `VERCEL_BRANCH_URL` via `resolveAuthBaseUrl`;
 *   3. Local development (`(APP_ENV ?? NODE_ENV) === "development"` and not production): the
 *      request `Origin` header ONLY when its hostname is `localhost` or `127.0.0.1`;
 *   4. Otherwise fails closed with `SITE_URL_MISSING`.
 */
async function resolveInvitationSiteOrigin(): Promise<string> {
  const configured = getSiteUrl();
  const configuredOrigin = parseHttpOrigin(configured?.origin);
  if (configuredOrigin) {
    return configuredOrigin;
  }

  const env = getServerEnv();
  if (env.VERCEL_ENV === "preview") {
    const requestOrigin = (await headers()).get("origin");
    const previewBase = resolveAuthBaseUrl({
      nodeEnv: env.NODE_ENV,
      vercelEnv: env.VERCEL_ENV,
      vercelUrl: env.VERCEL_URL,
      vercelBranchUrl: env.VERCEL_BRANCH_URL,
      requestOrigin,
    });
    const safePreview = parseHttpOrigin(previewBase);
    if (!safePreview) throw siteUrlMissingError();
    return safePreview;
  }

  const isDevelopment =
    (env.APP_ENV ?? env.NODE_ENV) === "development" &&
    env.NODE_ENV !== "production" &&
    env.VERCEL_ENV !== "production";

  if (isDevelopment) {
    const requestOrigin = (await headers()).get("origin");
    const loopbackOrigin = parseTrustedLoopbackOrigin(requestOrigin);
    if (loopbackOrigin) return loopbackOrigin;
  }

  throw siteUrlMissingError();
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
      case "INVITATION_LIMIT":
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
 * Creates a new pending invitation (up to 50 pending per business) or refreshes an existing
 * pending one for the same normalized email (not counted against the cap), returning the
 * single-use share link and localized share payloads ONCE. Does NOT send an email; email delivery
 * is opt-in via `sendInvitationEmailAction`.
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

type EmailDispatchOutcome =
  | { readonly emailSent: true; readonly issued: IssuedInvitationData }
  | {
      readonly emailSent: false;
      readonly reason: "EMAIL_SEND_FAILED" | "EMAIL_DISABLED";
      readonly issued: IssuedInvitationData;
    };

const runSendInvitationEmail = defineAction(
  "sendInvitationEmail",
  { auth: "manager", input: sendInvitationEmailInputSchema },
  async ({ input, businessId, session }): Promise<EmailDispatchOutcome> => {
    if (!isInvitationEmailEnabled()) {
      throw new ActionError("CONFLICT", "Invitation email sending is not enabled.", {
        reason: INVITATION_ACTION_REASONS.EMAIL_DISABLED,
      });
    }

    // Secondary in-memory burst guard keyed by authenticated user id (never an IP fallback).
    const userAllowed = getGlobalRateLimiter().check(
      `invitation-email-user:${session.user.id}`,
      INVITATION.EMAIL_RATE_LIMIT_USER_MAX_PER_HOUR,
      INVITATION.EMAIL_RATE_LIMIT_USER_WINDOW_MS,
    ).allowed;
    if (!userAllowed) {
      logAntiAbuseRejection({
        reason: "invitation_email_rate_limit_user",
        details: { userIdHash: hashIdentifier(session.user.id) },
      });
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

    // Checks the 10/business/24h quota BEFORE rotating so rate-limited calls leave the prior link
    // valid, and defers recording the quota row until Resend succeeds (so failed deliveries never
    // consume quota and no decrement/refund RPC is exposed via PostgREST). Concurrent requests at
    // 9/10 across separate instances can overshoot by at most the in-flight send count (bounded by
    // the row FOR UPDATE lock, per-user limiter above, and 8s Resend timeout).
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
    const share = buildInvitationSharePayload(shareInput);
    const issued: IssuedInvitationData = {
      invitationId: rotated.invitationId,
      email: rotated.email,
      role: rotated.role,
      expiresAt: rotated.expiresAt,
      link,
      share,
    };

    try {
      await sendInvitationEmail(shareInput);
    } catch (err) {
      // Token was already rotated (old link is dead); do NOT record quota and return the fresh
      // link/share payload so the manager can share it manually.
      revalidateTeamPaths();
      const reason =
        err instanceof EmailSendError && err.code === "EMAIL_DISABLED"
          ? INVITATION_ACTION_REASONS.EMAIL_DISABLED
          : INVITATION_ACTION_REASONS.EMAIL_SEND_FAILED;
      return { emailSent: false, reason, issued };
    }

    try {
      await repos.invitations.recordEmailSent(businessId);
    } catch (err) {
      // Resend already accepted the email: log without PII and return success so the caller does
      // not retry and send a duplicate email.
      logEvent("warn", "invitation_email_quota_record_failed", {
        errorName: err instanceof Error ? err.name : typeof err,
      });
    }

    revalidateTeamPaths();
    return { emailSent: true, issued };
  },
);

/**
 * Explicit opt-in action to email a pending invitation via Resend (EN/FR).
 * If delivery fails after rotating the token, returns a failure result with `EMAIL_SEND_FAILED`
 * plus the fresh `link`, `expiresAt`, and `share` payload without consuming business email quota.
 */
export async function sendInvitationEmailAction(
  rawInput?: unknown,
): Promise<SendInvitationEmailResult> {
  const result = await runSendInvitationEmail(rawInput);
  if (!result.ok) return result;
  if (!result.data.emailSent) {
    const { issued, reason } = result.data;
    return {
      ok: false,
      code: reason === INVITATION_ACTION_REASONS.EMAIL_DISABLED ? "CONFLICT" : "INTERNAL",
      reason,
      message:
        reason === INVITATION_ACTION_REASONS.EMAIL_DISABLED
          ? "Invitation email sending is not enabled."
          : "Unable to send the invitation email. You can still share the link directly.",
      link: issued.link,
      expiresAt: issued.expiresAt,
      share: issued.share,
    };
  }
  return { ok: true, data: result.data.issued };
}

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

function mapMemberError(err: unknown): never {
  if (err instanceof OwnerRequiredError) {
    throw new ActionError("FORBIDDEN", "Only an owner can manage team members.", {
      reason: MEMBER_ACTION_REASONS.OWNER_REQUIRED,
    });
  }
  if (err instanceof MemberRepoError) {
    switch (err.code) {
      case "MEMBER_INVALID":
        throw new ActionError("VALIDATION", err.message, { reason: err.code });
      case "MEMBER_NOT_FOUND":
        throw new ActionError("NOT_FOUND", err.message, { reason: err.code });
      case "MEMBER_SELF_REMOVAL":
      case "MEMBER_LAST_OWNER":
      case "OWNER_ROLE_IMMUTABLE":
        throw new ActionError("CONFLICT", err.message, { reason: err.code });
      case "INTERNAL_ERROR":
        throw new ActionError("INTERNAL");
    }
  }
  throw err;
}

/** Changes a non-owner team member's role between `manager` and `staff` (`owner`-only, #522). */
export const changeMemberRoleAction = defineAction(
  "changeMemberRole",
  { auth: "owner", input: changeMemberRoleInputSchema },
  async ({ input, businessId, session }): Promise<ChangedMemberRoleData> => {
    const repos = getRepositories();
    const existing = await repos.members.findById(businessId, input.memberId);
    if (!existing) {
      throw new ActionError("NOT_FOUND", "Team member not found.", {
        reason: MEMBER_ACTION_REASONS.NOT_FOUND,
      });
    }
    if (existing.role === "owner" || existing.userId === session.user.id) {
      throw new ActionError("CONFLICT", "The owner role cannot be changed.", {
        reason: MEMBER_ACTION_REASONS.OWNER_ROLE_IMMUTABLE,
      });
    }

    let updated;
    try {
      updated = await repos.members.updateRole(businessId, input.memberId, input.role);
    } catch (err) {
      mapMemberError(err);
    }

    if (updated.role === "owner") {
      throw new ActionError("CONFLICT", "The owner role cannot be changed.", {
        reason: MEMBER_ACTION_REASONS.OWNER_ROLE_IMMUTABLE,
      });
    }

    revalidateTeamPaths();
    return {
      memberId: updated.id,
      userId: updated.userId,
      role: updated.role,
    };
  },
);

/** Removes a non-owner team member from the business via `remove_business_member` (`owner`-only, #522). */
export const removeMemberAction = defineAction(
  "removeMember",
  { auth: "owner", input: removeMemberInputSchema },
  async ({ input, businessId, session }): Promise<RemovedMemberData> => {
    if (input.memberUserId === session.user.id) {
      throw new ActionError("CONFLICT", "You cannot remove yourself from the business.", {
        reason: MEMBER_ACTION_REASONS.SELF_REMOVAL,
      });
    }

    const repos = getRepositories();
    try {
      await repos.members.removeByUserId(businessId, input.memberUserId);
    } catch (err) {
      mapMemberError(err);
    }

    revalidateTeamPaths();
    return { memberUserId: input.memberUserId };
  },
);
