import { z } from "zod";
import type { Allergen } from "@/domain/allergen";
import type { AuthErrorCode } from "@/domain/auth";
import type { CategoryRole } from "@/domain/category";
import type { InstallGuideDictionary } from "./areas/install-guide";
import type { LegalDictionary } from "./areas/legal";
import type { OfflineDictionary } from "./areas/pwa";
import type { ManagerExtras } from "./manager-types";

export type { InstallGuideDictionary, LegalDictionary, OfflineDictionary };

export const SUPPORTED_LOCALES = ["en", "fr"] as const;
export const supportedLocaleSchema = z.enum(SUPPORTED_LOCALES, { error: "Unsupported locale" });
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: SupportedLocale = "en";
/** Cookie holding the signed-in manager's UI language (set from Account settings). */
export const LOCALE_COOKIE = "foodbiz_locale";

export function isSupportedLocale(locale: string): locale is SupportedLocale {
  return SUPPORTED_LOCALES.includes(locale as SupportedLocale);
}

export interface NavigationDictionary {
  dashboard: string;
  orders: string;
  add: string;
  products: string;
  expenses: string;
  customers: string;
  analytics: string;
  settings: string;
  more: string;
  /** Label of the skip link at the top of every shell. */
  skipToContent: string;
}

export interface StorefrontDictionary {
  /** Label of the skip link at the top of the storefront shell. */
  skipToContent: string;
  /** "{count} available" next to the in-stock label. */
  stockAvailable: string;
  /** "Currently in your cart: {count}". */
  inCartNow: string;
  purchaseActions: string;
  honeypotLabel: string;
  promoPlaceholder: string;
  cart: string;
  cartEmpty: string;
  item: string;
  items: string;
  switchLanguage: string;
  contact: string;
  legal: string;
  terms: string;
  privacy: string;
  checkoutPrivacyTermsAcknowledgement: string;
  openHours: string;

  // Catalog & Navigation (#80, #200, #203, #204)
  featuredItems: string;
  mostOrdered: string;
  allCategories: string;
  menu: string;
  dismiss: string;
  browseCategories: string;
  searchMenu: string;
  searchPlaceholder: string;
  clearSearch: string;
  closeSearch: string;
  searchInitialHint: string;
  searchResultSingular: string;
  searchResultPlural: string;
  searchNoResultsFor: string;
  noProductsFound: string;
  noProductsInCategory: string;
  addToCart: string;
  addedToCart: string;
  viewCart: string;
  backToCatalog: string;
  backToManager: string;

  // Availability & Status (#82)
  inStock: string;
  lowStock: string;
  unitsLeft: string;
  outOfStock: string;
  storeClosedBanner: string;
  notAcceptingOrdersBanner: string;
  storeOpenBadge: string;
  storeClosedBadge: string;
  scheduledOnlyNotice: string;
  openAcceptingOrders: string;
  closedOrdersQueued: string;
  closesAt: string;
  opensAt: string;
  orderReadyTime: string;
  pickupReadyTime: string;
  deliveryToggleLabel: string;
  pickupToggleLabel: string;
  installAppTitle: string;
  installAppSubtitle: string;
  installAppButton: string;
  installAppDone: string;
  footerShopInformation: string;
  footerContactUs: string;
  footerOpeningHours: string;
  footerLocation: string;
  footerOrderingPolicy: string;
  menuOpen: string;
  menuDrawerTitle: string;
  menuTrackOrder: string;
  orderHistory: string;
  shareShopLink: string;
  aboutBusiness: string;
  linkCopied: string;
  themeLabel: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  trackTitle: string;
  metaDescription: string;
  metaInfoDescription: string;
  metaCartDescription: string;
  metaCheckoutDescription: string;
  metaTrackDescription: string;
  metaOrderTrackingDescription: string;
  ogShopBadge: string;
  ogShopFooter: string;
  ogProductBadge: string;
  ogOrderFrom: string;
  trackIntro: string;
  trackPhoneLabel: string;
  trackOrderNumberLabel: string;
  trackSubmit: string;
  trackSubmitting: string;
  trackPrivacyNote: string;
  trackErrorNotFound: string;
  trackErrorInvalid: string;
  trackErrorRateLimited: string;
  orderingDetailsTitle: string;
  orderingDetailsOpen: string;
  backToOrderingDetails: string;
  detailsDeliveryFee: string;
  detailsMinOrder: string;
  detailsNoMinimum: string;
  detailsPickupAddress: string;
  detailsHours: string;
  detailsLeadTime: string;
  noFees: string;
  deliveryFeeShort: string;
  minOrderShort: string;
  notAcceptingOrdersShort: string;
  pickupUnavailableToast: string;
  deliveryUnavailableToast: string;

