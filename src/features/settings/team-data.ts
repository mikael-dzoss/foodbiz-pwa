import "server-only";

import type { BusinessMember, BusinessMemberRole } from "@/domain/business";
import type { BusinessInvitation, InvitableMemberRole } from "@/domain/invitations";
import { requireManagerOrOwnerAction } from "@/features/auth";
import { isInvitationEmailEnabled } from "@/lib/email/resend";
import { getRepositories } from "@/lib/repositories";

const ROLE_ORDER: Record<BusinessMemberRole, number> = {
  owner: 0,
  manager: 1,
  staff: 2,
};

export interface TeamPageData {
  readonly currentUserId: string;
  readonly currentUserRole: BusinessMemberRole;
  readonly canInviteRoles: readonly InvitableMemberRole[];
  readonly emailEnabled: boolean;
  readonly members: BusinessMember[];
  readonly pendingInvitations: BusinessInvitation[];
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

  return {
    currentUserId: session.user.id,
    currentUserRole: session.user.role,
    canInviteRoles: session.user.role === "owner" ? ["manager", "staff"] : ["staff"],
    emailEnabled: isInvitationEmailEnabled(),
    members: sortedMembers,
    pendingInvitations,
  };
}

/** Pending (unaccepted, unrevoked) invitations for the signed-in manager/owner's business. */
export async function listPendingInvitations(): Promise<BusinessInvitation[]> {
  const { businessId } = await requireManagerOrOwnerAction();
  return getRepositories().invitations.listPending(businessId);
}
