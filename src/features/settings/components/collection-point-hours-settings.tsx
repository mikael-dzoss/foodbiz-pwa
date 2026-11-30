"use client";

import type { WeeklyHours } from "@/domain/opening-hours";
import { getDictionary, interpolate, type SupportedLocale } from "@/domain/i18n";
import { updateCollectionPointAction } from "../collection-point-actions";
import { RegularHoursForm, type RegularHoursFormLabels } from "./opening-hours";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface CollectionPointHoursSettingsProps {
  locationId: string;
  locationName: string;
  /** The location's own hours, or `null` when it follows the shop hours. */
  initial: WeeklyHours | null;
  locale: SupportedLocale;
}

/**
 * Collection point hours sub-page (#385): the same `RegularHoursForm` as the business page, bound
 * to the location update action. No holidays row (shop closures apply to every pickup point);
 * "clear" stores `null`, meaning the location follows the shop hours.
 */
export function CollectionPointHoursSettings({
  locationId,
  locationName,
  initial,
  locale,
}: CollectionPointHoursSettingsProps) {
  const dict = getDictionary(locale);
  const oh = dict.settings.openingHours;
  const t = dict.settings.collectionPoints;

  const labels: RegularHoursFormLabels = {
    saveButton: oh.saveButton,
    saving: dict.settings.saving,
    discardButton: oh.discardButton,
    discardedToast: dict.settingsExtra.discarded,
    saveSuccess: oh.saveSuccess,
    errorFixBeforeSave: oh.errorFixBeforeSave,
    clearButton: t.clearButton,
    clearConfirmTitle: t.clearConfirmTitle,
    clearConfirmDescription: t.clearConfirmDescription,
    clearConfirmAction: t.clearConfirmAction,
    clearCancelAction: dict.common.cancel,
    clearSuccess: t.clearSuccess,
  };

  return (
    <div
      className="mx-auto w-full max-w-md px-4 py-6 pb-32"
      data-testid="collection-point-hours-settings"
    >
      <SettingsSubpageHeader
        backHref="/manage/settings/collection-points"
        backLabel={interpolate(dict.common.backTo, { destination: t.backToLocations })}
        backTestId="back-to-collection-points"
        title={t.hoursTitle}
        subtitle={<p className="text-label-md text-foreground mt-1">{locationName}</p>}
        description={t.hoursDescription}
      />

      <RegularHoursForm
        initial={initial}
        locale={locale}
        labels={labels}
        footerNote={t.hoursFooterNote}
        onSave={(weeklyHours) => updateCollectionPointAction({ id: locationId, weeklyHours })}
        onClear={() => updateCollectionPointAction({ id: locationId, weeklyHours: null })}
      />
    </div>
  );
}
