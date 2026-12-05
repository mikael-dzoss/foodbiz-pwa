import { beforeEach, describe, expect, it } from "vitest";

import {
  LOOKUP_RATE_LIMIT_BUSINESS_MAX_REQUESTS,
  RATE_LIMIT_BUSINESS_MAX_ORDERS,
} from "@/domain/anti-abuse";
import type { HoursException, WeeklyHours } from "@/domain/opening-hours";
import { DEFAULT_TIMEZONE, getZonedDay } from "@/domain/timezone";
import { createMockRepositories, type MockRepositories } from "../mock";
import { DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID } from "../mock/fixtures";
import { describeRepositoryContracts } from "./contracts";

describe("Mock Adapter Contract Conformance", () => {
  let mockRepos: MockRepositories;

  // The storefront opening-hours rules depend on the time of day: the demo store's hours are
  // cleared before every test, and the cases that need hours set their own (see setOpeningHours).
  const setOpeningHours = async (hours: {
    weeklyHours: WeeklyHours | null;
    hoursExceptions: HoursException[];
  }) => {
    await mockRepos.business.updateSettings(DEMO_BUSINESS_ID, hours);
  };

  beforeEach(async () => {
    mockRepos = createMockRepositories();
    await setOpeningHours({ weeklyHours: null, hoursExceptions: [] });
  });

  describeRepositoryContracts("In-Memory Mock Adapter", () => mockRepos, {
    nonOwnerRepositories: () => mockRepos.withRole("manager"),
    setOpeningHours,
  });

  it("prevents managers from changing membership roles", async () => {
    const [owner] = await mockRepos.members.list(DEMO_BUSINESS_ID);
    await expect(
      mockRepos.withRole("manager").members.updateRole(DEMO_BUSINESS_ID, owner.id, "staff"),
    ).rejects.toMatchObject({ name: "OwnerRequiredError" });
  });

  it("keeps the demo manager past onboarding while allowing an explicit first-login reset", async () => {
    expect(
      await mockRepos.business.getManagerOnboarding(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID),
    ).toEqual({ preferredLocale: "en", tourStatus: "completed" });

    mockRepos.resetManagerOnboarding(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID);
    expect(
      await mockRepos.business.getManagerOnboarding(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID),
    ).toEqual({ preferredLocale: null, tourStatus: "pending" });
  });

  it("persists the mock first-login locale and tour status by member", async () => {
    mockRepos.resetManagerOnboarding(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID);
    expect(
      await mockRepos.business.updateManagerOnboarding(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        preferredLocale: "fr",
      }),
    ).toEqual({ preferredLocale: "fr", tourStatus: "pending" });
    expect(
      await mockRepos.business.updateManagerOnboarding(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        tourStatus: "completed",
      }),
    ).toEqual({ preferredLocale: "fr", tourStatus: "completed" });
  });

  it("bounds failed lookups per business like storefront_order_tracking_token", async () => {
    for (let n = 0; n < LOOKUP_RATE_LIMIT_BUSINESS_MAX_REQUESTS; n++) {
      // A different phone each time: only the business-wide ceiling can stop this.
      await mockRepos.orders.findTrackingTokenByTicketAndPhone(
        DEMO_BUSINESS_ID,
        999_000,
        `+336${String(20_000_000 + n)}`,
      );
    }
    await expect(
      mockRepos.orders.findTrackingTokenByTicketAndPhone(DEMO_BUSINESS_ID, 999_000, "+33699999999"),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("applies the per-business flood brake like place_order (RATE_LIMIT_BUSINESS_MAX_ORDERS per window)", async () => {
    const [product] = await mockRepos.products.list(DEMO_BUSINESS_ID, { visibleOnly: true });
    await mockRepos.products.update(DEMO_BUSINESS_ID, product.id, { stock: 100_000, price: 5_000 });
    const place = (n: number) =>
      mockRepos.orders.place(DEMO_BUSINESS_ID, {
        guestName: "Flood Customer",
        guestPhone: `+336${String(10_000_000 + n)}`,
        serviceType: "pickup",
        channel: "storefront",
        requestedDate: getZonedDay(new Date(), DEFAULT_TIMEZONE),
        items: [{ productId: product.id, quantity: 1 }],
      });

    for (let n = 0; n < RATE_LIMIT_BUSINESS_MAX_ORDERS; n++) await place(n);
    await expect(place(RATE_LIMIT_BUSINESS_MAX_ORDERS)).rejects.toMatchObject({
      code: "ANTI_ABUSE_REJECTION",
    });
  });

  it("enforces on_handover against cash OR card paymentMethods on storefront orders", async () => {
    const [product] = await mockRepos.products.list(DEMO_BUSINESS_ID, { visibleOnly: true });
    await mockRepos.products.update(DEMO_BUSINESS_ID, product.id, { stock: 20, price: 2000 });

    await mockRepos.business.updateSettings(DEMO_BUSINESS_ID, {
      paymentMethods: { cash: false, card: true, revolut: true, wero: true },
    });
    const cardHandover = await mockRepos.orders.place(DEMO_BUSINESS_ID, {
      guestName: "Card Handover",
      guestPhone: "+33691000001",
      serviceType: "pickup",
      channel: "storefront",
      requestedDate: getZonedDay(new Date(), DEFAULT_TIMEZONE),
      paymentPreference: "on_handover",
      items: [{ productId: product.id, quantity: 1 }],
    });
    expect(cardHandover.orderId).toBeDefined();

    await mockRepos.business.updateSettings(DEMO_BUSINESS_ID, {
      paymentMethods: { cash: false, card: false, revolut: true, wero: true },
    });
    await expect(
      mockRepos.orders.place(DEMO_BUSINESS_ID, {
        guestName: "No Handover",
        guestPhone: "+33691000002",
        serviceType: "pickup",
        channel: "storefront",
        requestedDate: getZonedDay(new Date(), DEFAULT_TIMEZONE),
        paymentPreference: "on_handover",
        items: [{ productId: product.id, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("rejects postcodes on non-standard fulfilment like the database", async () => {
    const [product] = await mockRepos.products.list(DEMO_BUSINESS_ID, { visibleOnly: true });
    await expect(
      mockRepos.orders.place(DEMO_BUSINESS_ID, {
        guestName: "Relay Customer",
        guestPhone: "+33691000111",
        serviceType: "pickup",
        channel: "phone",
        requestedDate: getZonedDay(new Date(), DEFAULT_TIMEZONE),
        deliveryPostcode: "75001",
        items: [{ productId: product.id, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});
