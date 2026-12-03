import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ManagerLocaleProvider } from "@/components/i18n";
import { ManualOrderForm } from "../components/manual-order-form";
import type { ManualOrderPickupOption } from "../order-data";
import type { Product, ProductCategory } from "@/domain";
import * as actions from "../order-actions";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

const mockProducts: Product[] = [
  {
    id: "p-1",
    businessId: "biz-1",
    categoryId: "cat-1",
    name: "Burger Maison",
    description: null,
    price: 850,
    unitCost: 300,
    stock: 5,
    visible: true,
    allergens: [],
    suggestAddOns: true,
    imageUrl: null,
    createdAt: "2026-10-01T10:00:00.000Z",
    updatedAt: "2026-10-01T10:00:00.000Z",
  },
  {
    id: "p-2",
    businessId: "biz-1",
    categoryId: "cat-1",
    name: "Frites Maison",
    description: null,
    price: 450,
    unitCost: 150,
    stock: 0, // Out of stock
    visible: true,
    allergens: [],
    suggestAddOns: true,
    imageUrl: null,
    createdAt: "2026-10-01T10:00:00.000Z",
    updatedAt: "2026-10-01T10:00:00.000Z",
  },
];

describe("ManualOrderForm Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders all form sections and products with stock badges", () => {
    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

    expect(screen.getByText("Step 1: Guest Information")).toBeDefined();
    expect(screen.getByText("Step 2: Service & Timing")).toBeDefined();
    expect(screen.getByText("Step 3: Product Selection")).toBeDefined();
    expect(screen.getByText("Step 4: Order Summary")).toBeDefined();

    expect(screen.getByText("Burger Maison")).toBeDefined();
    expect(screen.getByText(/5 in stock/)).toBeDefined();
    expect(screen.getByText("Frites Maison")).toBeDefined();
    expect(screen.getByText("Out of stock")).toBeDefined();
  });

  it("renders boxed cancel button in header and opens order preview modal via preview & create", () => {
    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);
    expect(screen.getByTestId("cancel-header-button")).toBeDefined();

    // Select 1 burger, fill guest name & phone
    fireEvent.change(screen.getByTestId("guest-phone-input"), {
      target: { value: "+33612345678" },
    });
    fireEvent.change(screen.getByTestId("guest-name-input"), {
      target: { value: "Jean Dupont" },
    });
    const burgerRow = screen.getByTestId("product-row-p-1");
    const incrementBtn = burgerRow.querySelector('button[aria-label="Increase quantity"]')!;
    fireEvent.click(incrementBtn);

    const previewBtn = screen.getByTestId("create-order-submit-button");
    fireEvent.click(previewBtn);

    expect(screen.getByTestId("order-preview-dialog")).toBeDefined();
    expect(screen.getByText("Order Preview")).toBeDefined();
  });

  it("looks up existing guest on phone blur, locks name input, and unlocks with pencil button and toast", async () => {
    vi.spyOn(actions, "lookupGuestByPhoneAction").mockResolvedValueOnce({
      ok: true,
      data: {
        id: "g-1",
        name: "Jean Dupont",
        address: "10 Rue de Paris",
      },
    });

    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);
    const phoneInput = screen.getByTestId("guest-phone-input");

    fireEvent.change(phoneInput, { target: { value: "+33612345678" } });
    fireEvent.blur(phoneInput);

    await waitFor(() => {
      expect(screen.getByTestId("guest-matched-badge")).toBeDefined();
      const nameInput = screen.getByTestId("guest-name-input") as HTMLInputElement;
      expect(nameInput.value).toBe("Jean Dupont");
      expect(nameInput.disabled).toBe(true);
    });

    // Click pencil button to unlock
    const unlockBtn = screen.getByTestId("unlock-guest-name-button");
    fireEvent.click(unlockBtn);

    const nameInputAfter = screen.getByTestId("guest-name-input") as HTMLInputElement;
    expect(nameInputAfter.disabled).toBe(false);
    expect(screen.getByTestId("guest-name-update-toast").textContent).toContain(
      "Editing this name will update it for all orders linked to this phone number",
    );
  });

  it("disables preview button until phone and name pass syntax validation", () => {
    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

    // Select 1 burger
    const burgerRow = screen.getByTestId("product-row-p-1");
    const incrementBtn = burgerRow.querySelector('button[aria-label="Increase quantity"]')!;
    fireEvent.click(incrementBtn);

    const previewBtn = screen.getByTestId("create-order-submit-button") as HTMLButtonElement;
    expect(previewBtn.disabled).toBe(true);

    // Invalid phone + valid name -> still disabled
    fireEvent.change(screen.getByTestId("guest-phone-input"), { target: { value: "123" } });
    fireEvent.change(screen.getByTestId("guest-name-input"), { target: { value: "Jean Dupont" } });
    expect(previewBtn.disabled).toBe(true);

    // Valid phone + 1-char invalid name -> still disabled
    fireEvent.change(screen.getByTestId("guest-phone-input"), {
      target: { value: "06 12 34 56 78" },
    });
    fireEvent.change(screen.getByTestId("guest-name-input"), { target: { value: "J" } });
    expect(previewBtn.disabled).toBe(true);

    // Valid phone + valid 2+ char name -> enabled!
    fireEvent.change(screen.getByTestId("guest-name-input"), { target: { value: "Jean Dupont" } });
    expect(previewBtn.disabled).toBe(false);
  });

  it("increments quantity and updates order total", () => {
    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

    // Burger stepper
    const burgerRow = screen.getByTestId("product-row-p-1");
    const incrementBtn = burgerRow.querySelector('button[aria-label="Increase quantity"]')!;

    fireEvent.click(incrementBtn);
    fireEvent.click(incrementBtn);

    // Total should be 2 * 8.50 = 17.00
    expect(screen.getByTestId("create-order-submit-button").textContent).toContain("€17.00");
  });

  it("prevents incrementing out of stock product", () => {
    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

    // Frites stepper has stock 0
    const fritesRow = screen.getByTestId("product-row-p-2");
    const incrementBtn = fritesRow.querySelector(
      'button[aria-label="Increase quantity"]',
    )! as HTMLButtonElement;
    expect(incrementBtn.disabled).toBe(true);
  });

  it("shows delivery address field when delivery is selected", () => {
    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);
    expect(screen.queryByTestId("delivery-address-input")).toBeNull();

    fireEvent.click(screen.getByTestId("service-type-delivery"));
    expect(screen.getByTestId("delivery-address-input")).toBeDefined();
  });

  it("submits manual order through preview confirmation and redirects on success", async () => {
    const createSpy = vi.spyOn(actions, "createManualOrderAction").mockResolvedValueOnce({
      ok: true,
      data: {
        id: "ord-new-1",
        businessId: "biz-1",
        orderNumber: 43,
        guestId: "g-1",
        serviceType: "pickup",
        channel: "phone",
        status: "CONFIRMED",
        paid: "unpaid",
        paymentPreference: "on_handover",
        paymentMethod: null,
        paidAt: null,
        requestedDate: "2026-10-13",
        requestedTime: null,
        items: [],
        totalAmount: 850,
        createdAt: "2026-10-13T12:00:00.000Z",
        updatedAt: "2026-10-13T12:00:00.000Z",
      },
    });

    render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

    // Fill phone and name
    fireEvent.change(screen.getByTestId("guest-phone-input"), {
      target: { value: "+33612345678" },
    });
    fireEvent.change(screen.getByTestId("guest-name-input"), {
      target: { value: "Jean Dupont" },
    });

    // Select 1 burger
    const burgerRow = screen.getByTestId("product-row-p-1");
    const incrementBtn = burgerRow.querySelector('button[aria-label="Increase quantity"]')!;
    fireEvent.click(incrementBtn);

    // Open Preview via bottom bar button
    fireEvent.click(screen.getByTestId("create-order-submit-button"));

    // Modal appears
    expect(screen.getByTestId("order-preview-dialog")).toBeDefined();

    // Confirm & Create in dialog
    fireEvent.click(screen.getByTestId("confirm-create-order-button"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          guestPhone: "+33612345678",
          guestName: "Jean Dupont",
          serviceType: "pickup",
          channel: "phone",
          items: [{ productId: "p-1", quantity: 1 }],
        }),
      );
      expect(mockPush).toHaveBeenCalledWith("/manage/orders/ord-new-1");
    });
  });

  describe("Collection point selector (#387)", () => {
    const relayA: ManualOrderPickupOption = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Gare RER B - La Plaine",
      address: "Place du 8 mai 1945",
      postcode: "93210",
      feeCents: 0,
    };
    const relayB: ManualOrderPickupOption = {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Marché de Montreuil",
      address: "12 Place Jean Jaurès",
      postcode: "93100",
      feeCents: 200,
    };

    function fillValidGuestAndItem() {
      fireEvent.change(screen.getByTestId("guest-phone-input"), {
        target: { value: "+33612345678" },
      });
      fireEvent.change(screen.getByTestId("guest-name-input"), {
        target: { value: "Jean Dupont" },
      });
      const burgerRow = screen.getByTestId("product-row-p-1");
      const incrementBtn = burgerRow.querySelector('button[aria-label="Increase quantity"]')!;
      fireEvent.click(incrementBtn);
    }

    const created = (serviceType: "pickup" | "delivery") => ({
      ok: true as const,
      data: {
        id: "ord-1",
        businessId: "biz-1",
        orderNumber: 44,
        guestId: "g-1",
        serviceType,
        channel: "phone" as const,
        status: "CONFIRMED" as const,
        paid: "unpaid" as const,
        paymentPreference: "on_handover" as const,
        paymentMethod: null,
        paidAt: null,
        requestedDate: "2026-10-15",
        requestedTime: null,
        items: [],
        totalAmount: 850,
        createdAt: "2026-10-15T12:00:00.000Z",
        updatedAt: "2026-10-15T12:00:00.000Z",
      },
    });

    it("hides collection point select when there are no active points", () => {
      render(
        <ManualOrderForm
          today="2026-10-15"
          products={mockProducts}
          collectionPoints={[]}
          standardDeliveryEnabled={true}
        />,
      );
      fireEvent.click(screen.getByTestId("service-type-delivery"));
      expect(screen.queryByTestId("collection-point-select")).toBeNull();
    });

    it("offers standard delivery and the points on Delivery only, and sends a collection point delivery", async () => {
      const createSpy = vi
        .spyOn(actions, "createManualOrderAction")
        .mockResolvedValueOnce(created("delivery"));

      render(
        <ManualOrderForm
          today="2026-10-15"
          products={mockProducts}
          collectionPoints={[relayA, relayB]}
          standardDeliveryEnabled={true}
        />,
      );

      // Pickup is the shop: no select.
      expect(screen.queryByTestId("collection-point-select")).toBeNull();
      fireEvent.click(screen.getByTestId("service-type-delivery"));
      const select = screen.getByTestId("collection-point-select") as HTMLSelectElement;
      expect(select.value).toBe("");
      expect(select.required).toBe(false);
      expect(select.options[0].textContent).toBe("Standard delivery");
      // Standard delivery asks for an address.
      expect(screen.getByTestId("delivery-address-input")).toBeDefined();

      fillValidGuestAndItem();
      // Select a point with a €2.00 fee: the address field goes away and the total includes the fee.
      fireEvent.change(select, { target: { value: relayB.id } });
      const hintId = select.getAttribute("aria-describedby");
      expect(document.getElementById(hintId!)?.textContent).toBe("12 Place Jean Jaurès, 93100");
      expect(screen.queryByTestId("delivery-address-input")).toBeNull();
      expect(screen.getByTestId("create-order-submit-button").textContent).toContain("€10.50");

      fireEvent.click(screen.getByTestId("create-order-submit-button"));
      expect(screen.getByTestId("preview-collection-point").textContent).toContain(relayB.name);
      expect(screen.getByTestId("preview-pickup-fee").textContent).toContain("€2.00");
      fireEvent.click(screen.getByTestId("confirm-create-order-button"));

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            serviceType: "delivery",
            deliveryMethod: "collection_point",
            collectionPointId: relayB.id,
            deliveryAddress: null,
          }),
        );
      });
    });

    it("requires choosing a point when standard delivery is disabled", async () => {
      const createSpy = vi
        .spyOn(actions, "createManualOrderAction")
        .mockResolvedValueOnce(created("delivery"));

      render(
        <ManualOrderForm
          today="2026-10-15"
          products={mockProducts}
          collectionPoints={[relayA, relayB]}
          standardDeliveryEnabled={false}
        />,
      );
      fireEvent.click(screen.getByTestId("service-type-delivery"));

      const select = screen.getByTestId("collection-point-select") as HTMLSelectElement;
      expect(select.required).toBe(true);
      expect(select.getAttribute("aria-required")).toBe("true");
      expect(select.value).toBe("");
      expect(select.options[0].textContent).toContain("Choose a collection point");

      fillValidGuestAndItem();
      // Without a point the method is standard delivery: it still needs an address first.
      fireEvent.change(screen.getByTestId("delivery-address-input"), {
        target: { value: "10 Rue de Rivoli, Paris" },
      });
      const previewBtn = screen.getByTestId("create-order-submit-button") as HTMLButtonElement;
      expect(previewBtn.disabled).toBe(true);

      fireEvent.submit(screen.getByTestId("manual-order-form"));
      expect(select.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByTestId("collection-point-field-error").textContent).toContain(
        "Please choose a collection point.",
      );

      fireEvent.change(select, { target: { value: relayA.id } });
      expect(select.getAttribute("aria-invalid")).toBeNull();
      expect(previewBtn.disabled).toBe(false);

      fireEvent.click(previewBtn);
      fireEvent.click(screen.getByTestId("confirm-create-order-button"));

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            serviceType: "delivery",
            deliveryMethod: "collection_point",
            collectionPointId: relayA.id,
          }),
        );
      });
    });

    it("sends a standard delivery with its address, and a pickup without method or point", async () => {
      const createSpy = vi
        .spyOn(actions, "createManualOrderAction")
        .mockResolvedValue(created("delivery"));

      render(
        <ManualOrderForm
          today="2026-10-15"
          products={mockProducts}
          collectionPoints={[relayA]}
          standardDeliveryEnabled={true}
        />,
      );

      fillValidGuestAndItem();
      fireEvent.click(screen.getByTestId("service-type-delivery"));
      fireEvent.change(screen.getByTestId("delivery-address-input"), {
        target: { value: "10 Rue de Rivoli, Paris" },
      });
      fireEvent.change(screen.getByTestId("delivery-postcode-input"), {
        target: { value: "75001" },
      });
      fireEvent.click(screen.getByTestId("create-order-submit-button"));
      fireEvent.click(screen.getByTestId("confirm-create-order-button"));
      await waitFor(() => {
        expect(createSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            serviceType: "delivery",
            deliveryMethod: "standard",
            deliveryAddress: "10 Rue de Rivoli, Paris",
            deliveryPostcode: "75001",
            collectionPointId: null,
          }),
        );
      });
    });

    it("marks the postcode invalid when server delivery-area validation rejects it", async () => {
      vi.spyOn(actions, "createManualOrderAction").mockResolvedValueOnce({
        ok: false,
        code: "CONFLICT",
        reason: "DELIVERY_POSTCODE_NOT_ALLOWED",
        message: "This address postcode is outside the delivery area.",
      });
      render(
        <ManualOrderForm
          today="2026-10-15"
          products={mockProducts}
          collectionPoints={[]}
          standardDeliveryEnabled
        />,
      );

      fillValidGuestAndItem();
      fireEvent.click(screen.getByTestId("service-type-delivery"));
      fireEvent.change(screen.getByTestId("delivery-address-input"), {
        target: { value: "10 Rue de Rivoli, Paris" },
      });
      const postcode = screen.getByTestId("delivery-postcode-input");
      fireEvent.change(postcode, { target: { value: "69001" } });
      fireEvent.click(screen.getByTestId("create-order-submit-button"));
      fireEvent.click(screen.getByTestId("confirm-create-order-button"));

      expect(await screen.findByText("This postcode is outside the delivery area.")).toBeDefined();
      expect(postcode.getAttribute("aria-invalid")).toBe("true");
      expect(postcode.getAttribute("aria-describedby")).toBe("manual-order-error");
    });

    it("sends a pickup without delivery method, address or point", async () => {
      const createSpy = vi
        .spyOn(actions, "createManualOrderAction")
        .mockResolvedValueOnce(created("pickup"));

      render(
        <ManualOrderForm
          today="2026-10-15"
          products={mockProducts}
          collectionPoints={[relayA]}
          standardDeliveryEnabled={true}
        />,
      );

      fillValidGuestAndItem();
      fireEvent.click(screen.getByTestId("create-order-submit-button"));
      fireEvent.click(screen.getByTestId("confirm-create-order-button"));
      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            serviceType: "pickup",
            deliveryMethod: null,
            deliveryAddress: null,
            collectionPointId: null,
          }),
        );
      });
    });

    it("renders French collection point labels", () => {
      render(
        <ManagerLocaleProvider locale="fr">
          <ManualOrderForm
            today="2026-10-15"
            products={mockProducts}
            collectionPoints={[relayA]}
            standardDeliveryEnabled={true}
          />
        </ManagerLocaleProvider>,
      );
      fireEvent.click(screen.getByTestId("service-type-delivery"));

      expect(screen.getByLabelText("Point relais")).toBeDefined();
      const select = screen.getByTestId("collection-point-select") as HTMLSelectElement;
      expect(select.options[0].textContent).toBe("Livraison standard");
    });
  });

  describe("Category grouping and navigation (#366)", () => {
    const categories: ProductCategory[] = [
      {
        id: "cat-drinks",
        businessId: "biz-1",
        name: "Drinks",
        sortOrder: 2,
        role: "drinks",
        createdAt: "2026-10-01T10:00:00.000Z",
      },
      {
        id: "cat-mains",
        businessId: "biz-1",
        name: "Mains",
        sortOrder: 1,
        role: "regular",
        createdAt: "2026-10-01T10:00:00.000Z",
      },
    ];

    const multiCatProducts: Product[] = [
      {
        ...mockProducts[0],
        id: "p-burger",
        categoryId: "cat-mains",
        name: "Burger Maison",
      },
      {
        ...mockProducts[0],
        id: "p-cola",
        categoryId: "cat-drinks",
        name: "Craft Cola",
        price: 350,
      },
      {
        ...mockProducts[0],
        id: "p-fries",
        categoryId: "cat-mains",
        name: "Loaded Fries",
        price: 500,
      },
    ];

    it("groups products by category sorted by sortOrder and wires CategoryNav scroll", () => {
      render(
        <ManualOrderForm today="2026-10-15" products={multiCatProducts} categories={categories} />,
      );

      expect(screen.getByTestId("manual-order-category-nav")).toBeDefined();
      const sections = screen.getAllByTestId(/^category-section-/);
      expect(sections.map((s) => s.getAttribute("data-testid"))).toEqual([
        "category-section-cat-mains",
        "category-section-cat-drinks",
      ]);

      expect(screen.getByTestId("category-count-cat-mains").textContent).toContain("2");
      expect(screen.getByTestId("category-count-cat-drinks").textContent).toContain("1");
      expect(
        screen
          .getByTestId("category-group-cat-mains")
          .querySelector('[data-testid="product-row-p-burger"]'),
      ).not.toBeNull();
      expect(
        screen
          .getByTestId("category-group-cat-drinks")
          .querySelector('[data-testid="product-row-p-cola"]'),
      ).not.toBeNull();

      const drinksHeading = document.getElementById("category-heading-cat-drinks")!;
      const scrollSpy = vi.fn();
      drinksHeading.scrollIntoView = scrollSpy;
      fireEvent.click(screen.getByTestId("category-nav-tab-cat-drinks"));
      expect(scrollSpy).toHaveBeenCalled();
    });

    it("keeps search results grouped under their category heading and hides empty categories", () => {
      render(
        <ManualOrderForm today="2026-10-15" products={multiCatProducts} categories={categories} />,
      );

      fireEvent.change(screen.getByPlaceholderText("Search menu items..."), {
        target: { value: "Cola" },
      });

      expect(screen.queryByTestId("category-section-cat-mains")).toBeNull();
      expect(screen.getByTestId("category-section-cat-drinks")).toBeDefined();
      expect(screen.getByTestId("category-count-cat-drinks").textContent).toContain("1");
      expect(
        screen
          .getByTestId("category-group-cat-drinks")
          .querySelector('[data-testid="product-row-p-cola"]'),
      ).not.toBeNull();
    });

    it("degrades gracefully into an Uncategorized group when categories are missing or unmapped", () => {
      render(<ManualOrderForm today="2026-10-15" products={multiCatProducts} />);

      expect(screen.getByTestId("category-section-uncategorized")).toBeDefined();
      expect(document.getElementById("category-heading-uncategorized")?.textContent).toBe(
        "Uncategorized",
      );
      expect(screen.getByTestId("category-count-uncategorized").textContent).toContain("3");
    });

    it("keeps active category tab and section order stable across quantity changes when categories prop is omitted", () => {
      render(<ManualOrderForm today="2026-10-15" products={multiCatProducts} />);

      const tab = screen.getByTestId("category-nav-tab-uncategorized");
      fireEvent.click(tab);
      expect(tab.getAttribute("aria-current")).toBe("true");

      const row = screen.getByTestId("product-row-p-burger");
      const incrementBtn = row.querySelector('button[aria-label="Increase quantity"]')!;
      fireEvent.click(incrementBtn);

      expect(tab.getAttribute("aria-current")).toBe("true");
      const sections = screen.getAllByTestId(/^category-section-/);
      expect(sections.map((s) => s.getAttribute("data-testid"))).toEqual([
        "category-section-uncategorized",
      ]);
    });

    it("renders matched category sections before the trailing Uncategorized section when mixed", () => {
      const mixedProducts: Product[] = [
        ...multiCatProducts,
        {
          ...mockProducts[0],
          id: "p-orphan",
          categoryId: "cat-missing",
          name: "Mystery Sauce",
        },
      ];

      render(
        <ManualOrderForm today="2026-10-15" products={mixedProducts} categories={categories} />,
      );

      const sections = screen.getAllByTestId(/^category-section-/);
      expect(sections.map((s) => s.getAttribute("data-testid"))).toEqual([
        "category-section-cat-mains",
        "category-section-cat-drinks",
        "category-section-uncategorized",
      ]);
      expect(
        screen
          .getByTestId("category-group-uncategorized")
          .querySelector('[data-testid="product-row-p-orphan"]'),
      ).not.toBeNull();
    });
  });

  describe("Product search empty state (#460)", () => {
    it("renders the empty-state message in EN when search has zero matches", () => {
      render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

      const searchInput = screen.getByTestId("manual-order-product-search");
      fireEvent.change(searchInput, { target: { value: "zzzzzz" } });

      const emptyState = screen.getByTestId("manual-order-empty-search");
      expect(emptyState).toBeDefined();
      expect(screen.getByRole("status").textContent).toBe("No matching products");
      expect(emptyState.textContent).toContain("No matching products");
      expect(emptyState.textContent).toContain(
        "No products match “zzzzzz”. Check the spelling or clear the search.",
      );
      expect(screen.getByTestId("empty-state-action").textContent).toBe("Clear search");
      expect(screen.queryByTestId("manual-order-product-list")).toBeNull();
    });

    it("renders the empty-state message in FR when search has zero matches", () => {
      render(
        <ManagerLocaleProvider locale="fr">
          <ManualOrderForm today="2026-10-15" products={mockProducts} />
        </ManagerLocaleProvider>,
      );

      const searchInput = screen.getByTestId("manual-order-product-search");
      fireEvent.change(searchInput, { target: { value: "tacos" } });

      const emptyState = screen.getByTestId("manual-order-empty-search");
      expect(emptyState.textContent).toContain("Aucun produit correspondant");
      expect(emptyState.textContent).toContain(
        "Aucun produit ne correspond à « tacos ». Vérifiez l'orthographe ou effacez la recherche.",
      );
      expect(screen.getByTestId("empty-state-action").textContent).toBe("Effacer la recherche");
    });

    it("clears the search query, restores focus, and restores the product list when clear search is clicked", () => {
      render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

      const searchInput = screen.getByTestId("manual-order-product-search") as HTMLInputElement;
      fireEvent.change(searchInput, { target: { value: "nonexistent" } });
      expect(screen.getByTestId("manual-order-empty-search")).toBeDefined();

      fireEvent.click(screen.getByTestId("empty-state-action"));

      expect(searchInput.value).toBe("");
      expect(document.activeElement).toBe(searchInput);
      expect(screen.queryByTestId("manual-order-empty-search")).toBeNull();
      expect(screen.getByTestId("manual-order-product-list")).toBeDefined();
      expect(screen.getByTestId("product-row-p-1")).toBeDefined();
      expect(screen.getByTestId("product-row-p-2")).toBeDefined();
    });

    it("does not show the empty state when search matches products", () => {
      render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

      const searchInput = screen.getByTestId("manual-order-product-search");
      fireEvent.change(searchInput, { target: { value: "Burger" } });

      expect(screen.queryByTestId("manual-order-empty-search")).toBeNull();
      expect(screen.getByTestId("manual-order-product-list")).toBeDefined();
      expect(screen.getByTestId("product-row-p-1")).toBeDefined();
      expect(screen.queryByTestId("product-row-p-2")).toBeNull();
    });

    it("distinguishes no visible products at all from zero search matches", () => {
      const hiddenOnly = mockProducts.map((p) => ({ ...p, visible: false }));
      render(<ManualOrderForm today="2026-10-15" products={hiddenOnly} />);

      const noProducts = screen.getByTestId("manual-order-no-products");
      expect(noProducts).toBeDefined();
      expect(noProducts.textContent).toContain("No products available");
      expect(screen.queryByTestId("manual-order-empty-search")).toBeNull();
      expect(screen.queryByTestId("empty-state-action")).toBeNull();
    });

    it("treats a whitespace-only query as empty and shows the full product list", () => {
      render(<ManualOrderForm today="2026-10-15" products={mockProducts} />);

      const searchInput = screen.getByTestId("manual-order-product-search");
      fireEvent.change(searchInput, { target: { value: "   " } });

      expect(screen.queryByTestId("manual-order-empty-search")).toBeNull();
      expect(screen.getByTestId("manual-order-product-list")).toBeDefined();
      expect(screen.getByTestId("product-row-p-1")).toBeDefined();
      expect(screen.getByTestId("product-row-p-2")).toBeDefined();
    });

    it("shows the empty search state when query matches only a hidden product", () => {
      const withHidden: Product[] = [
        mockProducts[0],
        { ...mockProducts[1], name: "Secret Tart", visible: false },
      ];
      render(<ManualOrderForm today="2026-10-15" products={withHidden} />);

      const searchInput = screen.getByTestId("manual-order-product-search");
      fireEvent.change(searchInput, { target: { value: "Secret Tart" } });

      expect(screen.getByTestId("manual-order-empty-search")).toBeDefined();
      expect(screen.queryByTestId("manual-order-product-list")).toBeNull();
    });
  });
});
