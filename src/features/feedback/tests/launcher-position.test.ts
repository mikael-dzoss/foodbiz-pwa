import { describe, expect, it } from "vitest";
import {
  LAUNCHER_HIDDEN_RATIO,
  LAUNCHER_SIZE_PX,
  LAUNCHER_STORAGE_KEY,
  clampDragCoords,
  clampLauncherY,
  defaultLauncherPosition,
  getDockedX,
  getVerticalClampRange,
  isDragMovement,
  loadLauncherPosition,
  saveLauncherPosition,
  snapToNearestSide,
  type LauncherBounds,
  type LauncherStorageLike,
} from "../launcher-position";

const BOUNDS: LauncherBounds = {
  viewportWidth: 390,
  viewportHeight: 844,
  topInset: 24,
  bottomInset: 136,
  size: LAUNCHER_SIZE_PX,
};

describe("feedback launcher positioning (#516)", () => {
  it("clamps vertical Y between top safe area and bottom nav/cart bar clearance", () => {
    const range = getVerticalClampRange(BOUNDS);
    expect(range).toEqual({ minY: 24, maxY: 844 - 136 - 48 });

    expect(clampLauncherY(-50, BOUNDS)).toBe(24);
    expect(clampLauncherY(900, BOUNDS)).toBe(660);
    expect(clampLauncherY(320.6, BOUNDS)).toBe(321);
    expect(clampLauncherY(Number.NaN, BOUNDS)).toBe(Math.round(844 * 0.65));
  });

  it("computes docked X offsets with ~40% of the 48 px circle off-screen", () => {
    const offscreen = LAUNCHER_SIZE_PX * LAUNCHER_HIDDEN_RATIO;
    expect(getDockedX("left", 390)).toBeCloseTo(-offscreen);
    expect(getDockedX("right", 390)).toBeCloseTo(390 - LAUNCHER_SIZE_PX + offscreen);
  });

  it("clamps drag coordinates in both axes and snaps to the nearest horizontal edge", () => {
    expect(clampDragCoords(-100, -20, BOUNDS)).toEqual({
      x: -LAUNCHER_SIZE_PX * LAUNCHER_HIDDEN_RATIO,
      y: 24,
    });
    expect(clampDragCoords(500, 1000, BOUNDS)).toEqual({
      x: 390 - LAUNCHER_SIZE_PX * (1 - LAUNCHER_HIDDEN_RATIO),
      y: 660,
    });

    expect(snapToNearestSide(100, 280, BOUNDS)).toEqual({ side: "left", y: 280 });
    expect(snapToNearestSide(250, 999, BOUNDS)).toEqual({ side: "right", y: 660 });
  });

  it("distinguishes taps from drags using the movement threshold", () => {
    expect(isDragMovement(100, 200, 102, 203)).toBe(false);
    expect(isDragMovement(100, 200, 115, 200)).toBe(true);
    expect(isDragMovement(100, 200, 100, 212)).toBe(true);
  });

  it("persists and restores side + clamped Y from storage safely", () => {
    const map = new Map<string, string>();
    const storage: LauncherStorageLike = {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
    };

    expect(loadLauncherPosition(BOUNDS, storage)).toEqual(defaultLauncherPosition(BOUNDS));

    saveLauncherPosition({ side: "left", y: 950 }, storage);
    expect(JSON.parse(map.get(LAUNCHER_STORAGE_KEY)!)).toEqual({ side: "left", y: 950 });
    expect(loadLauncherPosition(BOUNDS, storage)).toEqual({ side: "left", y: 660 });

    // Malformed JSON or invalid fields fall back cleanly
    map.set(LAUNCHER_STORAGE_KEY, "{broken-json");
    expect(loadLauncherPosition(BOUNDS, storage)).toEqual(defaultLauncherPosition(BOUNDS));

    map.set(LAUNCHER_STORAGE_KEY, JSON.stringify({ side: "top", y: "not-a-number" }));
    expect(loadLauncherPosition(BOUNDS, storage)).toEqual(defaultLauncherPosition(BOUNDS));

    // Null or throwing storage is tolerated
    expect(loadLauncherPosition(BOUNDS, null)).toEqual(defaultLauncherPosition(BOUNDS));
    expect(() => saveLauncherPosition({ side: "left", y: 200 }, null)).not.toThrow();

    const throwingStorage: LauncherStorageLike = {
      getItem: () => {
        throw new Error("Blocked");
      },
      setItem: () => {
        throw new Error("Quota");
      },
    };
    expect(loadLauncherPosition(BOUNDS, throwingStorage)).toEqual(defaultLauncherPosition(BOUNDS));
    expect(() => saveLauncherPosition({ side: "right", y: 300 }, throwingStorage)).not.toThrow();
  });
});
