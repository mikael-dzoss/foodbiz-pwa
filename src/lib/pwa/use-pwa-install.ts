"use client";

import { useSyncExternalStore } from "react";
import {
  getPwaInstallState,
  getServerPwaInstallState,
  promptPwaInstall,
  subscribePwaInstall,
} from "./install-store";
import {
  detectManualPlatform,
  isInAppPlatform,
  isIosUserAgent,
  type InstallPlatform,
  type ManualInstallPlatform,
} from "./platform";

function subscribeStandalone(callback: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getStandaloneSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return (
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function usePwaStandalone(): boolean {
  return useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false);
}

let cachedManualPlatformKey: string | null = null;
let cachedManualPlatform: ManualInstallPlatform | null = "generic";

/**
 * Reads the navigator and standalone snapshot for manual install guidance.
 * Returns `null` when running standalone and falls back to `"generic"` on SSR.
 */
export function getManualPlatformSnapshot(): ManualInstallPlatform | null {
  if (typeof navigator === "undefined") return "generic";
  const userAgent = navigator.userAgent ?? "";
  const platform = navigator.platform ?? "";
  const maxTouchPoints = navigator.maxTouchPoints ?? 0;
  const isStandalone = getStandaloneSnapshot();
  const key = `${userAgent}\0${platform}\0${maxTouchPoints}\0${isStandalone ? "1" : "0"}`;
  if (key === cachedManualPlatformKey) return cachedManualPlatform;
  cachedManualPlatformKey = key;
  cachedManualPlatform = detectManualPlatform({
    userAgent,
    platform,
    maxTouchPoints,
    isStandalone,
  });
  return cachedManualPlatform;
}

function getIosSnapshot(): boolean {
  if (typeof navigator === "undefined") return false;
  return isIosUserAgent({
    userAgent: navigator.userAgent ?? "",
    platform: navigator.platform ?? "",
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
  });
}

const noopSubscribe = () => () => {};

export type PwaInstallOutcome = "accepted" | "dismissed" | "unavailable";

/** Shared PWA install state: native prompt (Chromium), platform detection and standalone mode. */
export function usePwaInstall() {
  const { deferredPrompt, installed } = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallState,
    getServerPwaInstallState,
  );
  const isRunningStandalone = usePwaStandalone();
  const manualPlatform = useSyncExternalStore(
    subscribeStandalone,
    getManualPlatformSnapshot,
    () => "generic" as const,
  );
  const isIos = useSyncExternalStore(noopSubscribe, getIosSnapshot, () => false);

  const isStandalone = isRunningStandalone || installed;
  const canPrompt = deferredPrompt !== null;
  const platform: InstallPlatform =
    isStandalone || manualPlatform === null
      ? "standalone"
      : isInAppPlatform(manualPlatform)
        ? manualPlatform
        : canPrompt
          ? "native-prompt"
          : manualPlatform;

  return {
    isStandalone,
    canPrompt,
    isIos,
    platform,
    promptInstall: promptPwaInstall,
  };
}
