import { afterEach, describe, expect, it, vi } from "vitest";
import { isBetaMode } from "../beta";

describe("isBetaMode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns false when BETA_MODE is unset or false", () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("BETA_MODE", "");
    expect(isBetaMode()).toBe(false);

    vi.stubEnv("BETA_MODE", "false");
    expect(isBetaMode()).toBe(false);
  });

  it("returns true when BETA_MODE is true or 1", () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("BETA_MODE", "true");
    expect(isBetaMode()).toBe(true);

    vi.stubEnv("BETA_MODE", "1");
    expect(isBetaMode()).toBe(true);
  });
});
