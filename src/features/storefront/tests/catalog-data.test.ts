import { afterEach, describe, expect, it, vi } from "vitest";
import { cacheLife, revalidatePath, updateTag } from "next/cache";
import {
  evaluateStoreOperatingStatus,
  geocodeCollectionPoint,
  hasStructuredHours,
  getStorefrontCatalog,
  getStorefrontProduct,
  revalidateStorefrontCatalog,
} from "../catalog-data";
import { DEMO_BUSINESS_ID, demoBusiness } from "@/lib/repositories/mock/fixtures/business";
import { getMockRepositories } from "@/lib/repositories/mock";
import { createDefaultFixtures } from "@/lib/repositories/mock/fixtures";
import { toStorefrontProduct } from "@/domain/storefront-product";
import { rankFeaturedProducts } from "@/domain/featured";
import type { BusinessSettings } from "@/domain/business";

const baseSettings: BusinessSettings = {
  businessId: DEMO_BUSINESS_ID,
  currency: "EUR",
  dateFormat: "DD/MM/YYYY",
  lowStockThreshold: 5,
  taxPercentage: 10,
  notifications: true,
  acceptingOrders: true,
  serviceTypes: {
    pickup: true,
    standardDelivery: true,
    collectionPoint: false,
    dineIn: true,
  },
  openingHours: "08:00 - 18:00",
  weeklyHours: null,
  hoursExceptions: [],
  orderTimingAsap: true,
  orderTimingScheduled: true,
  orderTimingTimeOptional: true,
  deliveryFee: 200,
  collectionPointFeeOverrideEnabled: false,
  collectionPointFeeOverrideCents: 0,
  minOrderAmount: 0,
  leadTimeValue: 1,
  leadTimeUnit: "business_days",
  revolutRevtag: "",
  weroIdentifier: "",
  paymentMethods: {
    cash: true,
    card: false,
    revolut: true,
    wero: true,
  },
  paymentInstructionsEn: "",
  paymentInstructionsFr: "",
  inAppAlerts: true,
  soundAlerts: true,
  timezone: "Europe/Paris",
};

