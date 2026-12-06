import { describe, expect, it, vi, beforeEach } from "vitest";
import { requireAuthenticatedAction } from "@/features/auth";
import type { Business, BusinessSettings, ManagerOnboarding } from "@/domain";
import { MAX_BUSINESS_IMAGE_DATA_URL_LENGTH } from "@/domain/business-image";
import { demoBusiness, demoSettings } from "@/lib/repositories/mock/fixtures";
import {
  updateBusinessProfileAction,
  updateOrderingSettingsAction,
  updateOpeningHoursAction,
  updateHoursExceptionsAction,
  updatePaymentSettingsAction,
  updateInventoryFinanceSettingsAction,
  updateNotificationSettingsAction,
  switchLanguageAction,
  setDefaultOrderPeriodAction,
  completeFirstLoginLocaleAction,
  updateManagerTourStatusAction,
  uploadBusinessImageAction,
} from "../actions";

const mockRevalidatePath = vi.fn();
const mockUpdateTag = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string, type?: string) =>
    type ? mockRevalidatePath(path, type) : mockRevalidatePath(path),
  updateTag: (tag: string) => mockUpdateTag(tag),
}));

const storage = vi.hoisted(() => ({ store: vi.fn(), remove: vi.fn() }));
vi.mock("../business-image-storage", () => ({
  storeBusinessImage: storage.store,
  removeBusinessImage: storage.remove,
}));

const mockSetCookie = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    set: mockSetCookie,
  })),
}));

const testBusinessId = "11111111-1111-4111-8111-111111111111";
const otherBusinessId = "99999999-9999-4999-8999-999999999999";

let mockBusiness: Business = structuredClone(demoBusiness);

let mockSettings: BusinessSettings = structuredClone(demoSettings);
let mockOnboarding: ManagerOnboarding = { preferredLocale: "en", tourStatus: "completed" };

const mockBusinessRepo = {
  findById: vi.fn(async (id: string) =>
    id === testBusinessId ? structuredClone(mockBusiness) : null,
  ),
  findBySlug: vi.fn(async (slug: string) => {
    if (slug === mockBusiness.slug) return structuredClone(mockBusiness);
    if (slug === "taken-slug") {
      return {
        ...mockBusiness,
        id: otherBusinessId,
        slug: "taken-slug",
      };
    }
    return null;
  }),
  update: vi.fn(async (id: string, input: Partial<Business>) => {
    if (id !== testBusinessId) throw new Error("Business not found");
    mockBusiness = { ...mockBusiness, ...input, updatedAt: new Date().toISOString() };
    return structuredClone(mockBusiness);
  }),
  getSettings: vi.fn(async (bId: string) =>
    bId === testBusinessId ? structuredClone(mockSettings) : null,
  ),
  updateSettings: vi.fn(async (bId: string, input: Partial<BusinessSettings>) => {
    if (bId !== testBusinessId) throw new Error("Settings not found");
    mockSettings = { ...mockSettings, ...input };
    return structuredClone(mockSettings);
  }),
  getManagerOnboarding: vi.fn(async (businessId: string, userId: string) => {
    if (businessId !== testBusinessId || userId !== "00000000-0000-4000-8000-000000000002") {
      throw new Error("Membership not found");
    }
    return structuredClone(mockOnboarding);
  }),
  updateManagerOnboarding: vi.fn(
    async (businessId: string, userId: string, patch: Partial<ManagerOnboarding>) => {
      if (businessId !== testBusinessId || userId !== "00000000-0000-4000-8000-000000000002") {
        throw new Error("Membership not found");
      }
      mockOnboarding = { ...mockOnboarding, ...patch };
      return structuredClone(mockOnboarding);
    },
  ),
};

vi.mock("@/lib/repositories", () => ({
  getRepositories: () => ({
    business: mockBusinessRepo,
  }),
}));

const authState = vi.hoisted(() => ({ role: "owner" as "owner" | "manager" | "staff" }));

vi.mock("@/features/auth", async () => {
  const domainAuth = await vi.importActual<typeof import("@/domain/auth")>("@/domain/auth");
  const requireAuthenticatedAction = vi.fn(async () => ({
    session: {
      user: {
        id: "00000000-0000-4000-8000-000000000002",
        email: "manager@test.com",
        name: "Marie Dupont",
        role: authState.role,
        businessId: testBusinessId,
      },
      business: {
        id: testBusinessId,
        name: "Les Saveurs du Continent",
        slug: "les-saveurs-du-continent",
        currency: "EUR",
      },
      expiresAt: "2099-01-01T00:00:00.000Z",
    },
    businessId: testBusinessId,
  }));
  return {
    requireAuthenticatedAction,
    requireManagerOrOwnerAction: vi.fn(async () => {
      const context = await requireAuthenticatedAction();
      if (!domainAuth.isManagerOrOwnerRole(context.session.user.role)) {
        throw new domainAuth.ManagerRequiredError();
      }
      return context;
    }),
    requireOwnerAction: vi.fn(async () => {
      const context = await requireAuthenticatedAction();
      if (context.session.user.role !== "owner") throw new domainAuth.OwnerRequiredError();
      return context;
    }),
  };
});