  // Product Detail (#81, #202, #206, #207)
  productNotFound: string;
  productUnavailable: string;
  quantity: string;
  total: string;
  cooksRecommendation: string;
  cooksTip: string;
  perPiece: string;
  freshlyPreparedToday: string;
  addQuantityToCart: string;
  addOnsDrinksTitle: string;
  addOnsAccompanimentsTitle: string;
  addOnsSubtitle: string;
  addOnsBadge: string;

  // Shop Information (#83)
  shopInfo: string;
  storeInfo: string;
  aboutBadge: string;
  services: string;
  address: string;
  chatOnWhatsApp: string;
  fastReply: string;
  callShop: string;
  emailShop: string;
  getDirections: string;
  servicePickup: string;
  serviceDelivery: string;
  serviceDineIn: string;
  serviceAvailable: string;
  serviceFree: string;
  servicePaid: string;
  minimumOrder: string;
  deliveryFee: string;
  freeDelivery: string;
  weeklyOpeningHours: string;
  holidayScheduleTitle: string;
  deliveryPolicy: string;
  policyMinOrder: string;
  policyDeliveryFee: string;
  policyEstTime: string;
  acceptedPayments: string;
  cashOnPickup: string;
  today: string;
  returnToCatalog: string;
  share: string;
  allRightsReserved: string;
  socialOnInstagram: string;
  socialOnFacebook: string;
  socialOnTikTok: string;
  mapEmbedTitle: string;
  osmAttribution: string;

  // Cart (#85)
  yourCart: string;
  proceedToCheckout: string;
  clearCart: string;
  removeItemAria: string;
  removeItemConfirmTitle: string;
  removeItemConfirmDescription: string;
  removeItemConfirmAction: string;
  clearCartConfirmTitle: string;
  clearCartConfirmDescription: string;
  emptyCartTitle: string;
  emptyCartMessage: string;
  minimumOrderProgress: string;
  minimumOrderReached: string;
  addMoreForMinimum: string;
  maxStockReached: string;
  subtotal: string;
  estimatedTax: string;
  orderTotal: string;
  discountCode: string;
  haveVoucher: string;
  applyDiscount: string;
  voucherUnavailableNotice: string;
  soon: string;
  addKitchenNote: string;
  orderThresholdNotice: string;

  // Checkout (#86)
  checkoutTitle: string;
  guestCheckoutBadge: string;
  customerContact: string;
  guestModeBadge: string;
  fullName: string;
  fullNamePlaceholder: string;
  phone: string;
  phonePlaceholder: string;
  phoneHelper: string;
  savedNameNotice: string;
  editName: string;
  fulfillmentMode: string;
  pickupFree: string;
  deliveryPaid: string;
  collectionPoint: string;
  inStore: string;
  deliveryAddress: string;
  deliveryAddressPlaceholder: string;
  deliveryPostcode: string;
  deliveryPostcodePlaceholder: string;
  orderTiming: string;
  asap: string;
  asapEstimatedReady: string;
  recommended: string;
  scheduleLater: string;
  scheduleLaterSubtext: string;
  checkoutClosedScheduleNotice: string;
  selectDateTime: string;
  scheduledDate: string;
  scheduledTime: string;
  optionalTime: string;
  paymentMethod: string;
  secured: string;
  revolutPay: string;
  revolutSubtext: string;
  weroPay: string;
  weroSubtext: string;
  weroDescription: string;
  payOnHandover: string;
  payOnHandoverSubtext: string;
  cashBadge: string;
  contactlessBadge: string;
  orderNotes: string;
  notesPlaceholder: string;
  orderSummary: string;
  placeOrder: string;
  placingOrder: string;
  securityNotice: string;
  orderPolicyNotice: string;
  pickupPolicyNotice: string;
  orderPlacedTitle: string;
  redirectingToTracking: string;
  /** Customer-facing place-order failure messages, one per PlaceOrderReason / action code (never raw server text). */
  orderErrorValidation: string;
  orderErrorAntiAbuse: string;
  orderErrorStoreClosed: string;
  orderErrorServiceDisabled: string;
  orderErrorMinimum: string;
  orderErrorStock: string;
  orderErrorInternal: string;
  orderErrorSlotClosedNow: string;
  orderErrorSlotClosedDay: string;
  orderErrorSlotDateOutOfWindow: string;
  orderErrorSlotTimeOutsideHours: string;
  orderErrorSlotTimeInPast: string;
  orderErrorCollectionPointInvalid: string;
  orderErrorCollectionPointRequired: string;
  orderErrorInvalidDeliveryMethod: string;
  orderErrorDeliveryPostcodeNotAllowed: string;
  checkoutDateTomorrow: string;
  checkoutChooseDate: string;
  checkoutChooseTime: string;
  scheduledTimeRequired: string;
  checkoutTimeRequired: string;
  /** "{day} at {time}" */
  checkoutSlotAt: string;
  /** "{value} (unavailable)" for a stale pick kept in a list */
  checkoutSlotUnavailable: string;
  checkoutClosedNextOpening: string;
  checkoutBlockedNotAccepting: string;
  checkoutNoSlots: string;
  checkoutDayNote: string;
  pageErrorTitle: string;
  pageErrorMessage: string;
  pageErrorRetry: string;
  pageErrorHome: string;
  notFoundTitle: string;
  notFoundMessage: string;
  notFoundHome: string;
  viewConfirmation: string;
  trackOrder: string;
  nameRequiredError: string;
  nameTooLongError: string;
  phoneRequiredError: string;
  phoneInvalidError: string;
  addressRequiredError: string;
  addressTooLongError: string;
  postcodeRequiredError: string;
  postcodeInvalidError: string;
  dateRequiredError: string;
  dateInvalidError: string;
  timeInvalidError: string;
  notesTooLongError: string;
  fieldInvalidError: string;
  formValidationSummary: string;
  // Handover payment option variants (#377)
  payOnHandoverCash: string;
  payOnHandoverCashSubtext: string;
  payOnHandoverCard: string;
  payOnHandoverCardSubtext: string;
  cardOnPickup: string;
  walletTapSoon: string;

