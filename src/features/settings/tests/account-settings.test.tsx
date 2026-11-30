import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { AccountSettings } from "../components/account-settings";
import { getDictionary, DEFAULT_LOCALE } from "@/domain/i18n";
import { MOCK_MANAGER_SESSION, type ManagerSession } from "@/domain/auth";

const mockSession: ManagerSession = MOCK_MANAGER_SESSION;

const dict = getDictionary(DEFAULT_LOCALE).settings;

const mockShowToast = vi.fn();
const mockShowError = vi.fn();
vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return { ...actual, useToast: () => ({ showToast: mockShowToast, showError: mockShowError }) };
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("AccountSettings component", () => {
  it("renders manager profile details", () => {
    render(<AccountSettings session={mockSession} dict={dict} />);

    expect(screen.getByRole("heading", { name: dict.account.title, level: 1 })).toBeDefined();
    expect(screen.getByText(mockSession.user.name)).toBeDefined();
    expect(screen.getByText(mockSession.user.email)).toBeDefined();
    expect(screen.getByText("Owner & Manager")).toBeDefined();
    expect(screen.getByTestId("back-to-settings")).toBeDefined();
  });

  it("renders soon items for devices, export and account deletion", () => {
    render(<AccountSettings session={mockSession} dict={dict} />);

    expect(screen.getByTestId("soon-devices")).toBeDefined();
    expect(screen.getByTestId("soon-export-data")).toBeDefined();
    expect(screen.getByTestId("soon-delete-account")).toBeDefined();
  });

  it("renders sign out button", () => {
    render(<AccountSettings session={mockSession} dict={dict} />);

    expect(screen.getByRole("button", { name: dict.account.signOut })).toBeDefined();
  });
});
