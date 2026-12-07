import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import SettingsPage from "../(authenticated)/settings/page";
import AccountSettingsPage from "../(authenticated)/settings/account/page";
import BusinessProfilePage from "../(authenticated)/settings/business/page";
import AboutPage from "../(authenticated)/settings/about/page";
import OrderingSettingsPage from "../(authenticated)/settings/ordering/page";
import PaymentSettingsPage from "../(authenticated)/settings/payment/page";
import InventoryFinanceSettingsPage from "../(authenticated)/settings/inventory-finance/page";
import NotificationsSettingsPage from "../(authenticated)/settings/notifications/page";
import TeamSettingsPage from "../(authenticated)/settings/team/page";
import AppPreferencesPage from "../(authenticated)/settings/app-preferences/page";
import * as auth from "@/lib/auth";
import { MOCK_MANAGER_SESSION } from "@/domain/auth";
import { demoBusiness, demoMembers } from "@/lib/repositories/mock/fixtures";
import * as teamData from "@/features/settings/team-data";

const mockSession = {
  ...MOCK_MANAGER_SESSION,
  user: {
    ...MOCK_MANAGER_SESSION.user,
    role: "manager" as const,
  },
};

const mockBusiness = { ...demoBusiness };

afterEach(() => {
  vi.clearAllMocks();
});

vi.mock("@/lib/auth", () => ({
  requireManagerSession: vi.fn(async () => mockSession),
  requireManagerOrOwnerSession: vi.fn(async () => mockSession),
}));

const mockCookieGet = vi.fn((name: string) =>
  name === "foodbiz_locale" ? { value: "en" } : undefined,
);

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookieGet,
    set: vi.fn(),
  })),
}));

vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return {
    ...actual,
    useToast: () => ({
      showToast: vi.fn(),
    }),
  };
});

vi.mock("@/components/theme", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/theme")>();
  return {
    ...actual,
    useTheme: () => ({
      theme: "system",
      resolvedTheme: "light",
      setTheme: vi.fn(),
      mounted: true,
    }),
  };
});

vi.mock("@/lib/request-time", () => ({
  getRequestNow: vi.fn(async () => new Date("2026-12-01T12:00:00.000Z")),
}));

vi.mock("@/features/settings/team-data", () => ({
  getTeamPageData: vi.fn(async () => ({
    currentUserId: mockSession.user.id,
    currentUserName: mockSession.user.name,
    currentUserRole: "owner" as const,
    canInviteRoles: ["manager", "staff"] as const,
    emailEnabled: false,
    members: demoMembers,
    memberAvatarUrls: {},
    pendingInvitations: [],
  })),
}));

vi.mock("@/features/settings/team-actions", () => ({
  createInvitationAction: vi.fn(),
  reshareInvitationAction: vi.fn(),
  sendInvitationEmailAction: vi.fn(),
  revokeInvitationAction: vi.fn(),
  changeMemberRoleAction: vi.fn(),
  removeMemberAction: vi.fn(),
}));

vi.mock("@/features/settings/actions", () => ({
  getBusinessProfileAction: vi.fn(async () => ({
    success: true,
    data: mockBusiness,
  })),
  getBusinessSettingsAction: vi.fn(async () => ({
    success: true,
    data: null,
  })),
  updateBusinessProfileAction: vi.fn(async () => ({
    success: true,
    data: mockBusiness,
  })),
  switchLanguageAction: vi.fn(async (l: string) => ({
    success: true,
    data: l,
  })),
  setDefaultOrderPeriodAction: vi.fn(async (p: string) => ({
    ok: true,
    data: p,
  })),
}));

