import { describe, expect, it } from "vitest";
import {
  managerOnboardingSchema,
  resolveInitialOnboardingStep,
  saveFirstLoginLocaleSchema,
  updateManagerOnboardingSchema,
  updateTourStatusSchema,
} from "../onboarding";

describe("manager onboarding", () => {
  it("resolves the first-login language, pending tour and finished states", () => {
    expect(resolveInitialOnboardingStep({ preferredLocale: null, tourStatus: "pending" })).toBe(
      "language",
    );
    expect(resolveInitialOnboardingStep({ preferredLocale: "fr", tourStatus: "pending" })).toBe(
      "tour",
    );
    expect(resolveInitialOnboardingStep({ preferredLocale: "fr", tourStatus: "completed" })).toBe(
      "done",
    );
    expect(resolveInitialOnboardingStep({ preferredLocale: "en", tourStatus: "dismissed" })).toBe(
      "done",
    );
  });

  it("validates persisted onboarding state and supported action inputs", () => {
    expect(managerOnboardingSchema.parse({ preferredLocale: null, tourStatus: "pending" })).toEqual(
      {
        preferredLocale: null,
        tourStatus: "pending",
      },
    );
    expect(saveFirstLoginLocaleSchema.parse("fr")).toBe("fr");
    expect(updateTourStatusSchema.parse("dismissed")).toBe("dismissed");
    expect(saveFirstLoginLocaleSchema.safeParse("de").success).toBe(false);
    expect(updateTourStatusSchema.safeParse("skipped").success).toBe(false);
  });

  it("requires at least one valid onboarding update", () => {
    expect(updateManagerOnboardingSchema.safeParse({}).success).toBe(false);
    expect(updateManagerOnboardingSchema.parse({ preferredLocale: "en" })).toEqual({
      preferredLocale: "en",
    });
    expect(updateManagerOnboardingSchema.parse({ tourStatus: "pending" })).toEqual({
      tourStatus: "pending",
    });
  });
});
