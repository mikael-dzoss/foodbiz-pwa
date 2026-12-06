import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthErrorCode } from "@/domain/auth";
import {
  INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS,
  invitationTokenSchema,
  mapAcceptInvitationErrorCode,
} from "@/domain/invitations";
import { getManagerSession } from "@/lib/auth";
import type { Database } from "@/lib/supabase/database.types";

/** Secure everywhere except local production builds over plain HTTP (`APP_ENV=test`). */
export function isSecureInviteCookie(): boolean {
  return process.env.NODE_ENV === "production" && process.env.APP_ENV !== "test";
}

export function buildSetInviteCookieOptions() {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureInviteCookie(),
    maxAge: INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS,
  };
}

export function buildClearInviteCookieOptions() {
  return { ...buildSetInviteCookieOptions(), maxAge: 0 };
}

async function signOutIfNotMember(supabase: SupabaseClient<Database>): Promise<void> {
  // Never leave a non-member signed in (same rule as no_access).
  const session = await getManagerSession();
  if (!session) {
    await supabase.auth.signOut();
  }
}

/**
 * Accepts the pending invitation stored in the invite cookie for the freshly signed-in user.
 * Must run after the session exists and BEFORE the manager no-access check. Always clears the
 * cookie when one was present. Returns `null` when nothing is pending or acceptance succeeded
 * (including idempotent re-acceptance), otherwise an error code for `/manage/login?error=`.
 */
export async function processInviteCookieOnSignIn(input: {
  readonly supabase: SupabaseClient<Database>;
  readonly rawToken: string | undefined;
  readonly clearCookie: () => void;
}): Promise<AuthErrorCode | null> {
  const { supabase, rawToken, clearCookie } = input;
  if (rawToken === undefined) return null;

  // Clear first: the token is single-use per sign-in attempt on every path below.
  clearCookie();

  if (rawToken === "") return null;

  const parsed = invitationTokenSchema.safeParse(rawToken);
  if (!parsed.success) {
    await signOutIfNotMember(supabase);
    return "invitation_invalid";
  }

  try {
    const { error } = await supabase.rpc("accept_business_invitation", { p_token: parsed.data });
    if (!error) return null;

    const code = mapAcceptInvitationErrorCode(error);
    if (code === "invitation_email_mismatch") {
      await supabase.auth.signOut();
    } else if (code !== "invitation_already_member") {
      await signOutIfNotMember(supabase);
    }
    return code;
  } catch {
    console.error("[auth] accept_business_invitation failed unexpectedly");
    await signOutIfNotMember(supabase);
    return "auth_failed";
  }
}
