import { renderToString } from "react-dom/server";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceToggleHeader } from "../components/service-toggle-header";
import { CartProvider, resetCartStore, SERVICE_MODE_STORAGE_KEY } from "../context/cart-context";
import { ToastProvider } from "@/components/ui";
import { enDictionary, frDictionary } from "@/domain/i18n";

describe("ServiceToggleHeader (#193)", () => {
  beforeEach(() => {
    resetCartStore();
    localStorage.clear();
  });

  afterEach(() => {
    resetCartStore();
    localStorage.clear();
  });

  it("defaults to Delivery when delivery is enabled, renders fee + min order tile and Open status tile", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={true}
            isOpen={true}
            openingHoursText="07:30 - 19:30"
            businessAddress="12 Rue de la Roquette, 75011 Paris"
            settings={{
              serviceTypes: {
                pickup: true,
                standardDelivery: true,
                collectionPoint: false,
                dineIn: true,
              },
              deliveryFee: 250,
              minOrderAmount: 1000,
              orderTimingScheduled: true,
            }}
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    const deliveryRadio = screen.getByTestId("service-mode-delivery");
    const pickupRadio = screen.getByTestId("service-mode-pickup");
    expect(deliveryRadio.getAttribute("aria-checked")).toBe("true");
    expect(pickupRadio.getAttribute("aria-checked")).toBe("false");

    expect(screen.getByTestId("readiness-badge").textContent).toContain("Ready in ~1 business day");

    const infoTile = screen.getByTestId("service-info-tile");
    expect(infoTile.textContent).toMatch(/€2\.50 delivery fee|2,50\s*€/);
    expect(infoTile.textContent).toMatch(/Min order €10\.00/);

    const statusTile = screen.getByTestId("store-status-tile");
    expect(statusTile.textContent).toContain(enDictionary.storefront.storeOpenBadge);
    expect(statusTile.textContent).toMatch(/Closes at 19:30/);
  });

  it("shows Free delivery and omits min order line when deliveryFee and minOrderAmount are 0", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={true}
            isOpen={true}
            settings={{
              serviceTypes: {
                pickup: true,
                standardDelivery: true,
                collectionPoint: false,
                dineIn: false,
              },
              deliveryFee: 0,
              minOrderAmount: 0,
              orderTimingScheduled: true,
            }}
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    const infoTile = screen.getByTestId("service-info-tile");
    expect(infoTile.textContent).toContain(enDictionary.storefront.freeDelivery);
    expect(infoTile.textContent).not.toMatch(/Min order/i);
  });

  it("switches to Pickup via click and keyboard arrows, persists in localStorage, and shows No fees + address", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={true}
            isOpen={true}
            businessAddress="12 Rue de la Roquette, 75011 Paris"
            settings={{
              serviceTypes: {
                pickup: true,
                standardDelivery: true,
                collectionPoint: false,
                dineIn: true,
              },
              deliveryFee: 250,
              minOrderAmount: 1000,
              orderTimingScheduled: true,
            }}
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    const deliveryRadio = screen.getByTestId("service-mode-delivery");
    const pickupRadio = screen.getByTestId("service-mode-pickup");

    fireEvent.click(pickupRadio);
    expect(pickupRadio.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(SERVICE_MODE_STORAGE_KEY)).toBe("pickup");

    const infoTile = screen.getByTestId("service-info-tile");
    expect(infoTile.textContent).toContain(enDictionary.storefront.noFees);
    expect(infoTile.textContent).toContain("12 Rue de la Roquette, 75011 Paris");

    // Keyboard arrow back to Delivery
    fireEvent.keyDown(pickupRadio, { key: "ArrowLeft" });
    expect(deliveryRadio.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(SERVICE_MODE_STORAGE_KEY)).toBe("delivery");

    // Keyboard ArrowRight to Pickup
    fireEvent.keyDown(deliveryRadio, { key: "ArrowRight" });
    expect(pickupRadio.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(SERVICE_MODE_STORAGE_KEY)).toBe("pickup");
  });

  it("defaults to Pickup when delivery is disabled and shows toast when activating disabled Delivery", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={true}
            isOpen={true}
            businessAddress="12 Rue de la Roquette, 75011 Paris"
            settings={{
              serviceTypes: {
                pickup: true,
                standardDelivery: false,
                collectionPoint: false,
                dineIn: true,
              },
              deliveryFee: 250,
              minOrderAmount: 1000,
              orderTimingScheduled: true,
            }}
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    const deliveryRadio = screen.getByTestId("service-mode-delivery");
    const pickupRadio = screen.getByTestId("service-mode-pickup");

    expect(pickupRadio.getAttribute("aria-checked")).toBe("true");
    expect(deliveryRadio.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(deliveryRadio);
    expect(pickupRadio.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(enDictionary.storefront.deliveryUnavailableToast)).toBeDefined();
  });

  it("keeps disabled Pickup visible and focusable with aria-disabled and shows toast on click", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={true}
            isOpen={true}
            settings={{
              serviceTypes: {
                pickup: false,
                standardDelivery: true,
                collectionPoint: false,
                dineIn: false,
              },
              deliveryFee: 250,
              minOrderAmount: 0,
              orderTimingScheduled: true,
            }}
            locale="fr"
            dict={frDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    const pickupRadio = screen.getByTestId("service-mode-pickup");
    expect(pickupRadio.getAttribute("aria-disabled")).toBe("true");
    expect(pickupRadio.hasAttribute("disabled")).toBe(false);

    fireEvent.click(pickupRadio);
    expect(screen.getByText(frDictionary.storefront.pickupUnavailableToast)).toBeDefined();
  });

  it("renders Closed status with opening time and scheduled-order messaging when store is closed", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={true}
            isOpen={false}
            orderTimingScheduled={true}
            openingHoursText="08:00 - 18:00"
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    expect(screen.getByRole("status")).toBeDefined();
    expect(screen.getByText(enDictionary.storefront.storeClosedBadge)).toBeDefined();
    expect(screen.getByText(/Opens at 08:00/)).toBeDefined();
    expect(screen.getByText(enDictionary.storefront.storeClosedBanner)).toBeDefined();
    expect(screen.getByText(enDictionary.storefront.scheduledOnlyNotice)).toBeDefined();
  });

  it("renders role='alert' and Not accepting orders when isAcceptingOrders is false", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={false}
            isOpen={false}
            openingHoursText="08:00 - 18:00"
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByText(enDictionary.storefront.notAcceptingOrdersShort)).toBeDefined();
    expect(screen.getByText(enDictionary.storefront.notAcceptingOrdersBanner)).toBeDefined();
  });

  it("shows the manager lead time in the readiness badge (#226)", () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders
            isOpen
            settings={{
              serviceTypes: {
                pickup: true,
                standardDelivery: true,
                collectionPoint: false,
                dineIn: false,
              },
              deliveryFee: 0,
              minOrderAmount: 0,
              orderTimingScheduled: true,
              leadTimeValue: 20,
              leadTimeUnit: "minutes",
            }}
            locale="fr"
            dict={frDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );
    expect(screen.getByTestId("readiness-badge").textContent).toContain("Prêt en ~20 min");
  });

  it("opens the ordering details card from the badge and tiles and closes on Escape (#227)", async () => {
    render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders
            isOpen
            openingHoursText="07:30 - 19:30"
            businessAddress="12 Rue de la Roquette"
            settings={{
              serviceTypes: {
                pickup: true,
                standardDelivery: true,
                collectionPoint: false,
                dineIn: false,
              },
              deliveryFee: 350,
              minOrderAmount: 0,
              orderTimingScheduled: true,
              leadTimeValue: 1,
              leadTimeUnit: "business_days",
            }}
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );

    fireEvent.click(screen.getByTestId("readiness-badge"));
    const dialog = await screen.findByTestId("ordering-details-dialog");
    expect(dialog.textContent).toContain(enDictionary.storefront.deliveryOptionStandard);
    expect(dialog.textContent).toContain("€3.50");
    expect(dialog.textContent).toContain(enDictionary.storefront.detailsNoMinimum);
    expect(dialog.textContent).toContain("07:30 - 19:30");
    expect(dialog.textContent).toContain("~1 business day");
    expect(screen.queryByTestId("ordering-details-status")).toBeNull();
    expect(screen.queryByTestId("ordering-details-note")).toBeNull();

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("ordering-details-dialog")).toBeNull());

    const infoTile = screen.getByTestId("service-info-tile");
    fireEvent.click(screen.getByTestId("service-mode-pickup"));
    infoTile.focus();
    fireEvent.click(infoTile);
    const pickupDialog = await screen.findByTestId("ordering-details-dialog");
    expect(pickupDialog.textContent).toContain("12 Rue de la Roquette");
    expect(pickupDialog.textContent).toContain(enDictionary.storefront.detailsNoMinimum);
    expect(pickupDialog.textContent).not.toContain(enDictionary.storefront.detailsDeliveryFee);
    const directions = screen.getByTestId("ordering-details-directions") as HTMLAnchorElement;
    expect(directions.target).toBe("_blank");
    expect(directions.rel).toContain("noopener");
    expect(directions.rel).toContain("noreferrer");
    expect(directions.href).toContain("google.com/maps/search/");

    fireEvent.keyDown(pickupDialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("ordering-details-dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(infoTile));
  });

  it("omits status chip and Opens at in the details card and disables it while paused (#227, #417)", async () => {
    const { rerender } = render(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders
            isOpen={false}
            openingHoursText="07:30 - 19:30"
            settings={{
              serviceTypes: {
                pickup: true,
                standardDelivery: true,
                collectionPoint: false,
                dineIn: false,
              },
              deliveryFee: 0,
              minOrderAmount: 1500,
              orderTimingScheduled: true,
            }}
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );
    fireEvent.click(screen.getByTestId("store-status-tile"));
    const dialog = await screen.findByTestId("ordering-details-dialog");
    expect(dialog.textContent).toContain(enDictionary.storefront.freeDelivery);
    expect(dialog.textContent).toContain("€15.00");
    expect(screen.queryByTestId("ordering-details-status")).toBeNull();
    expect(dialog.textContent).not.toContain(enDictionary.storefront.opensAt);

    rerender(
      <ToastProvider>
        <CartProvider>
          <ServiceToggleHeader
            isAcceptingOrders={false}
            isOpen={false}
            settings={null}
            locale="en"
            dict={enDictionary.storefront}
          />
        </CartProvider>
      </ToastProvider>,
    );
    // A paused shop has nothing to choose: the open dialog closes and focus lands on the card.
    expect(screen.queryByTestId("ordering-details-dialog")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("service-status-card")),
    );
    for (const testId of ["readiness-badge", "service-info-tile", "store-status-tile"]) {
      const trigger = screen.getByTestId(testId);
      expect(trigger.tagName).toBe("DIV");
      expect(trigger.getAttribute("aria-haspopup")).toBeNull();
      fireEvent.click(trigger);
    }
    expect(screen.queryByTestId("ordering-details-dialog")).toBeNull();
    expect(screen.getByTestId("store-status-tile").textContent).toContain(
      enDictionary.storefront.notAcceptingOrdersShort,
    );
    expect(
      screen.queryByRole("img", { name: enDictionary.storefront.orderingDetailsOpen }),
    ).toBeNull();
  });

  describe("structured hours (#372)", () => {
    const range = [{ open: "11:30", close: "14:30" }];
    const weeklyHours = {
      mon: [],
      tue: range,
      wed: range,
      thu: range,
      fri: range,
      sat: range,
      sun: [],
    };
    const baseSettings = {
      serviceTypes: { pickup: true, standardDelivery: true, collectionPoint: false, dineIn: true },
      deliveryFee: 0,
      minOrderAmount: 0,
      orderTimingScheduled: true,
      timezone: "Europe/Paris",
      weeklyHours,
      hoursExceptions: [],
    };

    function renderHeader(isOpen: boolean) {
      render(
        <ToastProvider>
          <CartProvider>
            <ServiceToggleHeader
              isAcceptingOrders={true}
              isOpen={isOpen}
              openingHoursText="07:30 - 19:30"
              settings={baseSettings}
              locale="en"
              dict={enDictionary.storefront}
            />
          </CartProvider>
        </ToastProvider>,
      );
    }

    it("derives open state and closing time from structured hours, ignoring the cached flag", () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      vi.setSystemTime(new Date("2026-12-01T11:00:00Z")); // Tue 12:00 Paris
      try {
        renderHeader(false);
        const tile = screen.getByTestId("store-status-tile");
        expect(tile.textContent).toContain(enDictionary.storefront.storeOpenBadge);
        expect(tile.textContent).toContain("14:30");
        expect(tile.textContent).toContain("Closes at 14:30");
      } finally {
        vi.useRealTimers();
      }
    });

    it("shows the next opening day when closed", () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      vi.setSystemTime(new Date("2026-11-30T11:00:00Z")); // Mon, closed all day
      try {
        renderHeader(true);
        const tile = screen.getByTestId("store-status-tile");
        expect(tile.textContent).toContain(enDictionary.storefront.storeClosedBadge);
        expect(tile.textContent).toContain("Opens Tue 11:30");
      } finally {
        vi.useRealTimers();
      }
    });

    it("shows today's structured ranges, not the legacy text, in the details card", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      vi.setSystemTime(new Date("2026-12-01T11:00:00Z")); // Tue 12:00 Paris
      try {
        renderHeader(true);
        fireEvent.click(screen.getByTestId("store-status-tile"));
        const dialog = await screen.findByTestId("ordering-details-dialog");
        expect(dialog.textContent).toContain("11:30–14:30");
        expect(dialog.textContent).not.toContain("07:30 - 19:30");
        expect(screen.getByTestId("store-status-tile").textContent).not.toContain("07:30 - 19:30");
      } finally {
        vi.useRealTimers();
      }
    });

    it("renders a neutral status (no Open/Closed badge) before the client clock is known", () => {
      const html = renderToString(
        <ServiceToggleHeader
          isAcceptingOrders
          isOpen
          openingHoursText="07:30 - 19:30"
          settings={baseSettings}
          locale="en"
          dict={enDictionary.storefront}
        />,
      );
      expect(html).toContain("store-status-pending");
      expect(html).not.toContain(enDictionary.storefront.storeOpenBadge);
      expect(html).not.toContain(enDictionary.storefront.storeClosedBadge);
    });

    it("renders no invented default times before the client clock is known", () => {
      const html = renderToString(
        <ServiceToggleHeader
          isAcceptingOrders
          isOpen={false}
          openingHoursText="07:30 - 19:30"
          settings={baseSettings}
          locale="en"
          dict={enDictionary.storefront}
        />,
      );
      expect(html).not.toContain("07:30");
      expect(html).not.toContain("19:30");
    });

    it("shows the previous day's overnight range first and Closes at 02:00 during the spill even with a closure exception (#420)", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      // Tue 2026-12-01 01:00 Europe/Paris (CET = UTC+1 -> 00:00Z)
      vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
      try {
        render(
          <ToastProvider>
            <CartProvider>
              <ServiceToggleHeader
                isAcceptingOrders={true}
                isOpen={true}
                settings={{
                  ...baseSettings,
                  weeklyHours: {
                    mon: [{ open: "19:00", close: "02:00" }],
                    tue: [],
                    wed: [],
                    thu: [],
                    fri: [],
                    sat: [],
                    sun: [],
                  },
                  hoursExceptions: [
                    { from: "2026-12-01", to: "2026-12-01", ranges: [], note: "Holiday" },
                  ],
                }}
                locale="en"
                dict={enDictionary.storefront}
              />
            </CartProvider>
          </ToastProvider>,
        );
        const tile = screen.getByTestId("store-status-tile");
        expect(tile.textContent).toContain(enDictionary.storefront.storeOpenBadge);
        expect(tile.textContent).toContain("Closes at 02:00");
        fireEvent.click(tile);
        const dialog = await screen.findByTestId("ordering-details-dialog");
        expect(dialog.textContent).toContain("19:00–02:00 (+1)");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("Ordering details overlay (#417)", () => {
    const weeklyHours = {
      mon: [],
      tue: [{ open: "12:00", close: "14:00" }],
      wed: [{ open: "12:00", close: "14:00" }],
      thu: [{ open: "12:00", close: "14:00" }],
      fri: [
        { open: "12:00", close: "14:00" },
        { open: "19:00", close: "02:00" },
      ],
      sat: [{ open: "12:00", close: "16:00" }],
      sun: [],
    };

    const points = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Gare RER B",
        description: null,
        address: "Place de la gare",
        postcode: "93210",
        feeCents: 0,
        weeklyHours: null,
        sortOrder: 0,
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Gare RER D",
        description: null,
        address: "Place Pierre Semard",
        postcode: "93200",
        feeCents: 150,
        weeklyHours: null,
        sortOrder: 1,
      },
    ];

    it("shows fee summaries without listing collection points and expands 7-day hours with today highlighted", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      // Fri 2026-12-04 12:30 Europe/Paris
      vi.setSystemTime(new Date("2026-12-04T11:30:00Z"));
      try {
        render(
          <ToastProvider>
            <CartProvider>
              <ServiceToggleHeader
                isAcceptingOrders
                isOpen
                businessName="La Petite Boulangerie"
                businessAddress="52 Quai de la Rapée, 75012 Paris"
                standardDeliveryEnabled
                collectionPoints={points}
                settings={{
                  serviceTypes: {
                    pickup: true,
                    standardDelivery: true,
                    collectionPoint: true,
                    dineIn: false,
                  },
                  deliveryFee: 350,
                  minOrderAmount: 1500,
                  orderTimingScheduled: true,
                  leadTimeValue: 20,
                  leadTimeUnit: "minutes",
                  timezone: "Europe/Paris",
                  weeklyHours,
                  hoursExceptions: [],
                }}
                locale="en"
                dict={enDictionary.storefront}
              />
            </CartProvider>
          </ToastProvider>,
        );

        // Header tile summarises standard delivery fee + minimum (no collection point picker)
        const tile = screen.getByTestId("service-info-tile");
        expect(tile.textContent).toContain("€3.50");
        expect(tile.textContent).toContain("€15.00");

        fireEvent.click(tile);
        const dialog = await screen.findByTestId("ordering-details-dialog");

        expect(screen.getByTestId("ordering-details-standard-delivery").textContent).toContain(
          "Delivery fee €3.50",
        );
        const cpRow = screen.getByTestId("ordering-details-collection-point");
        expect(cpRow.textContent).toContain("Collection point delivery");
        expect(cpRow.textContent).toContain("€0.00–€1.50");
        expect(cpRow.textContent).toContain("chosen at checkout");
        // Must NOT list individual collection points or render a picker
        expect(dialog.textContent).not.toContain("Gare RER B");
        expect(dialog.textContent).not.toContain("Gare RER D");
        expect(screen.queryByRole("radiogroup")).toBeNull();

        // Today's hours + "See all hours" view switch showing 7-day hours with today highlighted and (+1)
        const hoursRow = screen.getByTestId("ordering-details-hours");
        expect(hoursRow.textContent).toContain("12:00–14:00 · 19:00–02:00 (+1)");

        const seeAllButton = screen.getByTestId("ordering-details-see-all-hours");
        fireEvent.click(seeAllButton);

        const list = screen.getByTestId("ordering-details-all-hours-list");
        expect(list.querySelectorAll("li")).toHaveLength(7);
        const friRow = screen.getByTestId("ordering-details-all-hours-row-fri");
        expect(friRow.getAttribute("data-today")).toBe("true");
        expect(friRow.textContent).toContain("Today");
        expect(friRow.textContent).toContain("19:00–02:00 (+1)");

        fireEvent.click(screen.getByTestId("ordering-details-back-button"));
        expect(screen.queryByTestId("ordering-details-all-hours-list")).toBeNull();
        expect(screen.getByTestId("ordering-details-hours")).toBeDefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it("summarises collection point fees in the header tile when standard delivery is off and renders French copy", async () => {
      render(
        <ToastProvider>
          <CartProvider>
            <ServiceToggleHeader
              isAcceptingOrders
              isOpen
              businessName="La Petite Boulangerie"
              businessAddress="52 Quai de la Rapée, 75012 Paris"
              standardDeliveryEnabled={false}
              collectionPoints={points}
              settings={{
                serviceTypes: {
                  pickup: true,
                  standardDelivery: false,
                  collectionPoint: true,
                  dineIn: false,
                },
                deliveryFee: 350,
                minOrderAmount: 1500,
                orderTimingScheduled: true,
                timezone: "Europe/Paris",
                weeklyHours,
                hoursExceptions: [],
              }}
              locale="fr"
              dict={frDictionary.storefront}
            />
          </CartProvider>
        </ToastProvider>,
      );

      const tile = screen.getByTestId("service-info-tile");
      expect(tile.textContent).toContain("Point relais");
      expect(tile.textContent).toMatch(/0,00\s€–1,50\s€/);

      fireEvent.click(tile);
      await screen.findByTestId("ordering-details-dialog");
      expect(screen.queryByTestId("ordering-details-standard-delivery")).toBeNull();
      const cpRow = screen.getByTestId("ordering-details-collection-point");
      expect(cpRow.textContent).toContain("Livraison en point relais");
      expect(cpRow.textContent).toContain("choisi lors de la commande");
      expect(screen.getByTestId("ordering-details-see-all-hours").textContent).toContain(
        "Voir tous les horaires",
      );

      // Switch to pickup and verify French Directions link
      fireEvent.keyDown(screen.getByTestId("ordering-details-dialog"), { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("ordering-details-dialog")).toBeNull());
      fireEvent.click(screen.getByTestId("service-mode-pickup"));
      fireEvent.click(screen.getByTestId("service-info-tile"));
      await screen.findByTestId("ordering-details-dialog");
      expect(screen.getByTestId("ordering-details-directions").textContent).toContain("Itinéraire");
      expect(screen.queryByTestId("ordering-details-collection-point")).toBeNull();
    });
  });
});
