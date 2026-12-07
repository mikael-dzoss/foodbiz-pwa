import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentryMocks = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureRequestError: vi.fn(),
  resolveCurrentRoute: vi.fn(() => undefined as string | undefined),
  withScope: vi.fn(
    (
      cb: (scope: {
        setTag: ReturnType<typeof vi.fn>;
        setContext: ReturnType<typeof vi.fn>;
      }) => void,
    ) => {
      cb({
        setTag: vi.fn(),
        setContext: vi.fn(),
      });
    },
  ),
  getDefaultIntegrations: vi.fn(() => [
    { name: "BrowserTracing" },
    { name: "LocalVariables" },
    { name: "InboundFilters" },
  ]),
}));

vi.mock("@sentry/nextjs", () => ({
  init: sentryMocks.init,
  captureException: sentryMocks.captureException,
  captureRequestError: sentryMocks.captureRequestError,
  resolveCurrentRoute: sentryMocks.resolveCurrentRoute,
  withScope: sentryMocks.withScope,
  getDefaultIntegrations: sentryMocks.getDefaultIntegrations,
}));

const DSN = "https://public@o12345.ingest.de.sentry.io/67890";

describe("monitoring SDK wrappers", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("never initializes Sentry on browser or server without a DSN or in dev/test/mock", async () => {
    const { initBrowserMonitoring, captureBrowserException } = await import("../client");
    const { initServerMonitoring, captureServerRequestError, captureServerActionError } =
      await import("../server");

    // Default test env, no DSN
    expect(initBrowserMonitoring()).toBe(false);
    expect(initServerMonitoring()).toBe(false);
    captureBrowserException(new Error("boom"), { boundary: "global" });
    await captureServerRequestError(
      new Error("boom"),
      { path: "/en", method: "GET", headers: {} },
      { routerKind: "App Router", routePath: "/[locale]", routeType: "render" },
    );
    captureServerActionError("testAction", new Error("boom"));
    expect(sentryMocks.init).not.toHaveBeenCalled();
    expect(sentryMocks.captureException).not.toHaveBeenCalled();
    expect(sentryMocks.captureRequestError).not.toHaveBeenCalled();

    // Even with a DSN, stays off in development, test, mock, and E2E_TEST_HOOKS
    for (const env of [
      { NEXT_PUBLIC_SENTRY_DSN: DSN, NODE_ENV: "development", DATA_SOURCE: "supabase" },
      { NEXT_PUBLIC_SENTRY_DSN: DSN, NODE_ENV: "test", DATA_SOURCE: "supabase" },
      {
        NEXT_PUBLIC_SENTRY_DSN: DSN,
        NODE_ENV: "production",
        APP_ENV: "development",
        DATA_SOURCE: "supabase",
      },
      {
        NEXT_PUBLIC_SENTRY_DSN: DSN,
        NODE_ENV: "production",
        APP_ENV: "test",
        DATA_SOURCE: "supabase",
      },
      { NEXT_PUBLIC_SENTRY_DSN: DSN, NODE_ENV: "production", DATA_SOURCE: "mock" },
      {
        NEXT_PUBLIC_SENTRY_DSN: DSN,
        NODE_ENV: "production",
        DATA_SOURCE: "supabase",
        E2E_TEST_HOOKS: "1",
      },
    ]) {
      expect(initBrowserMonitoring(env)).toBe(false);
      expect(initServerMonitoring(env)).toBe(false);
    }
    expect(sentryMocks.init).not.toHaveBeenCalled();
  });

  it("initializes browser SDK with sendDefaultPii=false, no tracing/replay, and scrubber hooks when enabled", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "commit-sha-123");

    const { initBrowserMonitoring, captureBrowserException } = await import("../client");

    expect(initBrowserMonitoring()).toBe(true);
    expect(initBrowserMonitoring()).toBe(true); // idempotent
    expect(sentryMocks.init).toHaveBeenCalledTimes(1);

    const opts = sentryMocks.init.mock.calls[0][0];
    expect(opts.dsn).toBe(DSN);
    expect(opts.environment).toBe("staging");
    expect(opts.release).toBe("commit-sha-123");
    expect(opts.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    });
    expect(opts.tracesSampleRate).toBeUndefined();
    expect(opts.replaysSessionSampleRate).toBe(0);
    expect(opts.replaysOnErrorSampleRate).toBe(0);
    expect(typeof opts.beforeSend).toBe("function");
    expect(typeof opts.beforeBreadcrumb).toBe("function");
    expect(
      opts.beforeSend({
        type: undefined,
        message: "mail alice@example.com",
        user: { email: "alice@example.com" },
      }).user,
    ).toBeUndefined();
    expect(
      opts.beforeBreadcrumb({
        category: "navigation",
        data: { to: "/fr/order/tk-secret?token=abc" },
      }).data?.to,
    ).toBe("/[locale]/order/[token]");

    const filtered = opts.integrations([{ name: "BrowserTracing" }, { name: "InboundFilters" }]);
    expect(filtered.map((i: { name: string }) => i.name)).toEqual(["InboundFilters"]);

    captureBrowserException(new Error("render crash"), { boundary: "manage-error" });
    expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
  });

  it("initializes server SDK and strips request headers/raw path before captureRequestError", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "commit-sha-456");

    const { initServerMonitoring, captureServerRequestError, captureServerActionError } =
      await import("../server");

    expect(initServerMonitoring()).toBe(true);
    expect(sentryMocks.init).toHaveBeenCalledTimes(1);
    const opts = sentryMocks.init.mock.calls[0][0];
    expect(opts.dsn).toBe(DSN);
    expect(opts.environment).toBe("preview");
    expect(opts.release).toBe("commit-sha-456");
    expect(opts.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    });
    expect(opts.tracesSampleRate).toBeUndefined();
    expect(typeof opts.beforeSend).toBe("function");
    expect(typeof opts.beforeBreadcrumb).toBe("function");
    expect(
      opts.beforeSend({
        type: undefined,
        message: "mail alice@example.com",
        user: { email: "alice@example.com" },
      }).user,
    ).toBeUndefined();
    expect(
      opts.beforeBreadcrumb({
        category: "navigation",
        data: { to: "/fr/order/tk-secret?token=abc" },
      }).data?.to,
    ).toBe("/[locale]/order/[token]");

    const filtered = opts.integrations([{ name: "LocalVariables" }, { name: "Http" }]);
    expect(filtered.map((i: { name: string }) => i.name)).toEqual(["Http"]);

    await captureServerRequestError(
      new Error("db fail"),
      {
        path: "/fr/order/tk-secret?phone=0612345678",
        method: "GET",
        headers: { cookie: "secret=1", authorization: "Bearer x" },
      },
      {
        routerKind: "App Router",
        routePath: "/[locale]/order/[token]",
        routeType: "render",
      },
    );

    expect(sentryMocks.captureRequestError).toHaveBeenCalledWith(
      expect.any(Error),
      {
        path: "/[locale]/order/[token]",
        method: "GET",
        headers: {},
      },
      {
        routerKind: "App Router",
        routePath: "/[locale]/order/[token]",
        routeType: "render",
      },
    );

    captureServerActionError("createOrderAction", new Error("unexpected"));
    expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
  });

  it("bridges client boundary errors lazily only when enabled", async () => {
    const { reportClientError } = await import("../client-report");

    // Disabled in test env -> does not init or capture
    reportClientError(new Error("ignored"), "storefront");
    await vi.waitFor(() => {
      expect(sentryMocks.init).not.toHaveBeenCalled();
    });

    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    reportClientError(new Error("boom"), "storefront");
    await vi.waitFor(() => {
      expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
    });
  });
});
