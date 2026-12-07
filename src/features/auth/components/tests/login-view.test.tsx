import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LoginView } from "../login-view";
import { LoginErrorBanner, LoginNextInput } from "../login-error-banner";
import { getDictionary } from "@/domain/i18n";

describe("LoginErrorBanner", () => {
  it("renders nothing when error is not provided", () => {
    const { container } = render(<LoginErrorBanner />);
    expect(container.firstChild).toBeNull();
  });

  it("renders translated error alert for known error code", () => {
    render(<LoginErrorBanner error="denied" locale="en" />);
    const alert = screen.getByRole("alert");
    expect(alert).toBeDefined();
    expect(alert.textContent).toContain(getDictionary("en").auth.errors.denied);
    expect(screen.queryByTestId("login-error-signout-btn")).toBeNull();
  });

  it("renders no_access fallback message and Use another account action when email is omitted", () => {
    const { rerender } = render(<LoginErrorBanner error="no_access" locale="en" />);
    const enAlert = screen.getByRole("alert");
    expect(enAlert.textContent).toContain(getDictionary("en").auth.errors.no_access);
    const enBtn = screen.getByRole("button", { name: "Use another account" });
    expect(enBtn).toBeDefined();
    expect(enBtn.closest("form")).not.toBeNull();
    expect(enBtn.className).toContain("min-h-9");

    rerender(<LoginErrorBanner error="no_access" locale="fr" email="   " />);
    const frAlert = screen.getByRole("alert");
    expect(frAlert.textContent).toContain(getDictionary("fr").auth.errors.no_access);
    const frBtn = screen.getByRole("button", { name: "Utiliser un autre compte" });
    expect(frBtn).toBeDefined();
    expect(frBtn.getAttribute("data-testid")).toBe("login-error-signout-btn");
  });

  it("names the signed-in email in no_access banner in EN and FR when provided", () => {
    const { rerender } = render(
      <LoginErrorBanner error="no_access" locale="en" email="alex@example.com" />,
    );
    const enAlert = screen.getByRole("alert");
    expect(enAlert.textContent).toContain(
      "alex@example.com isn't linked to a FoodBiz business. Ask the business owner to send you an invitation, or use another account.",
    );
    expect(screen.getByRole("button", { name: "Use another account" })).toBeDefined();

    rerender(<LoginErrorBanner error="no_access" locale="fr" email="alex@example.com" />);
    const frAlert = screen.getByRole("alert");
    expect(frAlert.textContent).toContain(
      "alex@example.com n'est associé à aucun établissement FoodBiz. Demandez au propriétaire de vous envoyer une invitation, ou utilisez un autre compte.",
    );
    expect(screen.getByRole("button", { name: "Utiliser un autre compte" })).toBeDefined();
  });

  it.each([
    "invalid_credentials",
    "rate_limited",
    "invalid_code",
    "weak_password",
    "invitation_invalid",
    "invitation_expired",
    "invitation_email_mismatch",
    "invitation_already_member",
  ] as const)("renders EN and FR translated messages for %s", (code) => {
    const { rerender } = render(<LoginErrorBanner error={code} locale="en" />);
    expect(screen.getByRole("alert").textContent).toContain(getDictionary("en").auth.errors[code]);
    expect(screen.queryByTestId("login-error-signout-btn")).toBeNull();

    rerender(<LoginErrorBanner error={code} locale="fr" />);
    expect(screen.getByRole("alert").textContent).toContain(getDictionary("fr").auth.errors[code]);
  });

  it("never discloses the target email on invitation_email_mismatch", () => {
    render(
      <LoginErrorBanner error="invitation_email_mismatch" locale="en" email="secret@example.com" />,
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toContain("secret@example.com");
    expect(alert.textContent).toContain("the email address the invitation was sent to");
    expect(screen.queryByTestId("login-error-signout-btn")).toBeNull();
  });

  it("offers Use another account on invitation_already_member only when a signed-in email exists", () => {
    const { rerender } = render(
      <LoginErrorBanner
        error="invitation_already_member"
        locale="en"
        email="existing@example.com"
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      getDictionary("en").auth.errors.invitation_already_member,
    );
    expect(screen.getByTestId("login-error-signout-btn")).toBeDefined();

    rerender(<LoginErrorBanner error="invitation_already_member" locale="fr" email={null} />);
    expect(screen.getByRole("alert").textContent).toContain(
      getDictionary("fr").auth.errors.invitation_already_member,
    );
    expect(screen.queryByTestId("login-error-signout-btn")).toBeNull();
  });
});

describe("LoginNextInput", () => {
  it("renders nothing when next is null or omitted", () => {
    const { container } = render(<LoginNextInput />);
    expect(container.firstChild).toBeNull();
  });

  it("renders hidden input with next value", () => {
    const { container } = render(<LoginNextInput next="/manage/orders" />);
    const input = container.querySelector('input[name="next"]') as HTMLInputElement;
    expect(input).toBeDefined();
    expect(input.type).toBe("hidden");
    expect(input.value).toBe("/manage/orders");
  });
});

describe("LoginView", () => {
  it("renders Stitch mobile container, Google button first, 'or' divider, and password sign-in form", () => {
    render(<LoginView showDemoAccount={false} />);

    expect(screen.getByRole("heading", { name: /manager sign-in/i, level: 1 })).toBeDefined();
    expect(screen.getByText("Manager Portal")).toBeDefined();
    expect(screen.queryByRole("link", { name: /storefront/i })).toBeNull();
    const googleBtn = screen.getByRole("button", { name: /continue with google/i });
    const passwordForm = screen.getByTestId("password-sign-in-form");
    expect(googleBtn).toBeDefined();
    expect(passwordForm).toBeDefined();
    expect(
      googleBtn.compareDocumentPosition(passwordForm) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("or")).toBeDefined();
    expect(screen.getByTestId("link-forgot-password").getAttribute("href")).toBe(
      "/manage/login/password",
    );
    expect(screen.queryByText("System Online")).toBeNull();
    expect(screen.queryByText(/Latency/)).toBeNull();
  });

  it("renders demo button below the password form only when showDemoAccount is true", () => {
    const { rerender } = render(<LoginView showDemoAccount={false} next="/manage/orders" />);
    expect(screen.queryByRole("button", { name: /sign in as manager/i })).toBeNull();
    expect(screen.getByTestId("link-forgot-password").getAttribute("href")).toBe(
      "/manage/login/password?next=%2Fmanage%2Forders",
    );

    rerender(<LoginView showDemoAccount={true} />);
    const demoBtn = screen.getByRole("button", { name: /sign in as manager/i });
    const passwordForm = screen.getByTestId("password-sign-in-form");
    expect(demoBtn).toBeDefined();
    expect(
      passwordForm.compareDocumentPosition(demoBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders French copy on login view when locale is fr", () => {
    render(<LoginView locale="fr" showDemoAccount={false} />);
    const fr = getDictionary("fr");

    expect(screen.getByRole("heading", { name: fr.login.pageHeading, level: 1 })).toBeDefined();
    expect(screen.getByTestId("tab-sign-in").textContent).toBe(fr.login.signInTab);
    expect(screen.getByTestId("tab-sign-up").textContent).toBe(fr.login.signUpTab);
    expect(screen.getByText(fr.login.orDivider)).toBeDefined();
    expect(screen.getByRole("button", { name: fr.auth.signInSubmit })).toBeDefined();
    expect(screen.getByRole("link", { name: fr.auth.forgotOrAddPassword })).toBeDefined();
  });

  it("switches to Sign-up tab via click/mouseDown and keyboard, showing Google-only + 7-day notice and no email form", async () => {
    render(<LoginView showDemoAccount={true} next="/manage/orders" />);
    const en = getDictionary("en");

    const signInTab = screen.getByTestId("tab-sign-in");
    const signUpTab = screen.getByTestId("tab-sign-up");
    expect(signInTab.getAttribute("aria-selected")).toBe("true");
    expect(signUpTab.getAttribute("aria-selected")).toBe("false");
    expect(screen.getByTestId("panel-sign-in").getAttribute("data-state")).toBe("active");
    expect(screen.getByTestId("panel-sign-up").getAttribute("data-state")).toBe("inactive");
    expect(screen.getByTestId("panel-sign-up").hasAttribute("hidden")).toBe(true);
    expect(screen.queryByTestId("sign-up-invitation-notice")).toBeNull();

    // Credentials typed before switching tabs must survive the round trip.
    const typedEmail = "owner@example.com";
    fireEvent.change(screen.getByTestId("password-sign-in-email"), {
      target: { value: typedEmail },
    });

    // Switch via mouseDown (Radix Tabs trigger)
    fireEvent.mouseDown(signUpTab);
    expect(signUpTab.getAttribute("aria-selected")).toBe("true");
    expect(signInTab.getAttribute("aria-selected")).toBe("false");

    const signUpPanel = screen.getByTestId("panel-sign-up");
    expect(signUpPanel.getAttribute("data-state")).toBe("active");
    expect(signUpPanel.hasAttribute("hidden")).toBe(false);
    // The sign-in panel stays mounted (to keep typed credentials) but hidden.
    const signInPanel = screen.getByTestId("panel-sign-in");
    expect(signInPanel.getAttribute("data-state")).toBe("inactive");
    expect(signInPanel.className).toContain("data-[state=inactive]:hidden");
    expect(signUpPanel.querySelector('[data-testid="password-sign-in-form"]')).toBeNull();
    expect(signUpPanel.querySelector('[data-testid="btn-demo-sign-in"]')).toBeNull();
    expect(signUpPanel.querySelector('[data-testid="link-forgot-password"]')).toBeNull();
    expect(signUpPanel.querySelector('input[type="email"], input[type="password"]')).toBeNull();

    const notice = screen.getByTestId("sign-up-invitation-notice");
    expect(notice.textContent).toContain(
      "You must have received an invitation within the last 7 days",
    );
    expect(notice.textContent).toContain(en.login.signUpEmailMethodNote);

    const googleSignUpBtn = screen.getByTestId("btn-google-sign-up");
    expect(googleSignUpBtn.getAttribute("type")).toBe("submit");
    expect(googleSignUpBtn.getAttribute("aria-label")).toBe(en.auth.continueWithGoogle);
    const nextInput = googleSignUpBtn
      .closest("form")
      ?.querySelector('input[name="next"]') as HTMLInputElement | null;
    expect(nextInput?.value).toBe("/manage/orders");

    // Switch back via ArrowLeft on keyboard
    signUpTab.focus();
    fireEvent.keyDown(signUpTab, { key: "ArrowLeft" });
    await waitFor(() => expect(signInTab.getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByTestId("panel-sign-in").getAttribute("data-state")).toBe("active");
    expect((screen.getByTestId("password-sign-in-email") as HTMLInputElement).value).toBe(
      typedEmail,
    );
  });

  it("renders Sign-up view directly in EN and FR when initialMode is signup", () => {
    const { rerender } = render(<LoginView locale="en" initialMode="signup" />);
    const en = getDictionary("en");

    expect(screen.getByTestId("tab-sign-up").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: en.login.signUpHeading, level: 3 })).toBeDefined();
    expect(screen.getByTestId("sign-up-invitation-notice").textContent).toContain(
      en.login.signUpNotice,
    );
    expect(screen.getByTestId("btn-google-sign-up")).toBeDefined();
    expect(screen.getByTestId("panel-sign-in").getAttribute("data-state")).toBe("inactive");

    rerender(<LoginView locale="fr" initialMode="signup" />);
    const fr = getDictionary("fr");

    expect(screen.getByRole("heading", { name: fr.login.signUpHeading, level: 3 })).toBeDefined();
    expect(screen.getByTestId("sign-up-invitation-notice").textContent).toContain(
      fr.login.signUpNotice,
    );
    expect(screen.getByTestId("sign-up-invitation-notice").textContent).toContain(
      fr.login.signUpEmailMethodNote,
    );
    expect(screen.getByTestId("btn-google-sign-up").getAttribute("aria-label")).toBe(
      fr.auth.continueWithGoogle,
    );
    expect(screen.getByTestId("panel-sign-in").getAttribute("data-state")).toBe("inactive");
  });

  it("keeps the #512 no_access banner visible in Sign-up view as well", () => {
    render(
      <LoginView
        locale="en"
        initialMode="signup"
        error="no_access"
        noAccessEmail="prospect@example.com"
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("prospect@example.com isn't linked to a FoodBiz business.");
    expect(screen.getByTestId("login-error-signout-btn")).toBeDefined();
    expect(screen.getByTestId("panel-sign-up")).toBeDefined();
  });
});
