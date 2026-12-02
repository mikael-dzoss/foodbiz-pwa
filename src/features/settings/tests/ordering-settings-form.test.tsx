import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { OrderingSettingsForm } from "../components/ordering-settings-form";
import { getDictionary, DEFAULT_LOCALE } from "@/domain/i18n";
import type { BusinessSettings } from "@/domain/business";
import * as actions from "../actions";
import { ManagerLocaleProvider } from "@/components/i18n";

const mockSettings: BusinessSettings = {
  businessId: "11111111-1111-4111-8111-111111111111",
  currency: "EUR",
  dateFormat: "DD/MM/YYYY",
  lowStockThreshold: 5,
  taxPercentage: 0,
  notifications: true,
  acceptingOrders: true,
  serviceTypes: {
    pickup: true,
    standardDelivery: true,
    collectionPoint: false,
    dineIn: true,
  },
  openingHours: "Mon-Sat 07:00-19:30",
  orderTimingAsap: true,
  orderTimingScheduled: true,
  orderTimingTimeOptional: true,
  deliveryFee: 350, // 3.50 EUR
  minOrderAmount: 1500, // 15.00 EUR
  collectionPointFeeOverrideEnabled: true,
  collectionPointFeeOverrideCents: 175,
  leadTimeValue: 1,
  leadTimeUnit: "business_days" as const,
  revolutRevtag: "saveurscontinent",
  weroIdentifier: "+33639980001",
  paymentMethods: {
    cash: true,
    card: false,
    revolut: true,
    wero: true,
  },
  paymentInstructionsEn: "Please present your order reference upon arrival.",
  paymentInstructionsFr: "Veuillez présenter votre référence de commande.",
  inAppAlerts: true,
  soundAlerts: true,
  timezone: "Europe/Paris",
};

const dict = getDictionary(DEFAULT_LOCALE).settings;

const mockShowToast = vi.fn();
const mockShowError = vi.fn();
vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return {
    ...actual,
    useToast: () => ({
      showToast: mockShowToast,
      showError: mockShowError,
    }),
  };
});

vi.mock("../actions", () => ({
  updateOrderingSettingsAction: vi.fn(async () => ({
    ok: true,
    data: mockSettings,
  })),
}));

afterEach(() => {
  vi.clearAllMocks();
});

async function waitForSaveCompleted(submitButton: HTMLElement) {
  await waitFor(
    () => {
      expect(mockShowToast).toHaveBeenCalledWith(dict.ordering.saveSuccess);
      expect((submitButton as HTMLButtonElement).disabled).toBe(false);
    },
    { timeout: 3000 },
  );
}

