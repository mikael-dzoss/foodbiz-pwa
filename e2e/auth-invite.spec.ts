import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, setManagerSession, test } from "./fixtures";
import { getDictionary, interpolate } from "../src/domain/i18n";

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

async function issueInvitationPath(page: Page, email: string): Promise<string> {
  await setManagerSession(page);
  await page.goto("/manage/settings/team", { waitUntil: "load" });
  const emailInput = page.getByTestId("team-invite-email");
  await emailInput.fill(email);
  await expect(emailInput).toHaveValue(email);
  await page.getByTestId("team-invite-submit").click();

  const linkInput = page.getByTestId("team-share-link-input");
  await expect(linkInput).toBeVisible();
  const fullLink = await linkInput.inputValue();
  return new URL(fullLink).pathname;
}

test("invited member chooses Create a password, verifies 6-digit code, and lands on /manage", async ({
  page,
}) => {
  const email = "newmember@example.com";
  const invitePath = await issueInvitationPath(page, email);

  // Switch to unauthenticated invitee context while keeping locale deterministic.
  await page.context().clearCookies();
  await page
    .context()
    .addCookies([{ name: "foodbiz_locale", value: "en", url: "http://127.0.0.1:3100" }]);

  await page.goto(invitePath, { waitUntil: "load" });
  await expect(page).toHaveURL("/manage/invite/accept");
  await expect(page.getByTestId("invite-choice-step")).toBeVisible();
  await expect(page.getByTestId("invite-accept-email")).toHaveText(email);
  await expect(page.getByTestId("invite-google-btn")).toBeVisible();

  await page.getByTestId("invite-choose-password").click();
  await expect(page.getByTestId("invite-password-step")).toBeVisible();
  await expect(page.getByTestId("invite-signup-email")).toHaveValue(email);
  await expect(page.getByTestId("invite-signup-email")).toHaveAttribute("readonly", "");

  await page.getByTestId("invite-signup-password").fill("StrongPass123!");
  await page.getByTestId("invite-signup-confirm").fill("StrongPass123!");
  for (const rule of ["length", "lower", "upper", "digit", "symbol"]) {
    await expect(page.getByTestId(`password-rule-${rule}`)).toHaveAttribute("data-met", "true");
  }

  await page.getByTestId("invite-signup-submit").click();
  const verifyHeading = page.getByTestId("invite-verify-heading");
  await expect(verifyHeading).toBeVisible();
  await expect(verifyHeading).toBeFocused();
  await expect(page.getByTestId("invite-code-sent-notice")).toContainText(email);

  await page.getByTestId("invite-verify-code").fill("123456");
  await page.getByTestId("invite-verify-submit").click();
  const errorAlert = page.getByTestId("invite-verify-error");
  await expect(errorAlert).toBeVisible();
  await expect(errorAlert).toContainText(getDictionary("en").auth.errors.invalid_code);

  await page.getByTestId("invite-verify-code").fill("000000");
  await page.getByTestId("invite-verify-submit").click();

  await expect(page).toHaveURL("/manage", { timeout: 10_000 });
  await expect(page.getByRole("main").getByTestId("manager-dashboard-view")).toBeVisible();
});

test("existing email shows account_already_exists warning with sign-in options", async ({
  page,
}) => {
  const invitePath = await issueInvitationPath(page, "existing@example.com");

  await page.context().clearCookies();
  await page
    .context()
    .addCookies([{ name: "foodbiz_locale", value: "en", url: "http://127.0.0.1:3100" }]);

  await page.goto(invitePath, { waitUntil: "load" });
  await expect(page).toHaveURL("/manage/invite/accept");

  await page.getByTestId("invite-choose-password").click();
  await page.getByTestId("invite-signup-password").fill("StrongPass123!");
  await page.getByTestId("invite-signup-confirm").fill("StrongPass123!");
  await page.getByTestId("invite-signup-submit").click();

  const existsAlert = page.getByTestId("invite-account-exists-alert");
  await expect(existsAlert).toBeVisible();
  await expect(existsAlert).toContainText(getDictionary("en").auth.errors.account_already_exists);
  await expect(page.getByTestId("invite-existing-google-btn")).toBeVisible();
  await expect(page.getByTestId("invite-existing-login-link")).toHaveAttribute(
    "href",
    "/manage/login",
  );
});

test("unknown or malformed invitation token redirects to /manage/login?error=invitation_invalid", async ({
  page,
}) => {
  await page.goto(`/manage/invite/${"a".repeat(64)}`, { waitUntil: "load" });
  await expect(page).toHaveURL("/manage/login?error=invitation_invalid");
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} WCAG AA on /manage/invite/accept at 360px (EN & FR)`, () => {
    test.use({
      colorScheme,
      reducedMotion: "reduce",
      viewport: { width: 360, height: 780 },
    });

    for (const locale of ["en", "fr"] as const) {
      test(`${locale}: choice, create-password, and verify-code steps pass axe and fit 360px`, async ({
        page,
      }) => {
        const dict = getDictionary(locale);
        const email = `axe-${locale}-${colorScheme}@example.com`;
        const invitePath = await issueInvitationPath(page, email);

        await page.context().clearCookies();
        await page
          .context()
          .addCookies([{ name: "foodbiz_locale", value: locale, url: "http://127.0.0.1:3100" }]);

        await page.goto(invitePath, { waitUntil: "load" });
        await expect(page).toHaveURL("/manage/invite/accept");
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.getByTestId("invite-choice-step")).toBeVisible();
        await expectNoHorizontalOverflow(page);
        await expectAccessible(page);

        await page.getByTestId("invite-choose-password").click();
        await expect(page.getByTestId("invite-password-step")).toBeVisible();
        await expectNoHorizontalOverflow(page);
        await expectAccessible(page);

        await page.getByTestId("invite-signup-password").fill("StrongPass123!");
        await page.getByTestId("invite-signup-confirm").fill("StrongPass123!");
        await page.getByTestId("invite-signup-submit").click();

        await expect(page.getByTestId("invite-verify-step")).toBeVisible();
        await expect(page.getByTestId("invite-code-sent-notice")).toContainText(
          interpolate(dict.auth.inviteAccept.codeSentNotice, { email }),
        );
        await expectNoHorizontalOverflow(page);
        await expectAccessible(page);
      });
    }
  });
}
