import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ManagerLocaleProvider } from "@/components/i18n";
import { enDictionary, frDictionary } from "@/domain/i18n";
import type { ManagerOnboarding } from "@/domain/onboarding";
import { dispatchReplayManagerTour } from "@/lib/pwa/onboarding-events";
import {
  MANAGER_TIP_ROUTES,
  ManagerTip,
  pickManagerTip,
  SESSION_TIP_SHOWN_KEY,
} from "../components/manager-tip";

const DONE_ONBOARDING: ManagerOnboarding = {
  preferredLocale: "en",
  tourStatus: "completed",
};

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("pickManagerTip (#362)", () => {
  it("picks deterministically using an injectable random source", () => {
    const items = ["a", "b", "c", "d"] as const;
    expect(pickManagerTip(items, () => 0)).toBe("a");
    expect(pickManagerTip(items, () => 0.25)).toBe("b");
    expect(pickManagerTip(items, () => 0.5)).toBe("c");
    expect(pickManagerTip(items, () => 0.99)).toBe("d");
  });

  it("clamps out-of-range random values and handles empty lists", () => {
    const items = ["a", "b"] as const;
    expect(pickManagerTip(items, () => -0.5)).toBe("a");
    expect(pickManagerTip(items, () => 1)).toBe("b");
    expect(pickManagerTip(items, () => Number.NaN)).toBe("a");
    expect(pickManagerTip([], () => 0.5)).toBeUndefined();
  });

  it("defines at least 6 tips in EN and FR, each pointing to a real manager route", () => {
    const enTips = enDictionary.onboarding.tips.items;
    const frTips = frDictionary.onboarding.tips.items;

    expect(enTips.length).toBeGreaterThanOrEqual(6);
    expect(frTips.length).toBe(enTips.length);
    expect(frTips.map((t) => t.id)).toEqual(enTips.map((t) => t.id));

    for (const tip of [...enTips, ...frTips]) {
      expect(tip.title.trim().length).toBeGreaterThan(0);
      expect(tip.body.trim().length).toBeGreaterThan(0);
      expect(tip.cta.trim().length).toBeGreaterThan(0);
      expect(MANAGER_TIP_ROUTES[tip.id]).toMatch(/^\/manage(\/|$)/);
    }
  });
});

describe("ManagerTip component (#362)", () => {
  it("renders a non-modal status card with a 44px dismiss button and feature link", () => {
    render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0} />);

    const firstTip = enDictionary.onboarding.tips.items[0];
    const card = screen.getByRole("status", { name: enDictionary.onboarding.tips.regionLabel });
    expect(card).toBe(screen.getByTestId("manager-tip-card"));
    expect(card.textContent).toContain(firstTip.title);
    expect(card.textContent).toContain(firstTip.body);

    const link = screen.getByTestId("manager-tip-link");
    expect(link.getAttribute("href")).toBe(MANAGER_TIP_ROUTES[firstTip.id]);
    expect(link.textContent).toContain(firstTip.cta);

    const dismiss = screen.getByRole("button", {
      name: enDictionary.onboarding.tips.dismissLabel,
    });
    expect(dismiss).toBe(screen.getByTestId("manager-tip-dismiss"));
    expect(dismiss.className).toContain("h-11");
    expect(dismiss.className).toContain("w-11");
    expect(window.sessionStorage.getItem(SESSION_TIP_SHOWN_KEY)).toBe(firstTip.id);
  });

  it("renders in French when the manager locale is fr", () => {
    render(
      <ManagerLocaleProvider locale="fr">
        <ManagerTip
          initialOnboarding={{ preferredLocale: "fr", tourStatus: "completed" }}
          random={() => 0}
        />
      </ManagerLocaleProvider>,
    );

    const firstFrTip = frDictionary.onboarding.tips.items[0];
    const card = screen.getByRole("status", { name: frDictionary.onboarding.tips.regionLabel });
    expect(card.textContent).toContain(firstFrTip.title);
    expect(card.textContent).toContain(firstFrTip.body);
    expect(screen.getByTestId("manager-tip-link").textContent).toContain(firstFrTip.cta);
    expect(
      screen.getByRole("button", { name: frDictionary.onboarding.tips.dismissLabel }),
    ).toBeDefined();
  });

  it("shows at most one tip per browser session and shows again in a new session", () => {
    const { unmount } = render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0} />);
    expect(screen.getByTestId("manager-tip-card")).toBeDefined();
    unmount();

    // Same browser session: sessionStorage key is set -> no second tip
    const second = render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0.5} />);
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
    second.unmount();

    // New browser session (sessionStorage cleared) -> shows a tip again
    window.sessionStorage.clear();
    render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0.5} />);
    expect(screen.getByTestId("manager-tip-card")).toBeDefined();
  });

  it("never shows while first-login language picker or guided tour onboarding is active", () => {
    const { rerender } = render(
      <ManagerTip
        initialOnboarding={{ preferredLocale: null, tourStatus: "pending" }}
        random={() => 0}
      />,
    );
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
    expect(window.sessionStorage.getItem(SESSION_TIP_SHOWN_KEY)).toBeNull();

    rerender(
      <ManagerTip
        initialOnboarding={{ preferredLocale: "en", tourStatus: "pending" }}
        random={() => 0}
      />,
    );
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
    expect(window.sessionStorage.getItem(SESSION_TIP_SHOWN_KEY)).toBeNull();

    // Once onboarding is completed, tip can appear
    rerender(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0} />);
    expect(screen.getByTestId("manager-tip-card")).toBeDefined();
  });

  it("dismisses the tip card on close click and keeps it hidden for the session", () => {
    const { unmount } = render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0} />);
    fireEvent.click(screen.getByTestId("manager-tip-dismiss"));

    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
    expect(window.sessionStorage.getItem(SESSION_TIP_SHOWN_KEY)).not.toBeNull();
    unmount();

    render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0} />);
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
  });

  it("hides if the guided tour is replayed from App Preferences", () => {
    render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0} />);
    expect(screen.getByTestId("manager-tip-card")).toBeDefined();

    act(() => {
      dispatchReplayManagerTour();
    });
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
  });

  it("handles sessionStorage read/write failures gracefully without throwing", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    render(<ManagerTip initialOnboarding={DONE_ONBOARDING} random={() => 0} />);
    expect(screen.getByTestId("manager-tip-card")).toBeDefined();

    fireEvent.click(screen.getByTestId("manager-tip-dismiss"));
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
  });
});