describe("Settings Pages Route Guards and Rendering", () => {
  it("renders SettingsPage (M-60) and invokes requireManagerSession", async () => {
    const page = await SettingsPage();
    render(page);

    expect(auth.requireManagerSession).toHaveBeenCalled();
    expect(screen.getByTestId("settings-hub")).toBeDefined();
    expect(screen.getByText("Marie Dupont")).toBeDefined();
  });

  it("renders AccountSettingsPage (M-61) and invokes requireManagerSession", async () => {
    const page = await AccountSettingsPage();
    render(page);

    expect(auth.requireManagerSession).toHaveBeenCalled();
    expect(screen.getByTestId("account-settings")).toBeDefined();
  });

  it("renders BusinessProfilePage (M-62) and invokes requireManagerOrOwnerSession", async () => {
    const page = await BusinessProfilePage();
    render(page);

    expect(auth.requireManagerOrOwnerSession).toHaveBeenCalled();
    expect(screen.getByTestId("business-profile-form")).toBeDefined();
  });

  it("renders AboutPage (M-68) and invokes requireManagerSession", async () => {
    const page = await AboutPage();
    render(page);

    expect(auth.requireManagerSession).toHaveBeenCalled();
    expect(screen.getByTestId("about-page")).toBeDefined();
    expect(screen.getByTestId("about-legal-notice").getAttribute("href")).toBe("/en/legal/notice");
    expect(screen.getByTestId("about-legal-privacy").getAttribute("href")).toBe(
      "/en/legal/privacy",
    );
    expect(screen.getByTestId("about-legal-terms").getAttribute("href")).toBe("/en/legal/terms");
  });

  it("renders OrderingSettingsPage (M-63) and invokes requireManagerOrOwnerSession", async () => {
    const page = await OrderingSettingsPage();
    render(page);

    expect(auth.requireManagerOrOwnerSession).toHaveBeenCalled();
    expect(screen.getByTestId("ordering-settings-form")).toBeDefined();
  });

  it("renders PaymentSettingsPage (M-64) and invokes requireManagerOrOwnerSession", async () => {
    const page = await PaymentSettingsPage();
    render(page);

    expect(auth.requireManagerOrOwnerSession).toHaveBeenCalled();
    expect(screen.getByTestId("payment-settings-form")).toBeDefined();
  });

  it("renders InventoryFinanceSettingsPage (M-65) and invokes requireManagerOrOwnerSession", async () => {
    const page = await InventoryFinanceSettingsPage();
    render(page);

    expect(auth.requireManagerOrOwnerSession).toHaveBeenCalled();
    expect(screen.getByTestId("inventory-finance-form")).toBeDefined();
  });

  it("renders NotificationsSettingsPage (M-67) as read-only for staff (#519)", async () => {
    vi.mocked(auth.requireManagerSession).mockResolvedValueOnce({
      ...mockSession,
      user: { ...mockSession.user, role: "staff" },
    });
    const page = await NotificationsSettingsPage();
    render(page);

    expect(screen.getByTestId("notifications-read-only-notice")).toBeDefined();
  });

  it("renders NotificationsSettingsPage (M-67) and invokes requireManagerSession", async () => {
    const page = await NotificationsSettingsPage();
    render(page);

    expect(auth.requireManagerSession).toHaveBeenCalled();
    expect(screen.getByTestId("notifications-app-form")).toBeDefined();
  });

  it("renders AppPreferencesPage (#368) and invokes requireManagerSession", async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === "foodbiz_locale") return { value: "en" };
      if (name === "foodbiz_orders_default_period") return { value: "this_month" };
      return undefined;
    });
    const page = await AppPreferencesPage();
    render(page);

    expect(auth.requireManagerSession).toHaveBeenCalled();
    expect(screen.getByTestId("app-preferences-form")).toBeDefined();
    expect(screen.getByTestId("default-order-period-this_month").getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("falls back to this_week in AppPreferencesPage when default period cookie is invalid (#370)", async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === "foodbiz_locale") return { value: "en" };
      if (name === "foodbiz_orders_default_period") return { value: "since" };
      return undefined;
    });
    const page = await AppPreferencesPage();
    render(page);

    expect(screen.getByTestId("default-order-period-this_week").getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("renders TeamSettingsPage (M-66) and invokes requireManagerOrOwnerSession (#522)", async () => {
    const page = await TeamSettingsPage();
    render(page);

    expect(auth.requireManagerOrOwnerSession).toHaveBeenCalled();
    expect(teamData.getTeamPageData).toHaveBeenCalled();
    expect(screen.getByTestId("team-settings")).toBeDefined();
  });

  it("blocks TeamSettingsPage before loading data when requireManagerOrOwnerSession redirects staff (#522)", async () => {
    vi.mocked(auth.requireManagerOrOwnerSession).mockRejectedValueOnce(
      new Error("NEXT_REDIRECT:/manage"),
    );

    await expect(TeamSettingsPage()).rejects.toThrow("NEXT_REDIRECT:/manage");
    expect(teamData.getTeamPageData).not.toHaveBeenCalled();
  });
});
