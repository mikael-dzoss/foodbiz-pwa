import { isErrorMonitoringEnabled, readClientMonitoringEnv } from "@/lib/monitoring/config";

export function setupClientMonitoring(): void {
  if (!isErrorMonitoringEnabled(readClientMonitoringEnv())) return;
  void import("@/lib/monitoring/client")
    .then(({ initBrowserMonitoring }) => {
      initBrowserMonitoring();
    })
    .catch(() => {
      // Monitoring failures must never block client hydration.
    });
}

setupClientMonitoring();
