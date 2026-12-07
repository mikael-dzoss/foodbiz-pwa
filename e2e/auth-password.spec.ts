import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, setManagerSession, test } from "./fixtures";
import { getDictionary } from "../src/domain/i18n";

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
    })),
  ).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test("manager signs in with email and password and lands on /manage", async ({ page }) => {
  const email = `e2e-signin-${randomUUID().slice(0, 8)}@example.com`;
  await page.goto("/manage/login", { waitUntil: "load" });

  const emailInput = page.getByTestId("password-sign-in-email");
  const passwordInput = page.getByTestId("password-sign-in-password");
  await expect(emailInput).toBeVisible();

  await emailInput.fill(email);
  await passwordInput.fill("StrongPass123!");
  await expect(emailInput).toHaveValue(email);
  await expect(passwordInput).toHaveValue("StrongPass123!");

  await page.getByTestId("password-sign-in-submit").click();
  await expect(page).toHaveURL("/manage", { timeout: 10_000 });
  await expect(page.getByRole("main").getByTestId("manager-dashboard-view")).toBeVisible();
});

test("signed-in manager can open password page from account settings without being redirected", async ({
  page,
}) => {
  await setManagerSession(page);
  await page.goto("/manage/settings/account", { waitUntil: "load" });

  const passwordLink = page.getByTestId("link-account-password");
  await expect(passwordLink).toBeVisible();
  await expect(passwordLink).toContainText("Set or change your password");
  await expect(passwordLink).toContainText("We email you a 6-digit code.");

  await passwordLink.click();
  await expect(page).toHaveURL("/manage/login/password");
  await expect(page.getByTestId("password-reset-step1")).toBeVisible();
});

test("password reset flow rejects wrong code and redirects to /manage with code 000000", async ({
  page,
}) => {
  const email = `e2e-reset-${randomUUID().slice(0, 8)}@example.com`;
  await page.goto("/manage/login", { waitUntil: "load" });
  await page.getByTestId("link-forgot-password").click();
  await expect(page).toHaveURL("/manage/login/password");

  const emailInput = page.getByTestId("password-reset-email");
  await emailInput.fill(email);
  await expect(emailInput).toHaveValue(email);
  await page.getByTestId("password-reset-send-code").click();

  const step2Heading = page.getByTestId("password-reset-step2-heading");
  await expect(step2Heading).toBeVisible();
  await expect(step2Heading).toBeFocused();
  await expect(page.getByTestId("password-reset-code-sent-notice")).toContainText(
    getDictionary("en").auth.passwordReset.codeSentNotice,
  );
  await expect(page.getByTestId("password-reset-sent-email")).toHaveText(email);
  await expect(page.getByTestId("password-reset-resend")).toBeDisabled();
  await expect(page.getByTestId("password-reset-resend")).toContainText(/Resend code \(\d+s\)/);

  const codeInput = page.getByTestId("password-reset-code");
  const newPasswordInput = page.getByTestId("password-reset-new-password");
  const confirmInput = page.getByTestId("password-reset-confirm-password");

  await codeInput.fill("123456");
  await newPasswordInput.fill("StrongPass123!");
  await confirmInput.fill("StrongPass123!");

  for (const rule of ["length", "lower", "upper", "digit", "symbol"]) {
    await expect(page.getByTestId(`password-rule-${rule}`)).toHaveAttribute("data-met", "true");
  }

  await page.getByTestId("password-reset-submit").click();
  const errorAlert = page.getByTestId("password-reset-step2-error");
  await expect(errorAlert).toBeVisible();
  await expect(errorAlert).toContainText(getDictionary("en").auth.errors.invalid_code);
  await expect(errorAlert).toBeFocused();
  await expect(page).toHaveURL("/manage/login/password");

  await codeInput.fill("000000");
  await expect(codeInput).toHaveValue("000000");
  await page.getByTestId("password-reset-submit").click();

  await expect(page).toHaveURL("/manage", { timeout: 10_000 });
  await expect(page.getByRole("main").getByTestId("manager-dashboard-view")).toBeVisible();
});

test.describe("light WCAG AA on /manage/login and /manage/login/password (EN & FR)", () => {
  // Reduced motion: Button fades from disabled:opacity-50 over 150 ms; axe must not sample mid-fade.
  test.use({
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: { width: 360, height: 780 },
  });

  for (const locale of ["en", "fr"] as const) {
    test(`${locale}: /manage/login and /manage/login/password pass axe and fit 360px`, async ({
      page,
    }) => {
      const dict = getDictionary(locale);
      await page
        .context()
        .addCookies([{ name: "foodbiz_locale", value: locale, url: "http://127.0.0.1:3100" }]);

      await page.goto("/manage/login", { waitUntil: "load" });
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByTestId("password-sign-in-form")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await page.getByTestId("tab-sign-up").click();
      await expect(page.getByTestId("panel-sign-up")).toBeVisible();
      await expect(page.getByTestId("sign-up-invitation-notice")).toContainText(
        dict.login.signUpNotice,
      );
      await expect(page.getByTestId("btn-google-sign-up")).toBeVisible();
      await expect(page.getByTestId("password-sign-in-form")).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await page.goto("/manage/login/password", { waitUntil: "load" });
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByTestId("password-reset-step1")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await page
        .getByTestId("password-reset-email")
        .fill(`e2e-axe-${locale}-${randomUUID().slice(0, 6)}@example.com`);
      await page.getByTestId("password-reset-send-code").click();
      await expect(page.getByTestId("password-reset-step2")).toBeVisible();
      await expect(page.getByTestId("password-reset-code-sent-notice")).toContainText(
        dict.auth.passwordReset.codeSentNotice,
      );
      await expect(page.getByTestId("password-reset-change-email")).toBeEnabled();
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);
    });
  }
});

test.describe("dark WCAG AA on /manage/login Sign-in & Sign-up (EN & FR)", () => {
  test.use({
    colorScheme: "dark",
    reducedMotion: "reduce",
    viewport: { width: 360, height: 780 },
  });

  for (const locale of ["en", "fr"] as const) {
    test(`${locale}: /manage/login Sign-in & Sign-up pass axe in dark mode at 360px`, async ({
      page,
    }) => {
      const dict = getDictionary(locale);
      await page
        .context()
        .addCookies([{ name: "foodbiz_locale", value: locale, url: "http://127.0.0.1:3100" }]);

      await page.goto("/manage/login", { waitUntil: "load" });
      await expect(page.locator("html")).toHaveClass(/dark/);
      await expect(page.getByTestId("password-sign-in-form")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await page.getByTestId("tab-sign-up").click();
      await expect(page.getByTestId("panel-sign-up")).toBeVisible();
      await expect(page.getByTestId("sign-up-invitation-notice")).toContainText(
        dict.login.signUpNotice,
      );
      await expect(page.getByTestId("btn-google-sign-up")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);
    });
  }
});
