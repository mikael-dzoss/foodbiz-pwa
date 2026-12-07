import { z } from "zod";
import { parseSentryDsn } from "@/lib/monitoring/config";

const emptyToUndefined = (val: unknown) =>
  typeof val === "string" && val.trim() === "" ? undefined : val;

const booleanFlagSchema = z.preprocess((val) => {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "" || normalized === "false" || normalized === "0") return false;
  }
  if (val === undefined) return false;
  return val;
}, z.boolean().default(false));

const optionalBooleanFlagSchema = z.preprocess((val) => {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
    if (normalized === "") return undefined;
  }
  return val;
}, z.boolean().optional());
const optionalSupabaseUrlSchema = z.preprocess(emptyToUndefined, z.url().optional());
const optionalSentryDsnSchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .refine((value) => parseSentryDsn(value) !== undefined, {
      error: "Invalid Sentry DSN",
    })
    .optional(),
);

/**
 * Public (browser-safe) environment variables.
 * Values must be referenced statically (`process.env.NEXT_PUBLIC_*`) so Next.js can inline them.
 */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  NEXT_PUBLIC_SITE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  NEXT_PUBLIC_SENTRY_DSN: optionalSentryDsnSchema,
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const result = publicEnvSchema.safeParse(source);
  if (!result.success) {
    const keys = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Invalid public environment variables: ${keys}. See .env.example.`);
  }
  return result.data;
}

export function parseOptionalSupabaseUrl(raw: string | undefined): string | undefined {
  const result = optionalSupabaseUrlSchema.safeParse(raw);
  return result.success ? result.data : undefined;
}

export function getOptionalSupabaseUrl(): string | undefined {
  return parseOptionalSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function parseOptionalSentryDsn(raw: string | undefined): string | undefined {
  const result = optionalSentryDsnSchema.safeParse(raw);
  return result.success ? result.data : undefined;
}

export function getOptionalSentryDsn(): string | undefined {
  return parseOptionalSentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN);
}

export function getPublicEnv(): PublicEnv {
  return parsePublicEnv({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  });
}

export const dataSourceSchema = z.enum(["mock", "supabase"]);
export type DataSource = z.infer<typeof dataSourceSchema>;

export const vercelEnvSchema = z.enum(["production", "preview", "development"]);
export type VercelEnv = z.infer<typeof vercelEnvSchema>;

function createServerEnvSchema() {
  return z
    .object({
      DATA_SOURCE: dataSourceSchema.default("mock"),
      NODE_ENV: z.string().optional(),
      APP_ENV: z.enum(["development", "test", "staging", "production"]).optional(),
      ALLOWED_MANAGER_EMAILS: z.string().optional(),
      DEV_BUSINESS_SLUG: z.string().trim().min(1).optional(),
      SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
      /** Optional Resend API key for opt-in team invitation emails (server-only; never NEXT_PUBLIC_*). */
      RESEND_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
      /** The business whose catalog the public storefront serves. Required with DATA_SOURCE=supabase. */
      STOREFRONT_BUSINESS_ID: z.preprocess(emptyToUndefined, z.uuid().optional()),
      /** Server-only beta demo flag: displays storefront demo banner and checkout notice when enabled. */
      BETA_MODE: booleanFlagSchema,
      /** Optional product analytics override (disabled in dev/test/E2E unless explicitly enabled). */
      ANALYTICS_ENABLED: optionalBooleanFlagSchema,
      /** E2E test-hooks flag (set by playwright.config.ts only). */
      E2E_TEST_HOOKS: z.preprocess(emptyToUndefined, z.string().optional()),
      /** Vercel system variables (set automatically on Vercel; leave unset locally). */
      VERCEL_ENV: z.preprocess(emptyToUndefined, vercelEnvSchema.optional()),
      VERCEL_URL: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
      VERCEL_BRANCH_URL: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
      VERCEL_GIT_COMMIT_SHA: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
      /** Optional Sentry configuration (build/server-only except DSN; never prefix auth tokens with NEXT_PUBLIC_). */
      SENTRY_ENVIRONMENT: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
      SENTRY_AUTH_TOKEN: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
      SENTRY_ORG: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
      SENTRY_PROJECT: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    })
    .refine(
      (data) => data.DATA_SOURCE !== "supabase" || data.STOREFRONT_BUSINESS_ID !== undefined,
      {
        error: "STOREFRONT_BUSINESS_ID is required when DATA_SOURCE is 'supabase'",
        path: ["STOREFRONT_BUSINESS_ID"],
      },
    )
    .refine(
      (data) => {
        const nodeEnv = data.NODE_ENV ?? process.env.NODE_ENV;
        const appEnv = data.APP_ENV ?? process.env.APP_ENV;
        if ((nodeEnv === "production" || appEnv === "production") && data.DATA_SOURCE === "mock") {
          return false;
        }
        return true;
      },
      {
        error:
          "Mock manager session cannot be enabled in production: DATA_SOURCE cannot be 'mock' in production",
        path: ["DATA_SOURCE"],
      },
    );
}

let cachedServerEnvSchema: ReturnType<typeof createServerEnvSchema> | undefined;

export type ServerEnv = z.infer<ReturnType<typeof createServerEnvSchema>>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const schema = (cachedServerEnvSchema ??= createServerEnvSchema());
  const result = schema.safeParse(source);
  if (!result.success) {
    const keys = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join(", ");
    throw new Error(`Invalid server environment variables: ${keys}. See .env.example.`);
  }
  return result.data;
}

export function getServerEnv(): ServerEnv {
  return parseServerEnv({
    DATA_SOURCE: process.env.DATA_SOURCE,
    NODE_ENV: process.env.NODE_ENV,
    APP_ENV: process.env.APP_ENV,
    ALLOWED_MANAGER_EMAILS: process.env.ALLOWED_MANAGER_EMAILS,
    DEV_BUSINESS_SLUG: process.env.DEV_BUSINESS_SLUG,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    STOREFRONT_BUSINESS_ID: process.env.STOREFRONT_BUSINESS_ID,
    BETA_MODE: process.env.BETA_MODE,
    ANALYTICS_ENABLED: process.env.ANALYTICS_ENABLED,
    E2E_TEST_HOOKS: process.env.E2E_TEST_HOOKS,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    VERCEL_BRANCH_URL: process.env.VERCEL_BRANCH_URL,
    VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA,
    SENTRY_ENVIRONMENT: process.env.SENTRY_ENVIRONMENT,
    SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN,
    SENTRY_ORG: process.env.SENTRY_ORG,
    SENTRY_PROJECT: process.env.SENTRY_PROJECT,
  });
}
