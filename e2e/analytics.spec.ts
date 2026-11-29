import { expect, test, setManagerSession } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await setManagerSession(page);
});

test("analytics shows the chart, a table alternative, top products and breakdowns", async ({
  page,
}) => {
  await page.goto("/manage/analytics");
  await expect(page).toHaveURL("/manage/analytics");
  await expect(page.getByTestId("analytics-view")).toBeVisible();
  await expect(page.getByTestId("analytics-preset-last_30_days")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByTestId("analytics-revenue")).toBeVisible();
  await expect(page.getByTestId("breakdown-service-type")).toBeVisible();
  await expect(page.getByTestId("top-products")).toBeVisible();

  if (await page.getByTestId("trend-chart").isVisible()) {
    await expect(page.getByRole("img", { name: /revenue, costs and profit/i })).toBeVisible();
    await page.getByText("Show data as a table").click();
    await expect(page.getByTestId("trend-table")).toBeVisible();
  } else {
    await expect(page.getByTestId("trend-empty")).toBeVisible();
  }
});

test("a preset and a custom range change the period", async ({ page }) => {
  await page.goto("/manage/analytics");
  await page.getByTestId("analytics-preset-last_7_days").click();
  await expect(page).toHaveURL(/period=last_7_days/);
  await expect(page.getByTestId("analytics-preset-last_7_days")).toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.getByTestId("analytics-from").fill("2026-01-01");
  await page.getByTestId("analytics-to").fill("2026-01-31");
  await page.getByTestId("analytics-apply").click();
  await expect(page).toHaveURL(/period=custom&from=2026-01-01&to=2026-01-31/);
  await expect(page.getByTestId("analytics-preset-custom")).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("analytics-period")).toContainText("2026");
});

test("analytics renders in French", async ({ page, context }) => {
  await context.addCookies([
    { name: "foodbiz_locale", value: "fr", url: test.info().project.use.baseURL ?? "" },
  ]);
  await page.goto("/manage/analytics");
  await expect(page.getByRole("heading", { level: 1, name: "Analyses" })).toBeVisible();
  await expect(page.getByTestId("analytics-preset-last_7_days")).toHaveText("7 derniers jours");
});