describe("OrderingSettingsForm component (M-63)", () => {
  it("renders form fields pre-populated with business settings", () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    expect(screen.getByTestId("ordering-settings-form")).toBeDefined();
    expect(screen.getByRole("heading", { name: dict.ordering.title, level: 1 })).toBeDefined();

    expect(screen.getByTestId("switch-accepting-orders")).toBeDefined();
    expect(screen.getByTestId("switch-service-pickup")).toBeDefined();
    expect(screen.getByTestId("switch-service-standard-delivery")).toBeDefined();
    expect(screen.getByTestId("switch-service-collection-point")).toBeDefined();
    expect(screen.getByTestId("switch-service-dinein")).toBeDefined();
    expect(screen.queryByTestId("input-lead-time-note-en")).toBeNull();
    expect(screen.queryByTestId("input-lead-time-note-fr")).toBeNull();

    expect((screen.getByTestId("input-opening-hours") as HTMLInputElement).value).toBe(
      "Mon-Sat 07:00-19:30",
    );
    expect((screen.getByTestId("input-delivery-fee") as HTMLInputElement).value).toBe("3.50");
    expect((screen.getByTestId("input-min-order") as HTMLInputElement).value).toBe("15.00");
    expect(screen.getByRole("switch", { name: "Shared collection points fee" })).toBeDefined();
    expect(
      (screen.getByTestId("input-collection-point-fee-override") as HTMLInputElement).value,
    ).toBe("1.75");
  });

  it("submits the shared collection point fee and preserves its amount when disabled (#429)", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    fireEvent.click(screen.getByTestId("switch-collection-point-fee-override"));
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    await waitForSaveCompleted(screen.getByTestId("save-ordering-button"));
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({
        collectionPointFeeOverrideEnabled: false,
        collectionPointFeeOverrideCents: 175,
      }),
    );
  });

  it("rejects a blank shared collection point fee without saving it as zero", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    fireEvent.change(screen.getByTestId("input-collection-point-fee-override"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    const feeError = await screen.findByRole("alert");
    expect(feeError.textContent).toContain("Enter a fee between 0 and");
    expect(actions.updateOrderingSettingsAction).not.toHaveBeenCalled();
  });

  it("hides the fee validation error when the override is disabled", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    fireEvent.change(screen.getByTestId("input-collection-point-fee-override"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByTestId("save-ordering-button"));
    expect(await screen.findByRole("alert")).toBeDefined();

    fireEvent.click(screen.getByTestId("switch-collection-point-fee-override"));

    expect(screen.queryByText(/Enter a fee between 0 and/)).toBeNull();
  });

  it("rejects a shared collection point fee above the server limit", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    const feeInput = screen.getByTestId("input-collection-point-fee-override");
    fireEvent.change(feeInput, {
      target: { value: "100.01" },
    });
    expect((feeInput as HTMLInputElement).value).toBe("100.01");
    expect(
      screen.getByTestId("switch-collection-point-fee-override").getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    const feeError = await screen.findByRole("alert");
    expect(feeError.textContent).toContain("Enter a fee between 0 and");
    expect(actions.updateOrderingSettingsAction).not.toHaveBeenCalled();
  });

  it("accepts an explicitly entered zero shared collection point fee", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    fireEvent.change(screen.getByTestId("input-collection-point-fee-override"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    await waitForSaveCompleted(screen.getByTestId("save-ordering-button"));
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({ collectionPointFeeOverrideCents: 0 }),
    );
  });

  it("preserves the saved fee when disabling the override with a blank draft", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    fireEvent.change(screen.getByTestId("input-collection-point-fee-override"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByTestId("switch-collection-point-fee-override"));
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    await waitForSaveCompleted(screen.getByTestId("save-ordering-button"));
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({ collectionPointFeeOverrideCents: 175 }),
    );
  });

  it("uses the last valid fee when disabling the override with an invalid draft", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    const feeInput = screen.getByTestId("input-collection-point-fee-override");
    fireEvent.change(feeInput, { target: { value: "2.50" } });
    fireEvent.change(feeInput, { target: { value: "100.01" } });
    fireEvent.click(screen.getByTestId("switch-collection-point-fee-override"));
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    await waitForSaveCompleted(screen.getByTestId("save-ordering-button"));
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({ collectionPointFeeOverrideCents: 250 }),
    );
  });

  it("localizes a server fee validation error for French managers", async () => {
    vi.mocked(actions.updateOrderingSettingsAction).mockResolvedValueOnce({
      ok: false,
      code: "VALIDATION",
      message: "Invalid input",
      fieldErrors: { collectionPointFeeOverrideCents: ["Too big"] },
    });

    render(
      <ManagerLocaleProvider locale="fr">
        <OrderingSettingsForm
          settings={mockSettings}
          dict={getDictionary("fr").settings}
          locale="fr"
        />
      </ManagerLocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    const feeError = await screen.findByRole("alert");
    expect(feeError.textContent).toContain("Saisissez des frais");
    expect(screen.queryByText("Too big")).toBeNull();
  });

  it("renders the Fulfilment section with Store pickup, Standard delivery, Collection points, and Dine-in rows (#416)", () => {
    render(
      <OrderingSettingsForm
        settings={mockSettings}
        shopAddress="52 Quai de la Rapée, 75012 Paris"
        activeCollectionPointCount={2}
        dict={dict}
      />,
    );

    expect(screen.getByRole("heading", { name: "Fulfilment", level: 2 })).toBeDefined();
    expect(screen.getByTestId("fulfilment-active-count").textContent).toBe("3 of 4 active");

    // Store pickup row shows the shop address
    const pickupRow = screen.getByTestId("fulfilment-row-pickup");
    expect(pickupRow.textContent).toContain("Store pickup");
    expect(screen.getByTestId("pickup-shop-address").textContent).toBe(
      "52 Quai de la Rapée, 75012 Paris",
    );

    // Standard delivery row contains fee + minimum order inputs and universal helper
    const deliveryRow = screen.getByTestId("fulfilment-row-standard-delivery");
    expect(deliveryRow.textContent).toContain("Standard delivery");
    expect(deliveryRow.contains(screen.getByTestId("input-delivery-fee"))).toBe(true);
    expect(deliveryRow.contains(screen.getByTestId("input-min-order"))).toBe(true);
    const minOrderHelper = screen.getByTestId("min-order-helper");
    expect(deliveryRow.contains(minOrderHelper)).toBe(true);
    expect(minOrderHelper.textContent).toBe("The minimum order applies to every order.");
    expect(screen.getByTestId("input-min-order").getAttribute("aria-describedby")).toContain(
      "min-order-helper",
    );

    // Collection points row shows active count and Manage link
    const cpRow = screen.getByTestId("fulfilment-row-collection-points");
    expect(cpRow.textContent).toContain("Collection points");
    expect(screen.getByTestId("collection-points-active-count").textContent).toBe("2 active");
    const manageLink = screen.getByTestId("link-collection-points");
    expect(manageLink.getAttribute("href")).toBe("/manage/settings/collection-points");
    expect(manageLink.textContent).toContain("Manage");

    // Dine-in row stays fourth
    expect(screen.getByTestId("fulfilment-row-dinein").textContent).toContain("Dine-in / Counter");

    // Every switch has an accessible name
    expect(screen.getByRole("switch", { name: dict.ordering.acceptingOrdersLabel })).toBeDefined();
    expect(screen.getByRole("switch", { name: "Store pickup" })).toBeDefined();
    expect(screen.getByRole("switch", { name: "Standard delivery" })).toBeDefined();
    expect(screen.getByRole("switch", { name: "Collection points" })).toBeDefined();
    expect(screen.getByRole("switch", { name: "Dine-in / Counter" })).toBeDefined();
  });

  it("shows a muted fallback under Store pickup when no shop address is configured (#416)", () => {
    render(<OrderingSettingsForm settings={mockSettings} shopAddress={null} dict={dict} />);
    expect(screen.getByTestId("pickup-shop-address").textContent).toBe(
      dict.ordering.pickupNoAddress,
    );
  });

  it("shows save-first copy when Collection points is toggled ON unsaved and shows the add link only when saved ON with 0 active points (#416)", async () => {
    const { rerender } = render(
      <OrderingSettingsForm settings={mockSettings} activeCollectionPointCount={0} dict={dict} />,
    );

    // Off with 0 active -> no warning
    expect(screen.queryByTestId("collection-points-empty-warning")).toBeNull();
    expect(screen.getByTestId("collection-points-active-count").textContent).toBe("0 active");

    // Turn ON (unsaved: saved settings.serviceTypes.collectionPoint is false) -> warning + save-first text, no add link
    fireEvent.click(screen.getByTestId("switch-service-collection-point"));
    const unsavedWarning = screen.getByTestId("collection-points-empty-warning");
    expect(unsavedWarning.getAttribute("role")).toBe("status");
    expect(unsavedWarning.textContent).toContain(dict.collectionPoints.emptyServiceWarning);
    expect(screen.getByTestId("collection-points-save-first-hint").textContent).toBe(
      dict.collectionPoints.saveBeforeAddingPoint,
    );
    expect(screen.queryByTestId("link-add-collection-point")).toBeNull();
    expect(screen.getByTestId("fulfilment-active-count").textContent).toBe("4 of 4 active");

    // Save with collectionPoint: true -> warning switches to the Add a collection point link
    vi.mocked(actions.updateOrderingSettingsAction).mockResolvedValueOnce({
      ok: true,
      data: {
        ...mockSettings,
        serviceTypes: { ...mockSettings.serviceTypes, collectionPoint: true },
      },
    });
    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);
    await waitForSaveCompleted(submitBtn);
    expect(screen.queryByTestId("collection-points-save-first-hint")).toBeNull();
    const addLink = screen.getByTestId("link-add-collection-point");
    expect(addLink.getAttribute("href")).toBe("/manage/settings/collection-points?action=new");

    // Turn OFF -> warning disappears
    fireEvent.click(screen.getByTestId("switch-service-collection-point"));
    expect(screen.queryByTestId("collection-points-empty-warning")).toBeNull();

    // Saved ON with >= 1 active point -> no warning
    rerender(
      <OrderingSettingsForm
        settings={{
          ...mockSettings,
          serviceTypes: { ...mockSettings.serviceTypes, collectionPoint: true },
        }}
        activeCollectionPointCount={2}
        dict={dict}
      />,
    );
    fireEvent.click(screen.getByTestId("switch-service-collection-point"));
    expect(screen.queryByTestId("collection-points-empty-warning")).toBeNull();
  });

  it("shows the add link immediately when settings already have Collection points saved ON with 0 active points (#416)", () => {
    render(
      <OrderingSettingsForm
        settings={{
          ...mockSettings,
          serviceTypes: { ...mockSettings.serviceTypes, collectionPoint: true },
        }}
        activeCollectionPointCount={0}
        dict={dict}
      />,
    );

    expect(screen.getByTestId("collection-points-empty-warning")).toBeDefined();
    expect(screen.queryByTestId("collection-points-save-first-hint")).toBeNull();
    expect(screen.getByTestId("link-add-collection-point").getAttribute("href")).toBe(
      "/manage/settings/collection-points?action=new",
    );
  });

  it("toggles accepting orders and updates status badge", () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const badge = screen.getByTestId("store-status-badge");
    expect(badge.textContent).toContain("Live / Accepting");

    const switchBtn = screen.getByTestId("switch-accepting-orders");
    fireEvent.click(switchBtn);

    expect(badge.textContent).toContain("Paused");
  });

  it("handles discard button to reset changes", () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const hoursInput = screen.getByTestId("input-opening-hours") as HTMLInputElement;
    fireEvent.change(hoursInput, { target: { value: "Closed permanently" } });
    expect(hoursInput.value).toBe("Closed permanently");

    const discardBtn = screen.getByTestId("discard-button");
    fireEvent.click(discardBtn);

    expect(hoursInput.value).toBe("Mon-Sat 07:00-19:30");
    expect(mockShowToast).toHaveBeenCalledWith("Changes discarded");
  });

  it("blocks submit and shows error if all fulfillment modes are disabled", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const pickupSwitch = screen.getByTestId("switch-service-pickup");
    const deliverySwitch = screen.getByTestId("switch-service-standard-delivery");
    const dineInSwitch = screen.getByTestId("switch-service-dinein");

    fireEvent.click(pickupSwitch);
    fireEvent.click(deliverySwitch);
    fireEvent.click(dineInSwitch);

    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);

    expect(
      await screen.findByText("At least one fulfillment mode must be enabled", undefined, {
        timeout: 3000,
      }),
    ).toBeDefined();
    expect(actions.updateOrderingSettingsAction).not.toHaveBeenCalled();
    expect(mockShowError).toHaveBeenCalledWith("At least one fulfillment mode must be enabled");
  });

  it("submits updated ordering settings and converts euros to cents", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const feeInput = screen.getByTestId("input-delivery-fee");
    fireEvent.change(feeInput, { target: { value: "4.20" } });

    const minOrderInput = screen.getByTestId("input-min-order");
    fireEvent.change(minOrderInput, { target: { value: "20.00" } });

    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);

    await waitForSaveCompleted(submitBtn);
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryFee: 420,
        collectionPointFeeOverrideEnabled: true,
        collectionPointFeeOverrideCents: 175,
        minOrderAmount: 2000,
        leadTimeValue: 1,
        leadTimeUnit: "business_days" as const,
        acceptingOrders: true,
        openingHours: "Mon-Sat 07:00-19:30",
      }),
    );
  });

  it("submits the three fulfilment switches as service type keys", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    fireEvent.click(screen.getByTestId("switch-service-collection-point"));
    fireEvent.click(screen.getByTestId("switch-service-standard-delivery"));
    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);

    await waitForSaveCompleted(submitBtn);
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({
        serviceTypes: {
          pickup: true,
          standardDelivery: false,
          collectionPoint: true,
          dineIn: true,
        },
      }),
    );
  });

  it("displays server error when action returns an error", async () => {
    vi.mocked(actions.updateOrderingSettingsAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Failed to update ordering settings",
      fieldErrors: {
        deliveryFee: ["Delivery fee cannot exceed 100 EUR"],
      },
    });

    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);

    expect(
      await screen.findByText("Delivery fee cannot exceed 100 EUR", undefined, { timeout: 3000 }),
    ).toBeDefined();
  });

  it("renders with fallback values when settings fields are absent or false", () => {
    const fallbackSettings = {
      businessId: "11111111-1111-4111-8111-111111111111",
      currency: "EUR" as const,
      dateFormat: "DD/MM/YYYY" as const,
      lowStockThreshold: 0,
      taxPercentage: 0,
      notifications: false,
      acceptingOrders: false,
      serviceTypes: {
        pickup: false,
        standardDelivery: true,
        collectionPoint: false,
        dineIn: false,
      },
      openingHours: "",
      orderTimingAsap: false,
      orderTimingScheduled: false,
      orderTimingTimeOptional: false,
      deliveryFee: 0,
      collectionPointFeeOverrideEnabled: false,
      collectionPointFeeOverrideCents: 0,
      minOrderAmount: 0,
      leadTimeValue: 1,
      leadTimeUnit: "business_days" as const,
      revolutRevtag: "",
      weroIdentifier: "",
      paymentMethods: { cash: true, card: false, revolut: false, wero: false },
      paymentInstructionsEn: "",
      paymentInstructionsFr: "",
      inAppAlerts: false,
      soundAlerts: false,
      timezone: "Europe/Paris",
    };

    render(<OrderingSettingsForm settings={fallbackSettings} dict={dict} />);
    expect(screen.getByTestId("store-status-badge").textContent).toContain("Paused");
  });

  it("toggles order timing switches", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const asapSwitch = screen.getByTestId("switch-timing-asap");
    const schedSwitch = screen.getByTestId("switch-timing-scheduled");
    const optSwitch = screen.getByTestId("switch-timing-time-optional");

    fireEvent.click(asapSwitch);
    fireEvent.click(schedSwitch);
    fireEvent.click(optSwitch);

    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);

    await waitForSaveCompleted(submitBtn);
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({
        orderTimingAsap: false,
        orderTimingScheduled: false,
        orderTimingTimeOptional: false,
      }),
    );
  });

  it("displays minOrderAmount field error", async () => {
    vi.mocked(actions.updateOrderingSettingsAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Validation failed",
      fieldErrors: {
        minOrderAmount: ["Minimum order must be positive"],
      },
    });

    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);

    expect(
      await screen.findByText("Minimum order must be positive", undefined, { timeout: 3000 }),
    ).toBeDefined();
  });

  it("handles clearing numeric inputs and fallback action failure toast", async () => {
    vi.mocked(actions.updateOrderingSettingsAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "",
    });

    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const feeInput = screen.getByTestId("input-delivery-fee");
    fireEvent.change(feeInput, { target: { value: "" } });

    const minOrderInput = screen.getByTestId("input-min-order");
    fireEvent.change(minOrderInput, { target: { value: "" } });

    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);

    await waitFor(
      () => {
        expect(mockShowError).toHaveBeenCalledWith("Something went wrong. Please try again.");
        expect((submitBtn as HTMLButtonElement).disabled).toBe(false);
      },
      { timeout: 3000 },
    );
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryFee: 0,
        collectionPointFeeOverrideEnabled: true,
        collectionPointFeeOverrideCents: 175,
        minOrderAmount: 0,
        leadTimeValue: 1,
        leadTimeUnit: "business_days" as const,
      }),
    );
  });

  it("edits the preparation lead time with a live preview and submits it (#225)", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    expect(screen.getByTestId("lead-time-preview").textContent).toBe(
      "Customers will see: Ready in ~1 business day",
    );

    fireEvent.change(screen.getByTestId("input-lead-time-value"), { target: { value: "20" } });
    fireEvent.change(screen.getByTestId("select-lead-time-unit"), {
      target: { value: "minutes" },
    });
    expect(screen.getByTestId("lead-time-preview").textContent).toBe(
      "Customers will see: Ready in ~20 min",
    );

    fireEvent.change(screen.getByTestId("select-lead-time-unit"), { target: { value: "bogus" } });
    expect((screen.getByTestId("select-lead-time-unit") as HTMLSelectElement).value).toBe(
      "minutes",
    );

    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);
    await waitForSaveCompleted(submitBtn);
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({
        leadTimeValue: 20,
        leadTimeUnit: "minutes",
      }),
    );
  });

  it("hides the lead time preview for invalid values and resets on discard (#225)", () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} locale="fr" />);
    expect(screen.getByTestId("lead-time-preview").textContent).toContain("~1 jour ouvré");

    fireEvent.change(screen.getByTestId("input-lead-time-value"), { target: { value: "0" } });
    expect(screen.queryByTestId("lead-time-preview")).toBeNull();

    fireEvent.click(screen.getByTestId("discard-button"));
    expect((screen.getByTestId("input-lead-time-value") as HTMLInputElement).value).toBe("1");
    expect(screen.getByTestId("lead-time-preview")).toBeDefined();
  });

  it("shows a lead time field error returned by the action (#225)", async () => {
    vi.mocked(actions.updateOrderingSettingsAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Validation failed",
      fieldErrors: { leadTimeValue: ["Lead time must be at least 1"] },
    });
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);
    fireEvent.click(screen.getByTestId("save-ordering-button"));
    expect(
      await screen.findByText("Lead time must be at least 1", undefined, { timeout: 3000 }),
    ).toBeDefined();
  });

  it("edits the business time zone and submits it (#168)", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    const select = screen.getByTestId("select-timezone") as HTMLSelectElement;
    expect(select.value).toBe("Europe/Paris");
    expect(screen.getByText(dict.ordering.timezoneHelper)).toBeDefined();

    fireEvent.change(select, { target: { value: "Asia/Tokyo" } });
    fireEvent.click(screen.getByTestId("discard-button"));
    expect(select.value).toBe("Europe/Paris");

    fireEvent.change(select, { target: { value: "Africa/Douala" } });
    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);
    await waitForSaveCompleted(submitBtn);
    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({ timezone: "Africa/Douala" }),
    );
  });

  it("keeps a saved zone that is not in the shortlist selectable (#168)", () => {
    render(
      <OrderingSettingsForm
        settings={{ ...mockSettings, timezone: "Asia/Tokyo" }}
        dict={dict}
        locale="fr"
      />,
    );
    expect((screen.getByTestId("select-timezone") as HTMLSelectElement).value).toBe("Asia/Tokyo");
  });

  it("adds, validates, removes, discards, and saves delivery postcode allowlist entries (#378)", async () => {
    render(
      <OrderingSettingsForm
        settings={{ ...mockSettings, deliveryPostcodeAllowlist: ["75001"] }}
        dict={dict}
      />,
    );

    expect(screen.getByTestId("postcode-allowlist-list").textContent).toContain("75001");

    const input = screen.getByTestId("input-postcode-allowlist") as HTMLInputElement;
    const addButton = screen.getByTestId("button-add-postcode");

    // Invalid entry shows accessible field error and is not added
    fireEvent.change(input, { target: { value: "7*" } });
    fireEvent.click(addButton);
    expect(screen.getByTestId("postcode-allowlist-field-error").textContent).toBe(
      dict.ordering.postcodeAllowlistInvalidError,
    );
    expect(input.getAttribute("aria-invalid")).toBe("true");

    // Valid wildcard prefix is added and clears error
    fireEvent.change(input, { target: { value: "92*" } });
    fireEvent.click(addButton);
    expect(screen.queryByTestId("postcode-allowlist-field-error")).toBeNull();
    expect(screen.getByTestId("postcode-allowlist-list").textContent).toContain("92*");

    // Remove existing entry
    fireEvent.click(screen.getByTestId("remove-postcode-75001"));
    expect(screen.getByTestId("postcode-allowlist-list").textContent).not.toContain("75001");

    // Discard resets back to initial settings
    fireEvent.click(screen.getByTestId("discard-button"));
    expect(screen.getByTestId("postcode-allowlist-list").textContent).toContain("75001");
    expect(screen.getByTestId("postcode-allowlist-list").textContent).not.toContain("92*");

    // Add valid entry and save
    fireEvent.change(input, { target: { value: "93*" } });
    fireEvent.click(addButton);
    const submitBtn = screen.getByTestId("save-ordering-button");
    fireEvent.click(submitBtn);
    await waitForSaveCompleted(submitBtn);

    expect(actions.updateOrderingSettingsAction).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryPostcodeAllowlist: ["75001", "93*"],
      }),
    );
  });

  it("blocks save when an invalid postcode draft is still in the input (#378)", async () => {
    render(<OrderingSettingsForm settings={mockSettings} dict={dict} />);

    fireEvent.change(screen.getByTestId("input-postcode-allowlist"), { target: { value: "abc" } });
    fireEvent.click(screen.getByTestId("save-ordering-button"));

    expect(
      await screen.findByTestId("postcode-allowlist-field-error", undefined, { timeout: 3000 }),
    ).toBeDefined();
    expect(actions.updateOrderingSettingsAction).not.toHaveBeenCalled();
  });
});
