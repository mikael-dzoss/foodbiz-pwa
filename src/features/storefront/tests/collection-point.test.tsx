import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessSettings } from "@/domain/business";
import { getDictionary } from "@/domain/i18n";
import type { WeeklyHours } from "@/domain/opening-hours";
import type { StorefrontCollectionPoint } from "@/domain/collection-point";
import type { StorefrontBusiness } from "@/domain/storefront-business";
import { ToastProvider } from "@/components/ui";
import { DEMO_PRODUCT, demoBusiness } from "@/lib/repositories/mock/fixtures";
import {
  CartProvider,
  COLLECTION_POINT_STORAGE_KEY,
  LEGACY_PICKUP_LOCATION_STORAGE_KEY,
  resetCartStore,
} from "../context/cart-context";
import { CartView } from "../components/cart-view";
import { CheckoutView } from "../components/checkout-view";
import { resetGuestContactCache } from "../components/checkout-form";
import { CollectionPointPicker } from "../components/collection-point-picker";
import { ServiceToggleHeader } from "../components/service-toggle-header";
import {
  COLLECTION_POINT_METHOD_VALUE,
  formatCollectionPointFee,
  isDeliveryChoiceValid,
  resolveDeliveryChoice,
  STANDARD_DELIVERY_VALUE,
} from "../delivery-options";
import { storefrontPricing } from "../storefront-pricing";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
  usePathname: () => "/en/checkout",
}));

const enDict = getDictionary("en").storefront;
const frDict = getDictionary("fr").storefront;

const business: StorefrontBusiness = {
  name: demoBusiness.name,
  description: demoBusiness.description,
  phone: demoBusiness.phone,
  email: demoBusiness.email,
  whatsappNumber: demoBusiness.whatsappNumber,
  address: demoBusiness.address,
};

const RELAY_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const RELAY_B_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const RELAY_C_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const RELAY_D_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";

const morningRange = [{ open: "09:00", close: "12:00" }];
const afternoonRange = [{ open: "15:00", close: "18:00" }];
const fullDayRange = [{ open: "09:00", close: "19:00" }];

// Business: Mon & Sun closed; Tue-Sat 09:00-19:00; closed holiday on 2026-12-01.
const businessWeeklyHours: WeeklyHours = {
  mon: [],
  tue: fullDayRange,
  wed: fullDayRange,
  thu: fullDayRange,
  fri: fullDayRange,
  sat: fullDayRange,
  sun: [],
};

// Relay A: afternoon-only on Thu & Fri + Mon (Mon must be masked by business closure!).
const relayAWeeklyHours: WeeklyHours = {
  mon: afternoonRange,
  tue: [],
  wed: [],
  thu: afternoonRange,
  fri: afternoonRange,
  sat: morningRange,
  sun: [],
};

const relayA: StorefrontCollectionPoint = {
  id: RELAY_A_ID,
  name: "Gare RER B",
  description: "Outside North exit",
  address: "Place de la gare",
  postcode: "93210",
  feeCents: 150,
  weeklyHours: relayAWeeklyHours,
  sortOrder: 0,
};

const relayB: StorefrontCollectionPoint = {
  id: RELAY_B_ID,
  name: "Gare RER D",
  description: null,
  address: "Rue de la République",
  postcode: "93200",
  feeCents: 0,
  weeklyHours: null,
  sortOrder: 1,
};

const relayC: StorefrontCollectionPoint = {
  id: RELAY_C_ID,
  name: "Marché Central",
  description: "Near fountain",
  address: "10 Place du Marché",
  postcode: "75012",
  feeCents: 200,
  weeklyHours: null,
  sortOrder: 2,
};

const relayD: StorefrontCollectionPoint = {
  id: RELAY_D_ID,
  name: "Métro Nation",
  description: "Exit 4",
  address: "Place de la Nation",
  postcode: "75011",
  feeCents: 250,
  weeklyHours: null,
  sortOrder: 3,
};

const baseSettings: BusinessSettings = {
  businessId: "biz-1",
  currency: "EUR",
  dateFormat: "DD/MM/YYYY",
  lowStockThreshold: 5,
  taxPercentage: 10,
  notifications: true,
  acceptingOrders: true,
  serviceTypes: { pickup: true, standardDelivery: true, collectionPoint: true, dineIn: false },
  openingHours: "09:00 - 19:00",
  weeklyHours: businessWeeklyHours,
  hoursExceptions: [
    { from: "2026-12-01", to: "2026-12-01", ranges: [], note: "Holiday" },
    {
      from: "2026-11-30",
      to: "2026-11-30",
      ranges: [{ open: "10:00", close: "12:00" }],
      note: "Special Monday",
    },
  ],
  orderTimingAsap: true,
  orderTimingScheduled: true,
  orderTimingTimeOptional: true,
  deliveryFee: 250,
  collectionPointFeeOverrideEnabled: false,
  collectionPointFeeOverrideCents: 0,
  minOrderAmount: 0,
  leadTimeValue: 30,
  leadTimeUnit: "minutes",
  revolutRevtag: "saveurscontinent",
  weroIdentifier: "wero@example.com",
  paymentMethods: { cash: true, card: false, revolut: true, wero: true },
  paymentInstructionsEn: "",
  paymentInstructionsFr: "",
  inAppAlerts: true,
  soundAlerts: true,
  timezone: "Europe/Paris",
};

/** Settings with standard delivery switched off (collection points remain the only delivery). */
const noStandardSettings: BusinessSettings = {
  ...baseSettings,
  serviceTypes: { ...baseSettings.serviceTypes, standardDelivery: false },
};

const cartItems = [
  {
    productId: "11111111-1111-4111-8111-111111111199",
    name: DEMO_PRODUCT.pouletBraise.name,
    price: 1000,
    quantity: 2,
    maxStock: 5,
    imageUrl: null,
  },
];

// Thu 2026-11-26 10:00Z = 11:00 Europe/Paris (business open 09:00-19:00; relayA closed until 15:00)
const THU_11_00_PARIS = "2026-11-26T10:00:00Z";

const optionValues = (select: HTMLElement) =>
  within(select)
    .getAllByRole("option")
    .map((option) => (option as HTMLOptionElement).value)
    .filter(Boolean);

function fillCheckoutContact() {
  fireEvent.change(screen.getByTestId("checkout-name-input"), { target: { value: "Léa Martin" } });
  fireEvent.change(screen.getByTestId("checkout-phone-input"), {
    target: { value: "+33612345678" },
  });
}

