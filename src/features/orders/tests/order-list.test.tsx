import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ManagerLocaleProvider } from "@/components/i18n";
import { OrderList } from "../components/order-list";
import { BusinessTimeZoneProvider } from "@/components/time/business-timezone";
import type { ListOrdersResult } from "../order-data";

const mockReplace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: mockReplace,
  }),
  useSearchParams: () => new URLSearchParams("tab=active&unpaid=true"),
}));

afterEach(() => {
  vi.clearAllMocks();
});

const mockInitialData: ListOrdersResult = {
  period: { preset: "this_week" },
  today: "2026-10-15",
  counts: {
    active: 2,
    completed: 1,
    cancelled: 3,
    total: 6,
    unpaid: 2,
    pickup: 4,
    delivery: 2,
  },
  orders: [
    {
      id: "ord-1",
      businessId: "biz-1",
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
      trackingToken: "tk-42",
      cancellationReason: null,
      notes: "Extra sauce",
      deliveryAddress: null,
      createdAt: "2026-10-13T12:00:00.000Z",
      updatedAt: "2026-10-13T12:00:00.000Z",
    },
    {
      id: "ord-2",
      businessId: "biz-1",
      orderNumber: 41,
      guestId: "g-2",
      guestName: "Sophie Martin",
      guestPhone: "+33687654321",
      serviceType: "delivery",
      channel: "storefront",
      status: "PREPARING",
      paid: "paid",
      paymentPreference: "revolut",
      paymentMethod: "revolut",
      paidAt: "2026-10-13T11:00:00.000Z",
      requestedDate: "2026-10-13",
      requestedTime: "19:30",
      items: [
        {
          id: "it-2",
          productId: "p-2",
          productName: "Salade César",
          quantity: 1,
          unitPrice: 900,
          totalPrice: 900,
        },
      ],
      totalAmount: 900,
      trackingToken: "tk-41",
      cancellationReason: null,
      notes: null,
      deliveryAddress: "123 Rue de la Paix",
      createdAt: "2026-10-13T11:00:00.000Z",
      updatedAt: "2026-10-13T11:00:00.000Z",
    },
    {
      id: "ord-3",
      businessId: "biz-1",
      orderNumber: 40,
      guestId: "g-3",
      guestName: "Marc Leroy",
      guestPhone: null,
      serviceType: "delivery",
      channel: "in-person",
      status: "COMPLETED",
      paid: "paid",
      paymentPreference: "on_handover",
      paymentMethod: "cash",
      paidAt: "2026-10-13T10:00:00.000Z",
      requestedDate: "2026-10-13",
      requestedTime: "12:00",
      items: [
        {
          id: "it-3",
          productId: "p-1",
          productName: "Burger Maison",
          quantity: 1,
          unitPrice: 850,
          totalPrice: 850,
        },
      ],
      totalAmount: 850,
      trackingToken: "tk-40",
      cancellationReason: null,
      notes: null,
      deliveryAddress: null,
      createdAt: "2026-10-13T09:00:00.000Z",
      updatedAt: "2026-10-13T10:00:00.000Z",
    },
    {
      id: "ord-4",
      businessId: "biz-1",
      orderNumber: 39,
      guestId: "g-4",
      guestName: "Lucie Dubois",
      guestPhone: "+33699999999",
      serviceType: "pickup",
      channel: "phone",
      status: "CANCELLED",
      paid: "unpaid",
      paymentPreference: "on_handover",
      paymentMethod: null,
      paidAt: null,
      requestedDate: "2026-10-12",
      requestedTime: null,
      items: [],
      totalAmount: 500,
      trackingToken: "tk-39",
      cancellationReason: "Client absent",
      notes: null,
      deliveryAddress: null,
      createdAt: "2026-10-12T18:00:00.000Z",
      updatedAt: "2026-10-12T18:30:00.000Z",
    },
    {
      id: "ord-5",
      businessId: "biz-1",
      orderNumber: 38,
      guestId: "g-5",
      guestName: "Emma Stone",
      guestPhone: "+33611112222",
      serviceType: "pickup",
      channel: "storefront",
      status: "CANCELLED",
      paid: "paid",
      paymentPreference: "revolut",
      paymentMethod: "revolut",
      paidAt: "2026-10-12T17:00:00.000Z",
      requestedDate: "2026-10-12",
      requestedTime: null,
      items: [],
      totalAmount: 1200,
      trackingToken: "tk-38",
      cancellationReason: "Kitchen issue",
      notes: null,
      deliveryAddress: null,
      createdAt: "2026-10-12T17:00:00.000Z",
      updatedAt: "2026-10-12T17:15:00.000Z",
    },
    {
      id: "ord-6",
      businessId: "biz-1",
      orderNumber: 37,
      guestId: "g-6",
      guestName: "Arthur Dent",
      guestPhone: "+33633334444",
      serviceType: "pickup",
      channel: "whatsapp",
      status: "CANCELLED",
      paid: "refunded",
      paymentPreference: "wero",
      paymentMethod: "wero",
      paidAt: "2026-10-12T16:00:00.000Z",
      refundedAt: "2026-10-12T16:30:00.000Z",
      requestedDate: "2026-10-12",
      requestedTime: null,
      items: [],
      totalAmount: 800,
      trackingToken: "tk-37",
      cancellationReason: "Out of stock item",
      notes: null,
      deliveryAddress: null,
      createdAt: "2026-10-12T16:00:00.000Z",
      updatedAt: "2026-10-12T16:30:00.000Z",
    },
  ],
};

