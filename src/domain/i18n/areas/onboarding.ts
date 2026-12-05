import type { SupportedLocale } from "../types";

export type ManagerTipId =
  | "orders-filter"
  | "default-period"
  | "products-availability"
  | "install-app"
  | "expenses-tracking"
  | "customers-history"
  | "opening-hours";

export interface ManagerTipItemDictionary {
  id: ManagerTipId;
  title: string;
  body: string;
  cta: string;
}

export interface OnboardingStepDictionary {
  title: string;
  description: string;
}

export interface OnboardingDictionary {
  language: {
    title: string;
    titleEn: string;
    titleFr: string;
    description: string;
    descriptionEn: string;
    descriptionFr: string;
    english: string;
    french: string;
    continue: string;
  };
  tour: {
    stepCount: string;
    steps: OnboardingStepDictionary[];
    back: string;
    next: string;
    finish: string;
    skip: string;
    skipConfirmationTitle: string;
    skipConfirmationDescription: string;
    remindNextLogin: string;
    neverAskAgain: string;
    cancel: string;
    installApp: string;
    alreadyInstalled: string;
  };
  replay: {
    title: string;
    description: string;
    button: string;
  };
  tips: {
    regionLabel: string;
    badge: string;
    dismissLabel: string;
    items: readonly ManagerTipItemDictionary[];
  };
}

const en: OnboardingDictionary = {
  language: {
    title: "Choose your language · Choisissez votre langue",
    titleEn: "Choose your language",
    titleFr: "Choisissez votre langue",
    description:
      "Choose the language of FoodBiz Manager. Vous pourrez toujours la modifier dans les préférences.",
    descriptionEn: "Choose the language of FoodBiz Manager.",
    descriptionFr: "Vous pourrez toujours la modifier dans les préférences.",
    english: "English",
    french: "Français",
    continue: "Continue",
  },
  tour: {
    stepCount: "Step {current} of {total}",
    steps: [
      {
        title: "Dashboard",
        description: "See today’s orders, sales and important alerts at a glance.",
      },
      {
        title: "Orders",
        description: "Track, confirm and update incoming customer orders.",
      },
      {
        title: "Add",
        description: "Quickly add manual orders, products or expenses.",
      },
      {
        title: "Products",
        description: "Manage menu items, prices and stock levels.",
      },
      {
        title: "More",
        description: "Open customers, analytics and business settings.",
      },
      {
        title: "Install app",
        description: "Add FoodBiz Manager to your home screen for one-tap access.",
      },
    ],
    back: "Back",
    next: "Next",
    finish: "Finish",
    skip: "Skip tour",
    skipConfirmationTitle: "Skip the guided tour?",
    skipConfirmationDescription: "Choose whether FoodBiz should remind you at your next login.",
    remindNextLogin: "Remind me next login",
    neverAskAgain: "Never ask again",
    cancel: "Cancel",
    installApp: "Install app",
    alreadyInstalled: "FoodBiz Manager is already installed.",
  },
  replay: {
    title: "Guided tour",
    description: "Take another look at the main areas of FoodBiz Manager.",
    button: "Replay tour",
  },
  tips: {
    regionLabel: "Manager tip",
    badge: "Tip",
    dismissLabel: "Dismiss tip",
    items: [
      {
        id: "orders-filter",
        title: "Filter orders fast",
        body: "Tap Filters on Orders to combine period, status, payment, and pickup or delivery.",
        cta: "Open Orders",
      },
      {
        id: "default-period",
        title: "Choose your default orders view",
        body: "Pick whether Orders opens on Today, This week, This month, or All on this device.",
        cta: "App preferences",
      },
      {
        id: "products-availability",
        title: "Pause sold-out items quickly",
        body: "Toggle product visibility or adjust stock from Products to update your storefront right away.",
        cta: "Manage products",
      },
      {
        id: "install-app",
        title: "Install FoodBiz Manager",
        body: "Add the manager app to your home screen for full-screen, one-tap access.",
        cta: "Install options",
      },
      {
        id: "expenses-tracking",
        title: "Track receipts as you go",
        body: "Log ingredient and supply expenses so your dashboard shows real net profit.",
        cta: "Open Expenses",
      },
      {
        id: "customers-history",
        title: "Recognize repeat guests",
        body: "Check order history and private kitchen notes for any returning customer.",
        cta: "View customers",
      },
      {
        id: "opening-hours",
        title: "Plan holidays in advance",
        body: "Add exception dates in Opening hours to pause or adjust hours for special days.",
        cta: "Opening hours",
      },
    ],
  },
};

