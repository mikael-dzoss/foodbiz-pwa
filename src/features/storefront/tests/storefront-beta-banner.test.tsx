import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enDictionary, frDictionary } from "@/domain/i18n";
import {
  BETA_BANNER_DISMISSED_KEY,
  StorefrontBetaBanner,
} from "../components/storefront-beta-banner";

describe("StorefrontBetaBanner (#513)", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it("renders nothing when enabled is false", () => {
    const { container } = render(
      <StorefrontBetaBanner dict={enDictionary.storefront} enabled={false} />,
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("storefront-beta-banner")).toBeNull();
  });

  it("renders EN and FR copy inside an accessible region with safe-area padding and 36px+ dismiss button", () => {
    const { rerender } = render(<StorefrontBetaBanner dict={enDictionary.storefront} />);
    const enRegion = screen.getByRole("region", {
      name: enDictionary.storefront.betaBannerLabel,
    });
    expect(enRegion.textContent).toContain("Beta demo — orders are not fulfilled or charged.");
    expect(enRegion.className).toContain("bg-warning-soft");
    expect(enRegion.className).toContain("text-warning-soft-foreground");
    expect(enRegion.className).toContain("pt-safe-min-1");

    const dismissBtn = screen.getByRole("button", {
      name: enDictionary.storefront.dismissBetaBanner,
    });
    expect(dismissBtn.className).toContain("min-h-9");
    expect(dismissBtn.className).toContain("min-w-9");

    rerender(<StorefrontBetaBanner dict={frDictionary.storefront} />);
    const frRegion = screen.getByRole("region", {
      name: frDictionary.storefront.betaBannerLabel,
    });
    expect(frRegion.textContent).toContain(frDictionary.storefront.betaDemoBanner);
    expect(
      screen.getByRole("button", { name: frDictionary.storefront.dismissBetaBanner }),
    ).toBeDefined();
  });

  it("hides when dismissed and stays hidden across remounts in the same browser session", () => {
    const { unmount } = render(<StorefrontBetaBanner dict={enDictionary.storefront} />);
    expect(screen.getByTestId("storefront-beta-banner")).toBeDefined();

    fireEvent.click(screen.getByTestId("storefront-beta-dismiss"));
    expect(screen.queryByTestId("storefront-beta-banner")).toBeNull();
    expect(sessionStorage.getItem(BETA_BANNER_DISMISSED_KEY)).toBe("1");

    unmount();
    render(<StorefrontBetaBanner dict={enDictionary.storefront} />);
    expect(screen.queryByTestId("storefront-beta-banner")).toBeNull();
  });

  it("falls back to in-memory dismissal if sessionStorage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    render(<StorefrontBetaBanner dict={enDictionary.storefront} />);
    fireEvent.click(screen.getByTestId("storefront-beta-dismiss"));
    expect(screen.queryByTestId("storefront-beta-banner")).toBeNull();
  });
});
