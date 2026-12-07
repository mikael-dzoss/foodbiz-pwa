import { randomUUID } from "node:crypto";
import { expect, test, signIn, signInWithDemoButton, fillManualOrderGuest } from "./fixtures";
import { DEMO_CATEGORY_IDS, DEMO_PRODUCT } from "../src/lib/repositories/mock/fixtures";

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("demo sign-in button opens the dashboard", async ({ page }) => {
  await page.context().clearCookies();
  await signInWithDemoButton(page);
});

test("product CRUD persists edits and soft deletion", async ({ page }) => {
  const name = `E2E dish ${randomUUID()}`;
  await page.goto("/manage/products");
  const managerMain = page.getByRole("main");
  await expect(managerMain.getByTestId("manager-category-nav")).toBeVisible();
  await managerMain.getByTestId(`category-nav-tab-${DEMO_CATEGORY_IDS.traditional}`).click();
  await expect(
    managerMain.locator(`#category-heading-${DEMO_CATEGORY_IDS.traditional}`),
  ).toBeFocused();
  await managerMain.getByRole("button", { name: /add product/i }).click();
  await page.getByTestId("product-name-input").fill(name);
  await page.getByTestId("product-price-input").fill("8.50");
  await page.getByTestId("product-unit-cost-input").fill("2.00");
  await page.getByTestId("product-stock-input").fill("10");
  await page.getByTestId("save-product-button").click();
  await expect(page.getByTestId("product-form-sheet")).not.toBeVisible();
  await page.reload();
  await managerMain.getByTestId("product-search-input").fill(name);
  const row = managerMain.getByTestId("product-list");
  await expect(row).toContainText(name);
  await row.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
  await page.getByTestId("product-name-input").fill(`${name} updated`);
  await page.getByTestId("product-price-input").fill("9.50");
  await page.getByTestId("save-product-button").click();
  await expect(page.getByTestId("product-form-sheet")).not.toBeVisible();
  await page.reload();
  await managerMain.getByTestId("product-search-input").fill(name);
  await expect(row).toContainText(`${name} updated`);
  await expect(row).toContainText("9.50");
  await row.getByRole("button", { name: `Hide ${name} updated`, exact: true }).click();
  await expect(row).toContainText("Hidden");
  await page.reload();
  await managerMain.getByTestId("product-search-input").fill(name);
  await expect(row).toContainText("Hidden");
  await page.goto("/en");
  await expect(page.getByRole("heading", { name: `${name} updated`, exact: true })).toHaveCount(0);
});

test("manual order requires payment before completion", async ({ page }) => {
  await page.goto("/manage/orders/new");
  const managerMain = page.getByRole("main");
  await fillManualOrderGuest(page, "+33600000104", "E2E Manual Guest");
  await managerMain
    .getByTestId(`product-row-${DEMO_PRODUCT.chaudChaudNoyaux.id}`)
    .getByRole("button", { name: "Increase quantity" })
    .click();
  await managerMain.getByTestId("create-order-submit-button").click();
  await page.getByTestId("confirm-create-order-button").click();
  await expect(page).toHaveURL(/\/manage\/orders\/[a-f0-9-]+$/);
  await managerMain.getByRole("button", { name: "Start preparing", exact: true }).click();
  await managerMain.getByRole("button", { name: "Mark as ready", exact: true }).click();
  await expect(managerMain.getByTestId("order-detail-screen")).toContainText("Ready");
  await expect(managerMain.getByTestId("next-status-action-button")).toHaveCount(0);
  await expect(managerMain.getByTestId("order-actions-bar")).toContainText(
    "Payment required before completing order handover",
  );
  await page.reload();
  await expect(managerMain.getByTestId("payment-card")).toContainText("Unpaid");
  await expect(managerMain.getByTestId("order-detail-screen")).toContainText("Status: Ready");
  await managerMain.getByTestId("record-payment-button").click();
  await page.getByTestId("payment-method-cash").click();
  await page.getByTestId("confirm-payment-button").click();
  await expect(page.getByTestId("record-payment-dialog")).not.toBeVisible();
  await managerMain.getByRole("button", { name: "Complete order", exact: true }).click();
  await page.reload();
  await expect(managerMain.getByTestId("order-detail-screen")).toContainText("Completed");
  await expect(managerMain.getByTestId("payment-card")).toContainText("Paid");
});

test("adds an expense and retains it after reload", async ({ page }) => {
  const description = `E2E spices ${randomUUID()}`;
  await page.goto("/manage/expenses");
  const managerMain = page.getByRole("main");
  await managerMain.getByTestId("add-expense-button").click();
  await page.getByTestId("expense-amount-input").fill("24.50");
  await page.getByTestId("expense-description-input").fill(description);
  await page.getByTestId("expense-submit-button").click();
  await expect(page.getByTestId("expense-sheet")).not.toBeVisible();
  await page.reload();
  await expect(managerMain.getByTestId("expenses-list")).toContainText(description);
  await expect(managerMain.getByTestId("expenses-list")).toContainText("24.50");
});

