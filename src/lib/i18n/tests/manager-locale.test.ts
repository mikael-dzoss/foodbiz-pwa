import { beforeEach, describe, expect, it, vi } from "vitest";

const { get, getSession, getOnboarding } = vi.hoisted(() => ({
  get: vi.fn(),
  getSession: vi.fn(),
  getOnboarding: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get }) }));
vi.mock("@/lib/auth", () => ({ getManagerSession: getSession }));
vi.mock("@/lib/repositories", () => ({
  getRepositories: () => ({ business: { getManagerOnboarding: getOnboarding } }),
}));
// The suite-wide stub answers English; this file tests the real helper.
vi.mock("@/lib/i18n/manager-locale", async (importOriginal) => importOriginal());

import { getManagerLocale } from "../manager-locale";

describe("getManagerLocale", () => {
  beforeEach(() => {
    get.mockReset();
    getSession.mockReset().mockResolvedValue(null);
    getOnboarding.mockReset();
  });

  it("uses the foodbiz_locale cookie when no manager is signed in", async () => {
    get.mockReturnValue({ value: "fr" });
    expect(await getManagerLocale()).toBe("fr");
    expect(get).toHaveBeenCalledWith("foodbiz_locale");
    expect(getOnboarding).not.toHaveBeenCalled();
  });

  it.each([[undefined], [{ value: "de" }], [{ value: "" }]])(
    "falls back to English for %j without a saved manager preference",
    async (cookie) => {
      get.mockReturnValue(cookie);
      expect(await getManagerLocale()).toBe("en");
    },
  );

  it("restores the saved database preference when the locale cookie is absent", async () => {
    get.mockReturnValue(undefined);
    getSession.mockResolvedValue({
      user: { businessId: "11111111-1111-4111-8111-111111111111", id: "manager-id" },
    });
    getOnboarding.mockResolvedValue({ preferredLocale: "fr", tourStatus: "completed" });

    expect(await getManagerLocale()).toBe("fr");
    expect(getOnboarding).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "manager-id",
    );
  });

  it("fails to English when the saved preference cannot be read during deploy skew", async () => {
    get.mockReturnValue(undefined);
    getSession.mockResolvedValue({
      user: { businessId: "11111111-1111-4111-8111-111111111111", id: "manager-id" },
    });
    getOnboarding.mockRejectedValue(new Error("RPC missing"));

    await expect(getManagerLocale()).resolves.toBe("en");
  });
});
