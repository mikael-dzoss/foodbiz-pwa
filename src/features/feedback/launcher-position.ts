export const LAUNCHER_SIZE_PX = 48;
/** Fallback insets in px, mirroring `--feedback-launcher-top-offset` (1rem) and `--feedback-launcher-bottom-offset` (5.5rem) in globals.css. */
export const LAUNCHER_FALLBACK_TOP_INSET_PX = 16;
export const LAUNCHER_FALLBACK_BOTTOM_INSET_PX = 88;
export const LAUNCHER_HIDDEN_RATIO = 0.4;
export const LAUNCHER_DRAG_THRESHOLD_PX = 6;
export const LAUNCHER_DEFAULT_Y_RATIO = 0.65;
export const LAUNCHER_STORAGE_KEY = "foodbiz_feedback_launcher_position";

export type LauncherSide = "left" | "right";

export interface LauncherPosition {
  readonly side: LauncherSide;
  readonly y: number;
}

export interface LauncherBounds {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly topInset: number;
  readonly bottomInset: number;
  readonly size?: number;
}

export interface LauncherStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function getVerticalClampRange(bounds: LauncherBounds): { minY: number; maxY: number } {
  const size = bounds.size ?? LAUNCHER_SIZE_PX;
  const minY = Math.max(0, Math.round(bounds.topInset));
  const rawMax = Math.round(bounds.viewportHeight - bounds.bottomInset - size);
  const maxY = Math.max(minY, rawMax);
  return { minY, maxY };
}

export function clampLauncherY(y: number, bounds: LauncherBounds): number {
  const { minY, maxY } = getVerticalClampRange(bounds);
  if (!Number.isFinite(y)) {
    const fallback = Math.round(bounds.viewportHeight * LAUNCHER_DEFAULT_Y_RATIO);
    return Math.min(maxY, Math.max(minY, fallback));
  }
  return Math.min(maxY, Math.max(minY, Math.round(y)));
}

export function getDockedX(
  side: LauncherSide,
  viewportWidth: number,
  size = LAUNCHER_SIZE_PX,
): number {
  const hiddenOffset = size * LAUNCHER_HIDDEN_RATIO;
  if (side === "left") {
    return -hiddenOffset;
  }
  return Math.max(0, viewportWidth - size) + hiddenOffset;
}

export function clampDragCoords(
  x: number,
  y: number,
  bounds: LauncherBounds,
): { x: number; y: number } {
  const size = bounds.size ?? LAUNCHER_SIZE_PX;
  const minX = -size * LAUNCHER_HIDDEN_RATIO;
  const maxX = Math.max(minX, bounds.viewportWidth - size * (1 - LAUNCHER_HIDDEN_RATIO));
  return {
    x: Math.min(maxX, Math.max(minX, x)),
    y: clampLauncherY(y, bounds),
  };
}

export function snapToNearestSide(
  centerX: number,
  y: number,
  bounds: LauncherBounds,
): LauncherPosition {
  const side: LauncherSide = centerX < bounds.viewportWidth / 2 ? "left" : "right";
  return {
    side,
    y: clampLauncherY(y, bounds),
  };
}

export function isDragMovement(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  threshold = LAUNCHER_DRAG_THRESHOLD_PX,
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) > threshold;
}

export function defaultLauncherPosition(bounds: LauncherBounds): LauncherPosition {
  return {
    side: "right",
    y: clampLauncherY(Math.round(bounds.viewportHeight * LAUNCHER_DEFAULT_Y_RATIO), bounds),
  };
}

function resolveStorage(storage?: LauncherStorageLike | null): LauncherStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadLauncherPosition(
  bounds: LauncherBounds,
  storage?: LauncherStorageLike | null,
): LauncherPosition {
  const fallback = defaultLauncherPosition(bounds);
  const store = resolveStorage(storage);
  if (!store) return fallback;

  try {
    const raw = store.getItem(LAUNCHER_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<{ side: unknown; y: unknown }>;
    const side: LauncherSide =
      parsed.side === "left" || parsed.side === "right" ? parsed.side : "right";
    const y = typeof parsed.y === "number" ? clampLauncherY(parsed.y, bounds) : fallback.y;
    return { side, y };
  } catch {
    return fallback;
  }
}

export function saveLauncherPosition(
  position: LauncherPosition,
  storage?: LauncherStorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(LAUNCHER_STORAGE_KEY, JSON.stringify({ side: position.side, y: position.y }));
  } catch {
    // Ignore quota or restricted storage errors.
  }
}
