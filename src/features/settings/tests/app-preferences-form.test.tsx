import { describe, expect, it, vi, afterEach } from "vitest";
import { resetPwaInstallStore } from "@/lib/pwa/install-store";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ManagerLocaleProvider } from "@/components/i18n";
import { REPLAY_MANAGER_TOUR_EVENT } from "@/lib/pwa/onboarding-events";
import type { ActionResult } from "@/lib/actions/types";
import { AppPreferencesForm } from "../components/app-preferences-form";
import { getDictionary, DEFAULT_LOCALE } from "@/domain/i18n";

const dict = getDictionary(DEFAULT_LOCALE).settings;

const mockSetTheme = vi.fn();
let mockCurrentTheme = "system";

vi.mock("@/components/theme", () => ({
  useTheme: () => ({
    theme: mockCurrentTheme,
    resolvedTheme: "light",
    setTheme: (t: string) => {
      mockCurrentTheme = t;
      mockSetTheme(t);
    },
    mounted: true,
  }),
}));

const mockShowToast = vi.fn();
const mockShowError = vi.fn();
vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return { ...actual, useToast: () => ({ showToast: mockShowToast, showError: mockShowError }) };
});

const mockSetDefaultOrderPeriodAction = vi.fn(
  async (preset: string): Promise<ActionResult<string>> => ({
    ok: true,
    data: preset,
  }),
);

vi.mock("../actions", () => ({
  switchLanguageAction: vi.fn(async (locale: string) => ({
    ok: true,
    data: locale,
  })),
  setDefaultOrderPeriodAction: (preset: string) => mockSetDefaultOrderPeriodAction(preset),
}));

afterEach(() => {
  resetPwaInstallStore();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  mockCurrentTheme = "system";
});

