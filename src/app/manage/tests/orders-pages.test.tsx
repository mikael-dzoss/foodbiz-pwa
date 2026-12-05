import { describe, expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import OrdersPage from "../(authenticated)/orders/page";
import OrderDetailPage from "../(authenticated)/orders/[id]/page";
import NewOrderPage from "../(authenticated)/orders/new/page";
import * as auth from "@/lib/auth";
import { listOrders } from "@/features/orders/order-data";

afterEach(() => {
  vi.clearAllMocks();
});

const mockCookieGet = vi.fn<() => { value: string } | undefined>(() => undefined);
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookieGet,
  })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  notFound: vi.fn(),
}));

const mockSession = {
  user: {
    id: "00000000-0000-4000-8000-000000000002",
    email: "manager@test.com",
    name: "Manager",
    role: "manager" as const,
    businessId: "11111111-1111-4111-8111-111111111111",
  },
  business: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Test Shop",
    slug: "test-shop",
    currency: "EUR" as const,
  },
  expiresAt: "2099-01-01T00:00:00.000Z",
};

vi.mock("@/lib/request-time", () => ({
  getRequestNow: vi.fn(async () => new Date("2026-10-15T12:00:00Z")),
}));

vi.mock("@/features/settings/settings-data", () => ({
  getBusinessToday: vi.fn(async () => "2026-10-15"),
}));

vi.mock("@/lib/auth", () => ({
  requireManagerSession: vi.fn(async () => mockSession),
}));

vi.mock("@/lib/repositories", () => ({
  getRepositories: () => ({
    products: {
      list: vi.fn(async () => [
        {
          id: "p-1",
          businessId: "11111111-1111-4111-8111-111111111111",
          categoryId: "cat-1",
          name: "Burger Maison",
          description: null,
          price: 850,
          unitCost: 300,
          stock: 12,
          visible: true,
          imageUrl: null,
          createdAt: "2026-10-01T10:00:00.000Z",
          updatedAt: "2026-10-01T10:00:00.000Z",
        },
      ]),
    },
  }),
}));

vi.mock("@/features/orders/order-data", async (importActual) => ({
  ...(await importActual<typeof import("@/features/orders/order-data")>()),
  listOrders: vi.fn(async () => ({
    ...{
      orders: [
        {
          id: "ord-1",
          businessId: "11111111-1111-4111-8111-111111111111",
          orderNumber: 42,
          guestId: "g-1",
          guestName: "Jean Dupont",
          guestPhone: "+33612345678",
          serviceType: "pickup",
          channel: "phone",
          status: "NEW",
          paid: "unpaid",
          paymentPreference: "on_handover",
          paymentMethod: null,
          paidAt: null,
          requestedDate: "2026-10-13",
          requestedTime: null,
          items: [
            {
              id: "it-1",
              productId: "p-1",
              productName: "Burger Maison",
              quantity: 2,
              unitPrice: 850,
              totalPrice: 1700,
            },
          ],
          totalAmount: 1700,
          trackingToken: "token42",
          cancellationReason: null,
          notes: null,
          deliveryAddress: null,
          statusHistory: [],
          createdAt: "2026-10-13T12:00:00.000Z",
          updatedAt: "2026-10-13T12:00:00.000Z",
        },
      ],
      period: { preset: "this_week" },
      today: "2026-10-15",
      counts: {
        active: 1,
        completed: 0,
        cancelled: 0,
        total: 1,
        unpaid: 1,
        pickup: 1,
        delivery: 0,
      },
    },
  })),
  getOrder: vi.fn(async (id: string) => {
    if (id === "ord-1") {
      return {
        ...{
          order: {
            id: "ord-1",
            businessId: "11111111-1111-4111-8111-111111111111",
            orderNumber: 42,
            guestId: "g-1",
            guestName: "Jean Dupont",
            guestPhone: "+33612345678",
            serviceType: "pickup",
            channel: "phone",
            status: "NEW",
            paid: "unpaid",
            paymentPreference: "on_handover",
            paymentMethod: null,
            paidAt: null,
            requestedDate: "2026-10-13",
            requestedTime: null,
            items: [
              {
                id: "it-1",
                productId: "p-1",
                productName: "Burger Maison",
                quantity: 2,
                unitPrice: 850,
                totalPrice: 1700,
              },
            ],
            totalAmount: 1700,
            trackingToken: "token42",
            cancellationReason: null,
            notes: null,
            deliveryAddress: null,
            statusHistory: [
              { status: "NEW", timestamp: "2026-10-13T12:00:00.000Z", note: "Order placed" },
            ],
            createdAt: "2026-10-13T12:00:00.000Z",
            updatedAt: "2026-10-13T12:00:00.000Z",
          },
          guest: null,
          shop: {
            name: "Test Shop",
            address: "52 Quai de la Rapée, 75012 Paris",
          },
        },
      };
    }
    return null;
  }),
  getManualOrderFormData: vi.fn(async () => ({
    products: [
      {
        id: "p-1",
        businessId: "11111111-1111-4111-8111-111111111111",
        categoryId: "cat-1",
        name: "Burger Maison",
        description: null,
        price: 850,
        unitCost: 300,
        stock: 12,
        visible: true,
        allergens: [],
        suggestAddOns: true,
        imageUrl: null,
        createdAt: "2026-10-01T10:00:00.000Z",
        updatedAt: "2026-10-01T10:00:00.000Z",
      },
    ],
    today: "2026-10-15",
    categories: [
      {
        id: "cat-1",
        businessId: "11111111-1111-4111-8111-111111111111",
        name: "Mains",
        sortOrder: 1,
        role: "regular" as const,
        createdAt: "2026-10-01T10:00:00.000Z",
      },
    ],
    collectionPoints: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Gare RER B",
        address: "Place du 8 mai 1945",
        postcode: "93210",
        feeCents: 0,
      },
    ],
    standardDeliveryEnabled: true,
    shopName: "Test Shop",
  })),
}));

