import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { SettingsHub } from "../components/settings-hub";
import { getDictionary, DEFAULT_LOCALE } from "@/domain/i18n";
import { MOCK_MANAGER_SESSION, type ManagerSession } from "@/domain/auth";

const mockSession: ManagerSession = {
  ...MOCK_MANAGER_SESSION,
  user: {
    ...MOCK_MANAGER_SESSION.user,
    role: "manager",
  },
};

const dict = getDictionary(DEFAULT_LOCALE).settings;

vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return {
    ...actual,
    useToast: () => ({
      showToast: vi.fn(),
    }),
  };
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("SettingsHub component", () => {
  it("renders page header and informational manager profile card", () => {
    render(<SettingsHub session={mockSession} dict={dict} />);

    expect(screen.getByRole("heading", { name: dict.title, level: 1 })).toBeDefined();
    expect(screen.getByText(mockSession.user.name)).toBeDefined();
    expect(screen.getByText(mockSession.user.email)).toBeDefined();
    expect(screen.getByText("Manager")).toBeDefined();
    const profileCard = screen.getByTestId("profile-snippet-card");
    expect(profileCard.tagName).toBe("DIV");
    expect(profileCard.closest("a")).toBeNull();
  });

  it("renders core sections and navigation links", () => {
    render(<SettingsHub session={mockSession} dict={dict} />);

    expect(screen.getByText(dict.coreSection)).toBeDefined();
    expect(screen.getByTestId("link-account-settings")).toBeDefined();
    expect(screen.getByTestId("link-business-settings")).toBeDefined();
  });

  it("renders operations and system navigation links", () => {
    render(<SettingsHub session={mockSession} dict={dict} />);

    expect(screen.getByTestId("link-ordering-settings")).toBeDefined();
    expect(screen.getByTestId("link-payment-settings")).toBeDefined();
    expect(screen.getByTestId("link-inventory-settings")).toBeDefined();
    expect(screen.getByTestId("link-notifications-settings")).toBeDefined();
    expect(screen.getByText("Notifications")).toBeDefined();
    expect(screen.getByTestId("link-app-preferences-settings").getAttribute("href")).toBe(
      "/manage/settings/app-preferences",
    );
    expect(screen.getByTestId("link-team-settings").getAttribute("href")).toBe(
      "/manage/settings/team",
    );
    expect(screen.getByTestId("link-about")).toBeDefined();
  });

  it("renders sign out button", () => {
    render(<SettingsHub session={mockSession} dict={dict} />);

    const signOutBtn = screen.getByRole("button", { name: dict.account.signOut });
    expect(signOutBtn).toBeDefined();
  });

  it("renders manager photo or initials and owner/manager/staff role labels in the profile snippet (#369)", () => {
    const { rerender } = render(<SettingsHub session={mockSession} dict={dict} />);
    expect(screen.getByTestId("settings-hub-avatar-fallback").textContent).toBe("MD");
    expect(screen.queryByTestId("settings-hub-avatar-image")).toBeNull();
    expect(screen.getByText("Manager")).toBeDefined();

    rerender(
      <SettingsHub
        session={{
          ...mockSession,
          user: {
            ...mockSession.user,
            role: "staff",
            avatarUrl:
              "/manage/avatars/a1111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp",
          },
        }}
        dict={dict}
      />,
    );
    expect(screen.getByTestId("settings-hub-avatar-image")).toBeDefined();
    expect(screen.queryByTestId("settings-hub-avatar-fallback")).toBeNull();
    expect(screen.getByText("Staff")).toBeDefined();

    rerender(
      <SettingsHub
        session={{ ...mockSession, user: { ...mockSession.user, role: "owner" } }}
        dict={dict}
      />,
    );
    expect(screen.getByText("Owner & Manager")).toBeDefined();
  });

  it("hides business settings and operations links for staff, keeping account, notifications, app preferences and about (#519)", () => {
    render(
      <SettingsHub
        session={{ ...mockSession, user: { ...mockSession.user, role: "staff" } }}
        dict={dict}
      />,
    );

    expect(screen.getByTestId("link-account-settings")).toBeDefined();
    expect(screen.getByTestId("link-notifications-settings")).toBeDefined();
    expect(screen.getByTestId("link-app-preferences-settings")).toBeDefined();
    expect(screen.getByTestId("link-about")).toBeDefined();
    expect(screen.getByRole("button", { name: dict.account.signOut })).toBeDefined();

    expect(screen.queryByTestId("link-business-settings")).toBeNull();
    expect(screen.queryByText(dict.operationsSection)).toBeNull();
    expect(screen.queryByTestId("link-opening-hours-settings")).toBeNull();
    expect(screen.queryByTestId("link-ordering-settings")).toBeNull();
    expect(screen.queryByTestId("link-payment-settings")).toBeNull();
    expect(screen.queryByTestId("link-inventory-settings")).toBeNull();
    expect(screen.queryByTestId("link-team-settings")).toBeNull();
  });
});
