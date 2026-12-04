"use client";

import { createContext, useContext } from "react";

export interface UiChromeLabels {
  closeLabel: string;
  soonLabel: string;
}

/**
 * Lightweight labels shared by generic UI primitives (Dialog, Sheet, SoonBadge) so storefront
 * pages do not bundle the full EN/FR manager dictionaries just to read default "Close"/"Soon" text.
 */
export const UiChromeLabelsContext = createContext<UiChromeLabels>({
  closeLabel: "Close",
  soonLabel: "Soon",
});

export function useUiChromeLabels(): UiChromeLabels {
  return useContext(UiChromeLabelsContext);
}
