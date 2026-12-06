"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createCollectionPointSchema,
  MAX_COLLECTION_POINTS,
  reorderCollectionPointsSchema,
  updateCollectionPointSchema,
} from "@/domain/collection-point";
import { uuidSchema } from "@/domain/common";
import { defineAction } from "@/lib/actions/define-action";
import { ActionError } from "@/lib/actions/types";
import { getRepositories } from "@/lib/repositories";
import { revalidateStorefrontCatalog } from "@/features/storefront/catalog-data";

/** Reasons the UI maps to localized copy (`common.actionReasons`). */
const COLLECTION_POINTS_LIMIT = "COLLECTION_POINTS_LIMIT";

/** Manager pages that show collection points, plus the public storefront (it renders them). */
function revalidateCollectionPoints(businessId: string) {
  revalidatePath("/manage/settings/collection-points");
  revalidatePath("/manage/settings/ordering");
  revalidatePath("/manage/settings");
  revalidateStorefrontCatalog(businessId);
}

async function loadCollectionPoints(businessId: string) {
  const repos = getRepositories();
  const points = await repos.collectionPoints.listByBusiness(businessId);
  return { repos, points };
}

export const createCollectionPointAction = defineAction(
  "createCollectionPoint",
  { auth: "manager", input: createCollectionPointSchema },
  async ({ input, businessId }) => {
    const { repos, points } = await loadCollectionPoints(businessId);
    if (points.length >= MAX_COLLECTION_POINTS) {
      throw new ActionError("CONFLICT", "Collection point limit reached", {
        reason: COLLECTION_POINTS_LIMIT,
      });
    }
    const created = await repos.collectionPoints.create(businessId, input);
    revalidateCollectionPoints(businessId);
    return created;
  },
);

export const updateCollectionPointAction = defineAction(
  "updateCollectionPoint",
  { auth: "manager", input: updateCollectionPointSchema },
  async ({ input, businessId }) => {
    const { id, ...patch } = input;
    const { repos, points } = await loadCollectionPoints(businessId);
    const current = points.find((point) => point.id === id);
    if (!current) throw new ActionError("NOT_FOUND");
    const updated = await repos.collectionPoints.update(businessId, id, patch);
    revalidateCollectionPoints(businessId);
    return updated;
  },
);

export const setCollectionPointActiveAction = defineAction(
  "setCollectionPointActive",
  { auth: "manager", input: z.object({ id: uuidSchema, isActive: z.boolean() }) },
  async ({ input, businessId }) => {
    const { repos, points } = await loadCollectionPoints(businessId);
    const current = points.find((point) => point.id === input.id);
    if (!current) throw new ActionError("NOT_FOUND");
    const updated = await repos.collectionPoints.update(businessId, input.id, {
      isActive: input.isActive,
    });
    revalidateCollectionPoints(businessId);
    return updated;
  },
);

export const deleteCollectionPointAction = defineAction(
  "deleteCollectionPoint",
  { auth: "manager", input: z.object({ id: uuidSchema }) },
  async ({ input, businessId }) => {
    const { repos, points } = await loadCollectionPoints(businessId);
    const current = points.find((point) => point.id === input.id);
    if (!current) throw new ActionError("NOT_FOUND");
    await repos.collectionPoints.delete(businessId, input.id);
    revalidateCollectionPoints(businessId);
  },
);

export const reorderCollectionPointsAction = defineAction(
  "reorderCollectionPoints",
  { auth: "manager", input: reorderCollectionPointsSchema },
  async ({ input, businessId }) => {
    const { repos, points } = await loadCollectionPoints(businessId);
    const known = new Set(points.map((point) => point.id));
    if (!input.ids.every((id) => known.has(id))) throw new ActionError("NOT_FOUND");
    // The database function needs the business's full set; reject a partial list early.
    if (input.ids.length !== known.size) throw new ActionError("VALIDATION");
    const reordered = await repos.collectionPoints.reorder(businessId, input.ids);
    revalidateCollectionPoints(businessId);
    return reordered;
  },
);
