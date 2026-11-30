"use client";

import { Smartphone, Download, Trash2, LogOut, ShieldCheck } from "lucide-react";
import type { ManagerSession } from "@/domain/auth";
import type { SettingsDictionary } from "@/domain/i18n";
import { SoonItem } from "@/components/feedback";
import { signOutAction } from "@/features/auth/actions";
import { APP_METADATA } from "@/config/app";
import { Button } from "@/components/ui/button";
import { useManagerLocale } from "@/components/i18n";
import { interpolate } from "@/domain/i18n";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface AccountSettingsProps {
  session: ManagerSession;
  dict: SettingsDictionary;
}

export function AccountSettings({ session, dict }: AccountSettingsProps) {
  const { dict: managerDict } = useManagerLocale();
  const x = managerDict.settingsExtra;

  const managerInitial = session.user.name ? session.user.name[0].toUpperCase() : "M";

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-24" data-testid="account-settings">
      <SettingsSubpageHeader
        backHref="/manage/settings"
        backLabel={interpolate(managerDict.common.backTo, { destination: dict.title })}
        title={dict.account.title}
        description={dict.account.description}
      />

      {/* Section 1: Manager Profile Card */}
      <div className="border-border bg-card mb-6 rounded-2xl border p-5 shadow-2xs">
        <div className="flex items-center gap-4">
          <div className="bg-primary-soft text-primary-soft-foreground flex h-14 w-14 items-center justify-center rounded-full text-xl font-bold">
            {managerInitial}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-foreground text-base font-semibold">{session.user.name}</span>
              <span className="bg-primary-soft text-primary-soft-foreground rounded-full px-2 py-0.5 text-xs font-semibold uppercase">
                {session.user.role === "owner" ? x.roleOwner : x.roleManager}
              </span>
            </div>
            <p className="text-body-sm text-muted-foreground truncate">{session.user.email}</p>
            <p className="text-body-sm text-muted-foreground/80 mt-0.5 truncate">
              {session.business.name}
            </p>
          </div>
        </div>
      </div>

      {/* Section 2: Security & Data (Upcoming) */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.account.securityTitle}
        </h2>
        <div className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border shadow-2xs">
          <SoonItem
            featureKey="account.devices"
            leading={<Smartphone className="h-5 w-5" />}
            data-testid="soon-devices"
          />
          <SoonItem
            featureKey="account.export_data"
            leading={<Download className="h-5 w-5" />}
            data-testid="soon-export-data"
          />
          <SoonItem
            featureKey="account.delete"
            leading={<Trash2 className="text-destructive/80 h-5 w-5" />}
            data-testid="soon-delete-account"
          />
        </div>
      </div>

      {/* Section 4: Sign out */}
      <div className="border-border mt-8 border-t pt-6">
        <form action={signOutAction} data-testid="signout-form">
          <Button
            variant="unstyled"
            size="none"
            type="submit"
            className="border-destructive/30 text-destructive hover:bg-destructive/10 active:bg-destructive/20 focus-visible:ring-destructive flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <LogOut className="h-5 w-5" />
            <span>{dict.account.signOut}</span>
          </Button>
        </form>

        <div className="text-muted-foreground mt-4 flex flex-col items-center justify-center gap-1 text-center text-xs">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="text-primary h-4 w-4" />
            <span>
              {interpolate(x.posLine, {
                name: APP_METADATA.manager.name,
                version: dict.about.version,
              })}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
