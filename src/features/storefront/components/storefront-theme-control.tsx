"use client";

import { Laptop, Moon, Sun } from "lucide-react";
import type { StorefrontDictionary } from "@/domain/i18n";
import { useTheme } from "@/components/theme";
import { SegmentedControl } from "@/components/ui/segmented-control";

export interface StorefrontThemeControlProps {
  dict: StorefrontDictionary;
}

/** System / Light / Dark segmented theme selector for the storefront menu drawer (#508). */
export function StorefrontThemeControl({ dict }: StorefrontThemeControlProps) {
  const { theme, setTheme } = useTheme();

  return (
    <div data-testid="storefront-theme-selector">
      <p className="text-label-sm text-muted-foreground mb-1.5 tracking-wider uppercase">
        {dict.themeLabel}
      </p>
      <SegmentedControl
        aria-label={dict.themeLabel}
        data-testid="storefront-theme-control"
        value={theme}
        onValueChange={setTheme}
        className="grid grid-cols-3"
        optionClassName="gap-1 px-1.5 text-xs"
        options={[
          {
            value: "system",
            "data-testid": "storefront-theme-system",
            label: (
              <>
                <Laptop className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{dict.themeSystem}</span>
              </>
            ),
          },
          {
            value: "light",
            "data-testid": "storefront-theme-light",
            label: (
              <>
                <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{dict.themeLight}</span>
              </>
            ),
          },
          {
            value: "dark",
            "data-testid": "storefront-theme-dark",
            label: (
              <>
                <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{dict.themeDark}</span>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