  // Structured opening hours (#372, #375)
  opensOnDayAt: string;
  upcomingExceptionsTitle: string;
  todayExceptionLabel: string;
  todayExceptionClosed: string;
  todayExceptionOpen: string;

  // Storefront collection point picker (#386, #417, #388)
  deliveryMethodTitle: string;
  collectionPointChoosePrompt: string;
  collectionPointFindNearestLabel: string;
  collectionPointFindNearestPlaceholder: string;
  collectionPointFindNearestClear: string;
  collectionPointSortedAnnouncement: string;
  collectionPointSortedNoDistanceAnnouncement: string;
  collectionPointOrderRestoredAnnouncement: string;
  deliveryOptionStandard: string;
  deliveryOptionStandardHint: string;
  deliveryOptionCollectionPointHint: string;
  collectionPointDelivery: string;
  chosenAtCheckout: string;
  collectionPointFeeFree: string;
  collectionPointFeeFrom: string;
  collectionPointFeeLabel: string;
  collectionPointFeePending: string;
  collectionPointSameAsShopHours: string;
  collectionPointShowAll: string;
  collectionPointShowFewer: string;
  collectionPointChooseTile: string;
  seeAllHours: string;
  hideAllHours: string;
  seeOpeningHours: string;
  directions: string;
  directionsAria: string;
  collectionPointClosedNextOpening: string;
  collectionPointClosedScheduleNotice: string;
  cartIncludedVat: string;
  pricingUnavailableError: string;

  // Address suggestions (#379)
  addressSuggestionsLabel: string;
  addressNoSuggestions: string;
  addressSuggestionsCountSingular: string;
  addressSuggestionsCountPlural: string;

  // Beta demo notice (#513)
  betaBannerLabel: string;
  betaDemoBanner: string;
  dismissBetaBanner: string;
}

export interface QuickAddDictionary {
  title: string;
  description: string;
  newOrder: string;
  newProduct: string;
  newExpense: string;
}

export interface DashboardDictionary {
  title: string;
  subtitle: string;
  periods: {
    today: string;
    last_7_days: string;
    last_30_days: string;
    this_month: string;
  };
  kpiRegionLabel: string;
  periodPickerLabel: string;
  kpi: {
    revenue: string;
    costs: string;
    profit: string;
    orders: string;
    averageOrderValue: string;
    vsPreviousPeriod: string;
    vsYesterday: string;
    /** Screen-reader words for a KPI delta: direction of the change, then whether it is favourable. */
    delta: { up: string; down: string; flat: string; good: string; bad: string };
  };
  triage: {
    sectionTitle: string;
    realtimeAlerts: string;
    toPrepare: string;
    toPrepareCount: string;
    viewAllPrepOrders: string;
    noOrdersToPrepare: string;
    unpaidOrders: string;
    unpaidOrdersCount: string;
    reviewUnpaidOrders: string;
    noUnpaidOrders: string;
    lowStockAlert: string;
    lowStockCount: string;
    manageInventory: string;
    allStockHealthy: string;
    unitsLeft: string;
    itemsCount: string;
    dueAt: string;
    newOrder: string;
    awaitingOne: string;
    awaitingMany: string;
    onlyLeft: string;
    outOfStock: string;
    restock: string;
  };
  activity: {
    sectionTitle: string;
    viewAll: string;
    empty: string;
    recentCount: string;
    paid: string;
    unpaid: string;
    expense: string;
    confirmed: string;
    preparing: string;
    cancelled: string;
    orderTitle: string;
    orderTitleGuest: string;
    guestStatus: string;
    guestPaidVia: string;
  };
}

