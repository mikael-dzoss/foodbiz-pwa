export interface SecurityHeaderOptions {
  /** Origin-bearing Supabase URL (`NEXT_PUBLIC_SUPABASE_URL`); omitted hosts are simply not allowed. */
  supabaseUrl?: string;
  /** Optional Sentry DSN (`NEXT_PUBLIC_SENTRY_DSN`); when valid, only its exact ingest origin is added to `connect-src`. */
  sentryDsn?: string;
  /** `next dev`: adds `'unsafe-eval'` (React debugging) and skips transport-only directives. */
  isDev: boolean;
  /** Real HTTPS deployment: adds `upgrade-insecure-requests` and HSTS. */
  secureTransport: boolean;
  /** Production builds: throw when the Supabase URL is missing or invalid (the CSP would block Supabase). */
  requireSupabase?: boolean;
}

export interface HeaderEntry {
  key: string;
  value: string;
}

const GOOGLE_OAUTH_ORIGIN = "https://accounts.google.com";
const OSM_ORIGIN = "https://www.openstreetmap.org";

function supabaseOrigins(raw?: string): { http: string[]; ws: string[] } {
  if (!raw) return { http: [], ws: [] };
  try {
    const url = new URL(raw);
    const ws = `${url.protocol === "http:" ? "ws:" : "wss:"}//${url.host}`;
    return { http: [url.origin], ws: [ws] };
  } catch {
    return { http: [], ws: [] };
  }
}

function sentryIngestOrigin(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Static CSP (no nonces): nonces force dynamic rendering, which conflicts with the cached
 * shells of `cacheComponents`. Next's inline bootstrap/flight scripts and the theme script
 * therefore need `'unsafe-inline'` for scripts; see docs/architecture.md#security-headers.
 */
export function buildCsp({
  supabaseUrl,
  sentryDsn,
  isDev,
  secureTransport,
  requireSupabase = false,
}: SecurityHeaderOptions): string {
  const supabase = supabaseOrigins(supabaseUrl);
  const sentryOrigin = sentryIngestOrigin(sentryDsn);
  if (requireSupabase && supabase.http.length === 0) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL is missing or invalid: the CSP would block every Supabase request.",
    );
  }
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : [])]],
    ["worker-src", ["'self'"]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", ...supabase.http]],
    ["font-src", ["'self'"]],
    [
      "connect-src",
      ["'self'", ...supabase.http, ...supabase.ws, ...(sentryOrigin ? [sentryOrigin] : [])],
    ],
    ["frame-src", [OSM_ORIGIN]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    // Google sign-in: the action redirects to Supabase, which redirects to Google.
    ["form-action", ["'self'", ...supabase.http, GOOGLE_OAUTH_ORIGIN]],
    ["frame-ancestors", ["'none'"]],
    ["manifest-src", ["'self'"]],
  ];
  const parts = directives.map(([name, sources]) => `${name} ${sources.join(" ")}`);
  if (secureTransport) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

export function buildSecurityHeaders(options: SecurityHeaderOptions): HeaderEntry[] {
  const headers: HeaderEntry[] = [
    { key: "Content-Security-Policy", value: buildCsp(options) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value:
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), interest-cohort=()",
    },
    { key: "X-Frame-Options", value: "DENY" },
  ];
  if (options.secureTransport) {
    headers.push({
      key: "Strict-Transport-Security",
      // No includeSubDomains/preload until every subdomain of the production domain is HTTPS-only.
      value: "max-age=63072000",
    });
  }
  return headers;
}
