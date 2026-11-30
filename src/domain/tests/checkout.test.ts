import { describe, it, expect } from "vitest";
import {
  checkoutFieldIssues,
  checkoutFormSchema,
  guestContactStorageSchema,
  GUEST_CONTACT_STORAGE_KEY,
  mapCheckoutIssueToDictKey,
  mergeDuplicateItems,
  placeOrderInputSchema,
} from "../checkout";

describe("checkoutFormSchema", () => {
  const validPickupBase = {
    name: "Jean Dupont",
    phone: "+33612345678",
    serviceType: "pickup" as const,
    isAsap: true,
    paymentPreference: "on_handover" as const,
  };

  it("validates valid ASAP pickup checkout data", () => {
    const result = checkoutFormSchema.safeParse(validPickupBase);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Jean Dupont");
      expect(result.data.phone).toBe("+33612345678");
      expect(result.data.serviceType).toBe("pickup");
      expect(result.data.isAsap).toBe(true);
    }
  });

  it("normalises guest name with Unicode NFC and trims extra spaces", () => {
    const result = checkoutFormSchema.safeParse({
      ...validPickupBase,
      name: "  Léa   Martin  ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Léa Martin");
    }
  });

  it("fails when name is too short (< 2 characters)", () => {
    const result = checkoutFormSchema.safeParse({
      ...validPickupBase,
      name: "J",
    });
    expect(result.success).toBe(false);
  });

  it("fails when phone number is invalid", () => {
    const result = checkoutFormSchema.safeParse({
      ...validPickupBase,
      phone: "invalid-phone",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes("phone"))).toBe(true);
    }
  });

  it("requires delivery address when serviceType is delivery", () => {
    const withoutAddress = checkoutFormSchema.safeParse({
      ...validPickupBase,
      serviceType: "delivery",
      deliveryAddress: "",
    });
    expect(withoutAddress.success).toBe(false);
    if (!withoutAddress.success) {
      expect(withoutAddress.error.issues.some((i) => i.path.includes("deliveryAddress"))).toBe(
        true,
      );
    }

    const withAddress = checkoutFormSchema.safeParse({
      ...validPickupBase,
      serviceType: "delivery",
      deliveryAddress: "12 Rue de la Paix, Paris",
      deliveryPostcode: "75001",
    });
    expect(withAddress.success).toBe(true);
  });

  it("requires deliveryPostcode for standard delivery but not for pickup or collection point", () => {
    const missingPostcode = checkoutFormSchema.safeParse({
      ...validPickupBase,
      serviceType: "delivery",
      deliveryAddress: "12 Rue de la Paix, Paris",
    });
    expect(missingPostcode.success).toBe(false);
    if (!missingPostcode.success) {
      expect(missingPostcode.error.issues.some((i) => i.path.includes("deliveryPostcode"))).toBe(
        true,
      );
    }

    const collectionPoint = checkoutFormSchema.safeParse({
      ...validPickupBase,
      serviceType: "delivery",
      deliveryMethod: "collection_point",
    });
    expect(collectionPoint.success).toBe(true);
  });

  it("requires requestedDate when isAsap is false", () => {
    const withoutDate = checkoutFormSchema.safeParse({
      ...validPickupBase,
      isAsap: false,
    });
    expect(withoutDate.success).toBe(false);
    if (!withoutDate.success) {
      expect(withoutDate.error.issues.some((i) => i.path.includes("requestedDate"))).toBe(true);
    }

    const withDate = checkoutFormSchema.safeParse({
      ...validPickupBase,
      isAsap: false,
      requestedDate: "2026-10-30",
      requestedTime: "14:30",
    });
    expect(withDate.success).toBe(true);
  });

  it("allows valid payment preferences", () => {
    for (const pref of ["revolut", "wero", "on_handover"] as const) {
      const result = checkoutFormSchema.safeParse({
        ...validPickupBase,
        paymentPreference: pref,
      });
      expect(result.success).toBe(true);
    }
  });
});

describe("guestContactStorageSchema", () => {
  it("validates valid stored guest contact", () => {
    expect(GUEST_CONTACT_STORAGE_KEY).toBe("foodbiz_guest_contact");
    const result = guestContactStorageSchema.safeParse({
      name: "Marie Curie",
      phone: "+33612345678",
    });
    expect(result.success).toBe(true);
  });

  it("fails on invalid contact storage object", () => {
    const result = guestContactStorageSchema.safeParse({
      name: "",
      phone: "123",
    });
    expect(result.success).toBe(false);
  });
});

