"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Bell, Volume2, Mail, Send, Users } from "lucide-react";
import type { BusinessSettings } from "@/domain/business";
import { interpolate, type SettingsDictionary } from "@/domain/i18n";
import { SoonBadge } from "@/components/feedback";
import { ActionBar, Button, Switch, useToast } from "@/components/ui";
import { updateNotificationSettingsAction } from "../actions";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { useManagerLocale } from "@/components/i18n";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface NotificationsAppFormProps {
  settings: BusinessSettings;
  dict: SettingsDictionary;
  /** Set for `staff` members: business-level alert toggles are shown read-only with this notice. */
  readOnlyReason?: string;
}

export function NotificationsAppForm({
  settings,
  dict,
  readOnlyReason,
}: NotificationsAppFormProps) {
  const { showToast, showError } = useToast();
  const { locale: managerLocale, dict: managerDict } = useManagerLocale();
  const x = managerDict.settingsExtra;
  type SaveResult = Awaited<ReturnType<typeof updateNotificationSettingsAction>> | null;

  // 1. Alert toggles
  const [inAppAlerts, setInAppAlerts] = useState(settings.inAppAlerts ?? true);
  const [soundAlerts, setSoundAlerts] = useState(settings.soundAlerts ?? true);

  const handleDiscard = () => {
    setInAppAlerts(settings.inAppAlerts ?? true);
    setSoundAlerts(settings.soundAlerts ?? true);
    showToast(x.discarded);
  };

  const [, formAction, isPending] = useActionState(async (): Promise<SaveResult> => {
    const res = await updateNotificationSettingsAction({
      notifications: inAppAlerts,
      inAppAlerts,
      soundAlerts,
    });

    if (res.ok) {
      showToast(dict.notifications.saveSuccess);
    } else {
      showError(actionErrorMessage(res, managerLocale));
    }
    return res;
  }, null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    // Keep controlled Radix switches from being reset to mount values by React 19's automatic form.reset().
    event.preventDefault();
    startTransition(() => formAction());
  };

  return (
    <form
      action={formAction}
      onSubmit={handleSubmit}
      className="mx-auto w-full max-w-md px-4 py-6 pb-32"
      data-testid="notifications-app-form"
    >
      <SettingsSubpageHeader
        backHref="/manage/settings"
        backLabel={interpolate(managerDict.common.backTo, { destination: dict.title })}
        title={dict.notifications.title}
        description={dict.notifications.description}
      />

      {readOnlyReason && (
        <p
          role="note"
          id="notifications-read-only-notice"
          className="border-border bg-muted text-muted-foreground mb-6 rounded-xl border px-4 py-3 text-sm"
          data-testid="notifications-read-only-notice"
        >
          {readOnlyReason}
        </p>
      )}

      {/* Section 1: In-App Alerts & Sounds */}
      <fieldset
        disabled={Boolean(readOnlyReason)}
        aria-describedby={readOnlyReason ? "notifications-read-only-notice" : undefined}
        className="mb-6 min-w-0 border-0 p-0"
      >
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.notifications.alertsSection}
        </h2>
        <div className="border-border bg-card divide-border divide-y rounded-2xl border shadow-2xs">
          {/* In-app alerts */}
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="bg-primary-soft text-primary-soft-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <Bell className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <span className="text-foreground block text-sm font-semibold">
                  {dict.notifications.inAppAlertsLabel}
                </span>
                <span className="text-body-sm text-muted-foreground block truncate">
                  {dict.notifications.inAppAlertsDesc}
                </span>
              </div>
            </div>
            <Switch
              checked={inAppAlerts}
              onCheckedChange={setInAppAlerts}
              disabled={Boolean(readOnlyReason)}
              data-testid="switch-in-app-alerts"
              aria-label={dict.notifications.inAppAlertsLabel}
            />
          </div>

          {/* Sound alerts */}
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="bg-primary-soft text-primary-soft-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <Volume2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <span className="text-foreground block text-sm font-semibold">
                  {dict.notifications.soundAlertsLabel}
                </span>
                <span className="text-body-sm text-muted-foreground block truncate">
                  {dict.notifications.soundAlertsDesc}
                </span>
              </div>
            </div>
            <Switch
              checked={soundAlerts}
              onCheckedChange={setSoundAlerts}
              disabled={Boolean(readOnlyReason)}
              data-testid="switch-sound-alerts"
              aria-label={dict.notifications.soundAlertsLabel}
            />
          </div>
        </div>
      </fieldset>

      {/* Section 2: Upcoming Capabilities */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.notifications.soonSection}
        </h2>
        <div className="border-border bg-card divide-border divide-y rounded-2xl border shadow-2xs">
          {/* Email notifications */}
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="bg-muted text-muted-foreground flex h-8 w-8 items-center justify-center rounded-lg">
                <Mail className="h-4 w-4" />
              </div>
              <div>
                <span className="text-foreground block text-sm font-medium">
                  {x.soon.emailConfirmTitle}
                </span>
                <span className="text-muted-foreground block text-xs">
                  {x.soon.emailConfirmDesc}
                </span>
              </div>
            </div>
            {/* TODO(notifications): wire SendGrid / Resend email sender (#74) */}
            <SoonBadge />
          </div>

          {/* Push notifications */}
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="bg-muted text-muted-foreground flex h-8 w-8 items-center justify-center rounded-lg">
                <Send className="h-4 w-4" />
              </div>
              <div>
                <span className="text-foreground block text-sm font-medium">
                  {x.soon.pushTitle}
                </span>
                <span className="text-muted-foreground block text-xs">{x.soon.pushDesc}</span>
              </div>
            </div>
            {/* TODO(notifications): wire Web Push service worker subscriptions (#74) */}
            <SoonBadge />
          </div>

          {/* Team roles and invites */}
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="bg-muted text-muted-foreground flex h-8 w-8 items-center justify-center rounded-lg">
                <Users className="h-4 w-4" />
              </div>
              <div>
                <span className="text-foreground block text-sm font-medium">
                  {x.soon.teamTitle}
                </span>
                <span className="text-muted-foreground block text-xs">{x.soon.teamDesc}</span>
              </div>
            </div>
            {/* TODO(team): wire staff invitations and RBAC (#74) */}
            <SoonBadge />
          </div>
        </div>
      </div>

      {/* Sticky Save/Discard bar: above the manager bottom nav, static on desktop */}
      <ActionBar data-testid="settings-action-bar">
        <Button
          type="button"
          variant="outline"
          onClick={handleDiscard}
          disabled={isPending || Boolean(readOnlyReason)}
          data-testid="discard-button"
          className="flex-1 rounded-xl"
        >
          {dict.notifications.discardButton}
        </Button>
        <Button
          type="submit"
          disabled={isPending || Boolean(readOnlyReason)}
          loading={isPending}
          data-testid="save-notifications-button"
          className="flex-1 rounded-xl"
        >
          {isPending ? dict.saving : dict.notifications.saveButton}
        </Button>
      </ActionBar>
    </form>
  );
}
