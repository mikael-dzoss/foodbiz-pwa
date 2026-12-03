"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import {
  Check,
  CheckCircle2,
  Download,
  Globe,
  LayoutDashboard,
  MoreHorizontal,
  Package,
  Plus,
  ShoppingBag,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import { APP_METADATA } from "@/config/app";
import { getDictionary, interpolate, type SupportedLocale } from "@/domain/i18n";
import { resolveInitialOnboardingStep, type ManagerOnboarding } from "@/domain/onboarding";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { REPLAY_MANAGER_TOUR_EVENT } from "@/lib/pwa/onboarding-events";
import { usePwaInstall } from "@/lib/pwa/use-pwa-install";
import { cn } from "@/lib/utils";
import { useManagerLocale } from "@/components/i18n";
import { InstallGuide } from "@/components/pwa";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import {
  completeFirstLoginLocaleAction,
  updateManagerTourStatusAction,
} from "@/features/settings/actions";

export const SESSION_TOUR_DISMISSED_KEY = "foodbiz_manager_tour_session_dismissed";

type OnboardingMode = "closed" | "language" | "tour";

interface TourStepMeta {
  key: "dashboard" | "orders" | "add" | "products" | "more" | "install";
  icon: LucideIcon;
  targetSelectors: ReadonlyArray<string>;
}

const TOUR_STEPS_META: ReadonlyArray<TourStepMeta> = [
  {
    key: "dashboard",
    icon: LayoutDashboard,
    targetSelectors: [
      '[data-testid="bottom-nav-dashboard"]',
      '[data-testid="sidebar-link-dashboard"]',
    ],
  },
  {
    key: "orders",
    icon: ShoppingBag,
    targetSelectors: ['[data-testid="bottom-nav-orders"]', '[data-testid="sidebar-link-orders"]'],
  },
  {
    key: "add",
    icon: Plus,
    targetSelectors: ['[data-testid="bottom-nav-add"]', '[data-testid="sidebar-add-button"]'],
  },
  {
    key: "products",
    icon: Package,
    targetSelectors: [
      '[data-testid="bottom-nav-products"]',
      '[data-testid="sidebar-link-products"]',
    ],
  },
  {
    key: "more",
    icon: MoreHorizontal,
    targetSelectors: ['[data-testid="bottom-nav-more"]', '[data-testid="sidebar-link-settings"]'],
  },
  {
    key: "install",
    icon: Smartphone,
    targetSelectors: [],
  },
];

const noopSubscribe = () => () => {};

function readSessionDismissed(loginSessionKey: string): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      window.sessionStorage.getItem(SESSION_TOUR_DISMISSED_KEY) === loginSessionKey
    );
  } catch {
    return false;
  }
}

function writeSessionDismissed(loginSessionKey: string): void {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(SESSION_TOUR_DISMISSED_KEY, loginSessionKey);
    }
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0 || el.offsetParent !== null;
}

export interface ManagerOnboardingProps {
  initialOnboarding: ManagerOnboarding;
  loginSessionKey?: string;
}