describe("catalog-data (#80, #81, #82, #83)", () => {
  describe("evaluateStoreOperatingStatus", () => {
    it("handles null settings gracefully", () => {
      const res = evaluateStoreOperatingStatus(null, new Date("2026-10-16T10:00:00Z"));
      expect(res.isOpen).toBe(true);
      expect(res.isAcceptingOrders).toBe(true);
      expect(res.scheduleText).toBeNull();
    });

    it("returns a neutral isOpen when structured hours exist (evaluated at request/client time)", () => {
      const range = [{ open: "11:00", close: "12:00" }];
      const structured = {
        ...baseSettings,
        openingHours: "",
        weeklyHours: {
          mon: range,
          tue: range,
          wed: range,
          thu: range,
          fri: range,
          sat: range,
          sun: range,
        },
      };
      const res = evaluateStoreOperatingStatus(structured, new Date("2026-10-16T22:00:00Z"));
      expect(hasStructuredHours(structured)).toBe(true);
      expect(res.isOpen).toBe(true);
      expect(hasStructuredHours({ ...baseSettings, weeklyHours: null, hoursExceptions: [] })).toBe(
        false,
      );
    });

    it("respects acceptingOrders: false regardless of hours", () => {
      const res = evaluateStoreOperatingStatus(
        {
          ...baseSettings,
          acceptingOrders: false,
          openingHours: "08:00 - 18:00",
        },
        new Date("2026-10-16T10:00:00Z"),
      );
      expect(res.isOpen).toBe(false);
      expect(res.isAcceptingOrders).toBe(false);
      expect(res.scheduleText).toBe("08:00 - 18:00");
    });

    it("returns open when current time is within hours", () => {
      const insideHours = new Date("2026-10-16T10:00:00Z"); // 12:00 in Paris (CEST)
      const res = evaluateStoreOperatingStatus(baseSettings, insideHours);
      expect(res.isOpen).toBe(true);
      expect(res.isAcceptingOrders).toBe(true);
    });

    it("returns closed when current time is before opening time", () => {
      const beforeHours = new Date("2026-10-16T04:30:00Z"); // 06:30 in Paris
      const res = evaluateStoreOperatingStatus(baseSettings, beforeHours);
      expect(res.isOpen).toBe(false);
      expect(res.isAcceptingOrders).toBe(true);
    });

    it("returns closed when current time is after closing time", () => {
      const afterHours = new Date("2026-10-16T17:00:00Z"); // 19:00 in Paris
      const res = evaluateStoreOperatingStatus(baseSettings, afterHours);
      expect(res.isOpen).toBe(false);
      expect(res.isAcceptingOrders).toBe(true);
    });

    it("reads the opening hours on the business clock, not the server's", () => {
      const instant = new Date("2026-10-16T10:00:00Z"); // 12:00 Paris, 06:00 New York
      expect(evaluateStoreOperatingStatus(baseSettings, instant).isOpen).toBe(true);
      expect(
        evaluateStoreOperatingStatus({ ...baseSettings, timezone: "America/New_York" }, instant)
          .isOpen,
      ).toBe(false);
    });

    it("handles empty or non-matching opening hours text", () => {
      const noon = new Date("2026-10-16T10:00:00Z");
      const noRegex = evaluateStoreOperatingStatus(
        { ...baseSettings, openingHours: "By appointment only" },
        noon,
      );
      expect(noRegex.isOpen).toBe(true);
      expect(noRegex.scheduleText).toBe("By appointment only");

      const emptyHours = evaluateStoreOperatingStatus(
        { ...baseSettings, openingHours: "   " },
        noon,
      );
      expect(emptyHours.scheduleText).toBeNull();
    });
  });

  describe("getStorefrontCatalog", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it.each(["recent", "fallback", "empty"] as const)(
      "ranks %s featured items using aggregate-only reads",
      async (scenario) => {
        const now = new Date("2026-11-01T12:00:00.000Z");
        vi.useFakeTimers({ now, toFake: ["Date"] });
        try {
          const fixtures = createDefaultFixtures(now);
          fixtures.settings.openingHours = "";
          const candidate = fixtures.products[0];
          fixtures.orders =
            scenario === "empty"
              ? []
              : [
                  {
                    ...fixtures.orders[0],
                    status: "COMPLETED",
                    paid: "paid",
                    createdAt:
                      scenario === "recent"
                        ? "2026-10-31T12:00:00.000Z"
                        : "2026-10-10T12:00:00.000Z",
                    items: [
                      {
                        productId: candidate.id,
                        productName: candidate.name,
                        quantity: 3,
                        unitPrice: candidate.price,
                        totalPrice: candidate.price * 3,
                      },
                    ],
                  },
                ];
          const repos = getMockRepositories();
          repos.reset(fixtures);
          const privateRead = vi
            .spyOn(repos.orders, "list")
            .mockRejectedValue(new Error("Private orders must not reach storefront"));
          const aggregateRead = vi.spyOn(repos.orders, "sumQuantitiesByProduct");
          const catalog = await getStorefrontCatalog();
          expect(catalog.featuredProducts).toEqual(
            rankFeaturedProducts(fixtures.products, fixtures.orders, now).map(toStorefrontProduct),
          );
          expect(aggregateRead).toHaveBeenCalledTimes(scenario === "recent" ? 1 : 2);
          expect(privateRead).not.toHaveBeenCalled();
          expect(catalog).not.toHaveProperty("orders");
          expect(catalog).not.toHaveProperty("guests");
        } finally {
          vi.useRealTimers();
          getMockRepositories().reset();
        }
      },
    );
    it("returns grouped categories with visible products for the demo business", async () => {
      const catalog = await getStorefrontCatalog();
      expect(catalog.business.name).toBe(demoBusiness.name);
      expect(catalog.groupedCategories.length).toBeGreaterThan(0);
      expect(catalog.totalVisibleProducts).toBeGreaterThan(0);

      for (const group of catalog.groupedCategories) {
        expect(group.products.length).toBeGreaterThan(0);
        for (const prod of group.products) {
          expect(prod.stock).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it("includes only active collection points (public fields) and the standard delivery flag", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                geometry: { type: "Point", coordinates: [2.3612, 48.9182] },
                properties: {
                  label: "Place de la gare 93210 Saint-Denis",
                  postcode: "93210",
                  city: "Saint-Denis",
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
      vi.stubGlobal("fetch", fetchMock);

      try {
        const repos = getMockRepositories();
        const relay = await repos.collectionPoints.create(DEMO_BUSINESS_ID, {
          name: "Gare RER B",
          address: "Place de la gare",
          postcode: "93210",
          feeCents: 150,
        });
        await repos.collectionPoints.create(DEMO_BUSINESS_ID, {
          name: "Hidden",
          address: "Rue cachee",
          postcode: "93200",
          isActive: false,
        });
        const current = await repos.business.getSettings(DEMO_BUSINESS_ID);
        await repos.business.updateSettings(DEMO_BUSINESS_ID, {
          serviceTypes: { ...current!.serviceTypes, standardDelivery: false },
        });

        const catalog = await getStorefrontCatalog();
        expect(catalog.standardDeliveryEnabled).toBe(false);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(catalog.collectionPoints).toEqual([
          {
            id: relay.id,
            name: "Gare RER B",
            description: null,
            address: "Place de la gare",
            postcode: "93210",
            feeCents: 150,
            weeklyHours: null,
            sortOrder: relay.sortOrder,
            lat: 48.9182,
            lng: 2.3612,
          },
        ]);
      } finally {
        getMockRepositories().reset();
      }
    });

    it("geocodes each offered point and keeps null coordinates when one point fails (#388)", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input));
        const q = url.searchParams.get("q") ?? "";
        if (q.includes("93210")) {
          return new Response(
            JSON.stringify({
              type: "FeatureCollection",
              features: [
                {
                  type: "Feature",
                  geometry: { type: "Point", coordinates: [2.3612, 48.9182] },
                  properties: {
                    label: "Place de la gare 93210",
                    postcode: "93210",
                    city: "Saint-Denis",
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response("Upstream error", { status: 503 });
      });
      vi.stubGlobal("fetch", fetchMock);

      try {
        const repos = getMockRepositories();
        const relayOk = await repos.collectionPoints.create(DEMO_BUSINESS_ID, {
          name: "Gare RER B",
          address: "Place de la gare",
          postcode: "93210",
        });
        const relayFailed = await repos.collectionPoints.create(DEMO_BUSINESS_ID, {
          name: "Broken Point",
          address: "10 Rue Inconnue",
          postcode: "75001",
        });

        const catalog = await getStorefrontCatalog();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(catalog.collectionPoints).toEqual([
          expect.objectContaining({ id: relayOk.id, lat: 48.9182, lng: 2.3612 }),
          expect.objectContaining({ id: relayFailed.id, lat: null, lng: null }),
        ]);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy).toHaveBeenCalledWith(expect.any(String), {
          collectionPointId: relayFailed.id,
        });
        expect(JSON.stringify(warnSpy.mock.calls)).not.toContain("Rue Inconnue");
      } finally {
        getMockRepositories().reset();
      }
    });

    it("hides collection points while the collection point service is off", async () => {
      try {
        const repos = getMockRepositories();
        await repos.collectionPoints.create(DEMO_BUSINESS_ID, {
          name: "Gare RER B",
          address: "Place de la gare",
          postcode: "93210",
        });
        const current = await repos.business.getSettings(DEMO_BUSINESS_ID);
        await repos.business.updateSettings(DEMO_BUSINESS_ID, {
          serviceTypes: { ...current!.serviceTypes, collectionPoint: false },
        });

        const catalog = await getStorefrontCatalog();
        expect(catalog.collectionPoints).toEqual([]);
        expect(catalog.standardDeliveryEnabled).toBe(true);
      } finally {
        getMockRepositories().reset();
      }
    });

    it("returns no collection points when the service is on with only inactive points or when settings are missing (#416)", async () => {
      try {
        const repos = getMockRepositories();
        await repos.collectionPoints.create(DEMO_BUSINESS_ID, {
          name: "Inactive Relay",
          address: "Rue fermée",
          postcode: "93200",
          isActive: false,
        });
        const current = await repos.business.getSettings(DEMO_BUSINESS_ID);
        await repos.business.updateSettings(DEMO_BUSINESS_ID, {
          serviceTypes: {
            ...current!.serviceTypes,
            standardDelivery: false,
            collectionPoint: true,
          },
        });

        const catalog = await getStorefrontCatalog();
        expect(catalog.collectionPoints).toEqual([]);
        expect(catalog.standardDeliveryEnabled).toBe(false);

        await repos.collectionPoints.create(DEMO_BUSINESS_ID, {
          name: "Active Relay",
          address: "Rue ouverte",
          postcode: "93210",
          isActive: true,
        });
        vi.spyOn(repos.business, "getSettings").mockResolvedValueOnce(null);
        const nullSettingsCatalog = await getStorefrontCatalog();
        expect(nullSettingsCatalog.collectionPoints).toEqual([]);
      } finally {
        getMockRepositories().reset();
      }
    });

    it("carries weeklyHours, hoursExceptions and timezone through settings on catalog and product queries", async () => {
      const customHours = {
        mon: [],
        tue: [{ open: "11:30", close: "14:30" }],
        wed: [],
        thu: [],
        fri: [{ open: "18:00", close: "24:00" }],
        sat: [{ open: "00:00", close: "01:00" }],
        sun: [],
      };
      const customExceptions = [
        { from: "2026-07-30", to: "2026-08-03", ranges: [], note: "Congés annuels" },
      ];
      const repos = getMockRepositories();
      try {
        const initialCatalog = await getStorefrontCatalog();
        expect(initialCatalog.settings?.weeklyHours).toBeNull();
        expect(initialCatalog.settings?.hoursExceptions).toEqual([]);
        expect(initialCatalog.settings?.timezone).toBe("Europe/Paris");

        await repos.business.updateSettings(DEMO_BUSINESS_ID, {
          weeklyHours: customHours,
          hoursExceptions: customExceptions,
          timezone: "Africa/Douala",
        });

        const updatedCatalog = await getStorefrontCatalog();
        expect(updatedCatalog.settings?.weeklyHours).toEqual(customHours);
        expect(updatedCatalog.settings?.hoursExceptions).toEqual(customExceptions);
        expect(updatedCatalog.settings?.timezone).toBe("Africa/Douala");

        const firstProductId = updatedCatalog.groupedCategories[0].products[0].id;
        const productData = await getStorefrontProduct(firstProductId);
        expect(productData?.settings?.weeklyHours).toEqual(customHours);
        expect(productData?.settings?.hoursExceptions).toEqual(customExceptions);
        expect(productData?.settings?.timezone).toBe("Africa/Douala");
      } finally {
        repos.reset();
      }
    });

    it("sanitizes unsafe/foreign business logoUrl to null at the storefront boundary", async () => {
      const repos = getMockRepositories();
      try {
        await repos.business.update(DEMO_BUSINESS_ID, {
          logoUrl: "https://evil.com/storage/v1/object/public/business-images/x/logo.png",
        });
        const catalogWithEvil = await getStorefrontCatalog();
        expect(catalogWithEvil.business.logoUrl).toBeNull();

        const firstProductId = catalogWithEvil.groupedCategories[0].products[0].id;
        const productWithEvil = await getStorefrontProduct(firstProductId);
        expect(productWithEvil?.business.logoUrl).toBeNull();

        const ownUrl = `http://127.0.0.1:54321/storage/v1/object/public/business-images/${DEMO_BUSINESS_ID}/logo-ok.webp`;
        await repos.business.update(DEMO_BUSINESS_ID, { logoUrl: ownUrl });
        const catalogWithOwn = await getStorefrontCatalog();
        expect(catalogWithOwn.business.logoUrl).toBe(ownUrl);
      } finally {
        repos.reset();
      }
    });

    it("throws when the configured business does not exist", async () => {
      vi.stubEnv("STOREFRONT_BUSINESS_ID", "99999999-9999-4999-8999-999999999999");
      try {
        await expect(getStorefrontCatalog()).rejects.toThrow(/Storefront business not found/i);
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });

  describe("getStorefrontProduct", () => {
    it("returns full product data for visible product", async () => {
      const catalog = await getStorefrontCatalog();
      const firstProduct = catalog.groupedCategories[0].products[0];

      const productData = await getStorefrontProduct(firstProduct.id);
      expect(productData).not.toBeNull();
      expect(productData?.product.id).toBe(firstProduct.id);
      expect(productData?.categoryName).toBeDefined();
    });

    it("returns null for non-existent product", async () => {
      const productData = await getStorefrontProduct("fake-product-id");
      expect(productData).toBeNull();
    });

    it("returns null when the configured business does not exist", async () => {
      vi.stubEnv("STOREFRONT_BUSINESS_ID", "99999999-9999-4999-8999-999999999999");
      try {
        expect(await getStorefrontProduct("any-id")).toBeNull();
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("maps the product through the storefront DTO (no private fields)", async () => {
      const catalog = await getStorefrontCatalog();
      const id = catalog.groupedCategories[0].products[0].id;
      const data = await getStorefrontProduct(id);
      expect(data?.product).not.toHaveProperty("unitCost");
      expect(data?.product).not.toHaveProperty("businessId");
      expect(JSON.stringify(data)).not.toContain("unitCost");
      expect(data?.business).not.toHaveProperty("id");
      expect(data?.business).not.toHaveProperty("slug");
    });
  });

  describe("geocodeCollectionPoint (#388)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("caches for weeks, queries '<address> <postcode>', and returns {lat, lng}", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                geometry: { type: "Point", coordinates: [2.357, 48.855] },
                properties: {
                  label: "10 Rue de Rivoli 75004 Paris",
                  postcode: "75004",
                  city: "Paris",
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
      vi.stubGlobal("fetch", fetchMock);

      const coords = await geocodeCollectionPoint("10 Rue de Rivoli", "75004");
      expect(cacheLife).toHaveBeenCalledWith("weeks");
      const calledUrl = new URL(String(fetchMock.mock.calls[0]![0]));
      expect(calledUrl.searchParams.get("q")).toBe("10 Rue de Rivoli 75004");
      expect(coords).toEqual({ coords: { lat: 48.855, lng: 2.357 }, failed: false });
    });

    it("caches a no-match for weeks and returns a short-lived failure instead of throwing", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), {
            status: 200,
          }),
        )
        .mockResolvedValueOnce(new Response("Upstream error", { status: 503 }));
      vi.stubGlobal("fetch", fetchMock);

      await expect(geocodeCollectionPoint("Adresse introuvable", "99999")).resolves.toEqual({
        coords: null,
        failed: false,
      });
      expect(cacheLife).toHaveBeenLastCalledWith("weeks");
      await expect(geocodeCollectionPoint("10 Rue de Rivoli", "75004")).resolves.toEqual({
        coords: null,
        failed: true,
      });
      expect(cacheLife).toHaveBeenLastCalledWith({ stale: 300, revalidate: 300, expire: 600 });
    });
  });

  describe("revalidateStorefrontCatalog", () => {
    it("expires the catalog tags and the storefront layout", () => {
      revalidateStorefrontCatalog(DEMO_BUSINESS_ID);
      expect(updateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(updateTag).toHaveBeenCalledWith(`storefront-catalog-${DEMO_BUSINESS_ID}`);
      expect(revalidatePath).toHaveBeenCalledWith("/[locale]", "layout");
    });
  });
});

describe("catalog-data failure handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("propagates repository failures instead of serving fallback data", async () => {
    vi.spyOn(getMockRepositories().business, "findById").mockRejectedValue(new Error("db down"));
    await expect(getStorefrontCatalog()).rejects.toThrow("db down");
    await expect(getStorefrontProduct("any")).rejects.toThrow("db down");
  });

  it("sends storefront DTOs to the client without private product fields", async () => {
    const catalog = await getStorefrontCatalog();
    const serialized = JSON.stringify(catalog);
    expect(serialized).not.toContain("unitCost");
    expect(serialized).not.toContain('updatedAt":"' + "never");
    for (const group of catalog.groupedCategories) {
      for (const product of group.products) {
        expect(product).not.toHaveProperty("unitCost");
        expect(product).not.toHaveProperty("businessId");
        expect(product.stock).toBeLessThanOrEqual(50);
      }
    }
    expect(catalog.business).not.toHaveProperty("id");
    expect(catalog.business).not.toHaveProperty("createdAt");
    for (const category of catalog.categories) {
      expect(category).not.toHaveProperty("businessId");
      expect(category).not.toHaveProperty("createdAt");
    }
  });
});