export interface CommonDictionary {
  /** Root not-found (a URL outside the localized storefront and the manager). */
  pageNotFound: { title: string; message: string };
  decreaseQuantity: string;
  increaseQuantity: string;
  tryAgain: string;
  backToHome: string;
  genericError: string;
  close: string;
  save: string;
  cancel: string;
  loading: string;
  error: string;
  retry: string;
  back: string;
  /** Accessible name for an icon-only back link, e.g. "Back to Settings". `{destination}` is the target screen's title. */
  backTo: string;
  /** Shown next to a control that only the shop owner may use (disabled with explanation). */
  ownerOnlyNotice: string;
  /** Shown next to a control that only a manager or owner may use (disabled with explanation). */
  managerOnlyNotice: string;
  /** Generic message per Server Action failure code (see `actionErrorMessage`). */
  actionErrors: {
    VALIDATION: string;
    UNAUTHENTICATED: string;
    FORBIDDEN: string;
    NOT_FOUND: string;
    CONFLICT: string;
    RATE_LIMITED: string;
    INTERNAL: string;
  };
  /** Specific copy for known domain reasons, preferred over the per-code message. */
  actionReasons: {
    STOCK_ERROR: string;
    ORDER_STATE_CONFLICT: string;
    COLLECTION_POINTS_LIMIT: string;
    DELIVERY_POSTCODE_NOT_ALLOWED: string;
    MANAGER_REQUIRED: string;
    OWNER_REQUIRED: string;
    INVITATION_INVALID: string;
    INVITATION_NOT_FOUND: string;
    INVITATION_MEMBER_EXISTS: string;
    INVITATION_NOT_PENDING: string;
    INVITATION_LIMIT: string;
    RATE_LIMITED: string;
    EMAIL_DISABLED: string;
    EMAIL_SEND_FAILED: string;
    SITE_URL_MISSING: string;
    MEMBER_INVALID: string;
    MEMBER_NOT_FOUND: string;
    MEMBER_SELF_REMOVAL: string;
    MEMBER_LAST_OWNER: string;
    OWNER_ROLE_IMMUTABLE: string;
  };
  /** Manager area error boundary (a page read failed). */
  pageError: {
    title: string;
    message: string;
    reference: string;
    backToDashboard: string;
  };
  /** Manager area not-found (a record or page does not exist). */
  notFound: {
    title: string;
    message: string;
    backToDashboard: string;
    backToOrders: string;
  };
}

