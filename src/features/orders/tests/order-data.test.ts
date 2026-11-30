import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Guest, Order, OrderFilter } from "@/domain";
import { listOrders, ORDERS_ALL_CAP } from "../order-data";

const businessId = "11111111-1111-4111-8111-111111111111";
const guestId = "55555555-5555-4555-8555-555555555501";
let mockOrders: Order[] = [];

const mocks = vi.hoisted(() => ({
  listOrders: vi.fn(),
  listGuests: vi.fn(),
}));

vi.mock("@/lib/repositories", () => ({
  getRepositories: () => ({
    orders: { list: mocks.listOrders },
    guests: { list: mocks.listGuests },
  }),
}));
vi.mock("@/features/auth", () => ({
  requireAuthenticatedAction: vi.fn(async () => ({ businessId })),
}));
vi.mock("@/features/settings/settings-data", () => ({
  getBusinessToday: vi.fn(async () => "2026-10-15"),
  getBusinessTimeZone: vi.fn(async () => "Pacific/Auckland"),
}));

function makeGuest(): Guest {
  return {
    id: guestId,
    businessId,
    name: "Aroha Test",
    phone: "+64210000000",
    email: null,
    address: null,
    notes: null,
    createdAt: "2026-10-01T00:00:00.000Z",
  };
}

function makeOrder(index: number, requestedDate: string, overrides: Partial<Order> = {}): Order {
  return {
    id: `66666666-6666-4666-8666-${String(index).padStart(12, "6")}`,
    businessId,
    orderNumber: index,
    guestId,
    serviceType: "pickup",
    channel: "storefront",
    status: "NEW",
    paid: "unpaid",
    paymentPreference: "on_handover",
    requestedDate,
    requestedTime: null,
    items: [
      {
        id: `77777777-7777-4777-8777-${String(index).padStart(12, "7")}`,
        productId: "33333333-3333-4333-8333-333333333301",
        productName: "Pie",
        quantity: 1,
        unitPrice: 1000,
        totalPrice: 1000,
      },
    ],
    totalAmount: 1000,
    createdAt: `${requestedDate}T10:00:00.000Z`,
    updatedAt: `${requestedDate}T10:00:00.000Z`,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockOrders = [
    makeOrder(1, "2026-10-15"),
    makeOrder(2, "2026-10-12", { status: "COMPLETED", paid: "paid", serviceType: "delivery" }),
    makeOrder(3, "2026-10-18", { status: "CANCELLED" }),
    makeOrder(4, "2026-10-31", { status: "CONFIRMED", serviceType: "delivery" }),
    makeOrder(5, "2026-09-30", { status: "COMPLETED", paid: "paid" }),
  ];
  mocks.listOrders.mockImplementation(async (_businessId: string, filter?: OrderFilter) =>
    mockOrders.filter(
      (order) =>
        (!filter?.fromDate || order.requestedDate >= filter.fromDate) &&
        (!filter?.toDate || order.requestedDate <= filter.toDate),
    ),
  );
  mocks.listGuests.mockResolvedValue([makeGuest()]);
});

describe("listOrders periods", () => {
  it("loads only today and queries the repository with inclusive business dates", async () => {
    const result = await listOrders({ statusTab: "all", preset: "today" });

    expect(mocks.listOrders).toHaveBeenCalledWith(businessId, {
      fromDate: "2026-10-15",
      toDate: "2026-10-15",
    });
    expect(result.orders.map((order) => order.orderNumber)).toEqual([1]);
    expect(result.counts).toEqual({
      active: 1,
      completed: 0,
      cancelled: 0,
      total: 1,
      unpaid: 1,
      pickup: 1,
      delivery: 0,
    });
  });

  it("defaults to this week and scopes all counts to that period", async () => {
    const result = await listOrders({ statusTab: "all" });

    expect(mocks.listOrders).toHaveBeenCalledWith(businessId, {
      fromDate: "2026-10-12",
      toDate: "2026-10-18",
    });
    expect(result.counts).toEqual({
      active: 1,
      completed: 1,
      cancelled: 1,
      total: 3,
      unpaid: 2,
      pickup: 2,
      delivery: 1,
    });
  });

  it("loads the full current month", async () => {
    const result = await listOrders({ statusTab: "all", preset: "this_month" });

    expect(mocks.listOrders).toHaveBeenCalledWith(businessId, {
      fromDate: "2026-10-01",
      toDate: "2026-10-31",
    });
    expect(result.counts.total).toBe(4);
  });

  it("loads since and between ranges", async () => {
    await listOrders({ statusTab: "all", preset: "since", sinceDate: "2026-10-13" });
    expect(mocks.listOrders).toHaveBeenLastCalledWith(businessId, {
      fromDate: "2026-10-13",
      toDate: "2026-10-15",
    });

    await listOrders({
      statusTab: "all",
      preset: "between",
      startDate: "2026-10-12",
      endDate: "2026-10-18",
    });
    expect(mocks.listOrders).toHaveBeenLastCalledWith(businessId, {
      fromDate: "2026-10-12",
      toDate: "2026-10-18",
    });
  });

  it("caps all at the most recently requested orders", async () => {
    mockOrders = Array.from({ length: ORDERS_ALL_CAP + 5 }, (_, index) =>
      makeOrder(index + 1, new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10), {
        createdAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      }),
    );

    const result = await listOrders({ statusTab: "all", preset: "all" });

    expect(mocks.listOrders).toHaveBeenCalledWith(businessId);
    expect(result.orders).toHaveLength(ORDERS_ALL_CAP);
    expect(result.counts.total).toBe(ORDERS_ALL_CAP);
    expect(result.orders.at(-1)?.requestedDate).toBe("2026-07-24");
  });
});