describe("OrderList Component", () => {
  it("renders and navigates order periods through the URL only on Apply", async () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);

    fireEvent.click(screen.getByTestId("orders-filter-button"));
    expect(screen.getByTestId("order-period-tab-this_week").getAttribute("aria-selected")).toBe(
      "true",
    );

    fireEvent.mouseDown(screen.getByTestId("order-period-tab-today"));
    expect(mockReplace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("orders-filter-apply"));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        "/manage/orders?tab=active&unpaid=true&period=today",
        { scroll: false },
      ),
    );
  });

  it("updates custom order dates while preserving unrelated query params", async () => {
    const sinceData: ListOrdersResult = {
      ...mockInitialData,
      period: { preset: "since", sinceDate: "2026-10-10" },
    };
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={sinceData} />);

    fireEvent.click(screen.getByTestId("orders-filter-button"));
    fireEvent.change(screen.getByTestId("order-period-since-date"), {
      target: { value: "2026-10-12" },
    });
    expect(mockReplace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("orders-filter-apply"));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        "/manage/orders?tab=active&unpaid=true&period=since&since=2026-10-12",
        { scroll: false },
      ),
    );
  });
  it("renders status tabs with counts", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    expect(screen.getByTestId("tab-active").textContent).toContain("Active");
    expect(screen.getByTestId("tab-active").textContent).toContain("2");
    expect(screen.getByTestId("tab-completed").textContent).toContain("Completed");
    expect(screen.getByTestId("tab-completed").textContent).toContain("1");
    expect(screen.getByTestId("tab-cancelled").textContent).toContain("Cancelled");
    expect(screen.getByTestId("tab-cancelled").textContent).toContain("3");
  });

  it("shows active orders by default and highlights NEW orders", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    // Active orders ord-1 and ord-2 should be visible
    expect(screen.getByTestId("order-card-ord-1")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-2")).toBeDefined();

    // Completed ord-3 and cancelled ord-4 should not be in active tab
    expect(screen.queryByTestId("order-card-ord-3")).toBeNull();
    expect(screen.queryByTestId("order-card-ord-4")).toBeNull();

    // Check NEW highlight
    const newCard = screen.getByTestId("order-card-ord-1");
    expect(newCard.className).toContain("border-info");
    expect(newCard.textContent).toContain("New");
  });

  it("renders the list in the manager's French locale", () => {
    render(
      <ManagerLocaleProvider locale="fr">
        <OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />
      </ManagerLocaleProvider>,
    );

    expect(screen.getByRole("heading", { name: "Commandes" })).toBeDefined();
    expect(screen.getByTestId("tab-active").textContent).toContain("En cours");
    expect(screen.getByTestId("orders-filter-button").getAttribute("aria-label")).toBe("Filtres");
    expect(screen.getByTestId("order-card-ord-1").textContent).toContain("Nouvelle");
    expect(screen.getByTestId("order-card-ord-1").textContent).toContain("Retrait");
    expect(screen.getByTestId("order-card-ord-1").textContent).toContain("17,00");

    fireEvent.click(screen.getByTestId("orders-filter-button"));
    expect(screen.getByTestId("orders-filter-sheet").textContent).toContain(
      "Filtrer les commandes",
    );
    expect(screen.getByTestId("orders-filter-apply").textContent).toBe("Afficher 2 commandes");
  });

  it("switches to completed tab and displays completed orders", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    fireEvent.mouseDown(screen.getByTestId("tab-completed"));

    expect(screen.getByTestId("order-card-ord-3")).toBeDefined();
    expect(screen.queryByTestId("order-card-ord-1")).toBeNull();
  });

  it("switches to cancelled tab and displays cancelled orders with refund due and refunded badges", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    fireEvent.mouseDown(screen.getByTestId("tab-cancelled"));

    expect(screen.getByTestId("order-card-ord-4")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-5")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-6")).toBeDefined();

    // ord-5 is CANCELLED and paid -> shows Refund Due
    expect(screen.getByTestId("order-card-ord-5").textContent).toContain("Refund Due");

    // ord-6 is CANCELLED and refunded -> shows Refunded
    expect(screen.getByTestId("order-card-ord-6").textContent).toContain("Refunded");

    // ord-4 is CANCELLED and unpaid -> shows Unpaid
    expect(screen.getByTestId("order-card-ord-4").textContent).toContain("Unpaid");

    expect(screen.queryByTestId("order-card-ord-1")).toBeNull();
  });

  it("moves between status tabs with the arrow keys", async () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    const active = screen.getByTestId("tab-active");
    active.focus();
    fireEvent.keyDown(active, { key: "ArrowRight" });
    await waitFor(() =>
      expect(screen.getByTestId("tab-completed").getAttribute("aria-selected")).toBe("true"),
    );
  });

  it("filters active orders by payment via the filter sheet", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    fireEvent.click(screen.getByTestId("orders-filter-button"));
    fireEvent.click(screen.getByTestId("filter-payment-unpaid"));

    // Draft change does not filter the list until Apply is clicked
    expect(screen.getByTestId("order-card-ord-2")).toBeDefined();
    expect(screen.getByTestId("orders-filter-apply").textContent).toBe("Show 1 order");

    fireEvent.click(screen.getByTestId("orders-filter-apply"));

    // ord-1 is unpaid, ord-2 is paid
    expect(screen.getByTestId("order-card-ord-1")).toBeDefined();
    expect(screen.queryByTestId("order-card-ord-2")).toBeNull();
    expect(screen.getByTestId("orders-filter-badge").textContent).toBe("1");
  });

  it("filters active orders by fulfilment via the filter sheet", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    fireEvent.click(screen.getByTestId("orders-filter-button"));
    fireEvent.click(screen.getByTestId("filter-fulfilment-delivery"));
    fireEvent.click(screen.getByTestId("orders-filter-apply"));

    // ord-2 is delivery, ord-1 is pickup
    expect(screen.getByTestId("order-card-ord-2")).toBeDefined();
    expect(screen.queryByTestId("order-card-ord-1")).toBeNull();
  });

  it("searches orders by guest name or phone or order number", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    const searchInput = screen.getByTestId("order-search-input");

    // Search by guest name
    fireEvent.change(searchInput, { target: { value: "Sophie" } });
    expect(screen.getByTestId("order-card-ord-2")).toBeDefined();
    expect(screen.queryByTestId("order-card-ord-1")).toBeNull();

    // Search by order reference
    fireEvent.change(searchInput, { target: { value: "42" } });
    expect(screen.getByTestId("order-card-ord-1")).toBeDefined();
    expect(screen.queryByTestId("order-card-ord-2")).toBeNull();
  });

  it("renders empty state when no orders match search", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    const searchInput = screen.getByTestId("order-search-input");
    fireEvent.change(searchInput, { target: { value: "NonExistent" } });

    expect(screen.getByTestId("orders-empty-state")).toBeDefined();
    expect(screen.getByText("No orders found")).toBeDefined();
  });

  it("renders 'Accept' quick progress button for NEW orders", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);
    const acceptBtn = screen.getByTestId("quick-progress-ord-1");
    expect(acceptBtn.textContent).toContain("Accept");
  });

  it("displays submittedName mismatch badge and matches search on submittedName", () => {
    const dataWithMismatch: ListOrdersResult = {
      ...mockInitialData,
      orders: [
        { ...mockInitialData.orders[0], submittedName: "Marc" },
        ...mockInitialData.orders.slice(1),
      ],
    };
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={dataWithMismatch} />);
    expect(screen.getByTestId("order-submitted-name-badge").textContent).toBe("Ordered as Marc");

    const searchInput = screen.getByTestId("order-search-input");
    fireEvent.change(searchInput, { target: { value: "Marc" } });
    expect(screen.getByTestId("order-card-ord-1")).toBeDefined();
  });

  it("reads due dates against 'now' on the business calendar (#168)", () => {
    const dueToday = {
      ...mockInitialData,
      orders: mockInitialData.orders.map((o) => ({
        ...o,
        status: "CONFIRMED" as const,
        requestedDate: "2026-10-14",
        requestedTime: "23:00",
      })),
    };
    // 22:30 UTC on 14 Oct is 00:30 on 15 Oct in Paris: due yesterday; in New York it is 18:30
    // on the 14th and the 23:00 deadline is still ahead
    const { unmount } = render(
      <BusinessTimeZoneProvider timeZone="Europe/Paris">
        <OrderList now="2026-10-14T22:30:00.000Z" initialData={dueToday} />
      </BusinessTimeZoneProvider>,
    );
    expect(screen.getAllByText("(-1d)").length).toBeGreaterThan(0);
    unmount();

    render(
      <BusinessTimeZoneProvider timeZone="America/New_York">
        <OrderList now="2026-10-14T22:30:00.000Z" initialData={dueToday} />
      </BusinessTimeZoneProvider>,
    );
    expect(screen.queryByText("(-1d)")).toBeNull();
    expect(screen.queryByText("(-overdue)")).toBeNull();
  });

  it("shows Store Pickup, Standard delivery · address, and Collection point · name with fee row (#419)", () => {
    const relayName = "Gare RER B - La Plaine Stade de France (Sortie Nord)";
    const dataWithRelay: ListOrdersResult = {
      ...mockInitialData,
      orders: [
        {
          ...mockInitialData.orders[0],
          id: "ord-relay",
          orderNumber: 99,
          serviceType: "delivery",
          deliveryMethod: "collection_point",
          collectionPoint: {
            id: "11111111-1111-4111-8111-111111111111",
            name: relayName,
            address: "Place du 8 mai 1945, 93210",
          },
          collectionPointFeeCents: 150,
        },
        mockInitialData.orders[0], // shop pickup
        { ...mockInitialData.orders[1], deliveryMethod: "standard" }, // standard delivery
      ],
    };

    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={dataWithRelay} />);

    // Collection point card shows "Collection point · <name>" with truncate class and fee row
    const relayCard = screen.getByTestId("order-card-ord-relay");
    const relayBadge = relayCard.querySelector('[data-testid="order-collection-point"]');
    expect(relayBadge?.textContent).toBe(`Collection point · ${relayName}`);
    expect(relayBadge?.className).toContain("truncate");
    expect(relayCard.textContent).not.toContain("Store Pickup");
    const feeRow = screen.getByTestId("order-collection-point-fee-ord-relay");
    expect(feeRow.textContent).toContain("Collection point fee");
    expect(feeRow.textContent).toContain("€1.50");

    // Shop pickup card shows Store Pickup and no fee row
    const shopCard = screen.getByTestId("order-card-ord-1");
    expect(shopCard.textContent).toContain("Store Pickup");
    expect(shopCard.querySelector('[data-testid="order-collection-point"]')).toBeNull();
    expect(screen.queryByTestId("order-collection-point-fee-ord-1")).toBeNull();

    // Standard delivery card shows "Standard delivery · <address>", no collection point or fee row
    const deliveryCard = screen.getByTestId("order-card-ord-2");
    expect(deliveryCard.textContent).toContain("Standard delivery · 123 Rue de la Paix");
    expect(deliveryCard.querySelector('[data-testid="order-collection-point"]')).toBeNull();
    expect(screen.queryByTestId("order-collection-point-fee-ord-2")).toBeNull();
  });

  it("shows only the Collection point label, with no bogus name or fee row, when the point was deleted (#419)", () => {
    const dataWithDeletedRelay: ListOrdersResult = {
      ...mockInitialData,
      orders: [
        {
          ...mockInitialData.orders[0],
          id: "ord-deleted-relay",
          orderNumber: 100,
          serviceType: "delivery",
          deliveryMethod: "collection_point",
          collectionPoint: null,
          collectionPointFeeCents: 0,
        },
      ],
    };

    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={dataWithDeletedRelay} />);

    const card = screen.getByTestId("order-card-ord-deleted-relay");
    const badge = card.querySelector('[data-testid="order-collection-point"]');
    expect(badge?.textContent).toBe("Collection point");
    expect(card.textContent).not.toContain("Store Pickup");
    expect(screen.queryByTestId("order-collection-point-fee-ord-deleted-relay")).toBeNull();
  });

  it("discards draft changes when dismissed without Apply (#365)", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);

    fireEvent.click(screen.getByTestId("orders-filter-button"));
    fireEvent.click(screen.getByTestId("filter-payment-unpaid"));
    fireEvent.click(screen.getByTestId("filter-fulfilment-delivery"));
    expect(screen.getByTestId("orders-filter-apply").textContent).toBe("Show 0 orders");

    // Dismiss via the sheet's Close button
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Applied filters remain untouched
    expect(screen.getByTestId("order-card-ord-1")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-2")).toBeDefined();
    expect(screen.queryByTestId("orders-filter-badge")).toBeNull();

    // Reopening shows draft reset back to applied state
    fireEvent.click(screen.getByTestId("orders-filter-button"));
    expect(screen.getByTestId("filter-payment-unpaid").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("orders-filter-apply").textContent).toBe("Show 2 orders");
  });

  it("supports collapsible sections, Active sub-status multi-choice, and Status sync (#365)", () => {
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={mockInitialData} />);

    fireEvent.click(screen.getByTestId("orders-filter-button"));

    // Collapse & expand Date section
    const dateToggle = screen.getByTestId("filter-section-toggle-date");
    expect(dateToggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(dateToggle);
    expect(dateToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("filter-section-date")).toBeNull();
    fireEvent.click(dateToggle);
    expect(screen.getByTestId("filter-section-date")).toBeDefined();

    // Select PREPARING sub-status under Active
    fireEvent.click(screen.getByTestId("filter-substatus-PREPARING"));
    expect(screen.getByTestId("orders-filter-apply").textContent).toBe("Show 1 order");

    // Switching Status in sheet to Cancelled hides Active sub-statuses and updates live count
    fireEvent.click(screen.getByTestId("filter-status-tab-cancelled"));
    expect(screen.queryByTestId("filter-substatus-group")).toBeNull();
    expect(screen.getByTestId("orders-filter-apply").textContent).toBe("Show 3 orders");

    // Apply switches the top Status Tabs to Cancelled
    fireEvent.click(screen.getByTestId("orders-filter-apply"));
    expect(screen.getByTestId("tab-cancelled").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("order-card-ord-4")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-5")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-6")).toBeDefined();

    // Switch back to Active via top Tabs, then reopen sheet -> sub-status filter is still intact
    fireEvent.mouseDown(screen.getByTestId("tab-active"));
    expect(screen.queryByTestId("order-card-ord-1")).toBeNull();
    expect(screen.getByTestId("order-card-ord-2")).toBeDefined();
  });

  it("resets draft sub-options and period on 'All' while keeping main status category (#365)", async () => {
    const todayData: ListOrdersResult = {
      ...mockInitialData,
      period: { preset: "today" },
    };
    render(
      <OrderList
        now="2026-10-15T12:00:00.000Z"
        initialData={todayData}
        initialTab="cancelled"
        initialUnpaidOnly
      />,
    );

    // Initially: period=today (1) + payment=unpaid (1) -> badge 2
    expect(screen.getByTestId("orders-filter-badge").textContent).toBe("2");
    expect(screen.getByTestId("orders-filter-button").getAttribute("aria-label")).toBe(
      "Filters, 2 active",
    );

    fireEvent.click(screen.getByTestId("orders-filter-button"));
    expect(screen.getByTestId("filter-status-tab-cancelled").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByTestId("filter-payment-unpaid").getAttribute("aria-pressed")).toBe("true");

    // Click "All" reset inside the sheet
    fireEvent.click(screen.getByTestId("orders-filter-reset"));

    // Period resets to this_week, payment clears, but main status stays Cancelled
    expect(screen.getByTestId("order-period-tab-this_week").getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(screen.getByTestId("filter-payment-unpaid").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("filter-status-tab-cancelled").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByTestId("orders-filter-apply").textContent).toBe("Show 3 orders");

    // Reset does not navigate or clear applied filters until Apply is clicked
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId("orders-filter-badge").textContent).toBe("2");

    fireEvent.click(screen.getByTestId("orders-filter-apply"));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        "/manage/orders?tab=active&unpaid=true&period=this_week",
        { scroll: false },
      ),
    );
    expect(screen.getByTestId("order-card-ord-4")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-5")).toBeDefined();
    expect(screen.getByTestId("order-card-ord-6")).toBeDefined();
  });

  it("counts all 4 engaged non-default filter categories on the filter icon badge (#365)", () => {
    const monthData: ListOrdersResult = {
      ...mockInitialData,
      period: { preset: "this_month" },
    };
    render(<OrderList now="2026-10-15T12:00:00.000Z" initialData={monthData} />);

    // Period != this_week -> 1
    expect(screen.getByTestId("orders-filter-badge").textContent).toBe("1");

    fireEvent.click(screen.getByTestId("orders-filter-button"));
    fireEvent.click(screen.getByTestId("filter-substatus-NEW"));
    fireEvent.click(screen.getByTestId("filter-payment-unpaid"));
    fireEvent.click(screen.getByTestId("filter-payment-paid"));
    fireEvent.click(screen.getByTestId("filter-fulfilment-pickup"));
    fireEvent.click(screen.getByTestId("orders-filter-apply"));

    // Period (1) + sub-status (1) + payment (1) + fulfilment (1) = 4
    expect(screen.getByTestId("orders-filter-badge").textContent).toBe("4");
    expect(screen.getByTestId("orders-filter-button").getAttribute("aria-label")).toBe(
      "Filters, 4 active",
    );
  });

  it("treats saved defaultPeriod as baseline for filter badge count and reset (#370)", async () => {
    const todayData: ListOrdersResult = {
      ...mockInitialData,
      period: { preset: "today" },
    };
    const { rerender } = render(
      <OrderList
        now="2026-10-15T12:00:00.000Z"
        initialData={todayData}
        defaultPeriod={{ preset: "today" }}
      />,
    );

    // Period matches saved default -> no filter badge
    expect(screen.queryByTestId("orders-filter-badge")).toBeNull();

    // Switching away from defaultPeriod counts as 1 active filter
    rerender(
      <OrderList
        now="2026-10-15T12:00:00.000Z"
        initialData={{ ...mockInitialData, period: { preset: "this_week" } }}
        defaultPeriod={{ preset: "today" }}
      />,
    );
    expect(screen.getByTestId("orders-filter-badge").textContent).toBe("1");

    // Reset in filter sheet restores defaultPeriod ("today"), not hardcoded "this_week"
    fireEvent.click(screen.getByTestId("orders-filter-button"));
    fireEvent.click(screen.getByTestId("orders-filter-reset"));
    expect(screen.getByTestId("order-period-tab-today").getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByTestId("orders-filter-apply"));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        "/manage/orders?tab=active&unpaid=true&period=today",
        { scroll: false },
      ),
    );
  });

  it("resets to defaultPeriod from empty state Clear filters (#370)", async () => {
    render(
      <OrderList
        now="2026-10-15T12:00:00.000Z"
        initialData={{ ...mockInitialData, period: { preset: "this_week" } }}
        defaultPeriod={{ preset: "all" }}
      />,
    );

    fireEvent.change(screen.getByTestId("order-search-input"), {
      target: { value: "NonExistent" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("/manage/orders?tab=active&unpaid=true&period=all", {
        scroll: false,
      }),
    );
  });
});
