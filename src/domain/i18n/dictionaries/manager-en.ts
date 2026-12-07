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

export const managerEn: ManagerExtras = {
  manager: {
    brandRole: "Manager",
    desktopNavLabel: "Manager desktop sidebar",
    mobileNavLabel: "Manager mobile navigation",
    categories: "Categories",
    signOut: "Sign out",
    soon: "Soon",
    comingSoon: "coming soon",
    comingSoonToast: "Coming soon — we noted your interest",
    moreTitle: "More Options",
    moreDescription: "Access management sections and settings",
    moreStorefrontTitle: "Go to storefront",
    moreItems: {
      storefront: "View your public customer menu",
      categories: "Manage product categories",
      expenses: "Log receipts and operating costs",
      customers: "Guest history and repeat diners",
      analytics: "Sales trends and performance",
      settings: "Account and business profile",
    },
    features: {
      "settings.team": {
        title: "Team Permissions",
        description: "Role-based member invitations and access control.",
      },
      "account.devices": {
        title: "Signed-in Devices",
        description: "Manage active sessions and trusted devices.",
      },
      "account.export_data": {
        title: "Export My Data",
        description: "Download GDPR archive of orders, expenses, and logs.",
      },
      "account.delete": {
        title: "Delete Account",
        description: "Permanently purge manager account and personal data.",
      },
      "business.cover_image": {
        title: "Storefront Cover Image",
        description: "Hero header photo displayed on customer web storefront.",
      },
      "business.brand_color": {
        title: "Brand Theme Colour",
        description: "Custom accent colour on digital receipts and storefront.",
      },
      "legal.terms": {
        title: "Terms of Service",
        description: "Public terms page for your storefront customers.",
      },
      "legal.privacy": {
        title: "Privacy Policy",
        description: "Public privacy page for your storefront customers.",
      },
    },
    quickAddDescriptions: {
      order: "Take customer order manually",
      product: "Add food or beverage item",
      expense: "Log receipt or purchase",
    },
    meta: {
      appDescription:
        "Run your food business: orders, products, expenses and an online storefront.",
      dashboardDescription: "One-screen overview of business health, KPIs and operational triage.",
      ordersDescription: "Triage and manage incoming orders by status and requested time.",
      newOrderDescription: "Manually enter customer orders taken by phone, WhatsApp, or in person.",
      orderDetailTitle: "Order details",
      orderDetailDescription: "Review items, payment status and progress for this order.",
      customerDetailTitle: "Customer details",
      customerDetailDescription: "Order history, total spend and private notes for this customer.",
    },
  },
  login: {
    pageHeading: "Manager Sign-in",
    portalBadge: "Manager Portal",
    modeTabsLabel: "Sign in or sign up",
    signInTab: "Sign in",
    signUpTab: "Sign up",
    welcome: "Welcome back",
    intro: "Sign in to manage your menu, orders, and daily operations.",
    signUpHeading: "Join your team",
    signUpIntro: "Sign up with the Google account that matches your invitation.",
    signUpNotice: "You must have received an invitation within the last 7 days.",
    signUpEmailMethodNote:
      "Want to use an email and password instead? Open the invitation link sent to you.",
    orDivider: "or",
    developmentDivider: "or for development",
    demoSignIn: "Sign in as Manager (Demo Account)",
    restricted: "Authorized managers and staff only. Contact support if you need access.",
    footer: "FoodBiz Operations · Encrypted Connection",
  },
  orders: ordersCopy.en,
  expenses: expensesCopy.en,
  analytics: analyticsCopy.en,
  productsAdmin: productsAdminCopy.en,
  categories: categoriesCopy.en,
  settingsExtra: settingsExtraCopy.en,
  swUpdate: pwaCopy.en.swUpdate,
  onboarding: onboardingCopy.en,
  profile: profileCopy.en,
  // @@END@@
};
