import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDictionary } from "@/domain/i18n";
import { DEMO_PRODUCT, demoBusiness } from "@/lib/repositories/mock/fixtures";
import type { BusinessSettings } from "@/domain/business";
import type { StorefrontBusiness } from "@/domain/storefront-business";
import { CartProvider, resetCartStore } from "../context/cart-context";
import { CheckoutView } from "../components/checkout-view";

const mockBack = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: mockBack, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/en/checkout",
}));

const enDict = getDictionary("en").storefront;

const mockBusiness: StorefrontBusiness = {
  name: demoBusiness.name,
  description: demoBusiness.description,
  phone: demoBusiness.phone,
  email: demoBusiness.email,
  whatsappNumber: demoBusiness.whatsappNumber,
  address: demoBusiness.address,
};

const mockSettings: BusinessSettings = {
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
  openingHours: "07:00 - 19:30",
  orderTimingAsap: true,
  orderTimingScheduled: true,
  orderTimingTimeOptional: true,
  deliveryFee: 250,
  collectionPointFeeOverrideEnabled: false,
  collectionPointFeeOverrideCents: 0,
  minOrderAmount: 0,
  leadTimeValue: 1,
  leadTimeUnit: "business_days",
  revolutRevtag: "saveurscontinent",
  weroIdentifier: "wero@example.com",
  paymentMethods: {
    cash: true,
    card: false,
    revolut: true,
    wero: true,
  },
  paymentInstructionsEn: "Please settle payment upon collection.",
  paymentInstructionsFr: "Règlement au comptoir.",
  inAppAlerts: true,
  soundAlerts: true,
  timezone: "Europe/Paris",
};

const mockCartItems = [
  {
    productId: "p1",
    name: DEMO_PRODUCT.pouletBraise.name,
    price: 220,
    quantity: 1,
    maxStock: 5,
    imageUrl: null,
  },
];

describe("CheckoutView", () => {
  beforeEach(() => {
    resetCartStore();
    mockBack.mockClear();
  });

  afterEach(() => {
    resetCartStore();
  });

  it("close button calls router.back() when browser history exists and falls back to cart href when it does not (#390)", () => {
    const originalHistoryLength = window.history.length;
    try {
      Object.defineProperty(window.history, "length", {
        configurable: true,
        value: 3,
      });

      const { unmount } = render(
        <CartProvider initialItems={mockCartItems}>
          <CheckoutView
            isOpen
            isAcceptingOrders
            business={mockBusiness}
            settings={mockSettings}
            locale="en"
            dict={enDict}
          />
        </CartProvider>,
      );

      const closeLink = screen.getByTestId("checkout-back-link");
      expect(closeLink).toBe(screen.getByRole("link", { name: enDict.yourCart }));
      expect(closeLink.getAttribute("href")).toBe("/en/cart");
      fireEvent.click(closeLink);
      expect(mockBack).toHaveBeenCalledTimes(1);

      unmount();
      mockBack.mockClear();

      Object.defineProperty(window.history, "length", {
        configurable: true,
        value: 1,
      });

      render(
        <CartProvider initialItems={mockCartItems}>
          <CheckoutView
            isOpen
            isAcceptingOrders
            business={mockBusiness}
            settings={mockSettings}
            locale="en"
            dict={enDict}
          />
        </CartProvider>,
      );

      const fallbackLink = screen.getByRole("link", { name: enDict.yourCart });
      expect(fallbackLink.getAttribute("href")).toBe("/en/cart");
      fireEvent.click(fallbackLink);
      expect(mockBack).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window.history, "length", {
        configurable: true,
        value: originalHistoryLength,
      });
    }
  });

  it("renders a non-dismissible beta notice near the place-order button only when betaMode is true (#513)", () => {
    const frDict = getDictionary("fr").storefront;
    const { rerender } = render(
      <CartProvider initialItems={mockCartItems}>
        <CheckoutView
          isOpen
          isAcceptingOrders
          business={mockBusiness}
          settings={mockSettings}
          locale="en"
          dict={enDict}
          betaMode={false}
        />
      </CartProvider>,
    );

    expect(screen.queryByTestId("checkout-beta-notice")).toBeNull();

    rerender(
      <CartProvider initialItems={mockCartItems}>
        <CheckoutView
          isOpen
          isAcceptingOrders
          business={mockBusiness}
          settings={mockSettings}
          locale="en"
          dict={enDict}
          betaMode
        />
      </CartProvider>,
    );

    const enNotice = screen.getByTestId("checkout-beta-notice");
    const placeOrderBtn = screen.getByTestId("place-order-button");
    expect(enNotice.getAttribute("role")).toBe("status");
    expect(enNotice.textContent).toContain(enDict.betaDemoBanner);
    expect(enNotice.querySelector("button")).toBeNull();
    expect(
      enNotice.compareDocumentPosition(placeOrderBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(
      <CartProvider initialItems={mockCartItems}>
        <CheckoutView
          isOpen
          isAcceptingOrders
          business={mockBusiness}
          settings={mockSettings}
          locale="fr"
          dict={frDict}
          betaMode
        />
      </CartProvider>,
    );

    expect(screen.getByTestId("checkout-beta-notice").textContent).toContain(frDict.betaDemoBanner);
  });
});
