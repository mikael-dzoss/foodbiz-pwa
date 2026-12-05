import { describe, expect, it, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PasswordSignInForm } from "../password-sign-in-form";
import { INITIAL_PASSWORD_ACTION_STATE, type PasswordActionState } from "@/domain/auth-password";
import { getDictionary } from "@/domain/i18n";

afterEach(() => {
  vi.clearAllMocks();
});

describe("PasswordSignInForm", () => {
  it("renders email, password with visibility toggle, hidden next, forgot link, and submit button", () => {
    render(<PasswordSignInForm locale="en" next="/manage/orders" />);
    const dict = getDictionary("en");

    const email = screen.getByTestId("password-sign-in-email") as HTMLInputElement;
    expect(email.type).toBe("email");
    expect(email.autocomplete).toBe("username");
    expect(email.inputMode).toBe("email");

    const password = screen.getByTestId("password-sign-in-password") as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(password.autocomplete).toBe("current-password");

    const toggle = screen.getByRole("button", { name: dict.auth.showPassword });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    const nextInput = document.querySelector('input[name="next"]') as HTMLInputElement;
    expect(nextInput).not.toBeNull();
    expect(nextInput.type).toBe("hidden");
    expect(nextInput.value).toBe("/manage/orders");

    const forgotLink = screen.getByRole("link", { name: dict.auth.forgotOrAddPassword });
    expect(forgotLink.getAttribute("href")).toBe("/manage/login/password?next=%2Fmanage%2Forders");

    const submit = screen.getByRole("button", { name: dict.auth.signInSubmit });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("omits next query and hidden input when next is not provided", () => {
    render(<PasswordSignInForm locale="en" />);
    expect(document.querySelector('input[name="next"]')).toBeNull();
    expect(screen.getByTestId("link-forgot-password").getAttribute("href")).toBe(
      "/manage/login/password",
    );
  });

  it("toggles password visibility and updates aria-pressed", () => {
    render(<PasswordSignInForm locale="en" />);
    const password = screen.getByTestId("password-sign-in-password") as HTMLInputElement;
    const toggle = screen.getByTestId("password-sign-in-toggle-visibility");

    expect(password.type).toBe("password");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(password.type).toBe("text");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(toggle);
    expect(password.type).toBe("password");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("disables submit and switches label while action is pending", async () => {
    let resolveAction!: (state: PasswordActionState) => void;
    const mockAction = vi.fn(
      () =>
        new Promise<PasswordActionState>((resolve) => {
          resolveAction = resolve;
        }),
    );

    render(<PasswordSignInForm locale="fr" action={mockAction} />);
    const frDict = getDictionary("fr");

    fireEvent.change(screen.getByTestId("password-sign-in-email"), {
      target: { value: "manager@example.com" },
    });
    fireEvent.change(screen.getByTestId("password-sign-in-password"), {
      target: { value: "StrongPass123!" },
    });
    fireEvent.submit(screen.getByTestId("password-sign-in-form"));

    const submitBtn = await screen.findByRole("button", { name: frDict.auth.signInPending });
    expect((submitBtn as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("password-sign-in-email") as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByTestId("password-sign-in-password") as HTMLInputElement).readOnly).toBe(
      true,
    );

    await act(async () => {
      resolveAction(INITIAL_PASSWORD_ACTION_STATE);
    });

    await waitFor(() => {
      expect(
        (screen.getByRole("button", { name: frDict.auth.signInSubmit }) as HTMLButtonElement)
          .disabled,
      ).toBe(false);
    });
  });

  it("shows mapped error banner, moves focus to it, and wires field errors with aria-invalid and aria-describedby", async () => {
    const mockAction = vi.fn(async (): Promise<PasswordActionState> => {
      return {
        status: "error",
        error: "invalid_credentials",
        fieldErrors: {
          email: ["invalid_email"],
          password: ["password_required"],
        },
      };
    });

    render(<PasswordSignInForm locale="en" action={mockAction} />);
    const enDict = getDictionary("en");

    fireEvent.submit(screen.getByTestId("password-sign-in-form"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(enDict.auth.errors.invalid_credentials);
    expect(document.activeElement).toBe(alert);

    const emailInput = screen.getByTestId("password-sign-in-email");
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    const emailError = screen.getByTestId("password-sign-in-email-field-error");
    expect(emailError.textContent).toBe(enDict.auth.fieldErrors.invalid_email);
    expect(emailInput.getAttribute("aria-describedby")).toContain(emailError.id);

    const passwordInput = screen.getByTestId("password-sign-in-password");
    expect(passwordInput.getAttribute("aria-invalid")).toBe("true");
    const passwordError = screen.getByTestId("password-sign-in-password-field-error");
    expect(passwordError.textContent).toBe(enDict.auth.fieldErrors.password_required);
    expect(passwordInput.getAttribute("aria-describedby")).toContain(passwordError.id);
  });

  it.each(["invalid_credentials", "rate_limited"] as const)(
    "renders French banner copy for %s error",
    async (errorCode) => {
      const mockAction = vi.fn(async (): Promise<PasswordActionState> => {
        return { status: "error", error: errorCode };
      });

      render(<PasswordSignInForm locale="fr" action={mockAction} />);
      fireEvent.submit(screen.getByTestId("password-sign-in-form"));

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain(getDictionary("fr").auth.errors[errorCode]);
      expect(document.activeElement).toBe(alert);
    },
  );
});