describe("Settings Server Actions", () => {
  beforeEach(() => {
    authState.role = "owner";
    mockOnboarding = { preferredLocale: "en", tourStatus: "completed" };
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  describe("updateBusinessProfileAction", () => {
    it("rejects unauthenticated social link updates", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(
        updateBusinessProfileAction({
          name: "Demo Shop",
          slug: "demo-shop",
          instagramUrl: "https://instagram.com/demoshop",
        }),
      ).rejects.toThrow("Unauthorized");
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();
    });
    it("validates and persists all social links, including clearing them", async () => {
      const links = {
        instagramUrl: "https://instagram.com/demoshop",
        facebookUrl: "https://facebook.com/demoshop",
        tiktokUrl: "https://tiktok.com/@demoshop",
      };
      expect(
        await updateBusinessProfileAction({ name: "Demo Shop", slug: "demo-shop", ...links }),
      ).toMatchObject({ ok: true, data: links });
      expect(
        await updateBusinessProfileAction({
          name: "Demo Shop",
          slug: "demo-shop",
          instagramUrl: "",
          facebookUrl: "",
          tiktokUrl: "",
        }),
      ).toMatchObject({
        ok: true,
        data: { instagramUrl: "", facebookUrl: "", tiktokUrl: "" },
      });
      mockBusinessRepo.update.mockClear();
      expect(
        await updateBusinessProfileAction({
          name: "Demo Shop",
          slug: "demo-shop",
          instagramUrl: "http://example.com",
        }),
      ).toMatchObject({ ok: false, fieldErrors: { instagramUrl: expect.any(Array) } });
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();
    });
    it("successfully updates business profile and revalidates paths", async () => {
      const updateData = {
        name: "Les Grandes Saveurs",
        slug: "les-grandes-saveurs",
        description: "New updated description",
        phone: "+33 1 99 88 77 66",
        email: "contact@example.com",
        whatsappNumber: "+33 6 99 88 77 66",
        address: "10 Rue Oberkampf, 75011 Paris",
        registrationNumber: "SIRET 123 456 789 00001",
        logoUrl: `http://127.0.0.1:54321/storage/v1/object/public/business-images/${testBusinessId}/logo-new.png`,
      };

      const res = await updateBusinessProfileAction(updateData);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.name).toBe("Les Grandes Saveurs");
        expect(res.data.slug).toBe("les-grandes-saveurs");
        expect(res.data.description).toBe("New updated description");
        expect(res.data.registrationNumber).toBe("SIRET 123 456 789 00001");
      }

      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/business");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/[locale]", "layout");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
    });

    it("rejects invalid inputs", async () => {
      const res = await updateBusinessProfileAction({
        name: "", // name is required
        slug: "INVALID SLUG!",
        email: "bad-email",
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.fieldErrors).toBeDefined();
        expect(res.fieldErrors?.name).toBeDefined();
        expect(res.fieldErrors?.slug).toBeDefined();
        expect(res.fieldErrors?.email).toBeDefined();
      }
    });

    it("rejects duplicate slug taken by another business", async () => {
      const res = await updateBusinessProfileAction({
        name: "My Shop",
        slug: "taken-slug",
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.message).toContain("already taken");
        expect(res.fieldErrors?.slug).toBeDefined();
      }
    });

    it("returns NOT_FOUND when the business no longer exists", async () => {
      mockBusinessRepo.findById.mockResolvedValueOnce(null);
      const res = await updateBusinessProfileAction({ name: "Test Name", slug: "test-name" });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe("NOT_FOUND");
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();
    });

    it("handles repository Error exceptions in updateBusinessProfile", async () => {
      mockBusinessRepo.update.mockRejectedValueOnce(new Error("Profile update failed"));
      const res = await updateBusinessProfileAction({
        name: "Test Name",
        slug: "test-name",
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles non-Error exceptions in updateBusinessProfile", async () => {
      mockBusinessRepo.update.mockRejectedValueOnce("Unknown profile failure");
      const res = await updateBusinessProfileAction({
        name: "Test Name",
        slug: "test-name",
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });
  });

  describe("switchLanguageAction", () => {
    it("persists and sets a cookie for supported locale", async () => {
      const res = await switchLanguageAction("fr");
      expect(res.ok).toBe(true);
      expect(mockBusinessRepo.updateManagerOnboarding).toHaveBeenCalledWith(
        testBusinessId,
        "00000000-0000-4000-8000-000000000002",
        { preferredLocale: "fr" },
      );
      expect(mockSetCookie).toHaveBeenCalledWith(
        "foodbiz_locale",
        "fr",
        expect.objectContaining({ path: "/" }),
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
    });

    it("rejects unsupported locale", async () => {
      const res = await switchLanguageAction("de");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.message).toContain("Unsupported locale");
      }
    });

    it("handles exception in switchLanguageAction", async () => {
      mockSetCookie.mockImplementationOnce(() => {
        throw new Error("Cookie failed");
      });
      const res = await switchLanguageAction("fr");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles non-Error exception in switchLanguageAction", async () => {
      mockSetCookie.mockImplementationOnce(() => {
        throw "Cookie error string";
      });
      const res = await switchLanguageAction("fr");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });
  });

  describe("setDefaultOrderPeriodAction (#370)", () => {
    it.each(["today", "this_week", "this_month", "all"] as const)(
      "writes an httpOnly /manage cookie for valid preset %s",
      async (preset) => {
        const res = await setDefaultOrderPeriodAction(preset);
        expect(res).toEqual({ ok: true, data: preset });
        expect(mockSetCookie).toHaveBeenCalledWith(
          "foodbiz_orders_default_period",
          preset,
          expect.objectContaining({
            httpOnly: true,
            path: "/manage",
            sameSite: "lax",
            secure: false,
            maxAge: 31536000,
          }),
        );
        expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/orders");
        expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/app-preferences");
      },
    );

    it("marks the cookie secure in production", async () => {
      vi.stubEnv("NODE_ENV", "production");
      const res = await setDefaultOrderPeriodAction("today");
      expect(res).toEqual({ ok: true, data: "today" });
      expect(mockSetCookie).toHaveBeenCalledWith(
        "foodbiz_orders_default_period",
        "today",
        expect.objectContaining({
          httpOnly: true,
          path: "/manage",
          sameSite: "lax",
          secure: true,
          maxAge: 31536000,
        }),
      );
    });

    it.each(["since", "between", "invalid", "", 123])(
      "rejects invalid input %j without writing a cookie",
      async (bad) => {
        const res = await setDefaultOrderPeriodAction(bad);
        expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
        expect(mockSetCookie).not.toHaveBeenCalled();
      },
    );

    it("rejects unauthenticated callers without writing a cookie", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(setDefaultOrderPeriodAction("today")).rejects.toThrow("Unauthorized");
      expect(mockSetCookie).not.toHaveBeenCalled();
    });

    it("maps cookie-write failures to INTERNAL", async () => {
      mockSetCookie.mockImplementationOnce(() => {
        throw new Error("Cookie failed");
      });
      const res = await setDefaultOrderPeriodAction("today");
      expect(res).toMatchObject({ ok: false, code: "INTERNAL" });
    });
  });

  describe("manager onboarding actions", () => {
    it("completes the first-login locale choice across the database and cookie", async () => {
      mockOnboarding = { preferredLocale: null, tourStatus: "pending" };
      const res = await completeFirstLoginLocaleAction("fr");
      expect(res).toMatchObject({
        ok: true,
        data: { preferredLocale: "fr", tourStatus: "pending" },
      });
      expect(mockSetCookie).toHaveBeenCalledWith(
        "foodbiz_locale",
        "fr",
        expect.objectContaining({ path: "/" }),
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
    });

    it("rejects unsupported first-login locales without writing", async () => {
      const res = await completeFirstLoginLocaleAction("de");
      expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(mockBusinessRepo.updateManagerOnboarding).not.toHaveBeenCalled();
    });

    it("requires authentication to complete the locale choice", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(completeFirstLoginLocaleAction("en")).rejects.toThrow("Unauthorized");
      expect(mockBusinessRepo.updateManagerOnboarding).not.toHaveBeenCalled();
    });

    it("persists tour completion and revalidates onboarding surfaces", async () => {
      const res = await updateManagerTourStatusAction("completed");
      expect(res).toMatchObject({
        ok: true,
        data: { preferredLocale: "en", tourStatus: "completed" },
      });
      expect(mockBusinessRepo.updateManagerOnboarding).toHaveBeenCalledWith(
        testBusinessId,
        "00000000-0000-4000-8000-000000000002",
        { tourStatus: "completed" },
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/app-preferences");
    });

    it("allows dismissing or replaying the tour but rejects invalid status values", async () => {
      expect(await updateManagerTourStatusAction("dismissed")).toMatchObject({ ok: true });
      expect(await updateManagerTourStatusAction("pending")).toMatchObject({ ok: true });
      const res = await updateManagerTourStatusAction("skipped");
      expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(mockBusinessRepo.updateManagerOnboarding).toHaveBeenCalledTimes(2);
    });

    it("requires authentication to update the tour status", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(updateManagerTourStatusAction("completed")).rejects.toThrow("Unauthorized");
      expect(mockBusinessRepo.updateManagerOnboarding).not.toHaveBeenCalled();
    });
  });

  describe("updateOrderingSettingsAction", () => {
    it("updates ordering preferences successfully and revalidates paths", async () => {
      const res = await updateOrderingSettingsAction({
        acceptingOrders: false,
        serviceTypes: {
          pickup: true,
          standardDelivery: false,
          collectionPoint: false,
          dineIn: true,
        },
        openingHours: "Mon-Fri: 09:00 - 18:00",
        orderTimingAsap: true,
        orderTimingScheduled: true,
        orderTimingTimeOptional: false,
        deliveryFee: 500,
        minOrderAmount: 2000,
        leadTimeValue: 1,
        leadTimeUnit: "business_days",
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.acceptingOrders).toBe(false);
        expect(res.data.serviceTypes?.standardDelivery).toBe(false);
        expect(res.data.deliveryFee).toBe(500);
      }

      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/ordering");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
    });

    it("rejects invalid ordering inputs when all fulfillment modes are disabled", async () => {
      const res = await updateOrderingSettingsAction({
        acceptingOrders: true,
        serviceTypes: {
          pickup: false,
          standardDelivery: false,
          collectionPoint: false,
          dineIn: false,
        },
        deliveryFee: -100,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.fieldErrors).toBeDefined();
        expect(res.fieldErrors?.serviceTypes).toBeDefined();
      }
    });

    it("validates and persists a delivery postcode allowlist", async () => {
      const valid = await updateOrderingSettingsAction({
        acceptingOrders: true,
        serviceTypes: {
          pickup: true,
          standardDelivery: true,
          collectionPoint: false,
          dineIn: false,
        },
        deliveryPostcodeAllowlist: ["75*", "94500"],
      });
      expect(valid.ok).toBe(true);
      if (valid.ok) expect(valid.data.deliveryPostcodeAllowlist).toEqual(["75*", "94500"]);

      const invalid = await updateOrderingSettingsAction({
        acceptingOrders: true,
        serviceTypes: {
          pickup: true,
          standardDelivery: true,
          collectionPoint: false,
          dineIn: false,
        },
        deliveryPostcodeAllowlist: ["7*"],
      });
      expect(invalid.ok).toBe(false);
      if (!invalid.ok) expect(invalid.fieldErrors?.deliveryPostcodeAllowlist).toBeDefined();
    });
  });

  describe("updateOrderingSettingsAction time zone (#168)", () => {
    const base = {
      acceptingOrders: true,
      serviceTypes: { pickup: true, standardDelivery: true, collectionPoint: false, dineIn: false },
      deliveryFee: 0,
      minOrderAmount: 0,
    };

    it("persists a valid IANA zone and revalidates the storefront", async () => {
      const res = await updateOrderingSettingsAction({ ...base, timezone: "Africa/Douala" });

      expect(res.ok).toBe(true);
      if (res.ok) expect(res.data.timezone).toBe("Africa/Douala");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
    });

    it("rejects an unknown zone with a field error", async () => {
      const res = await updateOrderingSettingsAction({ ...base, timezone: "Mars/Olympus_Mons" });

      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.fieldErrors?.timezone).toBeDefined();
    });

    it("rejects an unauthenticated caller", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(
        updateOrderingSettingsAction({ ...base, timezone: "Europe/Paris" }),
      ).rejects.toThrow("Unauthorized");
    });
  });

  describe("updateOrderingSettingsAction lead time (#225)", () => {
    const base = {
      acceptingOrders: true,
      serviceTypes: { pickup: true, standardDelivery: true, collectionPoint: false, dineIn: false },
      deliveryFee: 0,
      minOrderAmount: 0,
    };

    it("persists the lead time", async () => {
      const res = await updateOrderingSettingsAction({
        ...base,
        leadTimeValue: 3,
        leadTimeUnit: "hours",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.leadTimeValue).toBe(3);
        expect(res.data.leadTimeUnit).toBe("hours");
      }
    });

    it("rejects an unknown unit and an out-of-range value", async () => {
      const res = await updateOrderingSettingsAction({
        ...base,
        leadTimeValue: 0,
        leadTimeUnit: "weeks",
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.fieldErrors?.leadTimeValue).toBeDefined();
        expect(res.fieldErrors?.leadTimeUnit).toBeDefined();
      }
    });
  });

  describe("updateOpeningHoursAction (#372)", () => {
    const validHours = {
      mon: [],
      tue: [
        { open: "11:30", close: "14:30" },
        { open: "18:00", close: "22:00" },
      ],
      wed: [{ open: "11:30", close: "14:30" }],
      thu: [{ open: "11:30", close: "14:30" }],
      fri: [
        { open: "11:30", close: "14:30" },
        { open: "18:00", close: "24:00" },
      ],
      sat: [
        { open: "00:00", close: "01:00" },
        { open: "11:30", close: "15:00" },
      ],
      sun: [],
    };

    it("persists structured weeklyHours and optional openingHours text and revalidates settings and storefront", async () => {
      const res = await updateOpeningHoursAction({
        weeklyHours: validHours,
        openingHours: "  Mar–Dim 11:30–22:00  ",
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.weeklyHours).toEqual(validHours);
        expect(res.data.openingHours).toBe("Mar–Dim 11:30–22:00");
      }

      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/opening-hours");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/ordering");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(mockUpdateTag).toHaveBeenCalledWith(`storefront-catalog-${testBusinessId}`);
      expect(mockRevalidatePath).toHaveBeenCalledWith("/[locale]", "layout");
    });

    it("clears weeklyHours with null while keeping existing openingHours text when omitted", async () => {
      mockSettings = {
        ...structuredClone(demoSettings),
        openingHours: "Existing fallback text",
        weeklyHours: validHours,
      };

      const res = await updateOpeningHoursAction({ weeklyHours: null });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.weeklyHours).toBeNull();
        expect(res.data.openingHours).toBe("Existing fallback text");
      }
      expect(mockBusinessRepo.updateSettings).toHaveBeenCalledWith(testBusinessId, {
        weeklyHours: null,
      });
    });

    it("allows a manager member to update opening hours and refuses staff (#519)", async () => {
      authState.role = "manager";
      const ok = await updateOpeningHoursAction({ weeklyHours: validHours });
      expect(ok.ok).toBe(true);

      authState.role = "staff";
      const denied = await updateOpeningHoursAction({ weeklyHours: validHours });
      expect(denied).toMatchObject({ ok: false, code: "FORBIDDEN", reason: "MANAGER_REQUIRED" });
    });

    it("rejects invalid weeklyHours and writes nothing", async () => {
      const res = await updateOpeningHoursAction({
        weeklyHours: {
          ...validHours,
          tue: [
            { open: "11:30", close: "14:30" },
            { open: "14:00", close: "18:00" },
          ],
        },
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("VALIDATION");
        expect(res.fieldErrors?.weeklyHours).toBeDefined();
      }
      expect(mockBusinessRepo.updateSettings).not.toHaveBeenCalled();
    });

    it("rejects openingHours text longer than 500 characters", async () => {
      const res = await updateOpeningHoursAction({
        weeklyHours: null,
        openingHours: "x".repeat(501),
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("VALIDATION");
        expect(res.fieldErrors?.openingHours).toBeDefined();
      }
      expect(mockBusinessRepo.updateSettings).not.toHaveBeenCalled();
    });

    it("rejects an unauthenticated caller without writing", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(updateOpeningHoursAction({ weeklyHours: validHours })).rejects.toThrow(
        "Unauthorized",
      );
      expect(mockBusinessRepo.updateSettings).not.toHaveBeenCalled();
    });

    it("maps repository failures to INTERNAL", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce(new Error("DB write failed"));
      const res = await updateOpeningHoursAction({ weeklyHours: validHours });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("persists optional hoursExceptions when provided with weeklyHours", async () => {
      const exceptions = [
        { from: "2026-07-30", to: "2026-08-03", ranges: [], note: "  Congés annuels  " },
      ];
      const res = await updateOpeningHoursAction({
        weeklyHours: validHours,
        hoursExceptions: exceptions,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.hoursExceptions).toEqual([
          { from: "2026-07-30", to: "2026-08-03", ranges: [], note: "Congés annuels" },
        ]);
      }
    });
  });

  describe("updateHoursExceptionsAction (#375)", () => {
    const sampleExceptions = [
      { from: "2026-07-30", to: "2026-08-03", ranges: [], note: "  Congés annuels  " },
      {
        from: "2026-08-15",
        to: "2026-08-15",
        ranges: [{ open: "10:00", close: "14:00" }],
        note: "Ouverture exceptionnelle",
      },
    ];

    it("persists valid exceptions, trims notes, and revalidates settings and storefront", async () => {
      const res = await updateHoursExceptionsAction({ hoursExceptions: sampleExceptions });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.hoursExceptions).toEqual([
          { from: "2026-07-30", to: "2026-08-03", ranges: [], note: "Congés annuels" },
          {
            from: "2026-08-15",
            to: "2026-08-15",
            ranges: [{ open: "10:00", close: "14:00" }],
            note: "Ouverture exceptionnelle",
          },
        ]);
      }

      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/opening-hours");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/ordering");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(mockUpdateTag).toHaveBeenCalledWith(`storefront-catalog-${testBusinessId}`);
      expect(mockRevalidatePath).toHaveBeenCalledWith("/[locale]", "layout");
    });

    it("clears exceptions with [] without altering weeklyHours or openingHours", async () => {
      mockSettings = {
        ...structuredClone(demoSettings),
        openingHours: "Existing text",
        hoursExceptions: sampleExceptions,
      };

      const res = await updateHoursExceptionsAction({ hoursExceptions: [] });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.hoursExceptions).toEqual([]);
        expect(res.data.openingHours).toBe("Existing text");
      }
      expect(mockBusinessRepo.updateSettings).toHaveBeenCalledWith(testBusinessId, {
        hoursExceptions: [],
      });
    });

    it("allows a manager member to update hours exceptions and refuses staff (#519)", async () => {
      authState.role = "manager";
      const ok = await updateHoursExceptionsAction({ hoursExceptions: sampleExceptions });
      expect(ok.ok).toBe(true);

      authState.role = "staff";
      const denied = await updateHoursExceptionsAction({ hoursExceptions: sampleExceptions });
      expect(denied).toMatchObject({ ok: false, code: "FORBIDDEN", reason: "MANAGER_REQUIRED" });
    });

    it("rejects overlapping exceptions and notes over 50 chars without writing", async () => {
      const overlapRes = await updateHoursExceptionsAction({
        hoursExceptions: [
          { from: "2026-08-01", to: "2026-08-05", ranges: [] },
          { from: "2026-08-05", to: "2026-08-07", ranges: [] },
        ],
      });
      expect(overlapRes.ok).toBe(false);
      if (!overlapRes.ok) {
        expect(overlapRes.code).toBe("VALIDATION");
        expect(overlapRes.fieldErrors?.hoursExceptions).toBeDefined();
      }

      const longNoteRes = await updateHoursExceptionsAction({
        hoursExceptions: [
          { from: "2026-08-01", to: "2026-08-01", ranges: [], note: "x".repeat(51) },
        ],
      });
      expect(longNoteRes.ok).toBe(false);
      if (!longNoteRes.ok) {
        expect(longNoteRes.code).toBe("VALIDATION");
        expect(longNoteRes.fieldErrors?.hoursExceptions).toBeDefined();
      }
      expect(mockBusinessRepo.updateSettings).not.toHaveBeenCalled();
    });

    it("rejects an unauthenticated caller without writing", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(
        updateHoursExceptionsAction({ hoursExceptions: sampleExceptions }),
      ).rejects.toThrow("Unauthorized");
      expect(mockBusinessRepo.updateSettings).not.toHaveBeenCalled();
    });

    it("maps repository failures to INTERNAL", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce(new Error("DB write failed"));
      const res = await updateHoursExceptionsAction({ hoursExceptions: sampleExceptions });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });
  });

  describe("updatePaymentSettingsAction", () => {
    it("updates payment settings and revalidates paths", async () => {
      const res = await updatePaymentSettingsAction({
        revolutRevtag: "@pariskitchen",
        weroIdentifier: "+33698765432",
        paymentMethods: {
          cash: true,
          card: false,
          revolut: true,
          wero: false,
        },
        paymentInstructionsEn: "English instructions",
        paymentInstructionsFr: "Instructions francaises",
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.revolutRevtag).toBe("@pariskitchen");
        expect(res.data.paymentMethods?.wero).toBe(false);
      }

      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/payment");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage");
    });

    it("accepts card-only payment settings", async () => {
      const res = await updatePaymentSettingsAction({
        revolutRevtag: "",
        weroIdentifier: "",
        paymentMethods: {
          cash: false,
          card: true,
          revolut: false,
          wero: false,
        },
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.paymentMethods?.card).toBe(true);
      }
    });

    it("rejects when all payment methods are disabled", async () => {
      const res = await updatePaymentSettingsAction({
        revolutRevtag: "@rev",
        paymentMethods: {
          cash: false,
          card: false,
          revolut: false,
          wero: false,
        },
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.fieldErrors?.paymentMethods).toBeDefined();
      }
    });
  });

  describe("updateInventoryFinanceSettingsAction", () => {
    it("updates inventory threshold and tax successfully", async () => {
      const res = await updateInventoryFinanceSettingsAction({
        lowStockThreshold: 10,
        taxPercentage: 20,
        currency: "EUR",
        dateFormat: "YYYY-MM-DD",
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.lowStockThreshold).toBe(10);
        expect(res.data.taxPercentage).toBe(20);
        expect(res.data.dateFormat).toBe("YYYY-MM-DD");
      }

      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/inventory-finance");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
    });

    it("rejects invalid negative thresholds or invalid tax", async () => {
      const res = await updateInventoryFinanceSettingsAction({
        lowStockThreshold: -5,
        taxPercentage: 150,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.fieldErrors?.lowStockThreshold).toBeDefined();
        expect(res.fieldErrors?.taxPercentage).toBeDefined();
      }
    });
  });

  describe("updateNotificationSettingsAction", () => {
    it("updates notification toggles successfully", async () => {
      const res = await updateNotificationSettingsAction({
        notifications: false,
        inAppAlerts: false,
        soundAlerts: false,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.notifications).toBe(false);
        expect(res.data.soundAlerts).toBe(false);
      }

      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/notifications");
      expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
    });

    it("rejects invalid notification input", async () => {
      const res = await updateNotificationSettingsAction({
        notifications: "invalid",
        inAppAlerts: 123,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.fieldErrors).toBeDefined();
      }
    });

    it("handles repository Error exceptions", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce(new Error("Alert save failed"));
      const res = await updateNotificationSettingsAction({
        notifications: true,
        inAppAlerts: true,
        soundAlerts: true,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles non-Error exceptions", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce("Unknown error");
      const res = await updateNotificationSettingsAction({
        notifications: true,
        inAppAlerts: true,
        soundAlerts: true,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });
  });

  describe("actions error branches (catch blocks)", () => {
    it("handles repository Error exceptions in ordering settings", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce(new Error("Ordering write failed"));
      const res = await updateOrderingSettingsAction({
        acceptingOrders: true,
        serviceTypes: {
          pickup: true,
          standardDelivery: true,
          collectionPoint: false,
          dineIn: true,
        },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles non-Error exceptions in ordering settings", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce("Ordering failure");
      const res = await updateOrderingSettingsAction({
        acceptingOrders: true,
        serviceTypes: {
          pickup: true,
          standardDelivery: true,
          collectionPoint: false,
          dineIn: true,
        },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles repository Error exceptions in payment settings", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce(new Error("Payment write failed"));
      const res = await updatePaymentSettingsAction({
        paymentMethods: { cash: true, card: false, revolut: true, wero: true },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles non-Error exceptions in payment settings", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce("Payment failure");
      const res = await updatePaymentSettingsAction({
        paymentMethods: { cash: true, card: false, revolut: true, wero: true },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles repository Error exceptions in inventory & finance settings", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce(new Error("Inventory save error"));
      const res = await updateInventoryFinanceSettingsAction({
        lowStockThreshold: 10,
        taxPercentage: 20,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });

    it("handles non-Error exceptions in inventory & finance settings", async () => {
      mockBusinessRepo.updateSettings.mockRejectedValueOnce("Inventory failure");
      const res = await updateInventoryFinanceSettingsAction({
        lowStockThreshold: 10,
        taxPercentage: 20,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("INTERNAL");
      }
    });
  });

  describe("owner-only settings", () => {
    const paymentInput = {
      revolutRevtag: "@intruder",
      weroIdentifier: "",
      paymentMethods: { cash: true, card: false, revolut: true, wero: true },
      paymentInstructionsEn: "",
      paymentInstructionsFr: "",
    };

    for (const role of ["manager", "staff"] as const) {
      it(`refuses payment settings to a ${role} with the FORBIDDEN code and writes nothing`, async () => {
        authState.role = role;
        expect(await updatePaymentSettingsAction(paymentInput)).toMatchObject({
          ok: false,
          code: "FORBIDDEN",
          message: "Only an owner can do this.",
        });
        expect(mockBusinessRepo.updateSettings).not.toHaveBeenCalled();
      });
    }

    it("refuses a slug change to a manager but lets them edit the rest of the profile", async () => {
      authState.role = "manager";
      const changed = await updateBusinessProfileAction({
        name: demoBusiness.name,
        slug: "another-address",
      });
      expect(changed).toMatchObject({ ok: false, code: "FORBIDDEN" });
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();

      const unchanged = await updateBusinessProfileAction({
        name: "Renamed Shop",
        slug: mockBusiness.slug,
      });
      expect(unchanged.ok).toBe(true);
      expect(mockBusinessRepo.update).toHaveBeenCalled();
    });

    it("refuses all business profile, banner, ordering, inventory and notification settings writes to staff (#519)", async () => {
      authState.role = "staff";
      const forbidden = { ok: false, code: "FORBIDDEN", reason: "MANAGER_REQUIRED" };
      expect(
        await updateBusinessProfileAction({ name: "Renamed Shop", slug: mockBusiness.slug }),
      ).toMatchObject(forbidden);
      expect(
        await uploadBusinessImageAction({
          kind: "banner",
          base64Data: "data:image/png;base64,iVBORw0KGgo=",
        }),
      ).toMatchObject(forbidden);
      expect(await updateOrderingSettingsAction({ acceptingOrders: false })).toMatchObject(
        forbidden,
      );
      expect(await updateInventoryFinanceSettingsAction({ lowStockThreshold: 10 })).toMatchObject(
        forbidden,
      );
      expect(
        await updateNotificationSettingsAction({
          notifications: false,
          inAppAlerts: false,
          soundAlerts: false,
        }),
      ).toMatchObject(forbidden);
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();
      expect(mockBusinessRepo.updateSettings).not.toHaveBeenCalled();
    });

    it("allows staff to update self-service preferences (language, tour, default order period) (#519)", async () => {
      authState.role = "staff";
      expect((await switchLanguageAction("fr")).ok).toBe(true);
      expect((await completeFirstLoginLocaleAction("en")).ok).toBe(true);
      expect((await updateManagerTourStatusAction("completed")).ok).toBe(true);
      expect((await setDefaultOrderPeriodAction("this_week")).ok).toBe(true);
    });

    it("turns a database refusal into the FORBIDDEN code", async () => {
      const { OwnerRequiredError } = await import("@/domain/auth");
      mockBusinessRepo.updateSettings.mockRejectedValueOnce(new OwnerRequiredError());
      expect(await updatePaymentSettingsAction(paymentInput)).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });
    });
  });

  describe("uploadBusinessImageAction", () => {
    const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString("base64")}`;

    it("returns the banner data URL in mock mode", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      const res = await uploadBusinessImageAction({ kind: "banner", base64Data: jpeg });
      expect(res).toMatchObject({ ok: true, data: { imageUrl: jpeg } });
      expect(storage.store).not.toHaveBeenCalled();
    });

    it("stores banners under the caller's business in supabase mode", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      storage.store.mockResolvedValueOnce("https://cdn.example.com/banner.jpg");
      const res = await uploadBusinessImageAction({ kind: "banner", base64Data: jpeg });
      expect(res).toMatchObject({
        ok: true,
        data: { imageUrl: "https://cdn.example.com/banner.jpg" },
      });
      expect(storage.store).toHaveBeenCalledWith(testBusinessId, "banner", jpeg);
    });

    it("rejects unsupported formats, bad payloads and unknown kinds", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      const svg = await uploadBusinessImageAction({
        kind: "banner",
        base64Data: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      });
      expect(svg).toMatchObject({ ok: false, code: "VALIDATION" });
      const junk = await uploadBusinessImageAction({ kind: "banner", base64Data: "nope" });
      expect(junk.ok).toBe(false);
      const deferredLogo = await uploadBusinessImageAction({
        kind: "logo" as "banner",
        base64Data: jpeg,
      });
      expect(deferredLogo.ok).toBe(false);
      const kind = await uploadBusinessImageAction({
        kind: "icon" as "banner",
        base64Data: jpeg,
      });
      expect(kind.ok).toBe(false);
    });

    it("rejects unauthenticated callers", async () => {
      vi.mocked(requireAuthenticatedAction).mockRejectedValueOnce(new Error("Unauthorized"));
      await expect(uploadBusinessImageAction({ kind: "banner", base64Data: jpeg })).rejects.toThrow(
        "Unauthorized",
      );
      expect(storage.store).not.toHaveBeenCalled();
    });
  });

  describe("logo URL validation & orphan cleanup", () => {
    const supabaseUrl = "https://proj.supabase.co";
    const ownLogoUrl = `${supabaseUrl}/storage/v1/object/public/business-images/${testBusinessId}/logo-old.webp`;
    const newOwnLogoUrl = `${supabaseUrl}/storage/v1/object/public/business-images/${testBusinessId}/logo-new.webp`;
    const otherBizLogoUrl = `${supabaseUrl}/storage/v1/object/public/business-images/${otherBusinessId}/logo-evil.webp`;
    const foreignOriginLogoUrl = `https://evil.com/storage/v1/object/public/business-images/${testBusinessId}/logo.webp`;
    const validPngDataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")}`;

    it("uploads a deferred logo candidate only when the profile is saved and replaces the old object", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
      mockBusiness = { ...mockBusiness, logoUrl: ownLogoUrl };
      storage.store.mockResolvedValueOnce(newOwnLogoUrl);

      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: validPngDataUrl,
      });

      expect(res).toMatchObject({ ok: true, data: { logoUrl: newOwnLogoUrl } });
      expect(storage.store).toHaveBeenCalledWith(testBusinessId, "logo", validPngDataUrl);
      expect(storage.remove).toHaveBeenCalledWith(testBusinessId, "logo", ownLogoUrl);
    });

    it("does not persist or clean up when storing the deferred logo fails", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
      storage.store.mockRejectedValueOnce(new Error("Storage upload failed"));

      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: validPngDataUrl,
      });

      expect(res).toMatchObject({ ok: false, code: "INTERNAL" });
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();
      expect(storage.remove).not.toHaveBeenCalled();
    });

    it("removes a just-uploaded logo when saving the profile fails", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
      storage.store.mockResolvedValueOnce(newOwnLogoUrl);
      mockBusinessRepo.update.mockRejectedValueOnce(new Error("Profile update failed"));

      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: validPngDataUrl,
      });

      expect(res).toMatchObject({ ok: false, code: "INTERNAL" });
      expect(storage.remove).toHaveBeenCalledWith(testBusinessId, "logo", newOwnLogoUrl);
    });

    it("rejects foreign origin, cross-business, traversal and javascript URLs in supabase mode without persisting", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

      for (const badUrl of [
        foreignOriginLogoUrl,
        otherBizLogoUrl,
        `${supabaseUrl}/storage/v1/object/public/business-images/${testBusinessId}/../${otherBusinessId}/logo.webp`,
        `${supabaseUrl}/storage/v1/object/public/business-images/${testBusinessId}/logo.webp?x=1`,
        "javascript:alert(1)",
        `//proj.supabase.co/storage/v1/object/public/business-images/${testBusinessId}/logo.webp`,
        "data:image/png;base64,AAAA",
      ]) {
        mockBusinessRepo.update.mockClear();
        const res = await updateBusinessProfileAction({
          name: mockBusiness.name,
          slug: mockBusiness.slug,
          logoUrl: badUrl,
        });
        expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
        expect(mockBusinessRepo.update).not.toHaveBeenCalled();
      }
    });

    it("rejects foreign origin and cross-business URLs in mock mode without persisting", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      for (const badUrl of [
        foreignOriginLogoUrl,
        `http://127.0.0.1:54321/storage/v1/object/public/business-images/${otherBusinessId}/logo.webp`,
        "javascript:alert(1)",
      ]) {
        mockBusinessRepo.update.mockClear();
        const res = await updateBusinessProfileAction({
          name: mockBusiness.name,
          slug: mockBusiness.slug,
          logoUrl: badUrl,
        });
        expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
        expect(mockBusinessRepo.update).not.toHaveBeenCalled();
      }
    });

    it("accepts a valid uploaded data URL in mock mode and allows clearing with null or empty string", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      const saved = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: validPngDataUrl,
      });
      expect(saved).toMatchObject({ ok: true, data: { logoUrl: validPngDataUrl } });
      expect(storage.store).not.toHaveBeenCalled();

      const clearedEmpty = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: "",
      });
      expect(clearedEmpty).toMatchObject({ ok: true, data: { logoUrl: null } });

      const clearedNull = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: null,
      });
      expect(clearedNull).toMatchObject({ ok: true, data: { logoUrl: null } });
    });

    it("accepts own-business public URL in supabase mode and removes the previous logo object when replaced", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

      mockBusiness = { ...mockBusiness, logoUrl: ownLogoUrl };
      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: newOwnLogoUrl,
      });
      expect(res).toMatchObject({ ok: true, data: { logoUrl: newOwnLogoUrl } });
      expect(storage.remove).toHaveBeenCalledWith(testBusinessId, "logo", ownLogoUrl);
    });

    it("keeps the object when the logo is unchanged", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

      mockBusiness = { ...mockBusiness, logoUrl: ownLogoUrl };
      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        logoUrl: ownLogoUrl,
      });
      expect(res.ok).toBe(true);
      expect(storage.remove).not.toHaveBeenCalled();
      expect(storage.store).not.toHaveBeenCalled();
    });

    it("allows saving other profile fields when an unchanged legacy logoUrl is present", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

      const legacyLogo = "https://legacy-cdn.example.com/old-logo.png";
      mockBusiness = { ...mockBusiness, logoUrl: legacyLogo };
      const res = await updateBusinessProfileAction({
        name: "Renamed Shop",
        slug: mockBusiness.slug,
        logoUrl: legacyLogo,
      });
      expect(res).toMatchObject({ ok: true, data: { name: "Renamed Shop", logoUrl: legacyLogo } });
      expect(storage.remove).not.toHaveBeenCalled();
    });
  });
  describe("banner URL validation & orphan cleanup", () => {
    const supabaseUrl = "https://proj.supabase.co";
    const ownBannerUrl = `${supabaseUrl}/storage/v1/object/public/business-images/${testBusinessId}/banner-old.webp`;
    const newOwnBannerUrl = `${supabaseUrl}/storage/v1/object/public/business-images/${testBusinessId}/banner-new.webp`;
    const otherBusinessBannerUrl = `${supabaseUrl}/storage/v1/object/public/business-images/${otherBusinessId}/banner-evil.webp`;

    it("rejects a foreign-business uploaded banner URL without persisting", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        bannerUrl: otherBusinessBannerUrl,
      });

      expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();
    });

    it("rejects an oversized uploaded banner data URL without persisting", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");

      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        bannerUrl: `data:image/png;base64,${"A".repeat(MAX_BUSINESS_IMAGE_DATA_URL_LENGTH)}`,
      });

      expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(mockBusinessRepo.update).not.toHaveBeenCalled();
    });

    it("accepts an own-business banner and removes the previous banner object when replaced", async () => {
      vi.stubEnv("DATA_SOURCE", "supabase");
      vi.stubEnv("STOREFRONT_BUSINESS_ID", testBusinessId);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
      mockBusiness = { ...mockBusiness, bannerUrl: ownBannerUrl };

      const res = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        bannerUrl: newOwnBannerUrl,
      });

      expect(res).toMatchObject({ ok: true, data: { bannerUrl: newOwnBannerUrl } });
      expect(storage.remove).toHaveBeenCalledWith(testBusinessId, "banner", ownBannerUrl);

      const cleared = await updateBusinessProfileAction({
        name: mockBusiness.name,
        slug: mockBusiness.slug,
        bannerUrl: null,
      });
      expect(cleared).toMatchObject({ ok: true, data: { bannerUrl: null } });
      expect(storage.remove).toHaveBeenCalledWith(testBusinessId, "banner", newOwnBannerUrl);
    });
  });
});
