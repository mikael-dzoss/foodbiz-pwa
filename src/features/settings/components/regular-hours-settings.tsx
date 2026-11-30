"use client";

import type { WeeklyHours } from "@/domain/opening-hours";
import { getDictionary, interpolate, type SupportedLocale } from "@/domain/i18n";
import { updateOpeningHoursAction } from "../actions";
import { RegularHoursForm } from "./opening-hours";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface RegularHoursSettingsProps {
  initial: WeeklyHours | null;
  locale: SupportedLocale;
}

/** Business regular-hours sub-page (#372): binds the reusable form to the settings action. */
export function RegularHoursSettings({ initial, locale }: RegularHoursSettingsProps) {
  const fullDict = getDictionary(locale);
  const oh = fullDict.settings.openingHours;

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-32" data-testid="regular-hours-settings">
      <SettingsSubpageHeader
        backHref="/manage/settings/opening-hours"
        backLabel={interpolate(fullDict.common.backTo, { destination: oh.title })}
        backTestId="back-to-opening-hours"
        title={oh.regularTitle}
        description={oh.regularDescription}
      />

      <RegularHoursForm
        initial={initial}
        locale={locale}
        onSave={(weeklyHours) => updateOpeningHoursAction({ weeklyHours })}
        onClear={() => updateOpeningHoursAction({ weeklyHours: null })}
      />
    </div>
  );
}
