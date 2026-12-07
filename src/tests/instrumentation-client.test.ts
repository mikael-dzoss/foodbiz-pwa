import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clientMonitoringMocks = vi.hoisted(() => ({
  initBrowserMonitoring: vi.fn(() => true),
}));

vi.mock("@/lib/monitoring/client", () => ({
  initBrowserMonitoring: clientMonitoringMocks.initBrowserMonitoring,
}));

describe("instrumentation-client", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not initialize browser monitoring without DSN or in dev/test/mock", async () => {
    await import("@/instrumentation-client");
    await vi.waitFor(() => {
      expect(clientMonitoringMocks.initBrowserMonitoring).not.toHaveBeenCalled();
    });
  });

  it("initializes browser monitoring when enabled", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://public@o12345.ingest.de.sentry.io/67890");

    await import("@/instrumentation-client");
    await vi.waitFor(() => {
      expect(clientMonitoringMocks.initBrowserMonitoring).toHaveBeenCalledTimes(1);
    });
  });
});
