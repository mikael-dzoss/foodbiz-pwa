import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getBusinessProfile,
  getBusinessSettings,
  getBusinessTimeZone,
  getBusinessToday,
  getOrderingSettingsPageData,
} from "../settings-data";

const businessId = "11111111-1111-4111-8111-111111111111";
const repo = vi.hoisted(() => ({
  findById: vi.fn(),
  getSettings: vi.fn(),
}));
const collectionPointsRepo = vi.hoisted(() => ({
  listByBusiness: vi.fn(),
}));
const auth = vi.hoisted(() => ({ requireAuthenticatedAction: vi.fn() }));
vi.mock("@/lib/repositories", () => ({
  getRepositories: () => ({ business: repo, collectionPoints: collectionPointsRepo }),
}));
vi.mock("@/features/auth", () => auth);
vi.mock("@/lib/request-time", () => ({
  getRequestNow: vi.fn(async () => new Date("2026-10-09T22:30:00Z")),
}));

beforeEach(() => {
  vi.resetAllMocks();
  auth.requireAuthenticatedAction.mockResolvedValue({ businessId });
});

describe("settings data", () => {
  it("returns the business profile", async () => {
    repo.findById.mockResolvedValue({ id: businessId, name: "Demo Kitchen" });
    expect(await getBusinessProfile()).toMatchObject({ name: "Demo Kitchen" });
    expect(repo.findById).toHaveBeenCalledWith(businessId);
  });

  it("throws when the business is missing or the read fails (route error state)", async () => {
    repo.findById.mockResolvedValueOnce(null);
    await expect(getBusinessProfile()).rejects.toThrow("Business not found");
    repo.findById.mockRejectedValueOnce(new Error("Offline"));
    await expect(getBusinessProfile()).rejects.toThrow("Offline");
  });

  it("returns stored settings, or defaults before the first save", async () => {
    repo.getSettings.mockResolvedValueOnce({ businessId, lowStockThreshold: 9 });
    expect(await getBusinessSettings()).toMatchObject({ lowStockThreshold: 9 });
    repo.getSettings.mockResolvedValueOnce(null);
    expect(await getBusinessSettings()).toMatchObject({ businessId, lowStockThreshold: 5 });
  });

  it("throws on read failure instead of falling back to defaults", async () => {
    repo.getSettings.mockRejectedValueOnce(new Error("Offline"));
    await expect(getBusinessSettings()).rejects.toThrow("Offline");
  });

  it("returns the business time zone and 'today' on its calendar (#168)", async () => {
    repo.getSettings.mockResolvedValue({ businessId, timezone: "Europe/Paris" });
    // 22:30 UTC on 9 Oct is 00:30 on the 10th in Paris
    expect(await getBusinessToday()).toBe("2026-10-10");
    repo.getSettings.mockResolvedValue({ businessId, timezone: "America/New_York" });
    expect(await getBusinessToday()).toBe("2026-10-09");
  });

  it("falls back to the default zone before the first settings save (#168)", async () => {
    repo.getSettings.mockResolvedValueOnce(null);
    expect(await getBusinessTimeZone()).toBe("Europe/Paris");
  });

  it("loads settings, shop address, and active collection point count for Ordering settings (#416)", async () => {
    repo.findById.mockResolvedValueOnce({
      id: businessId,
      name: "Demo Kitchen",
      address: "  52 Quai de la Rapée  ",
    });
    repo.getSettings.mockResolvedValueOnce({ businessId, deliveryFee: 300 });
    collectionPointsRepo.listByBusiness.mockResolvedValueOnce([{ id: "cp-1" }, { id: "cp-2" }]);

    const data = await getOrderingSettingsPageData();
    expect(collectionPointsRepo.listByBusiness).toHaveBeenCalledWith(businessId, {
      activeOnly: true,
    });
    expect(data).toMatchObject({
      settings: { businessId, deliveryFee: 300 },
      shopAddress: "52 Quai de la Rapée",
      activeCollectionPointCount: 2,
    });
  });
});
