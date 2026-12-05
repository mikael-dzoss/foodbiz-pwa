import { describe, expect, it } from "vitest";
import {
  ALLOWED_MANAGER_AVATAR_MIME_TYPES,
  MANAGER_AVATARS_BUCKET,
  MANAGER_AVATAR_CACHE_MAX_AGE_SECONDS,
  MANAGER_AVATAR_ROUTE_PREFIX,
  MAX_MANAGER_AVATAR_BYTES,
  buildManagerAvatarPath,
  buildManagerAvatarUrl,
  businessMemberSchema,
  getManagerInitials,
  isOwnManagerAvatarPath,
  managerAvatarPathSchema,
  managerDisplayNameSchema,
  parseManagerAvatarDataUrl,
  updateManagerDisplayNameSchema,
  uploadManagerAvatarSchema,
} from "../business";
import { GUEST_NAME_MAX_LENGTH, GUEST_NAME_MIN_LENGTH } from "../guest";
import { profileCopy } from "../i18n/areas/profile";

const userA = "a1111111-1111-4111-8111-111111111111";
const userB = "b2222222-2222-4222-8222-222222222222";
const fileUuid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const businessId = "33333333-3333-4333-8333-333333333333";
const memberId = "44444444-4444-4444-8444-444444444444";
const isoNow = "2026-12-05T12:00:00.000Z";

function makePngDataUrl(extraBytes = 0): string {
  const header = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const bytes = new Uint8Array(header.length + extraBytes);
  bytes.set(header);
  return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
}

function makeWebpDataUrl(): string {
  const bytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  return `data:image/webp;base64,${Buffer.from(bytes).toString("base64")}`;
}

function makeJpegDataUrl(): string {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;
}

function makeAvifDataUrl(): string {
  const bytes = new Uint8Array([
    0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00,
  ]);
  return `data:image/avif;base64,${Buffer.from(bytes).toString("base64")}`;
}

