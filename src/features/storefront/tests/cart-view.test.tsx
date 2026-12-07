import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDictionary } from "@/domain/i18n";
import { DEMO_PRODUCT } from "@/lib/repositories/mock/fixtures";
import { ToastProvider } from "@/components/ui";
import { CartProvider, resetCartStore } from "../context/cart-context";
import { CartView } from "../components/cart-view";

const mockBack = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: mockBack, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/en/cart",
}));

const enDict = getDictionary("en").storefront;
const frDict = getDictionary("fr").storefront;

describe("CartView", () => {
  beforeEach(() => {
    resetCartStore();
    mockBack.mockClear();
  });

  afterEach(() => {
    resetCartStore();
  });

  it("renders empty cart state when no items are present", () => {
    render(
      <CartProvider initialItems={[]}>
        <CartView locale="en" dict={enDict} />
      </CartProvider>,
    );

    expect(screen.getByText(enDict.emptyCartTitle)).toBeDefined();
    expect(screen.getByText(enDict.returnToCatalog)).toBeDefined();
    expect(screen.queryByTestId("cart-items-list")).toBeNull();
  });

  it("renders cart items, quantities, and subtotal", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.pouletBraise.name,
        price: 220,
        quantity: 2,
        maxStock: 5,
        imageUrl: null,
      },
      {
        productId: "p2",
        name: DEMO_PRODUCT.chaudChaudNoyaux.name,
        price: 140,
        quantity: 1,
        maxStock: 10,
        imageUrl: null,
      },
    ];

    render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="en" dict={enDict} minOrderAmount={500} />
      </CartProvider>,
    );

    expect(screen.getByText(DEMO_PRODUCT.pouletBraise.name)).toBeDefined();
    expect(screen.getByText(DEMO_PRODUCT.chaudChaudNoyaux.name)).toBeDefined();
    expect(screen.getByTestId("cart-count-badge").textContent).toContain("3");
    // Food total: 2 * 220 + 140 = 580 cents = €5.80 >= 500 -> split via splitOrderTotal into €5.22 + €0.58 (incl. VAT)
    expect(screen.getByText(enDict.minimumOrderReached)).toBeDefined();
    expect(screen.getByText(enDict.cartIncludedVat)).toBeDefined();
    expect(screen.getByTestId("cart-subtotal-value").textContent).toBe("€5.22");
    expect(screen.getByTestId("cart-tax-value").textContent).toBe("€0.58");
    expect(screen.getByTestId("cart-order-total").textContent).toBe("€5.80");

    // #237: actions bar is in-flow sticky, never a fixed overlay over the footer
    const bar = screen.getByTestId("cart-action-bar");
    expect(bar.className).toContain("sticky");
    expect(bar.className).not.toMatch(/\bfixed\b/);
    expect(bar.contains(screen.getByTestId("proceed-checkout-button"))).toBe(true);
  });

  it("displays minimum order warning when subtotal is below minimum threshold", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.beignetsSouffles.name,
        price: 200,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="en" dict={enDict} minOrderAmount={1000} />
      </CartProvider>,
    );

    expect(screen.getByTestId("minimum-order-banner")).toBeDefined();
    expect(screen.getByText(/Add €8.00 more items/i)).toBeDefined();

    const proceedButton = screen.getByTestId("proceed-checkout-button") as HTMLButtonElement;
    expect(proceedButton.disabled).toBe(true);
  });

  it("enables proceed button when subtotal satisfies minimum order threshold", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.beignetsSouffles.name,
        price: 200,
        quantity: 5,
        maxStock: 10,
        imageUrl: null,
      },
    ];

    render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="en" dict={enDict} minOrderAmount={1000} />
      </CartProvider>,
    );

    expect(screen.getByText(enDict.minimumOrderReached)).toBeDefined();
    const proceedLink = screen.getByTestId("proceed-checkout-button");
    expect(proceedLink.tagName).toBe("A");
    expect(proceedLink.getAttribute("href")).toBe("/en/checkout");
  });

  it("allows incrementing, decrementing, and removing items", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.beignetsSouffles.name,
        price: 200,
        quantity: 2,
        maxStock: 3,
        imageUrl: null,
      },
    ];

    render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="en" dict={enDict} minOrderAmount={0} />
      </CartProvider>,
    );

    // Increment
    const incBtn = screen.getByLabelText("Increase quantity");
    fireEvent.click(incBtn);
    expect(screen.getByText(/Max stock reached \(3\)/i)).toBeDefined();

    // Increment again should be blocked by max stock
    fireEvent.click(incBtn);
    expect(screen.getByText(/Max stock reached \(3\)/i)).toBeDefined();

    // Decrement
    const decBtn = screen.getByLabelText("Decrease quantity");
    fireEvent.click(decBtn);
    expect(screen.queryByText(/Max stock reached/i)).toBeNull();

    // Remove item opens confirmation dialog; cancel keeps item, confirm removes it
    const removeBtn = screen.getByLabelText(`Remove ${DEMO_PRODUCT.beignetsSouffles.name}`);
    fireEvent.click(removeBtn);
    expect(screen.getByTestId("cart-remove-item-dialog")).toBeDefined();
    expect(screen.getByText(enDict.removeItemConfirmTitle)).toBeDefined();

    fireEvent.click(screen.getByTestId("cart-remove-item-dialog-cancel"));
    expect(screen.queryByTestId("cart-remove-item-dialog")).toBeNull();
    expect(screen.getByText(DEMO_PRODUCT.beignetsSouffles.name)).toBeDefined();

    fireEvent.click(removeBtn);
    fireEvent.click(screen.getByTestId("cart-remove-item-dialog-confirm"));
    expect(screen.getByText(enDict.emptyCartTitle)).toBeDefined();
  });

  it("asks for confirmation before clearing cart from top or bottom Clear button", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.beignetsSouffles.name,
        price: 200,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="en" dict={enDict} />
      </CartProvider>,
    );

    const clearTopBtn = screen.getByTestId("clear-cart-top-button");
    fireEvent.click(clearTopBtn);
    expect(screen.getByTestId("cart-clear-dialog")).toBeDefined();
    expect(screen.getByText(enDict.clearCartConfirmTitle)).toBeDefined();

    fireEvent.click(screen.getByTestId("cart-clear-dialog-cancel"));
    expect(screen.queryByTestId("cart-clear-dialog")).toBeNull();
    expect(screen.getByText(DEMO_PRODUCT.beignetsSouffles.name)).toBeDefined();

    const clearBottomBtn = screen.getByTestId("clear-cart-bottom-button");
    fireEvent.click(clearBottomBtn);
    expect(screen.getByTestId("cart-clear-dialog")).toBeDefined();
    fireEvent.click(screen.getByTestId("cart-clear-dialog-confirm"));
    expect(screen.getByText(enDict.emptyCartTitle)).toBeDefined();
  });

  it("links each cart item image to its product detail page and uses short Checkout labels (#382)", () => {
    const initialItems = [
      {
        productId: "prod-42",
        name: DEMO_PRODUCT.pouletBraise.name,
        price: 1000,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    const { unmount } = render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="en" dict={enDict} />
      </CartProvider>,
    );

    const imageLinkEn = screen.getByTestId("cart-item-image-link-prod-42");
    expect(imageLinkEn.getAttribute("href")).toBe("/en/p/prod-42");
    expect(enDict.proceedToCheckout).toBe("Checkout");
    expect(screen.getByTestId("proceed-checkout-button").textContent).toContain("Checkout");

    unmount();

    render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="fr" dict={frDict} />
      </CartProvider>,
    );

    const imageLinkFr = screen.getByTestId("cart-item-image-link-prod-42");
    expect(imageLinkFr.getAttribute("href")).toBe("/fr/p/prod-42");
    expect(frDict.proceedToCheckout).toBe("Commander");
    expect(screen.getByTestId("proceed-checkout-button").textContent).toContain("Commander");
  });

  it("renders proceed-checkout-button as a link to the locale checkout page (#509)", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.beignetsSouffles.name,
        price: 200,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    const { unmount } = render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="en" dict={enDict} />
      </CartProvider>,
    );
    expect(screen.getByTestId("proceed-checkout-button").getAttribute("href")).toBe("/en/checkout");
    expect(screen.getByTestId("cart-back-link").getAttribute("href")).toBe("/en");

    unmount();

    render(
      <CartProvider initialItems={initialItems}>
        <CartView locale="fr" dict={frDict} />
      </CartProvider>,
    );
    expect(screen.getByTestId("proceed-checkout-button").getAttribute("href")).toBe("/fr/checkout");
    expect(screen.getByTestId("cart-back-link").getAttribute("href")).toBe("/fr");
  });

  it("displays Soon badge for voucher and shows toast notice when clicking Have a voucher (#85)", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.beignetsSouffles.name,
        price: 200,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    render(
      <ToastProvider>
        <CartProvider initialItems={initialItems}>
          <CartView locale="en" dict={enDict} />
        </CartProvider>
      </ToastProvider>,
    );

    // Soon badge
    const badge = screen.getByTestId("discount-soon-badge");
    expect(badge.textContent).toBe(enDict.soon);

    // Toast on clicking Have a voucher
    const voucherBtn = screen.getByTestId("have-voucher-button");
    fireEvent.click(voucherBtn);

    expect(screen.getByText(enDict.voucherUnavailableNotice)).toBeDefined();
  });

  it("unfolds kitchen/packing note textarea when tapped and updates note in cart (#85, #86)", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.beignetsSouffles.name,
        price: 200,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    render(
      <ToastProvider>
        <CartProvider initialItems={initialItems}>
          <CartView locale="en" dict={enDict} />
        </CartProvider>
      </ToastProvider>,
    );

    // Initially collapsed
    expect(screen.queryByTestId("cart-kitchen-note-input")).toBeNull();

    // Toggle disclosure
    const toggleBtn = screen.getByTestId("toggle-kitchen-note-btn");
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggleBtn);

    // Unfolded
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    const textarea = screen.getByTestId("cart-kitchen-note-input") as HTMLTextAreaElement;
    expect(textarea).toBeDefined();

    // Type notes
    fireEvent.change(textarea, { target: { value: "Please pack fritters separately" } });
    expect(textarea.value).toBe("Please pack fritters separately");
  });

  it("splits VAT-inclusive food prices with splitOrderTotal so subtotal + incl. VAT + delivery fee equals total", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.pouletBraise.name,
        price: 1000,
        quantity: 2,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    render(
      <CartProvider initialItems={initialItems} initialServiceMode="delivery">
        <CartView
          locale="fr"
          dict={frDict}
          settings={{
            serviceTypes: {
              standardDelivery: true,
              collectionPoint: false,
              pickup: true,
              dineIn: false,
            },
            deliveryFee: 250,
          }}
        />
      </CartProvider>,
    );

    // 2000 food (1800 pre-tax + 200 VAT) + 250 delivery = 2250 -> lines sum exactly to total
    expect(screen.getByText(frDict.cartIncludedVat)).toBeDefined();
    expect(screen.getByTestId("cart-subtotal-value").textContent).toMatch(/^18,00\s€$/);
    expect(screen.getByTestId("cart-tax-value").textContent).toMatch(/^2,00\s€$/);
    expect(screen.getByTestId("cart-fee-value").textContent).toMatch(/^2,50\s€$/);
    expect(screen.getByTestId("cart-order-total").textContent).toMatch(/^22,50\s€$/);
  });

  it("shows the shared collection point fee in the cart when the override is enabled (#429)", () => {
    render(
      <CartProvider
        initialItems={[{ productId: "p1", name: "Bowl", price: 1000, quantity: 1, maxStock: 5 }]}
        initialServiceMode="delivery"
      >
        <CartView
          locale="en"
          dict={enDict}
          standardDeliveryEnabled={false}
          settings={{
            serviceTypes: {
              standardDelivery: false,
              collectionPoint: true,
              pickup: true,
              dineIn: false,
            },
            deliveryFee: 0,
            collectionPointFeeOverrideEnabled: true,
            collectionPointFeeOverrideCents: 0,
          }}
          collectionPoints={[
            {
              id: "point-1",
              name: "Relay",
              description: null,
              address: "1 Rue A",
              postcode: "75001",
              feeCents: 250,
              weeklyHours: null,
              sortOrder: 0,
            },
          ]}
        />
      </CartProvider>,
    );

    expect(screen.getByTestId("cart-fee-value").textContent).toBe("Free");
    expect(screen.getByTestId("cart-order-total").textContent).toBe("€10.00");
  });

  it("blocks checkout with a visible alert and logs when pricing fails (no fallback total)", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const corruptedItems = [
      {
        productId: "p-bad",
        name: DEMO_PRODUCT.pouletBraise.name,
        price: -50,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    render(
      <CartProvider initialItems={corruptedItems}>
        <CartView locale="en" dict={enDict} minOrderAmount={500} />
      </CartProvider>,
    );

    const alert = screen.getByTestId("cart-pricing-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe(enDict.pricingUnavailableError);
    expect(screen.queryByTestId("cart-order-total")).toBeNull();
    expect(screen.queryByTestId("minimum-order-banner")).toBeNull();

    const proceedBtn = screen.getByTestId("proceed-checkout-button") as HTMLButtonElement;
    expect(proceedBtn.disabled).toBe(true);
    expect(proceedBtn.getAttribute("aria-describedby")).toBe(alert.id);
    expect(proceedBtn.textContent).toBe(enDict.proceedToCheckout);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain("storefront_pricing_failed");
    errorSpy.mockRestore();
  });

  it("close button calls router.back() when browser history exists and falls back to catalog href when it does not (#390)", () => {
    const initialItems = [
      {
        productId: "p1",
        name: DEMO_PRODUCT.pouletBraise.name,
        price: 220,
        quantity: 1,
        maxStock: 5,
        imageUrl: null,
      },
    ];

    const originalHistoryLength = window.history.length;
    try {
      Object.defineProperty(window.history, "length", {
        configurable: true,
        value: 3,
      });

      const { unmount } = render(
        <CartProvider initialItems={initialItems}>
          <CartView locale="en" dict={enDict} />
        </CartProvider>,
      );

      const closeLink = screen.getByTestId("cart-back-link");
      expect(closeLink).toBe(screen.getByRole("link", { name: enDict.backToCatalog }));
      expect(closeLink.getAttribute("href")).toBe("/en");
      fireEvent.click(closeLink);
      expect(mockBack).toHaveBeenCalledTimes(1);

      unmount();
      mockBack.mockClear();

      Object.defineProperty(window.history, "length", {
        configurable: true,
        value: 1,
      });

      render(
        <CartProvider initialItems={initialItems}>
          <CartView locale="en" dict={enDict} />
        </CartProvider>,
      );

      const fallbackLink = screen.getByRole("link", { name: enDict.backToCatalog });
      expect(fallbackLink.getAttribute("href")).toBe("/en");
      fireEvent.click(fallbackLink);
      expect(mockBack).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window.history, "length", {
        configurable: true,
        value: originalHistoryLength,
      });
    }
  });
});
