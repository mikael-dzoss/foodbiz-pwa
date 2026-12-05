import type { NextRequest } from "next/server";
import { getServerEnv } from "@/config/env";
import { MOCK_AUTH_COOKIE_NAME } from "@/domain/auth";
import {
  ALLOWED_MANAGER_AVATAR_MIME_TYPES,
  MANAGER_AVATAR_CACHE_MAX_AGE_SECONDS,
  managerAvatarPathSchema,
  parseManagerAvatarDataUrl,
  type AllowedManagerAvatarMimeType,
} from "@/domain/business";
import { getMockManagerAvatarPreview } from "@/lib/repositories/mock";
import { createClient } from "@/lib/supabase/server";
import { downloadManagerAvatar } from "@/lib/supabase/storage";

const EXTENSION_TO_MIME: Record<string, AllowedManagerAvatarMimeType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const PRIVATE_CACHE_CONTROL = `private, max-age=${MANAGER_AVATAR_CACHE_MAX_AGE_SECONDS}`;

function notFoundResponse(): Response {
  return new Response(null, {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}

function resolveSafeContentType(storedType: string, path: string): AllowedManagerAvatarMimeType {
  const normalized = storedType.trim().toLowerCase().split(";")[0] ?? "";
  if (ALLOWED_MANAGER_AVATAR_MIME_TYPES.includes(normalized as AllowedManagerAvatarMimeType)) {
    return normalized as AllowedManagerAvatarMimeType;
  }
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return EXTENSION_TO_MIME[ext] ?? "image/webp";
}

function avatarHeaders(contentType: AllowedManagerAvatarMimeType): HeadersInit {
  return {
    "Content-Type": contentType,
    "Cache-Control": PRIVATE_CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff",
  };
}

/**
 * Authenticated same-origin proxy for the private `manager-avatars` bucket (#369).
 * Avoids per-request URL signing in `getManagerSession()`: UUID filenames change on every upload,
 * so responses carry a stable URL with `Cache-Control: private, max-age=3600`.
 * Storage RLS (`manager_avatars_select_shared_business`) enforces read authorization; any invalid
 * path, unauthenticated caller, denied read, or missing object returns 404 to prevent probing.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path: segments } = await context.params;
  if (!Array.isArray(segments) || segments.length !== 2) {
    return notFoundResponse();
  }

  const parsed = managerAvatarPathSchema.safeParse(`${segments[0]}/${segments[1]}`);
  if (!parsed.success) {
    return notFoundResponse();
  }
  const objectPath = parsed.data;

  if (getServerEnv().DATA_SOURCE === "mock") {
    if (request.cookies.get(MOCK_AUTH_COOKIE_NAME)?.value !== "active") {
      return notFoundResponse();
    }
    const dataUrl = getMockManagerAvatarPreview(objectPath);
    if (!dataUrl) {
      return notFoundResponse();
    }
    const decoded = parseManagerAvatarDataUrl(dataUrl);
    if (!decoded.ok) {
      return notFoundResponse();
    }
    const body = decoded.bytes.slice().buffer;
    return new Response(body, {
      status: 200,
      headers: avatarHeaders(decoded.mimeType),
    });
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return notFoundResponse();
    }

    const blob = await downloadManagerAvatar(supabase, objectPath);
    if (!blob) {
      return notFoundResponse();
    }

    return new Response(blob.stream(), {
      status: 200,
      headers: avatarHeaders(resolveSafeContentType(blob.type, objectPath)),
    });
  } catch {
    return notFoundResponse();
  }
}
