"use client";

import type { MouseEvent } from "react";
import { useRouter } from "next/navigation";

/** Chrome/Edge-only; `canGoBack` only counts same-origin entries, unlike `history.length`. */
interface NavigationWithCanGoBack {
  canGoBack: boolean;
}

function canNavigateBack(): boolean {
  if (typeof window === "undefined") return false;
  const nav = (window as Window & { navigation?: NavigationWithCanGoBack }).navigation;
  // Prefer the Navigation API where available: `history.length` also counts entries from
  // other sites visited earlier in the same tab, which would wrongly offer a "back" that
  // exits the app (or the installed PWA) instead of returning to a page within it.
  return nav ? nav.canGoBack : window.history.length > 1;
}

/**
 * Returns a click handler for a close/back `<Link href={fallbackHref}>`: when the browser
 * has a previous entry to go back to, it goes back to it (wherever the customer came from);
 * otherwise (e.g. opened directly/as a PWA deep link), it falls through to the Link's normal
 * navigation to `fallbackHref`. Leaves modified clicks (new tab/window, non-primary button)
 * alone so they keep their standard browser behaviour.
 */
export function useBackOrFallback() {
  const router = useRouter();
  return (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    if (canNavigateBack()) {
      event.preventDefault();
      router.back();
    }
  };
}
