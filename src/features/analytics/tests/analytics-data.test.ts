import { describe, expect, it, vi } from "vitest";
import { analyticsQuerySchema, type Expense, type Order } from "@/domain";
import { getAnalyticsData } from "../analytics-data";

const businessId = "11111111-1111-4111-8111-111111111111";

const orders = [
  {
    id: "22222222-2222-4111-8111-222222222222",
    businessId,
    guestId: "77777777-7777-4111-8111-777777777701",
    serviceType: "pickup",
    channel: "storefront",
    status: "COMPLETED",
    paid: "paid",
    paymentPreference: "on_handover",
    paymentMethod: "cash",
    paidAt: "2026-10-15T12:00:00.000Z",
    requestedDate: "2026-10-15",
    items: [
      {
        productId: "33333333-3333-4111-8111-333333333333",
        productName: "Smash Burger",
        quantity: 2,
        unitPrice: 1200,
        totalPrice: 2400,
      },
    ],
    totalAmount: 2400,
    createdAt: "2026-10-15T10:00:00.000Z",
    updatedAt: "2026-10-15T10:05:00.000Z",
  },
] satisfies Order[];

const expenses = [
  {
    id: "44444444-4444-4111-8111-444444444444",
    businessId,
    amount: 500,
    date: "2026-10-14",
    description: "Buns",
    tags: ["supplies"],
    createdAt: "2026-10-14T09:00:00.000Z",
  },
] satisfies Expense[];

vi.mock("@/lib/repositories", () => ({
  getRepositories: () => ({
    orders: { list: vi.fn(async () => orders) },
    expenses: { list: vi.fn(async () => expenses) },
    business: { getSettings: vi.fn(async () => ({ timezone: "UTC" })) },
  }),
}));
vi.mock("@/lib/request-time", () => ({
  getRequestNow: vi.fn(async () => new Date("2026-10-15T12:00:00Z")),
}));
vi.mock("@/features/auth", () => ({
  requireAuthenticatedAction: vi.fn(async () => ({ businessId })),
  requireManagerOrOwnerAction: vi.fn(async () => ({ businessId })),
}));

describe("getAnalyticsData", () => {
  it("aggregates the business orders and expenses for the query", async () => {
    const data = await getAnalyticsData(analyticsQuerySchema.parse({ preset: "last_7_days" }));
    expect(data.totals).toMatchObject({ revenue: 2400, costs: 500, profit: 1900 });
    expect(data.topProducts[0]).toMatchObject({ name: "Smash Burger", quantity: 2 });
  });
});
