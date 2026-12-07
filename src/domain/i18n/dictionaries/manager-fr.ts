import type { ManagerExtras } from "../manager-types";
import { categoriesCopy } from "../areas/categories";
import { analyticsCopy } from "../areas/analytics";
import { expensesCopy } from "../areas/expenses";
import { ordersCopy } from "../areas/orders";
import { productsAdminCopy } from "../areas/products-admin";
import { settingsExtraCopy } from "../areas/settings-extra";
import { pwaCopy } from "../areas/pwa";
import { onboardingCopy } from "../areas/onboarding";
import { profileCopy } from "../areas/profile";

export const managerFr: ManagerExtras = {
  manager: {
    brandRole: "Gestionnaire",
    desktopNavLabel: "Barre latérale du gestionnaire",
    mobileNavLabel: "Navigation mobile du gestionnaire",
    categories: "Catégories",
    signOut: "Se déconnecter",
    soon: "Bientôt",
    comingSoon: "bientôt disponible",
    comingSoonToast: "Bientôt disponible : nous avons noté votre intérêt",
    moreTitle: "Plus d'options",
    moreDescription: "Accédez aux sections de gestion et aux paramètres",
    moreStorefrontTitle: "Aller à la boutique",
    moreItems: {
      storefront: "Voir votre menu client public",
      categories: "Gérer les catégories de produits",
      expenses: "Enregistrer reçus et frais d'exploitation",
      customers: "Historique et clients réguliers",
      analytics: "Tendances des ventes et performances",
      settings: "Compte et profil de l'établissement",
    },
    features: {
      "settings.team": {
        title: "Droits de l'équipe",
        description: "Invitations de membres et contrôle d'accès par rôle.",
      },
      "account.devices": {
        title: "Appareils connectés",
        description: "Gérer les sessions actives et les appareils de confiance.",
      },
      "account.export_data": {
        title: "Exporter mes données",
        description: "Télécharger l'archive RGPD des commandes, dépenses et journaux.",
      },
      "account.delete": {
        title: "Supprimer le compte",
        description: "Effacer définitivement le compte gestionnaire et les données personnelles.",
      },
      "business.cover_image": {
        title: "Image de couverture de la boutique",
        description: "Photo d'en-tête affichée sur la boutique en ligne.",
      },
      "business.brand_color": {
        title: "Couleur de la marque",
        description: "Couleur d'accent personnalisée sur les reçus numériques et la boutique.",
      },
      "legal.terms": {
        title: "Conditions d'utilisation",
        description: "Page publique des conditions pour vos clients.",
      },
      "legal.privacy": {
        title: "Politique de confidentialité",
        description: "Page publique de confidentialité pour vos clients.",
      },
    },
    quickAddDescriptions: {
      order: "Saisir une commande manuellement",
      product: "Ajouter un plat ou une boisson",
      expense: "Enregistrer un reçu ou un achat",
    },
    meta: {
      appDescription:
        "Gérez votre activité culinaire : commandes, produits, dépenses et boutique en ligne.",
      dashboardDescription:
        "Vue d'ensemble de votre activité, indicateurs clés et suivi opérationnel.",
      ordersDescription: "Triez et gérez les commandes entrantes par statut et heure demandée.",
      newOrderDescription:
        "Saisissez manuellement les commandes prises par téléphone, WhatsApp ou sur place.",
      orderDetailTitle: "Détails de la commande",
      orderDetailDescription:
        "Consultez les articles, le paiement et l'avancement de cette commande.",
      customerDetailTitle: "Détails du client",
      customerDetailDescription:
        "Historique des commandes, total dépensé et notes privées de ce client.",
    },
  },
  login: {
    pageHeading: "Connexion gestionnaire",
    portalBadge: "Espace gestionnaire",
    modeTabsLabel: "Connexion ou inscription",
    signInTab: "Se connecter",
    signUpTab: "S'inscrire",
    welcome: "Bon retour",
    intro: "Connectez-vous pour gérer votre menu, vos commandes et votre activité quotidienne.",
    signUpHeading: "Rejoindre votre équipe",
    signUpIntro: "Inscrivez-vous avec le compte Google correspondant à votre invitation.",
    signUpNotice: "Vous devez avoir reçu une invitation au cours des 7 derniers jours.",
    signUpEmailMethodNote:
      "Vous préférez utiliser une adresse e-mail et un mot de passe ? Ouvrez le lien d'invitation qui vous a été envoyé.",
    orDivider: "ou",
    developmentDivider: "ou pour le développement",
    demoSignIn: "Se connecter en tant que gestionnaire (compte démo)",
    restricted:
      "Réservé aux gestionnaires et au personnel autorisés. Contactez le support si vous avez besoin d'un accès.",
    footer: "FoodBiz Operations · Connexion chiffrée",
  },
  orders: ordersCopy.fr,
  expenses: expensesCopy.fr,
  analytics: analyticsCopy.fr,
  productsAdmin: productsAdminCopy.fr,
  categories: categoriesCopy.fr,
  settingsExtra: settingsExtraCopy.fr,
  swUpdate: pwaCopy.fr.swUpdate,
  onboarding: onboardingCopy.fr,
  profile: profileCopy.fr,
  // @@END@@
};