export interface SettingsDictionary {
  title: string;
  subtitle: string;
  /** Label of a pending Save button. */
  saving: string;
  coreSection: string;
  operationsSection: string;
  systemSection: string;
  account: {
    title: string;
    description: string;
    profileTitle: string;
    preferencesTitle: string;
    languageLabel: string;
    themeLabel: string;
    themeSystem: string;
    themeLight: string;
    themeDark: string;
    securityTitle: string;
    passwordLabel: string;
    passwordAction: string;
    passwordHelper: string;
    signOut: string;
  };
  business: {
    title: string;
    description: string;
    identitySection: string;
    logoLabel: string;
    nameLabel: string;
    namePlaceholder: string;
    descLabel: string;
    descPlaceholder: string;
    slugLabel: string;
    contactSection: string;
    socialSection: string;
    instagramLabel: string;
    facebookLabel: string;
    tiktokLabel: string;
    phoneLabel: string;
    emailLabel: string;
    whatsappLabel: string;
    addressLabel: string;
    registrationNumberLabel: string;
    registrationNumberHelper: string;
    latitudeLabel: string;
    longitudeLabel: string;
    coordinatesHelper: string;
    brandingSection: string;
    saveButton: string;
    saveSuccess: string;
    discardButton: string;
  };
  about: {
    title: string;
    version: string;
    legal: string;
    support: string;
  };
  ordering: {
    title: string;
    description: string;
    statusSection: string;
    acceptingOrdersLabel: string;
    acceptingOrdersDesc: string;
    serviceTypesSection: string;
    pickupLabel: string;
    pickupNoAddress: string;
    deliveryLabel: string;
    dineInLabel: string;
    dineInDesc: string;
    hoursSection: string;
    hoursLabel: string;
    hoursHelper: string;
    timingSection: string;
    asapLabel: string;
    asapDesc: string;
    scheduledLabel: string;
    scheduledDesc: string;
    timeOptionalLabel: string;
    timeOptionalDesc: string;
    deliveryFeeLabel: string;
    sharedCollectionPointFeeLabel: string;
    sharedCollectionPointFeeDesc: string;
    sharedCollectionPointFeeAmountLabel: string;
    sharedCollectionPointFeeAmountHelper: string;
    minOrderLabel: string;
    minOrderHelper: string;
    leadTimeSection: string;
    leadTimeLabel: string;
    leadTimeHelper: string;
    leadTimeUnitLabel: string;
    leadTimeUnitMinutes: string;
    leadTimeUnitHours: string;
    leadTimeUnitBusinessDays: string;
    timezoneSection: string;
    timezoneLabel: string;
    timezoneHelper: string;
    leadTimePreview: string;
    postcodeAllowlistSection: string;
    postcodeAllowlistLabel: string;
    postcodeAllowlistHelper: string;
    postcodeAllowlistPlaceholder: string;
    postcodeAllowlistAdd: string;
    postcodeAllowlistRemove: string;
    postcodeAllowlistAdded: string;
    postcodeAllowlistRemoved: string;
    postcodeAllowlistEmpty: string;
    postcodeAllowlistInvalidError: string;
    postcodeAllowlistDuplicateError: string;
    soonSection: string;
    saveButton: string;
    saveSuccess: string;
    discardButton: string;
  };
  payment: {
    title: string;
    description: string;
    identifiersSection: string;
    revolutLabel: string;
    revolutPlaceholder: string;
    revolutHelper: string;
    weroLabel: string;
    weroPlaceholder: string;
    weroHelper: string;
    methodsSection: string;
    methodsHelper: string;
    cashLabel: string;
    cashDesc: string;
    revolutMethodLabel: string;
    revolutMethodDesc: string;
    weroMethodLabel: string;
    weroMethodDesc: string;
    instructionsSection: string;
    instructionsEnLabel: string;
    instructionsFrLabel: string;
    instructionsHelper: string;
    soonSection: string;
    saveButton: string;
    saveSuccess: string;
    discardButton: string;
    atLeastOneMethodError: string;
    // Card on handover toggle (#377)
    cardLabel: string;
    cardDesc: string;
  };
  inventoryFinance: {
    title: string;
    description: string;
    inventorySection: string;
    lowStockLabel: string;
    lowStockHelper: string;
    manageCategoriesButton: string;
    financeSection: string;
    currencyLabel: string;
    currencyHelper: string;
    currencyReadOnlyBadge: string;
    taxLabel: string;
    taxHelper: string;
    soonSection: string;
    saveButton: string;
    saveSuccess: string;
    discardButton: string;
  };
  notifications: {
    title: string;
    description: string;
    alertsSection: string;
    inAppAlertsLabel: string;
    inAppAlertsDesc: string;
    soundAlertsLabel: string;
    soundAlertsDesc: string;
    appSection: string;
    installAppTitle: string;
    installAppDesc: string;
    installAppButton: string;
    aboutLinkText: string;
    soonSection: string;
    saveButton: string;
    saveSuccess: string;
    discardButton: string;
  };
  appPreferences: {
    title: string;
    description: string;
    appSection: string;
  };

