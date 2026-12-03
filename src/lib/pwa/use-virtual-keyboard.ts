"use client";

import { useSyncExternalStore } from "react";

const TEXT_INPUT_TYPES = new Set([
  "text",
  "email",
  "tel",
  "number",
  "search",
  "url",
  "password",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
]);

const KEYBOARD_MIN_HEIGHT_SHRINK_PX = 120;
const KEYBOARD_MAX_HEIGHT_RATIO = 0.85;
const KEYBOARD_MAX_PINCH_SCALE = 1.01;
export const BLUR_CLOSE_DELAY_MS = 150;

/**
 * Returns true when `el` is a text-entry control that opens an on-screen keyboard on touch
 * devices (text-like `<input>`, `<textarea>`, or `contenteditable`), excluding read-only or
 * disabled controls and non-text controls like buttons, checkboxes, radios, and selects.
 */
export function isTextEditableElement(el: Element | null): boolean {
  if (!el) return false;

  if (el.tagName === "TEXTAREA") {
    const textarea = el as HTMLTextAreaElement;
    return !textarea.readOnly && !textarea.disabled;
  }

  if (el.tagName === "INPUT") {
    const input = el as HTMLInputElement;
    const type = (input.type || "text").toLowerCase();
    return TEXT_INPUT_TYPES.has(type) && !input.readOnly && !input.disabled;
  }

  const contentEditable = el.getAttribute("contenteditable");
  if (contentEditable === "false") return false;
  if (
    (el as HTMLElement).isContentEditable ||
    contentEditable === "" ||
    contentEditable === "true" ||
    contentEditable === "plaintext-only"
  ) {
    return true;
  }

  return false;
}

function isCoarsePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(pointer: coarse)").matches;
}

function isVisualViewportShrunk(): boolean {
  if (typeof window === "undefined" || !window.visualViewport || window.innerHeight <= 0) {
    return false;
  }
  const vv = window.visualViewport;
  if (typeof vv.scale === "number" && vv.scale > KEYBOARD_MAX_PINCH_SCALE) {
    return false;
  }
  return (
    window.innerHeight - vv.height > KEYBOARD_MIN_HEIGHT_SHRINK_PX &&
    vv.height < window.innerHeight * KEYBOARD_MAX_HEIGHT_RATIO
  );
}

function isTouchOrShrunkViewport(): boolean {
  return isCoarsePointer() || isVisualViewportShrunk();
}

type Listener = () => void;

const listeners = new Set<Listener>();
let isTextFocused = false;
let currentOpen = false;
let isPressingActionBar = false;
let blurTimer: ReturnType<typeof setTimeout> | null = null;
let teardown: (() => void) | null = null;

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function clearBlurTimer() {
  if (blurTimer !== null) {
    clearTimeout(blurTimer);
    blurTimer = null;
  }
}

function recompute() {
  const next = isTextFocused && isTouchOrShrunkViewport();
  if (next !== currentOpen) {
    currentOpen = next;
    notify();
  }
}

function scheduleBlurClose() {
  clearBlurTimer();
  blurTimer = setTimeout(() => {
    blurTimer = null;
    if (isPressingActionBar) return;
    isTextFocused =
      typeof document !== "undefined" && isTextEditableElement(document.activeElement);
    recompute();
  }, BLUR_CLOSE_DELAY_MS);
}

/**
 * Re-synchronizes keyboard state against `document.activeElement`. Useful when a focused
 * input is removed from the DOM (e.g. sheet close or route navigation) without firing `focusout`.
 */
export function syncVirtualKeyboardState(): void {
  if (typeof document === "undefined") return;
  clearBlurTimer();
  isPressingActionBar = false;
  isTextFocused = isTextEditableElement(document.activeElement);
  recompute();
}

function attach() {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return;
  }

  isTextFocused = isTextEditableElement(document.activeElement);
  currentOpen = isTextFocused && isTouchOrShrunkViewport();

  const onFocusIn = (event: FocusEvent) => {
    const target = event.target instanceof Element ? event.target : document.activeElement;
    if (isTextEditableElement(target)) {
      clearBlurTimer();
      isTextFocused = true;
      recompute();
      return;
    }
    if (isPressingActionBar) {
      return;
    }
    if (currentOpen) {
      scheduleBlurClose();
      return;
    }
    clearBlurTimer();
    isTextFocused = false;
    recompute();
  };

  const onFocusOut = (event: FocusEvent) => {
    const nextTarget = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (nextTarget && isTextEditableElement(nextTarget)) {
      clearBlurTimer();
      return;
    }
    if (isPressingActionBar) {
      return;
    }
    scheduleBlurClose();
  };

  const onPointerDown = (event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    isPressingActionBar = Boolean(target?.closest("[data-action-bar]"));
    if (isPressingActionBar) {
      clearBlurTimer();
    }
  };

  const onPointerEnd = () => {
    if (!isPressingActionBar) return;
    isPressingActionBar = false;
    if (!isTextEditableElement(document.activeElement)) {
      scheduleBlurClose();
    }
  };

  const onViewportChange = () => {
    isTextFocused = isTextEditableElement(document.activeElement);
    recompute();
  };

  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerEnd, true);
  window.addEventListener("pointercancel", onPointerEnd, true);

  const vv = window.visualViewport;
  vv?.addEventListener("resize", onViewportChange);

  const mql =
    typeof window.matchMedia === "function" ? window.matchMedia("(pointer: coarse)") : null;
  mql?.addEventListener?.("change", onViewportChange);

  teardown = () => {
    clearBlurTimer();
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointerup", onPointerEnd, true);
    window.removeEventListener("pointercancel", onPointerEnd, true);
    vv?.removeEventListener("resize", onViewportChange);
    mql?.removeEventListener?.("change", onViewportChange);
    isTextFocused = false;
    currentOpen = false;
    isPressingActionBar = false;
    teardown = null;
  };
}

function subscribe(listener: Listener): () => void {
  if (listeners.size === 0) {
    attach();
  }
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      teardown?.();
    }
  };
}

function getSnapshot(): boolean {
  return currentOpen;
}

function getServerSnapshot(): boolean {
  return false;
}

/**
 * Returns true while a text-editable field is focused AND either the device has a coarse
 * pointer or `visualViewport` indicates an on-screen keyboard is open (ignoring pinch-zoom).
 * `visualViewport` shrink only activates while a text-editable element is focused. Desktop
 * fine-pointer users without viewport shrink always receive `false`.
 */
export function useVirtualKeyboardOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
