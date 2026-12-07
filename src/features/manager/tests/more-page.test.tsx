import type { ReactElement } from "react";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MorePage } from "../components/more-page";
import { ManagerLocaleProvider } from "@/components/i18n";
import { ToastProvider } from "@/components/ui";
import { enDictionary } from "@/domain/i18n";

const render = (ui: ReactElement, locale: "en" | "fr" = "en") =>
  rtlRender(
    <ManagerLocaleProvider locale={locale}>
      <ToastProvider>{ui}</ToastProvider>
    </ManagerLocaleProvider>,
  );

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("MorePage (#367)", () => {
  it("renders the shop banner with initial-letter fallback when no logo is set", () => {
    render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "Fresh home-cooked Afro-Caribbean dishes.",
          logoUrl: null,
        }}
      />,
    );

    expect(screen.getByTestId("more-shop-banner")).toBeDefined();
    expect(screen.getByTestId("more-banner-avatar").textContent).toBe("L");
    expect(screen.queryByTestId("more-banner-logo")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "Les Saveurs du Continent" }),
    ).toBeDefined();
    expect(screen.getByText("Fresh home-cooked Afro-Caribbean dishes.")).toBeDefined();
  });

  it("renders the shop logo when logoUrl is set", () => {
    render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "",
          logoUrl: "https://example.com/logo.png",
        }}
      />,
    );

    const logo = screen.getByTestId("more-banner-logo");
    expect(logo).toBeDefined();
    expect(screen.queryByTestId("more-banner-avatar")).toBeNull();
  });

  it("renders entries in the exact required order with expected hrefs", () => {
    render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "Test description",
          logoUrl: null,
        }}
      />,
    );

    const nav = screen.getByRole("navigation", { name: enDictionary.manager.moreTitle });
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/en",
      "/manage/settings/opening-hours",
      "/manage/categories",
      "/manage/expenses",
      "/manage/customers",
      "/manage/analytics",
      "/manage/settings/team",
      "/manage/settings",
    ]);
  });

  it("uses the active manager locale for the storefront link", () => {
    render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "Description",
          logoUrl: null,
        }}
      />,
      "fr",
    );

    expect(screen.getByTestId("more-link-storefront").getAttribute("href")).toBe("/fr");
  });

  it("marks storefront navigation from the installed manager app", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("standalone"),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );

    render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "Description",
          logoUrl: null,
        }}
      />,
    );

    fireEvent.click(screen.getByTestId("more-link-storefront"));
    expect(sessionStorage.getItem("foodbiz:manager-storefront-entry")).toBe("1");
  });

  it("renders legal page links at the bottom and no sign-out shortcut", () => {
    render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "Description",
          logoUrl: null,
        }}
      />,
    );

    expect(screen.getByTestId("more-legal-notice").getAttribute("href")).toBe("/en/legal/notice");
    expect(screen.getByTestId("more-legal-privacy").getAttribute("href")).toBe("/en/legal/privacy");
    expect(screen.getByTestId("more-legal-terms").getAttribute("href")).toBe("/en/legal/terms");
    expect(screen.queryByRole("button", { name: /sign out/i })).toBeNull();
  });

  it("renders manager initials fallback or photo in the More banner linking to account settings (#369)", () => {
    const { rerender } = render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "Description",
          logoUrl: null,
        }}
        manager={{ name: "Marie Dupont", avatarUrl: null }}
      />,
    );

    const link = screen.getByTestId("more-manager-profile-link");
    expect(link.getAttribute("href")).toBe("/manage/settings/account");
    expect(screen.getByTestId("more-manager-avatar-fallback").textContent).toBe("MD");
    expect(screen.queryByTestId("more-manager-avatar-image")).toBeNull();
    expect(screen.getByText("Marie Dupont")).toBeDefined();

    rerender(
      <ManagerLocaleProvider locale="en">
        <ToastProvider>
          <MorePage
            business={{
              name: "Les Saveurs du Continent",
              description: "Description",
              logoUrl: null,
            }}
            manager={{
              name: "Marie Dupont",
              avatarUrl:
                "https://proj.supabase.co/storage/v1/object/sign/manager-avatars/u/a.webp?token=1",
            }}
          />
        </ToastProvider>
      </ManagerLocaleProvider>,
    );

    expect(screen.getByTestId("more-manager-avatar-image")).toBeDefined();
    expect(screen.queryByTestId("more-manager-avatar-fallback")).toBeNull();
  });

  it("uses text-label-sm for chip initials and truncates a 50-character name safely at 360px (#369)", () => {
    const longName = "Barthélemy-Jean-Christophe De La Rochefoucauld-Val";
    expect([...longName].length).toBe(50);

    const { container } = render(
      <div className="w-90">
        <MorePage
          business={{
            name: "Les Saveurs du Continent",
            description: "Description",
            logoUrl: null,
          }}
          manager={{ name: longName, avatarUrl: null }}
        />
      </div>,
    );

    const link = screen.getByTestId("more-manager-profile-link");
    const fallback = screen.getByTestId("more-manager-avatar-fallback");
    const nameSpan = screen.getByText(longName);

    expect(link.className).toContain("max-w-full");
    expect(fallback.className).toContain("text-label-sm");
    expect(fallback.className).toContain("shrink-0");
    expect(nameSpan.className).toContain("truncate");
    expect(nameSpan.className).toContain("min-w-0");
    expect(container.firstElementChild).toBeDefined();
  });

  it("hides opening hours, categories, expenses and analytics links for staff (#519)", () => {
    render(
      <MorePage
        business={{
          name: "Les Saveurs du Continent",
          description: "Description",
          logoUrl: null,
        }}
        manager={{ name: "Sam Staff", avatarUrl: null, role: "staff" }}
      />,
    );

    const nav = screen.getByRole("navigation", { name: enDictionary.manager.moreTitle });
    const hrefs = Array.from(nav.querySelectorAll("a")).map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/en", "/manage/customers", "/manage/settings"]);
    expect(screen.queryByTestId("more-link-opening-hours")).toBeNull();
    expect(screen.queryByTestId("more-link-categories")).toBeNull();
    expect(screen.queryByTestId("more-link-expenses")).toBeNull();
    expect(screen.queryByTestId("more-link-analytics")).toBeNull();
    expect(screen.queryByTestId("more-link-team")).toBeNull();
  });
});
