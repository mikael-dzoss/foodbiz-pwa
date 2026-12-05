import React, { StrictMode } from "react";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionBar } from "@/components/ui/action-bar";
import {
  BLUR_CLOSE_DELAY_MS,
  isTextEditableElement,
  syncVirtualKeyboardState,
  useVirtualKeyboardOpen,
} from "../use-virtual-keyboard";

describe("isTextEditableElement", () => {
  it("detects text-entry inputs, textareas, and contenteditable while excluding readOnly, disabled, and non-text controls", () => {
    const textInput = document.createElement("input");
    expect(isTextEditableElement(textInput)).toBe(true);

    const emailInput = document.createElement("input");
    emailInput.type = "email";
    expect(isTextEditableElement(emailInput)).toBe(true);

    const readOnlyInput = document.createElement("input");
    readOnlyInput.readOnly = true;
    expect(isTextEditableElement(readOnlyInput)).toBe(false);

    const disabledInput = document.createElement("input");
    disabledInput.disabled = true;
    expect(isTextEditableElement(disabledInput)).toBe(false);

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    expect(isTextEditableElement(checkbox)).toBe(false);

    const textarea = document.createElement("textarea");
    expect(isTextEditableElement(textarea)).toBe(true);

    const readOnlyTextarea = document.createElement("textarea");
    readOnlyTextarea.readOnly = true;
    expect(isTextEditableElement(readOnlyTextarea)).toBe(false);

    const ceTrue = document.createElement("div");
    ceTrue.setAttribute("contenteditable", "true");
    expect(isTextEditableElement(ceTrue)).toBe(true);

    const ceEmpty = document.createElement("div");
    ceEmpty.setAttribute("contenteditable", "");
    expect(isTextEditableElement(ceEmpty)).toBe(true);

    const cePlaintext = document.createElement("div");
    cePlaintext.setAttribute("contenteditable", "plaintext-only");
    expect(isTextEditableElement(cePlaintext)).toBe(true);

    const ceFalse = document.createElement("div");
    ceFalse.setAttribute("contenteditable", "false");
    expect(isTextEditableElement(ceFalse)).toBe(false);

    expect(isTextEditableElement(document.createElement("select"))).toBe(false);
    expect(isTextEditableElement(document.createElement("button"))).toBe(false);
    expect(isTextEditableElement(null)).toBe(false);
  });
});

