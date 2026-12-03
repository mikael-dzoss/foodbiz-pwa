"use client";

import { useEffect, useRef, useState } from "react";
import type { ServiceWorkerUpdateDictionary } from "@/domain/i18n/manager-types";
import { Alert, Button } from "@/components/ui";

export interface ServiceWorkerManagerProps {
  copy: ServiceWorkerUpdateDictionary;
}

export function ServiceWorkerManager({ copy }: ServiceWorkerManagerProps) {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const updateAccepted = useRef(false);
  const reloaded = useRef(false);

  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    const container = navigator.serviceWorker;
    const installers = new Set<ServiceWorker>();
    const cleanups: Array<() => void> = [];
    let mounted = true;

    const onControllerChange = () => {
      if (!updateAccepted.current || reloaded.current) return;
      reloaded.current = true;
      globalThis.location.reload();
    };

    const observeRegistration = (registration: ServiceWorkerRegistration) => {
      if (registration.waiting) setWaitingWorker(registration.waiting);

      const onStateChange = (worker: ServiceWorker) => {
        if (worker.state === "installed" && container.controller) {
          setWaitingWorker(registration.waiting ?? worker);
        }
      };

      const onUpdateFound = () => {
        const worker = registration.installing;
        if (!worker || installers.has(worker)) return;
        installers.add(worker);
        const handleStateChange = () => onStateChange(worker);
        worker.addEventListener("statechange", handleStateChange);
        cleanups.push(() => worker.removeEventListener("statechange", handleStateChange));
      };

      registration.addEventListener("updatefound", onUpdateFound);
      cleanups.push(() => registration.removeEventListener("updatefound", onUpdateFound));
      onUpdateFound();
    };

    container.addEventListener("controllerchange", onControllerChange);
    void container
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (mounted) observeRegistration(registration);
      })
      .catch(() => undefined);

    return () => {
      mounted = false;
      container.removeEventListener("controllerchange", onControllerChange);
      for (const cleanup of cleanups) cleanup();
    };
  }, []);

  const acceptUpdate = () => {
    if (!waitingWorker) return;
    updateAccepted.current = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
    setWaitingWorker(null);
  };

  return (
    <div role="status" className="fixed inset-x-4 top-4 z-50 mx-auto max-w-md">
      {waitingWorker ? (
        <Alert
          tone="info"
          title={copy.title}
          role="none"
          data-testid="sw-update-prompt"
          className="shadow-lg"
        >
          <p>{copy.description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" onClick={acceptUpdate} data-testid="sw-update-accept">
              {copy.update}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setWaitingWorker(null)}
              data-testid="sw-update-dismiss"
            >
              {copy.later}
            </Button>
          </div>
        </Alert>
      ) : null}
    </div>
  );
}
