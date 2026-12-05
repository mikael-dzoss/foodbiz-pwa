import { describe, expect, it } from "vitest";

import type { HoursException, WeeklyHours } from "../opening-hours";

import {
  buildDirectionsUrl,
  createCollectionPointSchema,
  filterOfferedCollectionPoints,
  formatCollectionPointFeeSummary,
  formatCollectionPointFromFee,
  formatDistance,
  hasActiveCollectionPoint,
  hasValidCoordinates,
  haversineKm,
  collectionPointSchema,
  collectionPointScheduleFor,
  reorderCollectionPointsSchema,
  resolveFulfilmentDisplay,
  resolveCollectionPointFee,
  sortCollectionPointsByDistance,
  summarizeCollectionPointFees,
  toStorefrontCollectionPoint,
  updateCollectionPointSchema,
  type CollectionPoint,
  type StorefrontCollectionPoint,
} from "../collection-point";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const BUSINESS_ID = "33333333-3333-4333-8333-333333333333";

const valid = {
  name: "Gare RER B - La Plaine",
  address: "Place du 8 mai 1945",
  postcode: "93210",
};

describe("createCollectionPointSchema", () => {
  it("applies defaults (free, active, no hours, no description)", () => {
    const parsed = createCollectionPointSchema.parse(valid);
    expect(parsed).toMatchObject({
      feeCents: 0,
      isActive: true,
      weeklyHours: null,
      description: null,
    });
  });

  it("trims text fields", () => {
    expect(createCollectionPointSchema.parse({ ...valid, name: "  Gare  " }).name).toBe("Gare");
  });

  it.each([
    ["empty name", { name: "  " }],
    ["name over 80", { name: "x".repeat(81) }],
    ["description over 200", { description: "x".repeat(201) }],
    ["empty address", { address: "" }],
    ["short postcode", { postcode: "9321" }],
    ["letters in postcode", { postcode: "9321A" }],
    ["negative fee", { feeCents: -1 }],
    ["fee over 100 EUR", { feeCents: 10_001 }],
    ["fractional fee", { feeCents: 1.5 }],
    ["invalid weekly hours", { weeklyHours: { mon: [] } }],
  ])("rejects %s", (_label, patch) => {
    expect(createCollectionPointSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });

  it("accepts the maximum fee", () => {
    expect(createCollectionPointSchema.safeParse({ ...valid, feeCents: 10_000 }).success).toBe(
      true,
    );
  });
});

describe("updateCollectionPointSchema", () => {
  it("keeps absent fields undefined", () => {
    const parsed = updateCollectionPointSchema.parse({ id: ID_A, name: "New" });
    expect(parsed).toEqual({ id: ID_A, name: "New" });
  });

  it("requires at least one field to change", () => {
    expect(updateCollectionPointSchema.safeParse({ id: ID_A }).success).toBe(false);
    expect(
      updateCollectionPointSchema.safeParse({ id: ID_A, description: undefined }).success,
    ).toBe(false);
    expect(updateCollectionPointSchema.safeParse({ id: ID_A, isActive: false }).success).toBe(true);
    expect(updateCollectionPointSchema.safeParse({ id: ID_A, weeklyHours: null }).success).toBe(
      true,
    );
  });

  it("validates provided fields", () => {
    expect(updateCollectionPointSchema.safeParse({ id: ID_A, postcode: "abc" }).success).toBe(
      false,
    );
    expect(updateCollectionPointSchema.safeParse({ id: "nope" }).success).toBe(false);
    expect(
      updateCollectionPointSchema.parse({ id: ID_A, weeklyHours: null }).weeklyHours,
    ).toBeNull();
  });
});

describe("reorderCollectionPointsSchema", () => {
  it("accepts unique ids and rejects duplicates, empty and oversized lists", () => {
    expect(reorderCollectionPointsSchema.safeParse({ ids: [ID_A, ID_B] }).success).toBe(true);
    expect(reorderCollectionPointsSchema.safeParse({ ids: [ID_A, ID_A] }).success).toBe(false);
    expect(reorderCollectionPointsSchema.safeParse({ ids: [] }).success).toBe(false);
    const many = Array.from(
      { length: 21 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    expect(reorderCollectionPointsSchema.safeParse({ ids: many }).success).toBe(false);
  });
});

describe("collectionPointSchema", () => {
  it("parses a stored row", () => {
    const row = {
      id: ID_A,
      businessId: BUSINESS_ID,
      ...valid,
      description: null,
      feeCents: 150,
      weeklyHours: null,
      isActive: true,
      sortOrder: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    expect(collectionPointSchema.parse(row).feeCents).toBe(150);
  });
});

describe("hasActiveCollectionPoint", () => {
  it("needs at least one active point", () => {
    expect(hasActiveCollectionPoint([])).toBe(false);
    expect(hasActiveCollectionPoint([{ isActive: false }])).toBe(false);
    expect(hasActiveCollectionPoint([{ isActive: false }, { isActive: true }])).toBe(true);
  });
});

describe("filterOfferedCollectionPoints", () => {
  const activePoint = {
    id: ID_A,
    name: valid.name,
    description: null,
    address: valid.address,
    postcode: valid.postcode,
    feeCents: 0,
    weeklyHours: null,
    sortOrder: 0,
  };

  it("returns points only when the service is explicitly true and at least one point exists", () => {
    expect(filterOfferedCollectionPoints(false, [activePoint])).toEqual([]);
    expect(filterOfferedCollectionPoints(null, [activePoint])).toEqual([]);
    expect(filterOfferedCollectionPoints(undefined, [activePoint])).toEqual([]);
    expect(filterOfferedCollectionPoints(true, [])).toEqual([]);
    expect(filterOfferedCollectionPoints(true, [activePoint])).toEqual([activePoint]);
  });
});

describe("collectionPointScheduleFor", () => {
  const open = [{ open: "09:00", close: "18:00" }];
  const relayRanges = [{ open: "07:00", close: "20:00" }];
  const week = (override: Partial<WeeklyHours> = {}): WeeklyHours => ({
    mon: open,
    tue: open,
    wed: open,
    thu: open,
    fri: open,
    sat: open,
    sun: open,
    ...override,
  });
  const closure: HoursException = { from: "2030-01-01", to: "2030-01-02", ranges: [] };
  const special: HoursException = {
    from: "2030-02-01",
    to: "2030-02-01",
    ranges: [{ open: "10:00", close: "12:00" }],
  };

  it("returns the business schedule unchanged when the location has no hours", () => {
    const business = { weekly: week({ mon: [] }), exceptions: [closure, special] };
    expect(collectionPointScheduleFor(business, null)).toBe(business);
  });

  it("keeps the location ranges but empties the weekdays the business is closed", () => {
    const business = { weekly: week({ mon: [] }), exceptions: [] };
    const result = collectionPointScheduleFor(
      business,
      week({ mon: relayRanges, tue: relayRanges }),
    );
    expect(result.weekly?.mon).toEqual([]);
    expect(result.weekly?.tue).toEqual(relayRanges);
    expect(result.weekly?.wed).toEqual(open);
  });

  it("applies only the business closed exceptions, never its special hours", () => {
    const business = { weekly: week(), exceptions: [closure, special] };
    expect(collectionPointScheduleFor(business, week()).exceptions).toEqual([closure]);
  });

  it("closes no weekday when the business has no weekly hours, and still applies only closed exceptions", () => {
    const result = collectionPointScheduleFor(
      { weekly: null, exceptions: [closure, special] },
      week({ sun: relayRanges }),
    );
    expect(result.weekly).toEqual(week({ sun: relayRanges }));
    expect(result.exceptions).toEqual([closure]);
  });

  it("does not mutate its inputs", () => {
    const business = { weekly: week({ mon: [] }), exceptions: [closure, special] };
    const location = week({ mon: relayRanges });
    const before = structuredClone({ business, location });
    collectionPointScheduleFor(business, location);
    expect({ business, location }).toEqual(before);
  });
});

describe("buildDirectionsUrl and resolveFulfilmentDisplay", () => {
  const shop = { name: "Les Saveurs", address: "52 Quai de la Rapée" };
  const SHOP_URL =
    "https://www.google.com/maps/search/?api=1&query=52%20Quai%20de%20la%20Rap%C3%A9e";

  it("builds an encoded Google Maps search URL and returns null for blank addresses", () => {
    expect(buildDirectionsUrl("12 Place Jean Jaurès, 93100 Montreuil")).toBe(
      "https://www.google.com/maps/search/?api=1&query=12%20Place%20Jean%20Jaur%C3%A8s%2C%2093100%20Montreuil",
    );
    expect(buildDirectionsUrl("   ")).toBeNull();
    expect(buildDirectionsUrl(null)).toBeNull();
    expect(buildDirectionsUrl(undefined)).toBeNull();
  });

  it("returns null for service types that are neither pickup nor delivery", () => {
    expect(resolveFulfilmentDisplay("dine-in", null, null, shop, null, "Store")).toBeNull();
  });

  it("resolves a pickup to the shop name and address", () => {
    expect(resolveFulfilmentDisplay("pickup", null, null, shop, null, "Store")).toEqual({
      kind: "pickup",
      name: "Les Saveurs",
      address: "52 Quai de la Rapée",
      directionsUrl: SHOP_URL,
    });
    expect(resolveFulfilmentDisplay("pickup", null, null, undefined, null, "Store")).toEqual({
      kind: "pickup",
      name: "Store",
      address: null,
      directionsUrl: null,
    });
  });

  it("resolves a collection point delivery to its snapshot, never the shop address", () => {
    expect(
      resolveFulfilmentDisplay(
        "delivery",
        "collection_point",
        { name: "Gare RER B", address: "Place du 8 Mai, 93210" },
        shop,
        null,
        "Store",
      ),
    ).toEqual({
      kind: "collection_point",
      name: "Gare RER B",
      address: "Place du 8 Mai, 93210",
      directionsUrl:
        "https://www.google.com/maps/search/?api=1&query=Place%20du%208%20Mai%2C%2093210",
    });
    expect(
      resolveFulfilmentDisplay(
        "delivery",
        "collection_point",
        { name: "Gare RER B", address: null },
        shop,
        null,
        "Store",
      ),
    ).toEqual({ kind: "collection_point", name: "Gare RER B", address: null, directionsUrl: null });
    expect(
      resolveFulfilmentDisplay("delivery", "collection_point", null, shop, null, "Store"),
    ).toMatchObject({ kind: "collection_point", name: "Store", address: null });
  });

  it("resolves a standard delivery to its address without a directions link", () => {
    expect(
      resolveFulfilmentDisplay("delivery", "standard", null, shop, "  12 Rue de Rivoli ", "Store"),
    ).toEqual({ kind: "standard", name: null, address: "12 Rue de Rivoli", directionsUrl: null });
  });
});

describe("summarizeCollectionPointFees and formatters (#417)", () => {
  it("resolves a shared fee override without mutating the per-point fee (#429)", () => {
    expect(
      resolveCollectionPointFee(250, {
        collectionPointFeeOverrideEnabled: false,
        collectionPointFeeOverrideCents: 100,
      }),
    ).toBe(250);
    expect(
      resolveCollectionPointFee(250, {
        collectionPointFeeOverrideEnabled: true,
        collectionPointFeeOverrideCents: 0,
      }),
    ).toBe(0);
  });

  it("summarizes empty, all-free, uniform paid, and mixed fees", () => {
    expect(summarizeCollectionPointFees([])).toEqual({ kind: "none" });
    expect(summarizeCollectionPointFees([{ feeCents: 0 }, { feeCents: 0 }])).toEqual({
      kind: "free",
    });
    expect(summarizeCollectionPointFees([{ feeCents: 150 }, { feeCents: 150 }])).toEqual({
      kind: "single",
      feeCents: 150,
    });
    expect(
      summarizeCollectionPointFees([{ feeCents: 250 }, { feeCents: 0 }, { feeCents: 150 }]),
    ).toEqual({
      kind: "range",
      minCents: 0,
      maxCents: 250,
    });
    expect(summarizeCollectionPointFees([{ feeCents: 300 }, { feeCents: 100 }])).toEqual({
      kind: "range",
      minCents: 100,
      maxCents: 300,
    });
  });

  it("formats fee summary for overlay and header tile in EN and FR", () => {
    expect(formatCollectionPointFeeSummary({ kind: "none" }, "en", "Free")).toBeNull();
    expect(formatCollectionPointFeeSummary({ kind: "free" }, "en", "Free")).toBe("Free");
    expect(formatCollectionPointFeeSummary({ kind: "free" }, "fr", "Gratuit")).toBe("Gratuit");
    expect(formatCollectionPointFeeSummary({ kind: "single", feeCents: 150 }, "en", "Free")).toBe(
      "€1.50",
    );
    expect(
      formatCollectionPointFeeSummary({ kind: "single", feeCents: 150 }, "fr", "Gratuit"),
    ).toMatch(/^1,50\s€$/);
    expect(
      formatCollectionPointFeeSummary({ kind: "range", minCents: 0, maxCents: 150 }, "en", "Free"),
    ).toBe("€0.00–€1.50");
    expect(
      formatCollectionPointFeeSummary(
        { kind: "range", minCents: 100, maxCents: 250 },
        "fr",
        "Gratuit",
      ),
    ).toMatch(/^1,00\s€–2,50\s€$/);
  });

  it("formats checkout 'from' fee summary pill in EN and FR", () => {
    expect(
      formatCollectionPointFromFee({ kind: "none" }, "en", "Free", "from {amount}"),
    ).toBeNull();
    expect(formatCollectionPointFromFee({ kind: "free" }, "en", "Free", "from {amount}")).toBe(
      "Free",
    );
    expect(
      formatCollectionPointFromFee(
        { kind: "single", feeCents: 150 },
        "en",
        "Free",
        "from {amount}",
      ),
    ).toBe("€1.50");
    expect(
      formatCollectionPointFromFee(
        { kind: "range", minCents: 0, maxCents: 150 },
        "en",
        "Free",
        "from {amount}",
      ),
    ).toBe("from Free");
    expect(
      formatCollectionPointFromFee(
        { kind: "range", minCents: 100, maxCents: 250 },
        "en",
        "Free",
        "from {amount}",
      ),
    ).toBe("from €1.00");
    expect(
      formatCollectionPointFromFee(
        { kind: "range", minCents: 0, maxCents: 150 },
        "fr",
        "Gratuit",
        "dès {amount}",
      ),
    ).toBe("dès Gratuit");
    expect(
      formatCollectionPointFromFee(
        { kind: "range", minCents: 150, maxCents: 300 },
        "fr",
        "Gratuit",
        "dès {amount}",
      ),
    ).toMatch(/^dès 1,50\s€$/);
  });
});

describe("toStorefrontCollectionPoint (#388)", () => {
  const row: CollectionPoint = {
    id: ID_A,
    businessId: BUSINESS_ID,
    name: valid.name,
    description: null,
    address: valid.address,
    postcode: valid.postcode,
    feeCents: 150,
    weeklyHours: null,
    isActive: true,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("defaults lat/lng to null and strips private fields", () => {
    const dto = toStorefrontCollectionPoint(row);
    expect(dto).toEqual({
      id: ID_A,
      name: valid.name,
      description: null,
      address: valid.address,
      postcode: valid.postcode,
      feeCents: 150,
      weeklyHours: null,
      sortOrder: 0,
      lat: null,
      lng: null,
    });
    expect(dto).not.toHaveProperty("businessId");
  });

  it("includes provided coordinates including 0,0", () => {
    expect(toStorefrontCollectionPoint(row, { lat: 0, lng: 0 })).toMatchObject({
      lat: 0,
      lng: 0,
    });
  });
});

describe("hasValidCoordinates & haversineKm (#388)", () => {
  it("validates finite coordinates including 0", () => {
    expect(hasValidCoordinates({ lat: 0, lng: 0 })).toBe(true);
    expect(hasValidCoordinates({ lat: 48.8566, lng: 2.3522 })).toBe(true);
    expect(hasValidCoordinates({ lat: null, lng: 2.3522 })).toBe(false);
    expect(hasValidCoordinates({ lat: 48.8566, lng: undefined })).toBe(false);
    expect(hasValidCoordinates({ lat: Number.NaN, lng: 2.3522 })).toBe(false);
    expect(hasValidCoordinates({ lat: 48.8566, lng: Number.POSITIVE_INFINITY })).toBe(false);
  });

  it("returns 0 for identical coordinates", () => {
    const paris = { lat: 48.8566, lng: 2.3522 };
    expect(haversineKm(paris, paris)).toBe(0);
  });

  it("computes realistic great-circle distances and handles poles/antipodes/antimeridian", () => {
    const paris = { lat: 48.8566, lng: 2.3522 };
    const lyon = { lat: 45.764, lng: 4.8357 };
    const parisLyon = haversineKm(paris, lyon);
    expect(parisLyon).toBeGreaterThan(390);
    expect(parisLyon).toBeLessThan(395);

    const antipode = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
    expect(Number.isFinite(antipode)).toBe(true);
    expect(antipode).toBeCloseTo(Math.PI * 6371, 3);

    const poles = haversineKm({ lat: 90, lng: 0 }, { lat: -90, lng: 0 });
    expect(poles).toBeCloseTo(Math.PI * 6371, 3);

    const acrossDateLine = haversineKm({ lat: 0, lng: 179.9 }, { lat: 0, lng: -179.9 });
    expect(acrossDateLine).toBeLessThan(25);
  });
});

describe("sortCollectionPointsByDistance (#388)", () => {
  const origin = { lat: 48.8566, lng: 2.3522 }; // Paris center

  const makePoint = (
    id: string,
    sortOrder: number,
    coords?: { lat: number | null; lng: number | null },
  ): StorefrontCollectionPoint => ({
    id,
    name: `Point ${id}`,
    description: null,
    address: "1 Rue Example",
    postcode: "75001",
    feeCents: 0,
    weeklyHours: null,
    sortOrder,
    lat: coords?.lat,
    lng: coords?.lng,
  });

  it("preserves the supplied order with distanceKm: null when origin is null or invalid", () => {
    const p1 = makePoint("p1", 2, { lat: 48.86, lng: 2.35 });
    const p2 = makePoint("p2", 0, { lat: 48.9, lng: 2.4 });
    const p3 = makePoint("p3", 1);
    const input = [p1, p2, p3];

    const resultNull = sortCollectionPointsByDistance(input, null);
    expect(resultNull).not.toBe(input);
    expect(resultNull.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(resultNull.every((p) => p.distanceKm === null)).toBe(true);

    const resultInvalid = sortCollectionPointsByDistance(input, { lat: Number.NaN, lng: 2 });
    expect(resultInvalid.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("sorts nearest first, puts points without coordinates last, and breaks ties by sortOrder without mutating", () => {
    const far = makePoint("far", 0, { lat: 48.95, lng: 2.45 });
    const tieB = makePoint("tieB", 4, { lat: 48.86, lng: 2.36 });
    const tieA = makePoint("tieA", 2, { lat: 48.86, lng: 2.36 });
    const nearZero = makePoint("near", 5, { lat: 48.8566, lng: 2.3522 }); // 0 km
    const noCoordsB = makePoint("noCoordsB", 3, { lat: null, lng: null });
    const noCoordsA = makePoint("noCoordsA", 1);

    const input = [far, tieB, noCoordsB, tieA, nearZero, noCoordsA];
    const snapshot = structuredClone(input);

    const sorted = sortCollectionPointsByDistance(input, origin);

    expect(input).toEqual(snapshot);
    expect(sorted.map((p) => p.id)).toEqual([
      "near",
      "tieA",
      "tieB",
      "far",
      "noCoordsA",
      "noCoordsB",
    ]);
    expect(sorted[0].distanceKm).toBe(0);
    expect(sorted[1].distanceKm).toBe(sorted[2].distanceKm);
    expect(sorted[3].distanceKm).toBeGreaterThan(sorted[1].distanceKm!);
    expect(sorted[4].distanceKm).toBeNull();
    expect(sorted[5].distanceKm).toBeNull();
  });

  it("handles (0, 0) coordinates properly (does not treat 0 as missing)", () => {
    const equator = makePoint("equator", 0, { lat: 0, lng: 0 });
    const sorted = sortCollectionPointsByDistance([equator], { lat: 0, lng: 0 });
    expect(sorted[0].distanceKm).toBe(0);
  });
});

describe("formatDistance (#388)", () => {
  it("formats metres under 1 km and kilometres at 1 km+ in EN and FR", () => {
    expect(formatDistance(0, "en")).toBe("0 m");
    expect(formatDistance(0.85, "en")).toBe("850 m");
    expect(formatDistance(0.85, "fr")).toMatch(/^850[\u00a0\u202f]m$/);
    expect(formatDistance(0.9999, "en")).toBe("1 km");
    expect(formatDistance(1.24, "en")).toBe("1.2 km");
    expect(formatDistance(1.24, "fr")).toMatch(/^1,2[\u00a0\u202f]km$/);
    expect(formatDistance(12.4, "en")).toBe("12 km");
    expect(formatDistance(1234, "fr")).toMatch(/^1[\u00a0\u202f]234[\u00a0\u202f]km$/);
    expect(formatDistance(null, "en")).toBeNull();
    expect(formatDistance(-1, "en")).toBeNull();
    expect(formatDistance(Number.NaN, "en")).toBeNull();
  });
});
