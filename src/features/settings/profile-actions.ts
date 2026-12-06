"use server";

import { revalidatePath } from "next/cache";
import { getServerEnv } from "@/config/env";
import {
  buildManagerAvatarPath,
  buildManagerAvatarUrl,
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
import { removeManagerAvatar, uploadManagerAvatar } from "@/lib/supabase/storage";

function revalidateProfilePaths(): void {
  revalidatePath("/manage/settings/account");
  revalidatePath("/manage/settings");
  revalidatePath("/manage/more");
}

function isMembershipNotFound(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? err.code : undefined;
  const message = "message" in err && typeof err.message === "string" ? err.message : "";
  return code === "P0002" || message.includes("BUSINESS_MEMBERSHIP_NOT_FOUND");
}

async function removeOwnAvatarBestEffort(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  path: string | null | undefined,
): Promise<void> {
  if (!isOwnManagerAvatarPath(path, userId)) return;
  try {
    await removeManagerAvatar(supabase, path);
  } catch (err) {
    logEvent("warn", "manager_avatar_cleanup_failed", {
      errorName: err instanceof Error ? err.name : typeof err,
    });
  }
}

/** Updates only the signed-in manager's `display_name` on `business_members` (#369). */
export const updateMyDisplayNameAction = defineAction(
  "updateMyDisplayName",
  { auth: "member", input: updateManagerDisplayNameSchema },
  async ({ input, businessId, session }) => {
    const repos = getRepositories();
    try {
      const { member } = await repos.members.updateMyProfile(businessId, session.user.id, {
        displayName: input.displayName,
      });
      revalidateProfilePaths();
      return { displayName: member.displayName };
    } catch (err) {
      if (isMembershipNotFound(err)) throw new ActionError("NOT_FOUND");
      throw err;
    }
  },
);

/**
 * Validates (MIME, magic bytes, <= 1 MB) and uploads a manager's profile photo into their own
 * `<auth.uid()>/<uuid>.<ext>` folder in the private `manager-avatars` bucket, atomically sets
 * `avatar_path` (leaving `display_name` untouched), deletes any `previousAvatarPath` returned by
 * the RPC best-effort, and returns the stable `/manage/avatars/<path>` Route Handler URL.
 */
export const uploadMyAvatarAction = defineAction(
  "uploadMyAvatar",
  { auth: "member", input: uploadManagerAvatarSchema },
  async ({ input, businessId, session }) => {
    const parsed = parseManagerAvatarDataUrl(input.base64Data);
    if (!parsed.ok) {
      throw new ActionError("VALIDATION", parsed.error, {
        fieldErrors: { avatar: [parsed.error] },
      });
    }

    const repos = getRepositories();
    const newPath = buildManagerAvatarPath(session.user.id, crypto.randomUUID(), parsed.extension);

    if (getServerEnv().DATA_SOURCE !== "supabase") {
      let previousAvatarPath: string | null = null;
      try {
        const result = await repos.members.updateMyProfile(businessId, session.user.id, {
          avatarPath: newPath,
        });
        previousAvatarPath = result.previousAvatarPath;
      } catch (err) {
        if (isMembershipNotFound(err)) throw new ActionError("NOT_FOUND");
        throw err;
      }
      setMockManagerAvatarPreview(newPath, input.base64Data);
      if (previousAvatarPath && previousAvatarPath !== newPath) {
        deleteMockManagerAvatarPreview(previousAvatarPath);
      }
      revalidateProfilePaths();
      return { avatarUrl: buildManagerAvatarUrl(newPath) };
    }

    const supabase = await createClient();
    const storedPath = await uploadManagerAvatar(supabase, newPath, parsed.bytes, parsed.mimeType);
    if (!isOwnManagerAvatarPath(storedPath, session.user.id)) {
      throw new ActionError("INTERNAL");
    }

    let previousAvatarPath: string | null = null;
    try {
      const result = await repos.members.updateMyProfile(businessId, session.user.id, {
        avatarPath: storedPath,
      });
      previousAvatarPath = result.previousAvatarPath;
    } catch (err) {
      try {
        await removeManagerAvatar(supabase, storedPath);
      } catch (cleanupErr) {
        logEvent("warn", "manager_avatar_rollback_cleanup_failed", {
          errorName: cleanupErr instanceof Error ? cleanupErr.name : typeof cleanupErr,
        });
      }
      if (isMembershipNotFound(err)) throw new ActionError("NOT_FOUND");
      throw err;
    }

    if (previousAvatarPath && previousAvatarPath !== storedPath) {
      await removeOwnAvatarBestEffort(supabase, session.user.id, previousAvatarPath);
    }

    revalidateProfilePaths();
    return { avatarUrl: buildManagerAvatarUrl(storedPath) };
  },
);

/** Atomically clears `avatar_path` (leaving `display_name` untouched) and deletes the old object best-effort. */
export const removeMyAvatarAction = defineAction(
  "removeMyAvatar",
  { auth: "member" },
  async ({ businessId, session }) => {
    const repos = getRepositories();
    let previousAvatarPath: string | null = null;
    try {
      const result = await repos.members.updateMyProfile(businessId, session.user.id, {
        avatarPath: null,
      });
      previousAvatarPath = result.previousAvatarPath;
    } catch (err) {
      if (isMembershipNotFound(err)) throw new ActionError("NOT_FOUND");
      throw err;
    }

    if (!previousAvatarPath) {
      return { avatarUrl: null as string | null };
    }

    if (getServerEnv().DATA_SOURCE === "supabase") {
      await removeOwnAvatarBestEffort(await createClient(), session.user.id, previousAvatarPath);
    } else if (isOwnManagerAvatarPath(previousAvatarPath, session.user.id)) {
      deleteMockManagerAvatarPreview(previousAvatarPath);
    }

    revalidateProfilePaths();
    return { avatarUrl: null as string | null };
  },
);
