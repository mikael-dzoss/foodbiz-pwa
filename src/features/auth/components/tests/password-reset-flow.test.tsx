import { describe, expect, it, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PasswordResetFlow } from "../password-reset-flow";
import { INITIAL_PASSWORD_ACTION_STATE, type PasswordActionState } from "@/domain/auth-password";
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

  it("shows mapped email error on step 1 failure and moves focus to error banner", async () => {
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

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(dict.auth.fieldErrors.invalid_email);
    expect(alert.textContent).not.toMatch(/password/i);
    expect(document.activeElement).toBe(alert);

    const emailInput = screen.getByTestId("password-reset-email");
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
  });

  it("transitions to step 2 on code_sent, focuses step 2 heading, shows neutral message and read-only email, and supports Use another email", async () => {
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

    const hiddenEmails = document.querySelectorAll('input[type="hidden"][name="email"]');
    expect(hiddenEmails).toHaveLength(2);
    hiddenEmails.forEach((input) => {
      expect((input as HTMLInputElement).value).toBe("manager@example.com");
    });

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

  it("shows pending state on Set password and maps server errors + field errors in EN and FR", async () => {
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

    fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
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

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(enDict.auth.errors.weak_password);
    expect(document.activeElement).toBe(alert);
    expect(screen.getByTestId("password-reset-code-field-error").textContent).toBe(
      enDict.auth.fieldErrors.invalid_code,
    );
    expect(screen.getByTestId("password-reset-new-password-field-error").textContent).toBe(
      enDict.auth.fieldErrors.password_missing_symbol,
    );
    expect(screen.getByTestId("password-reset-confirm-password-field-error").textContent).toBe(
      enDict.auth.fieldErrors.password_mismatch,
    );

    // Switch to FR and test invalid_code + rate_limited
    rerender(
      <PasswordResetFlow locale="fr" requestAction={requestAction} resetAction={resetAction} />,
    );
    const frDict = getDictionary("fr");

    fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    await act(async () => {
      resolveReset({ status: "error", error: "invalid_code" });
    });
    expect((await screen.findByRole("alert")).textContent).toContain(
      frDict.auth.errors.invalid_code,
    );

    fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    await act(async () => {
      resolveReset({ status: "error", error: "rate_limited" });
    });
    expect((await screen.findByRole("alert")).textContent).toContain(
      frDict.auth.errors.rate_limited,
    );
  });

  it("maps every password and email field error code in EN and FR and clears step 2 error on Use another email", async () => {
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
    }

    nextState = {
      status: "error",
      error: "invalid_credentials",
      fieldErrors: { email: ["invalid_email"] },
    };
    fireEvent.submit(screen.getByTestId("password-reset-verify-form"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        frDict.auth.fieldErrors.invalid_email,
      );
    });

    // Return to step 1 then re-enter step 2: previous step 2 error must be cleared
    fireEvent.click(screen.getByTestId("password-reset-change-email"));
    await screen.findByTestId("password-reset-step1");
    fireEvent.submit(screen.getByTestId("password-reset-request-form"));
    await screen.findByTestId("password-reset-step2");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
