import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import type { BusinessMember } from "@/domain/business";
import { getDictionary, type SupportedLocale } from "@/domain/i18n";
import type { BusinessInvitation } from "@/domain/invitations";
import { ManagerLocaleProvider } from "@/components/i18n";
import { BusinessTimeZoneProvider } from "@/components/time/business-timezone";
import { ToastProvider } from "@/components/ui";
import { TeamSettings } from "../components/team-settings";
import type { TeamPageData } from "../team-data";
import {
  changeMemberRoleAction,
  createInvitationAction,
  removeMemberAction,
  reshareInvitationAction,
  revokeInvitationAction,
  sendInvitationEmailAction,
} from "../team-actions";

vi.mock("../team-actions", () => ({
  createInvitationAction: vi.fn(),
  reshareInvitationAction: vi.fn(),
  sendInvitationEmailAction: vi.fn(),
  revokeInvitationAction: vi.fn(),
  changeMemberRoleAction: vi.fn(),
  removeMemberAction: vi.fn(),
}));

const mockedCreate = vi.mocked(createInvitationAction);
const mockedReshare = vi.mocked(reshareInvitationAction);
const mockedSendEmail = vi.mocked(sendInvitationEmailAction);
const mockedRevoke = vi.mocked(revokeInvitationAction);
const mockedChangeRole = vi.mocked(changeMemberRoleAction);
const mockedRemoveMember = vi.mocked(removeMemberAction);

const BUSINESS_ID = "11111111-1111-4111-8111-111111111101";
const OWNER_USER_ID = "22222222-2222-4222-8222-222222222201";
const MANAGER_USER_ID = "22222222-2222-4222-8222-222222222202";
const STAFF_USER_ID = "22222222-2222-4222-8222-222222222203";

const OWNER_MEMBER_ID = "33333333-3333-4333-8333-333333333301";
const MANAGER_MEMBER_ID = "33333333-3333-4333-8333-333333333302";
const STAFF_MEMBER_ID = "33333333-3333-4333-8333-333333333303";

const INV_MANAGER_ID = "44444444-4444-4444-8444-444444444401";
const INV_STAFF_ID = "44444444-4444-4444-8444-444444444402";
const INV_CREATED_ID = "44444444-4444-4444-8444-444444444403";

const RENDERED_AT = "2026-12-01T12:00:00.000Z";

const baseMembers: BusinessMember[] = [
  {
    id: OWNER_MEMBER_ID,
    businessId: BUSINESS_ID,
    userId: OWNER_USER_ID,
    role: "owner",
    displayName: "Alex Owner",
    avatarPath: `${OWNER_USER_ID}/avatar.jpg`,
    createdAt: "2026-01-01T10:00:00.000Z",
  },
  {
    id: MANAGER_MEMBER_ID,
    businessId: BUSINESS_ID,
    userId: MANAGER_USER_ID,
    role: "manager",
    displayName: "Maya Manager",
    avatarPath: null,
    createdAt: "2026-01-02T10:00:00.000Z",
  },
  {
    id: STAFF_MEMBER_ID,
    businessId: BUSINESS_ID,
    userId: STAFF_USER_ID,
    role: "staff",
    displayName: null,
    avatarPath: null,
    createdAt: "2026-01-03T10:00:00.000Z",
  },
];

const baseInvitations: BusinessInvitation[] = [
  {
    id: INV_MANAGER_ID,
    businessId: BUSINESS_ID,
    email: "lead@example.com",
    role: "manager",
    invitedBy: OWNER_USER_ID,
    lastSentBy: null,
    expiresAt: "2026-12-10T12:00:00.000Z",
    lastSentAt: null,
    acceptedAt: null,
    acceptedBy: null,
    revokedAt: null,
    createdAt: "2026-11-30T12:00:00.000Z",
  },
  {
    id: INV_STAFF_ID,
    businessId: BUSINESS_ID,
    email: "helper@example.com",
    role: "staff",
    invitedBy: OWNER_USER_ID,
    lastSentBy: OWNER_USER_ID,
    expiresAt: "2026-11-25T12:00:00.000Z",
    lastSentAt: "2026-11-20T09:00:00.000Z",
    acceptedAt: null,
    acceptedBy: null,
    revokedAt: null,
    createdAt: "2026-11-18T09:00:00.000Z",
  },
];