describe("AppPreferencesForm component (#368)", () => {
  it("renders back link, page header, language, theme and install card", () => {
    render(<AppPreferencesForm dict={dict} currentLocale="en" />);

    expect(screen.getByTestId("app-preferences-form")).toBeDefined();
    expect(screen.getByTestId("back-to-settings")).toBeDefined();
    expect(
      screen.getByRole("heading", { name: dict.appPreferences.title, level: 1 }),
    ).toBeDefined();
    expect(screen.getByTestId("lang-en")).toBeDefined();
    expect(screen.getByTestId("lang-fr")).toBeDefined();
    expect(screen.getByTestId("theme-system")).toBeDefined();
    expect(screen.getByTestId("manager-install-app-card")).toBeDefined();
  });

  it("handles theme selection changes", () => {
    render(<AppPreferencesForm dict={dict} currentLocale="en" />);

    fireEvent.click(screen.getByTestId("theme-dark"));
    expect(mockSetTheme).toHaveBeenCalledWith("dark");

    fireEvent.click(screen.getByTestId("theme-light"));
    expect(mockSetTheme).toHaveBeenCalledWith("light");

    fireEvent.click(screen.getByTestId("theme-system"));
    expect(mockSetTheme).toHaveBeenCalledWith("system");
  });

  it("handles language selection changes", () => {
    render(<AppPreferencesForm dict={dict} currentLocale="en" />);

    const frBtn = screen.getByTestId("lang-fr");
    fireEvent.click(frBtn);
    expect(screen.getByTestId("lang-fr")).toBeDefined();
  });

  it("moves the language and theme selection with the arrow keys (radiogroup)", async () => {
    render(<AppPreferencesForm dict={dict} currentLocale="en" />);
    const en = screen.getByTestId("lang-en");
    expect(en.getAttribute("aria-checked")).toBe("true");
    expect(en.tabIndex).toBe(0);
    expect(screen.getByTestId("lang-fr").tabIndex).toBe(-1);
    fireEvent.keyDown(en, { key: "ArrowRight" });
    await waitFor(() =>
      expect(screen.getByTestId("lang-fr").getAttribute("aria-checked")).toBe("true"),
    );
    const system = screen.getByTestId("theme-system");
    fireEvent.keyDown(system, { key: "ArrowRight" });
    expect(mockSetTheme).toHaveBeenCalledWith("light");
  });

  it("opens the shared install guide naming FoodBiz Manager when no native prompt is available", async () => {
    render(<AppPreferencesForm dict={dict} currentLocale="en" />);

    fireEvent.click(screen.getByTestId("button-install-pwa"));

    const dialog = await screen.findByRole("dialog", { name: "Install FoodBiz Manager" });
    expect(dialog).toBe(screen.getByTestId("manager-install-guide"));
    expect(screen.getByTestId("manager-install-guide-generic").textContent).toContain(
      "FoodBiz Manager",
    );
  });

  it("opens the shared install guide and prompts installation when beforeinstallprompt is captured", async () => {
    const mockPrompt = vi.fn(async () => {});
    const promptEvent = Object.assign(new Event("beforeinstallprompt"), {
      prompt: mockPrompt,
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
    });

    render(<AppPreferencesForm dict={dict} currentLocale="en" />);

    fireEvent(window, promptEvent);

    fireEvent.click(screen.getByTestId("button-install-pwa"));
    const primaryInstall = await screen.findByTestId("manager-install-guide-install-button");
    fireEvent.click(primaryInstall);

    await waitFor(() => {
      expect(mockPrompt).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith("FoodBiz Manager installed");
    });
    await waitFor(() => expect(screen.queryByTestId("manager-install-app-card")).toBeNull());
  });

  it("handles user dismissing PWA install prompt inside the guide", async () => {
    const mockPrompt = vi.fn(async () => {});
    const promptEvent = Object.assign(new Event("beforeinstallprompt"), {
      prompt: mockPrompt,
      userChoice: Promise.resolve({ outcome: "dismissed" as const, platform: "web" }),
    });

    render(<AppPreferencesForm dict={dict} currentLocale="en" />);
    fireEvent(window, promptEvent);

    fireEvent.click(screen.getByTestId("button-install-pwa"));
    fireEvent.click(await screen.findByTestId("manager-install-guide-install-button"));

    await waitFor(() => {
      expect(mockPrompt).toHaveBeenCalled();
      expect(mockShowToast).not.toHaveBeenCalledWith("FoodBiz Manager installed");
    });
    await waitFor(() => expect(screen.queryByTestId("manager-install-guide")).toBeNull());
  });

  it("hides the install card entirely when already in standalone mode", () => {
    vi.stubGlobal("navigator", { ...navigator, standalone: true });

    render(<AppPreferencesForm dict={dict} currentLocale="en" />);

    expect(screen.queryByTestId("manager-install-app-card")).toBeNull();
    expect(screen.queryByTestId("button-install-pwa")).toBeNull();
  });

  it("shows iOS Safari Share steps in the manager install guide on iPadOS reporting as Mac", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
      platform: "MacIntel",
      maxTouchPoints: 5,
    });

    render(<AppPreferencesForm dict={dict} currentLocale="en" />);
    fireEvent.click(screen.getByTestId("button-install-pwa"));

    const steps = await screen.findByTestId("manager-install-guide-ios-safari");
    expect(steps.textContent).toContain("Add to Home Screen");
    expect(steps.textContent).toContain("FoodBiz Manager");
    expect(screen.getByTestId("manager-install-guide-ios-safari-share-icon")).toBeDefined();
  });

  it("renders the guided tour card in EN and FR and dispatches the replay event on click", () => {
    const listener = vi.fn();
    window.addEventListener(REPLAY_MANAGER_TOUR_EVENT, listener);

    const { rerender } = render(
      <ManagerLocaleProvider locale="en">
        <AppPreferencesForm dict={dict} currentLocale="en" />
      </ManagerLocaleProvider>,
    );

    expect(screen.getByTestId("app-preferences-tour-card")).toBeDefined();
    const replayBtnEn = screen.getByTestId("button-replay-tour");
    expect(replayBtnEn.textContent).toContain(getDictionary("en").onboarding.replay.button);
    fireEvent.click(replayBtnEn);
    expect(listener).toHaveBeenCalledTimes(1);

    const frDict = getDictionary("fr");
    rerender(
      <ManagerLocaleProvider locale="fr">
        <AppPreferencesForm dict={frDict.settings} currentLocale="fr" />
      </ManagerLocaleProvider>,
    );
    const replayBtnFr = screen.getByTestId("button-replay-tour");
    expect(replayBtnFr.textContent).toContain(frDict.onboarding.replay.button);

    window.removeEventListener(REPLAY_MANAGER_TOUR_EVENT, listener);
  });

  it("renders default orders period control with saved value pre-selected and saves with toast (#370)", async () => {
    render(
      <AppPreferencesForm dict={dict} currentLocale="en" currentDefaultOrderPeriod="this_month" />,
    );

    const control = screen.getByTestId("default-order-period-control");
    expect(control).toBeDefined();
    expect(screen.getByTestId("default-order-period-this_month").getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByTestId("default-order-period-this_week").getAttribute("aria-checked")).toBe(
      "false",
    );

    fireEvent.click(screen.getByTestId("default-order-period-today"));
    await waitFor(() => {
      expect(mockSetDefaultOrderPeriodAction).toHaveBeenCalledWith("today");
      expect(mockShowToast).toHaveBeenCalledWith("Default orders period updated");
    });
    expect(screen.getByTestId("default-order-period-today").getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("supports keyboard navigation on default orders period and reverts on action error (#370)", async () => {
    mockSetDefaultOrderPeriodAction.mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Failed",
    });

    render(<AppPreferencesForm dict={dict} currentLocale="en" currentDefaultOrderPeriod="today" />);

    const todayBtn = screen.getByTestId("default-order-period-today");
    fireEvent.keyDown(todayBtn, { key: "ArrowRight" });

    await waitFor(() => {
      expect(mockSetDefaultOrderPeriodAction).toHaveBeenCalledWith("this_week");
      expect(mockShowToast).toHaveBeenCalledWith(getDictionary("en").common.actionErrors.INTERNAL);
    });
    expect(screen.getByTestId("default-order-period-today").getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("renders French labels and toast for default orders period (#370)", async () => {
    const frDict = getDictionary("fr");
    render(
      <ManagerLocaleProvider locale="fr">
        <AppPreferencesForm
          dict={frDict.settings}
          currentLocale="fr"
          currentDefaultOrderPeriod="all"
        />
      </ManagerLocaleProvider>,
    );

    expect(screen.getByTestId("default-order-period-today").textContent).toContain("Aujourd’hui");
    expect(screen.getByTestId("default-order-period-this_week").textContent).toContain(
      "Cette semaine",
    );
    expect(screen.getByTestId("default-order-period-this_month").textContent).toContain(
      "Ce mois-ci",
    );
    expect(screen.getByTestId("default-order-period-all").textContent).toContain("Toutes");

    fireEvent.click(screen.getByTestId("default-order-period-today"));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(frDict.settingsExtra.defaultOrdersPeriodUpdated);
    });
  });
});
