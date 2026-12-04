import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resetPwaInstallStore } from "@/lib/pwa/install-store";
import { enDictionary, frDictionary } from "@/domain/i18n";
import { dispatchReplayManagerTour } from "@/lib/pwa/onboarding-events";
import {
  ManagerOnboardingDialog,
  SESSION_TOUR_DISMISSED_KEY,
} from "../components/manager-onboarding";

const { mockCompleteLocale, mockUpdateTourStatus } = vi.hoisted(() => ({
  mockCompleteLocale: vi.fn(),
  mockUpdateTourStatus: vi.fn(),
}));

vi.mock("@/features/settings/actions", () => ({
  completeFirstLoginLocaleAction: mockCompleteLocale,
  updateManagerTourStatusAction: mockUpdateTourStatus,
}));

beforeEach(() => {
  window.sessionStorage.clear();
  mockCompleteLocale.mockReset();
  mockUpdateTourStatus.mockReset();
});

afterEach(() => {
  resetPwaInstallStore();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete (window.navigator as unknown as { standalone?: boolean }).standalone;
});

describe("ManagerOnboardingDialog (#361)", () => {
  it("renders mandatory language picker on first login, blocks Escape dismiss, and advances to French tour on selection", async () => {
    mockCompleteLocale.mockResolvedValue({
      ok: true,
      data: { preferredLocale: "fr", tourStatus: "pending" },
    });

    render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: null, tourStatus: "pending" }}
      />,
    );

    const langDialog = screen.getByTestId("onboarding-language-dialog");
    expect(langDialog).toBeDefined();
    expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();

    // Pressing Escape does not dismiss the mandatory language picker.
    fireEvent.keyDown(langDialog, { key: "Escape" });
    expect(screen.getByTestId("onboarding-language-dialog")).toBeDefined();

    fireEvent.click(screen.getByTestId("onboarding-lang-fr"));
    expect(screen.getByTestId("onboarding-lang-fr").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("onboarding-lang-en").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("onboarding-lang-continue").textContent).toBe(
      frDictionary.onboarding.language.continue,
    );

    // Arrow key toggles selection inside the radiogroup
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "ArrowUp" });
    expect(screen.getByTestId("onboarding-lang-en").getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "ArrowDown" });
    expect(screen.getByTestId("onboarding-lang-fr").getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByTestId("onboarding-lang-continue"));

    await waitFor(() => {
      expect(mockCompleteLocale).toHaveBeenCalledWith("fr");
    });

    const tourDialog = await screen.findByTestId("onboarding-tour-dialog");
    expect(tourDialog).toBeDefined();
    expect(screen.getByTestId("onboarding-tour-step-count").textContent).toBe("Étape 1 sur 6");
    expect(
      screen.getByRole("heading", { name: frDictionary.onboarding.tour.steps[0]?.title }),
    ).toBeDefined();
  });

  it("opens tour directly when locale is set and tour is pending, steps through all 6 steps, and completes", async () => {
    mockUpdateTourStatus.mockResolvedValue({
      ok: true,
      data: { preferredLocale: "en", tourStatus: "completed" },
    });

    render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
      />,
    );

    expect(screen.getByTestId("onboarding-tour-dialog")).toBeDefined();
    expect(screen.queryByTestId("onboarding-tour-back")).toBeNull();

    const steps = enDictionary.onboarding.tour.steps;
    for (let i = 0; i < steps.length - 1; i++) {
      expect(screen.getByTestId("onboarding-tour-step-count").textContent).toBe(
        `Step ${i + 1} of 6`,
      );
      expect(screen.getByRole("heading", { name: steps[i]?.title })).toBeDefined();
      fireEvent.click(screen.getByTestId("onboarding-tour-next"));
    }

    // Step 6: Install app + Back button works
    expect(screen.getByTestId("onboarding-tour-step-count").textContent).toBe("Step 6 of 6");
    expect(screen.getByRole("heading", { name: steps[5]?.title })).toBeDefined();
    expect(screen.getByTestId("onboarding-tour-back")).toBeDefined();

    fireEvent.click(screen.getByTestId("onboarding-tour-back"));
    expect(screen.getByTestId("onboarding-tour-step-count").textContent).toBe("Step 5 of 6");
    fireEvent.click(screen.getByTestId("onboarding-tour-next"));
    expect(screen.getByTestId("onboarding-tour-step-count").textContent).toBe("Step 6 of 6");

    fireEvent.click(screen.getByTestId("onboarding-tour-finish"));

    await waitFor(() => {
      expect(mockUpdateTourStatus).toHaveBeenCalledWith("completed");
    });
    await waitFor(() => {
      expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();
    });
  });

  it("hides for the current session on Skip -> Remind me next login and returns on next session", () => {
    const { unmount } = render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
      />,
    );

    fireEvent.click(screen.getByTestId("onboarding-tour-skip"));
    expect(screen.getByTestId("onboarding-tour-skip-later")).toBeDefined();
    expect(screen.getByTestId("onboarding-tour-never-again")).toBeDefined();

    // Cancel returns to the tour
    fireEvent.click(screen.getByTestId("onboarding-tour-skip-cancel"));
    expect(screen.getByTestId("onboarding-tour-step-count").textContent).toBe("Step 1 of 6");

    // Remind me next login
    fireEvent.click(screen.getByTestId("onboarding-tour-skip"));
    fireEvent.click(screen.getByTestId("onboarding-tour-skip-later"));

    expect(mockUpdateTourStatus).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(SESSION_TOUR_DISMISSED_KEY)).toBe("manager-default-login");
    expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();
    unmount();

    // Still hidden in the same browser session
    const secondRender = render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
      />,
    );
    expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();
    secondRender.unmount();

    // Returns when the next authenticated login has a different session key.
    render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
        loginSessionKey="next-manager-login"
      />,
    );
    expect(screen.getByTestId("onboarding-tour-dialog")).toBeDefined();
  });

  it("persists dismissed status on Skip -> Never ask again", async () => {
    mockUpdateTourStatus.mockResolvedValue({
      ok: true,
      data: { preferredLocale: "en", tourStatus: "dismissed" },
    });

    render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
      />,
    );

    fireEvent.click(screen.getByTestId("onboarding-tour-skip"));
    fireEvent.click(screen.getByTestId("onboarding-tour-never-again"));

    await waitFor(() => {
      expect(mockUpdateTourStatus).toHaveBeenCalledWith("dismissed");
    });
    await waitFor(() => {
      expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();
    });
  });

  it("renders no modal on mount for completed or dismissed managers, and supports replay", async () => {
    const { rerender } = render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "completed" }}
      />,
    );
    expect(screen.queryByTestId("onboarding-language-dialog")).toBeNull();
    expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();

    rerender(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "dismissed" }}
      />,
    );
    expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();

    // Replay opens at Step 1 even when dismissed
    dispatchReplayManagerTour();
    const tourDialog = await screen.findByTestId("onboarding-tour-dialog");
    expect(tourDialog).toBeDefined();
    expect(screen.getByTestId("onboarding-tour-step-count").textContent).toBe("Step 1 of 6");

    // Skipping a replayed tour closes cleanly without overwriting saved status
    fireEvent.click(screen.getByTestId("onboarding-tour-skip"));
    expect(mockUpdateTourStatus).not.toHaveBeenCalled();
    expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();
  });

  it("shows install trigger on step 6 when not standalone and already-installed note when standalone", async () => {
    const { unmount } = render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
      />,
    );

    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByTestId("onboarding-tour-next"));
    }

    const installBtn = screen.getByTestId("onboarding-tour-install-btn");
    fireEvent.click(installBtn);
    expect(await screen.findByTestId("onboarding-install-guide")).toBeDefined();
    // Tour dialog remains mounted behind the InstallGuide
    expect(screen.getByTestId("onboarding-tour-dialog")).toBeDefined();
    unmount();

    // Standalone mode (preserve navigator prototype getters)
    Object.defineProperty(window.navigator, "standalone", {
      configurable: true,
      value: true,
    });
    render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
      />,
    );
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByTestId("onboarding-tour-next"));
    }
    expect(screen.queryByTestId("onboarding-tour-install-btn")).toBeNull();
    expect(screen.getByTestId("onboarding-tour-already-installed")).toBeDefined();
  });

  it("toggles data-tour-highlighted without mutating nav item classes and routes Escape to skip confirmation", async () => {
    const navTarget = document.createElement("a");
    navTarget.setAttribute("data-testid", "bottom-nav-dashboard");
    navTarget.className = "rounded-lg px-2";
    vi.spyOn(navTarget, "getBoundingClientRect").mockReturnValue({
      width: 60,
      height: 48,
      top: 0,
      left: 0,
      bottom: 48,
      right: 60,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(navTarget);

    try {
      render(
        <ManagerOnboardingDialog
          initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
          loginSessionKey="escape-test-login"
        />,
      );

      expect(navTarget.getAttribute("data-tour-highlighted")).toBe("true");
      expect(navTarget.className).toBe("rounded-lg px-2");

      // Advancing to step 2 clears highlight from dashboard without stripping rounded-lg
      fireEvent.click(screen.getByTestId("onboarding-tour-next"));
      expect(navTarget.getAttribute("data-tour-highlighted")).toBeNull();
      expect(navTarget.className).toBe("rounded-lg px-2");

      // First Escape opens Skip confirmation and moves focus to its heading
      fireEvent.keyDown(screen.getByTestId("onboarding-tour-dialog"), { key: "Escape" });
      const skipHeading = await screen.findByRole("heading", {
        name: enDictionary.onboarding.tour.skipConfirmationTitle,
      });
      expect(document.activeElement).toBe(skipHeading);

      // Second Escape closes for the current login session
      fireEvent.keyDown(screen.getByTestId("onboarding-tour-dialog"), { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("onboarding-tour-dialog")).toBeNull();
      });
      expect(window.sessionStorage.getItem(SESSION_TOUR_DISMISSED_KEY)).toBe("escape-test-login");
    } finally {
      navTarget.remove();
    }
  });

  it("displays an inline alert and keeps dialog open when an action fails", async () => {
    mockCompleteLocale.mockResolvedValue({
      ok: false,
      code: "INTERNAL",
      message: "Save failed",
    });

    render(
      <ManagerOnboardingDialog
        initialOnboarding={{ preferredLocale: null, tourStatus: "pending" }}
      />,
    );

    fireEvent.click(screen.getByTestId("onboarding-lang-continue"));

    const alert = await screen.findByRole("alert");
    expect(alert).toBeDefined();
    expect(screen.getByTestId("onboarding-language-dialog")).toBeDefined();
    await waitFor(() =>
      expect((screen.getByTestId("onboarding-lang-continue") as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );

    // Also verify tour status error path
    mockCompleteLocale.mockResolvedValue({
      ok: true,
      data: { preferredLocale: "en", tourStatus: "pending" },
    });
    fireEvent.click(screen.getByTestId("onboarding-lang-continue"));
    await screen.findByTestId("onboarding-tour-dialog");
    await waitFor(() =>
      expect((screen.getByTestId("onboarding-tour-skip") as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );

    mockUpdateTourStatus.mockResolvedValue({
      ok: false,
      code: "INTERNAL",
      message: "Failed",
    });
    fireEvent.click(screen.getByTestId("onboarding-tour-skip"));
    fireEvent.click(await screen.findByTestId("onboarding-tour-never-again"));

    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByTestId("onboarding-tour-dialog")).toBeDefined();
  });
});
