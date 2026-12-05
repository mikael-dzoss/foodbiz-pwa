import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MoreMenuPage, { generateMetadata } from "../(authenticated)/more/page";
import * as auth from "@/lib/auth";
import { MOCK_MANAGER_SESSION } from "@/domain/auth";
import { demoBusiness } from "@/lib/repositories/mock/fixtures";
import { ManagerLocaleProvider } from "@/components/i18n";
import { ToastProvider } from "@/components/ui";

vi.mock("@/lib/auth", () => ({
  requireManagerSession: vi.fn(async () => MOCK_MANAGER_SESSION),
}));

vi.mock("@/lib/i18n/manager-locale", () => ({
  getManagerLocale: vi.fn(async () => "en"),
}));

vi.mock("@/features/settings/settings-data", () => ({
  getBusinessProfile: vi.fn(async () => demoBusiness),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("/manage/more page", () => {
  it("enforces manager session and renders MorePage with the business profile", async () => {
    const page = await MoreMenuPage();
    render(
      <ManagerLocaleProvider locale="en">
        <ToastProvider>{page}</ToastProvider>
      </ManagerLocaleProvider>,
    );

    expect(auth.requireManagerSession).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("more-page")).toBeDefined();
    expect(screen.getByRole("heading", { level: 1, name: demoBusiness.name })).toBeDefined();
    expect(screen.getByText(MOCK_MANAGER_SESSION.user.name)).toBeDefined();
  });

  it("returns localized metadata", async () => {
    const meta = await generateMetadata();
    expect(meta.title).toBe("More");
    expect(meta.description).toBeTruthy();
  });
});