  // Opening hours (#372)
  openingHours: {
    title: string;
    description: string;
    navDescription: string;
    overviewSummarySection: string;
    optionsSection: string;
    regularTitle: string;
    regularDescription: string;
    regularConfigured: string;
    regularNotSet: string;
    closed: string;
    open: string;
    emptyTitle: string;
    emptyHint: string;
    legacyTextLabel: string;
    upcomingExceptionsTitle: string;
    manageStructuredLink: string;
    structuredActiveHint: string;
    presetLabel: string;
    presetEveryDay: string;
    presetWeekdaysWeekend: string;
    presetCustom: string;
    groupEveryDay: string;
    groupWeekdays: string;
    groupWeekend: string;
    openTimeLabel: string;
    closeTimeLabel: string;
    addRange: string;
    removeRangeAria: string;
    toggleDayAria: string;
    rangeAria: string;
    overnightHint: string;
    dayNeedsFix: string;
    errorCloseAfterOpen: string;
    errorRangeOverlap: string;
    errorMaxRanges: string;
    errorOvernightNotLast: string;
    errorOvernightNextDay: string;
    errorOvernightMultiDay: string;
    errorInvalidTime: string;
    errorFixBeforeSave: string;
    saveButton: string;
    discardButton: string;
    saveSuccess: string;
    clearButton: string;
    clearConfirmTitle: string;
    clearConfirmDescription: string;
    clearConfirmAction: string;
    clearSuccess: string;
  };
  hoursExceptions: {
    title: string;
    description: string;
    rowNone: string;
    rowUpcoming: string;
    upcomingSection: string;
    pastSection: string;
    showPast: string;
    hidePast: string;
    emptyTitle: string;
    emptyHint: string;
    addButton: string;
    editAria: string;
    sheetAddTitle: string;
    sheetEditTitle: string;
    sheetDescription: string;
    startDateLabel: string;
    endDateLabel: string;
    endDateHint: string;
    statusLabel: string;
    statusClosed: string;
    statusCustom: string;
    customHoursGroup: string;
    noteLabel: string;
    notePlaceholder: string;
    noteCounter: string;
    saveButton: string;
    cancelButton: string;
    deleteButton: string;
    saveSuccess: string;
    deleteSuccess: string;
    deleteConfirmTitle: string;
    deleteConfirmDescription: string;
    errorFixBeforeSave: string;
    errorDateRequired: string;
    errorEndBeforeStart: string;
    errorSpan: string;
    errorOverlap: string;
    errorNoteTooLong: string;
    errorTooMany: string;
    errorNoRanges: string;
  };
  collectionPoints: {
    title: string;
    description: string;
    navDescription: string;
    relaySection: string;
    addButton: string;
    emptyTitle: string;
    emptyHint: string;
    free: string;
    sameAsShopHours: string;
    inactive: string;
    editPrefix: string;
    moveUpAria: string;
    moveDownAria: string;
    sheetAddTitle: string;
    sheetEditTitle: string;
    sheetDescription: string;
    nameLabel: string;
    descriptionLabel: string;
    addressLabel: string;
    postcodeLabel: string;
    postcodeHint: string;
    feeLabel: string;
    feeHint: string;
    overriddenBySharedFee: string;
    feeOverrideActiveHint: string;
    activeLabel: string;
    activeHint: string;
    hoursSection: string;
    editHoursRow: string;
    editHoursNewHint: string;
    saveButton: string;
    cancelButton: string;
    deleteButton: string;
    saveSuccess: string;
    deleteSuccess: string;
    deleteConfirmTitle: string;
    deleteConfirmDescription: string;
    errorName: string;
    errorAddress: string;
    errorPostcode: string;
    errorFee: string;
    backToLocations: string;
    hoursTitle: string;
    hoursDescription: string;
    hoursFooterNote: string;
    clearButton: string;
    clearConfirmTitle: string;
    clearConfirmDescription: string;
    clearConfirmAction: string;
    clearSuccess: string;
    manageAction: string;
    manageAria: string;
    activeCountOne: string;
    activeCountOther: string;
    emptyServiceWarning: string;
    saveBeforeAddingPoint: string;
    addPointLink: string;
    countOfMax: string;
    movedAnnouncement: string;
    limitHint: string;
    serviceOffNotice: string;
  };
  team: {
    title: string;
    description: string;
    inviteSectionTitle: string;
    inviteSectionHint: string;
    inviteEmailLabel: string;
    inviteEmailPlaceholder: string;
    inviteEmailError: string;
    inviteRoleLabel: string;
    inviteRoleManagerHint: string;
    roleOwnerOption: string;
    roleManagerOption: string;
    roleStaffOption: string;
    createInviteButton: string;
    creatingInviteButton: string;
    sharePanelTitle: string;
    sharePanelMeta: string;
    sharePanelRotatedNotice: string;
    inviteLinkLabel: string;
    shareNativeButton: string;
    copyLinkButton: string;
    linkCopiedButton: string;
    linkCopiedAnnouncement: string;
    copyFailed: string;
    shareFailed: string;
    shareWhatsappButton: string;
    shareEmailAppButton: string;
    sendEmailButton: string;
    sendingEmailButton: string;
    emailSentNotice: string;
    pendingInvitationsHeading: string;
    pendingInvitationsEmpty: string;
    invitationExpiresOn: string;
    invitationExpiredOn: string;
    invitationExpiredBadge: string;
    invitationLastSent: string;
    invitationNotSentYet: string;
    invitationOwnerOnly: string;
    reshareButton: string;
    reshareAria: string;
    reshareConfirmTitle: string;
    reshareConfirmDescription: string;
    reshareConfirmAction: string;
    sendEmailRowButton: string;
    sendEmailRowAria: string;
    revokeButton: string;
    revokeAria: string;
    revokeConfirmTitle: string;
    revokeConfirmDescription: string;
    revokeConfirmAction: string;
    revokeSuccess: string;
    membersHeading: string;
    unnamedMember: string;
    youBadge: string;
    memberRoleLabel: string;
    roleUpdated: string;
    removeButton: string;
    removeAria: string;
    removeConfirmTitle: string;
    removeConfirmDescription: string;
    removeConfirmAction: string;
    removeSuccess: string;
  };
}