describe("placeOrderInputSchema", () => {
  const validBase = {
    items: [
      {
        productId: "11111111-1111-4111-8111-111111111111",
        quantity: 2,
      },
    ],
    name: "Thomas Pesquet",
    phone: "+33612345678",
    serviceType: "pickup" as const,
    isAsap: true,
    paymentPreference: "on_handover" as const,
    idempotencyKey: "f0000000-0000-4000-8000-000000000001",
  };

  it("validates valid order placement input", () => {
    const result = placeOrderInputSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.items).toHaveLength(1);
      expect(result.data.idempotencyKey).toBe("f0000000-0000-4000-8000-000000000001");
      expect(result.data.name).toBe("Thomas Pesquet");
    }
  });

  describe("fulfilment: delivery method, collection point and address", () => {
    const collectionPointId = "22222222-2222-4222-8222-222222222222";
    const address = "12 Rue de Rivoli, Paris";
    const pointDelivery = {
      ...validBase,
      serviceType: "delivery",
      deliveryMethod: "collection_point",
      collectionPointId,
    };
    const issuePaths = (input: unknown) => {
      const result = placeOrderInputSchema.safeParse(input);
      return result.success ? null : result.error.issues.map((issue) => issue.path[0]);
    };

    it("accepts a pickup, a standard delivery and a collection point delivery", () => {
      expect(placeOrderInputSchema.safeParse(validBase).success).toBe(true);
      expect(
        placeOrderInputSchema.safeParse({ ...validBase, collectionPointId: null }).success,
      ).toBe(true);
      expect(
        placeOrderInputSchema.safeParse({
          ...validBase,
          serviceType: "delivery",
          deliveryMethod: "standard",
          deliveryAddress: address,
        }).success,
      ).toBe(true);
      expect(placeOrderInputSchema.safeParse(pointDelivery).success).toBe(true);
    });

    it("requires a delivery method for delivery and refuses one on a pickup", () => {
      expect(
        issuePaths({ ...validBase, serviceType: "delivery", deliveryAddress: address }),
      ).toEqual(["deliveryMethod"]);
      expect(issuePaths({ ...validBase, deliveryMethod: "standard" })).toEqual(["deliveryMethod"]);
    });

    it("requires a valid collection point id exactly for collection point deliveries", () => {
      expect(issuePaths({ ...pointDelivery, collectionPointId: null })).toEqual([
        "collectionPointId",
      ]);
      expect(issuePaths({ ...pointDelivery, collectionPointId: "not-a-uuid" })).toContain(
        "collectionPointId",
      );
      expect(issuePaths({ ...validBase, collectionPointId })).toEqual(["collectionPointId"]);
      expect(
        issuePaths({
          ...validBase,
          serviceType: "delivery",
          deliveryMethod: "standard",
          deliveryAddress: address,
          collectionPointId,
        }),
      ).toEqual(["collectionPointId"]);
    });

    it("accepts a postcode only for standard delivery", () => {
      expect(issuePaths({ ...pointDelivery, deliveryPostcode: "75001" })).toEqual([
        "deliveryPostcode",
      ]);
      expect(issuePaths({ ...validBase, deliveryPostcode: "75001" })).toEqual(["deliveryPostcode"]);
    });

    it("accepts an address only for standard delivery", () => {
      expect(issuePaths({ ...pointDelivery, deliveryAddress: address })).toEqual([
        "deliveryAddress",
      ]);
      expect(issuePaths({ ...validBase, deliveryAddress: address })).toEqual(["deliveryAddress"]);
      expect(
        issuePaths({
          ...validBase,
          serviceType: "delivery",
          deliveryMethod: "standard",
          deliveryAddress: "abc",
        }),
      ).toEqual(["deliveryAddress"]);
    });
  });

  it("fails when items list is empty", () => {
    const result = placeOrderInputSchema.safeParse({
      ...validBase,
      items: [],
    });
    expect(result.success).toBe(false);
  });

  it("fails when item quantity is less than 1", () => {
    const result = placeOrderInputSchema.safeParse({
      ...validBase,
      items: [{ productId: "11111111-1111-4111-8111-111111111111", quantity: 0 }],
    });
    expect(result.success).toBe(false);
  });

  it("fails when idempotencyKey is missing or too short", () => {
    const result = placeOrderInputSchema.safeParse({
      ...validBase,
      idempotencyKey: "short",
    });
    expect(result.success).toBe(false);
  });

  it("requires the idempotency key to be a uuid", () => {
    expect(
      placeOrderInputSchema.safeParse({ ...validBase, idempotencyKey: "not-a-uuid-at-all" })
        .success,
    ).toBe(false);
  });

  it("caps the delivery address (300) and the number of lines (50) like place_order", () => {
    const item = { productId: "11111111-1111-4111-8111-111111111111", quantity: 1 };
    expect(
      placeOrderInputSchema.safeParse({
        ...validBase,
        serviceType: "delivery",
        deliveryMethod: "standard",
        deliveryAddress: "a".repeat(300),
      }).success,
    ).toBe(true);
    expect(
      placeOrderInputSchema.safeParse({
        ...validBase,
        serviceType: "delivery",
        deliveryMethod: "standard",
        deliveryAddress: "a".repeat(301),
      }).success,
    ).toBe(false);
    expect(
      placeOrderInputSchema.safeParse({ ...validBase, items: Array(50).fill(item) }).success,
    ).toBe(true);
    expect(
      placeOrderInputSchema.safeParse({ ...validBase, items: Array(51).fill(item) }).success,
    ).toBe(false);
  });

  it("enforces delivery address when serviceType is delivery", () => {
    const result = placeOrderInputSchema.safeParse({
      ...validBase,
      serviceType: "delivery",
      deliveryAddress: "",
    });
    expect(result.success).toBe(false);
  });
});

