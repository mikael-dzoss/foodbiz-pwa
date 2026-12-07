import { z } from "zod";
import { isoDateTimeSchema, uuidSchema } from "./common";
import { FEATURE_REGISTRY, type FeatureKey } from "./features";
import { supportedLocaleSchema } from "./i18n";

export const ANALYTICS_EVENT_KINDS = ["page_view", "feature_interest"] as const;
export const ANALYTICS_SURFACES = ["storefront", "manager"] as const;
export const ANALYTICS_DEVICE_CLASSES = ["mobile", "desktop"] as const;

/**
 * Cookieless product analytics storage, validation, and rate-limit constants (#110).
 * Keep in sync with `supabase/migrations/20260101000055_analytics_events.sql`.
 */
export const PRODUCT_ANALYTICS = {
  KINDS: ANALYTICS_EVENT_KINDS,
  SURFACES: ANALYTICS_SURFACES,
  DEVICE_CLASSES: ANALYTICS_DEVICE_CLASSES,
  PATH_MAX_LENGTH: 512,
  FEATURE_KEY_MAX_LENGTH: 128,
  REFERRER_HOST_MAX_LENGTH: 253,
  RATE_LIMIT_IP_MAX_PER_MINUTE: 120,
  RATE_LIMIT_IP_WINDOW_MS: 60 * 1000, // 1 minute
  RATE_LIMIT_BUSINESS_MAX_PER_10_MIN: 2000,
  RATE_LIMIT_GLOBAL_MAX_PER_10_MIN: 4000,
  RATE_LIMIT_DB_WINDOW_MS: 10 * 60 * 1000, // 10 minutes
  RETENTION_MONTHS: 13,
} as const;

const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F-\u009F]/;
const REFERRER_HOST_PATTERN = /^[a-z0-9.-]{1,253}$/;
const FEATURE_KEY_PATTERN = /^[a-z0-9_.-]{1,128}$/;
const ORDER_TOKEN_PATH_REGEX = /^(\/(?:[a-z]{2}))?\/order\/([^/]+)(\/.*)?$/i;
const INVITE_TOKEN_PATH_REGEX = /^\/manage\/invite\/([^/]+)(\/.*)?$/i;

const FEATURE_KEYS = Object.keys(FEATURE_REGISTRY) as [FeatureKey, ...FeatureKey[]];

const codePointLength = (value: string): number => [...value].length;

/**
 * Normalizes a pathname for cookieless analytics storage:
 * strips query strings and hash fragments, collapses duplicate slashes, removes trailing
 * slashes (except `/`), and replaces capability tokens (`/order/<token>`, `/manage/invite/<token>`)
 * with `[token]` placeholders. Returns `null` for invalid or overlong inputs.
 */
export function normalizeAnalyticsPath(rawPath: string): string | null {
  if (typeof rawPath !== "string" || !rawPath.isWellFormed() || CONTROL_CHARS_REGEX.test(rawPath)) {
    return null;
  }

  const trimmed = rawPath.trim();
  if (trimmed.length === 0) return null;

  const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0] ?? "";
  if (!withoutQueryOrHash.startsWith("/") || withoutQueryOrHash.startsWith("//")) {
    return null;
  }
  if (/\s/.test(withoutQueryOrHash)) {
    return null;
  }

  const collapsed = withoutQueryOrHash.replace(/\/{2,}/g, "/");
  const normalized = collapsed.length > 1 ? collapsed.replace(/\/+$/, "") || "/" : collapsed;

  let stripped = normalized;
  const orderMatch = ORDER_TOKEN_PATH_REGEX.exec(stripped);
  if (orderMatch) {
    const localePrefix = (orderMatch[1] ?? "").toLowerCase();
    const suffix = orderMatch[3] ?? "";
    stripped = `${localePrefix}/order/[token]${suffix}`;
  } else {
    const inviteMatch = INVITE_TOKEN_PATH_REGEX.exec(stripped);
    if (inviteMatch) {
      const suffix = inviteMatch[2] ?? "";
      stripped =
        inviteMatch[1].toLowerCase() === "accept"
          ? `/manage/invite/accept${suffix}`
          : `/manage/invite/[token]${suffix}`;
    }
  }

  const len = codePointLength(stripped);
  if (len < 1 || len > PRODUCT_ANALYTICS.PATH_MAX_LENGTH) {
    return null;
  }
  return stripped;
}

