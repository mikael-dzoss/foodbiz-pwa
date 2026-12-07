import AxeBuilder from "@axe-core/playwright";
import { type Page } from "@playwright/test";
import { expect, test, setManagerSession, addToCartFromCatalog } from "./fixtures";
import { DEMO_PRODUCT } from "../src/lib/repositories/mock/fixtures";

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

const DESKTOP_AXE_PATHS = new Set([
  "/en",
  "/fr",
  "/en/cart",
  "/fr/cart",
  `/en/p/${DEMO_PRODUCT.chaudChaudNoyaux.id}`,
  `/fr/p/${DEMO_PRODUCT.chaudChaudNoyaux.id}`,
  "/manage",
  "/manage/orders",
  "/manage/products",
  "/manage/products/categories",
  "/manage/analytics",
  "/manage/settings/ordering",
]);

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} WCAG AA`, () => {
    test.use({ colorScheme });

    for (const path of [
      "/en",
      "/en/cart",
      "/en/checkout",
      "/en/p/" + DEMO_PRODUCT.chaudChaudNoyaux.id,
      "/en/order/tk-36",
      "/en/order/tk-36/confirmed",
      "/en/info",
      "/en/track",
      "/en/p/does-not-exist",
      "/fr",
      "/fr/cart",
      "/fr/checkout",
      "/fr/p/" + DEMO_PRODUCT.chaudChaudNoyaux.id,
      "/fr/order/tk-36",
      "/fr/order/tk-36/confirmed",
      "/fr/info",
      "/fr/track",
      "/manage/login",
      "/manage",
      "/manage/products",
      "/manage/products/categories",
      "/manage/categories",
      "/manage/orders",
      "/manage/orders/new",
      "/manage/orders/66666666-6666-4666-8666-666666666636",
      "/manage/expenses",
      "/manage/analytics",
      "/manage/customers",
      "/manage/customers/44444444-4444-4444-8444-444444444401",
      "/manage/settings",
      "/manage/settings/account",
      "/manage/settings/business",
      "/manage/settings/opening-hours",
      "/manage/settings/opening-hours/regular",
      "/manage/settings/opening-hours/exceptions",
      "/manage/settings/collection-points",
      "/manage/settings/ordering",
      "/manage/settings/payment",
      "/manage/settings/inventory-finance",
      "/manage/settings/notifications",
      "/manage/settings/team",
      "/manage/settings/about",
      "/manage/more",
    ]) {
      // Key pages also run in the desktop project (light and dark): the wide layouts differ.
      const wide = DESKTOP_AXE_PATHS.has(path);
      test(
        `${path} has no axe violations`,
        { tag: wide ? "@desktop" : [] },
        async ({ page }, testInfo) => {
          if (path.startsWith("/manage") && path !== "/manage/login") {
            await setManagerSession(page);
          }
          if (/\/(cart|checkout)$/.test(path)) {
            const locale = path.startsWith("/fr") ? "fr" : "en";
            await page.goto(`/${locale}`);
            await addToCartFromCatalog(page, DEMO_PRODUCT.boulettes.id);
            await page.goto(`/${locale}/cart`);
            for (let i = 0; i < 3; i++) {
              await page
                .getByRole("button", {
                  name: locale === "fr" ? "Augmenter la quantité" : "Increase quantity",
                  exact: true,
                })
                .click();
            }
          }
          const response = await page.goto(path);
          expect(response?.status()).toBe(path.endsWith("/does-not-exist") ? 404 : 200);
          expect(new URL(page.url()).pathname).toBe(path);
          await expect(page.getByRole("main").first()).toBeVisible();
          if (path === "/manage") {
            // Scoped to main: a streamed boundary that React client-rendered can leave its hidden server
            // HTML at the end of body (see #296).
            await expect(
              page.getByRole("main").getByTestId("manager-dashboard-view"),
            ).toBeVisible();
          }
          await expect(page.locator("html")).toHaveClass(
            colorScheme === "dark" ? /dark/ : /^(?!.*dark)/,
          );
          if (path.endsWith("/checkout")) {
            await expect(page.getByTestId("checkout-form")).toBeVisible();
          }
          await expectAccessible(page);
          await testInfo.attach("page", {
            body: await page.screenshot({ fullPage: true }),
            contentType: "image/png",
          });
          if (path === "/en" || path === "/fr") {
            await page.getByTestId("catalog-search-launcher").click();
            await expect(page.getByTestId("menu-search-dialog")).toBeVisible();
            await page.getByTestId("menu-search-input").fill("boulettes");
            await expect(page.getByTestId("menu-search-results")).toBeVisible();
            await expectAccessible(page);
            await testInfo.attach("search", {
              body: await page.screenshot({ fullPage: true }),
              contentType: "image/png",
            });
            await page.getByTestId("menu-search-back-button").click();
            await expect(page.getByTestId("menu-search-dialog")).toBeHidden();
          }
          if (path === "/manage/products" || path === "/manage/expenses") {
            const isProduct = path === "/manage/products";
            await page.getByTestId(isProduct ? "add-product-button" : "add-expense-button").click();
            await expect(page.getByRole("dialog")).toBeVisible();
            await expectAccessible(page);
            await testInfo.attach("sheet", {
              body: await page.screenshot({ fullPage: true }),
              contentType: "image/png",
            });
          }
          if (path === "/manage/orders") {
            await page.getByTestId("orders-filter-button").click();
            await expect(page.getByTestId("orders-filter-sheet")).toBeVisible();
            await expectAccessible(page);
            await testInfo.attach("sheet", {
              body: await page.screenshot({ fullPage: true }),
              contentType: "image/png",
            });
          }
        },
      );
    }
  });
}

test.describe("skip link and heading structure", () => {
  for (const path of ["/en", "/fr", "/en/info", "/manage/login", "/manage", "/manage/orders"]) {
    test(`${path}: Tab reaches the skip link first and Enter moves focus to main`, async ({
      page,
    }) => {
      if (path.startsWith("/manage") && path !== "/manage/login") {
        await setManagerSession(page);
      }
      await page.goto(path);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(page.locator("#main-content")).toBeAttached();
      await page.keyboard.press("Tab");
      const skip = page.getByTestId("skip-link");
      await expect(skip).toBeFocused();
      await expect(skip).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(page.locator("main#main-content")).toBeFocused();
    });
  }

  for (const path of [
    "/en",
    "/en/info",
    "/en/track",
    "/manage/login",
    "/manage",
    "/manage/orders",
  ]) {
    test(`${path} has one h1 and no skipped heading levels`, async ({ page }) => {
      if (path.startsWith("/manage") && path !== "/manage/login") {
        await setManagerSession(page);
      }
      await page.goto(path);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(page.getByRole("main").first()).toBeVisible();
      const levels = await page.evaluate(() =>
        [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((h) => Number(h.tagName.slice(1))),
      );
      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      expect(levels[0]).toBe(1);
      levels.forEach((level, i) => {
        if (i > 0) expect(level).toBeLessThanOrEqual(levels[i - 1] + 1);
      });
    });
  }

  test(
    "featured product links show a visible keyboard focus ring at mobile and desktop widths",
    { tag: "@desktop" },
    async ({ page }) => {
      await page.goto("/en");
      const link = page.getByTestId(/^featured-product-link-/).first();
      await expect(link).toBeVisible();

      let isFocused = false;
      for (let tab = 0; tab < 30 && !isFocused; tab++) {
        await page.keyboard.press("Tab");
        isFocused = await link.evaluate((element) => document.activeElement === element);
      }
      expect(isFocused).toBe(true);

      const boxShadow = await link.evaluate((element) => getComputedStyle(element).boxShadow);
      expect(boxShadow).toMatch(/rgb\([^)]+\) 0px 0px 0px 2px/);
    },
  );

  test("storefront server HTML carries the requested language", async ({ request }) => {
    for (const locale of ["en", "fr"]) {
      const html = await (await request.get(`/${locale}`)).text();
      expect(html).toMatch(new RegExp(`<html[^>]*lang="${locale}"`));
    }
  });
});
