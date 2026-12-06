"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { MessageSquarePlus } from "lucide-react";
import type { FeedbackSurface } from "@/domain/feedback";
import { getDictionary, type SupportedLocale } from "@/domain/i18n";
import { cn } from "@/lib/utils";
import type { submitFeedbackAction } from "../actions";
import type { FeedbackDraftStore } from "../draft-store";
import {
  LAUNCHER_SIZE_PX,
  clampDragCoords,
  clampLauncherY,
  getDockedX,
  isDragMovement,
  loadLauncherPosition,
  saveLauncherPosition,
  snapToNearestSide,
  type LauncherBounds,
  type LauncherPosition,
} from "../launcher-position";
import { FeedbackSheet } from "./feedback-sheet";

const OPEN_OVERLAY_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [aria-modal="true"]:not([data-state="closed"])';

const KEYBOARD_STEP_PX = 24;
const SNAP_ANIMATION_MS = 220;

const emptySubscribe = () => () => {};

export interface FeedbackLauncherProps {
  businessId: string;
  surface: FeedbackSurface;
  locale: SupportedLocale;
  draftStore?: FeedbackDraftStore;
  onSubmitAction?: typeof submitFeedbackAction;
}

interface DragState {
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startClientY: number;
  readonly startX: number;
  readonly startY: number;
  readonly bounds: LauncherBounds;
  moved: boolean;
}

function readLauncherBounds(boundsEl: HTMLElement | null): LauncherBounds {
  const viewportWidth =
    boundsEl?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 390);
  const viewportHeight =
    boundsEl?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 844);
  const styles = boundsEl ? getComputedStyle(boundsEl) : null;
  const topInset = styles ? parseFloat(styles.paddingTop) || 16 : 16;
  const bottomInset = styles ? parseFloat(styles.paddingBottom) || 88 : 88;
  return {
    viewportWidth,
    viewportHeight,
    topInset,
    bottomInset,
    size: LAUNCHER_SIZE_PX,
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function hasOtherOpenOverlay(): boolean {
  if (typeof document === "undefined") return false;
  return Array.from(document.querySelectorAll(OPEN_OVERLAY_SELECTOR)).some(
    (el) => el.getAttribute("data-testid") !== "feedback-sheet",
  );
}

function subscribeOtherOverlay(callback: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const observer = new MutationObserver(callback);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-state", "role", "aria-modal", "open", "hidden"],
  });
  return () => observer.disconnect();
}