const fr: OnboardingDictionary = {
  language: {
    title: "Choose your language · Choisissez votre langue",
    titleEn: "Choose your language",
    titleFr: "Choisissez votre langue",
    description:
      "Choisissez la langue de FoodBiz Manager. Choose the app language; you can change it later.",
    descriptionEn: "Choose the app language; you can change it later.",
    descriptionFr: "Choisissez la langue de FoodBiz Manager.",
    english: "English",
    french: "Français",
    continue: "Continuer",
  },
  tour: {
    stepCount: "Étape {current} sur {total}",
    steps: [
      {
        title: "Tableau de bord",
        description: "Consultez les commandes, les ventes du jour et les alertes importantes.",
      },
      {
        title: "Commandes",
        description: "Suivez, confirmez et mettez à jour les commandes reçues.",
      },
      {
        title: "Ajouter",
        description: "Ajoutez rapidement une commande manuelle, un produit ou une dépense.",
      },
      {
        title: "Produits",
        description: "Gérez les articles du menu, leurs prix et leur stock.",
      },
      {
        title: "Plus",
        description: "Accédez aux clients, aux statistiques et aux paramètres de l’établissement.",
      },
      {
        title: "Installer l’application",
        description: "Ajoutez FoodBiz Manager à votre écran d’accueil pour y accéder en un geste.",
      },
    ],
    back: "Retour",
    next: "Suivant",
    finish: "Terminer",
    skip: "Ignorer la visite",
    skipConfirmationTitle: "Ignorer la visite guidée ?",
    skipConfirmationDescription:
      "Choisissez si FoodBiz doit vous la proposer à votre prochaine connexion.",
    remindNextLogin: "Me le rappeler à la prochaine connexion",
    neverAskAgain: "Ne plus jamais me demander",
    cancel: "Annuler",
    installApp: "Installer l’application",
    alreadyInstalled: "FoodBiz Manager est déjà installée.",
  },
  replay: {
    title: "Visite guidée",
    description: "Redécouvrez les principales sections de FoodBiz Manager.",
    button: "Revoir la visite guidée",
  },
  tips: {
    regionLabel: "Astuce gestionnaire",
    badge: "Astuce",
    dismissLabel: "Masquer l’astuce",
    items: [
      {
        id: "orders-filter",
        title: "Filtrez vos commandes",
        body: "Touchez Filtres dans Commandes pour combiner période, statut, paiement et mode de remise.",
        cta: "Voir les commandes",
      },
      {
        id: "default-period",
        title: "Période par défaut des commandes",
        body: "Choisissez si Commandes s’ouvre sur Aujourd’hui, Cette semaine, Ce mois-ci ou Toutes sur cet appareil.",
        cta: "Préférences de l’app",
      },
      {
        id: "products-availability",
        title: "Masquez un plat épuisé",
        body: "Modifiez la visibilité ou le stock d’un produit depuis Produits pour mettre à jour la boutique.",
        cta: "Gérer les produits",
      },
      {
        id: "install-app",
        title: "Installez FoodBiz Manager",
        body: "Ajoutez l’application gestionnaire à votre écran d’accueil pour un accès direct.",
        cta: "Options d’installation",
      },
      {
        id: "expenses-tracking",
        title: "Suivez vos dépenses",
        body: "Enregistrez vos reçus et achats pour afficher votre bénéfice net réel sur le tableau de bord.",
        cta: "Voir les dépenses",
      },
      {
        id: "customers-history",
        title: "Retrouvez vos clients réguliers",
        body: "Consultez l’historique des commandes et vos notes privées pour chaque client.",
        cta: "Voir les clients",
      },
      {
        id: "opening-hours",
        title: "Planifiez vos jours spéciaux",
        body: "Ajoutez des fermetures ou horaires exceptionnels dans Horaires d’ouverture.",
        cta: "Horaires d’ouverture",
      },
    ],
  },
};

export const onboardingCopy: Record<SupportedLocale, OnboardingDictionary> = { en, fr };
