import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StorefrontSheet } from "../components/storefront-sheet";

const mockBack = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: mockBack }),
}));

describe("StorefrontSheet", () => {
  beforeEach(() => {
    mockBack.mockClear();
  });

  it("renders a full-height accessible modal dialog with reduced-motion support", () => {
    render(
      <StorefrontSheet title="Your Cart" closeLabel="Close" testId="storefront-cart-sheet">
        <p>Sheet content</p>
      </StorefrontSheet>,
    );

    const dialog = screen.getByTestId("storefront-cart-sheet");
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.className).toContain("h-dvh");
    expect(dialog.className).toContain("sm:rounded-lg");
    expect(dialog.className).toContain("motion-reduce:transition-none");
    expect(screen.getByText("Sheet content")).toBeDefined();
  });

  it("calls router.back() when clicking the close button or pressing Escape", () => {
    render(
      <StorefrontSheet title="Your Cart" closeLabel="Close" testId="storefront-cart-sheet">
        <p>Sheet content</p>
      </StorefrontSheet>,
    );

    fireEvent.click(screen.getByTestId("storefront-sheet-close"));
    expect(mockBack).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByTestId("storefront-cart-sheet"), { key: "Escape" });
    expect(mockBack).toHaveBeenCalledTimes(2);
  });
});