export function FeedbackLauncher({
  businessId,
  surface,
  locale,
  draftStore,
  onSubmitAction,
}: FeedbackLauncherProps) {
  const dict = getDictionary(locale);
  const feedbackDict = dict.feedback;

  const boundsRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragCoordsRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const windowListenersRef = useRef<{
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
    cancel: (e: PointerEvent) => void;
  } | null>(null);

  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const otherOverlayOpen = useSyncExternalStore(
    subscribeOtherOverlay,
    hasOtherOpenOverlay,
    () => false,
  );

  const [position, setPosition] = useState<LauncherPosition>({ side: "right", y: 400 });
  const [isDragging, setIsDragging] = useState(false);
  const [isSnapping, setIsSnapping] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const applyCoordinates = useCallback((x: number, y: number) => {
    const btn = buttonRef.current;
    if (!btn) return;
    btn.style.setProperty("--feedback-launcher-x", `${x}px`);
    btn.style.setProperty("--feedback-launcher-y", `${y}px`);
  }, []);

  const announce = useCallback((message: string) => {
    setLiveAnnouncement(message);
    if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    announceTimerRef.current = setTimeout(() => setLiveAnnouncement(""), 1000);
  }, []);

  // Initialize docked coordinates from localStorage after mount and re-clamp on viewport resize.
  useEffect(() => {
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const bounds = readLauncherBounds(boundsRef.current);
            const initial = loadLauncherPosition(bounds);
            setPosition(initial);
            applyCoordinates(getDockedX(initial.side, bounds.viewportWidth), initial.y);
          })
        : null;

    if (rafId === null) {
      const bounds = readLauncherBounds(boundsRef.current);
      const initial = loadLauncherPosition(bounds);
      queueMicrotask(() => {
        setPosition(initial);
        applyCoordinates(getDockedX(initial.side, bounds.viewportWidth), initial.y);
      });
    }

    const handleResize = () => {
      const bounds = readLauncherBounds(boundsRef.current);
      setPosition((prev) => {
        const clampedY = clampLauncherY(prev.y, bounds);
        const next = { side: prev.side, y: clampedY };
        applyCoordinates(getDockedX(next.side, bounds.viewportWidth), next.y);
        return next;
      });
    };

    window.addEventListener("resize", handleResize);
    window.visualViewport?.addEventListener("resize", handleResize);
    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener("resize", handleResize);
      window.visualViewport?.removeEventListener("resize", handleResize);
    };
  }, [applyCoordinates]);

  // Keep DOM CSS variables in sync whenever React commits a new docked position.
  useLayoutEffect(() => {
    if (!mounted || isDragging) return;
    const bounds = readLauncherBounds(boundsRef.current);
    applyCoordinates(getDockedX(position.side, bounds.viewportWidth), position.y);
  }, [mounted, isDragging, position, applyCoordinates]);

  const detachWindowListeners = useCallback(() => {
    const listeners = windowListenersRef.current;
    if (!listeners) return;
    window.removeEventListener("pointermove", listeners.move);
    window.removeEventListener("pointerup", listeners.up);
    window.removeEventListener("pointercancel", listeners.cancel);
    windowListenersRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      detachWindowListeners();
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
    };
  }, [detachWindowListeners]);

  const startSnapAnimation = useCallback(() => {
    if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    if (prefersReducedMotion()) {
      setIsSnapping(false);
      return;
    }
    setIsSnapping(true);
    snapTimerRef.current = setTimeout(() => {
      setIsSnapping(false);
    }, SNAP_ANIMATION_MS);
  }, []);

  const handlePointerMoveEvent = useCallback(
    (clientX: number, clientY: number, pointerId: number) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;

      if (!drag.moved && isDragMovement(drag.startClientX, drag.startClientY, clientX, clientY)) {
        drag.moved = true;
        setIsSnapping(false);
        setIsDragging(true);
      }

      if (!drag.moved) return;

      const rawX = drag.startX + (clientX - drag.startClientX);
      const rawY = drag.startY + (clientY - drag.startClientY);
      const clamped = clampDragCoords(rawX, rawY, drag.bounds);
      dragCoordsRef.current = clamped;
      applyCoordinates(clamped.x, clamped.y);
    },
    [applyCoordinates],
  );

  const finishDrag = useCallback(
    (pointerId: number, cancelled: boolean) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;

      dragRef.current = null;
      detachWindowListeners();

      const btn = buttonRef.current;
      if (btn && typeof btn.releasePointerCapture === "function") {
        try {
          if (btn.hasPointerCapture?.(pointerId)) {
            btn.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore if capture was already released.
        }
      }

      const moved = drag.moved;
      const lastCoords = dragCoordsRef.current;
      dragCoordsRef.current = null;
      setIsDragging(false);

      if (!moved) {
        return;
      }

      suppressNextClickRef.current = true;
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 100);

      if (cancelled || !lastCoords) {
        startSnapAnimation();
        applyCoordinates(getDockedX(position.side, drag.bounds.viewportWidth), position.y);
        return;
      }

      const centerX = lastCoords.x + LAUNCHER_SIZE_PX / 2;
      const nextPosition = snapToNearestSide(centerX, lastCoords.y, drag.bounds);
      startSnapAnimation();
      setPosition(nextPosition);
      saveLauncherPosition(nextPosition);
      applyCoordinates(getDockedX(nextPosition.side, drag.bounds.viewportWidth), nextPosition.y);
      if (nextPosition.side !== position.side) {
        announce(
          nextPosition.side === "left"
            ? feedbackDict.launcherMovedLeft
            : feedbackDict.launcherMovedRight,
        );
      }
    },
    [
      announce,
      applyCoordinates,
      detachWindowListeners,
      feedbackDict.launcherMovedLeft,
      feedbackDict.launcherMovedRight,
      position.side,
      position.y,
      startSnapAnimation,
    ],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;

    const bounds = readLauncherBounds(boundsRef.current);
    const startX = getDockedX(position.side, bounds.viewportWidth);
    const startY = clampLauncherY(position.y, bounds);

    dragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX,
      startY,
      bounds,
      moved: false,
    };
    dragCoordsRef.current = { x: startX, y: startY };

    if (typeof event.currentTarget.setPointerCapture === "function") {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Fallback window listeners handle drag when pointer capture is unavailable (e.g. jsdom).
      }
    }

    detachWindowListeners();
    const move = (e: PointerEvent) => handlePointerMoveEvent(e.clientX, e.clientY, e.pointerId);
    const up = (e: PointerEvent) => finishDrag(e.pointerId, false);
    const cancel = (e: PointerEvent) => finishDrag(e.pointerId, true);
    windowListenersRef.current = { move, up, cancel };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  const handleClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    setSheetOpen(true);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "ArrowUp" &&
      event.key !== "ArrowDown"
    ) {
      return;
    }
    event.preventDefault();
    const bounds = readLauncherBounds(boundsRef.current);

    let nextPosition: LauncherPosition = position;
    let message = "";

    if (event.key === "ArrowLeft") {
      nextPosition = { side: "left", y: clampLauncherY(position.y, bounds) };
      message = feedbackDict.launcherMovedLeft;
    } else if (event.key === "ArrowRight") {
      nextPosition = { side: "right", y: clampLauncherY(position.y, bounds) };
      message = feedbackDict.launcherMovedRight;
    } else if (event.key === "ArrowUp") {
      nextPosition = {
        side: position.side,
        y: clampLauncherY(position.y - KEYBOARD_STEP_PX, bounds),
      };
      message = feedbackDict.launcherMovedUpDown;
    } else {
      nextPosition = {
        side: position.side,
        y: clampLauncherY(position.y + KEYBOARD_STEP_PX, bounds),
      };
      message = feedbackDict.launcherMovedUpDown;
    }

    startSnapAnimation();
    setPosition(nextPosition);
    saveLauncherPosition(nextPosition);
    applyCoordinates(getDockedX(nextPosition.side, bounds.viewportWidth), nextPosition.y);
    announce(message);
  };

  const handleReturnFocus = useCallback(() => {
    const focusLauncher = () => {
      buttonRef.current?.focus();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(focusLauncher);
    } else {
      focusLauncher();
    }
  }, []);

  const isHidden = sheetOpen || otherOverlayOpen;

  return (
    <>
      <div
        ref={boundsRef}
        role={isHidden ? undefined : "region"}
        aria-label={isHidden ? undefined : feedbackDict.launcherLabel}
        data-surface={surface}
        className={cn(
          "pointer-events-none fixed inset-0 z-40 overflow-hidden",
          surface === "storefront"
            ? "feedback-launcher-bounds-storefront"
            : "feedback-launcher-bounds",
        )}
      >
        <button
          ref={buttonRef}
          type="button"
          hidden={isHidden}
          onPointerDown={handlePointerDown}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
          aria-label={feedbackDict.launcherLabel}
          data-testid="feedback-launcher"
          data-side={position.side}
          data-dragging={isDragging ? "true" : "false"}
          className={cn(
            "feedback-launcher-tab bg-primary text-primary-foreground border-primary-foreground/20 pointer-events-auto fixed items-center rounded-full border shadow-md",
            "focus-visible:ring-ring hover:opacity-95 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
            isHidden ? "hidden" : "flex",
            mounted ? "feedback-launcher-positioned" : "top-1/2 right-0 translate-x-2/5",
            isDragging
              ? "cursor-grabbing justify-center"
              : position.side === "left"
                ? "cursor-grab justify-end pr-1.5"
                : "cursor-grab justify-start pl-1.5",
            isSnapping &&
              "transition-transform duration-200 ease-out motion-reduce:transition-none",
          )}
        >
          <MessageSquarePlus className="h-5 w-5 shrink-0" aria-hidden="true" />
        </button>

        <span aria-live="polite" className="sr-only">
          {liveAnnouncement}
        </span>
      </div>

      <FeedbackSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        businessId={businessId}
        surface={surface}
        locale={locale}
        draftStore={draftStore}
        onSubmitAction={onSubmitAction}
        onClosedFocusReturn={handleReturnFocus}
      />
    </>
  );
}
