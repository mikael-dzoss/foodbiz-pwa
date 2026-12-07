import { NextResponse, type NextRequest } from "next/server";
import { INVITATION, INVITE_TOKEN_COOKIE_NAME, invitationTokenSchema } from "@/domain/invitations";
import { buildSetInviteCookieOptions } from "@/features/auth/accept-invitation";
import { logAntiAbuseRejection } from "@/lib/anti-abuse-log";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getClientIp } from "@/lib/request/client-ip";

interface InviteRouteContext {
  readonly params: Promise<{ token: string }>;
}

function redirectToLogin(request: NextRequest, error?: string): NextResponse {
  const path = error ? `/manage/login?error=${error}` : "/manage/login";
  const response = NextResponse.redirect(new URL(path, request.url));
  // The path carries the secret: never cache it or leak it through the Referer header.
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

/**
 * Invitation entry point (#521). Stores the token in a short-lived httpOnly cookie (never in a
 * URL `next` param) and sends the visitor to sign-in; acceptance happens after authentication.
 */
export async function GET(request: NextRequest, context: InviteRouteContext) {
  const ip = getClientIp(request.headers);
  // Skip rate limiting when client IP is unknown so visitors do not share one bucket;
  // this handler does no DB lookup and tokens are 256-bit.
  if (ip !== null) {
    const allowed = getGlobalRateLimiter().check(
      `invite-lookup-ip:${ip}`,
      INVITATION.LOOKUP_RATE_LIMIT_IP_MAX_REQUESTS,
      INVITATION.LOOKUP_RATE_LIMIT_IP_WINDOW_MS,
    ).allowed;
    if (!allowed) {
      logAntiAbuseRejection({ reason: "invite_lookup_rate_limit_ip", ip });
      return redirectToLogin(request, "rate_limited");
    }
  }

  const { token } = await context.params;
  const parsed = invitationTokenSchema.safeParse(token);
  if (!parsed.success) {
    return redirectToLogin(request, "invitation_invalid");
  }

  const response = redirectToLogin(request);
  response.cookies.set(INVITE_TOKEN_COOKIE_NAME, parsed.data, buildSetInviteCookieOptions());
  return response;
}
