import type { AnalyticsDictionary } from "./areas/analytics";
import type { CategoriesDictionary } from "./areas/categories";
import type { ExpensesDictionary } from "./areas/expenses";
import type { OrdersDictionary } from "./areas/orders";
import type { ProductsAdminDictionary } from "./areas/products-admin";
import type { SettingsExtraDictionary } from "./areas/settings-extra";
import type { ServiceWorkerUpdateDictionary } from "./areas/pwa";
import type { OnboardingDictionary } from "./areas/onboarding";
import type { ProfileDictionary } from "./areas/profile";

export type {
  AnalyticsDictionary,
  CategoriesDictionary,
  ExpensesDictionary,
  OrdersDictionary,
  ProductsAdminDictionary,
  SettingsExtraDictionary,
  ServiceWorkerUpdateDictionary,
  OnboardingDictionary,
  ProfileDictionary,
};

/** Manager dashboard copy beyond the shared namespaces in `types.ts` (every key required in each locale). */

export interface ManagerShellDictionary {
  brandRole: string;
  desktopNavLabel: string;
  mobileNavLabel: string;
  categories: string;
  signOut: string;
  soon: string;
  comingSoon: string;
  comingSoonToast: string;
  moreTitle: string;
  moreDescription: string;
  moreStorefrontTitle: string;
  moreItems: {
    storefront: string;
    categories: string;
    expenses: string;
    customers: string;
    analytics: string;
    settings: string;
  };
  /** Titles of the "coming soon" rows shown in the manager (see `domain/features`). */
  features: Record<
    | "settings.team"
    | "account.devices"
    | "account.export_data"
    | "account.delete"
    | "business.cover_image"
    | "business.brand_color"
    | "legal.terms"
    | "legal.privacy",
    { title: string; description: string }
  >;
  quickAddDescriptions: {
    order: string;
    product: string;
    expense: string;
  };
  /** Page-level `<title>` and `<meta name="description">` strings for the manager area. */
  meta: {
    appDescription: string;
    dashboardDescription: string;
    ordersDescription: string;
    newOrderDescription: string;
    orderDetailTitle: string;
    orderDetailDescription: string;
    customerDetailTitle: string;
    customerDetailDescription: string;
  };
}

export interface LoginDictionary {
  pageHeading: string;
  portalBadge: string;
  modeTabsLabel: string;
  signInTab: string;
  signUpTab: string;
  welcome: string;
  intro: string;
  signUpHeading: string;
  signUpIntro: string;
  signUpNotice: string;
  signUpEmailMethodNote: string;
  orDivider: string;
  developmentDivider: string;
  demoSignIn: string;
  restricted: string;
  footer: string;
}

export interface ManagerExtras {
  manager: ManagerShellDictionary;
  login: LoginDictionary;
  orders: OrdersDictionary;
  expenses: ExpensesDictionary;
  analytics: AnalyticsDictionary;
  productsAdmin: ProductsAdminDictionary;
  categories: CategoriesDictionary;
  settingsExtra: SettingsExtraDictionary;
  swUpdate: ServiceWorkerUpdateDictionary;
  onboarding: OnboardingDictionary;
  profile: ProfileDictionary;
  // @@TYPES@@
}
