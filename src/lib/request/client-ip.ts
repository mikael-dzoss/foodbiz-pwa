import "server-only";
import { isIP } from "node:net";
import { headers as readRequestHeaders } from "next/headers";

/**
 * Extracts the client IP address from request headers.
 *
 * Trust assumption (Vercel-only): Vercel's edge overwrites `x-real-ip` and
 * `x-forwarded-for` with the true connecting IP, so callers cannot spoof them on
 * Vercel. `x-real-ip` is preferred (single platform-set value), with the first
 * entry of `x-forwarded-for` as fallback. Moving off Vercel (e.g. to Netlify per
 * ADR 0001 or behind a proxy that appends rather than overwrites forwarded
 * headers) invalidates this assumption and requires updating this helper to read
 * the new platform's trusted header.
 *
 * Returns `null` when no valid IPv4/IPv6 address can be resolved.
 */
export function getClientIp(requestHeaders: Pick<Headers, "get">): string | null {
  const realIp = requestHeaders.get("x-real-ip")?.trim();
  if (realIp) {
    return isIP(realIp) !== 0 ? realIp : null;
  }

  const forwardedFirst = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFirst) {
    return isIP(forwardedFirst) !== 0 ? forwardedFirst : null;
  }

  return null;
}

/**
 * Reads the incoming Next.js request headers and extracts the client IP.
 * See {@link getClientIp} for the Vercel-only trust assumption.
 */
export async function readClientIp(): Promise<string | null> {
  return getClientIp(await readRequestHeaders());
}
