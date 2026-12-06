"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { getRepositories } from "@/lib/repositories";
import { defineAction } from "@/lib/actions/define-action";
import { ActionError } from "@/lib/actions/types";
import { revalidateStorefrontCatalog } from "@/features/storefront/catalog-data";
import { getOptionalSupabaseUrl, getPublicEnv, getServerEnv } from "@/config/env";
import { parseProductImageDataUrl } from "@/domain/product-image";
import {
  MOCK_BUSINESS_IMAGES_BASE_URL,
  sanitizeBusinessBannerUrl,
  sanitizeBusinessLogoUrl,
} from "@/domain/business-image";
import { storeBusinessImage, removeBusinessImage } from "./business-image-storage";
import {
  updateBusinessProfileSchema,
  updateOrderingSettingsSchema,
  updateOpeningHoursSchema,
  updateHoursExceptionsSchema,
  updatePaymentSettingsSchema,
  updateInventoryFinanceSettingsSchema,
  updateNotificationSettingsSchema,
  saveFirstLoginLocaleSchema,
  updateTourStatusSchema,
  LOCALE_COOKIE,
  defaultOrderPeriodSchema,
  type DefaultOrderPeriodPreset,
  ORDERS_DEFAULT_PERIOD_COOKIE,
  isOwnerRole,
} from "@/domain";

/** Manager pages that show the settings, plus the public storefront (it renders them). */
function revalidateSettings(businessId: string, page: string) {
  revalidatePath(`/manage/settings/${page}`);
  revalidatePath("/manage/settings");
  revalidatePath("/manage");
  revalidateStorefrontCatalog(businessId);
}

function resolveValidatedLogoUrl(
  logoUrl: string | null | undefined,
  currentLogoUrl: string | null | undefined,
  businessId: string,
): string | null | undefined {
  if (logoUrl === undefined) return undefined;
  if (logoUrl === null || logoUrl === "") return null;
  // Unchanged value: allow saving other profile fields without breaking legacy logo URLs.
  if (logoUrl === currentLogoUrl) return logoUrl;

  const isSupabase = getServerEnv().DATA_SOURCE === "supabase";
  const publicBaseUrl = isSupabase
    ? getPublicEnv().NEXT_PUBLIC_SUPABASE_URL
    : (getOptionalSupabaseUrl() ?? MOCK_BUSINESS_IMAGES_BASE_URL);

  const sanitized = sanitizeBusinessLogoUrl(logoUrl, {
    businessId,
    publicBaseUrl,
    // Supabase also accepts a validated data URL here as an unsaved, save-time candidate.
    allowMockDataUrl: true,
  });
  if (!sanitized) {
    throw new ActionError("VALIDATION", "Invalid business logo URL", {
      fieldErrors: { logoUrl: ["Logo URL must point to an uploaded image for this business"] },
    });
  }
  return sanitized;
}

function resolveValidatedBannerUrl(
  bannerUrl: string | null | undefined,
  currentBannerUrl: string | null | undefined,
  businessId: string,
): string | null | undefined {
  if (bannerUrl === undefined) return undefined;
  if (bannerUrl === null || bannerUrl === "") return null;
  if (bannerUrl === currentBannerUrl) return bannerUrl;

  const isSupabase = getServerEnv().DATA_SOURCE === "supabase";
  const publicBaseUrl = isSupabase
    ? getPublicEnv().NEXT_PUBLIC_SUPABASE_URL
    : (getOptionalSupabaseUrl() ?? MOCK_BUSINESS_IMAGES_BASE_URL);

  const sanitized = sanitizeBusinessBannerUrl(bannerUrl, {
    businessId,
    publicBaseUrl,
    allowMockDataUrl: !isSupabase,
  });
  if (!sanitized) {
    throw new ActionError("VALIDATION", "Invalid business banner URL", {
      fieldErrors: { bannerUrl: ["Banner URL must point to an uploaded image for this business"] },
    });
  }
  return sanitized;
}

