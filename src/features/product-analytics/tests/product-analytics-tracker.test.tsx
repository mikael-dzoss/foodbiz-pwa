import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SoonItem } from "@/components/feedback";
import { ManagerLocaleProvider } from "@/components/i18n";
import { ToastProvider } from "@/components/ui";
import { emitFeatureInterest } from "@/domain/features";
import { ProductAnalyticsTracker } from "../components/product-analytics-tracker";

const { mockUsePathname } = vi.hoisted(() => ({
  mockUsePathname: vi.fn<() => string>(() => "/en"),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockUsePathname(),
}));

describe("ProductAnalyticsTracker (#110)", () => {
  const originalDnt = Object.getOwnPropertyDescriptor(navigator, "doNotTrack");
  const originalGpc = Object.getOwnPropertyDescriptor(navigator, "globalPrivacyControl");
  const originalReferrer = Object.getOwnPropertyDescriptor(document, "referrer");

  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePathname.mockReturnValue("/en");
    Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: null });
    Object.defineProperty(navigator, "globalPrivacyControl", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, "referrer", {
      configurable: true,
      value: "https://www.google.com/search?q=foodbiz",
    });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  });

  afterEach(() => {
    if (originalDnt) Object.defineProperty(navigator, "doNotTrack", originalDnt);
    else delete (navigator as unknown as Record<string, unknown>).doNotTrack;
    if (originalGpc) Object.defineProperty(navigator, "globalPrivacyControl", originalGpc);
    else delete (navigator as unknown as Record<string, unknown>).globalPrivacyControl;
    if (originalReferrer) Object.defineProperty(document, "referrer", originalReferrer);
  });

  it("records a normalized page_view on mount and route change, deduplicating identical paths", () => {
    const onRecordEvent = vi.fn().mockResolvedValue({ ok: true, data: { recorded: true } });

    const { rerender } = render(
      <ProductAnalyticsTracker surface="storefront" locale="en" onRecordEvent={onRecordEvent} />,
    );

    expect(onRecordEvent).toHaveBeenCalledTimes(1);
    expect(onRecordEvent).toHaveBeenCalledWith({
      kind: "page_view",
      surface: "storefront",
      path: "/en",
      locale: "en",
      referrerHost: "www.google.com",
      deviceClass: "mobile",
    });

    // Re-render on the same pathname must not duplicate the page view
    rerender(
      <ProductAnalyticsTracker surface="storefront" locale="en" onRecordEvent={onRecordEvent} />,
    );
    expect(onRecordEvent).toHaveBeenCalledTimes(1);

    // Route change with tracking token strips token
    mockUsePathname.mockReturnValue("/en/order/secret123");
    rerender(
      <ProductAnalyticsTracker surface="storefront" locale="en" onRecordEvent={onRecordEvent} />,
    );
    expect(onRecordEvent).toHaveBeenCalledTimes(2);
    expect(onRecordEvent).toHaveBeenLastCalledWith({
      kind: "page_view",
      surface: "storefront",
      path: "/en/order/[token]",
      locale: "en",
      referrerHost: "www.google.com",
      deviceClass: "mobile",
    });
  });

  it("sends nothing when enabled is false", () => {
    const onRecordEvent = vi.fn().mockResolvedValue({ ok: true, data: { recorded: true } });

    render(
      <ProductAnalyticsTracker
        surface="storefront"
        locale="en"
        enabled={false}
        onRecordEvent={onRecordEvent}
      />,
    );

    act(() => {
      emitFeatureInterest("orders.export");
    });

    expect(onRecordEvent).not.toHaveBeenCalled();
  });

  it("respects Do-Not-Track (1 and yes) and Global Privacy Control (true)", () => {
    const onRecordEvent = vi.fn().mockResolvedValue({ ok: true, data: { recorded: true } });

    Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "1" });
    const { unmount } = render(
      <ProductAnalyticsTracker surface="storefront" locale="en" onRecordEvent={onRecordEvent} />,
    );
    act(() => {
      emitFeatureInterest("orders.export");
    });
    expect(onRecordEvent).not.toHaveBeenCalled();
    unmount();

    Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "yes" });
    const { unmount: unmountYes } = render(
      <ProductAnalyticsTracker surface="storefront" locale="en" onRecordEvent={onRecordEvent} />,
    );
    expect(onRecordEvent).not.toHaveBeenCalled();
    unmountYes();

    Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: null });
    Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: true });
    render(<ProductAnalyticsTracker surface="manager" locale="fr" onRecordEvent={onRecordEvent} />);
    act(() => {
      emitFeatureInterest("analytics.export");
    });
    expect(onRecordEvent).not.toHaveBeenCalled();
  });

  it("subscribes to feature_interest events from SoonItem and cleans up on unmount", () => {
    const onRecordEvent = vi.fn().mockResolvedValue({ ok: true, data: { recorded: true } });
    mockUsePathname.mockReturnValue("/manage/orders");
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(document, "referrer", { configurable: true, value: "" });

    const { unmount } = render(
      <ManagerLocaleProvider locale="en">
        <ToastProvider>
          <ProductAnalyticsTracker surface="manager" locale="en" onRecordEvent={onRecordEvent} />
          <SoonItem data-testid="soon-export" featureKey="orders.export" />
        </ToastProvider>
      </ManagerLocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("soon-export"));

    expect(onRecordEvent).toHaveBeenCalledWith({
      kind: "feature_interest",
      surface: "manager",
      path: "/manage/orders",
      featureKey: "orders.export",
      locale: "en",
      referrerHost: null,
      deviceClass: "desktop",
    });

    onRecordEvent.mockClear();
    unmount();

    act(() => {
      emitFeatureInterest("orders.export");
    });
    expect(onRecordEvent).not.toHaveBeenCalled();
  });

  it("swallows rejected Server Action promises silently", async () => {
    const onRecordEvent = vi.fn().mockRejectedValue(new Error("network failure"));

    render(
      <ProductAnalyticsTracker surface="storefront" locale="en" onRecordEvent={onRecordEvent} />,
    );

    await act(async () => {
      emitFeatureInterest("analytics.export");
      await Promise.resolve();
    });

    expect(onRecordEvent).toHaveBeenCalledTimes(2);
  });
});
