"use client";

import { useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { APP_METADATA } from "@/config/app";
import { interpolate } from "@/domain/i18n/format";
import { installGuideCopy } from "@/domain/i18n/areas/install-guide";
import {
  DEFAULT_LOCALE,
  type StorefrontDictionary,
  type SupportedLocale,
} from "@/domain/i18n/types";
import { usePwaInstall } from "@/lib/pwa/use-pwa-install";
import { InstallGuide } from "@/components/pwa/install-guide";
import { Button } from "@/components/ui/button";
import { useToastOptional } from "@/components/ui/toast";

export interface InstallAppCardProps {
  dict: StorefrontDictionary;
  locale?: SupportedLocale;
}

/** Storefront "Install the app" entry (#100, #232, #506): hidden when already running standalone. */
export function InstallAppCard({ dict, locale = DEFAULT_LOCALE }: InstallAppCardProps) {
  const { isStandalone, platform, promptInstall } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const toast = useToastOptional();

  if (isStandalone) return null;

  const guideCopy = installGuideCopy[locale];
  const installName = APP_METADATA.storefront.installName;
  const cardTitle = interpolate(dict.installAppTitle, { app: installName });

  const handleNativeInstall = async () => {
    setInstalling(true);
    try {
      const outcome = await promptInstall();
      if (outcome === "accepted") {
        setGuideOpen(false);
        toast?.showToast(dict.installAppDone);
      } else if (outcome === "dismissed") {
        setGuideOpen(false);
      }
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      data-testid="install-app-card"
      className="border-border bg-muted/40 mt-3 flex flex-col gap-3 rounded-2xl border p-3"
    >
      <div className="flex items-center gap-3">
        <span
          className="bg-primary text-primary-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          aria-hidden="true"
        >
          <Smartphone className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-foreground text-sm font-semibold">{cardTitle}</p>
          <p className="text-muted-foreground text-xs">{dict.installAppSubtitle}</p>
        </div>
      </div>
      <Button
        type="button"
        onClick={() => setGuideOpen(true)}
        className="min-h-11 w-full gap-2"
        data-testid="install-app-button"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {dict.installAppButton}
      </Button>

      <InstallGuide
        open={guideOpen}
        onOpenChange={setGuideOpen}
        appName={installName}
        platform={platform}
        copy={guideCopy}
        onInstall={handleNativeInstall}
        installing={installing}
        closeLabel={dict.dismiss}
        data-testid="storefront-install-guide"
      />
    </div>
  );
}