vi.mock("@/features/orders", () => ({
  createManualOrderAction: vi.fn(),
  progressOrderStatusAction: vi.fn(),
  recordPaymentAction: vi.fn(),
  lookupGuestByPhoneAction: vi.fn(),
}));

describe("Orders Pages", () => {
  describe("OrdersPage (Screen M-20)", () => {
    it("authenticates session and renders order list", async () => {
      const page = await OrdersPage();
      render(page);

      expect(auth.requireManagerSession).toHaveBeenCalled();
      expect(screen.getByRole("heading", { name: "Orders", level: 1 })).toBeDefined();
      expect(screen.getByText("Jean Dupont")).toBeDefined();
      expect(screen.getByText("#42")).toBeDefined();
    });

    it("passes custom order periods to the server data layer", async () => {
      await OrdersPage({
        searchParams: Promise.resolve({
          period: "between",
          from: "2026-10-01",
          to: "2026-10-15",
        }),
      });

      expect(listOrders).toHaveBeenCalledWith({
        statusTab: "all",
        preset: "between",
        startDate: "2026-10-01",
        endDate: "2026-10-15",
      });
    });

    it("falls back to this week for invalid period values", async () => {
      await OrdersPage({
        searchParams: Promise.resolve({ period: "since", since: "2099-01-01" }),
      });

      expect(listOrders).toHaveBeenCalledWith({ statusTab: "all", preset: "this_week" });
    });

    it("opens on the saved default period cookie when ?period is absent (#370)", async () => {
      mockCookieGet.mockReturnValueOnce({ value: "today" });
      vi.mocked(listOrders).mockResolvedValueOnce({
        orders: [],
        period: { preset: "today" },
        today: "2026-10-15",
        counts: {
          active: 0,
          completed: 0,
          cancelled: 0,
          total: 0,
          unpaid: 0,
          pickup: 0,
          delivery: 0,
        },
      });

      const page = await OrdersPage();
      render(page);

      expect(listOrders).toHaveBeenCalledWith({ statusTab: "all", preset: "today" });
      // Opening on the saved default should not count the period as an active filter.
      expect(screen.queryByTestId("orders-filter-badge")).toBeNull();
    });

    it("lets an explicit ?period win over the saved default period cookie (#370)", async () => {
      mockCookieGet.mockReturnValueOnce({ value: "today" });

      await OrdersPage({
        searchParams: Promise.resolve({ period: "this_month" }),
      });

      expect(listOrders).toHaveBeenCalledWith({ statusTab: "all", preset: "this_month" });
    });

    it("falls back to this_week when the default period cookie is invalid (#370)", async () => {
      mockCookieGet.mockReturnValueOnce({ value: "since" });

      await OrdersPage();

      expect(listOrders).toHaveBeenCalledWith({ statusTab: "all", preset: "this_week" });
    });
  });

  describe("OrderDetailPage (Screen M-21)", () => {
    it("renders order detail with shop pickup fallback for valid order ID", async () => {
      const page = await OrderDetailPage({ params: Promise.resolve({ id: "ord-1" }) });
      render(page);

      expect(auth.requireManagerSession).toHaveBeenCalled();
      expect(screen.getByRole("heading", { name: "Order #42", level: 1 })).toBeDefined();
      expect(screen.getByText("Jean Dupont")).toBeDefined();
      expect(screen.getByTestId("order-pickup-name").textContent).toBe("Test Shop");
      expect(screen.getByTestId("order-pickup-address").textContent).toBe(
        "52 Quai de la Rapée, 75012 Paris",
      );
    });
  });

  describe("NewOrderPage (Screen M-30)", () => {
    it("renders manual order entry form with products and active collection points", async () => {
      const page = await NewOrderPage();
      render(page);

      expect(auth.requireManagerSession).toHaveBeenCalled();
      expect(screen.getByRole("heading", { name: "New Order", level: 1 })).toBeDefined();
      expect(screen.getByText("Burger Maison")).toBeDefined();
      expect(screen.getByText("12 in stock")).toBeDefined();
      // Collection points are a delivery method.
      expect(screen.queryByTestId("collection-point-select")).toBeNull();
      fireEvent.click(screen.getByTestId("service-type-delivery"));
      expect(screen.getByTestId("collection-point-select")).toBeDefined();
    });
  });
});
