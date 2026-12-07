import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NotificationsAppForm } from "../components/notifications-app-form";
import { getDictionary, DEFAULT_LOCALE } from "@/domain/i18n";
import type { BusinessSettings } from "@/domain/business";
import * as actions from "../actions";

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
  deliveryFee: 350,
  collectionPointFeeOverrideEnabled: false,
  collectionPointFeeOverrideCents: 0,
  minOrderAmount: 1500,
  leadTimeValue: 1,
  leadTimeUnit: "business_days",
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
  updateNotificationSettingsAction: vi.fn(async () => ({
    ok: true,
    data: mockSettings,
  })),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("NotificationsAppForm component (M-67)", () => {
  it("renders form fields pre-populated with notification settings", () => {
    render(<NotificationsAppForm settings={mockSettings} dict={dict} />);

    expect(screen.getByTestId("notifications-app-form")).toBeDefined();
    expect(screen.getByRole("heading", { name: dict.notifications.title, level: 1 })).toBeDefined();

    expect(screen.getByTestId("switch-in-app-alerts")).toBeDefined();
    expect(screen.getByTestId("switch-sound-alerts")).toBeDefined();
    expect(screen.queryByTestId("manager-install-app-card")).toBeNull();
  });

  it("handles discard button to reset changes", () => {
    render(<NotificationsAppForm settings={mockSettings} dict={dict} />);

    const inAppSwitch = screen.getByTestId("switch-in-app-alerts");
    fireEvent.click(inAppSwitch);

    const discardBtn = screen.getByTestId("discard-button");
    fireEvent.click(discardBtn);

    expect(mockShowToast).toHaveBeenCalledWith("Changes discarded");
  });

  it("submits updated notification settings successfully", async () => {
    render(<NotificationsAppForm settings={mockSettings} dict={dict} />);

    const soundSwitch = screen.getByTestId("switch-sound-alerts");
    fireEvent.click(soundSwitch);

    const submitBtn = screen.getByTestId("save-notifications-button");
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(actions.updateNotificationSettingsAction).toHaveBeenCalledWith(
        expect.objectContaining({
          soundAlerts: false,
          inAppAlerts: true,
          notifications: true,
        }),
      );
    });
  });

  it("displays server error when action returns error", async () => {
    vi.mocked(actions.updateNotificationSettingsAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Failed to update notification preferences",
    });

    render(<NotificationsAppForm settings={mockSettings} dict={dict} />);

    const submitBtn = screen.getByTestId("save-notifications-button");
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockShowError).toHaveBeenCalledWith("Something went wrong. Please try again.");
    });
  });

  it("handles toggling in-app alerts and renders fallback settings", async () => {
    const falseSettings = {
      ...mockSettings,
      inAppAlerts: false,
      soundAlerts: false,
    };
    render(<NotificationsAppForm settings={falseSettings} dict={dict} />);

    const inAppSwitch = screen.getByTestId("switch-in-app-alerts");
    fireEvent.click(inAppSwitch);

    const submitBtn = screen.getByTestId("save-notifications-button");
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(actions.updateNotificationSettingsAction).toHaveBeenCalledWith(
        expect.objectContaining({
          inAppAlerts: true,
          soundAlerts: false,
        }),
      );
    });
  });

  it("keeps notification switches in their newly saved state after a successful save (#436)", async () => {
    const initialSettings: BusinessSettings = {
      ...mockSettings,
      inAppAlerts: true,
      soundAlerts: false,
    };
    render(<NotificationsAppForm settings={initialSettings} dict={dict} />);

    const soundSwitch = screen.getByTestId("switch-sound-alerts");
    const inAppSwitch = screen.getByTestId("switch-in-app-alerts");
    expect(soundSwitch.getAttribute("aria-checked")).toBe("false");
    expect(inAppSwitch.getAttribute("aria-checked")).toBe("true");

    // Toggle soundAlerts false -> true and inAppAlerts true -> false
    fireEvent.click(soundSwitch);
    fireEvent.click(inAppSwitch);
    expect(soundSwitch.getAttribute("aria-checked")).toBe("true");
    expect(inAppSwitch.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(screen.getByTestId("save-notifications-button"));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(dict.notifications.saveSuccess);
    });

    expect(soundSwitch.getAttribute("aria-checked")).toBe("true");
    expect(soundSwitch.getAttribute("data-state")).toBe("checked");
    expect(inAppSwitch.getAttribute("aria-checked")).toBe("false");
    expect(inAppSwitch.getAttribute("data-state")).toBe("unchecked");
  });

  it("renders read-only Alert notice linked via aria-describedby and disables controls when readOnlyReason is provided (#519)", () => {
    render(
      <NotificationsAppForm
        settings={mockSettings}
        dict={dict}
        readOnlyReason="Only a manager or owner can change this."
      />,
    );

    const notice = screen.getByTestId("notifications-read-only-notice");
    expect(notice.tagName).toBe("DIV");
    expect(notice.getAttribute("role")).toBeNull();
    expect(notice.getAttribute("id")).toBe("notifications-read-only-notice");
    expect(notice.textContent).toBe("Only a manager or owner can change this.");
    expect(notice.querySelector("svg")).not.toBeNull();

    const fieldset = screen.getByTestId("notifications-app-form").querySelector("fieldset");
    expect(fieldset?.getAttribute("aria-describedby")).toBe("notifications-read-only-notice");
    expect((screen.getByTestId("save-notifications-button") as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByTestId("switch-in-app-alerts") as HTMLButtonElement).disabled).toBe(true);
  });
});
