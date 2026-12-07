import "server-only";

import { getServerEnv } from "@/config/env";
import {
  getMemberAvatarUrl,
  type BusinessMember,
  type BusinessMemberRole,
} from "@/domain/business";
import type { BusinessInvitation, InvitableMemberRole } from "@/domain/invitations";
import { requireManagerOrOwnerAction } from "@/features/auth";
import { isInvitationEmailEnabled } from "@/lib/email/resend";
import { getRepositories } from "@/lib/repositories";
import { getMockManagerAvatarPreview } from "@/lib/repositories/mock";

const ROLE_ORDER: Record<BusinessMemberRole, number> = {
  owner: 0,
  manager: 1,
  staff: 2,
};

export interface TeamPageData {
  readonly businessId: string;
  readonly currentUserId: string;
  readonly currentUserName: string;
  readonly currentUserRole: BusinessMemberRole;
  readonly canInviteRoles: readonly InvitableMemberRole[];
  readonly emailEnabled: boolean;
  readonly members: BusinessMember[];
  readonly memberAvatarUrls: Readonly<Record<string, string | null>>;
  readonly pendingInvitations: BusinessInvitation[];
}

function resolveMemberAvatarUrl(member: BusinessMember, isMockSource: boolean): string | null {
  const url = getMemberAvatarUrl(member.avatarPath, member.userId);
  if (!url) return null;
  if (isMockSource && !getMockManagerAvatarPreview(member.avatarPath!)) {
    return null;
  }
  return url;
}

/**
 * Loads the business's team members and pending invitations for Settings > Team (#520, #522).
 * Restricted to `manager` and `owner` (staff receives `ManagerRequiredError`).
 */
export async function getTeamPageData(): Promise<TeamPageData> {
  const { businessId, session } = await requireManagerOrOwnerAction();
  const repos = getRepositories();
  const [members, pendingInvitations] = await Promise.all([
    repos.members.list(businessId),
    repos.invitations.listPending(businessId),
  ]);

  const sortedMembers = members.toSorted(
    (a, b) =>
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );

  const isMockSource = getServerEnv().DATA_SOURCE === "mock";
  const memberAvatarUrls: Record<string, string | null> = {};
  for (const member of sortedMembers) {
    memberAvatarUrls[member.id] = resolveMemberAvatarUrl(member, isMockSource);
  }

  return {
    businessId,
    currentUserId: session.user.id,
    currentUserName: session.user.name ?? "",
    currentUserRole: session.user.role,
    canInviteRoles: session.user.role === "owner" ? ["manager", "staff"] : ["staff"],
    emailEnabled: isInvitationEmailEnabled(),
    members: sortedMembers,
    memberAvatarUrls,
    pendingInvitations,
  };
}

/** Pending (unaccepted, unrevoked) invitations for the signed-in manager/owner's business. */
export async function listPendingInvitations(): Promise<BusinessInvitation[]> {
  const { businessId } = await requireManagerOrOwnerAction();
  return getRepositories().invitations.listPending(businessId);
}