function normalizeHostName(rawHost: string): string | null {
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed) return null;
  try {
    const parsed = new URL(`http://${trimmed}`);
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
    return host || null;
  } catch {
    return null;
  }
}

/**
 * Extracts only the lowercased hostname from an external HTTP(S) referrer URL.
 * Returns `null` for empty, invalid, non-HTTP(S), or same-host referrers.
 */
export function extractReferrerHost(
  referrer: string | null | undefined,
  currentHost?: string | null,
): string | null {
  if (!referrer) return null;
  const trimmed = referrer.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!REFERRER_HOST_PATTERN.test(host)) {
    return null;
  }

  if (currentHost) {
    const normalizedCurrent = normalizeHostName(currentHost);
    if (normalizedCurrent && host === normalizedCurrent) {
      return null;
    }
  }

  return host;
}

export interface PrivacySignalSnapshot {
  readonly doNotTrack?: string | null;
  readonly msDoNotTrack?: string | null;
  readonly windowDoNotTrack?: string | null;
  readonly globalPrivacyControl?: boolean | null;
}

function readBrowserPrivacySignals(): PrivacySignalSnapshot {
  if (typeof navigator === "undefined" && typeof window === "undefined") {
    return {};
  }
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const win = typeof window !== "undefined" ? window : undefined;
  return {
    doNotTrack: nav?.doNotTrack ?? null,
    msDoNotTrack: (nav as { msDoNotTrack?: string } | undefined)?.msDoNotTrack ?? null,
    windowDoNotTrack: (win as { doNotTrack?: string } | undefined)?.doNotTrack ?? null,
    globalPrivacyControl:
      (nav as { globalPrivacyControl?: boolean } | undefined)?.globalPrivacyControl ?? null,
  };
}

function isDntTruthy(value: string | null | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "yes";
}

/**
 * Returns `true` when Do-Not-Track or Global Privacy Control signals ask us not to record
 * analytics events.
 */
export function shouldSkipAnalyticsForPrivacy(signals?: PrivacySignalSnapshot): boolean {
  const effective = signals ?? readBrowserPrivacySignals();
  if (effective.globalPrivacyControl === true) {
    return true;
  }
  return (
    isDntTruthy(effective.doNotTrack) ||
    isDntTruthy(effective.msDoNotTrack) ||
    isDntTruthy(effective.windowDoNotTrack)
  );
}

/**
 * Classifies the visitor's device coarsely into `"mobile"` or `"desktop"` without storing
 * viewport dimensions or raw user-agent strings.
 */
export function detectDeviceClass(
  viewportWidth?: number | null,
  userAgent?: string | null,
): AnalyticsDeviceClass | null {
  if (typeof viewportWidth === "number" && Number.isFinite(viewportWidth) && viewportWidth > 0) {
    return viewportWidth < 768 ? "mobile" : "desktop";
  }
  if (userAgent && userAgent.trim().length > 0) {
    return /mobile|android|iphone|ipad|ipod/i.test(userAgent) ? "mobile" : "desktop";
  }
  return null;
}

export const analyticsEventKindSchema = z.enum(PRODUCT_ANALYTICS.KINDS);
export type AnalyticsEventKind = z.infer<typeof analyticsEventKindSchema>;

export const analyticsSurfaceSchema = z.enum(PRODUCT_ANALYTICS.SURFACES);
export type AnalyticsSurface = z.infer<typeof analyticsSurfaceSchema>;

export const analyticsDeviceClassSchema = z.enum(PRODUCT_ANALYTICS.DEVICE_CLASSES);
export type AnalyticsDeviceClass = z.infer<typeof analyticsDeviceClassSchema>;