test("manager adds a collection point and sees it listed", async ({ page }) => {
  const name = `E2E relay ${randomUUID().slice(0, 8)}`;
  await page.goto("/manage/settings/collection-points");
  const managerMain = page.getByRole("main");
  await managerMain.getByTestId("collection-point-add").click();
  await page.getByTestId("collection-point-name").fill(name);
  await page.getByTestId("collection-point-address").fill("12 rue des Lilas");
  await page.getByTestId("collection-point-postcode").fill("75011");
  await page.getByTestId("collection-point-fee").fill("2.50");
  await page.getByTestId("collection-point-save").click();
  // After create the sheet stays open in edit mode so hours can be set next.
  await expect(page.getByTestId("collection-point-edit-hours")).toBeVisible();
  await page.getByTestId("collection-point-cancel").click();
  await expect(page.getByTestId("collection-point-sheet")).not.toBeVisible();
  const list = managerMain.getByTestId("collection-points-list");
  await expect(list).toContainText(name);
  await expect(list).toContainText("75011");
  await expect(list).toContainText("Same as shop hours");
});

test("owner manages team invitations, roles, and member removal", async ({ page }) => {
  const email = `teammate-${randomUUID().slice(0, 8)}@example.com`;
  const staffMemberId = "11111111-1111-4111-8111-111111111123";

  await page.goto("/manage/settings");
  const managerMain = page.getByRole("main");
  await managerMain.getByTestId("link-team-settings").click();
  await expect(page).toHaveURL("/manage/settings/team");

  const screen = managerMain.getByTestId("team-settings");
  await expect(screen.getByTestId("team-members-count")).toHaveText("3");
  await expect(screen.getByTestId("team-invitations-empty")).toBeVisible();

  // Create a pending invitation and verify the share panel links.
  await screen.getByTestId("team-invite-email").fill(email);
  await screen.getByTestId("team-invite-submit").click();

  const sharePanel = screen.getByTestId("team-share-panel");
  await expect(sharePanel).toBeVisible();
  const initialLink = await sharePanel.getByTestId("team-share-link-input").inputValue();
  expect(initialLink).toContain("/manage/invite/");
  await expect(sharePanel.getByTestId("team-share-whatsapp")).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\//,
  );
  await expect(sharePanel.getByTestId("team-share-mailto")).toHaveAttribute("href", /^mailto:/);

  // Reload to confirm the pending invitation persists in the list.
  await page.reload();
  const invList = managerMain.getByTestId("team-invitations-list");
  await expect(invList).toContainText(email);
  await expect(managerMain.getByTestId("team-invitations-count")).toHaveText("1");

  // Re-share rotates the token; then revoke deletes the pending invitation.
  await invList.getByRole("button", { name: `Re-share invitation for ${email}` }).click();
  await page.getByTestId("team-reshare-dialog-confirm").click();
  await expect(managerMain.getByTestId("team-share-rotated-notice")).toBeVisible();
  const rotatedLink = await managerMain.getByTestId("team-share-link-input").inputValue();
  expect(rotatedLink).not.toBe(initialLink);

  await invList.getByRole("button", { name: `Revoke invitation for ${email}` }).click();
  await page.getByTestId("team-revoke-dialog-confirm").click();
  await expect(managerMain.getByTestId("team-invitations-empty")).toBeVisible();
  await expect(managerMain.getByTestId("team-share-panel")).not.toBeVisible();

  // Promote staff member to manager, reload to confirm, then remove via ConfirmDialog.
  await managerMain.getByTestId(`member-role-manager-${staffMemberId}`).click();
  await expect(managerMain.getByTestId(`member-role-badge-${staffMemberId}`)).toHaveText("Manager");
  await page.reload();
  await expect(managerMain.getByTestId(`member-role-badge-${staffMemberId}`)).toHaveText("Manager");

  await managerMain.getByTestId(`member-remove-${staffMemberId}`).click();
  await page.getByTestId("team-remove-dialog-confirm").click();
  await expect(managerMain.getByTestId(`member-row-${staffMemberId}`)).toHaveCount(0);
  await expect(managerMain.getByTestId("team-members-count")).toHaveText("2");

  await page.reload();
  await expect(managerMain.getByTestId(`member-row-${staffMemberId}`)).toHaveCount(0);
  await expect(managerMain.getByTestId("team-members-count")).toHaveText("2");
});