/** Updates the business profile (name, slug, description, contact channels, logo and banner). */
export const updateBusinessProfileAction = defineAction(
  "updateBusinessProfile",
  { auth: "manager", input: updateBusinessProfileSchema },
  async ({ input, businessId, session }) => {
    const repos = getRepositories();

    // The slug is the public storefront address: only an owner may change it.
    const current = await repos.business.findById(businessId);
    if (!current) throw new ActionError("NOT_FOUND");
    if (current.slug !== input.slug && !isOwnerRole(session.user.role)) {
      throw new ActionError("FORBIDDEN");
    }

    const validatedLogoUrl = resolveValidatedLogoUrl(input.logoUrl, current.logoUrl, businessId);
    const validatedBannerUrl = resolveValidatedBannerUrl(
      input.bannerUrl,
      current.bannerUrl,
      businessId,
    );

    const existingWithSlug = await repos.business.findBySlug(input.slug);
    if (existingWithSlug && existingWithSlug.id !== businessId) {
      throw new ActionError("CONFLICT", "Store web address slug is already taken", {
        fieldErrors: { slug: ["This web address is already in use by another shop"] },
      });
    }

    const pendingLogoDataUrl =
      getServerEnv().DATA_SOURCE === "supabase" && validatedLogoUrl?.startsWith("data:")
        ? validatedLogoUrl
        : null;
    const uploadedLogoUrl = pendingLogoDataUrl
      ? await storeBusinessImage(businessId, "logo", pendingLogoDataUrl)
      : null;
    const persistedLogoUrl = uploadedLogoUrl ?? validatedLogoUrl;

    let updated;
    try {
      updated = await repos.business.update(businessId, {
        name: input.name,
        slug: input.slug,
        description: input.description,
        phone: input.phone,
        email: input.email,
        whatsappNumber: input.whatsappNumber,
        instagramUrl: input.instagramUrl,
        facebookUrl: input.facebookUrl,
        tiktokUrl: input.tiktokUrl,
        address: input.address,
        registrationNumber: input.registrationNumber,
        latitude: input.latitude,
        longitude: input.longitude,
        logoUrl: persistedLogoUrl,
        bannerUrl: validatedBannerUrl,
      });
    } catch (error) {
      if (uploadedLogoUrl) await removeBusinessImage(businessId, "logo", uploadedLogoUrl);
      throw error;
    }

    // A replaced or cleared logo leaves no storage object behind.
    if (persistedLogoUrl !== undefined && current.logoUrl && current.logoUrl !== persistedLogoUrl) {
      await removeBusinessImage(businessId, "logo", current.logoUrl);
    }
    if (
      validatedBannerUrl !== undefined &&
      current.bannerUrl &&
      current.bannerUrl !== validatedBannerUrl
    ) {
      await removeBusinessImage(businessId, "banner", current.bannerUrl);
    }
    revalidateSettings(businessId, "business");
    return updated;
  },
);

/**
 * Banner image upload (#389, #367): validates type,
 * signature and size, stores under the business folder and returns the public URL (the profile
 * save persists it). Mock mode returns the data URL.
 */
export const uploadBusinessImageAction = defineAction(
  "uploadBusinessImage",
  {
    auth: "manager",
    input: z.object({
      kind: z.literal("banner"),
      base64Data: z.string().min(1, "Image data is required"),
    }),
  },
  async ({ input, businessId }) => {
    const image = parseProductImageDataUrl(input.base64Data);
    if (!image.ok) throw new ActionError("VALIDATION", image.error);
    if (getServerEnv().DATA_SOURCE === "supabase") {
      return { imageUrl: await storeBusinessImage(businessId, input.kind, input.base64Data) };
    }
    return { imageUrl: input.base64Data };
  },
);

async function setManagerLocaleCookie(locale: "en" | "fr") {
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 31536000,
    sameSite: "lax",
  });
}

/** Stores the manager's language on their membership and on the current device. */
export const switchLanguageAction = defineAction(
  "switchLanguage",
  { auth: "member", input: saveFirstLoginLocaleSchema },
  async ({ input: locale, businessId, session }) => {
    await getRepositories().business.updateManagerOnboarding(businessId, session.user.id, {
      preferredLocale: locale,
    });
    await setManagerLocaleCookie(locale);
    revalidatePath("/manage");
    return locale;
  },
);

/** Saves the mandatory first-login language choice before the guided tour starts. */
export const completeFirstLoginLocaleAction = defineAction(
  "completeFirstLoginLocale",
  { auth: "member", input: saveFirstLoginLocaleSchema },
  async ({ input: locale, businessId, session }) => {
    const onboarding = await getRepositories().business.updateManagerOnboarding(
      businessId,
      session.user.id,
      { preferredLocale: locale },
    );
    await setManagerLocaleCookie(locale);
    revalidatePath("/manage");
    return onboarding;
  },
);

