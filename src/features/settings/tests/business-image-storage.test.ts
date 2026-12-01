import { beforeEach, describe, expect, it, vi } from "vitest";
import { removeBusinessImage } from "../business-image-storage";

const mockDelete = vi.fn();
const mockClient = {};

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => mockClient),
}));

vi.mock("@/lib/supabase/storage", () => ({
  uploadBusinessImage: vi.fn(),
  deleteBusinessImage: (...args: unknown[]) => mockDelete(...args),
}));

const BIZ = "11111111-1111-4111-8111-111111111111";
const SUPABASE_URL = "https://proj.supabase.co";

describe("removeBusinessImage", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("deletes an own-business object on the configured Supabase origin", async () => {
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("STOREFRONT_BUSINESS_ID", BIZ);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

    await removeBusinessImage(
      BIZ,
      "logo",
      `${SUPABASE_URL}/storage/v1/object/public/business-images/${BIZ}/logo-old.webp`,
    );

    expect(mockDelete).toHaveBeenCalledWith(mockClient, `${BIZ}/logo-old.webp`);
  });

  it("refuses to delete a foreign-origin URL even if its path matches the caller's business", async () => {
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("STOREFRONT_BUSINESS_ID", BIZ);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

    await removeBusinessImage(
      BIZ,
      "logo",
      `https://evil.com/storage/v1/object/public/business-images/${BIZ}/logo-old.webp`,
    );

    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("refuses to delete a banner object when removing the logo (prevents kind aliasing)", async () => {
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("STOREFRONT_BUSINESS_ID", BIZ);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

    await removeBusinessImage(
      BIZ,
      "logo",
      `${SUPABASE_URL}/storage/v1/object/public/business-images/${BIZ}/banner-old.webp`,
    );

    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("is a no-op in mock mode", async () => {
    vi.stubEnv("DATA_SOURCE", "mock");

    await removeBusinessImage(
      BIZ,
      "logo",
      `${SUPABASE_URL}/storage/v1/object/public/business-images/${BIZ}/logo-old.webp`,
    );

    expect(mockDelete).not.toHaveBeenCalled();
  });
});
