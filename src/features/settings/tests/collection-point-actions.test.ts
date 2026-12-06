import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories, DEMO_BUSINESS_ID } from "@/lib/repositories/mock";
import {
  createCollectionPointAction,
  deleteCollectionPointAction,
  reorderCollectionPointsAction,
  setCollectionPointActiveAction,
  updateCollectionPointAction,
} from "../collection-point-actions";

const mockRevalidatePath = vi.fn();
const mockUpdateTag = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string, type?: string) =>
    type ? mockRevalidatePath(path, type) : mockRevalidatePath(path),
  updateTag: (tag: string) => mockUpdateTag(tag),
}));

const state = vi.hoisted(() => ({
  repos: null as unknown,
  role: "manager" as "owner" | "manager" | "staff",
}));
vi.mock("@/lib/repositories", () => ({ getRepositories: () => state.repos }));

vi.mock("@/features/auth", async () => {
  const domainAuth = await vi.importActual<typeof import("@/domain/auth")>("@/domain/auth");
  const { DEMO_BUSINESS_ID: businessId } = await import("@/lib/repositories/mock");
  const requireAuthenticatedAction = vi.fn(async () => ({
    session: {
      user: {
        id: "00000000-0000-4000-8000-000000000002",
        email: "manager@test.com",
        name: "Marie",
        role: state.role,
        businessId,
      },
      business: { id: businessId },
      expiresAt: "2099-01-01T00:00:00.000Z",
    },
    businessId,
  }));
  return {
    requireAuthenticatedAction,
    requireManagerOrOwnerAction: vi.fn(async () => {
      const context = await requireAuthenticatedAction();
      if (!domainAuth.isManagerOrOwnerRole(state.role)) {
        throw new domainAuth.ManagerRequiredError();
      }
      return context;
    }),
    requireOwnerAction: vi.fn(),
  };
});

const location = {
  name: "Gare RER B",
  address: "Place de la gare",
  postcode: "93210",
};

type Repos = ReturnType<typeof createMockRepositories>;
let repos: Repos;

async function seedLocation(extra: Partial<typeof location & { isActive: boolean }> = {}) {
  return repos.collectionPoints.create(DEMO_BUSINESS_ID, { ...location, ...extra });
}

beforeEach(() => {
  vi.clearAllMocks();
  repos = createMockRepositories();
  state.repos = repos;
});

describe("collection point actions", () => {
  it("creates a location with defaults and revalidates the storefront", async () => {
    const res = await createCollectionPointAction(location);
    expect(res).toMatchObject({ ok: true, data: { feeCents: 0, isActive: true, sortOrder: 0 } });
    expect(mockUpdateTag).toHaveBeenCalledWith("storefront-catalog");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/manage/settings/collection-points");
  });

  it("rejects invalid input with field errors", async () => {
    const res = await createCollectionPointAction({ ...location, postcode: "12" });
    expect(res).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { postcode: [expect.any(String)] },
    });
    expect(await repos.collectionPoints.listByBusiness(DEMO_BUSINESS_ID)).toHaveLength(0);
  });

  it("refuses the 21st location", async () => {
    for (let i = 0; i < 20; i++) await seedLocation({ name: `Spot ${i}` });
    const res = await createCollectionPointAction(location);
    expect(res).toMatchObject({ ok: false, code: "CONFLICT", reason: "COLLECTION_POINTS_LIMIT" });
  });

  it("updates fields and returns NOT_FOUND for another business's or unknown id", async () => {
    const created = await seedLocation();
    expect(await updateCollectionPointAction({ id: created.id, feeCents: 150 })).toMatchObject({
      ok: true,
      data: { feeCents: 150, name: "Gare RER B" },
    });
    expect(
      await updateCollectionPointAction({
        id: "99999999-9999-4999-8999-999999999999",
        feeCents: 1,
      }),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("deactivates and deletes the last active point (the storefront then hides the service)", async () => {
    const created = await seedLocation();
    expect(await setCollectionPointActiveAction({ id: created.id, isActive: false })).toMatchObject(
      { ok: true, data: { isActive: false } },
    );
    expect(await updateCollectionPointAction({ id: created.id, isActive: true })).toMatchObject({
      ok: true,
      data: { isActive: true },
    });
    expect(await deleteCollectionPointAction({ id: created.id })).toEqual({
      ok: true,
      data: undefined,
    });
    expect(await repos.collectionPoints.listByBusiness(DEMO_BUSINESS_ID)).toHaveLength(0);
  });

  it("returns NOT_FOUND when toggling or deleting an unknown point", async () => {
    const unknown = "99999999-9999-4999-8999-999999999999";
    expect(await setCollectionPointActiveAction({ id: unknown, isActive: false })).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(await deleteCollectionPointAction({ id: unknown })).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
  });

  it("reorders the locations and rejects unknown ids", async () => {
    const a = await seedLocation({ name: "A" });
    const b = await seedLocation({ name: "B" });
    const res = await reorderCollectionPointsAction({ ids: [b.id, a.id] });
    expect(res).toMatchObject({ ok: true });
    if (res.ok) expect(res.data.map((l) => l.name)).toEqual(["B", "A"]);
    expect(
      await reorderCollectionPointsAction({ ids: ["99999999-9999-4999-8999-999999999999"] }),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await reorderCollectionPointsAction({ ids: [a.id, a.id] })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    // A partial list is rejected: the database function needs the business's full set.
    expect(await reorderCollectionPointsAction({ ids: [a.id] })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
  });

  it("refuses staff on every collection point mutation with FORBIDDEN (#519)", async () => {
    const existing = await seedLocation({ name: "Staff Check" });
    state.role = "staff";
    try {
      const forbidden = { ok: false, code: "FORBIDDEN", reason: "MANAGER_REQUIRED" };
      expect(await createCollectionPointAction(location)).toMatchObject(forbidden);
      expect(await updateCollectionPointAction({ id: existing.id, ...location })).toMatchObject(
        forbidden,
      );
      expect(
        await setCollectionPointActiveAction({ id: existing.id, isActive: false }),
      ).toMatchObject(forbidden);
      expect(await deleteCollectionPointAction({ id: existing.id })).toMatchObject(forbidden);
      expect(await reorderCollectionPointsAction({ ids: [existing.id] })).toMatchObject(forbidden);
    } finally {
      state.role = "manager";
    }
  });
});
