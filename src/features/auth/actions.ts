"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getPublicEnv, getServerEnv } from "@/config/env";
import { resolveAuthBaseUrl } from "@/config/site-url";
import { MOCK_AUTH_COOKIE_NAME, sanitizeManagerRedirectPath } from "@/domain/auth";
import { INVITE_TOKEN_COOKIE_NAME } from "@/domain/invitations";
import { isSupportedLocale, LOCALE_COOKIE } from "@/domain/i18n";
import { buildClearInviteCookieOptions } from "@/features/auth/accept-invitation";
import { getMockRepositories } from "@/lib/repositories/mock";
import { createClient } from "@/lib/supabase/server";

/**
 * Clears the manager session and redirects to /manage/login.
 * An optional supported `locale` form field keeps the login page language (#512).
 */
export async function signOutAction(formData?: FormData): Promise<never> {
  const env = getServerEnv();
  const rawLocale = formData?.get("locale");
  const loginPath =
    typeof rawLocale === "string" && isSupportedLocale(rawLocale)
      ? `/manage/login?locale=${rawLocale}`
      : "/manage/login";
  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE, "", { path: "/", maxAge: 0, sameSite: "lax" });

  if (env.DATA_SOURCE === "mock") {
    cookieStore.set(MOCK_AUTH_COOKIE_NAME, "signed-out", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
    });
    redirect(loginPath);
  }

  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(loginPath);
}

/**
 * Initiates Google OAuth sign-in flow via Supabase Auth.
 * In mock mode (development only), sets active session cookie and redirects directly.
 */
export async function signInWithGoogleAction(formData?: FormData): Promise<never> {
  const env = getServerEnv();
  const rawNext =
    formData && typeof formData.get("next") === "string" ? (formData.get("next") as string) : null;
  const safeNext = sanitizeManagerRedirectPath(rawNext);

  if (env.DATA_SOURCE === "mock") {
    const cookieStore = await cookies();
    const rawInviteToken = cookieStore.get?.(INVITE_TOKEN_COOKIE_NAME)?.value;
    if (rawInviteToken) {
      await getMockRepositories().acceptInvitationByToken(rawInviteToken);
      cookieStore.set(INVITE_TOKEN_COOKIE_NAME, "", buildClearInviteCookieOptions());
    }
    cookieStore.set(MOCK_AUTH_COOKIE_NAME, "active", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
    });

    redirect(safeNext);
  }

  const publicEnv = getPublicEnv();
  const needsOriginHeader =
    !publicEnv.NEXT_PUBLIC_SITE_URL &&
    (env.VERCEL_ENV === "preview" ||
      (env.NODE_ENV !== "production" && env.VERCEL_ENV !== "production"));
  const requestOrigin = needsOriginHeader ? (await headers()).get("origin") : null;

  const baseUrl = resolveAuthBaseUrl({
    siteUrl: publicEnv.NEXT_PUBLIC_SITE_URL,
    nodeEnv: env.NODE_ENV,
    vercelEnv: env.VERCEL_ENV,
    vercelUrl: env.VERCEL_URL,
    vercelBranchUrl: env.VERCEL_BRANCH_URL,
    requestOrigin,
  });

  if (!baseUrl) {
    redirect("/manage/login?error=auth_failed");
  }

  const supabase = await createClient();
  const redirectTo = `${baseUrl}/auth/callback?next=${encodeURIComponent(safeNext)}`;
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
    },
  });

  if (error || !data?.url) {
    redirect("/manage/login?error=auth_failed");
  }

  redirect(data.url);
}

/**
 * Sets the mock session cookie to active in development mode.
 * Strictly forbidden in production.
 */
export async function signInMockAction(): Promise<never> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Mock sign-in cannot be enabled in production");
  }

  const cookieStore = await cookies();
  cookieStore.set(MOCK_AUTH_COOKIE_NAME, "active", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
  });

  redirect("/manage");
}
