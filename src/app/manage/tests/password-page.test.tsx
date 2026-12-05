import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ManagerPasswordPage, { generateMetadata } from "../login/password/page";
import { getDictionary } from "@/domain/i18n";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    mockRedirect(url);
    throw new Error(`REDIRECT:${url}`);
  },
}));

const mockedGetManagerLocale = vi.mocked(getManagerLocale);

describe("ManagerPasswordPage (/manage/login/password)", () => {
  beforeEach(() => {
    mockRedirect.mockReset();
    mockedGetManagerLocale.mockResolvedValue("en");
  });

  afterEach(() => {
    mockedGetManagerLocale.mockResolvedValue("en");
  });

  it("renders PasswordResetFlow in English and French without redirecting signed-in managers", async () => {
    const enJsx = await ManagerPasswordPage({
      searchParams: Promise.resolve({ next: "/manage/orders" }),
    });
    render(enJsx);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", {
        name: getDictionary("en").auth.passwordReset.pageHeading,
        level: 1,
      }),
    ).toBeDefined();
    expect(screen.getByTestId("link-back-to-login").getAttribute("href")).toBe(
      "/manage/login?next=%2Fmanage%2Forders",
    );

    const frJsx = await ManagerPasswordPage({
      searchParams: Promise.resolve({ locale: "fr" }),
    });
    render(frJsx);
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", {
        name: getDictionary("fr").auth.passwordReset.pageHeading,
        level: 1,
      }),
    ).toBeDefined();
  });

  it("resolves locale from manager cookie when ?locale is omitted", async () => {
    mockedGetManagerLocale.mockResolvedValue("fr");
    const jsx = await ManagerPasswordPage();
    render(jsx);

    expect(
      screen.getByRole("heading", {
        name: getDictionary("fr").auth.passwordReset.pageHeading,
        level: 1,
      }),
    ).toBeDefined();
  });

  it("generates EN/FR metadata with robots noindex", async () => {
    mockedGetManagerLocale.mockResolvedValue("en");
    const enMeta = await generateMetadata();
    expect(enMeta).toEqual({
      title: getDictionary("en").auth.passwordReset.pageHeading,
      description: getDictionary("en").auth.passwordReset.step1Intro,
      robots: { index: false, follow: false },
    });

    const frMeta = await generateMetadata({
      searchParams: Promise.resolve({ locale: "fr" }),
    });
    expect(frMeta).toEqual({
      title: getDictionary("fr").auth.passwordReset.pageHeading,
      description: getDictionary("fr").auth.passwordReset.step1Intro,
      robots: { index: false, follow: false },
    });
  });
});
