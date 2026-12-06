import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMockRepositories,
  DEMO_BUSINESS_ID,
  DEMO_MANAGER_USER_ID,
} from "@/lib/repositories/mock";
import {
  removeMyAvatarAction,
  updateMyDisplayNameAction,
  uploadMyAvatarAction,
} from "../profile-actions";

const mockRevalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
}));

const state = vi.hoisted(() => ({
  repos: null as unknown,
  authError: null as Error | null,
  userId: "00000000-0000-4000-8000-000000000002",
  role: "manager" as "owner" | "manager" | "staff",
}));

vi.mock("@/lib/repositories", () => ({
  getRepositories: () => state.repos,
}));

vi.mock("@/features/auth", async () => {
  const { DEMO_BUSINESS_ID: businessId } = await import("@/lib/repositories/mock");
  return {
    requireAuthenticatedAction: vi.fn(async () => {
      if (state.authError) throw state.authError;
      return {
        session: {
          user: {
            id: state.userId,
            email: "manager@example.com",
            name: "Marie Dupont",
            role: state.role,
            businessId,
            avatarUrl: null,
          },
          business: {
            id: businessId,
            name: "Les Saveurs du Continent",
            slug: "les-saveurs-du-continent",
            currency: "EUR" as const,
          },
          expiresAt: "2099-01-01T00:00:00.000Z",
          loginSessionKey: "test-login",
        },
        businessId,
      };
    }),
    requireManagerOrOwnerAction: vi.fn(),
    requireOwnerAction: vi.fn(),
  };
});

const mockSupabaseClient = { id: "fake-client" };
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => mockSupabaseClient),
}));

const mockUploadManagerAvatar = vi.fn();
const mockRemoveManagerAvatar = vi.fn();
vi.mock("@/lib/supabase/storage", () => ({
  uploadManagerAvatar: (...args: unknown[]) => mockUploadManagerAvatar(...args),
  removeManagerAvatar: (...args: unknown[]) => mockRemoveManagerAvatar(...args),
}));

function validWebpDataUrl(): string {
  const bytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  return `data:image/webp;base64,${Buffer.from(bytes).toString("base64")}`;
}

function validAvifDataUrl(): string {
  const bytes = new Uint8Array([
    0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00,
  ]);
  return `data:image/avif;base64,${Buffer.from(bytes).toString("base64")}`;
}

