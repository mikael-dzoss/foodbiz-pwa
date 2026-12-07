"use server";

import { isProductAnalyticsEnabled } from "@/config/analytics";
import { getServerEnv } from "@/config/env";
import {
  AnalyticsRepoError,
  PRODUCT_ANALYTICS,
  recordAnalyticsEventInputSchema,
} from "@/domain/product-analytics";
import { defineAction } from "@/lib/actions/define-action";
import { ActionError } from "@/lib/actions/types";
import { logAntiAbuseRejection } from "@/lib/anti-abuse-log";
import { getManagerSession } from "@/lib/auth";
import { logEvent } from "@/lib/log";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getRepositories } from "@/lib/repositories";
import { getStorefrontBusinessId } from "@/lib/repositories/storefront";
import { readClientIp } from "@/lib/request/client-ip";
import { createClient } from "@/lib/supabase/server";

export interface RecordAnalyticsEventActionData {
  readonly recorded: boolean;
}

/**
 * Records a cookieless page_view or feature_interest event through `record_analytics_event`.
 * Public Server Action with zod input validation and per-IP in-memory rate limiting (skipped
 * when the client IP is unknown). Failures during persistence are silent and logged server-side
 * without PII so analytics never disrupt navigation or user flows.
 */
export const recordAnalyticsEventAction = defineAction(
  "recordAnalyticsEvent",
  { auth: "public", input: recordAnalyticsEventInputSchema },
  async ({ input }): Promise<RecordAnalyticsEventActionData> => {
    if (!isProductAnalyticsEnabled()) {
      return { recorded: false };
    }

    const clientIp = await readClientIp();
    if (clientIp) {
      const allowed = getGlobalRateLimiter().check(
        `analytics-ip:${clientIp}`,
        PRODUCT_ANALYTICS.RATE_LIMIT_IP_MAX_PER_MINUTE,
        PRODUCT_ANALYTICS.RATE_LIMIT_IP_WINDOW_MS,
      ).allowed;
      if (!allowed) {
        logAntiAbuseRejection({ reason: "analytics_rate_limit_ip", ip: clientIp });
        throw new ActionError("RATE_LIMITED");
      }
    }

    const businessId =
      input.surface === "storefront"
        ? getStorefrontBusinessId()
        : ((await getManagerSession())?.user.businessId ?? null);

    const env = getServerEnv();
    const supabase = env.DATA_SOURCE === "supabase" ? await createClient() : null;
    const repos = supabase ? getRepositories("supabase", async () => supabase) : getRepositories();

    try {
      await repos.analytics.recordEvent({
        businessId,
        kind: input.kind,
        surface: input.surface,
        path: input.path,
        featureKey: input.featureKey,
        locale: input.locale,
        referrerHost: input.referrerHost,
        deviceClass: input.deviceClass,
      });
      return { recorded: true };
    } catch (err) {
      logEvent("warn", "analytics_record_failed", {
        kind: input.kind,
        surface: input.surface,
        code: err instanceof AnalyticsRepoError ? err.code : undefined,
        errorName: err instanceof Error ? err.name : typeof err,
      });
      return { recorded: false };
    }
  },
);
