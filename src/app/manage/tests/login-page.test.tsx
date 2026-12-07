import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import ManagerLoginPage from "../login/page";
import { getDictionary } from "@/domain/i18n";

const mockGetUser = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
  })),
}));

vi.mock("next/server", () => ({
  connection: vi.fn(async () => {}),
}));

describe("ManagerLoginPage", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("NODE_ENV", "development");
    mockGetUser.mockReset();
  });

  it("renders manager sign-in heading, demo button, and active Google sign-in button in mock development", async () => {
    const jsx = await ManagerLoginPage();
    render(jsx);

    const heading = screen.getByRole("heading", {
      name: /manager sign-in/i,
      level: 1,
    });
    expect(heading).toBeDefined();

    const submitBtn = screen.getByRole("button", {
      name: /sign in as manager/i,
    });
    expect(submitBtn).toBeDefined();
    expect(submitBtn.getAttribute("id")).toBe("sign-in-submit-btn");

    const googleBtn = screen.getByRole("button", {
      name: /continue with google/i,
    });
    expect(googleBtn).toBeDefined();
    expect(googleBtn.getAttribute("id")).toBe("google-sign-in-btn");
    expect(googleBtn.hasAttribute("disabled")).toBe(false);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  describe("M5: environment-based demo account button gating", () => {
    it("renders demo button and divider when DATA_SOURCE is mock and NODE_ENV is development", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      vi.stubEnv("NODE_ENV", "development");

      const jsx = await ManagerLoginPage();
      render(jsx);

      expect(screen.getByRole("button", { name: /sign in as manager/i })).toBeDefined();
      expect(screen.getByText(/or for development/i)).toBeDefined();
    });

    it("hides demo button and divider when DATA_SOURCE is supabase", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NODE_ENV", "development");

      const jsx = await ManagerLoginPage();
      render(jsx);

      expect(screen.queryByRole("button", { name: /sign in as manager/i })).toBeNull();
      expect(screen.queryByText(/or for development/i)).toBeNull();
      // Google button remains visible
      expect(screen.getByRole("button", { name: /continue with google/i })).toBeDefined();
    });

    it("hides demo button and divider in production", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NODE_ENV", "production");

      const jsx = await ManagerLoginPage();
      render(jsx);

      expect(screen.queryByRole("button", { name: /sign in as manager/i })).toBeNull();
      expect(screen.queryByText(/or for development/i)).toBeNull();
    });
  });

  describe("translated error states via searchParams promise", () => {
    const errorCases = [
      {
        code: "cancelled",
        en: getDictionary("en").auth.errors.cancelled,
        fr: getDictionary("fr").auth.errors.cancelled,
      },
      {
        code: "denied",
        en: getDictionary("en").auth.errors.denied,
        fr: getDictionary("fr").auth.errors.denied,
      },
      {
        code: "no_access",
        en: getDictionary("en").auth.errors.no_access,
        fr: getDictionary("fr").auth.errors.no_access,
      },
      {
        code: "auth_failed",
        en: getDictionary("en").auth.errors.auth_failed,
        fr: getDictionary("fr").auth.errors.auth_failed,
      },
      {
        code: "invitation_invalid",
        en: getDictionary("en").auth.errors.invitation_invalid,
        fr: getDictionary("fr").auth.errors.invitation_invalid,
      },
      {
        code: "invitation_expired",
        en: getDictionary("en").auth.errors.invitation_expired,
        fr: getDictionary("fr").auth.errors.invitation_expired,
      },
      {
        code: "invitation_email_mismatch",
        en: getDictionary("en").auth.errors.invitation_email_mismatch,
        fr: getDictionary("fr").auth.errors.invitation_email_mismatch,
      },
      {
        code: "invitation_already_member",
        en: getDictionary("en").auth.errors.invitation_already_member,
        fr: getDictionary("fr").auth.errors.invitation_already_member,
      },
    ] as const;

    errorCases.forEach(({ code, en, fr }) => {
      it(`renders translated error message for "${code}" in English`, async () => {
        const jsx = await ManagerLoginPage({
          searchParams: Promise.resolve({ error: code, locale: "en" }),
        });
        render(jsx);

        const alert = screen.getByRole("alert");
        expect(alert).toBeDefined();
        expect(alert.getAttribute("data-testid")).toBe("login-error-alert");
        expect(alert.textContent).toContain(en);
      });

      it(`renders translated error message for "${code}" in French`, async () => {
        const jsx = await ManagerLoginPage({
          searchParams: Promise.resolve({ error: code, locale: "fr" }),
        });
        render(jsx);

        const alert = screen.getByRole("alert");
        expect(alert).toBeDefined();
        expect(alert.getAttribute("data-testid")).toBe("login-error-alert");
        expect(alert.textContent).toContain(fr);
      });
    });

    it("renders Use another account button inside no_access alert", async () => {
      const jsx = await ManagerLoginPage({
        searchParams: Promise.resolve({ error: "no_access", locale: "en" }),
      });
      render(jsx);

      const signoutBtn = screen.getByTestId("login-error-signout-btn");
      expect(signoutBtn).toBeDefined();
      expect(signoutBtn.textContent).toBe("Use another account");
    });

    it("reads the signed-in email from the Supabase session on no_access without reading it from the URL", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NODE_ENV", "production");
      mockGetUser.mockResolvedValue({
        data: { user: { id: "u-1", email: "outsider@example.com" } },
      });

      const jsx = await ManagerLoginPage({
        searchParams: Promise.resolve({ error: "no_access", locale: "en" }),
      });
      render(jsx);

      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain(
        "outsider@example.com isn't linked to a FoodBiz business.",
      );
      expect(screen.getByRole("button", { name: "Use another account" })).toBeDefined();
    });

    it("falls back to the generic no_access copy when Supabase session has no email", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NODE_ENV", "production");
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const jsx = await ManagerLoginPage({
        searchParams: Promise.resolve({ error: "no_access", locale: "fr" }),
      });
      render(jsx);

      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain(getDictionary("fr").auth.errors.no_access);
      expect(screen.getByRole("button", { name: "Utiliser un autre compte" })).toBeDefined();
    });

    it("renders Use another account on invitation_already_member when signed in via Supabase", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("NODE_ENV", "production");
      mockGetUser.mockResolvedValue({
        data: { user: { id: "u-1", email: "member-other@example.com" } },
      });

      const jsx = await ManagerLoginPage({
        searchParams: Promise.resolve({ error: "invitation_already_member", locale: "en" }),
      });
      render(jsx);

      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain(
        getDictionary("en").auth.errors.invitation_already_member,
      );
      expect(screen.getByRole("button", { name: "Use another account" })).toBeDefined();
    });

    it("falls back to auth_failed translation for unrecognized error code", async () => {
      const jsx = await ManagerLoginPage({
        searchParams: Promise.resolve({ error: "unrecognized_oauth_code", locale: "en" }),
      });
      render(jsx);

      const alert = screen.getByRole("alert");
      expect(alert).toBeDefined();
      expect(alert.textContent).toContain(getDictionary("en").auth.errors.auth_failed);
    });
  });

  it("selects the Sign-up view when ?mode=signup is passed", async () => {
    const jsx = await ManagerLoginPage({
      searchParams: Promise.resolve({ mode: "signup", locale: "fr" }),
    });
    render(jsx);

    expect(screen.getByTestId("tab-sign-up").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("panel-sign-up")).toBeDefined();
    expect(screen.getByTestId("sign-up-invitation-notice").textContent).toContain(
      getDictionary("fr").login.signUpNotice,
    );
    expect(screen.getByTestId("panel-sign-in").getAttribute("data-state")).toBe("inactive");
  });
});
