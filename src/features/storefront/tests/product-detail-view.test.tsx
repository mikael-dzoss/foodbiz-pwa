import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProductDetailView } from "../components/product-detail-view";
import { CartProvider, resetCartStore, useCart } from "../context/cart-context";
import { enDictionary, frDictionary } from "@/domain/i18n";
import { DEMO_PRODUCT, demoBusiness, demoCategories } from "@/lib/repositories/mock/fixtures";
import type { AddOnCandidates } from "@/domain/add-ons";
import type { StorefrontProduct } from "@/domain/storefront-product";
import type { StorefrontProductData } from "../catalog-data";

const sampleProductData: StorefrontProductData = {
  product: {
    id: "prod-dish-1",
    categoryId: "cat-1",
    name: DEMO_PRODUCT.pouletBraise.name,
    description: DEMO_PRODUCT.pouletBraise.description,
    price: 650,
    stock: 8,
    allergens: [],
    suggestAddOns: true,
  },
  categoryName: demoCategories[0].name,
  business: {
    name: demoBusiness.name,
    description: demoBusiness.description,
    phone: demoBusiness.phone,
    email: demoBusiness.email,
    whatsappNumber: demoBusiness.whatsappNumber,
    address: demoBusiness.address,
  },
  settings: {
    businessId: "biz-1",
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
      dineIn: false,
    },
    openingHours: "07:30 - 19:30",
    orderTimingAsap: true,
    orderTimingScheduled: true,
    orderTimingTimeOptional: true,
    deliveryFee: 0,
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
  },
  isAcceptingOrders: true,
  isOpen: true,
};

