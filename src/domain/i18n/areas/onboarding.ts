import type { SupportedLocale } from "../types";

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
};

export const onboardingCopy: Record<SupportedLocale, OnboardingDictionary> = { en, fr };
