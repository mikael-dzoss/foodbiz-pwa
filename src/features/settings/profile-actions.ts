"use server";

import { revalidatePath } from "next/cache";
import { getServerEnv } from "@/config/env";
import {
  buildManagerAvatarPath,
  isOwnManagerAvatarPath,
  parseManagerAvatarDataUrl,
  updateManagerDisplayNameSchema,
  uploadManagerAvatarSchema,
} from "@/domain/business";
import { defineAction } from "@/lib/actions/define-action";
import { ActionError } from "@/lib/actions/types";
import { logEvent } from "@/lib/log";
import { getRepositories } from "@/lib/repositories";
import {
  deleteMockManagerAvatarPreview,
  setMockManagerAvatarPreview,
} from "@/lib/repositories/mock";
import { createClient } from "@/lib/supabase/server";
import {
  createManagerAvatarSignedUrl,
  removeManagerAvatar,
  uploadManagerAvatar,
} from "@/lib/supabase/storage";

function revalidateProfilePaths(): void {
  revalidatePath("/manage/settings/account");
  revalidatePath("/manage/settings");
  revalidatePath("/manage/more");
}

async function removeOwnAvatarBestEffort(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  path: string | null | undefined,
) {
  if (!isOwnManagerAvatarPath(path, userId)) return;
  try {
    await removeManagerAvatar(supabase, path);
  } catch (err) {
    logEvent("warn", "manager_avatar_cleanup_failed", {
      errorName: err instanceof Error ? err.name : typeof err,
    });
  }
}

/** Updates the signed-in manager's own display name on `business_members` (#369). */
export const updateMyDisplayNameAction = defineAction(
  "updateMyDisplayName",
  { input: updateManagerDisplayNameSchema },
  async ({ input, businessId, session }) => {
    const repos = getRepositories();
    const current = await repos.members.findByUserId(businessId, session.user.id);
    if (!current) throw new ActionError("NOT_FOUND");

    const updated = await repos.members.updateMyProfile(businessId, session.user.id, {
      displayName: input.displayName,
      avatarPath: current.avatarPath,
    });
    revalidateProfilePaths();
    return { displayName: updated.displayName };
  },
);

/**
 * Validates (MIME, magic bytes, <= 1 MB) and uploads a manager's profile photo into their own
 * `<auth.uid()>/<uuid>.<ext>` folder in the private `manager-avatars` bucket, persists the new
 * `avatar_path`, deletes any prior own photo best-effort, and returns a short-lived signed URL.
 */
export const uploadMyAvatarAction = defineAction(
  "uploadMyAvatar",
  { input: uploadManagerAvatarSchema },
  async ({ input, businessId, session }) => {
    const parsed = parseManagerAvatarDataUrl(input.base64Data);
    if (!parsed.ok) {
      throw new ActionError("VALIDATION", parsed.error, {
        fieldErrors: { avatar: [parsed.error] },
      });
    }

    const repos = getRepositories();
    const current = await repos.members.findByUserId(businessId, session.user.id);
    if (!current) throw new ActionError("NOT_FOUND");

    const newPath = buildManagerAvatarPath(session.user.id, crypto.randomUUID(), parsed.extension);

    if (getServerEnv().DATA_SOURCE !== "supabase") {
      await repos.members.updateMyProfile(businessId, session.user.id, {
        displayName: current.displayName,
        avatarPath: newPath,
      });
      setMockManagerAvatarPreview(newPath, input.base64Data);
      if (current.avatarPath && current.avatarPath !== newPath) {
        deleteMockManagerAvatarPreview(current.avatarPath);
      }
      revalidateProfilePaths();
      return { avatarUrl: input.base64Data };
    }

    const supabase = await createClient();
    const storedPath = await uploadManagerAvatar(supabase, newPath, parsed.bytes, parsed.mimeType);
    if (!isOwnManagerAvatarPath(storedPath, session.user.id)) {
      throw new ActionError("INTERNAL");
    }

    try {
      await repos.members.updateMyProfile(businessId, session.user.id, {
        displayName: current.displayName,
        avatarPath: storedPath,
      });
    } catch (err) {
      try {
        await removeManagerAvatar(supabase, storedPath);
      } catch (cleanupErr) {
        logEvent("warn", "manager_avatar_rollback_cleanup_failed", {
          errorName: cleanupErr instanceof Error ? cleanupErr.name : typeof cleanupErr,
        });
      }
      throw err;
    }

    if (current.avatarPath && current.avatarPath !== storedPath) {
      await removeOwnAvatarBestEffort(supabase, session.user.id, current.avatarPath);
    }

    const avatarUrl = await createManagerAvatarSignedUrl(supabase, storedPath);
    revalidateProfilePaths();
    return { avatarUrl };
  },
);

/** Clears the signed-in manager's `avatar_path` and best-effort deletes the old private object. */
export const removeMyAvatarAction = defineAction(
  "removeMyAvatar",
  {},
  async ({ businessId, session }) => {
    const repos = getRepositories();
    const current = await repos.members.findByUserId(businessId, session.user.id);
    if (!current) throw new ActionError("NOT_FOUND");
    if (!current.avatarPath) return { avatarUrl: null as string | null };

    const previousPath = current.avatarPath;
    await repos.members.updateMyProfile(businessId, session.user.id, {
      displayName: current.displayName,
      avatarPath: null,
    });

    if (getServerEnv().DATA_SOURCE === "supabase") {
      await removeOwnAvatarBestEffort(await createClient(), session.user.id, previousPath);
    } else if (isOwnManagerAvatarPath(previousPath, session.user.id)) {
      deleteMockManagerAvatarPreview(previousPath);
    }

    revalidateProfilePaths();
    return { avatarUrl: null as string | null };
  },
);