describe("delivery-options helpers (#386, #417)", () => {
  it("resolves 0, single-method, and multi-method delivery options accurately", () => {
    expect(resolveDeliveryChoice(null, false, [])).toMatchObject({
      unavailable: true,
      requiresChoice: false,
      selectedMethod: null,
      selectedChoice: null,
      selectedRelay: null,
    });

    expect(resolveDeliveryChoice(null, true, [])).toMatchObject({
      unavailable: false,
      requiresChoice: false,
      selectedMethod: "standard",
      selectedChoice: STANDARD_DELIVERY_VALUE,
      selectedRelay: null,
    });

    expect(resolveDeliveryChoice(null, false, [relayA])).toMatchObject({
      unavailable: false,
      requiresChoice: false,
      selectedMethod: "collection_point",
      selectedChoice: RELAY_A_ID,
      selectedRelay: relayA,
      hasPaidOption: true,
    });

    // Standard off + 2+ relays -> collection_point method preselected, point still required
    expect(resolveDeliveryChoice(null, false, [relayA, relayB])).toMatchObject({
      unavailable: false,
      requiresChoice: true,
      selectedMethod: "collection_point",
      selectedChoice: null,
      selectedRelay: null,
    });

    // Both offered + unset -> requires choice
    expect(resolveDeliveryChoice(null, true, [relayA])).toMatchObject({
      unavailable: false,
      requiresChoice: true,
      selectedMethod: null,
      selectedChoice: null,
      selectedRelay: null,
    });

    // Both offered + collection_point sentinel with 1 point -> auto-selects sole point
    expect(resolveDeliveryChoice(COLLECTION_POINT_METHOD_VALUE, true, [relayA])).toMatchObject({
      requiresChoice: false,
      selectedMethod: "collection_point",
      selectedChoice: RELAY_A_ID,
      selectedRelay: relayA,
    });

    // Both offered + collection_point sentinel with 2 points -> method selected, point required
    expect(
      resolveDeliveryChoice(COLLECTION_POINT_METHOD_VALUE, true, [relayA, relayB]),
    ).toMatchObject({
      requiresChoice: true,
      selectedMethod: "collection_point",
      selectedChoice: null,
      selectedRelay: null,
    });

    expect(resolveDeliveryChoice(RELAY_A_ID, true, [relayA])).toMatchObject({
      requiresChoice: false,
      selectedMethod: "collection_point",
      selectedChoice: RELAY_A_ID,
      selectedRelay: relayA,
    });

    expect(isDeliveryChoiceValid("stale-id", true, [relayA])).toBe(false);
    expect(isDeliveryChoiceValid(STANDARD_DELIVERY_VALUE, false, [relayA])).toBe(false);
    expect(isDeliveryChoiceValid(STANDARD_DELIVERY_VALUE, true, [relayA])).toBe(true);
    expect(isDeliveryChoiceValid(COLLECTION_POINT_METHOD_VALUE, true, [])).toBe(false);
    expect(isDeliveryChoiceValid(COLLECTION_POINT_METHOD_VALUE, true, [relayA])).toBe(true);
  });

  it("formats collection point fees in EN and FR", () => {
    expect(formatCollectionPointFee(0, "en", enDict.collectionPointFeeFree)).toBe("Free");
    expect(formatCollectionPointFee(150, "en", enDict.collectionPointFeeFree)).toBe("€1.50");
    expect(formatCollectionPointFee(0, "fr", frDict.collectionPointFeeFree)).toBe("Gratuit");
    expect(formatCollectionPointFee(150, "fr", frDict.collectionPointFeeFree)).toMatch(/^1,50\s€$/);
  });

  it("computes storefront pricing cleanly and returns ok: false on invalid inputs without fallback totals", () => {
    // Pickup is store pickup only: no delivery or collection point fee applies.
    expect(
      storefrontPricing({
        items: cartItems,
        serviceType: "pickup",
        deliveryFee: 250,
        collectionPointFee: 150,
      }),
    ).toEqual({ ok: true, subtotal: 2000, deliveryFee: 0, collectionPointFee: 0, total: 2000 });

    expect(
      storefrontPricing({
        items: cartItems,
        serviceType: "delivery",
        deliveryMethod: "standard",
        deliveryFee: 250,
        collectionPointFee: 150,
      }),
    ).toEqual({ ok: true, subtotal: 2000, deliveryFee: 250, collectionPointFee: 0, total: 2250 });

    expect(
      storefrontPricing({
        items: cartItems,
        serviceType: "delivery",
        deliveryMethod: "collection_point",
        deliveryFee: 250,
        collectionPointFee: 150,
      }),
    ).toEqual({ ok: true, subtotal: 2000, deliveryFee: 0, collectionPointFee: 150, total: 2150 });

    expect(
      storefrontPricing({
        items: [{ ...cartItems[0], price: -10 }],
        serviceType: "pickup",
      }),
    ).toMatchObject({ ok: false });

    expect(
      storefrontPricing({
        items: [{ ...cartItems[0], quantity: 1.5 }],
        serviceType: "pickup",
      }),
    ).toMatchObject({ ok: false });

    expect(
      storefrontPricing({
        items: cartItems,
        serviceType: "delivery",
        deliveryMethod: "standard",
        deliveryFee: -50,
      }),
    ).toEqual({ ok: false, reason: "INVALID_DELIVERY_FEE" });

    expect(
      storefrontPricing({
        items: cartItems,
        serviceType: "delivery",
        deliveryMethod: "collection_point",
        collectionPointFee: Number.NaN,
      }),
    ).toEqual({ ok: false, reason: "INVALID_COLLECTION_POINT_FEE" });
  });
});

