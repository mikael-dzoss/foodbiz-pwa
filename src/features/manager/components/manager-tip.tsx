"use client";

import { useEffect, useId, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, Lightbulb, X } from "lucide-react";
import type { ManagerTipId } from "@/domain/i18n/areas/onboarding";
import { resolveInitialOnboardingStep, type ManagerOnboarding } from "@/domain/onboarding";
import { REPLAY_MANAGER_TOUR_EVENT } from "@/lib/pwa/onboarding-events";
import { useManagerLocale } from "@/components/i18n";
import { Button } from "@/components/ui";

export const SESSION_TIP_SHOWN_KEY = "foodbiz_manager_tip_shown";

export const MANAGER_TIP_ROUTES: Record<ManagerTipId, string> = {
  "orders-filter": "/manage/orders",
  "default-period": "/manage/settings/app-preferences",
  "products-availability": "/manage/products",
  "install-app": "/manage/settings/app-preferences",
  "expenses-tracking": "/manage/expenses",
  "customers-history": "/manage/customers",
  "opening-hours": "/manage/settings/opening-hours",
};

/** Pure tip selector with an injectable random source (`[0, 1)`). */
export function pickManagerTip<T>(
  tips: readonly T[],
  random: () => number = Math.random,
): T | undefined {
  if (tips.length === 0) return undefined;
  const raw = random();
  const clamped = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999999) : 0;
  const index = Math.floor(clamped * tips.length);
  return tips[index];
}

function readSessionTipShown(): boolean {
  try {
    return (
      typeof window !== "undefined" && window.sessionStorage.getItem(SESSION_TIP_SHOWN_KEY) !== null
    );
  } catch {
    return false;
  }
}

function writeSessionTipShown(tipId: string): void {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(SESSION_TIP_SHOWN_KEY, tipId);
    }
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

interface ActiveTipMount {
  mountId: string;
  tipId: ManagerTipId;
}

let activeMount: ActiveTipMount | null = null;
const listeners = new Set<() => void>();

function subscribeTips(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyTipListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function getTipIdForMount(mountId: string): ManagerTipId | null {
  return activeMount?.mountId === mountId ? activeMount.tipId : null;
}

export interface ManagerTipProps {
  initialOnboarding: ManagerOnboarding;
  random?: () => number;
}

export function ManagerTip({ initialOnboarding, random = Math.random }: ManagerTipProps) {
  const mountId = useId();
  const { dict } = useManagerLocale();
  const tipsDict = dict.onboarding.tips;
  const onboardingActive = resolveInitialOnboardingStep(initialOnboarding) !== "done";

  const activeTipId = useSyncExternalStore(
    subscribeTips,
    () => getTipIdForMount(mountId),
    () => null,
  );

  useEffect(() => {
    const handleReplay = () => {
      if (activeMount?.mountId === mountId) {
        activeMount = null;
        notifyTipListeners();
      }
    };
    window.addEventListener(REPLAY_MANAGER_TOUR_EVENT, handleReplay);
    return () => {
      window.removeEventListener(REPLAY_MANAGER_TOUR_EVENT, handleReplay);
      // A remount gets a new mountId: release the slot so the shown tip is not orphaned.
      if (activeMount?.mountId === mountId) {
        activeMount = null;
      }
    };
  }, [mountId]);

  useEffect(() => {
    if (onboardingActive) return;
    if (activeMount?.mountId === mountId) return;
    if (readSessionTipShown()) return;

    const picked = pickManagerTip(tipsDict.items, random);
    if (!picked) return;

    writeSessionTipShown(picked.id);
    activeMount = { mountId, tipId: picked.id };
    notifyTipListeners();
  }, [mountId, onboardingActive, random, tipsDict.items]);

  if (onboardingActive || !activeTipId) {
    return null;
  }

  const tip = tipsDict.items.find((item) => item.id === activeTipId);
  if (!tip) {
    return null;
  }

  const href = MANAGER_TIP_ROUTES[tip.id];

  const handleDismiss = () => {
    writeSessionTipShown(tip.id);
    if (activeMount?.mountId === mountId) {
      activeMount = null;
      notifyTipListeners();
    }
  };

  return (
    <div
      role="status"
      aria-label={tipsDict.regionLabel}
      data-testid="manager-tip-card"
      className="border-border bg-card text-card-foreground mx-auto mb-4 w-full max-w-xl rounded-xl border p-3.5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="bg-primary-soft text-primary-soft-foreground mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
        >
          <Lightbulb className="h-5 w-5" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-label-sm text-primary">{tipsDict.badge}</p>
          <p className="text-label-md text-foreground mt-0.5">{tip.title}</p>
          <p className="text-body-sm text-muted-foreground mt-0.5">{tip.body}</p>
          {href && (
            <Link
              href={href}
              data-testid="manager-tip-link"
              className="text-info focus-visible:ring-ring text-label-sm mt-1.5 inline-flex min-h-9 items-center gap-1 rounded-md hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              <span>{tip.cta}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleDismiss}
          aria-label={tipsDict.dismissLabel}
          data-testid="manager-tip-dismiss"
          className="text-muted-foreground hover:text-foreground -mt-1 -mr-1 h-11 min-h-11 w-11 min-w-11 shrink-0 rounded-lg"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
