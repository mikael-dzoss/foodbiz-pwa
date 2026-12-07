import type { ReactElement } from "react";
import { act, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/theme";
import { ToastProvider } from "@/components/ui";
import { enDictionary } from "@/domain/i18n";
import { DEMO_BUSINESS_ID } from "@/lib/repositories/mock/fixtures";
import { FeedbackLauncher } from "../components/feedback-launcher";
import { LAUNCHER_STORAGE_KEY } from "../launcher-position";

vi.mock("next/navigation", () => ({
  usePathname: () => "/en",
}));

function renderWithProviders(ui: ReactElement) {
  return rtlRender(
    <ThemeProvider>
      <ToastProvider>{ui}</ToastProvider>
    </ThemeProvider>,
  );
}

describe("FeedbackLauncher (#516)", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 844,
    });
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
  });

  it("renders a 48 px circular launcher docked to the edge with accessible name", () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );

    const launcher = screen.getByTestId("feedback-launcher");
    expect(launcher.tagName).toBe("BUTTON");
    expect(launcher.getAttribute("aria-label")).toBe(enDictionary.feedback.launcherLabel);
    expect(launcher.className).toContain("feedback-launcher-tab");
    expect(launcher.className).toContain("rounded-full");
    expect(launcher.getAttribute("data-side")).toBe("right");
  });

  it("opens the feedback sheet on tap (without drag) and on keyboard activation", async () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );

    const launcher = screen.getByTestId("feedback-launcher");
    fireEvent.pointerDown(launcher, { pointerId: 1, button: 0, clientX: 375, clientY: 500 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 376, clientY: 501 });
    fireEvent.click(launcher);

    await screen.findByTestId("feedback-sheet");
    expect(launcher.hidden).toBe(true);

    fireEvent.click(screen.getByTestId("feedback-cancel"));
    await waitFor(() => expect(screen.queryByTestId("feedback-sheet")).toBeNull());
    expect(launcher.hidden).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(launcher));
  });

  it("snaps back and clears dragging state on pointercancel without opening the sheet", async () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );

    const launcher = screen.getByTestId("feedback-launcher");
    await waitFor(() => expect(launcher.className).toContain("feedback-launcher-positioned"));

    fireEvent.pointerDown(launcher, { pointerId: 3, button: 0, clientX: 375, clientY: 520 });
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 120, clientY: 300 });
    expect(launcher.getAttribute("data-dragging")).toBe("true");

    fireEvent.pointerCancel(window, { pointerId: 3 });
    expect(launcher.getAttribute("data-dragging")).toBe("false");
    expect(launcher.getAttribute("data-side")).toBe("right");
    expect(screen.queryByTestId("feedback-sheet")).toBeNull();
  });

  it("drags in both axes, snaps to the nearest side without opening the sheet, and persists position", async () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );

    const launcher = screen.getByTestId("feedback-launcher");
    await waitFor(() => expect(launcher.className).toContain("feedback-launcher-positioned"));

    // Drag across from right edge toward left side
    fireEvent.pointerDown(launcher, { pointerId: 2, button: 0, clientX: 375, clientY: 520 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 80, clientY: 240 });
    expect(launcher.getAttribute("data-dragging")).toBe("true");

    fireEvent.pointerUp(window, { pointerId: 2, clientX: 80, clientY: 240 });
    // Browser fires click after pointerup on the button — drag must NOT open the sheet
    fireEvent.click(launcher);

    expect(screen.queryByTestId("feedback-sheet")).toBeNull();
    expect(launcher.getAttribute("data-dragging")).toBe("false");
    expect(launcher.getAttribute("data-side")).toBe("left");
    expect(launcher.className).toContain("motion-reduce:transition-none");

    const persisted = JSON.parse(localStorage.getItem(LAUNCHER_STORAGE_KEY) ?? "{}") as {
      side?: string;
      y?: number;
    };
    expect(persisted.side).toBe("left");
    expect(typeof persisted.y).toBe("number");
  });

  it("restores saved side and clamped Y on mount and skips snap animation when prefers-reduced-motion is on", async () => {
    localStorage.setItem(LAUNCHER_STORAGE_KEY, JSON.stringify({ side: "left", y: 220 }));
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="manager" locale="fr" />,
    );

    const launcher = screen.getByTestId("feedback-launcher");
    await waitFor(() => expect(launcher.getAttribute("data-side")).toBe("left"));

    // Arrow key move should update side without adding snap animation under reduced motion
    fireEvent.keyDown(launcher, { key: "ArrowRight" });
    expect(launcher.getAttribute("data-side")).toBe("right");
    expect(launcher.className).not.toContain("transition-transform");

    fireEvent.keyDown(launcher, { key: "ArrowLeft" });
    expect(launcher.getAttribute("data-side")).toBe("left");
    fireEvent.keyDown(launcher, { key: "ArrowUp" });
    fireEvent.keyDown(launcher, { key: "ArrowDown" });

    // Non-primary mouse button down and resize events do not crash or open sheet
    fireEvent.pointerDown(launcher, { pointerId: 9, button: 2, clientX: 20, clientY: 220 });
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 600,
    });
    fireEvent(window, new Event("resize"));
    expect(screen.queryByTestId("feedback-sheet")).toBeNull();
  });

  it("hides while another open dialog or alertdialog is mounted and reappears when it closes", async () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );

    const launcher = screen.getByTestId("feedback-launcher");
    expect(launcher.hidden).toBe(false);

    const fakeDialog = document.createElement("div");
    fakeDialog.setAttribute("role", "dialog");
    fakeDialog.setAttribute("data-state", "open");
    document.body.appendChild(fakeDialog);

    await waitFor(() => expect(launcher.hidden).toBe(true));

    await act(async () => {
      fakeDialog.remove();
    });
    await waitFor(() => expect(launcher.hidden).toBe(false));
  });

  it("extends the tappable area inward with a transparent pseudo-element and describes the arrow keys", () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );
    const launcher = screen.getByTestId("feedback-launcher");
    expect(launcher.className).toContain("before:absolute");
    expect(launcher.className).toContain("before:w-3");
    expect(launcher.className).toContain("before:right-full");
    const hintId = launcher.getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId!)?.textContent).toBe(
      enDictionary.feedback.launcherKeyboardHint,
    );
  });

  it("seeds its coordinates before the first paint instead of keeping the SSR fallback", () => {
    localStorage.setItem(LAUNCHER_STORAGE_KEY, JSON.stringify({ side: "left", y: 300 }));
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );
    const launcher = screen.getByTestId("feedback-launcher");
    // No waiting: layout effects have already applied the position synchronously.
    expect(launcher.className).toContain("feedback-launcher-positioned");
    expect(launcher.className).not.toContain("translate-x-2/5");
    expect(launcher.style.getPropertyValue("--feedback-launcher-y")).toBe("300px");
    expect(launcher.getAttribute("data-side")).toBe("left");
  });

  it("announces directional arrow-key moves", () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="storefront" locale="en" />,
    );
    const launcher = screen.getByTestId("feedback-launcher");
    fireEvent.keyDown(launcher, { key: "ArrowUp" });
    expect(screen.getByText(enDictionary.feedback.launcherMovedUp)).toBeTruthy();
    fireEvent.keyDown(launcher, { key: "ArrowDown" });
    expect(screen.getByText(enDictionary.feedback.launcherMovedDown)).toBeTruthy();
  });

  it("hides while the onboarding tour is open", async () => {
    renderWithProviders(
      <FeedbackLauncher businessId={DEMO_BUSINESS_ID} surface="manager" locale="en" />,
    );
    const tour = document.createElement("div");
    tour.setAttribute("data-testid", "onboarding-tour-dialog");
    tour.setAttribute("data-state", "open");
    document.body.appendChild(tour);
    await waitFor(() => expect(screen.getByTestId("feedback-launcher").hidden).toBe(true));
    tour.remove();
    await waitFor(() => expect(screen.getByTestId("feedback-launcher").hidden).toBe(false));
  });
});
