import AxeBuilder from "@axe-core/playwright";
import { expect, test, setManagerSession } from "./fixtures";
import { enDictionary } from "../src/domain/i18n";

// Valid 1x1 transparent PNG bytes so real browser image decoding + WebP downscale run end-to-end.
const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const betaEnabled = process.env.BETA_MODE === "true" || process.env.BETA_MODE === "1";

if (!betaEnabled) {
  test("feedback launcher is hidden on storefront and manager when BETA_MODE is off (#515, #516)", async ({
    page,
  }) => {
    await page.goto("/en");
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByTestId("feedback-launcher")).toHaveCount(0);

    await setManagerSession(page);
    await page.goto("/manage");
    await expect(page.getByRole("main").getByTestId("manager-dashboard-view")).toBeVisible();
    await expect(page.getByTestId("feedback-launcher")).toHaveCount(0);
  });
} else {
  test.describe("Beta feedback launcher and overlay (BETA_MODE=true) (#515, #516)", () => {
    test("launcher appears on storefront and manager, hides behind dialogs, and snaps across edges", async ({
      page,
    }) => {
      await page.goto("/en");
      const launcher = page.getByTestId("feedback-launcher");
      await expect(launcher).toBeVisible();
      await expect(launcher).toHaveAttribute("data-side", "right");

      const box = await launcher.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBe(48);
      expect(box!.height).toBe(48);
      // Docked right ~40% off-screen (center past right edge minus 24px)
      const viewportWidth = page.viewportSize()?.width ?? 390;
      expect(box!.x + box!.width).toBeGreaterThan(viewportWidth);

      // Hidden when another dialog/overlay opens
      await page.getByTestId("catalog-search-launcher").click();
      await expect(page.getByTestId("menu-search-dialog")).toBeVisible();
      await expect(launcher).toBeHidden();
      await page.getByTestId("menu-search-back-button").click();
      await expect(launcher).toBeVisible();

      // Pointer drag across to the left side snaps without opening the sheet and persists across reload
      await page.mouse.move(box!.x + 12, box!.y + 24);
      await page.mouse.down();
      await page.mouse.move(40, 260, { steps: 8 });
      await page.mouse.up();

      await expect(page.getByTestId("feedback-sheet")).toHaveCount(0);
      await expect(launcher).toHaveAttribute("data-side", "left");

      await page.reload();
      await expect(launcher).toHaveAttribute("data-side", "left");

      // Also rendered on manager dashboard, clear of the mobile bottom navigation
      await setManagerSession(page);
      await page.goto("/manage");
      await expect(page.getByRole("main").getByTestId("manager-dashboard-view")).toBeVisible();
      const managerLauncher = page.getByTestId("feedback-launcher");
      await expect(managerLauncher).toBeVisible();
      const navBox = await page
        .getByRole("navigation", { name: "Manager mobile navigation" })
        .boundingBox();
      const managerLauncherBox = await managerLauncher.boundingBox();
      expect(navBox).not.toBeNull();
      expect(managerLauncherBox).not.toBeNull();
      expect(managerLauncherBox!.y + managerLauncherBox!.height).toBeLessThanOrEqual(navBox!.y);
    });

    test("validates input, preserves draft across cancel and reload, and clears draft on submit", async ({
      page,
    }) => {
      await page.goto("/en");
      const launcher = page.getByTestId("feedback-launcher");
      await expect(launcher).toBeVisible();

      // Open via keyboard Enter
      await launcher.focus();
      await page.keyboard.press("Enter");
      const sheet = page.getByTestId("feedback-sheet");
      await expect(sheet).toBeVisible();

      // Inline validation error on too-short message
      const textarea = page.getByTestId("feedback-textarea");
      await textarea.fill("short");
      await page.getByTestId("feedback-submit").click();
      await expect(page.getByTestId("feedback-message-field-error")).toBeVisible();
      await expect(textarea).toHaveAttribute("aria-invalid", "true");

      // Write valid message + attach screenshot (downscaled to WebP)
      const draftMessage = "E2E beta feedback message that must survive reload.";
      await textarea.fill(draftMessage);
      await page.getByTestId("feedback-file-input").setInputFiles({
        name: "capture.png",
        mimeType: "image/png",
        buffer: Buffer.from(SAMPLE_PNG_BASE64, "base64"),
      });
      await expect(page.getByTestId("feedback-attachment-0")).toBeVisible();

      // WCAG AA check on open feedback sheet
      const axeResults = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(axeResults.violations).toEqual([]);

      // Cancel keeps draft across close and full reload
      await page.getByTestId("feedback-cancel").click();
      await expect(sheet).toBeHidden();
      await page.reload();

      await page.getByTestId("feedback-launcher").click();
      await expect(sheet).toBeVisible();
      await expect(page.getByTestId("feedback-textarea")).toHaveValue(draftMessage);
      await expect(page.getByTestId("feedback-attachment-0")).toBeVisible();

      // Submit clears draft, closes sheet, and shows toast
      await page.getByTestId("feedback-submit").click();
      await expect(sheet).toBeHidden();
      await expect(page.getByTestId("toast-item")).toContainText(
        enDictionary.feedback.submitSuccessToast,
      );

      // Reopen to verify draft is cleared
      await page.getByTestId("feedback-launcher").click();
      await expect(page.getByTestId("feedback-textarea")).toHaveValue("");
      await expect(page.getByTestId("feedback-attachment-0")).toHaveCount(0);
    });

    test("renders French copy and passes axe WCAG AA in dark mode", async ({ page }) => {
      await page.emulateMedia({ colorScheme: "dark" });
      await page.goto("/fr");
      await expect(page.locator("html")).toHaveClass(/dark/);

      await page.getByTestId("feedback-launcher").click();
      const sheet = page.getByTestId("feedback-sheet");
      await expect(sheet).toBeVisible();
      await expect(page.getByTestId("feedback-submit")).toHaveText("Envoyer");

      const axeResults = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(axeResults.violations).toEqual([]);
    });
  });
}
