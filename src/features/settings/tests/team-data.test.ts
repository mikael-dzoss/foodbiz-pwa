import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManagerRequiredError } from "@/domain/auth";
import type { BusinessMember } from "@/domain/business";
import type { BusinessInvitation } from "@/domain/invitations";
import { getTeamPageData, listPendingInvitations } from "../team-data";

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_USER_ID = "00000000-0000-4000-8000-000000000001";
const MANAGER_USER_ID = "00000000-0000-4000-8000-000000000002";
const STAFF_USER_ID = "00000000-0000-4000-8000-000000000003";

const mocks = vi.hoisted(() => ({
  requireManagerOrOwnerAction: vi.fn(),
  listMembers: vi.fn(),
  listPending: vi.fn(),
  isInvitationEmailEnabled: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  requireManagerOrOwnerAction: mocks.requireManagerOrOwnerAction,
}));
vi.mock("@/lib/repositories", () => ({
  getRepositories: () => ({
    members: { list: mocks.listMembers },
    invitations: { listPending: mocks.listPending },
  }),
}));
vi.mock("@/lib/email/resend", () => ({
  isInvitationEmailEnabled: mocks.isInvitationEmailEnabled,
}));

const sampleMembers: BusinessMember[] = [
  {
    id: "m-staff",
    businessId: BUSINESS_ID,
    userId: STAFF_USER_ID,
    role: "staff",
    displayName: "Sam",
    avatarPath: null,
    createdAt: "2026-08-01T08:00:00.000Z",
  },
  {
    id: "m-owner",
    businessId: BUSINESS_ID,
    userId: OWNER_USER_ID,
    role: "owner",
    displayName: "Marie",
    avatarPath: null,
    createdAt: "2026-08-03T08:00:00.000Z",
  },
  {
    id: "m-mgr",
    businessId: BUSINESS_ID,
    userId: MANAGER_USER_ID,
    role: "manager",
    displayName: "Paul",
    avatarPath: null,
    createdAt: "2026-08-02T08:00:00.000Z",
  },
];

const sampleInvitations: BusinessInvitation[] = [
  {
    id: "inv-1",
    businessId: BUSINESS_ID,
    email: "new@example.com",
    role: "staff",
    invitedBy: OWNER_USER_ID,
    lastSentBy: null,
    lastSentAt: null,
    createdAt: "2026-12-06T12:00:00.000Z",
    expiresAt: "2026-12-13T12:00:00.000Z",
    acceptedAt: null,
    acceptedBy: null,
    revokedAt: null,
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listMembers.mockResolvedValue([...sampleMembers]);
  mocks.listPending.mockResolvedValue([...sampleInvitations]);
  mocks.isInvitationEmailEnabled.mockReturnValue(true);
});

describe("team-data (#520)", () => {
  it("loads sorted members, pending invitations, email flag and full roles for an owner", async () => {
    mocks.requireManagerOrOwnerAction.mockResolvedValue({
      businessId: BUSINESS_ID,
      session: { user: { id: OWNER_USER_ID, role: "owner" } },
    });

    const data = await getTeamPageData();
    expect(data.businessId).toBe(BUSINESS_ID);
    expect(data.currentUserId).toBe(OWNER_USER_ID);
    expect(data.currentUserRole).toBe("owner");
    expect(data.canInviteRoles).toEqual(["manager", "staff"]);
    expect(data.emailEnabled).toBe(true);
    expect(data.members.map((m) => m.role)).toEqual(["owner", "manager", "staff"]);
    expect(data.pendingInvitations).toEqual(sampleInvitations);
    expect(mocks.listMembers).toHaveBeenCalledWith(BUSINESS_ID);
    expect(mocks.listPending).toHaveBeenCalledWith(BUSINESS_ID);
  });

  it("restricts canInviteRoles to staff only for a manager and surfaces emailEnabled=false", async () => {
    mocks.requireManagerOrOwnerAction.mockResolvedValue({
      businessId: BUSINESS_ID,
      session: { user: { id: MANAGER_USER_ID, role: "manager" } },
    });
    mocks.isInvitationEmailEnabled.mockReturnValue(false);

    const data = await getTeamPageData();
    expect(data.canInviteRoles).toEqual(["staff"]);
    expect(data.emailEnabled).toBe(false);
  });

  it("propagates ManagerRequiredError for staff on both loaders", async () => {
    mocks.requireManagerOrOwnerAction.mockRejectedValue(new ManagerRequiredError());
    await expect(getTeamPageData()).rejects.toBeInstanceOf(ManagerRequiredError);
    await expect(listPendingInvitations()).rejects.toBeInstanceOf(ManagerRequiredError);
  });

  it("lists pending invitations for the signed-in business", async () => {
    mocks.requireManagerOrOwnerAction.mockResolvedValue({
      businessId: BUSINESS_ID,
      session: { user: { id: OWNER_USER_ID, role: "owner", name: "Marie Dupont" } },
    });
    expect(await listPendingInvitations()).toEqual(sampleInvitations);
  });

  it("resolves currentUserName and safe memberAvatarUrls (#522)", async () => {
    vi.stubEnv("DATA_SOURCE", "supabase");
    const avatarPath = `${STAFF_USER_ID}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
    mocks.requireManagerOrOwnerAction.mockResolvedValue({
      businessId: BUSINESS_ID,
      session: { user: { id: OWNER_USER_ID, role: "owner", name: "Marie Dupont" } },
    });
    mocks.listMembers.mockResolvedValue([
      ...sampleMembers.slice(0, 2),
      { ...sampleMembers[0], avatarPath },
    ]);

    const data = await getTeamPageData();
    expect(data.currentUserName).toBe("Marie Dupont");
    expect(data.memberAvatarUrls["m-staff"]).toBe(`/manage/avatars/${avatarPath}`);
    expect(data.memberAvatarUrls["m-owner"]).toBeNull();
    vi.unstubAllEnvs();
  });
});
