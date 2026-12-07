import { describe, expect, it, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { InviteAcceptView } from "../invite-accept-view";
import type { PasswordActionState } from "@/domain/auth-password";
import { getDictionary, interpolate } from "@/domain/i18n";
import { RESEND_COOLDOWN_SECONDS } from "../password-ui-helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const DEFAULT_PROPS = {
  email: "invitee@example.com",
  role: "manager" as const,
  businessName: "Atelier Saveurs",
  locale: "en" as const,
};

describe("InviteAcceptView", () => {
  it("renders choice view in English and French with business name, role, email, and auth options", () => {
    const { rerender } = render(<InviteAcceptView {...DEFAULT_PROPS} />);
    const en = getDictionary("en");

    expect(
      screen.getByRole("heading", {
        name: interpolate(en.auth.inviteAccept.pageHeading, {
          businessName: "Atelier Saveurs",
        }),
        level: 1,
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", {
        name: interpolate(en.auth.inviteAccept.title, {
          businessName: "Atelier Saveurs",
        }),
        level: 3,
      }),
    ).toBeDefined();
    expect(screen.getByText("Accept your invitation as a manager.")).toBeDefined();
    expect(screen.getByText("Accept your invitation as a manager.").className).toContain(
      "text-body-sm",
    );
    const hint = screen.getByText(en.auth.inviteAccept.alreadyHaveAccountHint);
    expect(hint.className).toContain("text-caption");
    expect(hint.querySelector("svg")).toBeNull();
    expect(screen.getByTestId("invite-accept-email").textContent).toBe("invitee@example.com");
    const googleBtn = screen.getByTestId("invite-google-btn");
    expect(googleBtn).toBeDefined();
    expect(googleBtn.getAttribute("aria-label")).toBeNull();
    expect(screen.getByTestId("invite-choose-password")).toBeDefined();
    expect(screen.getByTestId("invite-login-link").getAttribute("href")).toBe("/manage/login");
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(<InviteAcceptView {...DEFAULT_PROPS} role="staff" locale="fr" />);
    const fr = getDictionary("fr");
    expect(
      screen.getByRole("heading", {
        name: interpolate(fr.auth.inviteAccept.pageHeading, {
          businessName: "Atelier Saveurs",
        }),
        level: 1,
      }),
    ).toBeDefined();
    expect(screen.getByText(/membre du personnel/i)).toBeDefined();
    expect(screen.getByRole("button", { name: fr.auth.continueWithGoogle })).toBeDefined();
    expect(
      screen.getByRole("button", { name: fr.auth.inviteAccept.createPasswordOption }),
    ).toBeDefined();
  });

  it("opens create-password step with locked username email, live checklist, password toggles, and back button", async () => {
    render(<InviteAcceptView {...DEFAULT_PROPS} />);

    fireEvent.click(screen.getByTestId("invite-choose-password"));

    const heading = await screen.findByTestId("invite-password-heading");
    await waitFor(() => expect(document.activeElement).toBe(heading));

    const emailInput = screen.getByTestId("invite-signup-email") as HTMLInputElement;
    expect(emailInput.value).toBe("invitee@example.com");
    expect(emailInput.readOnly).toBe(true);
    expect(emailInput.getAttribute("aria-readonly")).toBe("true");
    expect(emailInput.autocomplete).toBe("username");

    const pwInput = screen.getByTestId("invite-signup-password") as HTMLInputElement;
    expect(pwInput.type).toBe("password");
    expect(pwInput.autocomplete).toBe("new-password");

    expect(screen.getByTestId("password-rule-length").getAttribute("data-met")).toBe("false");
    fireEvent.change(pwInput, { target: { value: "StrongPass123!" } });
    expect(screen.getByTestId("password-rule-length").getAttribute("data-met")).toBe("true");
    expect(screen.getByTestId("password-rule-lower").getAttribute("data-met")).toBe("true");
    expect(screen.getByTestId("password-rule-upper").getAttribute("data-met")).toBe("true");
    expect(screen.getByTestId("password-rule-digit").getAttribute("data-met")).toBe("true");
    expect(screen.getByTestId("password-rule-symbol").getAttribute("data-met")).toBe("true");

    fireEvent.click(screen.getByTestId("invite-signup-toggle-password"));
    expect(pwInput.type).toBe("text");

    fireEvent.click(screen.getByTestId("invite-back-to-choices"));
    expect(screen.getByTestId("invite-choice-step")).toBeDefined();
    const choiceHeading = screen.getByTestId("invite-choice-heading");
    expect(choiceHeading.tabIndex).toBe(-1);
    await waitFor(() => expect(document.activeElement).toBe(choiceHeading));
  });

  it("displays field validation errors on password/confirm without duplicate banner and focuses first invalid input", async () => {
    const signUpAction = vi
      .fn()
      .mockResolvedValueOnce({
        status: "error",
        error: "weak_password",
        fieldErrors: { password: ["password_too_short"] },
      } satisfies PasswordActionState)
      .mockResolvedValueOnce({
        status: "error",
        error: "weak_password",
        fieldErrors: { confirm: ["password_mismatch"] },
      } satisfies PasswordActionState);

    render(<InviteAcceptView {...DEFAULT_PROPS} signUpAction={signUpAction} />);
    const en = getDictionary("en");

    fireEvent.click(screen.getByTestId("invite-choose-password"));
    fireEvent.submit(screen.getByTestId("invite-signup-form"));

    const pwError = await screen.findByTestId("invite-signup-password-field-error");
    expect(pwError.textContent).toBe(en.auth.fieldErrors.password_too_short);
    expect(screen.queryByTestId("invite-signup-error")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("invite-signup-password")),
    );

    fireEvent.submit(screen.getByTestId("invite-signup-form"));
    const confirmError = await screen.findByTestId("invite-signup-confirm-field-error");
    expect(confirmError.textContent).toBe(en.auth.fieldErrors.password_mismatch);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("invite-signup-confirm")),
    );
  });

  it("shows focused account_already_exists warning with Google and password sign-in alternatives", async () => {
    const signUpAction = vi.fn(async (): Promise<PasswordActionState> => {
      return { status: "error", error: "account_already_exists" };
    });

    render(<InviteAcceptView {...DEFAULT_PROPS} signUpAction={signUpAction} />);
    const en = getDictionary("en");

    fireEvent.click(screen.getByTestId("invite-choose-password"));
    fireEvent.submit(screen.getByTestId("invite-signup-form"));

    const alert = await screen.findByTestId("invite-account-exists-alert");
    expect(alert.getAttribute("role")).toBeNull();
    expect(alert.textContent).toContain(en.auth.errors.account_already_exists);
    await waitFor(() => expect(document.activeElement).toBe(alert));

    const existingGoogleBtn = screen.getByTestId("invite-existing-google-btn");
    expect(existingGoogleBtn).toBeDefined();
    expect(existingGoogleBtn.getAttribute("aria-label")).toBeNull();
    expect(screen.getByTestId("invite-existing-login-link").getAttribute("href")).toBe(
      "/manage/login",
    );
  });

  it("shows and focuses generic banner on rate_limited signup error", async () => {
    const signUpAction = vi.fn(async (): Promise<PasswordActionState> => {
      return { status: "error", error: "rate_limited" };
    });

    render(<InviteAcceptView {...DEFAULT_PROPS} signUpAction={signUpAction} />);
    const en = getDictionary("en");

    fireEvent.click(screen.getByTestId("invite-choose-password"));
    fireEvent.submit(screen.getByTestId("invite-signup-form"));

    const alert = await screen.findByTestId("invite-signup-error");
    expect(alert.getAttribute("role")).toBeNull();
    expect(alert.textContent).toContain(en.auth.errors.rate_limited);
    await waitFor(() => expect(document.activeElement).toBe(alert));
  });

  it("transitions to OTP verification step on code_sent, verifies code errors, and enforces resend cooldown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const signUpAction = vi.fn(async (): Promise<PasswordActionState> => {
      return { status: "code_sent", email: "invitee@example.com" };
    });
    const verifyCodeAction = vi
      .fn()
      .mockResolvedValueOnce({
        status: "error",
        error: "invalid_code",
        fieldErrors: { code: ["invalid_code"] },
      } satisfies PasswordActionState)
      .mockResolvedValueOnce({
        status: "error",
        error: "invalid_code",
      } satisfies PasswordActionState);
    const resendCodeAction = vi.fn(async (): Promise<PasswordActionState> => {
      return { status: "error", error: "rate_limited" };
    });

    render(
      <InviteAcceptView
        {...DEFAULT_PROPS}
        signUpAction={signUpAction}
        verifyCodeAction={verifyCodeAction}
        resendCodeAction={resendCodeAction}
      />,
    );
    const en = getDictionary("en");

    fireEvent.click(screen.getByTestId("invite-choose-password"));
    fireEvent.submit(screen.getByTestId("invite-signup-form"));

    const verifyHeading = await screen.findByTestId("invite-verify-heading");
    await waitFor(() => expect(document.activeElement).toBe(verifyHeading));
    const initialNotice = screen.getByTestId("invite-code-sent-notice");
    expect(initialNotice.getAttribute("role")).toBe("status");
    expect(initialNotice.textContent).toContain("invitee@example.com");

    const codeInput = screen.getByTestId("invite-verify-code") as HTMLInputElement;
    expect(codeInput.inputMode).toBe("numeric");
    expect(codeInput.autocomplete).toBe("one-time-code");
    expect(codeInput.maxLength).toBe(6);

    const resendBtn = screen.getByTestId("invite-resend-btn") as HTMLButtonElement;
    expect(resendBtn.disabled).toBe(true);
    expect(resendBtn.textContent).toContain(String(RESEND_COOLDOWN_SECONDS));

    // Malformed code returns fieldError and focuses code input without duplicate alert.
    fireEvent.submit(screen.getByTestId("invite-verify-form"));
    const codeError = await screen.findByTestId("invite-verify-code-field-error");
    expect(codeError.textContent).toBe(en.auth.fieldErrors.invalid_code);
    expect(screen.queryByTestId("invite-verify-error")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(codeInput));

    // Wrong 6-digit OTP shows focused banner error with role="none" to avoid double announcement.
    fireEvent.change(codeInput, { target: { value: "123456" } });
    fireEvent.submit(screen.getByTestId("invite-verify-form"));
    const verifyAlert = await screen.findByTestId("invite-verify-error");
    expect(verifyAlert.getAttribute("role")).toBeNull();
    expect(verifyAlert.textContent).toContain(en.auth.errors.invalid_code);
    await waitFor(() => expect(document.activeElement).toBe(verifyAlert));

    // Advance cooldown so resend unlocks, submit resend, observe focused resend error alert.
    await act(async () => {
      vi.advanceTimersByTime(RESEND_COOLDOWN_SECONDS * 1000);
    });
    expect(resendBtn.disabled).toBe(false);
    fireEvent.submit(screen.getByTestId("invite-resend-form"));
    const resendAlert = await screen.findByTestId("invite-resend-error");
    expect(resendAlert.getAttribute("role")).toBeNull();
    expect(resendAlert.textContent).toContain(en.auth.errors.rate_limited);
    await waitFor(() => expect(document.activeElement).toBe(resendAlert));
  });

  it("remounts status notice and keeps focus off verify heading on successful resend", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const signUpAction = vi.fn(async (): Promise<PasswordActionState> => {
      return { status: "code_sent", email: "invitee@example.com" };
    });
    const resendCodeAction = vi.fn(async (): Promise<PasswordActionState> => {
      return { status: "code_sent", email: "invitee@example.com" };
    });

    render(
      <InviteAcceptView
        {...DEFAULT_PROPS}
        signUpAction={signUpAction}
        resendCodeAction={resendCodeAction}
      />,
    );

    fireEvent.click(screen.getByTestId("invite-choose-password"));
    fireEvent.submit(screen.getByTestId("invite-signup-form"));

    const verifyHeading = await screen.findByTestId("invite-verify-heading");
    await waitFor(() => expect(document.activeElement).toBe(verifyHeading));
    const noticeBefore = screen.getByTestId("invite-code-sent-notice");

    await act(async () => {
      vi.advanceTimersByTime(RESEND_COOLDOWN_SECONDS * 1000);
    });

    const resendBtn = screen.getByTestId("invite-resend-btn");
    resendBtn.focus();
    fireEvent.submit(screen.getByTestId("invite-resend-form"));

    await waitFor(() => expect(resendCodeAction).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      const noticeAfter = screen.getByTestId("invite-code-sent-notice");
      expect(noticeAfter).not.toBe(noticeBefore);
      expect(noticeAfter.getAttribute("role")).toBe("status");
    });
    expect(document.activeElement).not.toBe(verifyHeading);
  });
});
