import { expect, test } from "@playwright/test";

test("uses the offline fallback without caching manager HTML", async ({ context, page }) => {
  await page.goto("/en");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
    });
  });

  const cachedPaths = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(
      names.map((name) => caches.open(name).then((cache) => cache.keys())),
    );
    return requests.flat().map((request) => new URL(request.url).pathname);
  });
  expect(cachedPaths).toContain("/en/offline");
  expect(cachedPaths).not.toContain("/manage");
  expect(cachedPaths).not.toContain("/manage/orders");

  try {
    await context.setOffline(true);
    await page.goto("/en");
    await expect(page.getByTestId("offline-page")).toBeVisible();

    await page.goto("/manage");
    await expect(page.getByTestId("offline-page")).toBeVisible();
    await expect(page.getByTestId("manager-dashboard-view")).toHaveCount(0);
    await expect(page.getByTestId("orders-list-screen")).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
});
