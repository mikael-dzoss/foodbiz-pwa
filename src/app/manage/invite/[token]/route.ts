import { NextResponse, type NextRequest } from "next/server";
import { INVITATION, INVITE_TOKEN_COOKIE_NAME, invitationTokenSchema } from "@/domain/invitations";
import {
  buildClearInviteCookieOptions,
  buildSetInviteCookieOptions,
  previewInvitationByToken,
} from "@/features/auth/accept-invitation";
import { logAntiAbuseRejection } from "@/lib/anti-abuse-log";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getClientIp } from "@/lib/request/client-ip";

interface InviteRouteContext {
  params: Promise<{ token: string }>;
}

function redirectNoLeak(path: string): NextResponse {
  // Emit a relative Location so the browser keeps the active origin (e.g. 127.0.0.1 vs localhost)
  // without consulting spoofable Host headers, while preserving same-origin cookies on redirect.
  return new NextResponse(null, {
    status: 307,
    headers: {
      Location: path,
      // The path carries the secret: never cache it or leak it through the Referer header.
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/**
 * Consumes an invitation token from `/manage/invite/[token]`, validates that a pending unexpired
 * invitation exists, stores the token in a short-lived httpOnly cookie, and redirects to
 * `/manage/invite/accept` with the token stripped from the URL.
 */
export async function GET(request: NextRequest, context: InviteRouteContext) {
  const ip = getClientIp(request.headers);
  if (ip !== null) {
    const rateCheck = getGlobalRateLimiter().check(
      `invite-lookup-ip:${ip}`,
      INVITATION.LOOKUP_RATE_LIMIT_IP_MAX_REQUESTS,
      INVITATION.LOOKUP_RATE_LIMIT_IP_WINDOW_MS,
    );
    if (!rateCheck.allowed) {
      logAntiAbuseRejection({ reason: "invite_lookup_rate_limit_ip", ip });
      return redirectNoLeak("/manage/login?error=rate_limited");
    }
  }

  const { token } = await context.params;
  const parsed = invitationTokenSchema.safeParse(token);
  if (!parsed.success) {
    return redirectNoLeak("/manage/login?error=invitation_invalid");
  }

  const preview = await previewInvitationByToken(parsed.data);
  if (!preview) {
    const response = redirectNoLeak("/manage/login?error=invitation_invalid");
    if (request.cookies.get(INVITE_TOKEN_COOKIE_NAME)) {
      response.cookies.set(INVITE_TOKEN_COOKIE_NAME, "", buildClearInviteCookieOptions());
    }
    return response;
  }

  const response = redirectNoLeak(INVITATION.ACCEPT_PATH);
  response.cookies.set(INVITE_TOKEN_COOKIE_NAME, parsed.data, buildSetInviteCookieOptions());
  return response;
}
