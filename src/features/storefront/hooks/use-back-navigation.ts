"use client";

import type { MouseEvent } from "react";
import { useRouter } from "next/navigation";

/**
 * Returns a click handler for a close/back `<Link href={fallbackHref}>`: when the browser
 * has a previous entry in this session's history, it goes back to it (wherever the customer
 * came from); otherwise (e.g. opened directly/as a PWA deep link), it falls through to the
 * Link's normal navigation to `fallbackHref`.
 */
export function useBackOrFallback() {
  const router = useRouter();
  return (event: MouseEvent) => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      event.preventDefault();
      router.back();
    }
  };
}
