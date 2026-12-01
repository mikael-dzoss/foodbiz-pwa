import type { Page } from "@playwright/test";
import { expect, test, signIn, addToCartFromCatalog } from "./fixtures";
import { getDictionary } from "../src/domain/i18n";
import { formatMoney } from "../src/domain/formatting";
import {
  DEMO_CATEGORY_IDS,
  DEMO_PRODUCT,
  demoSettings,
} from "../src/lib/repositories/mock/fixtures";

/**
 * Outside the mock shop's opening hours the checkout forces "Schedule for later" (#350). The date
 * picker only lists bookable days (#374), so pick the first one (index 0 is the placeholder);
 * inside hours the date select is hidden and ASAP stays the default.
 */
async function scheduleIfClosed(page: Page) {
  const dateSelect = page.getByTestId("checkout-date-input");
  if (!(await dateSelect.isVisible())) return;
  await dateSelect.selectOption({ index: 1 });
}

test("storefront sticky category bar appears after scrolling past first category and Menu sheet navigates", async ({
  page,
}) => {
  await page.goto("/en");
  const featured = page.getByTestId("featured-section");
  await expect(featured).toBeVisible();
  await expect(featured.getByRole("article").first()).toBeVisible();
  await expect(featured.getByRole("article")).not.toHaveCount(0);
  await expect(page.getByTestId("category-nav-sentinel")).toBeVisible();
  await expect(page.getByTestId("sticky-category-nav")).toHaveCount(0);

  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(page.getByTestId("sticky-category-nav")).toBeVisible();

  await page.getByTestId("category-nav-menu-button").click();
  const sheet = page.getByTestId("category-nav-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Menu" })).toBeVisible();
  await expect(sheet.getByRole("navigation").getByRole("button").first()).toHaveText(
    "Featured items",
  );
  await page.getByTestId("category-nav-sheet-item-featured").click();
  await expect(page.locator("#category-heading-featured")).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(page.getByTestId("sticky-category-nav")).toBeVisible();
  await page.getByTestId("category-nav-menu-button").click();

  await page.getByTestId(`category-nav-sheet-item-${DEMO_CATEGORY_IDS.traditional}`).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator(`#category-heading-${DEMO_CATEGORY_IDS.traditional}`)).toBeFocused();

  const searchLauncher = page.getByTestId("catalog-search-launcher");
  await expect(searchLauncher).toBeVisible();
  await searchLauncher.click();

  const searchDialog = page.getByRole("dialog", { name: "Search the menu" });
  await expect(searchDialog).toBeVisible();
  const searchInput = page.getByTestId("menu-search-input");
  await expect(searchInput).toBeFocused();

  await searchInput.fill("beign");
  await expect(page.getByTestId("menu-search-results-count")).toContainText(/result/i);
  await expect(page.getByTestId("menu-search-results")).toContainText(
    DEMO_PRODUCT.beignetsSouffles.name,
  );

  await page.getByTestId("menu-search-back-button").click();
  await expect(searchDialog).toBeHidden();
  await expect(searchLauncher).toBeFocused();
});

test("storefront dish detail adds selected drink as a separate cart line", async ({
  page,
  browser,
}) => {
  const dish = DEMO_PRODUCT.chaudChaudNoyaux;
  const drink = DEMO_PRODUCT.folere;
  await page.goto(`/en/p/${dish.id}`);
  const addButton = page.getByTestId("product-add-button");
  if (await addButton.isDisabled()) {
    const managerContext = await browser.newContext();
    try {
      const manager = await managerContext.newPage();
      await signIn(manager);
      await manager.goto("/manage/settings/ordering");
      await manager.getByTestId("input-opening-hours").fill("00:00 - 23:59");
      await manager
        .getByTestId("ordering-settings-form")
        .evaluate((form: HTMLFormElement) => form.requestSubmit());
      await expect(manager.getByText(/Ordering settings updated successfully/i)).toBeVisible();
    } finally {
      await managerContext.close();
    }
    await page.reload();
  }

  const addOnsGroup = page.getByTestId("product-addons-group");
  await expect(addOnsGroup).toBeVisible();
  await expect(addOnsGroup).toContainText("Drinks");

  const drinkCheckbox = addOnsGroup.getByRole("checkbox", { name: new RegExp(drink.name, "i") });
  await drinkCheckbox.click();
  await expect(drinkCheckbox).toBeChecked();

  await expect(addButton).toContainText(
    `Add 1 to cart • ${formatMoney(dish.price + drink.price, "en")}`,
  );
  await addButton.click();
  await expect(drinkCheckbox).not.toBeChecked();

  await page.goto("/en/cart");
  const cartList = page.getByTestId("cart-items-list");
  await expect(cartList).toContainText(dish.name);
  await expect(cartList).toContainText(drink.name);
});

