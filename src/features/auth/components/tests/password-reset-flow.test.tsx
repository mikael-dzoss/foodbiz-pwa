import { describe, expect, it, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PasswordResetFlow } from "../password-reset-flow";
import { type PasswordActionState } from "@/domain/auth-password";
import { getDictionary } from "@/domain/i18n";

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("PasswordResetFlow", () => {
  it("renders step 1 with email input, Send code button, and back link to /manage/login", () => {
    render(<PasswordResetFlow locale="en" next="/manage/orders" />);
    const dict = getDictionary("en");

    expect(
      screen.getByRole("heading", { name: dict.auth.passwordReset.pageHeading, level: 1 }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { name: dict.auth.passwordReset.step1Title, level: 3 }),
    ).toBeDefined();

    const emailInput = screen.getByTestId("password-reset-email") as HTMLInputElement;
    expect(emailInput.type).toBe("email");
    expect(emailInput.autocomplete).toBe("username");
    expect(emailInput.inputMode).toBe("email");

    expect(screen.getByRole("button", { name: dict.auth.passwordReset.sendCode })).toBeDefined();
    expect(screen.getByTestId("link-back-to-login").getAttribute("href")).toBe(
      "/manage/login?next=%2Fmanage%2Forders",
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows step 1 email field error without duplicate banner and focuses the invalid email input", async () => {
    const requestAction = vi.fn(async (): Promise<PasswordActionState> => {
      return {
        status: "error",
        error: "invalid_credentials",
        fieldErrors: { email: ["invalid_email"] },
      };
    });

    render(<PasswordResetFlow locale="en" requestAction={requestAction} />);
    const dict = getDictionary("en");

    fireEvent.submit(screen.getByTestId("password-reset-request-form"));

    const emailError = await screen.findByTestId("password-reset-email-field-error");
    expect(emailError.textContent).toBe(dict.auth.fieldErrors.invalid_email);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("password-reset-step1-error")).toBeNull();

    const emailInput = screen.getByTestId("password-reset-email");
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    expect(emailInput.getAttribute("aria-describedby")).toContain(emailError.id);
    await waitFor(() => expect(document.activeElement).toBe(emailInput));
  });

  it("shows and focuses step 1 banner for non-field errors", async () => {
    const requestAction = vi.fn(async (): Promise<PasswordActionState> => {
      return { status: "error", error: "rate_limited" };
    });

    render(<PasswordResetFlow locale="en" requestAction={requestAction} />);
    const dict = getDictionary("en");

    fireEvent.submit(screen.getByTestId("password-reset-request-form"));

    const alert = await screen.findByTestId("password-reset-step1-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain(dict.auth.errors.rate_limited);
    await waitFor(() => expect(document.activeElement).toBe(alert));
  });

  it("transitions to step 2 on code_sent, focuses step 2 heading, renders accessible-hidden username email input, and supports Use another email", async () => {
    const requestAction = vi.fn(async (_prev: PasswordActionState, formData: FormData) => {
      return {
        status: "code_sent",
        email: String(formData.get("email") ?? "")
          .trim()
          .toLowerCase(),
      } satisfies PasswordActionState;
    });

    render(<PasswordResetFlow locale="en" requestAction={requestAction} />);
    const dict = getDictionary("en");

    fireEvent.change(screen.getByTestId("password-reset-email"), {
      target: { value: "  Manager@Example.COM " },
    });
    fireEvent.submit(screen.getByTestId("password-reset-request-form"));

    const step2Heading = await screen.findByTestId("password-reset-step2-heading");
    expect(step2Heading.textContent).toBe(dict.auth.passwordReset.step2Title);
    expect(document.activeElement).toBe(step2Heading);

    expect(screen.getByTestId("password-reset-code-sent-notice").textContent).toBe(
      "If this address belongs to a manager account, we sent a 6-digit code. It is valid for 15 minutes. Check your spam folder.",
    );
    expect(screen.getByTestId("password-reset-sent-email").textContent).toBe("manager@example.com");

    const verifyEmail = screen.getByTestId("password-reset-verify-email") as HTMLInputElement;
    expect(verifyEmail.type).toBe("email");
    expect(verifyEmail.name).toBe("email");
    expect(verifyEmail.autocomplete).toBe("username");
    expect(verifyEmail.readOnly).toBe(true);
    expect(verifyEmail.tabIndex).toBe(-1);
    expect(verifyEmail.getAttribute("aria-hidden")).toBe("true");
    expect(verifyEmail.className).toContain("sr-only");
    expect(verifyEmail.value).toBe("manager@example.com");

    const resendHiddenEmail = screen
      .getByTestId("password-reset-resend-form")
      .querySelector('input[type="hidden"][name="email"]') as HTMLInputElement;
    expect(resendHiddenEmail).not.toBeNull();
    expect(resendHiddenEmail.value).toBe("manager@example.com");

    const codeInput = screen.getByTestId("password-reset-code") as HTMLInputElement;
    expect(codeInput.inputMode).toBe("numeric");
    expect(codeInput.autocomplete).toBe("one-time-code");
    expect(codeInput.maxLength).toBe(6);
    expect(codeInput.pattern).toBe("\\d{6}");

    // Clicking "Use another email" returns to step 1 and clears step 2 inputs
    fireEvent.change(codeInput, { target: { value: "123456" } });
    fireEvent.click(screen.getByTestId("password-reset-change-email"));
    expect(await screen.findByTestId("password-reset-step1")).toBeDefined();
    expect((screen.getByTestId("password-reset-email") as HTMLInputElement).value).toBe(
      "Manager@Example.COM",
    );
  });

  it("updates live password rule checklist states and polite summary without per-keystroke spam", async () => {
    const requestAction = vi.fn(async (): Promise<PasswordActionState> => ({
      status: "code_sent",
      email: "manager@example.com",
    }));

    render(<PasswordResetFlow locale="en" requestAction={requestAction} />);
    const dict = getDictionary("en");

    fireEvent.change(screen.getByTestId("password-reset-email"), {
      target: { value: "manager@example.com" },
    });
    fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    await screen.findByTestId("password-reset-step2");

    const liveSummary = screen.getByTestId("password-rules-live-summary");
    expect(liveSummary.getAttribute("aria-live")).toBe("polite");
    expect(liveSummary.textContent).toBe("");

    for (const rule of ["length", "lower", "upper", "digit", "symbol"] as const) {
      const item = screen.getByTestId(`password-rule-${rule}`);
      expect(item.getAttribute("data-met")).toBe("false");
      expect(item.textContent).toContain(dict.auth.passwordReset.ruleMissing);
    }

    const newPwInput = screen.getByTestId("password-reset-new-password");
    fireEvent.change(newPwInput, { target: { value: "abc" } });

    expect(screen.getByTestId("password-rule-lower").getAttribute("data-met")).toBe("true");
    expect(screen.getByTestId("password-rule-lower").textContent).toContain(
      dict.auth.passwordReset.ruleMet,
    );
    expect(screen.getByTestId("password-rule-upper").getAttribute("data-met")).toBe("false");
    expect(screen.getByTestId("password-rule-length").getAttribute("data-met")).toBe("false");
    expect(liveSummary.textContent).toBe(dict.auth.passwordReset.checklistIncomplete);

    // Changing length from 3 to 4 stays incomplete so summary text does not spam per keystroke
    fireEvent.change(newPwInput, { target: { value: "abcd" } });
    expect(liveSummary.textContent).toBe(dict.auth.passwordReset.checklistIncomplete);

    fireEvent.change(newPwInput, { target: { value: "StrongPass123!" } });
    for (const rule of ["length", "lower", "upper", "digit", "symbol"] as const) {
      const item = screen.getByTestId(`password-rule-${rule}`);
      expect(item.getAttribute("data-met")).toBe("true");
      expect(item.textContent).toContain(dict.auth.passwordReset.ruleMet);
    }
    expect(liveSummary.textContent).toBe(dict.auth.passwordReset.checklistComplete);
  });

  it("toggles visibility for new password and confirm password", async () => {
    const requestAction = vi.fn(async (): Promise<PasswordActionState> => ({
      status: "code_sent",
      email: "manager@example.com",
    }));

    render(<PasswordResetFlow locale="en" requestAction={requestAction} />);
    fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    await screen.findByTestId("password-reset-step2");

    const newPw = screen.getByTestId("password-reset-new-password") as HTMLInputElement;
    const newPwToggle = screen.getByTestId("password-reset-toggle-new-password");
    expect(newPw.autocomplete).toBe("new-password");
    expect(newPw.type).toBe("password");
    fireEvent.click(newPwToggle);
    expect(newPw.type).toBe("text");
    expect(newPwToggle.getAttribute("aria-pressed")).toBe("true");

    const confirmPw = screen.getByTestId("password-reset-confirm-password") as HTMLInputElement;
    const confirmToggle = screen.getByTestId("password-reset-toggle-confirm-password");
    expect(confirmPw.autocomplete).toBe("new-password");
    expect(confirmPw.type).toBe("password");
    fireEvent.click(confirmToggle);
    expect(confirmPw.type).toBe("text");
    expect(confirmToggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("disables Resend code for 60s with a visible countdown and restarts cooldown on resend", async () => {
    vi.useFakeTimers();
    const requestAction = vi.fn(async (): Promise<PasswordActionState> => ({
      status: "code_sent",
      email: "manager@example.com",
    }));

    render(<PasswordResetFlow locale="en" requestAction={requestAction} />);

    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    });

    const resendBtn = screen.getByTestId("password-reset-resend") as HTMLButtonElement;
    expect(resendBtn.disabled).toBe(true);
    expect(resendBtn.textContent).toBe("Resend code (60s)");

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(resendBtn.textContent).toBe("Resend code (59s)");
    expect(resendBtn.disabled).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(59_000);
    });
    expect(resendBtn.disabled).toBe(false);
    expect(resendBtn.textContent).toBe("Resend code");

    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-resend-form"));
    });

    expect(requestAction).toHaveBeenCalledTimes(2);
    expect(resendBtn.disabled).toBe(true);
    expect(resendBtn.textContent).toBe("Resend code (60s)");
    expect(document.activeElement).toBe(screen.getByTestId("password-reset-step2-heading"));
  });

  it("stays on step 2, keeps typed code and passwords, and shows inline error when resend returns rate_limited", async () => {
    vi.useFakeTimers();
    const requestAction = vi
      .fn<(prev: PasswordActionState, formData: FormData) => Promise<PasswordActionState>>()
      .mockResolvedValueOnce({ status: "code_sent", email: "manager@example.com" })
      .mockResolvedValueOnce({ status: "error", error: "rate_limited" });

    render(<PasswordResetFlow locale="en" requestAction={requestAction} />);
    const enDict = getDictionary("en");

    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    });

    const codeInput = screen.getByTestId("password-reset-code") as HTMLInputElement;
    const newPwInput = screen.getByTestId("password-reset-new-password") as HTMLInputElement;
    const confirmInput = screen.getByTestId("password-reset-confirm-password") as HTMLInputElement;
    fireEvent.change(codeInput, { target: { value: "123456" } });
    fireEvent.change(newPwInput, { target: { value: "StrongPass123!" } });
    fireEvent.change(confirmInput, { target: { value: "StrongPass123!" } });

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect((screen.getByTestId("password-reset-resend") as HTMLButtonElement).disabled).toBe(false);

    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-resend-form"));
    });

    expect(screen.getByTestId("password-reset-step2")).toBeDefined();
    expect(screen.queryByTestId("password-reset-step1")).toBeNull();
    expect(codeInput.value).toBe("123456");
    expect(newPwInput.value).toBe("StrongPass123!");
    expect(confirmInput.value).toBe("StrongPass123!");

    const resendError = screen.getByTestId("password-reset-resend-error");
    expect(resendError.getAttribute("role")).toBe("alert");
    expect(resendError.textContent).toContain(enDict.auth.errors.rate_limited);
    expect(document.activeElement).toBe(resendError);
  });

  it("focuses first invalid input without banner on step 2 field errors, and shows focused banner on non-field errors", async () => {
    let resolveReset!: (state: PasswordActionState) => void;
    const requestAction = vi.fn(async (): Promise<PasswordActionState> => ({
      status: "code_sent",
      email: "manager@example.com",
    }));
    const resetAction = vi.fn(
      () =>
        new Promise<PasswordActionState>((resolve) => {
          resolveReset = resolve;
        }),
    );

    const { rerender } = render(
      <PasswordResetFlow locale="en" requestAction={requestAction} resetAction={resetAction} />,
    );
    const enDict = getDictionary("en");

    fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    await screen.findByTestId("password-reset-step2");

    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    });
    const pendingBtn = await screen.findByRole("button", {
      name: enDict.auth.passwordReset.settingPassword,
    });
    expect((pendingBtn as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      resolveReset({
        status: "error",
        error: "weak_password",
        fieldErrors: {
          code: ["invalid_code"],
          password: ["password_missing_symbol"],
          confirm: ["password_mismatch"],
        },
      });
    });

    // Field errors show next to fields, NO banner rendered, focus moves to first invalid input (code)
    const codeError = await screen.findByTestId("password-reset-code-field-error");
    expect(codeError.textContent).toBe(enDict.auth.fieldErrors.invalid_code);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("password-reset-step2-error")).toBeNull();
    expect(screen.getByTestId("password-reset-new-password-field-error").textContent).toBe(
      enDict.auth.fieldErrors.password_missing_symbol,
    );
    expect(screen.getByTestId("password-reset-confirm-password-field-error").textContent).toBe(
      enDict.auth.fieldErrors.password_mismatch,
    );
    expect(document.activeElement).toBe(screen.getByTestId("password-reset-code"));

    // When only password (not code) has a field error, focus moves to new password input
    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    });
    await act(async () => {
      resolveReset({
        status: "error",
        error: "weak_password",
        fieldErrors: { password: ["password_too_short"] },
      });
    });
    await screen.findByTestId("password-reset-new-password-field-error");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("password-reset-new-password"));

    // When only confirm has a field error, focus moves to confirm password input
    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    });
    await act(async () => {
      resolveReset({
        status: "error",
        error: "weak_password",
        fieldErrors: { confirm: ["password_mismatch"] },
      });
    });
    await screen.findByTestId("password-reset-confirm-password-field-error");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("password-reset-confirm-password"));

    // Switch to FR and test non-field errors (invalid_code + rate_limited) show and focus banner
    rerender(
      <PasswordResetFlow locale="fr" requestAction={requestAction} resetAction={resetAction} />,
    );
    const frDict = getDictionary("fr");

    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    });
    await act(async () => {
      resolveReset({ status: "error", error: "invalid_code" });
    });
    const invalidCodeAlert = await screen.findByTestId("password-reset-step2-error");
    expect(invalidCodeAlert.getAttribute("role")).toBe("alert");
    expect(invalidCodeAlert.textContent).toContain(frDict.auth.errors.invalid_code);
    expect(document.activeElement).toBe(invalidCodeAlert);

    await act(async () => {
      fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    });
    await act(async () => {
      resolveReset({ status: "error", error: "rate_limited" });
    });
    await waitFor(() => {
      expect(screen.getByTestId("password-reset-step2-error").textContent).toContain(
        frDict.auth.errors.rate_limited,
      );
    });
  });

  it("maps every password field error code in FR and clears step 2 error on Use another email", async () => {
    const requestAction = vi.fn(async (): Promise<PasswordActionState> => ({
      status: "code_sent",
      email: "manager@example.com",
    }));
    let nextState: PasswordActionState = { status: "idle" };
    const resetAction = vi.fn(async () => nextState);

    render(
      <PasswordResetFlow locale="fr" requestAction={requestAction} resetAction={resetAction} />,
    );
    const frDict = getDictionary("fr");

    fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    await screen.findByTestId("password-reset-step2");

    const passwordCodes = [
      "password_too_short",
      "password_too_long",
      "password_missing_lower",
      "password_missing_upper",
      "password_missing_digit",
      "password_missing_symbol",
    ] as const;

    for (const code of passwordCodes) {
      nextState = {
        status: "error",
        error: "weak_password",
        fieldErrors: { password: [code] },
      };
      fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
      await waitFor(() => {
        expect(screen.getByTestId("password-reset-new-password-field-error").textContent).toBe(
          frDict.auth.fieldErrors[code],
        );
      });
      expect(screen.queryByRole("alert")).toBeNull();
    }

    // Non-field auth_failed shows banner and is cleared on Use another email
    nextState = { status: "error", error: "auth_failed" };
    fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(frDict.auth.errors.auth_failed);
    });

    fireEvent.click(screen.getByTestId("password-reset-change-email"));
    await screen.findByTestId("password-reset-step1");
    fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    await screen.findByTestId("password-reset-step2");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
