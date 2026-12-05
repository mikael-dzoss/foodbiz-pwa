import type { Metadata } from "next";
import Link from "next/link";
import { Heart } from "lucide-react";
import { requireManagerSession } from "@/lib/auth";
import { getDictionary, interpolate } from "@/domain/i18n";
import { APP_METADATA } from "@/config/app";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { SettingsSubpageHeader } from "@/features/settings";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale());
  return {
    title: dict.settings.about.title,
    description: dict.settingsExtra.about.intro,
  };
}

export default async function AboutPage() {
  await requireManagerSession();
  const locale = await getManagerLocale();
  const dict = getDictionary(locale);
  const x = dict.settingsExtra;

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-24" data-testid="about-page">
      <SettingsSubpageHeader
        backHref="/manage/settings"
        backLabel={interpolate(dict.common.backTo, { destination: dict.settings.title })}
        title={dict.settings.about.title}
        description={x.about.intro}
      />

      <div className="border-border bg-card space-y-4 rounded-2xl border p-5 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="bg-primary text-primary-foreground flex h-10 w-10 items-center justify-center rounded-xl font-bold">
            F
          </div>
          <div>
            <h2 className="text-title-sm text-foreground">{APP_METADATA.manager.name}</h2>
            <p className="text-muted-foreground text-xs">
              {interpolate(x.about.versionBuild, { version: dict.settings.about.version })}
            </p>
          </div>
        </div>

        <nav
          aria-label={dict.storefront.legal}
          className="border-border divide-border divide-y border-t pt-3"
        >
          <Link
            href={`/${locale}/legal/notice`}
            data-testid="about-legal-notice"
            className="text-foreground hover:bg-muted/50 focus-visible:ring-ring flex min-h-11 items-center px-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
          >
            {dict.storefront.legal}
          </Link>
          <Link
            href={`/${locale}/legal/privacy`}
            data-testid="about-legal-privacy"
            className="text-foreground hover:bg-muted/50 focus-visible:ring-ring flex min-h-11 items-center px-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
          >
            {dict.storefront.privacy}
          </Link>
          <Link
            href={`/${locale}/legal/terms`}
            data-testid="about-legal-terms"
            className="text-foreground hover:bg-muted/50 focus-visible:ring-ring flex min-h-11 items-center px-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
          >
            {dict.storefront.terms}
          </Link>
        </nav>
      </div>

      <div className="text-muted-foreground mt-8 flex items-center justify-center gap-1.5 text-xs">
        <span>{x.about.builtWith}</span>
        <Heart className="text-destructive h-3.5 w-3.5 fill-current" />
        <span>{x.about.forBusinesses}</span>
      </div>
    </div>
  );
}
