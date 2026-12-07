import { NextResponse, type NextRequest } from "next/server";
import { INVITE_TOKEN_COOKIE_NAME } from "@/domain/invitations";
import {
  buildClearInviteCookieOptions,
  processInviteCookieOnSignIn,
} from "@/features/auth/accept-invitation";
import { normalizeAuthErrorCode, sanitizeManagerRedirectPath } from "@/domain/auth";
import { getManagerSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const error = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");
  const next = searchParams.get("next");

  const safeNext = sanitizeManagerRedirectPath(next);
  const inviteToken = request.cookies.get(INVITE_TOKEN_COOKIE_NAME)?.value;

  // Every exit path clears the invite cookie when one was sent.
  const redirectTo = (path: string) => {
    const response = NextResponse.redirect(new URL(path, request.url));
    if (inviteToken !== undefined) {
      response.cookies.set(INVITE_TOKEN_COOKIE_NAME, "", buildClearInviteCookieOptions());
    }
    return response;
  };

  if (error) {
    const mapped = normalizeAuthErrorCode(error, errorDescription) ?? "auth_failed";
    return redirectTo(`/manage/login?error=${mapped}`);
  }

  if (!code) {
    return redirectTo("/manage/login?error=auth_failed");
  }

  const supabase = await createClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError) {
    return redirectTo("/manage/login?error=auth_failed");
  }

  // Accept a pending team invitation first so a newly invited member passes the access check.
  const inviteError = await processInviteCookieOnSignIn({
    supabase,
    rawToken: inviteToken,
    clearCookie: () => {},
  });
  if (inviteError) {
    return redirectTo(`/manage/login?error=${inviteError}`);
  }

  // After exchanging code for session, verify the user has manager membership.
  // We keep the active Supabase session (so the user can sign out or switch accounts from the login page)
  // but only redirect to the sanitized target upon confirmed manager access.
  const session = await getManagerSession();
  if (!session) {
    return redirectTo("/manage/login?error=no_access");
  }

  return redirectTo(safeNext);
}