export function ManagerOnboardingDialog({
  initialOnboarding,
  loginSessionKey = "manager-default-login",
}: ManagerOnboardingProps) {
  const { locale: contextLocale } = useManagerLocale();
  const [onboarding, setOnboarding] = useState<ManagerOnboarding>(initialOnboarding);
  const [activeLocale, setActiveLocale] = useState<SupportedLocale>(
    initialOnboarding.preferredLocale ?? contextLocale,
  );
  const [selectedLocale, setSelectedLocale] = useState<SupportedLocale>(
    initialOnboarding.preferredLocale ?? contextLocale,
  );
  const [modeOverride, setModeOverride] = useState<OnboardingMode | null>(null);
  const [isReplay, setIsReplay] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [skipConfirming, setSkipConfirming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const { isStandalone, platform, promptInstall } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const stepTitleRef = useRef<HTMLHeadingElement>(null);
  const skipTitleRef = useRef<HTMLHeadingElement>(null);
  const hasNavigatedStepRef = useRef(false);

  // Derive initial open state after hydration to avoid SSR/client sessionStorage mismatches.
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const initialStep = resolveInitialOnboardingStep(onboarding);
  const defaultMode: OnboardingMode = !mounted
    ? "closed"
    : initialStep === "language"
      ? "language"
      : initialStep === "tour" && !readSessionDismissed(loginSessionKey)
        ? "tour"
        : "closed";
  const mode = modeOverride ?? defaultMode;

  // Listen for replay requests from App Preferences.
  useEffect(() => {
    const handleReplay = () => {
      setIsReplay(true);
      setStepIndex(0);
      setSkipConfirming(false);
      setErrorMessage(null);
      setModeOverride("tour");
    };
    window.addEventListener(REPLAY_MANAGER_TOUR_EVENT, handleReplay);
    return () => window.removeEventListener(REPLAY_MANAGER_TOUR_EVENT, handleReplay);
  }, []);

  // Subtly highlight the matching navigation target for the active tour step via data attribute.
  useEffect(() => {
    if (mode !== "tour" || skipConfirming) return;
    const meta = TOUR_STEPS_META[stepIndex];
    if (!meta || meta.targetSelectors.length === 0) return;

    const highlighted: HTMLElement[] = [];
    for (const selector of meta.targetSelectors) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el && isElementVisible(el)) {
        el.setAttribute("data-tour-highlighted", "true");
        highlighted.push(el);
      }
    }

    return () => {
      for (const el of highlighted) {
        el.removeAttribute("data-tour-highlighted");
      }
    };
  }, [mode, skipConfirming, stepIndex]);

  // Move focus to the step heading when navigating between tour steps.
  useEffect(() => {
    if (mode !== "tour" || skipConfirming) return;
    if (!hasNavigatedStepRef.current) return;
    stepTitleRef.current?.focus();
  }, [mode, skipConfirming, stepIndex]);

  // Move focus to the skip confirmation heading when entering skip confirmation.
  useEffect(() => {
    if (mode === "tour" && skipConfirming) {
      skipTitleRef.current?.focus();
    }
  }, [mode, skipConfirming]);

  const activeDict = getDictionary(activeLocale);
  const langPreviewDict = getDictionary(selectedLocale);
  const onboardingCopy = activeDict.onboarding;
  const totalSteps = Math.min(TOUR_STEPS_META.length, onboardingCopy.tour.steps.length);
  const currentMeta = TOUR_STEPS_META[stepIndex] ?? TOUR_STEPS_META[0];
  const currentStepCopy = onboardingCopy.tour.steps[stepIndex] ?? onboardingCopy.tour.steps[0];
  const StepIcon = currentMeta.icon;

  const handleLanguageConfirm = () => {
    if (isPending) return;
    setErrorMessage(null);
    startTransition(async () => {
      const res = await completeFirstLoginLocaleAction(selectedLocale);
      if (!res.ok) {
        setErrorMessage(actionErrorMessage(res, selectedLocale));
        return;
      }
      setOnboarding(res.data);
      setActiveLocale(selectedLocale);
      hasNavigatedStepRef.current = false;
      setStepIndex(0);
      setSkipConfirming(false);
      setIsReplay(false);
      setModeOverride("tour");
    });
  };

  const handleFinishTour = () => {
    setErrorMessage(null);
    if (onboarding.tourStatus !== "pending") {
      setModeOverride("closed");
      setIsReplay(false);
      return;
    }
    startTransition(async () => {
      const res = await updateManagerTourStatusAction("completed");
      if (!res.ok) {
        setErrorMessage(actionErrorMessage(res, activeLocale));
        return;
      }
      setOnboarding(res.data);
      setModeOverride("closed");
      setIsReplay(false);
    });
  };

  const handleSkipClick = () => {
    setErrorMessage(null);
    if (isReplay && onboarding.tourStatus !== "pending") {
      setModeOverride("closed");
      setIsReplay(false);
      return;
    }
    setSkipConfirming(true);
  };

  const handleRemindNextLogin = () => {
    setErrorMessage(null);
    writeSessionDismissed(loginSessionKey);
    setSkipConfirming(false);
    setModeOverride("closed");
  };

  const handleNeverAskAgain = () => {
    setErrorMessage(null);
    startTransition(async () => {
      const res = await updateManagerTourStatusAction("dismissed");
      if (!res.ok) {
        setErrorMessage(actionErrorMessage(res, activeLocale));
        return;
      }
      setOnboarding(res.data);
      setSkipConfirming(false);
      setModeOverride("closed");
    });
  };

  const handleTourOpenChange = (nextOpen: boolean) => {
    if (nextOpen) return;
    if (guideOpen) return;
    if (onboarding.tourStatus === "pending" && !skipConfirming) {
      setErrorMessage(null);
      setSkipConfirming(true);
      return;
    }
    if (onboarding.tourStatus === "pending") {
      writeSessionDismissed(loginSessionKey);
    }
    setSkipConfirming(false);
    setErrorMessage(null);
    setModeOverride("closed");
    setIsReplay(false);
  };

  const handleNativeInstall = async () => {
    setInstalling(true);
    try {
      const outcome = await promptInstall();
      if (outcome === "accepted" || outcome === "dismissed") {
        setGuideOpen(false);
      }
    } finally {
      setInstalling(false);
    }
  };

  return (
    <>
      {/* Stage 1: Mandatory first-login language picker */}
      <Dialog open={mode === "language"} onOpenChange={() => {}}>
        <DialogContent
          hideCloseButton
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          data-testid="onboarding-language-dialog"
          className="animate-pop-in w-screen-gutter max-h-dvh max-w-sm overflow-y-auto p-5 motion-reduce:animate-none"
        >
          <DialogHeader className="px-0 text-left sm:pr-0">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="bg-primary-soft text-primary-soft-foreground mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-md"
              >
                <Globe className="h-5 w-5" />
              </span>
              <div className="min-w-0 space-y-1">
                <DialogTitle className="text-foreground">
                  <span lang="en">{langPreviewDict.onboarding.language.titleEn}</span>
                  {" · "}
                  <span lang="fr">{langPreviewDict.onboarding.language.titleFr}</span>
                </DialogTitle>
                <DialogDescription>
                  <span lang="en">{langPreviewDict.onboarding.language.descriptionEn}</span>{" "}
                  <span lang="fr">{langPreviewDict.onboarding.language.descriptionFr}</span>
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div
            role="radiogroup"
            aria-label={langPreviewDict.onboarding.language.title}
            className="grid grid-cols-1 gap-2.5 py-1"
            onKeyDown={(event) => {
              if (
                event.key === "ArrowDown" ||
                event.key === "ArrowUp" ||
                event.key === "ArrowRight" ||
                event.key === "ArrowLeft"
              ) {
                event.preventDefault();
                if (isPending) return;
                setSelectedLocale((prev) => (prev === "en" ? "fr" : "en"));
                setErrorMessage(null);
              }
            }}
          >
            <Button
              type="button"
              variant="unstyled"
              size="none"
              role="radio"
              aria-checked={selectedLocale === "en"}
              aria-disabled={isPending || undefined}
              onClick={() => {
                if (isPending) return;
                setSelectedLocale("en");
                setErrorMessage(null);
              }}
              data-testid="onboarding-lang-en"
              className={cn(
                "flex min-h-11 w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors motion-reduce:transition-none",
                selectedLocale === "en"
                  ? "border-primary bg-primary-soft text-primary-soft-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              <span lang="en">{langPreviewDict.onboarding.language.english}</span>
              {selectedLocale === "en" && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
            </Button>

            <Button
              type="button"
              variant="unstyled"
              size="none"
              role="radio"
              aria-checked={selectedLocale === "fr"}
              aria-disabled={isPending || undefined}
              onClick={() => {
                if (isPending) return;
                setSelectedLocale("fr");
                setErrorMessage(null);
              }}
              data-testid="onboarding-lang-fr"
              className={cn(
                "flex min-h-11 w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors motion-reduce:transition-none",
                selectedLocale === "fr"
                  ? "border-primary bg-primary-soft text-primary-soft-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              <span lang="fr">{langPreviewDict.onboarding.language.french}</span>
              {selectedLocale === "fr" && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
            </Button>
          </div>

          {errorMessage ? (
            <Alert tone="error" data-testid="onboarding-error">
              {errorMessage}
            </Alert>
          ) : null}

          <DialogFooter className="sm:justify-stretch">
            <Button
              type="button"
              loading={isPending}
              onClick={handleLanguageConfirm}
              data-testid="onboarding-lang-continue"
              className="w-full"
            >
              {langPreviewDict.onboarding.language.continue}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Stage 2: 6-step Guided Tour */}
      <Dialog open={mode === "tour"} onOpenChange={handleTourOpenChange}>
        <DialogContent
          closeLabel={activeDict.common.close}
          data-testid="onboarding-tour-dialog"
          data-tour-target={skipConfirming ? undefined : currentMeta.key}
          className="animate-pop-in w-screen-gutter z-60 max-h-dvh max-w-sm overflow-y-auto p-5 motion-reduce:animate-none"
        >
          {skipConfirming ? (
            <>
              <DialogHeader className="text-left">
                <DialogTitle
                  ref={skipTitleRef}
                  tabIndex={-1}
                  className="text-foreground focus:outline-none"
                >
                  {onboardingCopy.tour.skipConfirmationTitle}
                </DialogTitle>
                <DialogDescription>
                  {onboardingCopy.tour.skipConfirmationDescription}
                </DialogDescription>
              </DialogHeader>

              {errorMessage ? (
                <Alert tone="error" data-testid="onboarding-error">
                  {errorMessage}
                </Alert>
              ) : null}

              <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
                <Button
                  type="button"
                  variant="default"
                  disabled={isPending}
                  onClick={handleRemindNextLogin}
                  data-testid="onboarding-tour-skip-later"
                  className="w-full"
                >
                  {onboardingCopy.tour.remindNextLogin}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  loading={isPending}
                  onClick={handleNeverAskAgain}
                  data-testid="onboarding-tour-never-again"
                  className="w-full"
                >
                  {onboardingCopy.tour.neverAskAgain}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isPending}
                  onClick={() => {
                    setSkipConfirming(false);
                    setErrorMessage(null);
                  }}
                  data-testid="onboarding-tour-skip-cancel"
                  className="w-full"
                >
                  {onboardingCopy.tour.cancel}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader className="text-left">
                <div className="flex items-start gap-3 pr-8">
                  <span
                    aria-hidden="true"
                    className="bg-primary-soft text-primary-soft-foreground mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-md"
                  >
                    <StepIcon className="h-5 w-5" />
                  </span>
                  <div aria-live="polite" className="min-w-0 space-y-1">
                    <p
                      data-testid="onboarding-tour-step-count"
                      className="text-label-sm text-primary tabular-nums"
                    >
                      {interpolate(onboardingCopy.tour.stepCount, {
                        current: stepIndex + 1,
                        total: totalSteps,
                      })}
                    </p>
                    <DialogTitle
                      ref={stepTitleRef}
                      tabIndex={-1}
                      className="text-foreground focus:outline-none"
                    >
                      {currentStepCopy?.title}
                    </DialogTitle>
                    <DialogDescription>{currentStepCopy?.description}</DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              {/* Step progress indicator */}
              <div className="flex items-center gap-1.5" aria-hidden="true">
                {TOUR_STEPS_META.slice(0, totalSteps).map((step, index) => (
                  <span
                    key={step.key}
                    className={cn(
                      "h-1.5 flex-1 rounded-full transition-colors motion-reduce:transition-none",
                      index <= stepIndex ? "bg-primary" : "bg-border",
                    )}
                  />
                ))}
              </div>

              {/* Install step integration */}
              {currentMeta.key === "install" ? (
                <div className="pt-1">
                  {isStandalone ? (
                    <p
                      data-testid="onboarding-tour-already-installed"
                      className="bg-primary-soft text-primary-soft-foreground text-body-sm flex items-center gap-2 rounded-xl px-3 py-2.5 font-medium"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{onboardingCopy.tour.alreadyInstalled}</span>
                    </p>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setGuideOpen(true)}
                      data-testid="onboarding-tour-install-btn"
                      className="w-full gap-2"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>{onboardingCopy.tour.installApp}</span>
                    </Button>
                  )}
                </div>
              ) : null}

              {errorMessage ? (
                <Alert tone="error" data-testid="onboarding-error">
                  {errorMessage}
                </Alert>
              ) : null}

              <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between sm:space-x-0">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isPending}
                  onClick={handleSkipClick}
                  data-testid="onboarding-tour-skip"
                  className="w-full sm:w-auto"
                >
                  {onboardingCopy.tour.skip}
                </Button>

                <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                  {stepIndex > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isPending}
                      onClick={() => {
                        hasNavigatedStepRef.current = true;
                        setStepIndex((prev) => Math.max(0, prev - 1));
                        setErrorMessage(null);
                      }}
                      data-testid="onboarding-tour-back"
                      className="flex-1 sm:flex-initial"
                    >
                      {onboardingCopy.tour.back}
                    </Button>
                  ) : null}

                  {stepIndex < totalSteps - 1 ? (
                    <Button
                      type="button"
                      onClick={() => {
                        hasNavigatedStepRef.current = true;
                        setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
                        setErrorMessage(null);
                      }}
                      data-testid="onboarding-tour-next"
                      className="flex-1 sm:flex-initial"
                    >
                      {onboardingCopy.tour.next}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      loading={isPending}
                      onClick={handleFinishTour}
                      data-testid="onboarding-tour-finish"
                      className="flex-1 sm:flex-initial"
                    >
                      {onboardingCopy.tour.finish}
                    </Button>
                  )}
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <InstallGuide
        open={guideOpen}
        onOpenChange={setGuideOpen}
        appName={APP_METADATA.manager.name}
        platform={platform}
        copy={activeDict.installGuide}
        onInstall={handleNativeInstall}
        installing={installing}
        closeLabel={activeDict.common.close}
        data-testid="onboarding-install-guide"
      />
    </>
  );
}
