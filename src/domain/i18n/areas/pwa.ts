import type { SupportedLocale } from "../types";

export interface OfflineDictionary {
  title: string;
  description: string;
  retry: string;
  home: string;
}

export interface ServiceWorkerUpdateDictionary {
  title: string;
  description: string;
  update: string;
  later: string;
}

const en = {
  offline: {
    title: "You’re offline",
    description: "Check your connection and try again. Your saved offline page is available now.",
    retry: "Retry connection",
    home: "Back to menu",
  },
  swUpdate: {
    title: "New version available",
    description: "Update now to use the latest version of FoodBiz.",
    update: "Update",
    later: "Later",
  },
} satisfies {
  offline: OfflineDictionary;
  swUpdate: ServiceWorkerUpdateDictionary;
};

const fr = {
  offline: {
    title: "Vous êtes hors ligne",
    description: "Vérifiez votre connexion et réessayez. Cette page reste disponible hors ligne.",
    retry: "Réessayer la connexion",
    home: "Retour au menu",
  },
  swUpdate: {
    title: "Nouvelle version disponible",
    description: "Mettez à jour pour utiliser la dernière version de FoodBiz.",
    update: "Mettre à jour",
    later: "Plus tard",
  },
} satisfies typeof en;

export const pwaCopy: Record<SupportedLocale, typeof en> = { en, fr };
