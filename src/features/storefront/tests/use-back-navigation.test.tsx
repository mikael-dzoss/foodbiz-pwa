import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBackOrFallback } from "../hooks/use-back-navigation";

const mockBack = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: mockBack, push: vi.fn(), refresh: vi.fn() }),
}));

function clickEvent(overrides: Partial<React.MouseEvent> = {}): React.MouseEvent {
  return {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as React.MouseEvent;
}

describe("useBackOrFallback (#390)", () => {
  const originalHistoryLength = window.history.length;
  const originalNavigation = (window as Window & { navigation?: unknown }).navigation;

  beforeEach(() => {
    mockBack.mockClear();
  });

  afterEach(() => {
    Object.defineProperty(window.history, "length", {
      configurable: true,
      value: originalHistoryLength,
    });
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: originalNavigation,
    });
  });

  it("goes back via the Navigation API when it reports same-origin history, ignoring history.length", () => {
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: { canGoBack: true },
    });
    Object.defineProperty(window.history, "length", { configurable: true, value: 1 });

    const { result } = renderHook(() => useBackOrFallback());
    const event = clickEvent();
    result.current(event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("falls through to the Link href when the Navigation API reports no same-origin history", () => {
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: { canGoBack: false },
    });
    Object.defineProperty(window.history, "length", { configurable: true, value: 5 });

    const { result } = renderHook(() => useBackOrFallback());
    const event = clickEvent();
    result.current(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("falls back to history.length when the Navigation API is unavailable", () => {
    Object.defineProperty(window, "navigation", { configurable: true, value: undefined });
    Object.defineProperty(window.history, "length", { configurable: true, value: 3 });

    const { result } = renderHook(() => useBackOrFallback());
    result.current(clickEvent());

    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["middle/right click", { button: 1 }],
    ["cmd/ctrl-click (open in new tab)", { metaKey: true }],
    ["ctrl-click", { ctrlKey: true }],
    ["shift-click (open in new window)", { shiftKey: true }],
    ["alt-click (save as)", { altKey: true }],
    ["already-handled click", { defaultPrevented: true }],
  ])("leaves a %s alone even when back navigation is possible", (_label, overrides) => {
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: { canGoBack: true },
    });

    const { result } = renderHook(() => useBackOrFallback());
    const event = clickEvent(overrides);
    result.current(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });
});