describe("domain: manager profile (#369)", () => {
  it("exports expected private bucket constants and route URL builder", () => {
    expect(MANAGER_AVATARS_BUCKET).toBe("manager-avatars");
    expect(MAX_MANAGER_AVATAR_BYTES).toBe(1024 * 1024);
    expect(MANAGER_AVATAR_CACHE_MAX_AGE_SECONDS).toBe(3600);
    expect(MANAGER_AVATAR_ROUTE_PREFIX).toBe("/manage/avatars/");
    expect(ALLOWED_MANAGER_AVATAR_MIME_TYPES).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(buildManagerAvatarUrl(`${userA}/${fileUuid}.webp`)).toBe(
      `/manage/avatars/${userA}/${fileUuid}.webp`,
    );
    expect(() => buildManagerAvatarUrl("https://evil.example/a.webp")).toThrow();
  });

  it("pins EN and FR profile copy limits to domain constants", () => {
    const maxMb = String(MAX_MANAGER_AVATAR_BYTES / (1024 * 1024));
    const min = String(GUEST_NAME_MIN_LENGTH);
    const max = String(GUEST_NAME_MAX_LENGTH);

    for (const copy of [profileCopy.en, profileCopy.fr]) {
      expect(copy.displayNameHint).toContain(min);
      expect(copy.displayNameHint).toContain(max);
      expect(copy.displayNameErrorLength).toContain(min);
      expect(copy.displayNameErrorLength).toContain(max);
      expect(copy.photoHint).toContain(maxMb);
      expect(copy.photoError).toContain(maxMb);
    }
  });

  describe("managerDisplayNameSchema", () => {
    it("trims, collapses whitespace and normalizes NFD input to NFC", () => {
      expect(managerDisplayNameSchema.parse("  Le\u0301a   Martin  ")).toBe("Léa Martin");
      expect(managerDisplayNameSchema.parse("McDonald's-van der Berg")).toBe(
        "McDonald's-van der Berg",
      );
      expect(managerDisplayNameSchema.parse(`${"a".repeat(49)}e\u0301`)).toBe(`${"a".repeat(49)}é`);
    });

    it("rejects empty, too short, too long, control characters and lone surrogates", () => {
      expect(managerDisplayNameSchema.safeParse("").success).toBe(false);
      expect(managerDisplayNameSchema.safeParse("   ").success).toBe(false);
      expect(managerDisplayNameSchema.safeParse("a").success).toBe(false);
      expect(managerDisplayNameSchema.safeParse("e\u0301").success).toBe(false);
      expect(managerDisplayNameSchema.safeParse("a".repeat(51)).success).toBe(false);
      expect(managerDisplayNameSchema.safeParse("Al\nice").success).toBe(false);
      expect(managerDisplayNameSchema.safeParse("Al\u009fice").success).toBe(false);
      expect(managerDisplayNameSchema.safeParse("Al\uD800ice").success).toBe(false);
    });
  });

  describe("avatar path helpers", () => {
    it("builds and accepts valid own-folder UUID paths", () => {
      const built = buildManagerAvatarPath(userA.toUpperCase(), fileUuid.toUpperCase(), "WEBP");
      expect(built).toBe(`${userA}/${fileUuid}.webp`);
      expect(managerAvatarPathSchema.safeParse(built).success).toBe(true);
      expect(isOwnManagerAvatarPath(built, userA)).toBe(true);
      expect(isOwnManagerAvatarPath(built, userB)).toBe(false);
    });

    it.each([
      ["full URL", `https://example.supabase.co/storage/v1/object/sign/${userA}/${fileUuid}.png`],
      ["root file", `${fileUuid}.png`],
      ["nested folder", `${userA}/sub/${fileUuid}.png`],
      ["path traversal", `${userA}/../${userB}/${fileUuid}.png`],
      ["uppercase folder", `${userA.toUpperCase()}/${fileUuid}.png`],
      ["uppercase file", `${userA}/${fileUuid.toUpperCase()}.png`],
      ["disallowed extension svg", `${userA}/${fileUuid}.svg`],
      ["disallowed extension avif", `${userA}/${fileUuid}.avif`],
      ["non-uuid filename", `${userA}/avatar.png`],
      ["query string", `${userA}/${fileUuid}.png?token=abc`],
      ["empty string", ""],
    ])("rejects invalid avatar path: %s", (_label, candidate) => {
      expect(managerAvatarPathSchema.safeParse(candidate).success).toBe(false);
      expect(isOwnManagerAvatarPath(candidate, userA)).toBe(false);
    });
  });

  describe("parseManagerAvatarDataUrl", () => {
    it("accepts JPEG, PNG and WebP payloads with matching magic bytes up to 1 MB", () => {
      expect(parseManagerAvatarDataUrl(makeJpegDataUrl())).toMatchObject({
        ok: true,
        mimeType: "image/jpeg",
        extension: "jpg",
      });
      expect(parseManagerAvatarDataUrl(makePngDataUrl())).toMatchObject({
        ok: true,
        mimeType: "image/png",
        extension: "png",
      });
      expect(parseManagerAvatarDataUrl(makeWebpDataUrl())).toMatchObject({
        ok: true,
        mimeType: "image/webp",
        extension: "webp",
      });
      expect(parseManagerAvatarDataUrl(makePngDataUrl(MAX_MANAGER_AVATAR_BYTES - 8)).ok).toBe(true);
    });

    it("rejects AVIF, mismatched magic bytes, invalid URLs and files over 1 MB", () => {
      expect(parseManagerAvatarDataUrl(makeAvifDataUrl()).ok).toBe(false);
      expect(parseManagerAvatarDataUrl("data:image/png;base64,aGVsbG8=").ok).toBe(false);
      expect(parseManagerAvatarDataUrl("https://evil.example/a.png").ok).toBe(false);
      expect(parseManagerAvatarDataUrl(makePngDataUrl(MAX_MANAGER_AVATAR_BYTES - 7)).ok).toBe(
        false,
      );
    });
  });

  describe("businessMemberSchema", () => {
    it("defaults displayName and avatarPath to null when omitted", () => {
      const parsed = businessMemberSchema.parse({
        id: memberId,
        businessId,
        userId: userA,
        role: "manager",
        createdAt: isoNow,
      });
      expect(parsed.displayName).toBeNull();
      expect(parsed.avatarPath).toBeNull();
    });

    it("accepts valid displayName and own avatarPath, rejecting foreign avatarPath", () => {
      const valid = businessMemberSchema.parse({
        id: memberId,
        businessId,
        userId: userA,
        role: "owner",
        displayName: "  Marie  Dupont ",
        avatarPath: `${userA}/${fileUuid}.webp`,
        createdAt: isoNow,
      });
      expect(valid.displayName).toBe("Marie Dupont");
      expect(valid.avatarPath).toBe(`${userA}/${fileUuid}.webp`);

      const foreign = businessMemberSchema.safeParse({
        id: memberId,
        businessId,
        userId: userA,
        role: "owner",
        displayName: "Marie Dupont",
        avatarPath: `${userB}/${fileUuid}.webp`,
        createdAt: isoNow,
      });
      expect(foreign.success).toBe(false);
    });
  });

  describe("action input schemas and initials", () => {
    it("validates updateManagerDisplayNameSchema (nullable, rejects empty string)", () => {
      expect(updateManagerDisplayNameSchema.parse({ displayName: "Marie" })).toEqual({
        displayName: "Marie",
      });
      expect(updateManagerDisplayNameSchema.parse({ displayName: null })).toEqual({
        displayName: null,
      });
      expect(updateManagerDisplayNameSchema.safeParse({ displayName: "" }).success).toBe(false);
    });

    it("validates uploadManagerAvatarSchema bounds", () => {
      expect(uploadManagerAvatarSchema.safeParse({ base64Data: "" }).success).toBe(false);
      expect(uploadManagerAvatarSchema.safeParse({ base64Data: makePngDataUrl() }).success).toBe(
        true,
      );
      expect(
        uploadManagerAvatarSchema.safeParse({ base64Data: "a".repeat(1_500_000) }).success,
      ).toBe(false);
    });

    it("computes initials safely across single, multi-word, accented and empty names", () => {
      expect(getManagerInitials("Marie Dupont")).toBe("MD");
      expect(getManagerInitials("Marie")).toBe("M");
      expect(getManagerInitials("  léa  anne  martin ")).toBe("LM");
      expect(getManagerInitials("chef@example.com")).toBe("C");
      expect(getManagerInitials("   ")).toBe("M");
    });
  });
});