describe("ProductDetailView (#81, #82, #202, #206, #207)", () => {
  afterEach(() => {
    resetCartStore();
    localStorage.clear();
  });

  it("renders product name, price, description, category, and omits removed legacy cards", () => {
    render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: DEMO_PRODUCT.pouletBraise.name }),
    ).toBeDefined();
    expect(screen.getByText(DEMO_PRODUCT.pouletBraise.description!)).toBeDefined();
    expect(screen.getByText(demoCategories[0].name)).toBeDefined();
    expect(screen.getAllByText(/6,50\s*€|€6\.50|6\.50\s*€/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(enDictionary.storefront.inStock)).toBeDefined();
    expect(screen.getByText(enDictionary.storefront.cooksRecommendation)).toBeDefined();
    expect(screen.getByText(enDictionary.storefront.cooksTip)).toBeDefined();

    // Removed sections (#202): logistics/address card, ingredients card, Soon allergens card
    expect(screen.queryByText(demoBusiness.address!)).toBeNull();
    expect(screen.queryByText(/Ingredients & Sourcing/i)).toBeNull();
    expect(screen.queryByText(/Allergen Notice/i)).toBeNull();
    expect(screen.queryByText("Soon")).toBeNull();
  });

  it("hides the allergens list when product.allergens is empty", () => {
    render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    expect(screen.queryByRole("list", { name: "Allergens" })).toBeNull();
    expect(screen.queryByTestId("product-allergens-list")).toBeNull();
  });

  it("renders EU-14 allergen badges in an accessible list under description and before Cook's Recommendation in EN and FR", () => {
    const withAllergens: StorefrontProductData = {
      ...sampleProductData,
      product: {
        ...sampleProductData.product,
        allergens: ["gluten", "milk", "eggs", "nuts"],
      },
    };

    const { unmount } = render(
      <CartProvider>
        <ProductDetailView productData={withAllergens} locale="en" dict={enDictionary.storefront} />
      </CartProvider>,
    );

    const listEn = screen.getByRole("list", { name: "Allergens" });
    expect(listEn).toBeDefined();
    expect(screen.getByTestId("product-allergen-gluten").textContent).toBe("Gluten");
    expect(screen.getByTestId("product-allergen-milk").textContent).toBe("Milk");
    expect(screen.getByTestId("product-allergen-eggs").textContent).toBe("Eggs");
    expect(screen.getByTestId("product-allergen-nuts").textContent).toBe("Nuts");

    // Verify DOM order: description -> allergens list -> Cook's Recommendation
    const descEl = screen.getByText(DEMO_PRODUCT.pouletBraise.description!);
    const cooksEl = screen.getByText(enDictionary.storefront.cooksRecommendation);
    expect(descEl.compareDocumentPosition(listEn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(listEn.compareDocumentPosition(cooksEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    unmount();

    render(
      <CartProvider>
        <ProductDetailView productData={withAllergens} locale="fr" dict={frDictionary.storefront} />
      </CartProvider>,
    );

    expect(screen.getByRole("list", { name: "Allergènes" })).toBeDefined();
    expect(screen.getByTestId("product-allergen-milk").textContent).toBe("Lait");
    expect(screen.getByTestId("product-allergen-eggs").textContent).toBe("Œufs");
    expect(screen.getByTestId("product-allergen-nuts").textContent).toBe("Fruits à coque");
  });

  it("allows incrementing quantity with stepper and adds selected quantity to cart", () => {
    render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    // Before adding, no in-cart badge is shown
    expect(screen.queryByTestId("product-in-cart-badge")).toBeNull();

    // Increase quantity using stepper
    const incButton = screen.getByRole("button", { name: /increase quantity/i });
    fireEvent.click(incButton);
    fireEvent.click(incButton); // quantity is now 3

    // Click add to cart
    const addButton = screen.getByTestId("product-add-button");
    expect(addButton.textContent).toContain("Add 3 to cart");
    fireEvent.click(addButton);

    // Should display added feedback and round in-cart badge on hero image, without legacy tile (#381)
    expect(screen.getByText(enDictionary.storefront.addedToCart)).toBeDefined();
    expect(screen.queryByText(/Currently in your cart:/i)).toBeNull();
    const badge = screen.getByTestId("product-in-cart-badge");
    expect(badge.textContent).toBe("3");
    expect(badge.getAttribute("aria-label")).toBe("Currently in your cart: 3");
  });

  it("renders the optional Drinks group below the description card in EN and FR and hides it when addOns is null", () => {
    const sampleDrinks: AddOnCandidates<StorefrontProduct> = {
      kind: "drinks",
      products: [
        {
          ...sampleProductData.product,
          id: "drink-folere",
          name: DEMO_PRODUCT.folere.name,
          price: 220,
          stock: 10,
          imageUrl: "/images/drink-1.jpg",
        },
        {
          ...sampleProductData.product,
          id: "drink-ginger",
          name: DEMO_PRODUCT.jusGingembre.name,
          price: 400,
          stock: 5,
          imageUrl: null,
        },
      ],
    };

    const { unmount } = render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          addOns={{ kind: "drinks", products: [] }}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );
    expect(screen.queryByTestId("product-addons-group")).toBeNull();
    unmount();

    const { unmount: unmountEn } = render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          addOns={sampleDrinks}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    const group = screen.getByTestId("product-addons-group");
    expect(group.tagName).toBe("FIELDSET");
    expect(screen.getByText("Drinks")).toBeDefined();
    expect(screen.getByText("Choose any")).toBeDefined();
    expect(screen.getByTestId("product-addons-badge").textContent).toBe("Add-on");
    expect(
      screen.getByRole("checkbox", { name: new RegExp(DEMO_PRODUCT.folere.name, "i") }),
    ).toBeDefined();
    expect(
      screen.getByRole("checkbox", { name: new RegExp(DEMO_PRODUCT.jusGingembre.name, "i") }),
    ).toBeDefined();
    expect(screen.getByTestId("product-addon-placeholder-drink-ginger")).toBeDefined();
    expect(screen.getByText(/\+€2\.20|\+2,20\s*€/)).toBeDefined();

    const cooksEl = screen.getByText(enDictionary.storefront.cooksRecommendation);
    expect(cooksEl.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    unmountEn();

    render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          addOns={sampleDrinks}
          locale="fr"
          dict={frDictionary.storefront}
        />
      </CartProvider>,
    );

    expect(screen.getByText("Boissons")).toBeDefined();
    expect(screen.getByText("Au choix")).toBeDefined();
    expect(screen.getByTestId("product-addons-badge").textContent).toBe("Supplément");
    expect(screen.getByTestId("product-add-button").textContent).toMatch(
      /Ajouter 1 au panier • 6,50\s*€/,
    );
  });

  it("updates CTA total when drinks are selected, adds separate cart lines with main quantity, and resets selections", () => {
    const sampleDrinks: AddOnCandidates<StorefrontProduct> = {
      kind: "drinks",
      products: [
        {
          ...sampleProductData.product,
          id: "drink-folere",
          name: DEMO_PRODUCT.folere.name,
          price: 220,
          stock: 10,
          imageUrl: "/images/drink-1.jpg",
        },
        {
          ...sampleProductData.product,
          id: "drink-ginger",
          name: DEMO_PRODUCT.jusGingembre.name,
          price: 400,
          stock: 3,
          imageUrl: "/images/drink-2.jpg",
        },
      ],
    };

    function CartInspector() {
      const { items } = useCart();
      return (
        <ul data-testid="cart-inspector">
          {items.map((item) => (
            <li key={item.productId} data-testid={`cart-line-${item.productId}`}>
              {item.name}:{item.quantity}:{item.price}
            </li>
          ))}
        </ul>
      );
    }

    render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          addOns={sampleDrinks}
          locale="en"
          dict={enDictionary.storefront}
        />
        <CartInspector />
      </CartProvider>,
    );

    const addButton = screen.getByTestId("product-add-button");
    expect(addButton.textContent).toContain("Add 1 to cart • €6.50");

    // Tick both drinks: (650 + 220 + 400) * 1 = 1270 (€12.70)
    const firstDrinkCheckbox = screen.getByRole("checkbox", {
      name: new RegExp(DEMO_PRODUCT.folere.name, "i"),
    });
    const secondDrinkCheckbox = screen.getByRole("checkbox", {
      name: new RegExp(DEMO_PRODUCT.jusGingembre.name, "i"),
    });
    fireEvent.click(firstDrinkCheckbox);
    fireEvent.click(secondDrinkCheckbox);
    expect(addButton.textContent).toContain("Add 1 to cart • €12.70");

    // Untick second drink: (650 + 220) * 1 = 870 (€8.70)
    fireEvent.click(secondDrinkCheckbox);
    expect(addButton.textContent).toContain("Add 1 to cart • €8.70");

    // Increase quantity to 2: (650 + 220) * 2 = 1740 (€17.40)
    const incButton = screen.getByRole("button", { name: /increase quantity/i });
    fireEvent.click(incButton);
    expect(addButton.textContent).toContain("Add 2 to cart • €17.40");

    // Add to cart -> creates main line (qty 2) + drink line (qty 2) and resets selection
    fireEvent.click(addButton);

    expect(screen.getByTestId("cart-line-prod-dish-1").textContent).toBe(
      `${DEMO_PRODUCT.pouletBraise.name}:2:650`,
    );
    expect(screen.getByTestId("cart-line-drink-folere").textContent).toBe(
      `${DEMO_PRODUCT.folere.name}:2:220`,
    );
    expect(firstDrinkCheckbox.getAttribute("aria-checked")).toBe("false");
  });

  it("disables add-on checkboxes when the store is not accepting orders", () => {
    const sampleDrinks: AddOnCandidates<StorefrontProduct> = {
      kind: "drinks",
      products: [
        {
          ...sampleProductData.product,
          id: "drink-folere",
          name: DEMO_PRODUCT.folere.name,
          price: 220,
          stock: 10,
          imageUrl: "/images/drink-1.jpg",
        },
      ],
    };

    render(
      <CartProvider>
        <ProductDetailView
          productData={{ ...sampleProductData, isAcceptingOrders: false }}
          addOns={sampleDrinks}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    const group = screen.getByTestId("product-addons-group") as HTMLFieldSetElement;
    expect(group.disabled).toBe(true);
    const checkbox = screen.getByRole("checkbox", {
      name: new RegExp(DEMO_PRODUCT.folere.name, "i"),
    });
    expect(checkbox).toHaveProperty("disabled", true);
  });

  it("renders the Accompaniments group on a drink product in EN and FR and adds selected snacks as separate cart lines (#207)", () => {
    const drinkProductData: StorefrontProductData = {
      ...sampleProductData,
      product: {
        ...sampleProductData.product,
        id: "prod-drink-1",
        name: DEMO_PRODUCT.folere.name,
        price: 220,
      },
      categoryName: demoCategories[3].name,
    };
    const sampleAccompaniments: AddOnCandidates<StorefrontProduct> = {
      kind: "accompaniments",
      products: [
        {
          ...sampleProductData.product,
          id: "snack-fritters-1",
          name: DEMO_PRODUCT.beignetsMais.name,
          price: 300,
          stock: 20,
          imageUrl: null,
        },
        {
          ...sampleProductData.product,
          id: "snack-fritters-2",
          name: DEMO_PRODUCT.beignetsSouffles.name,
          price: 250,
          stock: 15,
          imageUrl: null,
        },
      ],
    };

    const { unmount } = render(
      <CartProvider>
        <ProductDetailView
          productData={drinkProductData}
          addOns={sampleAccompaniments}
          locale="fr"
          dict={frDictionary.storefront}
        />
      </CartProvider>,
    );

    expect(screen.getByText("Accompagnements")).toBeDefined();
    expect(screen.getByText("Au choix")).toBeDefined();
    expect(screen.getByTestId("product-addons-badge").textContent).toBe("Supplément");
    unmount();

    function CartInspector() {
      const { items } = useCart();
      return (
        <ul data-testid="cart-inspector">
          {items.map((item) => (
            <li key={item.productId} data-testid={`cart-line-${item.productId}`}>
              {item.name}:{item.quantity}:{item.price}
            </li>
          ))}
        </ul>
      );
    }

    render(
      <CartProvider>
        <ProductDetailView
          productData={drinkProductData}
          addOns={sampleAccompaniments}
          locale="en"
          dict={enDictionary.storefront}
        />
        <CartInspector />
      </CartProvider>,
    );

    expect(screen.getByText("Accompaniments")).toBeDefined();
    const snackCheckbox = screen.getByRole("checkbox", {
      name: new RegExp(DEMO_PRODUCT.beignetsMais.name, "i"),
    });
    fireEvent.click(snackCheckbox);

    const addButton = screen.getByTestId("product-add-button");
    expect(addButton.textContent).toContain("Add 1 to cart • €5.20");
    fireEvent.click(addButton);

    expect(screen.getByTestId("cart-line-prod-drink-1").textContent).toBe(
      `${DEMO_PRODUCT.folere.name}:1:220`,
    );
    expect(screen.getByTestId("cart-line-snack-fritters-1").textContent).toBe(
      `${DEMO_PRODUCT.beignetsMais.name}:1:300`,
    );
    expect(snackCheckbox.getAttribute("aria-checked")).toBe("false");
  });

  it("disables add button and renders out-of-stock badge when stock is 0", () => {
    const outOfStockData: StorefrontProductData = {
      ...sampleProductData,
      product: {
        ...sampleProductData.product,
        stock: 0,
      },
    };

    render(
      <CartProvider>
        <ProductDetailView
          productData={outOfStockData}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    const outBadges = screen.getAllByText(enDictionary.storefront.outOfStock);
    expect(outBadges.length).toBeGreaterThanOrEqual(1);

    const button = screen.getByRole("button", { name: enDictionary.storefront.outOfStock });
    expect(button).toHaveProperty("disabled", true);
  });

  it("disables add button, stepper, and add-ons only when store is not accepting orders (#350)", () => {
    const sampleDrinks: AddOnCandidates<StorefrontProduct> = {
      kind: "drinks",
      products: [
        {
          ...sampleProductData.product,
          id: "drink-folere",
          name: DEMO_PRODUCT.folere.name,
          price: 220,
          stock: 10,
          imageUrl: "/images/drink-1.jpg",
        },
      ],
    };

    const pausedData: StorefrontProductData = {
      ...sampleProductData,
      isAcceptingOrders: false,
      isOpen: false,
    };

    render(
      <CartProvider>
        <ProductDetailView
          productData={pausedData}
          addOns={sampleDrinks}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    // Top banner is removed (#202) and closed-scheduling notice is not shown when paused
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("product-closed-schedule-notice")).toBeNull();

    // Add button is disabled with explanatory text/label
    const pausedBtn = screen.getByTestId("product-add-button");
    expect(pausedBtn).toHaveProperty("disabled", true);
    expect(pausedBtn.textContent).toContain(enDictionary.storefront.notAcceptingOrdersShort);
    expect(pausedBtn.textContent).toContain(enDictionary.storefront.notAcceptingOrdersBanner);
    expect(pausedBtn.textContent).not.toContain(enDictionary.storefront.storeClosedBadge);

    // Stepper and add-ons are disabled too
    expect(screen.getByRole("button", { name: /increase quantity/i })).toHaveProperty(
      "disabled",
      true,
    );
    expect(
      screen.getByRole("checkbox", { name: new RegExp(DEMO_PRODUCT.folere.name, "i") }),
    ).toHaveProperty("disabled", true);
  });

  it("keeps add button, stepper, and add-ons enabled when closed but accepting orders and shows a scheduling notice in EN and FR (#350)", () => {
    const sampleDrinks: AddOnCandidates<StorefrontProduct> = {
      kind: "drinks",
      products: [
        {
          ...sampleProductData.product,
          id: "drink-folere",
          name: DEMO_PRODUCT.folere.name,
          price: 220,
          stock: 10,
          imageUrl: "/images/drink-1.jpg",
        },
      ],
    };

    const closedHoursData: StorefrontProductData = {
      ...sampleProductData,
      isAcceptingOrders: true,
      isOpen: false,
    };

    function CartInspector() {
      const { items } = useCart();
      return (
        <ul data-testid="cart-inspector">
          {items.map((item) => (
            <li key={item.productId} data-testid={`cart-line-${item.productId}`}>
              {item.name}:{item.quantity}
            </li>
          ))}
        </ul>
      );
    }

    const { unmount } = render(
      <CartProvider>
        <ProductDetailView
          productData={closedHoursData}
          addOns={sampleDrinks}
          locale="en"
          dict={enDictionary.storefront}
        />
        <CartInspector />
      </CartProvider>,
    );

    const noticeEn = screen.getByTestId("product-closed-schedule-notice");
    expect(noticeEn.textContent).toContain(enDictionary.storefront.storeClosedBanner);

    const addBtnEn = screen.getByTestId("product-add-button") as HTMLButtonElement;
    expect(addBtnEn.disabled).toBe(false);
    expect(addBtnEn.textContent).toContain("Add 1 to cart");
    expect(addBtnEn.textContent).not.toContain(enDictionary.storefront.storeClosedBadge);

    const drinkCheckbox = screen.getByRole("checkbox", {
      name: new RegExp(DEMO_PRODUCT.folere.name, "i"),
    });
    expect(drinkCheckbox).toHaveProperty("disabled", false);

    fireEvent.click(drinkCheckbox);
    fireEvent.click(addBtnEn);

    expect(screen.getByTestId("cart-line-prod-dish-1").textContent).toBe(
      `${DEMO_PRODUCT.pouletBraise.name}:1`,
    );
    expect(screen.getByTestId("cart-line-drink-folere").textContent).toBe(
      `${DEMO_PRODUCT.folere.name}:1`,
    );

    unmount();
    resetCartStore();

    render(
      <CartProvider>
        <ProductDetailView
          productData={closedHoursData}
          addOns={sampleDrinks}
          locale="fr"
          dict={frDictionary.storefront}
        />
      </CartProvider>,
    );

    const noticeFr = screen.getByTestId("product-closed-schedule-notice");
    expect(noticeFr.textContent).toContain(frDictionary.storefront.storeClosedBanner);

    const addBtnFr = screen.getByTestId("product-add-button") as HTMLButtonElement;
    expect(addBtnFr.disabled).toBe(false);
    expect(addBtnFr.textContent).toMatch(/Ajouter 1 au panier/);
    expect(addBtnFr.textContent).not.toContain(frDictionary.storefront.storeClosedBadge);
  });

  it("hides the closed-scheduling notice when the store is open (#350)", () => {
    render(
      <CartProvider>
        <ProductDetailView
          productData={sampleProductData}
          locale="en"
          dict={enDictionary.storefront}
        />
      </CartProvider>,
    );

    expect(screen.queryByTestId("product-closed-schedule-notice")).toBeNull();
  });
});
