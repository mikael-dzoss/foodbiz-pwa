import { describe, expect, it } from "vitest";
import { getDictionary } from "@/domain/i18n";

describe("manager PREPARING label", () => {
  it("is one wording per locale across orders and dashboard activity", () => {
    expect(getDictionary("fr").orders.status.PREPARING).toBe("En cuisine");
    expect(getDictionary("fr").dashboard.activity.preparing).toBe("En cuisine");
    expect(getDictionary("en").orders.status.PREPARING).toBe(
      getDictionary("en").dashboard.activity.preparing,
    );
  });

  it("uses the short dashboard nav label", () => {
    expect(getDictionary("en").nav.dashboard).toBe("Home");
    expect(getDictionary("fr").nav.dashboard).toBe("Accueil");
  });
});
