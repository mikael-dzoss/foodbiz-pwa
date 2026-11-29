import type { AnalyticsPreset } from "@/domain/analytics";
import type { SupportedLocale } from "../types";

/** Manager analytics screen: trend chart, top products and sales breakdowns. */
export interface AnalyticsDictionary {
  title: string;
  subtitle: string;
  description: string;
  presetsLabel: string;
  presets: Record<AnalyticsPreset, string>;
  custom: { from: string; to: string; apply: string; legend: string };
  summaryLabel: string;
  revenue: string;
  costs: string;
  profit: string;
  paidOrders: string;
  trend: {
    title: string;
    chartLabel: string;
    daily: string;
    weekly: string;
    empty: string;
    showTable: string;
    tableCaption: string;
    period: string;
    weekOf: string;
    seriesLegend: string;
  };
  topProducts: {
    title: string;
    empty: string;
    units: string;
    revenue: string;
    product: string;
    unitsCount: string;
  };
  breakdowns: {
    title: string;
    serviceType: string;
    channel: string;
    paymentMethod: string;
    orders: string;
    share: string;
    empty: string;
    ordersOne: string;
    ordersOther: string;
    labels: Record<string, string>;
  };
}

const en: AnalyticsDictionary = {
  title: "Analytics",
  subtitle: "Trends and best sellers over a period",
  description: "Revenue, costs and profit over time, best sellers and sales breakdowns.",
  presetsLabel: "Period",
  presets: {
    last_7_days: "Last 7 days",
    last_30_days: "Last 30 days",
    this_month: "This month",
    last_month: "Last month",
    custom: "Custom",
  },
  custom: { from: "From", to: "To", apply: "Apply", legend: "Custom range" },
  summaryLabel: "Totals for the period",
  revenue: "Revenue",
  costs: "Costs",
  profit: "Profit",
  paidOrders: "Paid orders",
  trend: {
    title: "Revenue, costs and profit",
    chartLabel: "Line chart of revenue, costs and profit from {from} to {to}, by {bucket}",
    daily: "day",
    weekly: "week",
    empty: "No revenue or costs in this period.",
    showTable: "Show data as a table",
    tableCaption: "Revenue, costs and profit per {bucket}",
    period: "Period",
    weekOf: "Week of {date}",
    seriesLegend: "Chart legend",
  },
  topProducts: {
    title: "Top products",
    empty: "No paid orders in this period.",
    units: "units",
    revenue: "Revenue",
    product: "Product",
    unitsCount: "{count} sold",
  },
  breakdowns: {
    title: "Sales breakdown",
    serviceType: "By service type",
    channel: "By channel",
    paymentMethod: "By payment method",
    orders: "Orders",
    share: "Share",
    empty: "No paid orders in this period.",
    ordersOne: "{count} order",
    ordersOther: "{count} orders",
    labels: {
      pickup: "Pickup",
      delivery: "Delivery",
      "dine-in": "Dine-in",
      storefront: "Online storefront",
      phone: "Phone",
      whatsapp: "WhatsApp",
      "in-person": "In person",
      cash: "Cash",
      card: "Card",
      revolut: "Revolut",
      wero: "Wero",
      unspecified: "Not specified",
    },
  },
};

const fr: AnalyticsDictionary = {
  title: "Analyses",
  subtitle: "Tendances et meilleures ventes sur une période",
  description:
    "Chiffre d'affaires, coûts et bénéfice dans le temps, meilleures ventes et répartition des ventes.",
  presetsLabel: "Période",
  presets: {
    last_7_days: "7 derniers jours",
    last_30_days: "30 derniers jours",
    this_month: "Ce mois-ci",
    last_month: "Mois dernier",
    custom: "Personnalisée",
  },
  custom: { from: "Du", to: "Au", apply: "Appliquer", legend: "Période personnalisée" },
  summaryLabel: "Totaux de la période",
  revenue: "Chiffre d'affaires",
  costs: "Coûts",
  profit: "Bénéfice",
  paidOrders: "Commandes payées",
  trend: {
    title: "Chiffre d'affaires, coûts et bénéfice",
    chartLabel:
      "Courbes du chiffre d'affaires, des coûts et du bénéfice du {from} au {to}, par {bucket}",
    daily: "jour",
    weekly: "semaine",
    empty: "Aucun chiffre d'affaires ni coût sur cette période.",
    showTable: "Afficher les données en tableau",
    tableCaption: "Chiffre d'affaires, coûts et bénéfice par {bucket}",
    period: "Période",
    weekOf: "Semaine du {date}",
    seriesLegend: "Légende du graphique",
  },
  topProducts: {
    title: "Meilleurs produits",
    empty: "Aucune commande payée sur cette période.",
    units: "unités",
    revenue: "Chiffre d'affaires",
    product: "Produit",
    unitsCount: "{count} vendus",
  },
  breakdowns: {
    title: "Répartition des ventes",
    serviceType: "Par mode de service",
    channel: "Par canal",
    paymentMethod: "Par moyen de paiement",
    orders: "Commandes",
    share: "Part",
    empty: "Aucune commande payée sur cette période.",
    ordersOne: "{count} commande",
    ordersOther: "{count} commandes",
    labels: {
      pickup: "Retrait",
      delivery: "Livraison",
      "dine-in": "Sur place",
      storefront: "Boutique en ligne",
      phone: "Téléphone",
      whatsapp: "WhatsApp",
      "in-person": "En personne",
      cash: "Espèces",
      card: "Carte",
      revolut: "Revolut",
      wero: "Wero",
      unspecified: "Non précisé",
    },
  },
};

export const analyticsCopy: Record<SupportedLocale, AnalyticsDictionary> = { en, fr };
