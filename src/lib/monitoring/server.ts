import * as Sentry from "@sentry/nextjs";
import {
  isErrorMonitoringEnabled,
  NO_PII_DATA_COLLECTION,
  parseSentryDsn,
  resolveSentryEnvironment,
  resolveSentryRelease,
  type MonitoringEnvSource,
} from "./config";
import { readServerMonitoringEnv } from "./server-config";
import { scrubSentryBreadcrumb, scrubSentryEvent } from "./scrub";

type RequestErrorArgs = Parameters<typeof Sentry.captureRequestError>;

const SERVER_FLUSH_TIMEOUT_MS = 2000;

let initialized = false;

async function flushServerMonitoring(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve(Sentry.flush(SERVER_FLUSH_TIMEOUT_MS)),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SERVER_FLUSH_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // Monitoring flush failures must never delay beyond bound or mask errors.
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Initializes Sentry for Node.js and Edge server runtimes when enabled. Tracing and
 * local-variable capture are off; `dataCollection` disables PII, cookies, headers, bodies, and
 * query parameters, and every event/breadcrumb passes through the PII scrubber.
 */
export function initServerMonitoring(envOverride?: MonitoringEnvSource): boolean {
  const source = envOverride ?? readServerMonitoringEnv();
  if (!isErrorMonitoringEnabled(source)) return false;

  const dsn = parseSentryDsn(source.NEXT_PUBLIC_SENTRY_DSN);
  if (!dsn) return false;
  if (initialized) return true;

  Sentry.init({
    dsn,
    enabled: true,
    environment: resolveSentryEnvironment(source),
    release: resolveSentryRelease(source),
    dataCollection: { ...NO_PII_DATA_COLLECTION },
    tracesSampleRate: undefined,
    integrations: (defaults) =>
      defaults.filter((integration) => integration.name !== "LocalVariables"),
    beforeSend: (event) => scrubSentryEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
  });

  initialized = true;
  return true;
}

/**
 * Reports an unhandled Next.js request error to Sentry with headers stripped and the raw
 * concrete path replaced by the parameterized route template (`context.routePath`).
 */
export async function captureServerRequestError(
  error: RequestErrorArgs[0],
  request: RequestErrorArgs[1],
  context: RequestErrorArgs[2],
  envOverride?: MonitoringEnvSource,
): Promise<void> {
  if (!initServerMonitoring(envOverride)) return;

  try {
    await Promise.resolve(
      Sentry.captureRequestError(
        error,
        {
          path: context.routePath,
          method: request.method,
          headers: {},
        },
        context,
      ),
    );
    await flushServerMonitoring();
  } catch {
    // Monitoring must never mask or rethrow over the original request error.
  }
}

/** Reports and flushes (bounded to 2s) an unexpected (`INTERNAL`) Server Action error. */
export async function captureServerActionError(
  actionName: string,
  error: unknown,
  envOverride?: MonitoringEnvSource,
): Promise<void> {
  if (!initServerMonitoring(envOverride)) return;

  try {
    Sentry.withScope((scope) => {
      scope.setTag("action", actionName);
      scope.setTag("mechanism", "server_action");
      Sentry.captureException(error);
    });
    await flushServerMonitoring();
  } catch {
    // Monitoring must never break action failure responses.
  }
}
