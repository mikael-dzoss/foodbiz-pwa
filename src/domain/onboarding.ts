import { z } from "zod";
import { supportedLocaleSchema } from "./i18n";

export const tourStatusSchema = z.enum(["pending", "completed", "dismissed"]);
export type TourStatus = z.infer<typeof tourStatusSchema>;

export const managerOnboardingSchema = z.object({
  preferredLocale: supportedLocaleSchema.nullable(),
  tourStatus: tourStatusSchema,
});
export type ManagerOnboarding = z.infer<typeof managerOnboardingSchema>;

export const updateManagerOnboardingSchema = z
  .object({
    preferredLocale: supportedLocaleSchema.optional(),
    tourStatus: tourStatusSchema.optional(),
  })
  .refine((patch) => patch.preferredLocale !== undefined || patch.tourStatus !== undefined, {
    message: "At least one onboarding preference is required",
  });

export type UpdateManagerOnboarding = z.infer<typeof updateManagerOnboardingSchema>;
export const saveFirstLoginLocaleSchema = supportedLocaleSchema;
export const updateTourStatusSchema = tourStatusSchema;

export function resolveInitialOnboardingStep(
  onboarding: ManagerOnboarding,
): "language" | "tour" | "done" {
  if (onboarding.preferredLocale === null) return "language";
  return onboarding.tourStatus === "pending" ? "tour" : "done";
}