function makeTeamData(overrides: Partial<TeamPageData> = {}): TeamPageData {
  return {
    businessId: BUSINESS_ID,
    currentUserId: OWNER_USER_ID,
    currentUserName: "Alex Owner",
    currentUserRole: "owner",
    canInviteRoles: ["manager", "staff"],
    emailEnabled: false,
    members: baseMembers,
    memberAvatarUrls: {
      [OWNER_MEMBER_ID]: "/avatars/owner.jpg",
      [MANAGER_MEMBER_ID]: null,
      [STAFF_MEMBER_ID]: null,
    },
    pendingInvitations: baseInvitations,
    ...overrides,
  };
}

function makeShare(link: string, roleLabel = "Staff") {
  return {
    link,
    subject: "Invitation",
    message: `Join as ${roleLabel}: ${link}`,
    whatsappUrl: `https://wa.me/?text=${encodeURIComponent(link)}`,
    mailtoUrl: `mailto:new@example.com?body=${encodeURIComponent(link)}`,
  };
}

function renderTeamSettings(
  data: TeamPageData = makeTeamData(),
  locale: SupportedLocale = "en",
  { withToast = false }: { withToast?: boolean } = {},
) {
  const dict = getDictionary(locale);
  const content = (
    <ManagerLocaleProvider locale={locale}>
      <BusinessTimeZoneProvider timeZone="Europe/Paris">
        <TeamSettings data={data} dict={dict.settings} renderedAt={RENDERED_AT} />
      </BusinessTimeZoneProvider>
    </ManagerLocaleProvider>
  );
  return render(withToast ? <ToastProvider>{content}</ToastProvider> : content);
}

const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share");
const originalExecCommand = document.execCommand;
const originalScrollIntoView = Element.prototype.scrollIntoView;

function setNavigatorShare(fn: typeof navigator.share | undefined) {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    writable: true,
    value: fn,
  });
}

function setNavigatorClipboard(value: Clipboard | undefined) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    writable: true,
    value,
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  document.documentElement.classList.remove("dark");
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
  if (originalShareDescriptor) {
    Object.defineProperty(navigator, "share", originalShareDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "share");
  }
  document.execCommand = originalExecCommand;
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