export const analyticsFeatureKeySchema = z
  .enum(FEATURE_KEYS)
  .refine((value) => FEATURE_KEY_PATTERN.test(value), "Invalid feature key format");

export const analyticsPathSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeAnalyticsPath(value);
  if (!normalized) {
    ctx.addIssue({
      code: "custom",
      message: "Path must be a valid site-relative pathname",
    });
    return z.NEVER;
  }
  return normalized;
});

export const analyticsReferrerHostSchema = z
  .string()
  .refine(
    (value) => !CONTROL_CHARS_REGEX.test(value) && value.isWellFormed(),
    "Referrer host contains invalid characters",
  )
  .transform((value) => value.trim().toLowerCase().replace(/\.+$/, ""))
  .refine(
    (value) => value.length === 0 || REFERRER_HOST_PATTERN.test(value),
    "Referrer host must be a lowercase hostname (max 253 chars, no port, path, or @)",
  )
  .transform((value) => (value.length === 0 ? null : value));

const analyticsEventBaseFields = {
  kind: analyticsEventKindSchema,
  surface: analyticsSurfaceSchema,
  path: analyticsPathSchema,
  featureKey: analyticsFeatureKeySchema
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  locale: supportedLocaleSchema
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  referrerHost: analyticsReferrerHostSchema
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  deviceClass: analyticsDeviceClassSchema
    .nullable()
    .optional()
    .transform((value) => value ?? null),
};

function enforceFeatureKeyConsistency(
  data: { readonly kind: AnalyticsEventKind; readonly featureKey: FeatureKey | null },
  ctx: z.RefinementCtx,
) {
  if (data.kind === "feature_interest" && data.featureKey === null) {
    ctx.addIssue({
      code: "custom",
      path: ["featureKey"],
      message: "featureKey is required for feature_interest events",
    });
  }
  if (data.kind === "page_view" && data.featureKey !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["featureKey"],
      message: "featureKey must be null for page_view events",
    });
  }
}

export const recordAnalyticsEventInputSchema = z
  .object(analyticsEventBaseFields)
  .superRefine(enforceFeatureKeyConsistency);

export type RecordAnalyticsEventInput = z.input<typeof recordAnalyticsEventInputSchema>;
export type ParsedRecordAnalyticsEventInput = z.infer<typeof recordAnalyticsEventInputSchema>;

export const recordAnalyticsEventRepoInputSchema = z
  .object({
    businessId: uuidSchema
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    ...analyticsEventBaseFields,
  })
  .superRefine(enforceFeatureKeyConsistency);

export type RecordAnalyticsEventRepoInput = z.input<typeof recordAnalyticsEventRepoInputSchema>;
export type ParsedRecordAnalyticsEventRepoInput = z.infer<
  typeof recordAnalyticsEventRepoInputSchema
>;

export const analyticsEventRecordSchema = z.object({
  id: uuidSchema,
  occurredAt: isoDateTimeSchema,
  kind: analyticsEventKindSchema,
  surface: analyticsSurfaceSchema,
  businessId: uuidSchema.nullable(),
  path: analyticsPathSchema,
  featureKey: analyticsFeatureKeySchema.nullable(),
  locale: supportedLocaleSchema.nullable(),
  referrerHost: analyticsReferrerHostSchema.nullable(),
  deviceClass: analyticsDeviceClassSchema.nullable(),
});
export type AnalyticsEventRecord = z.infer<typeof analyticsEventRecordSchema>;

export type AnalyticsRepoErrorCode =
  "ANALYTICS_INVALID" | "FORBIDDEN" | "BUSINESS_NOT_FOUND" | "RATE_LIMITED" | "INTERNAL_ERROR";

/** Typed repository error for product analytics writes with generic, safe messages. */
export class AnalyticsRepoError extends Error {
  readonly code: AnalyticsRepoErrorCode;

  constructor(message: string, code: AnalyticsRepoErrorCode = "INTERNAL_ERROR") {
    super(message);
    this.name = "AnalyticsRepoError";
    this.code = code;
  }
}