type Repos = ReturnType<typeof createMockRepositories>;
let repos: Repos;

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("DATA_SOURCE", "supabase");
  vi.stubEnv("NODE_ENV", "test");
  repos = createMockRepositories();
  state.repos = repos;
  state.authError = null;
  state.userId = DEMO_MANAGER_USER_ID;
  state.role = "manager";
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("profile-actions (#369)", () => {
  describe("auth enforcement", () => {
    it("propagates auth redirect when unauthenticated across all three actions", async () => {
      state.authError = new Error("NEXT_REDIRECT:/manage/login");
      await expect(updateMyDisplayNameAction({ displayName: "Chef Marie" })).rejects.toThrow(
        "NEXT_REDIRECT",
      );
      await expect(uploadMyAvatarAction({ base64Data: validWebpDataUrl() })).rejects.toThrow(
        "NEXT_REDIRECT",
      );
      await expect(removeMyAvatarAction()).rejects.toThrow("NEXT_REDIRECT");
    });
  });

  describe("updateMyDisplayNameAction", () => {
    it("sends a name-only patch while preserving existing avatarPath", async () => {
      const existingPath = `${DEMO_MANAGER_USER_ID}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
      await repos.members.updateMyProfile(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        avatarPath: existingPath,
      });
      const patchSpy = vi.spyOn(repos.members, "updateMyProfile");

      const res = await updateMyDisplayNameAction({ displayName: "  Le\u0301a   Martin  " });
      expect(res).toEqual({ ok: true, data: { displayName: "Léa Martin" } });
      expect(patchSpy).toHaveBeenCalledWith(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        displayName: "Léa Martin",
      });

      const updated = await repos.members.findByUserId(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID);
      expect(updated?.displayName).toBe("Léa Martin");
      expect(updated?.avatarPath).toBe(existingPath);
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/account");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings");
      expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/more");
    });

    it("rejects empty, 1-char, >50-char and control-char display names", async () => {
      for (const bad of ["", "   ", "x", "e\u0301", "a".repeat(51), "Al\nice"]) {
        const res = await updateMyDisplayNameAction({ displayName: bad });
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.code).toBe("VALIDATION");
      }
    });

    it("allows clearing displayName with null", async () => {
      await repos.members.updateMyProfile(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        displayName: "Chef Léa",
        avatarPath: null,
      });
      const res = await updateMyDisplayNameAction({ displayName: null });
      expect(res).toEqual({ ok: true, data: { displayName: null } });
    });

    it("returns NOT_FOUND when caller has no membership row", async () => {
      state.userId = "99999999-9999-4999-8999-999999999999";
      const res = await updateMyDisplayNameAction({ displayName: "Ghost" });
      expect(res).toMatchObject({ ok: false, code: "NOT_FOUND" });
    });
  });

  describe("uploadMyAvatarAction", () => {
    it("uploads under <auth.uid()>/<uuid>.webp with an avatar-only patch, removes previousAvatarPath best-effort and returns /manage/avatars/ URL", async () => {
      const oldPath = `${DEMO_MANAGER_USER_ID}/11111111-1111-4111-8111-111111111111.png`;
      await repos.members.updateMyProfile(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        displayName: "Marie",
        avatarPath: oldPath,
      });
      const patchSpy = vi.spyOn(repos.members, "updateMyProfile");

      mockUploadManagerAvatar.mockImplementation(async (_client, path: string) => path);
      mockRemoveManagerAvatar.mockResolvedValue(undefined);

      const res = await uploadMyAvatarAction({ base64Data: validWebpDataUrl() });
      const uploadedPath = mockUploadManagerAvatar.mock.calls[0]?.[1] as string;
      expect(res).toEqual({ ok: true, data: { avatarUrl: `/manage/avatars/${uploadedPath}` } });
      expect(patchSpy).toHaveBeenCalledWith(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        avatarPath: uploadedPath,
      });
      expect(uploadedPath.startsWith(`${DEMO_MANAGER_USER_ID}/`)).toBe(true);
      expect(mockRemoveManagerAvatar).toHaveBeenCalledWith(mockSupabaseClient, oldPath);

      const member = await repos.members.findByUserId(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID);
      expect(member?.displayName).toBe("Marie");
      expect(member?.avatarPath).toBe(uploadedPath);
    });

    it("succeeds even if deleting the old object throws (best-effort cleanup)", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const oldPath = `${DEMO_MANAGER_USER_ID}/11111111-1111-4111-8111-111111111111.png`;
      await repos.members.updateMyProfile(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        avatarPath: oldPath,
      });

      mockUploadManagerAvatar.mockImplementation(async (_client, path: string) => path);
      mockRemoveManagerAvatar.mockRejectedValue(new Error("storage hiccup"));

      const res = await uploadMyAvatarAction({ base64Data: validWebpDataUrl() });
      const uploadedPath = mockUploadManagerAvatar.mock.calls[0]?.[1] as string;
      expect(res).toEqual({
        ok: true,
        data: { avatarUrl: `/manage/avatars/${uploadedPath}` },
      });
      warnSpy.mockRestore();
    });

    it("cleans up the newly uploaded object if saving to the database fails", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      mockUploadManagerAvatar.mockImplementation(async (_client, path: string) => path);
      mockRemoveManagerAvatar.mockResolvedValue(undefined);
      vi.spyOn(repos.members, "updateMyProfile").mockRejectedValueOnce(new Error("db fail"));

      const res = await uploadMyAvatarAction({ base64Data: validWebpDataUrl() });
      expect(res).toMatchObject({ ok: false, code: "INTERNAL" });
      const uploadedPath = mockUploadManagerAvatar.mock.calls[0]?.[1] as string;
      expect(mockRemoveManagerAvatar).toHaveBeenCalledWith(mockSupabaseClient, uploadedPath);
      errorSpy.mockRestore();
    });

    it("rejects mismatched magic bytes, AVIF and payloads over 1 MB without touching storage", async () => {
      const badMagic = await uploadMyAvatarAction({
        base64Data: "data:image/png;base64,aGVsbG8=",
      });
      expect(badMagic).toMatchObject({ ok: false, code: "VALIDATION" });

      const avif = await uploadMyAvatarAction({ base64Data: validAvifDataUrl() });
      expect(avif).toMatchObject({ ok: false, code: "VALIDATION" });

      const oversizedBytes = new Uint8Array(1024 * 1024 + 1);
      oversizedBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const oversized = await uploadMyAvatarAction({
        base64Data: `data:image/png;base64,${Buffer.from(oversizedBytes).toString("base64")}`,
      });
      expect(oversized).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(mockUploadManagerAvatar).not.toHaveBeenCalled();
    });

    it("stores inline preview in mock mode and returns the stable /manage/avatars/ URL", async () => {
      vi.stubEnv("DATA_SOURCE", "mock");
      vi.stubEnv("NODE_ENV", "development");
      const dataUrl = validWebpDataUrl();

      const res = await uploadMyAvatarAction({ base64Data: dataUrl });
      const member = await repos.members.findByUserId(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID);
      expect(member?.avatarPath?.startsWith(`${DEMO_MANAGER_USER_ID}/`)).toBe(true);
      expect(res).toEqual({
        ok: true,
        data: { avatarUrl: `/manage/avatars/${member?.avatarPath}` },
      });
      expect(mockUploadManagerAvatar).not.toHaveBeenCalled();
    });
  });

  describe("removeMyAvatarAction", () => {
    it("clears avatarPath and deletes the previous object under own folder best-effort", async () => {
      const oldPath = `${DEMO_MANAGER_USER_ID}/22222222-2222-4222-8222-222222222222.webp`;
      await repos.members.updateMyProfile(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID, {
        displayName: "Chef Marie",
        avatarPath: oldPath,
      });
      mockRemoveManagerAvatar.mockResolvedValue(undefined);

      const res = await removeMyAvatarAction();
      expect(res).toEqual({ ok: true, data: { avatarUrl: null } });

      const member = await repos.members.findByUserId(DEMO_BUSINESS_ID, DEMO_MANAGER_USER_ID);
      expect(member?.displayName).toBe("Chef Marie");
      expect(member?.avatarPath).toBeNull();
      expect(mockRemoveManagerAvatar).toHaveBeenCalledWith(mockSupabaseClient, oldPath);
    });

    it("is idempotent when no avatar is set", async () => {
      const res = await removeMyAvatarAction();
      expect(res).toEqual({ ok: true, data: { avatarUrl: null } });
      expect(mockRemoveManagerAvatar).not.toHaveBeenCalled();
    });

    it("never deletes a storage path outside <auth.uid()>/ even if returned as previousAvatarPath", async () => {
      vi.spyOn(repos.members, "updateMyProfile").mockResolvedValueOnce({
        member: {
          id: "11111111-1111-4111-8111-111111111122",
          businessId: DEMO_BUSINESS_ID,
          userId: DEMO_MANAGER_USER_ID,
          role: "manager",
          displayName: "Marie",
          avatarPath: null,
          createdAt: "2026-08-01T08:00:00.000Z",
        },
        previousAvatarPath:
          "99999999-9999-4999-8999-999999999999/22222222-2222-4222-8222-222222222222.webp",
      });

      const res = await removeMyAvatarAction();
      expect(res).toEqual({ ok: true, data: { avatarUrl: null } });
      expect(mockRemoveManagerAvatar).not.toHaveBeenCalled();
    });
  });
});