describe("CollectionPointPicker component (#386, #417)", () => {
  it("renders a single standard delivery method preselected in the Delivery method radiogroup", () => {
    render(
      <CollectionPointPicker
        standardDeliveryEnabled={true}
        collectionPoints={[]}
        standardDeliveryFeeCents={250}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        selectedMethod="standard"
        selectedChoice={STANDARD_DELIVERY_VALUE}
        onSelect={vi.fn()}
        locale="en"
        dict={enDict}
      />,
    );

    const methodGroup = screen.getByRole("radiogroup", { name: enDict.deliveryMethodTitle });
    expect(methodGroup).toBeDefined();
    const standardRadio = screen.getByTestId("delivery-method-radio-standard") as HTMLInputElement;
    expect(standardRadio.checked).toBe(true);
    expect(screen.getByTestId("delivery-method-fee-standard").textContent).toBe("€2.50");
    expect(screen.queryByTestId("delivery-method-option-collection-point")).toBeNull();
    expect(screen.queryByTestId("collection-point-picker-points-group")).toBeNull();
  });

  it("scopes the unavailable notice testid from the picker data-testid", () => {
    const { rerender } = render(
      <CollectionPointPicker
        standardDeliveryEnabled={false}
        collectionPoints={[]}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        selectedMethod={null}
        selectedChoice={null}
        onSelect={vi.fn()}
        locale="en"
        dict={enDict}
      />,
    );
    expect(screen.getByTestId("collection-point-picker-unavailable")).toBeDefined();

    rerender(
      <CollectionPointPicker
        standardDeliveryEnabled={false}
        collectionPoints={[]}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        selectedMethod={null}
        selectedChoice={null}
        onSelect={vi.fn()}
        locale="en"
        dict={enDict}
        data-testid="custom-picker"
      />,
    );
    expect(screen.getByTestId("custom-picker-unavailable")).toBeDefined();
  });

  it("hides standard delivery when off, preselects sole relay, and expands 7-day hours with overnight (+1)", () => {
    const overnightRelay: StorefrontCollectionPoint = {
      ...relayA,
      weeklyHours: {
        ...relayAWeeklyHours,
        fri: [{ open: "19:00", close: "02:00" }],
      },
    };
    render(
      <CollectionPointPicker
        standardDeliveryEnabled={false}
        collectionPoints={[overnightRelay]}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        timeZone="Europe/Paris"
        now={new Date("2026-11-27T11:00:00Z")} // Fri
        selectedMethod="collection_point"
        selectedChoice={RELAY_A_ID}
        onSelect={vi.fn()}
        locale="en"
        dict={enDict}
      />,
    );

    expect(screen.queryByTestId("delivery-method-option-standard")).toBeNull();
    expect(
      (screen.getByTestId("delivery-method-radio-collection-point") as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`) as HTMLInputElement).checked,
    ).toBe(true);

    const card = screen.getByTestId(`collection-point-option-${RELAY_A_ID}`);
    expect(card.textContent).toContain("Gare RER B");
    expect(card.textContent).toContain("Outside North exit");
    expect(card.textContent).toContain("Place de la gare, 93210");
    expect(screen.getByTestId(`collection-point-fee-${RELAY_A_ID}`).textContent).toBe("€1.50");

    // Collapsed by default -> click "See opening hours" expands all 7 days, today highlighted, (+1)
    const toggle = screen.getByTestId(`collection-point-hours-${RELAY_A_ID}-toggle`);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    const list = screen.getByTestId(`collection-point-hours-${RELAY_A_ID}-list`);
    expect(list.querySelectorAll("li")).toHaveLength(7);
    // Mon is masked because business is closed on Monday
    expect(
      screen.getByTestId(`collection-point-hours-${RELAY_A_ID}-row-mon`).textContent,
    ).toContain("Closed");
    const friRow = screen.getByTestId(`collection-point-hours-${RELAY_A_ID}-row-fri`);
    expect(friRow.getAttribute("data-today")).toBe("true");
    expect(friRow.textContent).toContain("Today");
    expect(friRow.textContent).toContain("19:00–02:00 (+1)");
  });

  it("shows fee summary ('from Free' / 'dès Gratuit') on Collection point method and translates to French", () => {
    render(
      <CollectionPointPicker
        standardDeliveryEnabled={true}
        collectionPoints={[relayA, relayB]}
        standardDeliveryFeeCents={0}
        businessSchedule={{ weekly: null, exceptions: [] }}
        selectedMethod="collection_point"
        selectedChoice={null}
        onSelect={vi.fn()}
        locale="fr"
        dict={frDict}
      />,
    );

    expect(screen.getByTestId("delivery-method-fee-standard").textContent).toBe("Gratuit");
    expect(screen.getByTestId("delivery-method-fee-collection-point").textContent).toBe(
      "dès Gratuit",
    );
    expect(screen.getByTestId(`collection-point-fee-${RELAY_A_ID}`).textContent).toMatch(
      /^1,50\s€$/,
    );
    expect(screen.getByTestId(`collection-point-fee-${RELAY_B_ID}`).textContent).toBe("Gratuit");
    expect(screen.getByTestId(`collection-point-hours-${RELAY_B_ID}`).textContent).toBe(
      frDict.collectionPointSameAsShopHours,
    );
    expect(screen.getByTestId("delivery-method-option-standard").className).toContain("min-h-11");
  });

  it("collapses collection points past 3 behind Show all and auto-expands when the 4th point is selected", () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <CollectionPointPicker
        standardDeliveryEnabled={true}
        collectionPoints={[relayA, relayB, relayC, relayD]}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        selectedMethod="collection_point"
        selectedChoice={null}
        onSelect={onSelect}
        locale="en"
        dict={enDict}
      />,
    );

    const pointsGroup = screen.getByTestId("collection-point-picker-points-group");
    expect(within(pointsGroup).getAllByRole("radio")).toHaveLength(3);
    expect(screen.queryByTestId(`collection-point-option-${RELAY_D_ID}`)).toBeNull();
    const toggle = screen.getByTestId("collection-points-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("Show all (4)");
    expect(toggle.className).toContain("min-h-9");

    fireEvent.click(toggle);
    expect(within(pointsGroup).getAllByRole("radio")).toHaveLength(4);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toContain("Show fewer");

    fireEvent.click(toggle);
    expect(within(pointsGroup).getAllByRole("radio")).toHaveLength(3);

    // Fresh render with the 4th point preselected auto-expands so it is visible.
    rerender(
      <CollectionPointPicker
        key="preselected-4th"
        standardDeliveryEnabled={true}
        collectionPoints={[relayA, relayB, relayC, relayD]}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        selectedMethod="collection_point"
        selectedChoice={RELAY_D_ID}
        onSelect={onSelect}
        locale="en"
        dict={enDict}
      />,
    );
    expect(
      within(screen.getByTestId("collection-point-picker-points-group")).getAllByRole("radio"),
    ).toHaveLength(4);
    expect(
      (screen.getByTestId(`collection-point-radio-${RELAY_D_ID}`) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("renders min-w-0, wrap-anywhere on long text, links inline error via aria-describedby, and passes axe-core", async () => {
    const { container } = render(
      <main>
        <h1>Checkout</h1>
        <CollectionPointPicker
          standardDeliveryEnabled={true}
          collectionPoints={[relayA, relayB, relayC, relayD]}
          businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
          selectedMethod="collection_point"
          selectedChoice={null}
          onSelect={vi.fn()}
          locale="en"
          dict={enDict}
          showRequiredPrompt
          error={enDict.orderErrorCollectionPointInvalid}
        />
      </main>,
    );

    const picker = screen.getByTestId("collection-point-picker");
    expect(picker.className).toContain("min-w-0");
    const alert = within(picker).getByTestId("collection-point-picker-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe(enDict.orderErrorCollectionPointInvalid);
    expect(picker.getAttribute("aria-describedby")).toBe(alert.id);

    const firstRadio = screen.getByTestId("delivery-method-radio-standard");
    expect(firstRadio.getAttribute("aria-describedby")).toBe(alert.id);
    expect(screen.getByTestId(`collection-point-option-${RELAY_A_ID}`).innerHTML).toContain(
      "wrap-anywhere",
    );

    const results = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("passes axe-core WCAG 2.2 AA checks in single-method mode with error", async () => {
    const { container } = render(
      <main>
        <h1>Checkout</h1>
        <CollectionPointPicker
          standardDeliveryEnabled={true}
          collectionPoints={[]}
          businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
          selectedMethod="standard"
          selectedChoice={STANDARD_DELIVERY_VALUE}
          onSelect={vi.fn()}
          locale="en"
          dict={enDict}
          error={enDict.orderErrorServiceDisabled}
        />
      </main>,
    );

    const picker = screen.getByTestId("collection-point-picker");
    const alert = within(picker).getByTestId("collection-point-picker-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(picker.getAttribute("aria-describedby")).toBe(alert.id);

    const results = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});

describe("CollectionPointPicker proximity search (#388)", () => {
  const fetchMock = vi.fn<typeof fetch>();

  const geoFar: StorefrontCollectionPoint = {
    ...relayA,
    lat: 48.888,
    lng: 2.3522,
    sortOrder: 0,
  };
  const geoNone: StorefrontCollectionPoint = {
    ...relayB,
    lat: null,
    lng: null,
    sortOrder: 1,
  };
  const geoMid: StorefrontCollectionPoint = {
    ...relayC,
    lat: 48.8674,
    lng: 2.3522,
    sortOrder: 2,
  };
  const geoNear: StorefrontCollectionPoint = {
    ...relayD,
    lat: 48.86424,
    lng: 2.3522,
    sortOrder: 3,
  };

  const originSuggestion = {
    label: "Place de l'Hôtel de Ville 75004 Paris",
    postcode: "75004",
    city: "Paris",
    lat: 48.8566,
    lng: 2.3522,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    resetCartStore();
    resetGuestContactCache();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetCartStore();
    resetGuestContactCache();
    localStorage.clear();
  });

  it("hides the search field when all collection points lack coordinates", () => {
    render(
      <CollectionPointPicker
        standardDeliveryEnabled={true}
        collectionPoints={[
          { ...relayA, lat: null, lng: null },
          { ...relayB, lat: null, lng: null },
        ]}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        selectedMethod="collection_point"
        selectedChoice={null}
        onSelect={vi.fn()}
        locale="en"
        dict={enDict}
      />,
    );

    expect(screen.queryByTestId("collection-point-nearest-search")).toBeNull();
    expect(screen.queryByTestId("collection-point-nearest-input")).toBeNull();
    const radios = within(screen.getByTestId("collection-point-picker-points-group")).getAllByRole(
      "radio",
    );
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual([RELAY_A_ID, RELAY_B_ID]);
  });

  it("sorts nearest first after picking a suggestion, formats distances in EN/FR, announces politely, and clears back to sortOrder", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ suggestions: [originSuggestion] }), { status: 200 }),
    );

    const { rerender, container } = render(
      <main>
        <h1>Checkout</h1>
        <CollectionPointPicker
          standardDeliveryEnabled={true}
          collectionPoints={[geoFar, geoNone, geoMid, geoNear]}
          businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
          selectedMethod="collection_point"
          selectedChoice={null}
          onSelect={vi.fn()}
          locale="en"
          dict={enDict}
        />
      </main>,
    );

    // Default order is manager sortOrder (first 3: geoFar, geoNone, geoMid), no distances, empty status.
    const pointsGroup = screen.getByTestId("collection-point-picker-points-group");
    expect(
      within(pointsGroup)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).value),
    ).toEqual([RELAY_A_ID, RELAY_B_ID, RELAY_C_ID]);
    expect(screen.queryByTestId(`collection-point-distance-${RELAY_A_ID}`)).toBeNull();
    expect(screen.getByTestId("collection-point-sort-status").textContent).toBe("");
    expect(screen.queryByTestId("collection-point-nearest-clear")).toBeNull();

    // Labelled combobox input
    const input = screen.getByLabelText(enDict.collectionPointFindNearestLabel);
    expect(input.getAttribute("data-testid")).toBe("collection-point-nearest-input");

    fireEvent.change(input, { target: { value: "Hotel de Ville" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const option = screen.getByTestId("address-suggestion-option-0");
    fireEvent.click(option);

    // Nearest first: geoNear (850 m), geoMid (1.2 km), geoFar (3.5 km); geoNone goes last (past collapsed limit 3).
    expect(
      within(pointsGroup)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).value),
    ).toEqual([RELAY_D_ID, RELAY_C_ID, RELAY_A_ID]);
    expect(screen.getByTestId(`collection-point-distance-${RELAY_D_ID}`).textContent).toBe("850 m");
    expect(screen.getByTestId(`collection-point-distance-${RELAY_C_ID}`).textContent).toBe(
      "1.2 km",
    );
    expect(screen.getByTestId("collection-point-sort-status").textContent).toBe(
      "Collection points sorted by distance. Nearest: Métro Nation (850 m).",
    );

    // Expand all to verify point without coordinates sits last with no distance badge
    fireEvent.click(screen.getByTestId("collection-points-toggle"));
    expect(
      within(pointsGroup)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).value),
    ).toEqual([RELAY_D_ID, RELAY_C_ID, RELAY_A_ID, RELAY_B_ID]);
    expect(screen.queryByTestId(`collection-point-distance-${RELAY_B_ID}`)).toBeNull();

    // Switch to French locale: localized decimal comma ("1,2 km" with non-breaking space)
    rerender(
      <main>
        <h1>Checkout</h1>
        <CollectionPointPicker
          standardDeliveryEnabled={true}
          collectionPoints={[geoFar, geoNone, geoMid, geoNear]}
          businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
          selectedMethod="collection_point"
          selectedChoice={null}
          onSelect={vi.fn()}
          locale="fr"
          dict={frDict}
        />
      </main>,
    );
    expect(screen.getByTestId(`collection-point-distance-${RELAY_C_ID}`).textContent).toMatch(
      /^1,2[\u00a0\u202f]km$/,
    );

    // Clear button meets >= 36px target and restores default order + announcement
    const clearBtn = screen.getByTestId("collection-point-nearest-clear");
    expect(clearBtn.className).toContain("min-h-11");
    expect(clearBtn.className).toContain("min-w-11");

    vi.useRealTimers();
    const axeResults = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(axeResults.violations).toEqual([]);

    fireEvent.click(clearBtn);
    expect((input as HTMLInputElement).value).toBe("");
    expect(screen.queryByTestId("collection-point-nearest-clear")).toBeNull();
    expect(
      within(pointsGroup)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).value),
    ).toEqual([RELAY_A_ID, RELAY_B_ID, RELAY_C_ID, RELAY_D_ID]);
    expect(screen.queryByTestId(`collection-point-distance-${RELAY_D_ID}`)).toBeNull();
    expect(screen.getByTestId("collection-point-sort-status").textContent).toBe(
      frDict.collectionPointOrderRestoredAnnouncement,
    );
  });

  it("clears the origin and restores default order while keeping typed text when editing after a selection", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ suggestions: [originSuggestion] }), { status: 200 }),
    );

    render(
      <CollectionPointPicker
        standardDeliveryEnabled={true}
        collectionPoints={[geoFar, geoNone, geoMid, geoNear]}
        businessSchedule={{ weekly: businessWeeklyHours, exceptions: [] }}
        selectedMethod="collection_point"
        selectedChoice={null}
        onSelect={vi.fn()}
        locale="en"
        dict={enDict}
      />,
    );

    const input = screen.getByTestId("collection-point-nearest-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Hotel de Ville" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    fireEvent.click(screen.getByTestId("address-suggestion-option-0"));

    const pointsGroup = screen.getByTestId("collection-point-picker-points-group");
    expect(
      within(pointsGroup)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).value),
    ).toEqual([RELAY_D_ID, RELAY_C_ID, RELAY_A_ID]);
    expect(screen.getByTestId(`collection-point-distance-${RELAY_D_ID}`)).toBeDefined();

    // Edit text so it no longer matches the picked suggestion label
    fireEvent.change(input, { target: { value: "Place de l'Hôtel de Ville" } });

    expect(input.value).toBe("Place de l'Hôtel de Ville");
    expect(
      within(pointsGroup)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).value),
    ).toEqual([RELAY_A_ID, RELAY_B_ID, RELAY_C_ID]);
    expect(screen.queryByTestId(`collection-point-distance-${RELAY_D_ID}`)).toBeNull();
    expect(screen.getByTestId("collection-point-sort-status").textContent).toBe(
      enDict.collectionPointOrderRestoredAnnouncement,
    );
  });

  it("does not persist the proximity search text in localStorage or checkout draft", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ suggestions: [originSuggestion] }), { status: 200 }),
    );

    render(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <CheckoutView
            business={business}
            settings={baseSettings}
            standardDeliveryEnabled={true}
            collectionPoints={[geoFar, geoNear]}
            locale="en"
            dict={enDict}
            isOpen
            isAcceptingOrders
            nowIso={THU_11_00_PARIS}
          />
        </CartProvider>
      </ToastProvider>,
    );

    fireEvent.click(screen.getByTestId("delivery-method-radio-collection-point"));
    const input = screen.getByTestId("collection-point-nearest-input");
    fireEvent.change(input, { target: { value: "Private Home Street" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    fireEvent.click(screen.getByTestId("address-suggestion-option-0"));

    // Select the sorted nearest relay and verify no typed/selected proximity text is stored anywhere
    fireEvent.click(screen.getByTestId(`collection-point-radio-${RELAY_D_ID}`));
    const storageDump = Object.keys(localStorage)
      .map((k) => localStorage.getItem(k) ?? "")
      .join(" ");
    expect(storageDump).not.toContain("Private Home Street");
    expect(storageDump).not.toContain("Hôtel de Ville");
    expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBe(RELAY_D_ID);
  });
});

describe("Storefront collection point integration (#386, #417)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(THU_11_00_PARIS));
    resetCartStore();
    resetGuestContactCache();
    localStorage.clear();
    mockPush.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetCartStore();
    resetGuestContactCache();
    localStorage.clear();
  });

  it("removes the pre-#415 pickup location key and does not reuse it", () => {
    localStorage.setItem(LEGACY_PICKUP_LOCATION_STORAGE_KEY, RELAY_A_ID);
    render(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <CheckoutView
            business={business}
            settings={baseSettings}
            standardDeliveryEnabled={true}
            collectionPoints={[relayA, relayB]}
            locale="en"
            dict={enDict}
            isOpen
            isAcceptingOrders
            nowIso={THU_11_00_PARIS}
          />
        </CartProvider>
      </ToastProvider>,
    );
    expect(localStorage.getItem(LEGACY_PICKUP_LOCATION_STORAGE_KEY)).toBeNull();
    expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("persists delivery method + collection point across returning to checkout and updates CartView total", () => {
    const { unmount } = render(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <CheckoutView
            business={business}
            settings={baseSettings}
            standardDeliveryEnabled={true}
            collectionPoints={[relayA, relayB]}
            locale="en"
            dict={enDict}
            isOpen
            isAcceptingOrders
            nowIso={THU_11_00_PARIS}
          />
        </CartProvider>
      </ToastProvider>,
    );

    // Choose Collection point method -> reveals points radiogroup -> pick Relay A (€1.50)
    fireEvent.click(screen.getByTestId("delivery-method-radio-collection-point"));
    fireEvent.click(screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`));
    expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBe(RELAY_A_ID);

    unmount();

    // CartView reflects persisted relay choice and includes €1.50 in total (2000 + 150 = €21.50)
    const { unmount: unmountCart } = render(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <CartView
            locale="en"
            dict={enDict}
            settings={baseSettings}
            standardDeliveryEnabled={true}
            collectionPoints={[relayA, relayB]}
          />
        </CartProvider>
      </ToastProvider>,
    );

    expect(screen.getByTestId("cart-subtotal-value").textContent).toBe("€18.00");
    expect(screen.getByTestId("cart-tax-value").textContent).toBe("€2.00");
    expect(screen.getByText(enDict.cartIncludedVat)).toBeDefined();
    expect(screen.getByTestId("cart-fee-row").textContent).toContain("Gare RER B");
    expect(screen.getByTestId("cart-fee-value").textContent).toBe("€1.50");
    expect(screen.getByTestId("cart-order-total").textContent).toBe("€21.50");
    expect(screen.getByTestId("proceed-checkout-button").textContent).toContain("€21.50");

    unmountCart();

    // Returning to Checkout keeps Collection point + Relay A selected
    render(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <CheckoutView
            business={business}
            settings={baseSettings}
            standardDeliveryEnabled={true}
            collectionPoints={[relayA, relayB]}
            locale="en"
            dict={enDict}
            isOpen
            isAcceptingOrders
            nowIso={THU_11_00_PARIS}
          />
        </CartProvider>
      </ToastProvider>,
    );

    expect(
      (screen.getByTestId("delivery-method-radio-collection-point") as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("requires a delivery choice before Place order when both methods exist and updates order summary fee line", () => {
    render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[relayA, relayB]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );

    const submitBtn = screen.getByTestId("place-order-button") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    const reason = screen.getByTestId("checkout-blocked-reason");
    expect(reason.textContent).toBe(enDict.orderErrorCollectionPointRequired);
    expect(submitBtn.getAttribute("aria-describedby")).toBe(
      screen.getByTestId("checkout-blocked-reason-region").id,
    );
    expect(screen.getByTestId("checkout-fee-value").textContent).toBe(
      enDict.collectionPointFeePending,
    );

    // Choose Collection point method -> pick paid Relay A -> Place order enabled, Collection point fee €1.50
    fireEvent.click(screen.getByTestId("delivery-method-radio-collection-point"));
    expect(submitBtn.disabled).toBe(true);
    expect(screen.getByTestId("checkout-fee-row").textContent).toContain(
      enDict.collectionPointFeeLabel,
    );

    fireEvent.click(screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`));
    expect(submitBtn.disabled).toBe(false);
    expect(screen.queryByTestId("checkout-blocked-reason")).toBeNull();
    expect(screen.getByTestId("checkout-fee-row").textContent).toContain(
      enDict.collectionPointFeeLabel,
    );
    expect(screen.getByTestId("checkout-fee-value").textContent).toBe("€1.50");
    expect(screen.getByTestId("checkout-order-total").textContent).toBe("€21.50");
    expect(submitBtn.textContent).toContain("€21.50");

    // Pick standard delivery -> Delivery fee €2.50, total €22.50, address shown
    fireEvent.click(screen.getByTestId("delivery-method-radio-standard"));
    expect(screen.getByTestId("checkout-fee-row").textContent).toContain(enDict.deliveryFee);
    expect(screen.getByTestId("checkout-fee-value").textContent).toBe("€2.50");
    expect(screen.getByTestId("checkout-order-total").textContent).toBe("€22.50");
    expect(screen.getByTestId("delivery-address-container")).toBeDefined();
    expect(submitBtn.textContent).toContain("€22.50");

    // Switch to store pickup -> no fee, total €20.00
    fireEvent.click(screen.getByTestId("service-pickup-button"));
    expect(screen.getByTestId("checkout-fee-value").textContent).toBe("Free");
    expect(screen.getByTestId("checkout-order-total").textContent).toBe("€20.00");
  });

  it("hides the standard delivery row when it is off and drops delivery entirely when no option exists", () => {
    const { rerender } = render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={noStandardSettings}
          standardDeliveryEnabled={false}
          collectionPoints={[relayA, relayB]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );

    expect(screen.queryByTestId("delivery-method-option-standard")).toBeNull();
    expect(
      (screen.getByTestId("delivery-method-radio-collection-point") as HTMLInputElement).checked,
    ).toBe(true);
    expect(screen.getByTestId(`collection-point-option-${RELAY_A_ID}`)).toBeDefined();
    expect(screen.getByTestId(`collection-point-option-${RELAY_B_ID}`)).toBeDefined();

    rerender(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={noStandardSettings}
          standardDeliveryEnabled={false}
          collectionPoints={[]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );

    // No delivery option left: the toggle falls back to store pickup and no picker is shown.
    expect(screen.queryByTestId("service-delivery-button")).toBeNull();
    expect(screen.queryByTestId("checkout-collection-point-picker")).toBeNull();
    expect(screen.queryByTestId("checkout-collection-point-picker-unavailable")).toBeNull();
    expect(screen.getByTestId("checkout-pickup-shop")).toBeDefined();
    expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(false);
  });

  it("never offers an empty Collection point option on the storefront header when service is on with 0 active points or off (#416)", () => {
    const { rerender } = render(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <ServiceToggleHeader
            isAcceptingOrders
            isOpen
            businessAddress={business.address}
            standardDeliveryEnabled={false}
            collectionPoints={[]}
            settings={noStandardSettings}
            locale="en"
            dict={enDict}
          />
        </CartProvider>
      </ToastProvider>,
    );

    // Collection points ON + 0 active points + Standard delivery OFF -> falls back to Pickup; Delivery unavailable
    expect(screen.getByTestId("service-mode-pickup").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("service-mode-delivery").getAttribute("aria-disabled")).toBe("true");

    // Collection points OFF + active points passed -> still ignored; Delivery unavailable
    rerender(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <ServiceToggleHeader
            isAcceptingOrders
            isOpen
            businessAddress={business.address}
            standardDeliveryEnabled={false}
            collectionPoints={[relayA]}
            settings={{
              ...noStandardSettings,
              serviceTypes: { ...noStandardSettings.serviceTypes, collectionPoint: false },
            }}
            locale="en"
            dict={enDict}
          />
        </CartProvider>
      </ToastProvider>,
    );

    // Collection points unset (settings=null) + active points passed -> treated as OFF consistently
    rerender(
      <ToastProvider>
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <ServiceToggleHeader
            isAcceptingOrders
            isOpen
            businessAddress={business.address}
            standardDeliveryEnabled={false}
            collectionPoints={[relayA]}
            settings={null}
            locale="en"
            dict={enDict}
          />
        </CartProvider>
      </ToastProvider>,
    );

    expect(screen.getByTestId("service-mode-pickup").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("service-mode-delivery").getAttribute("aria-disabled")).toBe("true");
  });

  it("drives checkout dates, times, and ASAP open/closed notice from collectionPointScheduleFor when a relay is chosen", () => {
    render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[relayA]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );

    // Choose standard delivery (business schedule): open at 11:00 -> ASAP visible, no closed notice
    fireEvent.click(screen.getByTestId("delivery-method-radio-standard"));
    expect(screen.getByTestId("timing-asap-option")).toBeDefined();
    expect(screen.queryByTestId("checkout-closed-schedule-notice")).toBeNull();

    // Check Shop scheduled dates include Tue 2026-12-08 & special Mon 2026-11-30
    fireEvent.click(screen.getByTestId("timing-scheduled-option"));
    const shopDates = optionValues(screen.getByTestId("checkout-date-input"));
    expect(shopDates).toContain("2026-11-30"); // special business Monday
    expect(shopDates).toContain("2026-12-02"); // Wed open for shop
    expect(shopDates).not.toContain("2026-12-01"); // business holiday

    // Pick Wed 2026-12-02 (valid for shop, closed for Relay A)
    fireEvent.change(screen.getByTestId("checkout-date-input"), {
      target: { value: "2026-12-02" },
    });
    expect((screen.getByTestId("checkout-date-input") as HTMLSelectElement).value).toBe(
      "2026-12-02",
    );

    // Switch to Collection point (sole relay Relay A is auto-selected; open Thu/Fri 15:00-18:00, closed at 11:00 Thu)
    fireEvent.click(screen.getByTestId("delivery-method-radio-collection-point"));

    // ASAP hidden, relay closed notice points to Today at 15:00
    expect(screen.queryByTestId("timing-asap-option")).toBeNull();
    const closedNotice = screen.getByTestId("checkout-closed-schedule-notice");
    expect(closedNotice.textContent).toContain("Today at 15:00");
    expect(closedNotice.textContent).toContain("collection point");

    // Previous shop-only date was cleared; only Relay A open dates (intersected with business closures) remain
    expect((screen.getByTestId("checkout-date-input") as HTMLSelectElement).value).toBe("");
    const relayDates = optionValues(screen.getByTestId("checkout-date-input"));
    expect(relayDates).toContain("2026-11-26"); // Thu afternoon
    expect(relayDates).toContain("2026-11-27"); // Fri afternoon
    expect(relayDates).toContain("2026-11-28"); // Sat morning
    expect(relayDates).not.toContain("2026-11-30"); // Mon closed for business (special hours don't apply to relay)
    expect(relayDates).not.toContain("2026-12-01"); // Holiday closure applies to relay
    expect(relayDates).not.toContain("2026-12-02"); // Wed closed for relay

    // Thu slots start at 15:00 and end at 17:45
    fireEvent.change(screen.getByTestId("checkout-date-input"), {
      target: { value: "2026-11-26" },
    });
    const thuTimes = optionValues(screen.getByTestId("checkout-time-input"));
    expect(thuTimes[0]).toBe("15:00");
    expect(thuTimes[thuTimes.length - 1]).toBe("17:45");
    expect(thuTimes).not.toContain("11:30");

    // Switching to store pickup restores the business schedule (ASAP back, Wed back)
    fireEvent.click(screen.getByTestId("service-pickup-button"));
    expect(screen.getByTestId("timing-asap-option")).toBeDefined();
    expect(screen.queryByTestId("checkout-closed-schedule-notice")).toBeNull();
  });

  it("clears the persisted pickup choice when the location disappears from the catalog", () => {
    const { rerender } = render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[relayA, relayB]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );

    fireEvent.click(screen.getByTestId("delivery-method-radio-collection-point"));
    fireEvent.click(screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`));
    expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBe(RELAY_A_ID);
    expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(false);

    // Relay A disappears from catalog (leaving Shop + Relay B)
    rerender(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[relayB]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );

    expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBeNull();
    expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("checkout-blocked-reason").textContent).toBe(
      enDict.orderErrorCollectionPointRequired,
    );
  });

  it("clears a persisted standard delivery choice when it turns off and sends no collection point for store pickup", async () => {
    const actionSpy = vi
      .spyOn(await import("../storefront-actions"), "placeOrderAction")
      .mockResolvedValue({
        ok: true,
        data: {
          orderId: "order-delivery-1",
          orderNumber: 79,
          trackingToken: "tok-79",
          status: "NEW",
          totalAmount: 2250,
        },
      });

    localStorage.setItem(COLLECTION_POINT_STORAGE_KEY, STANDARD_DELIVERY_VALUE);

    render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={noStandardSettings}
          standardDeliveryEnabled={false}
          collectionPoints={[relayA, relayB]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
          redirectDelayMs={50}
        />
      </CartProvider>,
    );

    // Persisted "standard" is invalid when standard delivery is disabled -> cleared and Place order disabled
    expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBeNull();
    expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(true);

    // Pick Relay A, then switch to store pickup -> pickup must send no delivery method or point
    fireEvent.click(screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`));
    expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBe(RELAY_A_ID);

    fireEvent.click(screen.getByTestId("service-pickup-button"));
    fillCheckoutContact();
    fireEvent.submit(screen.getByTestId("checkout-form"));
    await waitFor(() => expect(actionSpy).toHaveBeenCalledTimes(1));
    const deliveryPayload = actionSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(deliveryPayload.serviceType).toBe("pickup");
    expect(deliveryPayload.deliveryMethod).toBeNull();
    expect(deliveryPayload.collectionPointId).toBeNull();
  });

  it("sends explicit collectionPointId (including lone relay) and keeps the same input on retry", async () => {
    const actionSpy = vi
      .spyOn(await import("../storefront-actions"), "placeOrderAction")
      .mockResolvedValueOnce({
        ok: false,
        code: "INTERNAL",
        message: "transient network error",
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          orderId: "order-relay-1",
          orderNumber: 77,
          trackingToken: "tok-77",
          status: "NEW",
          totalAmount: 2150,
        },
      });

    // Lone relay (standard delivery off): preselected read-only, must still send its id explicitly!
    render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={noStandardSettings}
          standardDeliveryEnabled={false}
          collectionPoints={[{ ...relayA, weeklyHours: null }]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
          redirectDelayMs={50}
        />
      </CartProvider>,
    );

    expect(
      (screen.getByTestId("delivery-method-radio-collection-point") as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`) as HTMLInputElement).checked,
    ).toBe(true);
    expect(screen.getByTestId("checkout-order-total").textContent).toBe("€21.50");

    fillCheckoutContact();
    fireEvent.submit(screen.getByTestId("checkout-form"));
    await screen.findByTestId("checkout-error-feedback");
    await waitFor(() =>
      expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(false),
    );

    // Retry the same order after transient failure -> identical idempotencyKey & collectionPointId
    fireEvent.submit(screen.getByTestId("checkout-form"));
    await waitFor(() => expect(actionSpy).toHaveBeenCalledTimes(2));

    const firstPayload = actionSpy.mock.calls[0][0] as Record<string, unknown>;
    const secondPayload = actionSpy.mock.calls[1][0] as Record<string, unknown>;
    expect(firstPayload.serviceType).toBe("delivery");
    expect(firstPayload.deliveryMethod).toBe("collection_point");
    expect(firstPayload.collectionPointId).toBe(RELAY_A_ID);
    expect(secondPayload.collectionPointId).toBe(RELAY_A_ID);
    expect(secondPayload.idempotencyKey).toBe(firstPayload.idempotencyKey);
    expect(secondPayload).toEqual(firstPayload);
  });

  it("sends collectionPointId: null and the address when standard delivery is explicitly chosen", async () => {
    const actionSpy = vi
      .spyOn(await import("../storefront-actions"), "placeOrderAction")
      .mockResolvedValue({
        ok: true,
        data: {
          orderId: "order-shop-1",
          orderNumber: 78,
          trackingToken: "tok-78",
          status: "NEW",
          totalAmount: 2000,
        },
      });

    render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[relayA]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
          redirectDelayMs={50}
        />
      </CartProvider>,
    );

    fireEvent.click(screen.getByTestId("delivery-method-radio-standard"));
    fillCheckoutContact();
    fireEvent.change(screen.getByTestId("checkout-address-input"), {
      target: { value: "10 Rue de la Paix, Paris" },
    });
    fireEvent.change(screen.getByTestId("checkout-postcode-input"), {
      target: { value: "75001" },
    });
    fireEvent.submit(screen.getByTestId("checkout-form"));
    await waitFor(() => expect(actionSpy).toHaveBeenCalledTimes(1));
    const standardPayload = actionSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(standardPayload.deliveryMethod).toBe("standard");
    expect(standardPayload.deliveryAddress).toBe("10 Rue de la Paix, Paris");
    expect(standardPayload.collectionPointId).toBeNull();
  });

  it.each([
    ["en", "COLLECTION_POINT_INVALID", enDict.orderErrorCollectionPointInvalid],
    ["en", "COLLECTION_POINT_REQUIRED", enDict.orderErrorCollectionPointRequired],
    ["fr", "COLLECTION_POINT_INVALID", frDict.orderErrorCollectionPointInvalid],
    ["fr", "COLLECTION_POINT_REQUIRED", frDict.orderErrorCollectionPointRequired],
  ] as const)(
    "displays localized %s inline server error for %s inside the picker without exposing raw server text",
    async (locale, reason, expectedMessage) => {
      vi.spyOn(await import("../storefront-actions"), "placeOrderAction").mockResolvedValue({
        ok: false,
        code: "CONFLICT",
        reason,
        message: "RAW_PG_DETAIL collection_points_pkey",
      });

      const localDict = getDictionary(locale).storefront;
      render(
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <CheckoutView
            business={business}
            settings={noStandardSettings}
            standardDeliveryEnabled={false}
            collectionPoints={[{ ...relayA, weeklyHours: null }]}
            locale={locale}
            dict={localDict}
            isOpen
            isAcceptingOrders
            nowIso={THU_11_00_PARIS}
            redirectDelayMs={50}
          />
        </CartProvider>,
      );

      fillCheckoutContact();
      fireEvent.submit(screen.getByTestId("checkout-form"));

      const picker = screen.getByTestId("checkout-collection-point-picker");
      const alert = await within(picker).findByTestId("checkout-collection-point-picker-error");
      expect(alert.getAttribute("role")).toBe("alert");
      expect(alert.textContent).toBe(expectedMessage);
      expect(alert.textContent).not.toContain("RAW_PG_DETAIL");
      expect(picker.getAttribute("aria-describedby")).toBe(alert.id);
      expect(screen.queryByTestId("checkout-error-feedback")).toBeNull();
      const firstPointRadio = screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`);
      await waitFor(() => expect(document.activeElement).toBe(firstPointRadio));
    },
  );

  it.each(["COLLECTION_POINT_INVALID", "COLLECTION_POINT_REQUIRED"] as const)(
    "keeps collection point method open, focuses the first point radio, and blocks re-sending a stale relay on %s",
    async (reason) => {
      vi.spyOn(await import("../storefront-actions"), "placeOrderAction").mockResolvedValue({
        ok: false,
        code: "CONFLICT",
        reason,
        message: "stale relay",
      });

      render(
        <CartProvider initialItems={cartItems} initialServiceMode="delivery">
          <CheckoutView
            business={business}
            settings={baseSettings}
            standardDeliveryEnabled={true}
            collectionPoints={[{ ...relayA, weeklyHours: null }, relayB]}
            locale="en"
            dict={enDict}
            isOpen
            isAcceptingOrders
            nowIso={THU_11_00_PARIS}
            redirectDelayMs={50}
          />
        </CartProvider>,
      );

      // Select Collection point method -> Relay A and submit
      fireEvent.click(screen.getByTestId("delivery-method-radio-collection-point"));
      fireEvent.click(screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`));
      expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBe(RELAY_A_ID);
      fillCheckoutContact();
      fireEvent.submit(screen.getByTestId("checkout-form"));

      const picker = screen.getByTestId("checkout-collection-point-picker");
      const alert = await within(picker).findByTestId("checkout-collection-point-picker-error");
      expect(alert.getAttribute("role")).toBe("alert");
      expect(picker.getAttribute("aria-describedby")).toBe(alert.id);
      expect(screen.queryByTestId("checkout-error-feedback")).toBeNull();

      // Method stays on collection_point with the points list open, stale point cleared
      expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).toBe(
        COLLECTION_POINT_METHOD_VALUE,
      );
      expect(screen.getByTestId("checkout-collection-point-picker-points-group")).toBeDefined();
      expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(true);

      // Focus moved to the first radio inside the points group
      const firstPointRadio = screen.getByTestId(`collection-point-radio-${RELAY_A_ID}`);
      await waitFor(() => expect(document.activeElement).toBe(firstPointRadio));

      // Picking another location clears the error and re-enables ordering
      fireEvent.click(screen.getByTestId(`collection-point-radio-${RELAY_B_ID}`));
      expect(screen.queryByTestId("checkout-collection-point-picker-error")).toBeNull();
      expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(false);
    },
  );

  it("does not auto-reselect a rejected sole collection point when standard delivery is also offered", async () => {
    vi.spyOn(await import("../storefront-actions"), "placeOrderAction").mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      reason: "COLLECTION_POINT_INVALID",
      message: "stale relay",
    });

    render(
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[{ ...relayA, weeklyHours: null }]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
          redirectDelayMs={50}
        />
      </CartProvider>,
    );

    fireEvent.click(screen.getByTestId("delivery-method-radio-collection-point"));
    fillCheckoutContact();
    fireEvent.submit(screen.getByTestId("checkout-form"));

    const picker = screen.getByTestId("checkout-collection-point-picker");
    await within(picker).findByTestId("checkout-collection-point-picker-error");
    await waitFor(() => expect(picker.contains(document.activeElement)).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(localStorage.getItem(COLLECTION_POINT_STORAGE_KEY)).not.toBe(RELAY_A_ID);
    expect((screen.getByTestId("place-order-button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("labels the service toggle with the store pickup and delivery fees in EN and FR", () => {
    const view = (locale: "en" | "fr", dict: typeof enDict) => (
      <CartProvider initialItems={cartItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[{ ...relayA, weeklyHours: null }]}
          locale={locale}
          dict={dict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>
    );
    const { rerender } = render(view("en", enDict));

    expect(screen.getByTestId("service-pickup-button").textContent).toContain(enDict.pickupFree);
    expect(screen.getByTestId("service-delivery-button").textContent).toContain("(€2.50)");

    rerender(view("fr", frDict));

    expect(screen.getByTestId("service-pickup-button").textContent).toContain(frDict.pickupFree);
    expect(screen.getByTestId("service-delivery-button").textContent).toMatch(/\(2,50\s€\)/);
  });

  it("shows a generic localized error for an invalid delivery method", async () => {
    vi.spyOn(await import("../storefront-actions"), "placeOrderAction").mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      reason: "INVALID_DELIVERY_METHOD",
      message: "RAW_PG_DETAIL",
    });
    render(
      <CartProvider initialItems={cartItems} initialServiceMode="pickup">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );
    fillCheckoutContact();
    fireEvent.submit(screen.getByTestId("checkout-form"));
    const feedback = await screen.findByTestId("checkout-error-feedback");
    expect(feedback.textContent).toContain(enDict.orderErrorInvalidDeliveryMethod);
    expect(feedback.textContent).not.toContain("RAW_PG_DETAIL");
  });

  it("blocks checkout with a visible reason and logs when storefront pricing fails", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const corruptedItems = [{ ...cartItems[0], price: -100 }];

    render(
      <CartProvider initialItems={corruptedItems} initialServiceMode="delivery">
        <CheckoutView
          business={business}
          settings={baseSettings}
          standardDeliveryEnabled={true}
          collectionPoints={[]}
          locale="en"
          dict={enDict}
          isOpen
          isAcceptingOrders
          nowIso={THU_11_00_PARIS}
        />
      </CartProvider>,
    );

    const alert = screen.getByTestId("checkout-pricing-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe(enDict.pricingUnavailableError);
    expect(screen.queryByTestId("checkout-order-total")).toBeNull();

    const submitBtn = screen.getByTestId("place-order-button") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    expect(submitBtn.textContent).toBe(enDict.placeOrder);
    expect(screen.getByTestId("checkout-blocked-reason").textContent).toBe(
      enDict.pricingUnavailableError,
    );

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain("storefront_pricing_failed");
    errorSpy.mockRestore();
  });
});
