import { Suspense, isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import * as pageModule from "../invite/accept/page";
import InviteAcceptLoading from "../invite/accept/loading";
import InviteAcceptError from "../invite/accept/error";
import { getDictionary, interpolate } from "@/domain/i18n";
import { INVITE_TOKEN_COOKIE_NAME } from "@/domain/invitations";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

const ManageInviteAcceptPage = pageModule.default;
const generateMetadata = pageModule.generateMetadata;

const mockReportClientError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/monitoring/client-report", () => ({
  reportClientError: mockReportClientError,
}));

const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    mockRedirect(url);
    throw new Error(`REDIRECT:${url}`);
  },
}));

const mockConnection = vi.fn(async () => {});
vi.mock("next/server", () => ({
  connection: () => mockConnection(),
}));

const mockCookiesGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (...args: unknown[]) => mockCookiesGet(...args),
    }),
}));

const mockPreviewInvitationByToken = vi.fn();
vi.mock("@/features/auth/accept-invitation", () => ({
  previewInvitationByToken: (...args: unknown[]) => mockPreviewInvitationByToken(...args),
}));

vi.mock("@/features/auth/password-actions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/password-actions")>();
  return {
    ...actual,
    inviteSignUpAction: vi.fn(),
    resendInviteSignupCodeAction: vi.fn(),
    verifyInviteSignupCodeAction: vi.fn(),
  };
});

const mockedGetManagerLocale = vi.mocked(getManagerLocale);

async function resolveSuspenseContent(pageElement: ReactElement): Promise<ReactElement> {
  expect(pageElement.type).toBe(Suspense);
  const { children } = pageElement.props as { children: ReactElement };
  expect(isValidElement(children)).toBe(true);
  const asyncChild = children.type as (props: unknown) => Promise<ReactElement>;
  return asyncChild(children.props);
}

const VALID_TOKEN = "0123456789abcdef".repeat(4);
const VALID_PREVIEW = {
  email: "invitee@example.com",
  role: "manager" as const,
  businessName: "Atelier Saveurs",
  expiresAt: "2026-12-14T10:00:00.000Z",
};

describe("ManageInviteAcceptPage (/manage/invite/accept)", () => {
  beforeEach(() => {
    mockRedirect.mockReset();
    mockCookiesGet.mockReset();
    mockPreviewInvitationByToken.mockReset();
    mockedGetManagerLocale.mockResolvedValue("en");
  });

  afterEach(() => {
    mockedGetManagerLocale.mockResolvedValue("en");
  });

  it("wraps async request reads in Suspense with an AuthPageShell skeleton fallback and drops instant=false", () => {
    expect("instant" in pageModule).toBe(false);
    const tree = ManageInviteAcceptPage();
    expect(isValidElement(tree)).toBe(true);
    expect((tree as ReactElement).type).toBe(Suspense);

    const { fallback } = (tree as ReactElement).props as { fallback: ReactElement };
    render(fallback);
    expect(screen.getByTestId("invite-accept-loading")).toBeDefined();
    expect(screen.getByText(getDictionary("en").common.loading)).toBeDefined();
    expect(mockCookiesGet).not.toHaveBeenCalled();
  });

  it("redirects to /manage/login when the invite cookie is absent", async () => {
    mockCookiesGet.mockReturnValue(undefined);

    await expect(resolveSuspenseContent(ManageInviteAcceptPage())).rejects.toThrow(
      "REDIRECT:/manage/login",
    );
    expect(mockPreviewInvitationByToken).not.toHaveBeenCalled();
  });

  it("redirects to /manage/login?error=invitation_invalid when token is malformed or preview is null", async () => {
    mockCookiesGet.mockReturnValue({ value: "bad-token" });
    mockPreviewInvitationByToken.mockResolvedValueOnce(null);

    await expect(resolveSuspenseContent(ManageInviteAcceptPage())).rejects.toThrow(
      "REDIRECT:/manage/login?error=invitation_invalid",
    );

    mockCookiesGet.mockReturnValue({ value: VALID_TOKEN });
    mockPreviewInvitationByToken.mockResolvedValueOnce(null);

    await expect(resolveSuspenseContent(ManageInviteAcceptPage())).rejects.toThrow(
      "REDIRECT:/manage/login?error=invitation_invalid",
    );
    expect(mockPreviewInvitationByToken).toHaveBeenCalledWith(VALID_TOKEN);
  });

  it("renders InviteAcceptView in EN and FR without ever exposing the raw invite token", async () => {
    mockCookiesGet.mockImplementation((name: string) =>
      name === INVITE_TOKEN_COOKIE_NAME ? { value: VALID_TOKEN } : undefined,
    );
    mockPreviewInvitationByToken.mockResolvedValue(VALID_PREVIEW);

    const enJsx = await resolveSuspenseContent(ManageInviteAcceptPage());
    const { container } = render(enJsx);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", {
        name: interpolate(getDictionary("en").auth.inviteAccept.pageHeading, {
          businessName: "Atelier Saveurs",
        }),
        level: 1,
      }),
    ).toBeDefined();
    expect(screen.getByText("invitee@example.com")).toBeDefined();
    expect(container.innerHTML).not.toContain(VALID_TOKEN);

    mockedGetManagerLocale.mockResolvedValue("fr");
    const frJsx = await resolveSuspenseContent(
      ManageInviteAcceptPage({
        searchParams: Promise.resolve({ locale: "fr" }),
      }),
    );
    render(frJsx);
    expect(
      screen.getByRole("heading", {
        name: interpolate(getDictionary("fr").auth.inviteAccept.pageHeading, {
          businessName: "Atelier Saveurs",
        }),
        level: 1,
      }),
    ).toBeDefined();
  });

  it("generates EN/FR metadata with robots noindex and business name when preview is available", async () => {
    mockCookiesGet.mockReturnValue({ value: VALID_TOKEN });
    mockPreviewInvitationByToken.mockResolvedValueOnce(VALID_PREVIEW);

    const enMeta = await generateMetadata();
    expect(enMeta).toEqual({
      title: interpolate(getDictionary("en").auth.inviteAccept.pageHeading, {
        businessName: "Atelier Saveurs",
      }),
      robots: { index: false, follow: false },
    });

    mockCookiesGet.mockReturnValue(undefined);
    const frFallback = await generateMetadata({
      searchParams: Promise.resolve({ locale: "fr" }),
    });
    expect(frFallback).toEqual({
      title: getDictionary("fr").login.pageHeading,
      robots: { index: false, follow: false },
    });
  });

  it("renders loading and error boundaries for /manage/invite/accept cleanly", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { unmount } = render(<InviteAcceptLoading />);
    expect(screen.getByTestId("invite-accept-loading").getAttribute("role")).toBe("status");
    unmount();

    const retry = vi.fn();
    const error = Object.assign(new Error("raw internal error"), { digest: "err-523" });
    render(<InviteAcceptError error={error} retry={retry} />);

    expect(mockReportClientError).toHaveBeenCalledWith(error, "manage-invite-accept");
    expect(document.body.textContent).not.toContain("raw internal error");
    expect(screen.getByTestId("invite-accept-error-ref").textContent).toContain("err-523");
    expect(screen.getByTestId("invite-accept-error-login").getAttribute("href")).toBe(
      "/manage/login",
    );
    fireEvent.click(screen.getByTestId("error-state-retry"));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
