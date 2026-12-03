"use client";

import { useState, useTransition } from "react";
import { Check, Compass, Download, Laptop, Moon, Smartphone, Sun } from "lucide-react";
import { APP_METADATA } from "@/config/app";
import {
  getDictionary,
  interpolate,
  type SettingsDictionary,
  type SupportedLocale,
} from "@/domain/i18n";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { usePwaInstall } from "@/lib/pwa/use-pwa-install";
import { dispatchReplayManagerTour } from "@/lib/pwa/onboarding-events";
import { useManagerLocale } from "@/components/i18n";
import { InstallGuide } from "@/components/pwa";
import { useTheme } from "@/components/theme";
import { Button, SegmentedControl, useToast } from "@/components/ui";
import { switchLanguageAction } from "../actions";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface AppPreferencesFormProps {
  dict: SettingsDictionary;
  currentLocale: SupportedLocale;
}

export function AppPreferencesForm({ dict, currentLocale }: AppPreferencesFormProps) {
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const { dict: managerDict } = useManagerLocale();
  const x = managerDict.settingsExtra;
  const [locale, setLocale] = useState<SupportedLocale>(currentLocale);
  const [isPending, startTransition] = useTransition();

  const { isStandalone, platform, promptInstall } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  const handleLanguageChange = (newLocale: SupportedLocale) => {
    if (newLocale === locale) return;
    setLocale(newLocale);
    startTransition(async () => {
      const res = await switchLanguageAction(newLocale);
      if (res.ok) {
        showToast(getDictionary(newLocale).settingsExtra.languageUpdated);
      } else {
        showToast(actionErrorMessage(res, currentLocale));
      }
    });
  };

  const handleNativeInstall = async () => {
    setInstalling(true);
    try {
      const outcome = await promptInstall();
      if (outcome === "accepted") {
        setGuideOpen(false);
        showToast(x.pwaInstalled);
      } else if (outcome === "dismissed") {
        setGuideOpen(false);
      }
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-24" data-testid="app-preferences-form">
      <SettingsSubpageHeader
        backHref="/manage/settings"
        backLabel={interpolate(managerDict.common.backTo, { destination: dict.title })}
        title={dict.appPreferences.title}
        description={dict.appPreferences.description}
      />

      {/* Section 1: Language & Theme Preferences */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.account.preferencesTitle}
        </h2>
        <div className="border-border bg-card divide-border space-y-4 rounded-2xl border p-4 shadow-2xs">
          {/* Language Selector */}
          <div>
            <p className="text-foreground mb-2 block text-sm font-semibold">
              {dict.account.languageLabel}
            </p>
            <SegmentedControl
              aria-label={dict.account.languageLabel}
              value={locale}
              onValueChange={handleLanguageChange}
              disabled={isPending}
              className="grid grid-cols-2"
              options={[
                {
                  value: "en",
                  "data-testid": "lang-en",
                  label: (
                    <>
                      {locale === "en" && <Check className="text-primary h-4 w-4" />}
                      <span>{x.languageEnglish}</span>
                    </>
                  ),
                },
                {
                  value: "fr",
                  "data-testid": "lang-fr",
                  label: (
                    <>
                      {locale === "fr" && <Check className="text-primary h-4 w-4" />}
                      <span>{x.languageFrench}</span>
                    </>
                  ),
                },
              ]}
            />
          </div>

          {/* Theme Selector */}
          <div>
            <p className="text-foreground mb-2 block text-sm font-semibold">
              {dict.account.themeLabel}
            </p>
            <SegmentedControl
              aria-label={dict.account.themeLabel}
              value={theme}
              onValueChange={setTheme}
              className="grid grid-cols-3"
              optionClassName="gap-1.5 text-xs sm:text-sm"
              options={[
                {
                  value: "system",
                  "data-testid": "theme-system",
                  label: (
                    <>
                      <Laptop className="h-4 w-4 shrink-0" />
                      <span>{dict.account.themeSystem}</span>
                    </>
                  ),
                },
                {
                  value: "light",
                  "data-testid": "theme-light",
                  label: (
                    <>
                      <Sun className="h-4 w-4 shrink-0" />
                      <span>{dict.account.themeLight}</span>
                    </>
                  ),
                },
                {
                  value: "dark",
                  "data-testid": "theme-dark",
                  label: (
                    <>
                      <Moon className="h-4 w-4 shrink-0" />
                      <span>{dict.account.themeDark}</span>
                    </>
                  ),
                },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Section 2: Application & PWA Installation */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.appPreferences.appSection}
        </h2>
        <div className="space-y-3">
          {!isStandalone && (
            <div
              className="border-border bg-card rounded-2xl border p-4 shadow-2xs"
              data-testid="manager-install-app-card"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="bg-primary-soft text-primary-soft-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                    <Smartphone className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <span className="text-label-md text-foreground block">
                      {dict.notifications.installAppTitle}
                    </span>
                    <p className="text-body-sm text-muted-foreground mt-0.5">
                      {dict.notifications.installAppDesc}
                    </p>
                  </div>
                </div>
              </div>

              <Button
                variant="unstyled"
                size="none"
                type="button"
                onClick={() => setGuideOpen(true)}
                data-testid="button-install-pwa"
                className="bg-muted hover:bg-muted/80 active:bg-muted/90 text-foreground focus-visible:ring-ring mt-3.5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>{dict.notifications.installAppButton}</span>
              </Button>
            </div>
          )}

          {/* Guided tour replay */}
          <div
            className="border-border bg-card rounded-2xl border p-4 shadow-2xs"
            data-testid="app-preferences-tour-card"
          >
            <div className="flex items-center gap-3">
              <div className="bg-primary-soft text-primary-soft-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <Compass className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <span className="text-label-md text-foreground block">
                  {managerDict.onboarding.replay.title}
                </span>
                <p className="text-body-sm text-muted-foreground mt-0.5">
                  {managerDict.onboarding.replay.description}
                </p>
              </div>
            </div>

            <Button
              variant="unstyled"
              size="none"
              type="button"
              onClick={() => dispatchReplayManagerTour()}
              data-testid="button-replay-tour"
              className="bg-muted hover:bg-muted/80 active:bg-muted/90 text-foreground focus-visible:ring-ring mt-3.5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>{managerDict.onboarding.replay.button}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Shared PWA install guidance dialog */}
      <InstallGuide
        open={guideOpen}
        onOpenChange={setGuideOpen}
        appName={APP_METADATA.manager.name}
        platform={platform}
        copy={managerDict.installGuide}
        onInstall={handleNativeInstall}
        installing={installing}
        closeLabel={managerDict.common.close}
        data-testid="manager-install-guide"
      />
    </div>
  );
}
