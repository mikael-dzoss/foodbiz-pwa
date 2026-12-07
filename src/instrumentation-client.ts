import { isErrorMonitoringEnabled, readMonitoringEnv } from "@/lib/monitoring/config";

export function setupClientMonitoring(): void {
  if (!isErrorMonitoringEnabled(readMonitoringEnv())) return;
  void import("@/lib/monitoring/client")
    .then(({ initBrowserMonitoring }) => {
      initBrowserMonitoring();
    })
    .catch(() => {
      // Monitoring failures must never block client hydration.
    });
}

setupClientMonitoring();
