import type { SupportedLocale } from "../types";

/**
 * Lightweight error & 404 copy imported directly by App Router client boundaries
 * (`global-error.tsx`, `[locale]/error.tsx`, `[locale]/not-found.tsx`) so those always-bundled
 * boundaries do not pull the full EN/FR manager and legal dictionaries into storefront pages.
 */
export const routeErrorCopy = {
  en: {
    pageErrorTitle: "Something went wrong",
    pageErrorMessage: "We could not load this page. Please try again.",
    pageErrorRetry: "Try again",
    pageErrorHome: "Back to home",
    notFoundTitle: "Page not found",
    notFoundMessage: "The page you are looking for does not exist or has been moved.",
    notFoundHome: "Back to home",
    globalTitle: "We could not load this page",
    globalMessage: "Something went wrong while loading your data. Please try again.",
    globalReference: "Reference",
  },
  fr: {
    pageErrorTitle: "Une erreur est survenue",
    pageErrorMessage: "Nous n'avons pas pu charger cette page. Veuillez réessayer.",
    pageErrorRetry: "Réessayer",
    pageErrorHome: "Retour à l'accueil",
    notFoundTitle: "Page introuvable",
    notFoundMessage: "La page que vous cherchez n'existe pas ou a été déplacée.",
    notFoundHome: "Retour à l'accueil",
    globalTitle: "Impossible de charger cette page",
    globalMessage: "Une erreur est survenue lors du chargement de vos données. Veuillez réessayer.",
    globalReference: "Référence",
  },
} as const satisfies Record<SupportedLocale, Record<string, string>>;
