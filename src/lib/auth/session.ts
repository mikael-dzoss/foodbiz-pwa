import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getServerEnv } from "@/config/env";
import {
  MOCK_AUTH_COOKIE_NAME,
  MOCK_MANAGER_SESSION,
  isManagerOrOwnerRole,
  managerSessionSchema,
  type ManagerSession,
} from "@/domain/auth";
import { buildManagerAvatarUrl, isOwnManagerAvatarPath } from "@/domain/business";
import { getRepositories } from "@/lib/repositories";
import { getMockManagerAvatarPreview, getMockSessionRole } from "@/lib/repositories/mock";
import { createClient } from "@/lib/supabase/server";
import { maybeAutoProvisionDevManager } from "./dev-provisioning";

export { MOCK_AUTH_COOKIE_NAME };

/**
 * Retrieves the current manager session, resolved once per request (`React.cache`): the layout, the
 * page and every data module share one Supabase client and one auth/membership lookup.
 * In mock mode (development only), returns the mock manager fixture.
 * In production, mock sessions are strictly forbidden and throw.
 */
export const getManagerSession = cache(async (): Promise<ManagerSession | null> => {
  const env = getServerEnv();

  if (env.DATA_SOURCE === "mock") {
    const cookieStore = await cookies();
    const mockCookie = cookieStore.get(MOCK_AUTH_COOKIE_NAME)?.value;

    if (mockCookie !== "active") {
      return null;
    }

    const member = await getRepositories("mock").members.findByUserId(
      MOCK_MANAGER_SESSION.business.id,
      MOCK_MANAGER_SESSION.user.id,
    );
    const displayName = member?.displayName?.trim();
    const avatarUrl =
      member?.avatarPath &&
      isOwnManagerAvatarPath(member.avatarPath, MOCK_MANAGER_SESSION.user.id) &&
      getMockManagerAvatarPreview(member.avatarPath)
        ? buildManagerAvatarUrl(member.avatarPath)
        : null;

    const roleOverride = getMockSessionRole();
    const role = roleOverride ?? MOCK_MANAGER_SESSION.user.role;
    if (!displayName && !avatarUrl && role === MOCK_MANAGER_SESSION.user.role) {
      return MOCK_MANAGER_SESSION;
    }

    return {
      ...MOCK_MANAGER_SESSION,
      user: {
        ...MOCK_MANAGER_SESSION.user,
        role,
        name: displayName || MOCK_MANAGER_SESSION.user.name,
        avatarUrl,
      },
    };
  }

  // Supabase reads the clock while loading the session. `cookies()` alone only reaches the runtime
  // render stage, where Next.js flags `Date.now()` as sync IO; `connection()` moves to the dynamic stage.
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return null;
  }

  const repos = getRepositories("supabase", supabase);
  let membership = await repos.members.findMembershipForUser(user.id);

  // If no business_members row exists, attempt dev/test auto-provisioning for allow-listed managers
  if (!membership) {
    const provisioned = await maybeAutoProvisionDevManager(user);
    if (provisioned) {
      // Re-query membership through user's client so returned session comes from the real DB
      membership = await repos.members.findMembershipForUser(user.id);
    }
  }

  if (!membership) {
    return null;
  }

  // Derive expiresAt from verified JWT claims rather than fabricating a fake +24h
  const { data: claimsData } = await supabase.auth.getClaims();
  const expSeconds = typeof claimsData?.claims?.exp === "number" ? claimsData.claims.exp : null;
  const expiresAt = expSeconds ? new Date(expSeconds * 1000).toISOString() : null;
  const claimSessionId = claimsData?.claims?.session_id;
  const loginSessionKey = user.last_sign_in_at
    ? `${user.id}:${user.last_sign_in_at}`
    : typeof claimSessionId === "string" && claimSessionId
      ? claimSessionId
      : `${user.id}:${expSeconds ?? "active"}`;

  const rawName = membership.member.displayName?.trim()
    ? membership.member.displayName.trim()
    : typeof user.user_metadata?.name === "string" && user.user_metadata.name.trim()
      ? user.user_metadata.name.trim()
      : typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name.trim()
        ? user.user_metadata.full_name.trim()
        : user.email.trim();

  const avatarUrl = isOwnManagerAvatarPath(membership.member.avatarPath, user.id)
    ? buildManagerAvatarUrl(membership.member.avatarPath)
    : null;

  return managerSessionSchema.parse({
    user: {
      id: user.id,
      email: user.email,
      name: rawName,
      role: membership.member.role,
      businessId: membership.member.businessId,
      avatarUrl,
    },
    business: membership.business,
    expiresAt,
    loginSessionKey,
  });
});

/**
 * Enforces manager authentication on server components and server actions.
 * Redirects unauthenticated requests to /manage/login.
 * In Supabase mode, redirects signed-in users without business membership to /manage/login?error=no_access.
 */
export async function requireManagerSession(): Promise<ManagerSession> {
  const env = getServerEnv();
  const session = await getManagerSession();

  if (!session) {
    if (env.DATA_SOURCE === "supabase") {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        redirect("/manage/login?error=no_access");
      }
    }

    redirect("/manage/login");
  }

  return session;
}

/**
 * Returns the signed-in Supabase user's email when DATA_SOURCE is "supabase", or null otherwise.
 * Used on the login page to name the signed-in account in the no-access notice without exposing it in the URL.
 */
export async function getSignedInUserEmail(): Promise<string | null> {
  const env = getServerEnv();
  if (env.DATA_SOURCE !== "supabase") {
    return null;
  }

  await connection();
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.email?.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Enforces that the signed-in member is an `owner` or `manager`.
 * Staff members navigating directly to manager-only routes are redirected to `/manage`.
 */
export async function requireManagerOrOwnerSession(): Promise<ManagerSession> {
  const session = await requireManagerSession();
  if (!isManagerOrOwnerRole(session.user.role)) {
    redirect("/manage");
  }
  return session;
}