describe("mergeDuplicateItems", () => {
  const a = "33333333-3333-4333-8333-333333333301";
  const b = "33333333-3333-4333-8333-333333333302";

  it("sums quantities per product and keeps first-seen order", () => {
    const input = [
      { productId: a, quantity: 2 },
      { productId: b, quantity: 1 },
      { productId: a, quantity: 3 },
    ];
    expect(mergeDuplicateItems(input)).toEqual([
      { productId: a, quantity: 5 },
      { productId: b, quantity: 1 },
    ]);
    expect(input).toHaveLength(3);
  });
});

describe("checkoutFieldIssues & mapCheckoutIssueToDictKey (#351)", () => {
  it("returns empty issues for valid checkout input", () => {
    const issues = checkoutFieldIssues({
      name: "Jean Dupont",
      phone: "+33612345678",
      serviceType: "delivery",
      deliveryAddress: "12 Rue de la Paix",
      deliveryPostcode: "75001",
      isAsap: false,
      requestedDate: "2026-12-01",
      requestedTime: "14:30",
      paymentPreference: "on_handover",
      notes: "Ring twice",
    });
    expect(issues).toEqual({});
  });

  it("reports conditional deliveryAddress and requestedDate issues even when name/phone also fail", () => {
    const issues = checkoutFieldIssues({
      name: "",
      phone: "",
      serviceType: "delivery",
      deliveryAddress: "123",
      isAsap: false,
      requestedDate: undefined,
      requestedTime: "99:99",
      paymentPreference: "on_handover",
      notes: "n".repeat(501),
    });

    expect(issues.name?.code).toBe("custom");
    expect(issues.phone?.code).toBe("too_small");
    expect(issues.deliveryAddress?.code).toBe("custom");
    expect(issues.requestedDate?.code).toBe("custom");
    expect(issues.requestedTime?.code).toBe("invalid_format");
    expect(issues.notes?.code).toBe("too_big");
  });

  it("keeps base too_big issue on deliveryAddress instead of overwriting with conditional issue", () => {
    const issues = checkoutFieldIssues({
      name: "",
      phone: "",
      serviceType: "delivery",
      deliveryAddress: "a".repeat(301),
      isAsap: true,
      paymentPreference: "on_handover",
    });

    expect(issues.deliveryAddress?.code).toBe("too_big");
    expect(mapCheckoutIssueToDictKey(issues.deliveryAddress!, "")).toBe("addressTooLongError");
  });

  it("keeps invalid_format on requestedDate distinct from missing requestedDate", () => {
    const missing = checkoutFieldIssues({
      name: "Jean Dupont",
      phone: "+33612345678",
      serviceType: "pickup",
      isAsap: false,
      requestedDate: undefined,
      paymentPreference: "on_handover",
    });
    const malformed = checkoutFieldIssues({
      name: "Jean Dupont",
      phone: "+33612345678",
      serviceType: "pickup",
      isAsap: false,
      requestedDate: "not-a-date",
      paymentPreference: "on_handover",
    });

    expect(missing.requestedDate?.code).toBe("custom");
    expect(malformed.requestedDate?.code).toBe("invalid_format");
    expect(mapCheckoutIssueToDictKey(missing.requestedDate!, "Jean Dupont")).toBe(
      "dateRequiredError",
    );
    expect(mapCheckoutIssueToDictKey(malformed.requestedDate!, "Jean Dupont")).toBe(
      "dateInvalidError",
    );
  });

  it("maps every known field/code pair and falls back to fieldInvalidError for unknown issues", () => {
    expect(mapCheckoutIssueToDictKey({ path: ["name"], code: "custom" }, "")).toBe(
      "nameRequiredError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["name"], code: "custom" }, "A".repeat(51))).toBe(
      "nameTooLongError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["name"], code: "custom" }, "ab\u0000cd")).toBe(
      "fieldInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["name"], code: "invalid_type" }, "")).toBe(
      "fieldInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["phone"], code: "too_small" }, "")).toBe(
      "phoneRequiredError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["phone"], code: "custom" }, "")).toBe(
      "phoneInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["phone"], code: "invalid_type" }, "")).toBe(
      "fieldInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["deliveryAddress"], code: "custom" }, "")).toBe(
      "addressRequiredError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["deliveryAddress"], code: "too_big" }, "")).toBe(
      "addressTooLongError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["requestedDate"], code: "custom" }, "")).toBe(
      "dateRequiredError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["requestedDate"], code: "invalid_format" }, "")).toBe(
      "dateInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["requestedDate"], code: "invalid_type" }, "")).toBe(
      "fieldInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["requestedTime"], code: "invalid_format" }, "")).toBe(
      "timeInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["requestedTime"], code: "custom" }, "")).toBe(
      "fieldInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["notes"], code: "too_big" }, "")).toBe(
      "notesTooLongError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["notes"], code: "custom" }, "")).toBe(
      "fieldInvalidError",
    );
    expect(mapCheckoutIssueToDictKey({ path: ["unknownField"], code: "custom" }, "")).toBe(
      "fieldInvalidError",
    );
  });
});