/** Completes, dismisses or re-arms the per-manager guided tour. */
export const updateManagerTourStatusAction = defineAction(
  "updateManagerTourStatus",
  { auth: "member", input: updateTourStatusSchema },
  async ({ input: tourStatus, businessId, session }) => {
    const onboarding = await getRepositories().business.updateManagerOnboarding(
      businessId,
      session.user.id,
      { tourStatus },
    );
    revalidatePath("/manage");
    revalidatePath("/manage/settings/app-preferences");
    return onboarding;
  },
);

/** Ordering preferences (fulfillment modes, opening hours, lead times, fees). */
export const updateOrderingSettingsAction = defineAction(
  "updateOrderingSettings",
  { auth: "manager", input: updateOrderingSettingsSchema },
  async ({ input, businessId }) => {
    const updated = await getRepositories().business.updateSettings(businessId, input);
    revalidateSettings(businessId, "ordering");
    return updated;
  },
);

/** Structured weekly opening hours, optional exceptions, and optional fallback free-text schedule (#372, #375). */
export const updateOpeningHoursAction = defineAction(
  "updateOpeningHours",
  { auth: "manager", input: updateOpeningHoursSchema },
  async ({ input, businessId }) => {
    const updated = await getRepositories().business.updateSettings(businessId, {
      weeklyHours: input.weeklyHours,
      ...(input.hoursExceptions !== undefined ? { hoursExceptions: input.hoursExceptions } : {}),
      ...(input.openingHours !== undefined ? { openingHours: input.openingHours } : {}),
    });
    revalidateSettings(businessId, "opening-hours");
    revalidatePath("/manage/settings/ordering");
    return updated;
  },
);

/** Exceptional opening/closing days and holiday overrides (#375). */
export const updateHoursExceptionsAction = defineAction(
  "updateHoursExceptions",
  { auth: "manager", input: updateHoursExceptionsSchema },
  async ({ input, businessId }) => {
    const updated = await getRepositories().business.updateSettings(businessId, {
      hoursExceptions: input.hoursExceptions,
    });
    revalidateSettings(businessId, "opening-hours");
    revalidatePath("/manage/settings/ordering");
    return updated;
  },
);

/** Payment identifiers, handover toggles and instructions: owner only (also a database trigger). */
export const updatePaymentSettingsAction = defineAction(
  "updatePaymentSettings",
  { auth: "owner", input: updatePaymentSettingsSchema },
  async ({ input, businessId }) => {
    const updated = await getRepositories().business.updateSettings(businessId, input);
    revalidateSettings(businessId, "payment");
    return updated;
  },
);

/** Inventory and finance settings (low-stock threshold, currency, tax). */
export const updateInventoryFinanceSettingsAction = defineAction(
  "updateInventoryFinanceSettings",
  { auth: "manager", input: updateInventoryFinanceSettingsSchema },
  async ({ input, businessId }) => {
    const updated = await getRepositories().business.updateSettings(businessId, input);
    revalidateSettings(businessId, "inventory-finance");
    return updated;
  },
);

/** Notification and alert settings (in-app alerts, sounds). */
export const updateNotificationSettingsAction = defineAction(
  "updateNotificationSettings",
  { auth: "manager", input: updateNotificationSettingsSchema },
  async ({ input, businessId }) => {
    const updated = await getRepositories().business.updateSettings(businessId, input);
    revalidateSettings(businessId, "notifications");
    return updated;
  },
);

async function setDefaultOrderPeriodCookie(preset: DefaultOrderPeriodPreset) {
  (await cookies()).set(ORDERS_DEFAULT_PERIOD_COOKIE, preset, {
    httpOnly: true,
    path: "/manage",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 31536000,
  });
}

/** Stores the manager's default orders period on the current device. */
export const setDefaultOrderPeriodAction = defineAction(
  "setDefaultOrderPeriod",
  { auth: "member", input: defaultOrderPeriodSchema },
  async ({ input: preset }) => {
    await setDefaultOrderPeriodCookie(preset);
    revalidatePath("/manage/orders");
    revalidatePath("/manage/settings/app-preferences");
    return preset;
  },
);