for (const [locale, method, recipient, phone] of [
  ["en", "revolut", demoSettings.revolutRevtag!, "+33600000106"],
  ["fr", "wero", demoSettings.weroIdentifier!, "+33600000107"],
] as const) {
  test(`${locale} ${method} confirmation shows payment values and preserves the token`, async ({
    page,
  }) => {
    const product = DEMO_PRODUCT.boulettes;
    const expectedTotal = product.price * 4;
    await page.goto(`/${locale}`);
    await page.getByTestId("service-mode-pickup").click();
    await addToCartFromCatalog(page, product.id);
    await page.goto(`/${locale}/cart`);
    for (let i = 0; i < 3; i++) {
      await page
        .getByRole("button", { name: getDictionary(locale).common.increaseQuantity, exact: true })
        .click();
    }
    await page.getByTestId("proceed-checkout-button").click();
    await page.getByTestId("checkout-name-input").fill(`E2E ${method} Guest`);
    await page.getByTestId("checkout-phone-input").fill(phone);
    await page.getByTestId(`payment-${method}`).click();
    await scheduleIfClosed(page);
    await page.getByTestId("place-order-button").click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/order/[a-f0-9]{32}/confirmed$`));
    const token = page.url().split("/").at(-2);
    const payment = page.getByTestId("confirmation-payment");
    await expect(payment).toContainText(recipient);
    await expect(payment).toContainText(formatMoney(expectedTotal, locale));
    await expect(payment).toContainText(getDictionary(locale).orderTracking.unpaidBadge);
    await page.getByTestId("confirmation-track-link").click();
    await expect(page).toHaveURL(`/${locale}/order/${token}`);
    await expect(page.getByTestId("tracking-status-badge")).toContainText(
      getDictionary(locale).orderTracking.statuses.NEW,
    );
    await expect(page.getByTestId("tracking-summary-card")).toContainText(
      formatMoney(expectedTotal, locale),
    );
  });
}

test("customer checkout reaches confirmation and tracking reflects manager acceptance", async ({
  page,
  browser,
}) => {
  const product = DEMO_PRODUCT.boulettes;
  await page.goto("/en");
  await addToCartFromCatalog(page, product.id);
  await page.goto("/en/cart");
  await expect(page.getByTestId("cart-items-list")).toContainText(product.name);
  for (let i = 0; i < 3; i++) {
    await page
      .getByRole("button", { name: getDictionary("en").common.increaseQuantity, exact: true })
      .click();
  }
  await page.getByTestId("proceed-checkout-button").click();
  await page.getByTestId("checkout-name-input").fill("E2E Checkout Guest");
  await page.getByTestId("checkout-phone-input").fill("+33600000105");
  await page.getByTestId("service-delivery-button").click();
  await page.getByTestId("checkout-address-input").fill("Private delivery 105 Test Street");
  await page.getByTestId("checkout-postcode-input").fill("75001");
  await page.getByTestId("checkout-notes-input").fill("Private entry code 10599");
  await scheduleIfClosed(page);
  await page.getByTestId("place-order-button").click();
  await expect(page.getByTestId("checkout-success-view")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/order\/[a-f0-9]{32}\/confirmed$/);
  const confirmationURL = page.url();
  const confirmationResponse = await page.reload();
  // The delivery address is shown to the tracking-token holder (#352); the guest's name, phone
  // and notes never reach these pages.
  const deliveryAddress = "Private delivery 105 Test Street";
  const privateValues = ["E2E Checkout Guest", "+33600000105", "Private entry code 10599"];
  const confirmationHTML = await confirmationResponse!.text();
  for (const value of privateValues) expect(confirmationHTML).not.toContain(value);
  await expect(page.getByTestId("confirmation-delivery-address")).toContainText(deliveryAddress);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.getByTestId("confirmation-payment")).toContainText(
    "Pay in cash at pickup or delivery",
  );
  await expect(page.getByTestId("confirmation-payment")).toContainText("Unpaid");
  // Once hydrated and idle the confirmation must have stayed put (no redirect away).
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(confirmationURL);
  await page.getByTestId("confirmation-track-link").click();
  await expect(page).toHaveURL(/\/en\/order\/[a-f0-9]{32}$/);
  const trackingURL = page.url();
  const trackingResponse = await page.reload();
  const trackingHTML = await trackingResponse!.text();
  for (const value of privateValues) expect(trackingHTML).not.toContain(value);
  await expect(page.getByTestId("tracking-delivery-address")).toContainText(deliveryAddress);
  await expect(page.getByTestId("tracking-directions-link")).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.getByTestId("tracking-status-badge")).toContainText("Order Placed");
  const ticket = await page.getByTestId("tracking-order-title").innerText();

  const managerContext = await browser.newContext();
  try {
    const manager = await managerContext.newPage();
    await signIn(manager);
    await manager.goto("/manage/orders");
    await manager
      .getByRole("link", {
        name: `View order details for ${ticket.replace("Order ", "")}`,
        exact: true,
      })
      .click();
    await manager.getByTestId("accept-order-button").click();
    await expect(manager.getByTestId("order-detail-screen")).toContainText("Confirmed");
    await page.goto(trackingURL);
    await expect(page.getByTestId("tracking-status-badge")).toContainText("Confirmed");
    await expect(page.getByTestId("tracking-order-title")).toHaveText(ticket);
  } finally {
    await managerContext.close();
  }
});

test("customer picks a collection point for delivery and its fee is included in cart, checkout, and confirmation (#386)", async ({
  page,
  browser,
}) => {
  const relayName = "E2E Gare RER B";
  const relayFeeCents = 150;
  const managerContext = await browser.newContext();
  try {
    const manager = await managerContext.newPage();
    await signIn(manager);
    await manager.goto("/manage/settings/collection-points");
    await manager.getByTestId("collection-point-add").click();
    await manager.getByTestId("collection-point-name").fill(relayName);
    await manager.getByTestId("collection-point-description").fill("North exit");
    await manager.getByTestId("collection-point-address").fill("Place de la gare");
    await manager.getByTestId("collection-point-postcode").fill("93210");
    await manager.getByTestId("collection-point-fee").fill("1.50");
    await manager.getByTestId("collection-point-save").click();
    await expect(manager.getByTestId("collection-point-edit-hours")).toBeVisible();
  } finally {
    await managerContext.close();
  }

  const product = DEMO_PRODUCT.boulettes;
  const expectedTotal = product.price + relayFeeCents;
  await page.goto("/en");
  await page.getByTestId("service-mode-delivery").click();
  await page.getByTestId("service-info-tile").click();

  const dialog = page.getByTestId("ordering-details-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("ordering-details-collection-point")).toContainText(
    formatMoney(relayFeeCents, "en"),
  );
  await expect(dialog).not.toContainText(relayName);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await addToCartFromCatalog(page, product.id);
  await page.goto("/en/cart");
  await page.getByTestId("proceed-checkout-button").click();

  await page.getByTestId("delivery-method-option-collection-point").click();
  await expect(page.getByTestId("checkout-collection-point-picker")).toContainText(relayName);
  await expect(page.getByTestId("checkout-fee-value")).toContainText(
    formatMoney(relayFeeCents, "en"),
  );
  await expect(page.getByTestId("checkout-order-total")).toContainText(
    formatMoney(expectedTotal, "en"),
  );

  await page.getByTestId("checkout-name-input").fill("E2E Relay Guest");
  await page.getByTestId("checkout-phone-input").fill("+33600000108");
  await scheduleIfClosed(page);
  await page.getByTestId("place-order-button").click();

  await expect(page).toHaveURL(/\/en\/order\/[a-f0-9]{32}\/confirmed$/);
  await expect(page.getByTestId("order-confirmation-view")).toContainText(
    formatMoney(expectedTotal, "en"),
  );
  // Collection point confirmation names the relay and offers Directions (#418)
  await expect(page.getByTestId("confirmation-pickup-name")).toContainText(relayName);
  await expect(page.getByTestId("confirmation-directions-link")).toBeVisible();
});

test("cart and checkout open in a sheet over the storefront page, close back to it, and render full pages on direct load (#391)", async ({
  page,
}) => {
  const product = DEMO_PRODUCT.boulettes;
  await page.goto("/en");
  await addToCartFromCatalog(page, product.id);

  // Soft-navigating from the catalog opens the cart in a modal sheet over the catalog
  await page.getByTestId("storefront-cart-bar-view-cart").click();
  await expect(page).toHaveURL(/\/en\/cart$/);
  const cartSheet = page.getByTestId("storefront-cart-sheet");
  await expect(cartSheet).toBeVisible();
  await expect(cartSheet).toHaveAttribute("aria-modal", "true");
  await expect(cartSheet.getByTestId("cart-items-list")).toContainText(product.name);
  // Underlying catalog remains mounted in the DOM behind the sheet
  await expect(page.getByTestId("featured-section")).toBeAttached();

  // Closing via the sheet close button returns to the catalog underneath
  await page.getByTestId("storefront-sheet-close").click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(cartSheet).toBeHidden();
  await expect(page.getByTestId("featured-section")).toBeVisible();

  // Reopening resumes at the cart sheet
  await page.getByTestId("storefront-cart-bar-view-cart").click();
  await expect(cartSheet).toBeVisible();

  // Proceeding to checkout transitions the sheet to checkout over the catalog
  await cartSheet.getByTestId("proceed-checkout-button").click();
  await expect(page).toHaveURL(/\/en\/checkout$/);
  const checkoutSheet = page.getByTestId("storefront-checkout-sheet");
  await expect(checkoutSheet).toBeVisible();
  await expect(page.getByTestId("featured-section")).toBeAttached();

  // Browser back gesture returns to the cart sheet; back again returns to the catalog
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/cart$/);
  await expect(page.getByTestId("storefront-cart-sheet")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByTestId("storefront-cart-sheet")).toBeHidden();

  // Hard reload of /cart renders as a full page without the sheet or catalog behind it
  await page.getByTestId("storefront-cart-bar-view-cart").click();
  await expect(page.getByTestId("storefront-cart-sheet")).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/en\/cart$/);
  await expect(page.getByTestId("storefront-cart-sheet")).toHaveCount(0);
  await expect(page.getByTestId("featured-section")).toHaveCount(0);
  await expect(page.getByTestId("cart-items-list")).toContainText(product.name);

  // Direct load of /checkout renders as a full page without the sheet
  await page.goto("/en/checkout");
  await expect(page.getByTestId("storefront-checkout-sheet")).toHaveCount(0);
  await expect(page.getByTestId("featured-section")).toHaveCount(0);
  await expect(page.getByTestId("place-order-button")).toBeVisible();

  // Placing an order from inside the sheet transitions to a full-page confirmation
  await page.goto("/en");
  await page.getByTestId("storefront-cart-bar-view-cart").click();
  await expect(page.getByTestId("storefront-cart-sheet")).toBeVisible();
  await page.getByTestId("storefront-cart-sheet").getByTestId("proceed-checkout-button").click();
  await expect(page.getByTestId("storefront-checkout-sheet")).toBeVisible();
  await page.getByTestId("checkout-name-input").fill("E2E Sheet Guest");
  await page.getByTestId("checkout-phone-input").fill("+33600000109");
  await page.getByTestId("service-pickup-button").click();
  await scheduleIfClosed(page);
  await page.getByTestId("place-order-button").click();
  await expect(page).toHaveURL(/\/en\/order\/[a-f0-9]{32}\/confirmed$/);
  await expect(page.getByTestId("storefront-checkout-sheet")).toBeHidden();
  await expect(page.getByTestId("order-confirmation-view")).toBeVisible();
});