export interface WhatsAppOrderMessageCopy {
  header: string;
  total: string;
  deliveryTo: string;
  collectionPoint: string;
  pickup: string;
  fulfilmentDelivery: string;
  requestedFor: string;
  slotWithTime: string;
  payment: string;
  paymentMethods: {
    on_handover: string;
    revolut: string;
    wero: string;
  };
}

export interface OrderConfirmationDictionary {
  title: string;
  awaiting: string;
  receivedHelp: string;
  paymentTitle: string;
  revtag: string;
  weroIdentifier: string;
  amount: string;
  paymentReference: string;
  handoverPrepare: string;
  paymentDisclaimer: string;
  unavailable: string;
  copy: string;
  copied: string;
  copyFailed: string;
  noPaymentNeeded: string;
  nextSteps: string;
  sendOnWhatsApp: string;
  sendOnWhatsAppAria: string;
  whatsappMessage: WhatsAppOrderMessageCopy;
  // Handover payment variants (#377)
  handoverCash: string;
  handoverCard: string;
  handoverCashCard: string;
  handoverPrepareCard: string;
}

export interface OrderTrackingDictionary {
  orderLabel: string;
  pickup: string;
  delivery: string;
  deliveryTime: string;
  asap: string;
  refreshHint: string;
  refundedBadge: string;
  cancelledPaymentHelp: string;
  title: string;
  orderReference: string;
  placedAt: string;
  orderNotFound: string;
  orderNotFoundDesc: string;
  backToCatalog: string;
  liveOrderProgress: string;
  updatingLive: string;
  currentStatus: string;
  fulfillmentDetails: string;
  pickupWindow: string;
  deliveryAddress: string;
  deliveryTo: string;
  // Collection point (#387)
  collectAt: string;
  directions: string;
  directionsAria: string;
  orderSummary: string;
  subtotal: string;
  taxIncluded: string;
  totalAmount: string;
  paidBadge: string;
  unpaidBadge: string;
  contactShop: string;
  contactShopDesc: string;
  orderCancelledTitle: string;
  rejectionReasonLabel: string;
  readyInApprox: string;
  statuses: {
    NEW: string;
    CONFIRMED: string;
    PREPARING: string;
    READY: string;
    COMPLETED: string;
    CANCELLED: string;
  };
  stepNotes: {
    placed: string;
    confirmed: string;
    preparing: string;
    readyPickup: string;
    readyDelivery: string;
    completed: string;
    cancelled: string;
  };
}

export interface CustomersDictionary {
  title: string;
  subtitle: string;
  listedSingular: string;
  listedPlural: string;
  sortedByRecent: string;
  order: string;
  last: string;
  lifetime: string;
  paidOrders: string;
  internal: string;
  newestFirst: string;
  viewOrder: string;
  item: string;
  items: string;
  search: string;
  empty: string;
  noResults: string;
  orders: string;
  totalSpent: string;
  spentHint: string;
  lastOrder: string;
  neverOrdered: string;
  back: string;
  call: string;
  whatsapp: string;
  noPhone: string;
  edit: string;
  name: string;
  nameHint: string;
  notes: string;
  notesHint: string;
  save: string;
  saved: string;
  invalid: string;
  notFound: string;
  saveFailed: string;
  history: string;
  noOrders: string;
  orderedAs: string;
  showMore: string;
  paid: string;
  unpaid: string;
  refunded: string;
  loadFailed: string;
  retry: string;
  filterGroupLabel: string;
  filterAll: string;
  filterDueForReview: string;
  noDueForReview: string;
  erasedOn: string;
  erasureTitle: string;
  erasureDescription: string;
  eraseButton: string;
  eraseConfirmTitle: string;
  eraseConfirmDescription: string;
  eraseConfirmAction: string;
  eraseCancel: string;
  erasedSuccess: string;
  eraseActiveOrders: string;
  eraseForbidden: string;
  eraseFailed: string;
  erasedCannotEdit: string;
}