describe("useVirtualKeyboardOpen", () => {
  const originalMatchMedia = window.matchMedia;
  const originalVisualViewport = window.visualViewport;
  const originalInnerHeight = window.innerHeight;

  function mockPointerCoarse(coarse: boolean) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(pointer: coarse)" ? coarse : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }

  function mockVisualViewport(initialHeight: number, initialScale = 1) {
    const resizeListeners = new Set<() => void>();
    const vv = {
      height: initialHeight,
      scale: initialScale,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === "resize") resizeListeners.add(cb);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === "resize") resizeListeners.delete(cb);
      }),
    };
    Object.defineProperty(window, "visualViewport", {
      writable: true,
      configurable: true,
      value: vv,
    });
    return {
      vv,
      update(nextHeight: number, nextScale = vv.scale) {
        vv.height = nextHeight;
        vv.scale = nextScale;
        for (const cb of resizeListeners) cb();
      },
    };
  }

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    Object.defineProperty(window, "visualViewport", {
      writable: true,
      configurable: true,
      value: originalVisualViewport,
    });
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: originalInnerHeight,
    });
  });

  it("cleans up listeners on unmount and handles React.StrictMode re-subscribe without leaking state", () => {
    mockPointerCoarse(true);
    const addDocSpy = vi.spyOn(document, "addEventListener");
    const removeDocSpy = vi.spyOn(document, "removeEventListener");

    function Probe() {
      const open = useVirtualKeyboardOpen();
      return React.createElement("span", { "data-testid": "probe" }, String(open));
    }

    const { unmount } = render(React.createElement(StrictMode, null, React.createElement(Probe)));

    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.focusIn(input);
    expect(screen.getByTestId("probe").textContent).toBe("true");

    unmount();
    expect(removeDocSpy).toHaveBeenCalledWith("focusin", expect.any(Function));
    expect(removeDocSpy).toHaveBeenCalledWith("focusout", expect.any(Function));

    // Re-mount starts fresh when input is not activeElement
    const { unmount: unmount2 } = render(React.createElement(Probe));
    expect(screen.getByTestId("probe").textContent).toBe("false");
    unmount2();
    input.remove();
    addDocSpy.mockRestore();
    removeDocSpy.mockRestore();
  });

  it("ignores pinch-zoom (visualViewport.scale > 1) when pointer is fine", () => {
    mockPointerCoarse(false);
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 844,
    });
    const mockVv = mockVisualViewport(844, 1);

    const { result } = renderHook(() => useVirtualKeyboardOpen());
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    fireEvent.focusIn(input);
    expect(result.current).toBe(false);

    // Pinch zoom shrinks visualViewport.height, but scale > 1.01
    act(() => {
      mockVv.update(450, 1.5);
    });
    expect(result.current).toBe(false);

    // At scale 1, same height shrink means software keyboard
    act(() => {
      mockVv.update(450, 1);
    });
    expect(result.current).toBe(true);

    input.remove();
  });

  it("recovers from stuck-open state when a focused input unmounts without firing focusout", () => {
    mockPointerCoarse(true);
    const { result } = renderHook(() => useVirtualKeyboardOpen());

    const input = document.createElement("input");
    document.body.appendChild(input);
    act(() => {
      input.focus();
    });
    expect(result.current).toBe(true);

    // Remove input directly (simulating modal/sheet unmount or route navigation)
    input.remove();
    expect(result.current).toBe(true);

    act(() => {
      syncVirtualKeyboardState();
    });
    expect(result.current).toBe(false);
  });

  it("debounces focusout with relatedTarget: null and prevents no-flash across two text inputs", () => {
    vi.useFakeTimers();
    mockPointerCoarse(true);

    const states: boolean[] = [];
    function Watcher() {
      const open = useVirtualKeyboardOpen();
      states.push(open);
      return null;
    }

    render(
      React.createElement(
        "form",
        null,
        React.createElement(Watcher),
        React.createElement("input", { "aria-label": "Field A" }),
        React.createElement("input", { "aria-label": "Field B" }),
      ),
    );

    const a = screen.getByLabelText("Field A");
    const b = screen.getByLabelText("Field B");

    fireEvent.focusIn(a);
    expect(states.at(-1)).toBe(true);

    // Direct move from A to B does not flash false
    const countBefore = states.length;
    fireEvent.focusOut(a, { relatedTarget: b });
    fireEvent.focusIn(b);
    expect(states.slice(countBefore).every((s) => s === true)).toBe(true);

    // Blur with relatedTarget: null stays open during debounce, then closes
    fireEvent.focusOut(b, { relatedTarget: null });
    expect(states.at(-1)).toBe(true);

    act(() => {
      vi.advanceTimersByTime(BLUR_CLOSE_DELAY_MS);
    });
    expect(states.at(-1)).toBe(false);
  });

  it("prevents tap-race on ActionBar submit button during pointerdown -> focusout -> pointerup -> click", () => {
    vi.useFakeTimers();
    mockPointerCoarse(true);
    const onSubmitClick = vi.fn();

    render(
      React.createElement(
        "form",
        null,
        React.createElement("input", { "aria-label": "Customer name" }),
        React.createElement(
          ActionBar,
          { "data-testid": "tap-bar" },
          React.createElement("button", { type: "button", onClick: onSubmitClick }, "Submit order"),
        ),
      ),
    );

    const input = screen.getByLabelText("Customer name");
    const bar = screen.getByTestId("tap-bar");
    const btn = screen.getByRole("button", { name: "Submit order" });

    fireEvent.focusIn(input);
    expect(bar.className).toContain("static");

    // 1. User presses down on ActionBar button
    fireEvent.pointerDown(btn);
    // 2. Input blurs and button receives focus while finger is still down (Chromium/Android)
    fireEvent.focusOut(input, { relatedTarget: btn });
    fireEvent.focusIn(btn);
    // Even if more than BLUR_CLOSE_DELAY_MS elapses while pressing, ActionBar must NOT jump
    act(() => {
      vi.advanceTimersByTime(BLUR_CLOSE_DELAY_MS + 50);
    });
    expect(bar.className).toContain("static");

    // 3. Finger lifts, compat focusIn fires on the button, and click fires
    fireEvent.pointerUp(btn);
    fireEvent.focusIn(btn);
    expect(bar.className).toContain("static");
    fireEvent.click(btn);
    expect(onSubmitClick).toHaveBeenCalledTimes(1);
    expect(bar.className).toContain("static");

    // 4. After grace window, ActionBar restores to fixed
    act(() => {
      vi.advanceTimersByTime(BLUR_CLOSE_DELAY_MS);
    });
    expect(bar.className).toContain("fixed");
  });
});