describe("TeamSettings component (#522)", () => {
  it("renders owner controls on non-owner members, hides owner own controls, and renders avatars/fallbacks", () => {
    renderTeamSettings(makeTeamData());

    const roleSelect = screen.getByTestId("team-invite-role") as HTMLSelectElement;
    expect(Array.from(roleSelect.options).map((opt) => opt.value)).toEqual(["manager", "staff"]);
    expect(screen.getByTestId("team-members-count").textContent).toBe("3");
    expect(screen.getByTestId("team-invitations-count").textContent).toBe("2");

    // Own owner row: You badge, Owner role badge, avatar img, NO role/remove controls.
    expect(screen.getByTestId(`member-you-${OWNER_MEMBER_ID}`)).toBeDefined();
    expect(screen.getByTestId(`member-role-badge-${OWNER_MEMBER_ID}`).textContent).toBe("Owner");
    expect(screen.getByTestId(`member-avatar-image-${OWNER_MEMBER_ID}`)).toBeDefined();
    expect(screen.queryByTestId(`member-controls-${OWNER_MEMBER_ID}`)).toBeNull();

    // Manager row: fallback avatar, role control + remove button.
    expect(screen.getByTestId(`member-avatar-fallback-${MANAGER_MEMBER_ID}`)).toBeDefined();
    expect(screen.getByTestId(`member-controls-${MANAGER_MEMBER_ID}`)).toBeDefined();

    // Staff row: null displayName -> fallback "Team member".
    expect(screen.getByTestId(`member-name-${STAFF_MEMBER_ID}`).textContent).toBe("Team member");
    expect(screen.getByTestId(`member-controls-${STAFF_MEMBER_ID}`)).toBeDefined();

    // Expired badge rendered on past invitation.
    expect(screen.getByTestId(`invitation-expired-${INV_STAFF_ID}`).textContent).toBe("Expired");
    expect(screen.queryByTestId(`invitation-expired-${INV_MANAGER_ID}`)).toBeNull();
    expect(screen.getByTestId(`invitation-last-sent-${INV_MANAGER_ID}`).textContent).toBe(
      "Not emailed yet",
    );

    // Owner manages both manager and staff invitations; email buttons hidden when disabled.
    expect(screen.getByTestId(`invitation-reshare-${INV_MANAGER_ID}`)).toBeDefined();
    expect(screen.getByTestId(`invitation-revoke-${INV_MANAGER_ID}`)).toBeDefined();
    expect(screen.queryByTestId(`invitation-send-email-${INV_MANAGER_ID}`)).toBeNull();
  });

  it("restricts managers to staff invites only and hides owner role/remove and manager-invite actions", () => {
    renderTeamSettings(
      makeTeamData({
        currentUserId: MANAGER_USER_ID,
        currentUserName: "Maya Manager",
        currentUserRole: "manager",
        canInviteRoles: ["staff"],
      }),
    );

    const roleSelect = screen.getByTestId("team-invite-role") as HTMLSelectElement;
    expect(Array.from(roleSelect.options).map((opt) => opt.value)).toEqual(["staff"]);
    expect(screen.getByText("Managers can invite staff members.")).toBeDefined();

    // No member management controls for manager.
    expect(screen.queryByTestId(`member-controls-${OWNER_MEMBER_ID}`)).toBeNull();
    expect(screen.queryByTestId(`member-controls-${MANAGER_MEMBER_ID}`)).toBeNull();
    expect(screen.queryByTestId(`member-controls-${STAFF_MEMBER_ID}`)).toBeNull();

    // Pending manager invite is owner-only; pending staff invite remains manageable.
    expect(screen.getByTestId(`invitation-owner-only-${INV_MANAGER_ID}`).textContent).toBe(
      "Owner only",
    );
    expect(screen.queryByTestId(`invitation-reshare-${INV_MANAGER_ID}`)).toBeNull();
    expect(screen.queryByTestId(`invitation-revoke-${INV_MANAGER_ID}`)).toBeNull();

    expect(screen.getByTestId(`invitation-reshare-${INV_STAFF_ID}`)).toBeDefined();
    expect(screen.getByTestId(`invitation-revoke-${INV_STAFF_ID}`)).toBeDefined();
  });

  it("validates email client-side, creates an invite, and shows SITE_URL_MISSING clearly", async () => {
    renderTeamSettings(makeTeamData({ pendingInvitations: [] }));

    fireEvent.change(screen.getByTestId("team-invite-email"), {
      target: { value: "not-an-email" },
    });
    fireEvent.submit(screen.getByTestId("team-invite-form"));

    expect(screen.getByText("Enter a valid email address.")).toBeDefined();
    expect(mockedCreate).not.toHaveBeenCalled();

    // SITE_URL_MISSING failure maps to clear EN dictionary text.
    mockedCreate.mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      reason: "SITE_URL_MISSING",
      message: "raw server message",
    });

    fireEvent.change(screen.getByTestId("team-invite-email"), {
      target: { value: "NewMember@Example.com" },
    });
    fireEvent.submit(screen.getByTestId("team-invite-form"));

    await waitFor(() => {
      expect(screen.getByTestId("team-invite-error").textContent).toBe(
        getDictionary("en").common.actionReasons.SITE_URL_MISSING,
      );
    });

    // Successful create appends pending invitation & opens share panel.
    const link = "https://shop.example/en/invite?token=abc123";
    mockedCreate.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_CREATED_ID,
        email: "newmember@example.com",
        role: "staff",
        expiresAt: "2026-12-08T12:00:00.000Z",
        link,
        share: makeShare(link),
      },
    });

    fireEvent.submit(screen.getByTestId("team-invite-form"));

    await waitFor(() => {
      expect(screen.getByTestId("team-share-panel")).toBeDefined();
    });
    expect((screen.getByTestId("team-invite-email") as HTMLInputElement).value).toBe("");
    expect((screen.getByTestId("team-share-link-input") as HTMLInputElement).value).toBe(link);
    expect(screen.getByTestId("team-share-whatsapp").getAttribute("href")).toContain(
      "https://wa.me/",
    );
    expect(screen.getByTestId("team-share-whatsapp").className).toContain("bg-whatsapp");
    expect(screen.getByTestId("team-share-mailto").getAttribute("href")).toContain("mailto:");
    expect(screen.getByTestId(`invitation-row-${INV_CREATED_ID}`)).toBeDefined();
  });

  it("renders Share Panel with navigator.share present vs absent and handles AbortError vs failure", async () => {
    const shareMock = vi.fn().mockResolvedValueOnce(undefined);
    setNavigatorShare(shareMock);

    const link = "https://shop.example/en/invite?token=share1";
    mockedCreate.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_CREATED_ID,
        email: "share@example.com",
        role: "staff",
        expiresAt: "2026-12-08T12:00:00.000Z",
        link,
        share: makeShare(link),
      },
    });

    renderTeamSettings(makeTeamData({ pendingInvitations: [] }));
    fireEvent.change(screen.getByTestId("team-invite-email"), {
      target: { value: "share@example.com" },
    });
    fireEvent.submit(screen.getByTestId("team-invite-form"));

    await waitFor(() => {
      expect(screen.getByTestId("team-share-native")).toBeDefined();
    });

    fireEvent.click(screen.getByTestId("team-share-native"));
    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledWith({
        title: "Invitation",
        text: `Join as Staff: ${link}`,
        url: link,
      });
    });
    expect(screen.queryByTestId("team-share-native-error")).toBeNull();

    // User cancels share sheet -> AbortError ignored silently.
    const abortError = new Error("Aborted");
    abortError.name = "AbortError";
    shareMock.mockRejectedValueOnce(abortError);
    fireEvent.click(screen.getByTestId("team-share-native"));
    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByTestId("team-share-native-error")).toBeNull();

    // Unexpected share error -> shows inline alert.
    shareMock.mockRejectedValueOnce(new Error("Share unavailable"));
    fireEvent.click(screen.getByTestId("team-share-native"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-native-error")).toBeDefined();
    });
  });

  it("hides native Share when navigator.share is absent and copies link with clipboard & execCommand fallback", async () => {
    setNavigatorShare(undefined);
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("denied"));
    setNavigatorClipboard({ writeText } as unknown as Clipboard);
    const execCommandMock = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    document.execCommand = execCommandMock;

    const link = "https://shop.example/en/invite?token=copy1";
    mockedCreate.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_CREATED_ID,
        email: "copy@example.com",
        role: "staff",
        expiresAt: "2026-12-08T12:00:00.000Z",
        link,
        share: makeShare(link),
      },
    });

    renderTeamSettings(makeTeamData({ pendingInvitations: [] }));
    fireEvent.change(screen.getByTestId("team-invite-email"), {
      target: { value: "copy@example.com" },
    });
    fireEvent.submit(screen.getByTestId("team-invite-form"));

    await waitFor(() => {
      expect(screen.getByTestId("team-share-panel")).toBeDefined();
    });
    expect(screen.queryByTestId("team-share-native")).toBeNull();

    // 1. Primary clipboard API succeeds + announces live status.
    fireEvent.click(screen.getByTestId("team-share-copy"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(link);
      expect(screen.getByTestId("team-share-copy").textContent).toContain("Link copied");
      expect(screen.getByTestId("team-share-copy-status").textContent).toBe(
        "Invitation link copied to clipboard.",
      );
    });

    // 2. Clipboard rejects -> execCommand fallback succeeds.
    fireEvent.click(screen.getByTestId("team-share-copy"));
    await waitFor(() => {
      expect(execCommandMock).toHaveBeenCalledWith("copy");
    });
    expect(screen.queryByTestId("team-share-copy-error")).toBeNull();

    // 3. Both fail -> shows manual copy error alert.
    writeText.mockRejectedValueOnce(new Error("denied"));
    fireEvent.click(screen.getByTestId("team-share-copy"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-copy-error")).toBeDefined();
    });
  });

  it("shows opt-in Send invitation email only when enabled and handles sent, rate-limited, and failed with fresh link", async () => {
    const firstLink = "https://shop.example/en/invite?token=first";
    const freshLink = "https://shop.example/en/invite?token=fresh-rotated";
    mockedCreate.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_STAFF_ID,
        email: "helper@example.com",
        role: "staff",
        expiresAt: "2026-12-08T12:00:00.000Z",
        link: firstLink,
        share: makeShare(firstLink),
      },
    });

    renderTeamSettings(makeTeamData({ emailEnabled: true }));

    // Row email send button is visible when emailEnabled === true.
    expect(screen.getByTestId(`invitation-send-email-${INV_STAFF_ID}`)).toBeDefined();

    // Create/refresh opens Share Panel with secondary Send email button.
    fireEvent.change(screen.getByTestId("team-invite-email"), {
      target: { value: "helper@example.com" },
    });
    fireEvent.submit(screen.getByTestId("team-invite-form"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-send-email")).toBeDefined();
    });

    // Case 1: rate-limited (no fresh link returned).
    mockedSendEmail.mockResolvedValueOnce({
      ok: false,
      code: "RATE_LIMITED",
      reason: "RATE_LIMITED",
      message: "raw",
    });
    fireEvent.click(screen.getByTestId("team-share-send-email"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-email-result").textContent).toBe(
        getDictionary("en").common.actionReasons.RATE_LIMITED,
      );
    });

    // Case 2: email delivery failed AFTER rotating link -> fresh link stays shareable.
    mockedSendEmail.mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      reason: "EMAIL_SEND_FAILED",
      message: "raw",
      link: freshLink,
      expiresAt: "2026-12-09T12:00:00.000Z",
      share: makeShare(freshLink),
    });
    fireEvent.click(screen.getByTestId("team-share-send-email"));
    await waitFor(() => {
      expect((screen.getByTestId("team-share-link-input") as HTMLInputElement).value).toBe(
        freshLink,
      );
      expect(screen.getByTestId("team-share-email-result").textContent).toBe(
        getDictionary("en").common.actionReasons.EMAIL_SEND_FAILED,
      );
    });

    // Case 3: email sent successfully.
    mockedSendEmail.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_STAFF_ID,
        email: "helper@example.com",
        role: "staff",
        expiresAt: "2026-12-10T12:00:00.000Z",
        link: freshLink,
        share: makeShare(freshLink),
      },
    });
    fireEvent.click(screen.getByTestId(`invitation-send-email-${INV_STAFF_ID}`));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-email-result").textContent).toBe(
        "Invitation email sent to helper@example.com.",
      );
    });
  });

  it("confirms Re-share (warns old link breaks) and Revoke (destructive ConfirmDialog focusing Cancel)", async () => {
    const rotatedLink = "https://shop.example/en/invite?token=rotated2";
    mockedReshare.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_STAFF_ID,
        email: "helper@example.com",
        role: "staff",
        expiresAt: "2026-12-09T12:00:00.000Z",
        link: rotatedLink,
        share: makeShare(rotatedLink),
      },
    });
    mockedRevoke.mockResolvedValueOnce({
      ok: true,
      data: { invitationId: INV_STAFF_ID },
    });

    renderTeamSettings(makeTeamData());

    // Open Re-share confirm dialog.
    fireEvent.click(screen.getByTestId(`invitation-reshare-${INV_STAFF_ID}`));
    const reshareDialog = screen.getByTestId("team-reshare-dialog");
    expect(
      within(reshareDialog).getByText(
        "Creating a new link makes the previous invitation link stop working immediately.",
      ),
    ).toBeDefined();

    fireEvent.click(screen.getByTestId("team-reshare-dialog-confirm"));
    await waitFor(() => {
      expect(mockedReshare).toHaveBeenCalledWith({
        invitationId: INV_STAFF_ID,
        locale: "en",
      });
      expect(screen.getByTestId("team-share-rotated-notice")).toBeDefined();
      expect((screen.getByTestId("team-share-link-input") as HTMLInputElement).value).toBe(
        rotatedLink,
      );
    });

    // Open destructive Revoke dialog and verify initial focus is on Cancel.
    fireEvent.click(screen.getByTestId(`invitation-revoke-${INV_STAFF_ID}`));
    await waitFor(() => {
      expect(screen.getByTestId("team-revoke-dialog")).toBeDefined();
      expect(document.activeElement).toBe(screen.getByTestId("team-revoke-dialog-cancel"));
    });

    fireEvent.click(screen.getByTestId("team-revoke-dialog-confirm"));
    await waitFor(() => {
      expect(mockedRevoke).toHaveBeenCalledWith({ invitationId: INV_STAFF_ID });
      expect(screen.queryByTestId(`invitation-row-${INV_STAFF_ID}`)).toBeNull();
      // Closing active share panel for the revoked invitation.
      expect(screen.queryByTestId("team-share-panel")).toBeNull();
      expect(document.activeElement).toBe(document.getElementById("team-invitations-heading"));
    });
  });

  it("changes member role and removes member via owner controls and ConfirmDialog", async () => {
    mockedChangeRole.mockResolvedValueOnce({
      ok: true,
      data: {
        memberId: STAFF_MEMBER_ID,
        userId: STAFF_USER_ID,
        role: "manager",
      },
    });

    renderTeamSettings(makeTeamData());

    fireEvent.click(screen.getByTestId(`member-role-manager-${STAFF_MEMBER_ID}`));
    await waitFor(() => {
      expect(mockedChangeRole).toHaveBeenCalledWith({
        memberId: STAFF_MEMBER_ID,
        role: "manager",
      });
      expect(screen.getByTestId(`member-role-badge-${STAFF_MEMBER_ID}`).textContent).toBe(
        "Manager",
      );
    });

    // Failed removal shows error inline without dropping row.
    mockedRemoveMember.mockResolvedValueOnce({
      ok: false,
      code: "CONFLICT",
      reason: "MEMBER_LAST_OWNER",
      message: "raw",
    });
    fireEvent.click(screen.getByTestId(`member-remove-${STAFF_MEMBER_ID}`));
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId("team-remove-dialog-cancel"));
    });
    fireEvent.click(screen.getByTestId("team-remove-dialog-confirm"));
    await waitFor(() => {
      expect(screen.getByTestId("team-members-error").textContent).toBe(
        getDictionary("en").common.actionReasons.MEMBER_LAST_OWNER,
      );
      expect(screen.getByTestId(`member-row-${STAFF_MEMBER_ID}`)).toBeDefined();
    });

    // Successful removal drops row, updates count, and moves focus to members heading.
    mockedRemoveMember.mockResolvedValueOnce({
      ok: true,
      data: { memberUserId: STAFF_USER_ID },
    });
    fireEvent.click(screen.getByTestId(`member-remove-${STAFF_MEMBER_ID}`));
    fireEvent.click(screen.getByTestId("team-remove-dialog-confirm"));
    await waitFor(() => {
      expect(mockedRemoveMember).toHaveBeenLastCalledWith({ memberUserId: STAFF_USER_ID });
      expect(screen.queryByTestId(`member-row-${STAFF_MEMBER_ID}`)).toBeNull();
      expect(screen.getByTestId("team-members-count").textContent).toBe("2");
      expect(document.activeElement).toBe(document.getElementById("team-members-heading"));
    });
  });

  it("manages Share Panel focus/scroll on create, re-share, and close", async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    const firstLink = "https://shop.example/en/invite?token=focus1";
    const resharedLink = "https://shop.example/en/invite?token=focus2";
    mockedCreate.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_CREATED_ID,
        email: "focus@example.com",
        role: "staff",
        expiresAt: "2026-12-08T12:00:00.000Z",
        link: firstLink,
        share: makeShare(firstLink),
      },
    });
    mockedReshare.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_STAFF_ID,
        email: "helper@example.com",
        role: "staff",
        expiresAt: "2026-12-09T12:00:00.000Z",
        link: resharedLink,
        share: makeShare(resharedLink),
      },
    });

    renderTeamSettings(makeTeamData());

    // Create invite -> Share Panel mounts, focuses its heading (tabIndex=-1), and scrolls nearest.
    fireEvent.change(screen.getByTestId("team-invite-email"), {
      target: { value: "focus@example.com" },
    });
    fireEvent.submit(screen.getByTestId("team-invite-form"));

    await waitFor(() => {
      const heading = document.getElementById("team-share-heading");
      expect(heading?.tabIndex).toBe(-1);
      expect(document.activeElement).toBe(heading);
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: "nearest" });
    });

    // Close panel -> focus returns to invite email input.
    fireEvent.click(screen.getByTestId("team-share-close"));
    expect(screen.queryByTestId("team-share-panel")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("team-invite-email"));

    // Re-share -> ConfirmDialog closes, Share Panel mounts, and heading stays focused after dialog cleanup.
    scrollIntoViewMock.mockClear();
    fireEvent.click(screen.getByTestId(`invitation-reshare-${INV_STAFF_ID}`));
    fireEvent.click(screen.getByTestId("team-reshare-dialog-confirm"));

    await waitFor(() => {
      const heading = document.getElementById("team-share-heading");
      expect(document.activeElement).toBe(heading);
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: "nearest" });
    });
  });

  it("keeps Share Panel copy/share feedback single-channel (no duplicate toasts) and re-announces repeat copies", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigatorClipboard({ writeText } as unknown as Clipboard);
    setNavigatorShare(vi.fn().mockRejectedValue(new Error("boom")));

    const link = "https://shop.example/en/invite?token=repeat-copy";
    mockedCreate.mockResolvedValueOnce({
      ok: true,
      data: {
        invitationId: INV_CREATED_ID,
        email: "repeat@example.com",
        role: "staff",
        expiresAt: "2026-12-08T12:00:00.000Z",
        link,
        share: makeShare(link),
      },
    });

    renderTeamSettings(makeTeamData({ pendingInvitations: [] }), "en", { withToast: true });

    fireEvent.change(screen.getByTestId("team-invite-email"), {
      target: { value: "repeat@example.com" },
    });
    fireEvent.submit(screen.getByTestId("team-invite-form"));

    await waitFor(() => {
      expect(screen.getByTestId("team-share-panel")).toBeDefined();
    });

    // Copy #1 announces via live region with zero toast.
    fireEvent.click(screen.getByTestId("team-share-copy"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-copy-status").textContent).toBe(
        "Invitation link copied to clipboard.",
      );
    });
    expect(screen.queryByTestId("toast-item")).toBeNull();

    // Timer clears status so a subsequent copy re-announces cleanly.
    await act(async () => {
      vi.advanceTimersByTime(2600);
    });
    expect(screen.getByTestId("team-share-copy-status").textContent).toBe("");

    // Copy #2 re-populates the live region.
    fireEvent.click(screen.getByTestId("team-share-copy"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-copy-status").textContent).toBe(
        "Invitation link copied to clipboard.",
      );
    });

    // Native share failure shows inline Alert only (no toast).
    fireEvent.click(screen.getByTestId("team-share-native"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-native-error")).toBeDefined();
    });
    expect(screen.queryByTestId("toast-error")).toBeNull();

    // Copy failure shows inline Alert only (no toast).
    writeText.mockRejectedValueOnce(new Error("denied"));
    document.execCommand = vi.fn().mockReturnValue(false);
    fireEvent.click(screen.getByTestId("team-share-copy"));
    await waitFor(() => {
      expect(screen.getByTestId("team-share-copy-error")).toBeDefined();
    });
    expect(screen.queryByTestId("toast-error")).toBeNull();
  });

  it("uses aria-disabled instead of disabled on invitation row buttons while sending email so focus stays put", async () => {
    let resolveSend!: (val: Awaited<ReturnType<typeof sendInvitationEmailAction>>) => void;
    mockedSendEmail.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );

    renderTeamSettings(makeTeamData({ emailEnabled: true }));

    const sendBtn = screen.getByTestId(`invitation-send-email-${INV_STAFF_ID}`);
    const reshareBtn = screen.getByTestId(`invitation-reshare-${INV_STAFF_ID}`);
    const revokeBtn = screen.getByTestId(`invitation-revoke-${INV_STAFF_ID}`);

    sendBtn.focus();
    expect(document.activeElement).toBe(sendBtn);
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(sendBtn.getAttribute("aria-disabled")).toBe("true");
      expect(reshareBtn.getAttribute("aria-disabled")).toBe("true");
      expect(revokeBtn.getAttribute("aria-disabled")).toBe("true");
    });

    expect(sendBtn.hasAttribute("disabled")).toBe(false);
    expect(reshareBtn.hasAttribute("disabled")).toBe(false);
    expect(revokeBtn.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(sendBtn);

    // Clicking busy row buttons does not open dialogs.
    fireEvent.click(reshareBtn);
    fireEvent.click(revokeBtn);
    expect(screen.queryByTestId("team-reshare-dialog")).toBeNull();
    expect(screen.queryByTestId("team-revoke-dialog")).toBeNull();

    const link = "https://shop.example/en/invite?token=inflight-done";
    await act(async () => {
      resolveSend({
        ok: true,
        data: {
          invitationId: INV_STAFF_ID,
          email: "helper@example.com",
          role: "staff",
          expiresAt: "2026-12-10T12:00:00.000Z",
          link,
          share: makeShare(link),
        },
      });
    });

    await waitFor(() => {
      expect(sendBtn.hasAttribute("aria-disabled")).toBe(false);
      expect(screen.getByTestId("team-share-email-result")).toBeDefined();
    });
  });

  it("renders French copy accurately when locale is fr", () => {
    const fr = getDictionary("fr").settings.team;
    renderTeamSettings(makeTeamData({ pendingInvitations: [] }), "fr");

    expect(screen.getByRole("heading", { name: fr.title, level: 1 })).toBeDefined();
    expect(screen.getByTestId("team-invitations-empty").textContent).toBe(
      fr.pendingInvitationsEmpty,
    );
    expect(screen.getByTestId("team-invite-submit").textContent).toContain(fr.createInviteButton);
    expect(screen.getByTestId(`member-you-${OWNER_MEMBER_ID}`).textContent).toBe(fr.youBadge);
  });

  it.each(["light", "dark"] as const)(
    "has no WCAG 2.2 AA violations in %s mode (page, Share Panel, and ConfirmDialog)",
    async (theme) => {
      document.documentElement.classList.toggle("dark", theme === "dark");
      setNavigatorShare(vi.fn());

      const link = "https://shop.example/en/invite?token=axe";
      mockedCreate.mockResolvedValueOnce({
        ok: true,
        data: {
          invitationId: INV_CREATED_ID,
          email: "axe@example.com",
          role: "staff",
          expiresAt: "2026-12-08T12:00:00.000Z",
          link,
          share: makeShare(link),
        },
      });

      const { container } = renderTeamSettings(makeTeamData({ emailEnabled: true }));

      fireEvent.change(screen.getByTestId("team-invite-email"), {
        target: { value: "axe@example.com" },
      });
      fireEvent.submit(screen.getByTestId("team-invite-form"));
      await waitFor(() => {
        expect(screen.getByTestId("team-share-panel")).toBeDefined();
      });

      const pageResults = await axe.run(container, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        rules: { "color-contrast": { enabled: false } },
      });
      expect(pageResults.violations).toEqual([]);

      fireEvent.click(screen.getByTestId(`member-remove-${STAFF_MEMBER_ID}`));
      await waitFor(() => {
        expect(screen.getByTestId("team-remove-dialog")).toBeDefined();
      });

      const dialogResults = await axe.run(document.body, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        rules: { "color-contrast": { enabled: false } },
      });
      expect(dialogResults.violations).toEqual([]);
    },
  );
});