export interface ProductsDictionary {
  categoryRoleLabel: string;
  categoryRoles: Record<CategoryRole, string>;
  suggestAddOnsLabel: string;
  suggestAddOnsHelper: string;
  allergensLabel: string;
  allergenLabels: Record<Allergen, string>;
}

export type PasswordFieldErrorCode =
  | "invalid_email"
  | "password_required"
  | "password_too_short"
  | "password_too_long"
  | "password_missing_lower"
  | "password_missing_upper"
  | "password_missing_digit"
  | "password_missing_symbol"
  | "invalid_code"
  | "password_mismatch";

export interface AuthDictionary {
  continueWithGoogle: string;
  emailLabel: string;
  emailPlaceholder: string;
  passwordLabel: string;
  showPassword: string;
  showConfirmPassword: string;
  signInSubmit: string;
  signInPending: string;
  forgotOrAddPassword: string;
  noAccessWithEmail: string;
  useAnotherAccount: string;
  errors: Record<AuthErrorCode, string>;
  fieldErrors: Record<PasswordFieldErrorCode, string> & { fallback: string };
  passwordReset: {
    pageHeading: string;
    step1Title: string;
    step1Intro: string;
    sendCode: string;
    sendingCode: string;
    step2Title: string;
    codeSentNotice: string;
    emailDisplayLabel: string;
    useAnotherEmail: string;
    codeLabel: string;
    codePlaceholder: string;
    newPasswordLabel: string;
    confirmPasswordLabel: string;
    setPassword: string;
    settingPassword: string;
    resendCode: string;
    resendCodeCountdown: string;
    backToLogin: string;
    checklistLabel: string;
    ruleMet: string;
    ruleMissing: string;
    checklistIncomplete: string;
    checklistComplete: string;
    rules: {
      length: string;
      lower: string;
      upper: string;
      digit: string;
      symbol: string;
    };
  };
  inviteAccept: {
    pageHeading: string;
    title: string;
    subtitle: string;
    invitedEmailLabel: string;
    orDivider: string;
    createPasswordOption: string;
    createPasswordTitle: string;
    createPasswordIntro: string;
    lockedEmailHint: string;
    passwordLabel: string;
    confirmPasswordLabel: string;
    createPasswordSubmit: string;
    creatingPassword: string;
    verifyStepTitle: string;
    codeSentNotice: string;
    verifySubmit: string;
    verifyingCode: string;
    backToChoices: string;
    signInWithPasswordLink: string;
    alreadyHaveAccountHint: string;
  };
}

export interface FeedbackDictionary {
  launcherLabel: string;
  sheetTitle: string;
  sheetDescription: string;
  messageLabel: string;
  messagePlaceholder: string;
  characterCount: string;
  privacyNote: string;
  attachmentsLabel: string;
  attachButton: string;
  attachmentsHint: string;
  screenshotAlt: string;
  removeScreenshotAria: string;
  cancel: string;
  submit: string;
  submitting: string;
  submitSuccessToast: string;
  partialUploadToast: string;
  launcherMovedLeft: string;
  launcherMovedRight: string;
  launcherMovedUp: string;
  launcherMovedDown: string;
  launcherKeyboardHint: string;
  validationMessageTooShort: string;
  validationMessageTooLong: string;
  validationMessageInvalid: string;
  validationTooManyImages: string;
  validationImageType: string;
  validationImageTooLarge: string;
  validationImageFailed: string;
  errors: {
    VALIDATION: string;
    UNAUTHENTICATED: string;
    FORBIDDEN: string;
    NOT_FOUND: string;
    CONFLICT: string;
    RATE_LIMITED: string;
    INTERNAL: string;
  };
}

export interface Dictionary extends ManagerExtras {
  locale: SupportedLocale;
  nav: NavigationDictionary;
  dashboard: DashboardDictionary;
  storefront: StorefrontDictionary;
  orderTracking: OrderTrackingDictionary;
  orderConfirmation: OrderConfirmationDictionary;
  quickAdd: QuickAddDictionary;
  settings: SettingsDictionary;
  common: CommonDictionary;
  customers: CustomersDictionary;
  products: ProductsDictionary;
  auth: AuthDictionary;
  feedback: FeedbackDictionary;
  installGuide: InstallGuideDictionary;
  legal: LegalDictionary;
  offline: OfflineDictionary;
}

export * from "./manager-types";
