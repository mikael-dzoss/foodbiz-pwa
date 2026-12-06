import { render, screen, fireEvent, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/theme";
import { StorefrontShell } from "../components/storefront-shell";
import { useCart, resetCartStore } from "../context/cart-context";
import { enDictionary, frDictionary } from "@/domain/i18n";
import { DEMO_PRODUCT, demoBusiness } from "@/lib/repositories/mock/fixtures";

let mockPathname = "/en";
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

function AddItemTestButton() {
  const { addItem } = useCart();
  return (
    <button
      onClick={() =>
        addItem({
          id: "prod-dish",
          name: DEMO_PRODUCT.pouletBraise.name,
          price: DEMO_PRODUCT.pouletBraise.price,
          stock: 10,
        })
      }
    >
      Add Dish
    </button>
  );
}

beforeEach(() => {
  resetCartStore();
  sessionStorage.clear();
  mockPathname = "/en/p/prod-dish";
});

afterEach(() => {
  resetCartStore();
  sessionStorage.clear();
});

describe("Storefront Shell (#30)", () => {
  it("preserves header keyboard focus during client navigation (#456)", () => {
    mockPathname = "/en";
    const { rerender } = render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} business={demoBusiness}>
        <div>Content</div>
      </StorefrontShell>,
    );
    const languageLink = screen.getByRole("link", { name: "EN - English" });
    languageLink.focus();

    mockPathname = "/en/p/prod-dish";
    rerender(
      <StorefrontShell locale="en" dict={enDictionary.storefront} business={demoBusiness}>
        <div>Content</div>
      </StorefrontShell>,
    );

    expect(screen.getByRole("link", { name: "EN - English" })).toBe(languageLink);
    expect(document.activeElement).toBe(languageLink);
  });
  it("shows the business logo in both the home and product-page headers only when one is set (#312)", () => {
    const logo = "https://cdn.example.com/logo.jpg";
    for (const path of ["/en", "/en/p/prod-dish"]) {
      mockPathname = path;
      const { rerender, unmount } = render(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, logoUrl: logo }}
        >
          <div />
        </StorefrontShell>,
      );
      expect(screen.getByTestId("header-logo").getAttribute("src")).toContain(
        encodeURIComponent(logo),
      );
      rerender(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, logoUrl: undefined }}
        >
          <div />
        </StorefrontShell>,
      );
      expect(screen.queryByTestId("header-logo")).toBeNull();
      unmount();
    }
  });

  it("renders header with brand name, language switch, and cart button", () => {
    render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} cartCount={0}>
        <div>Catalog Content</div>
      </StorefrontShell>,
    );

    expect(screen.getByText("Catalog Content")).toBeDefined();
    expect(screen.getByRole("banner")).toBeDefined();
    expect(
      screen.getByRole("link", { name: `FR - ${enDictionary.storefront.switchLanguage}` }),
    ).toBeDefined();
    expect(screen.getByRole("link", { name: /Cart - 0 items/i })).toBeDefined();
  });

  it.each([
    ["en", enDictionary, "Skip to content"],
    ["fr", frDictionary, "Aller au contenu"],
  ] as const)("starts with a localized skip link to main (%s)", (locale, dictionary, label) => {
    render(
      <StorefrontShell locale={locale} dict={dictionary.storefront}>
        <div>Catalog Content</div>
      </StorefrontShell>,
    );
    const skip = screen.getByRole("link", { name: label });
    expect(skip.getAttribute("href")).toBe("#main-content");
    expect(document.querySelector("a[href], button")).toBe(skip);
    expect(screen.getByRole("main").id).toBe("main-content");
    expect(screen.getByRole("main").getAttribute("tabindex")).toBe("-1");
  });

  it("displays badge with item count when cartCount > 0", () => {
    render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} cartCount={3}>
        <div>Catalog Content</div>
      </StorefrontShell>,
    );

    expect(screen.getByRole("link", { name: /Cart - 3 items/i })).toBeDefined();
    expect(screen.getByText("3")).toBeDefined();
  });

  it("renders footer with shop info link and copyright in French", () => {
    mockPathname = "/fr";
    render(
      <StorefrontShell locale="fr" dict={frDictionary.storefront} cartCount={1}>
        <div>Contenu Catalogue</div>
      </StorefrontShell>,
    );

    expect(screen.getByRole("contentinfo")).toBeDefined();
    expect(screen.getByRole("link", { name: frDictionary.storefront.shopInfo })).toBeDefined();
    expect(screen.getByRole("link", { name: frDictionary.storefront.terms })).toBeDefined();
    expect(screen.getByRole("link", { name: frDictionary.storefront.privacy })).toBeDefined();
  });

  it("renders business name and explicit [ EN | FR ] toggle in header", () => {
    render(
      <StorefrontShell
        locale="en"
        dict={enDictionary.storefront}
        businessName={demoBusiness.name}
        cartCount={0}
      >
        <div>Content</div>
      </StorefrontShell>,
    );

    expect(screen.getAllByText(demoBusiness.name).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("EN")).toBeDefined();
    expect(screen.getByText("FR")).toBeDefined();
  });

  it("dynamically updates header cart badge from CartContext when cartCount is not provided", () => {
    render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} businessName={demoBusiness.name}>
        <AddItemTestButton />
      </StorefrontShell>,
    );

    // Initial state: 0 items, no cart count badge
    expect(screen.queryByTestId("header-cart-badge")).toBeNull();

    // Click to add item to cart
    fireEvent.click(screen.getByRole("button", { name: "Add Dish" }));

    // Header badge now shows count "1"
    const badge = screen.getByTestId("header-cart-badge");
    expect(badge).toBeDefined();
    expect(badge.textContent).toBe("1");
  });

  it.each([
    ["/en", "search"],
    ["/en/p/prod-1", "cart"],
    ["/en/order/tk-1", "cart"],
    ["/en/track", "cart"],
    ["/en/info", "share"],
    ["/en/cart", null],
    ["/en/checkout", null],
    ["/en/order/tk-1/confirmed", null],
  ])("shows the right header action on %s (#229)", (path, action) => {
    mockPathname = path;
    render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} businessName={demoBusiness.name}>
        <div>Content</div>
      </StorefrontShell>,
    );
    expect(screen.queryByTestId("catalog-search-launcher") !== null).toBe(action === "search");
    expect(screen.queryByTestId("header-cart-link") !== null).toBe(action === "cart");
    expect(screen.queryByRole("button", { name: enDictionary.storefront.share }) !== null).toBe(
      action === "share",
    );
  });

  it("never links the business name (#229)", () => {
    mockPathname = "/en/cart";
    render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} businessName={demoBusiness.name}>
        <div>Content</div>
      </StorefrontShell>,
    );
    const brand = screen.getByTestId("header-brand");
    expect(brand.closest("a")).toBeNull();
    expect(brand.textContent).toContain(demoBusiness.name);
  });

  it.each([
    ["/en", true],
    ["/en/cart", true],
    ["/en/checkout", true],
    ["/en/order/tk-1/confirmed", true],
    ["/en/p/prod-1", false],
    ["/en/info", false],
  ])("shows the menu button on %s: %s (#231)", (path, hasMenu) => {
    mockPathname = path;
    render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} businessName={demoBusiness.name}>
        <div>Content</div>
      </StorefrontShell>,
    );
    expect(screen.queryByTestId("storefront-menu-button") !== null).toBe(hasMenu);
  });

  it("renders the theme selector just above the install card in the drawer footer (#508)", () => {
    mockPathname = "/en";
    render(
      <ThemeProvider>
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          businessName={demoBusiness.name}
        >
          <div>Content</div>
        </StorefrontShell>
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByTestId("storefront-menu-button"));

    const footer = screen.getByTestId("storefront-drawer-footer");
    const themeSelector = screen.getByTestId("storefront-theme-selector");
    const installCard = screen.getByTestId("install-app-card");

    expect(footer.contains(themeSelector)).toBe(true);
    expect(footer.contains(installCard)).toBe(true);
    // Node.DOCUMENT_POSITION_FOLLOWING (4): installCard follows themeSelector in the DOM
    expect(
      themeSelector.compareDocumentPosition(installCard) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("renders no banner or sentinel when bannerUrl is absent (#389)", () => {
    mockPathname = "/en";
    render(
      <StorefrontShell
        locale="en"
        dict={enDictionary.storefront}
        business={{ ...demoBusiness, bannerUrl: undefined }}
      >
        <div>Content</div>
      </StorefrontShell>,
    );

    expect(screen.queryByTestId("storefront-banner")).toBeNull();
    expect(screen.queryByTestId("storefront-banner-sentinel")).toBeNull();
    expect(screen.queryByTestId("storefront-banner-brand-card")).toBeNull();
    const header = screen.getByTestId("storefront-header");
    expect(header.className).toContain("bg-card/95");
    expect(header.className).toContain("backdrop-blur-md");
  });

  it("renders banner only on the home page and turns header solid when sentinel leaves view (#389)", () => {
    const banner = "https://cdn.example.com/banner-1.jpg";
    let observerCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    const disconnect = vi.fn();
    const observe = vi.fn();
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 100, 100, 1));

    class MockIO {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallback = cb;
      }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    try {
      // Non-home page: no banner even when bannerUrl is set
      mockPathname = "/en/p/prod-dish";
      const { unmount } = render(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );
      expect(screen.queryByTestId("storefront-banner")).toBeNull();
      unmount();

      // Home page: banner renders with alt="", overlapping brand card, and floating header
      mockPathname = "/en";
      render(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );

      const bannerImg = screen.getByTestId("storefront-banner-image");
      expect(bannerImg.getAttribute("src")).toContain(encodeURIComponent(banner));
      expect(bannerImg.getAttribute("alt")).toBe("");
      expect(screen.getByTestId("storefront-banner-brand-card")).toBeDefined();
      expect(screen.getByTestId("storefront-banner-sentinel")).toBeDefined();
      expect(observe).toHaveBeenCalledTimes(1);

      const header = screen.getByTestId("storefront-header");
      expect(header.className).toContain("bg-transparent");
      expect(header.className).not.toContain("bg-card/95");

      // Scroll past banner: sentinel exits view -> header turns solid (no backdrop-blur-md)
      act(() => {
        observerCallback?.([{ isIntersecting: false }]);
      });

      expect(header.className).toContain("bg-card");
      expect(header.className).not.toContain("bg-transparent");
      expect(header.className).not.toContain("backdrop-blur-md");
    } finally {
      rectSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("synchronizes banner visibility after client navigation (#456)", () => {
    const banner = "https://cdn.example.com/banner-1.jpg";
    const observerCallbacks: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
    let sentinelInView = true;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => new DOMRect(0, sentinelInView ? 100 : -100, 100, 1));
    class MockIO {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallbacks.push(cb);
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    try {
      mockPathname = "/en";
      const { rerender } = render(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );
      act(() => {
        sentinelInView = false;
        observerCallbacks[0]?.([{ isIntersecting: false }]);
      });
      expect(screen.getByTestId("storefront-header").className).toContain("bg-card");

      mockPathname = "/en/p/prod-dish";
      rerender(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );
      expect(screen.queryByTestId("storefront-banner")).toBeNull();

      mockPathname = "/en";
      rerender(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );
      expect(screen.getByTestId("storefront-header").className).toContain("bg-card");
      act(() => observerCallbacks[0]?.([{ isIntersecting: true }]));
      expect(screen.getByTestId("storefront-header").className).toContain("bg-card");

      sentinelInView = true;
      act(() => observerCallbacks[1]?.([{ isIntersecting: true }]));
      expect(screen.getByTestId("storefront-header").className).toContain("bg-transparent");
    } finally {
      rectSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("clears a stale scrolled-down state immediately when returning to the top of home (#456)", () => {
    const banner = "https://cdn.example.com/banner-1.jpg";
    const observerCallbacks: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
    let sentinelInView = true;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => new DOMRect(0, sentinelInView ? 100 : -100, 100, 1));
    class MockIO {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallbacks.push(cb);
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    try {
      mockPathname = "/en";
      const { rerender } = render(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );
      act(() => {
        sentinelInView = false;
        observerCallbacks[0]?.([{ isIntersecting: false }]);
      });
      expect(screen.getByTestId("storefront-header").className).toContain("bg-card");

      mockPathname = "/en/p/prod-dish";
      rerender(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );

      // Returning to home at scroll top must render floating immediately before IO fires
      sentinelInView = true;
      mockPathname = "/en";
      rerender(
        <StorefrontShell
          locale="en"
          dict={enDictionary.storefront}
          business={{ ...demoBusiness, bannerUrl: banner }}
        >
          <div>Content</div>
        </StorefrontShell>,
      );
      expect(screen.getByTestId("storefront-header").className).toContain("bg-transparent");
      expect(observerCallbacks).toHaveLength(2);
    } finally {
      rectSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("renders the dismissible beta banner above the header only when betaMode is true (#513)", () => {
    const { rerender } = render(
      <StorefrontShell locale="en" dict={enDictionary.storefront} business={demoBusiness}>
        <div>Content</div>
      </StorefrontShell>,
    );
    expect(screen.queryByTestId("storefront-beta-banner")).toBeNull();

    rerender(
      <StorefrontShell locale="en" dict={enDictionary.storefront} business={demoBusiness} betaMode>
        <div>Content</div>
      </StorefrontShell>,
    );

    const betaBanner = screen.getByTestId("storefront-beta-banner");
    const header = screen.getByTestId("storefront-header");
    expect(betaBanner.textContent).toContain(enDictionary.storefront.betaDemoBanner);
    expect(
      betaBanner.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId("storefront-beta-dismiss"));
    expect(screen.queryByTestId("storefront-beta-banner")).toBeNull();
  });
});
