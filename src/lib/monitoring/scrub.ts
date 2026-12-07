import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";

const REDACTED = "[redacted]";

const ORDER_LOCALE_TOKEN_PATH_RE = /\/[a-z]{2}\/order\/(?!\[token\])[^\s/?#"')\]>]+/gi;
const ORDER_TOKEN_PATH_RE = /\/order\/(?!\[token\])[^\s/?#"')\]>]+/gi;
const INVITE_TOKEN_PATH_RE = /\/manage\/invite\/(?!accept(?:$|[/?#])|\[token\])[^\s/?#"')\]>]+/gi;

// Full URLs (`https://...`) and root-relative paths (`/foo?bar`) with query strings or fragments.
const FULL_URL_RE = /https?:\/\/[^\s"'<>]+/gi;
const ROOT_RELATIVE_QUERY_OR_HASH_RE = /(^|[\s"'(=])(\/[^\s"'<>?#]+)(?:\?[^\s"'<>]*|#[^\s"'<>]*)/g;

// Postgres constraint detail lines: `Key (column_name)=(sensitive_value)`.
const PG_KEY_DETAIL_RE =
  /(\bKey\s*\([^)]*(?:name|phone|email|address|postcode|postal_code|token|notes|secret|password)[^)]*\)\s*=\s*\()[^)]*(\))/gi;

// Labeled PII / secret key-value fields in messages (quoted or unquoted).
const LABELED_TEXT_FIELD_RE =
  /(?<![A-Za-z0-9_])(["']?(?:guest[_-]?name|customer[_-]?name|full[_-]?name|first[_-]?name|last[_-]?name|recipient|delivery[_-]?address|street[_-]?address|address|notes)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\r\n|;,}]+)/gi;
const LABELED_SECRET_FIELD_RE =
  /(?<![A-Za-z0-9_])(["']?(?:cookie|set-cookie|authorization|x-api-key|passwd)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\r\n|;,}]+)/gi;
const LABELED_TOKEN_FIELD_RE =
  /(?<![A-Za-z0-9_])(["']?(?:phone(?:_?number)?|tel|telephone|mobile|whatsapp|email(?:_?address)?|delivery[_-]?postcode|postcode|postal[_-]?code|tracking[_-]?token|invite[_-]?token|api[_-]?key|access[_-]?token|refresh[_-]?token|token|code|secret|password)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s|;,})]+)/gi;

const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const EMAIL_RE =
  /(?<![A-Za-z0-9_.-])[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const STREET_ADDRESS_RE =
  /\b\d{1,5}(?:\s*(?:bis|ter|quater))?\s+(?:rue|avenue|ave|boulevard|blvd|all[eé]e|impasse|place|chemin|route|cours|quai|passage|square|voie|street|road|lane|drive)\s+[A-Za-zÀ-ÖØ-öø-ÿ0-9'.,\s-]{2,60}/gi;
const E164_PHONE_RE = /(?<![A-Za-z0-9_])\+\d(?:[\s.-]?\d){6,14}(?!\d)/g;
const PAREN_PHONE_RE = /(?<!\d)\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?!\d)/g;
const FR_PHONE_RE = /(?<![A-Za-z0-9_-])0[1-9](?:[\s.-]?\d{2}){4}(?![A-Za-z0-9_-])/g;
const LONG_DIGITS_PHONE_RE = /(?<![A-Za-z0-9_-])\d{10,15}(?![A-Za-z0-9_-])/g;

const PII_OBJECT_KEY_RE =
  /^(?:name|guest_?name|customer_?name|full_?name|first_?name|last_?name|recipient(?:_?name)?|phone(?:_?number)?|tel|telephone|mobile|whatsapp|email(?:_?address)?|user_?email|address|delivery_?address|street(?:_?address)?|postcode|postal_?code|zip_?code|delivery_?postcode|city|notes|token|tracking_?token|invite_?token|cookie|cookies|set-cookie|authorization|auth|password|passwd|secret|api_?key|body|request_?body|payload|query|query_?string|url\.query|url\.fragment|ip|ip_?address|client_?ip|x-forwarded-for|x-real-ip|user_?agent|referer|referrer|headers|env|user)$/i;

const DROP_OBJECT_KEY_RE =
  /^(?:cookie|cookies|set-cookie|authorization|headers|body|request_?body|payload|query_?string|url\.query|url\.fragment|env|user|vars)$/i;

function scrubTokenPaths(pathOrUrl: string): string {
  return pathOrUrl
    .replace(ORDER_LOCALE_TOKEN_PATH_RE, "/[locale]/order/[token]")
    .replace(ORDER_TOKEN_PATH_RE, "/order/[token]")
    .replace(INVITE_TOKEN_PATH_RE, "/manage/invite/[token]");
}

/**
 * Strips query strings / fragments and token segments from URLs or route paths while preserving
 * Next.js route templates such as `/[locale]/order/[token]` and `/manage/invite/[token]`.
 */
export function scrubUrlOrPath(raw: string): string {
  const withoutQueryOrHash = raw.split(/[?#]/, 1)[0] ?? raw;
  return scrubTokenPaths(withoutQueryOrHash);
}

/**
 * Redacts PII and secrets from arbitrary text while keeping error descriptions, UUIDs,
 * ISO timestamps, and parameterized route templates readable.
 */
export function scrubText(raw: string): string {
  let out = raw;

  out = out.replace(PG_KEY_DETAIL_RE, `$1${REDACTED}$2`);
  out = out.replace(BEARER_RE, `Bearer ${REDACTED}`);
  out = out.replace(JWT_RE, "[jwt]");
  out = out.replace(LABELED_SECRET_FIELD_RE, `$1${REDACTED}`);
  out = out.replace(LABELED_TEXT_FIELD_RE, `$1${REDACTED}`);
  out = out.replace(LABELED_TOKEN_FIELD_RE, `$1${REDACTED}`);

  // Strip query strings / fragments on URLs and concrete root-relative paths before path scrubbing.
  out = out.replace(FULL_URL_RE, (match) => scrubUrlOrPath(match));
  out = out.replace(
    ROOT_RELATIVE_QUERY_OR_HASH_RE,
    (_match, prefix: string, pathPart: string) => `${prefix}${scrubTokenPaths(pathPart)}`,
  );
  out = scrubTokenPaths(out);

  out = out.replace(EMAIL_RE, "[email]");
  out = out.replace(STREET_ADDRESS_RE, "[address]");
  out = out.replace(E164_PHONE_RE, "[phone]");
  out = out.replace(PAREN_PHONE_RE, "[phone]");
  out = out.replace(FR_PHONE_RE, "[phone]");
  out = out.replace(LONG_DIGITS_PHONE_RE, "[phone]");

  return out;
}

const SYSTEM_NAME_CONTEXTS = new Set(["runtime", "os", "browser", "app", "trace", "nextjs"]);

function scrubUnknownValue(value: unknown, depth = 0, allowBareName = false): unknown {
  if (depth > 6) return REDACTED;
  if (typeof value === "string") return scrubText(value);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => scrubUnknownValue(item, depth + 1, allowBareName));
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (DROP_OBJECT_KEY_RE.test(key)) continue;
    if (PII_OBJECT_KEY_RE.test(key) && !(allowBareName && key.toLowerCase() === "name")) {
      out[key] = REDACTED;
      continue;
    }
    out[key] = scrubUnknownValue(entry, depth + 1, false);
  }
  return out;
}

function scrubStringMap(
  record: Record<string, string | number | boolean | bigint | symbol | null | undefined>,
): Record<string, string | number | boolean | bigint | symbol | null | undefined> {
  const out: Record<string, string | number | boolean | bigint | symbol | null | undefined> = {};
  for (const [key, value] of Object.entries(record)) {
    if (PII_OBJECT_KEY_RE.test(key)) continue;
    out[key] = typeof value === "string" ? scrubText(value) : value;
  }
  return out;
}

const BREADCRUMB_URL_KEYS = new Set(["url", "from", "to"]);

export function scrubSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === "console") return null;

  const nextData: Record<string, unknown> | undefined = breadcrumb.data
    ? (() => {
        const cleaned: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(breadcrumb.data)) {
          if (DROP_OBJECT_KEY_RE.test(key)) continue;
          if (BREADCRUMB_URL_KEYS.has(key) && typeof value === "string") {
            cleaned[key] = scrubUrlOrPath(value);
            continue;
          }
          if (PII_OBJECT_KEY_RE.test(key)) {
            cleaned[key] = REDACTED;
            continue;
          }
          cleaned[key] = scrubUnknownValue(value, 1);
        }
        return cleaned;
      })()
    : undefined;

  return {
    ...breadcrumb,
    ...(breadcrumb.message !== undefined ? { message: scrubText(breadcrumb.message) } : {}),
    ...(nextData !== undefined ? { data: nextData } : {}),
  };
}

function scrubContexts(contexts: ErrorEvent["contexts"]): ErrorEvent["contexts"] {
  if (!contexts) return undefined;
  const out: NonNullable<ErrorEvent["contexts"]> = {};
  for (const [key, ctx] of Object.entries(contexts)) {
    if (key === "user" || key === "request") continue;
    if (!ctx || typeof ctx !== "object") continue;
    if (key === "nextjs") {
      const nextjsCtx = scrubUnknownValue(ctx, 1, true) as Record<string, unknown>;
      if (typeof ctx.request_path === "string") {
        nextjsCtx.request_path = scrubUrlOrPath(ctx.request_path);
      }
      out[key] = nextjsCtx;
      continue;
    }
    out[key] = scrubUnknownValue(ctx, 1, SYSTEM_NAME_CONTEXTS.has(key)) as NonNullable<
      ErrorEvent["contexts"]
    >[string];
  }
  return out;
}

function scrubException(exception: ErrorEvent["exception"]): ErrorEvent["exception"] {
  if (!exception?.values) return exception;
  return {
    ...exception,
    values: exception.values.map((item) => ({
      ...item,
      ...(item.value !== undefined ? { value: scrubText(item.value) } : {}),
      ...(item.stacktrace?.frames
        ? {
            stacktrace: {
              ...item.stacktrace,
              frames: item.stacktrace.frames.map((frame) => {
                const { vars: _droppedVars, ...rest } = frame;
                return {
                  ...rest,
                  ...(rest.abs_path !== undefined
                    ? { abs_path: scrubUrlOrPath(rest.abs_path) }
                    : {}),
                  ...(rest.filename !== undefined
                    ? { filename: scrubUrlOrPath(rest.filename) }
                    : {}),
                };
              }),
            },
          }
        : {}),
    })),
  };
}

/**
 * Pure `beforeSend` scrubber: strips guest PII, tokens, cookies, headers, request bodies,
 * query strings, and user context while preserving route templates, error types, release,
 * and environment. Never mutates the input event.
 */
export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  const { user: _droppedUser, sdkProcessingMetadata: _droppedMeta, request, ...rest } = event;

  const scrubbedRequest = request
    ? {
        ...(request.method !== undefined ? { method: request.method } : {}),
        ...(request.url !== undefined ? { url: scrubUrlOrPath(request.url) } : {}),
      }
    : undefined;

  return {
    ...rest,
    ...(rest.message !== undefined ? { message: scrubText(rest.message) } : {}),
    ...(rest.logentry !== undefined
      ? {
          logentry: {
            ...(rest.logentry.message !== undefined
              ? { message: scrubText(rest.logentry.message) }
              : {}),
          },
        }
      : {}),
    ...(rest.transaction !== undefined ? { transaction: scrubUrlOrPath(rest.transaction) } : {}),
    ...(scrubbedRequest !== undefined ? { request: scrubbedRequest } : {}),
    ...(rest.contexts !== undefined ? { contexts: scrubContexts(rest.contexts) } : {}),
    ...(rest.tags !== undefined ? { tags: scrubStringMap(rest.tags) } : {}),
    ...(rest.extra !== undefined
      ? { extra: scrubUnknownValue(rest.extra, 0) as Record<string, unknown> }
      : {}),
    ...(rest.exception !== undefined ? { exception: scrubException(rest.exception) } : {}),
    ...(rest.breadcrumbs !== undefined
      ? {
          breadcrumbs: rest.breadcrumbs
            .map((crumb) => scrubSentryBreadcrumb(crumb))
            .filter((crumb): crumb is Breadcrumb => crumb !== null),
        }
      : {}),
  };
}
