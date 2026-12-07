import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  managerBusinessSummarySchema,
  ManagerRequiredError,
  OwnerRequiredError,
} from "@/domain/auth";
import {
  businessMemberRoleSchema,
  businessMemberSchema,
  businessSchema,
  businessSettingsSchema,
  isOwnManagerAvatarPath,
  managerDisplayNameSchema,
  MemberRepoError,
  type Business,
  type BusinessMember,
  type BusinessMemberRole,
  type BusinessSettings,
} from "@/domain/business";
import { SLOT_ERROR_MESSAGES, SLOT_ERROR_REASONS } from "@/domain/checkout";
import type { SlotErrorReason } from "@/domain/opening-hours";
import { isoDateTimeSchema, uuidSchema } from "@/domain/common";
import { ActionError } from "@/lib/actions/types";
import { expenseSchema, type Expense } from "@/domain/expense";
import {
  FeedbackRepoError,
  submitFeedbackRepoInputSchema,
  submitFeedbackResultSchema,
  type SubmitFeedbackRepoInput,
  type SubmitFeedbackResult,
} from "@/domain/feedback";
import {
  AnalyticsRepoError,
  recordAnalyticsEventRepoInputSchema,
  type RecordAnalyticsEventRepoInput,
} from "@/domain/product-analytics";
import {
  businessInvitationSchema,
  createdInvitationResultSchema,
  createInvitationRepoInputSchema,
  InvitationRepoError,
  rotatedInvitationForEmailResultSchema,
  rotatedInvitationResultSchema,
  type BusinessInvitation,
  type CreatedInvitationResult,
  type CreateInvitationRepoInput,
  type RotatedInvitationForEmailResult,
  type RotatedInvitationResult,
} from "@/domain/invitations";
import { managerOnboardingSchema } from "@/domain/onboarding";
import { sumOrderProductQuantities, type ProductQuantityFilter } from "@/domain/featured";
import {
  GuestRepoError,
  guestSchema,
  normalizeGuestName,
  normalizePhoneNumber,
  type Guest,
} from "@/domain/guest";
import {
  cancelOrderResultSchema,
  orderSchema,
  OrderRepoError,
  placedOrderSummarySchema,
  publicDeliveryAddress,
  publicOrderSchema,
  publicCollectionPoint,
  type CancelOrderResult,
  type Order,
  type OrderPaymentInput,
  type OrderStatus,
  type OrderStatusTransitionInput,
  type PlaceOrderRepoInput,
  type PlacedOrderSummary,
  type PublicOrder,
  type ReplaceOrderItemInput,
} from "@/domain/order";
import {
  MAX_COLLECTION_POINTS,
  collectionPointSchema,
  type CollectionPoint,
} from "@/domain/collection-point";
import {
  productCategorySchema,
  productSchema,
  type Product,
  type ProductCategory,
} from "@/domain/product";
import type {
  AnalyticsRepository,
  BusinessRepository,
  CategoryRepository,
  CreateBusinessInput,
  CreateCategoryInput,
  CreateExpenseInput,
  CreateGuestInput,
  CreateMemberInput,
  CreateCollectionPointInput,
  CreateProductInput,
  ExpenseFilter,
  ExpenseRepository,
  FeedbackRepository,
  GuestRepository,
  InvitationRepository,
  MemberRepository,
  OrderFilter,
  OrderRepository,
  CollectionPointRepository,
  ProductFilter,
  ProductRepository,
  Repositories,
  UpdateBusinessInput,
  UpdateCategoryInput,
  UpdateExpenseInput,
  UpdateGuestInput,
  UpdateMyProfileInput,
  UpdateMyProfileResult,
  UpdateProductInput,
  UpdateSettingsInput,
  UserMembershipSummary,
} from "@/domain/repositories";
import type {
  Database,
  Json,
  Tables,
  TablesInsert,
  TablesUpdate,
} from "@/lib/supabase/database.types";

export type SupabaseClientFactory =
  SupabaseClient<Database> | (() => Promise<SupabaseClient<Database>> | SupabaseClient<Database>);

export interface SupabaseRepositoryOptions {
  readonly publicOnly?: boolean;
}

/**
 * Product columns the public storefront (and `placeOrderAction`, which prices from the database)
 * may read: what the storefront DTO needs plus `business_id`/`visible` for filtering. Excludes
 * `unit_cost` and timestamps.
 *
 * KEEP IN SYNC with the `grant select (...) on public.products to anon` column list in
 * supabase/migrations/20260101000006_products_column_privileges.sql: anon has no other column
 * privilege on products, so a column missing there fails with 42501 and a column added only
 * there is never read. Asserted by supabase/tests/public_surface.test.sql.
 */
export const PUBLIC_PRODUCT_COLUMNS =
  "id, business_id, category_id, name, description, price, stock, visible, suggest_add_ons, allergens, image_url";

export const PUBLIC_BUSINESS_SETTINGS_COLUMNS =
  "id, business_id, currency, accepting_orders, service_types, opening_hours, weekly_hours, hours_exceptions, order_timing_asap, order_timing_scheduled, order_timing_time_optional, delivery_fee, collection_point_fee_override_enabled, collection_point_fee_override_cents, min_order_amount, delivery_postcode_allowlist, lead_time_value, lead_time_unit, timezone, revolut_revtag, wero_identifier, payment_methods, payment_instructions_en, payment_instructions_fr";

/**
 * Safe `business_invitations` columns selectable by `authenticated` (`token_hash` is revoked).
 * KEEP IN SYNC with `grant select (...) on public.business_invitations to authenticated` in
 * `supabase/migrations/20260101000050_business_invitations.sql` and `table_privileges.test.sql`.
 */
export const INVITATION_SAFE_COLUMNS =
  "id, business_id, email, role, invited_by, last_sent_by, last_sent_at, created_at, expires_at, accepted_at, accepted_by, revoked_at";

type OrderRowWithItems = Tables<"orders"> & {
  order_items: Tables<"order_items">[];
};

function toIsoUtc(value: unknown): string {
  if (typeof value !== "string" || !value) {
    return new Date().toISOString();
  }
  if (value.endsWith("Z")) {
    return value;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

function mapProductRow(row: Tables<"products">): Product {
  return productSchema.parse({
    id: row.id,
    businessId: row.business_id,
    categoryId: row.category_id,
    name: row.name,
    description: row.description,
    price: row.price,
    unitCost: row.unit_cost,
    stock: row.stock,
    visible: row.visible,
    allergens: row.allergens as Product["allergens"],
    suggestAddOns: row.suggest_add_ons,
    imageUrl: row.image_url,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
  });
}

function mapCategoryRow(row: Tables<"product_categories">): ProductCategory {
  return productCategorySchema.parse({
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    sortOrder: row.sort_order,
    role: row.role,
    createdAt: toIsoUtc(row.created_at),
  });
}

/** Database rule violations (23514 with a reason prefix) become localizable CONFLICTs. */
export function mapCollectionPointError(error: { code?: string; message?: string }): Error {
  const reason = ["COLLECTION_POINTS_LIMIT"].find((r) => error.message?.startsWith(r));
  if (error.code === "23514" && reason) {
    return new ActionError("CONFLICT", error.message, { reason });
  }
  return error as Error;
}

function mapCollectionPointRow(row: Tables<"collection_points">): CollectionPoint {
  return collectionPointSchema.parse({
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    description: row.description,
    address: row.address,
    postcode: row.postcode,
    feeCents: row.fee_cents,
    weeklyHours: row.weekly_hours ?? null,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
  });
}

function mapOrderRow(row: OrderRowWithItems): Order {
  const items = (row.order_items ?? []).map((it) => ({
    id: it.id,
    productId: it.product_id ?? "00000000-0000-0000-0000-000000000000",
    productName: it.product_name,
    quantity: it.quantity,
    unitPrice: it.unit_price,
    totalPrice: it.total_price,
  }));

  const statusHistory = Array.isArray(row.status_history)
    ? (row.status_history as Array<Record<string, unknown>>).map((entry) => ({
        ...entry,
        timestamp: toIsoUtc(entry.timestamp),
      }))
    : [];

  const pointName =
    row.delivery_method === "collection_point" ? row.collection_point_name?.trim() || null : null;
  const pointAddress = row.collection_point_address?.trim() || null;

  return orderSchema.parse({
    id: row.id,
    businessId: row.business_id,
    orderNumber: row.order_number,
    guestId: row.guest_id,
    submittedName: row.submitted_name,
    serviceType: row.service_type,
    deliveryMethod: row.delivery_method,
    channel: row.channel,
    status: row.status,
    paid: row.paid,
    paymentPreference: row.payment_preference,
    paymentMethod: row.payment_method,
    paidAt: row.paid_at ? toIsoUtc(row.paid_at) : null,
    refundedAt: row.refunded_at ? toIsoUtc(row.refunded_at) : null,
    requestedDate: row.requested_date,
    requestedTime: row.requested_time ? row.requested_time.slice(0, 5) : null,
    items,
    totalAmount: row.total_amount,
    trackingToken: row.tracking_token,
    cancellationReason: row.cancellation_reason,
    notes: row.notes,
    deliveryAddress: row.delivery_address,
    deliveryPostcode: row.delivery_postcode,
    collectionPoint: pointName
      ? {
          id: row.collection_point_id,
          name: pointName,
          address: pointAddress,
        }
      : null,
    collectionPointFeeCents: row.collection_point_fee_cents,
    statusHistory,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
  });
}

function mapGuestRow(row: Tables<"guests">): Guest {
  return guestSchema.parse({
    id: row.id,
    businessId: row.business_id,
    name: normalizeGuestName(row.name),
    phone: row.phone,
    email: row.email,
    address: row.address,
    notes: row.notes,
    erasedAt: row.erased_at ? toIsoUtc(row.erased_at) : null,
    createdAt: toIsoUtc(row.created_at),
  });
}

function mapExpenseRow(row: Tables<"expenses">): Expense {
  return expenseSchema.parse({
    id: row.id,
    businessId: row.business_id,
    amount: row.amount,
    date: row.date,
    description: row.description,
    tags: row.tags ?? [],
    createdAt: toIsoUtc(row.created_at),
  });
}

function mapBusinessRow(row: Tables<"businesses">): Business {
  return businessSchema.parse({
    id: row.id,
    name: row.name,
    slug: row.slug,
    currency: (row.currency ?? "EUR") as "EUR",
    description: row.description ?? undefined,
    phone: row.phone ?? undefined,
    email: row.email ?? undefined,
    whatsappNumber: row.whatsapp_number ?? undefined,
    instagramUrl: row.instagram_url ?? undefined,
    facebookUrl: row.facebook_url ?? undefined,
    tiktokUrl: row.tiktok_url ?? undefined,
    address: row.address ?? undefined,
    registrationNumber: row.registration_number ?? undefined,
    latitude: row.latitude ?? undefined,
    longitude: row.longitude ?? undefined,
    logoUrl: row.logo_url ?? undefined,
    bannerUrl: row.banner_url ?? undefined,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
  });
}

function mapSettingsRow(row: Partial<Tables<"business_settings">>): BusinessSettings {
  return businessSettingsSchema.parse({
    id: row.id,
    businessId: row.business_id,
    currency: (row.currency ?? "EUR") as "EUR",
    dateFormat: row.date_format ?? undefined,
    lowStockThreshold: row.low_stock_threshold ?? undefined,
    taxPercentage:
      row.tax_percentage !== undefined && row.tax_percentage !== null
        ? Number(row.tax_percentage)
        : undefined,
    notifications: row.notifications ?? undefined,
    acceptingOrders: row.accepting_orders,
    serviceTypes: row.service_types,
    openingHours: row.opening_hours,
    weeklyHours: row.weekly_hours ?? null,
    hoursExceptions: row.hours_exceptions ?? [],
    orderTimingAsap: row.order_timing_asap,
    orderTimingScheduled: row.order_timing_scheduled,
    orderTimingTimeOptional: row.order_timing_time_optional,
    deliveryFee: row.delivery_fee,
    collectionPointFeeOverrideEnabled: row.collection_point_fee_override_enabled,
    collectionPointFeeOverrideCents: row.collection_point_fee_override_cents,
    minOrderAmount: row.min_order_amount,
    deliveryPostcodeAllowlist: row.delivery_postcode_allowlist ?? [],
    leadTimeValue: row.lead_time_value,
    leadTimeUnit: row.lead_time_unit,
    timezone: row.timezone,
    revolutRevtag: row.revolut_revtag,
    weroIdentifier: row.wero_identifier,
    paymentMethods: row.payment_methods,
    paymentInstructionsEn: row.payment_instructions_en,
    paymentInstructionsFr: row.payment_instructions_fr,
    inAppAlerts: row.in_app_alerts ?? undefined,
    soundAlerts: row.sound_alerts ?? undefined,
  });
}

/** Maps a row selected with PUBLIC_PRODUCT_COLUMNS; private/unselected fields get neutral defaults. */
function mapPublicProductRow(row: Partial<Tables<"products">>): Product {
  return mapProductRow({
    ...row,
    unit_cost: 0,
    created_at: new Date(0).toISOString(),
    updated_at: new Date(0).toISOString(),
  } as Tables<"products">);
}

const PLACE_ORDER_GENERIC_MESSAGE = "We could not place your order. Please try again.";
const SUBMIT_FEEDBACK_GENERIC_MESSAGE = "We could not submit your feedback. Please try again.";
const INVITATION_GENERIC_MESSAGE = "We could not update this invitation. Please try again.";
const MEMBER_GENERIC_MESSAGE = "We could not update this team member. Please try again.";

/**
 * Maps `update_business_member_role` and `remove_business_member` RPC errors to typed errors with
 * client-safe text; raw database messages are never forwarded.
 */
function mapMemberRpcError(error: { code?: string; message?: string }): Error {
  const raw = error.message ?? "";
  const reason = raw.split(":")[0]?.trim() ?? "";
  const sqlState = error.code;

  if (reason === "OWNER_REQUIRED" || reason === "AUTHENTICATION_REQUIRED" || sqlState === "42501") {
    return new OwnerRequiredError("Only an owner can manage team members.");
  }
  if (reason === "OWNER_ROLE_IMMUTABLE") {
    return new MemberRepoError("The owner role cannot be changed.", "OWNER_ROLE_IMMUTABLE");
  }
  if (reason === "MEMBER_SELF_REMOVAL") {
    return new MemberRepoError(
      "You cannot remove yourself from the business.",
      "MEMBER_SELF_REMOVAL",
    );
  }
  if (reason === "MEMBER_LAST_OWNER") {
    return new MemberRepoError(
      "Cannot remove the last owner of the business.",
      "MEMBER_LAST_OWNER",
    );
  }
  if (
    reason === "MEMBER_NOT_FOUND" ||
    reason === "BUSINESS_MEMBER_NOT_FOUND" ||
    sqlState === "P0002"
  ) {
    return new MemberRepoError("Team member not found.", "MEMBER_NOT_FOUND");
  }
  if (reason === "MEMBER_INVALID" || sqlState === "22023") {
    return new MemberRepoError("Please check the team member details.", "MEMBER_INVALID");
  }

  console.error("business_member rpc failed", {
    sqlState,
    reason: /^[A-Z_]+$/.test(reason) ? reason : "UNKNOWN",
  });
  return new MemberRepoError(MEMBER_GENERIC_MESSAGE, "INTERNAL_ERROR");
}

// Compatible both before and after `npm run db:types` regenerates `last_sent_by`/`last_sent_at`.
type SafeInvitationRow = Omit<Tables<"business_invitations">, "token_hash"> & {
  readonly last_sent_by?: string | null;
  readonly last_sent_at?: string | null;
};

function mapInvitationRow(row: SafeInvitationRow): BusinessInvitation {
  return businessInvitationSchema.parse({
    id: row.id,
    businessId: row.business_id,
    email: row.email,
    role: row.role,
    invitedBy: row.invited_by ?? null,
    lastSentBy: row.last_sent_by ?? null,
    lastSentAt: row.last_sent_at ? toIsoUtc(row.last_sent_at) : null,
    createdAt: toIsoUtc(row.created_at),
    expiresAt: toIsoUtc(row.expires_at),
    acceptedAt: row.accepted_at ? toIsoUtc(row.accepted_at) : null,
    acceptedBy: row.accepted_by ?? null,
    revokedAt: row.revoked_at ? toIsoUtc(row.revoked_at) : null,
  });
}

/**
 * Maps `*_business_invitation*` RPC errors to typed errors with vetted, client-safe text.
 * Raw database error strings, emails, and tokens are never forwarded or logged.
 */
function mapInvitationRpcError(error: { code?: string; message?: string }): Error {
  const raw = error.message ?? "";
  const reason = raw.split(":")[0]?.trim() ?? "";
  const sqlState = error.code;

  if (reason === "OWNER_REQUIRED") {
    return new OwnerRequiredError("Only an owner can manage manager invitations.");
  }
  if (
    reason === "MANAGER_REQUIRED" ||
    reason === "AUTHENTICATION_REQUIRED" ||
    sqlState === "42501"
  ) {
    return new ManagerRequiredError();
  }
  if (reason === "RATE_LIMITED" || sqlState === "P0006") {
    return new InvitationRepoError(
      "Too many invitation emails sent today. Please try again later.",
      "RATE_LIMITED",
    );
  }
  if (reason === "INVITATION_MEMBER_EXISTS") {
    return new InvitationRepoError(
      "This email address already belongs to a team member.",
      "INVITATION_MEMBER_EXISTS",
    );
  }
  if (reason === "INVITATION_NOT_PENDING") {
    return new InvitationRepoError(
      "This invitation is no longer pending.",
      "INVITATION_NOT_PENDING",
    );
  }
  if (reason === "INVITATION_LIMIT") {
    return new InvitationRepoError(
      "You can have up to 50 pending invitations at a time.",
      "INVITATION_LIMIT",
    );
  }
  if (reason === "INVITATION_NOT_FOUND" || sqlState === "P0002") {
    return new InvitationRepoError("Invitation not found.", "INVITATION_NOT_FOUND");
  }
  if (reason === "INVITATION_INVALID" || sqlState === "22023" || sqlState === "23514") {
    return new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
  }

  console.error("business_invitation rpc failed", {
    sqlState,
    reason: /^[A-Z_]+$/.test(reason) ? reason : "UNKNOWN",
  });
  return new InvitationRepoError(INVITATION_GENERIC_MESSAGE, "INTERNAL_ERROR");
}

/**
 * Maps a `submit_beta_feedback` database error to a typed repository error with a generic,
 * client-safe message. Raw database text is never forwarded to callers or logged.
 */
function mapSubmitFeedbackError(error: { code?: string; message?: string }): FeedbackRepoError {
  const raw = error.message ?? "";
  const reason = raw.split(":")[0]?.trim() ?? "";
  const sqlState = error.code;

  if (reason === "RATE_LIMITED" || sqlState === "P0006") {
    return new FeedbackRepoError(
      "Too many feedback submissions. Please try again later.",
      "RATE_LIMITED",
    );
  }
  if (reason === "FEEDBACK_FORBIDDEN" || sqlState === "42501") {
    return new FeedbackRepoError("Permission denied.", "FORBIDDEN");
  }
  if (reason === "FEEDBACK_BUSINESS_NOT_FOUND" || sqlState === "P0002") {
    return new FeedbackRepoError("Business not found.", "BUSINESS_NOT_FOUND");
  }
  if (reason === "FEEDBACK_INVALID" || sqlState === "22023" || sqlState === "23514") {
    return new FeedbackRepoError("Please check your feedback details.", "FEEDBACK_INVALID");
  }

  console.error("submit_beta_feedback failed", {
    sqlState,
    reason: /^[A-Z_]+$/.test(reason) ? reason : "UNKNOWN",
  });
  return new FeedbackRepoError(SUBMIT_FEEDBACK_GENERIC_MESSAGE, "INTERNAL_ERROR");
}

function mapRecordAnalyticsError(error: { code?: string; message?: string }): AnalyticsRepoError {
  const raw = error.message ?? "";
  const reason = raw.split(":")[0]?.trim() ?? "";
  const sqlState = error.code;

  if (reason === "RATE_LIMITED" || sqlState === "P0006") {
    return new AnalyticsRepoError(
      "Too many analytics events. Please try again later.",
      "RATE_LIMITED",
    );
  }
  if (reason === "ANALYTICS_FORBIDDEN" || sqlState === "42501") {
    return new AnalyticsRepoError("Permission denied.", "FORBIDDEN");
  }
  if (reason === "ANALYTICS_BUSINESS_NOT_FOUND" || sqlState === "P0002") {
    return new AnalyticsRepoError("Business not found.", "BUSINESS_NOT_FOUND");
  }
  if (reason === "ANALYTICS_INVALID" || sqlState === "22023" || sqlState === "23514") {
    return new AnalyticsRepoError("Invalid analytics event payload.", "ANALYTICS_INVALID");
  }

  console.error("record_analytics_event failed", {
    sqlState,
    reason: /^[A-Z_]+$/.test(reason) ? reason : "UNKNOWN",
  });
  return new AnalyticsRepoError("Unable to record analytics event.", "INTERNAL_ERROR");
}

/**
 * Maps a `place_order` database error to a typed repository error with a generic, client-safe
 * message. The raw database text is never forwarded to the caller or logged; the known RAISE
 * messages carry only ids and counts, but unexpected database errors could echo submitted values.
 */
function mapPlaceOrderError(error: { code?: string; message?: string }): OrderRepoError {
  const raw = error.message ?? "";
  const reason = raw.split(":")[0]?.trim() ?? "";
  const sqlState = error.code;

  const build = (message: string, code: string) => new OrderRepoError(message, code);
  if (reason === "SLOT_INVALID") {
    // "SLOT_INVALID: <reason>": only an allowlisted slot reason is mapped, never free text.
    const slotReason = /^SLOT_INVALID:\s*([a-z_]+)/.exec(raw)?.[1];
    if (slotReason && Object.hasOwn(SLOT_ERROR_REASONS, slotReason)) {
      const key = slotReason as SlotErrorReason;
      return build(SLOT_ERROR_MESSAGES[key], SLOT_ERROR_REASONS[key]);
    }
    return build("Please check your order details.", "INVALID_INPUT");
  }
  switch (reason) {
    case "INSUFFICIENT_STOCK":
    case "PRODUCT_NOT_AVAILABLE":
    case "PRODUCT_NOT_FOUND":
      return build("Some items in your order are no longer available.", "STOCK_ERROR");
    case "ORDERS_NOT_ACCEPTED":
      return build("This store is currently not accepting orders.", "STORE_CLOSED");
    case "SERVICE_TYPE_NOT_AVAILABLE":
      return build("This service type is currently not available.", "SERVICE_TYPE_DISABLED");
    case "INVALID_COLLECTION_POINT":
      return build(
        "The chosen collection point is no longer available.",
        "COLLECTION_POINT_INVALID",
      );
    case "COLLECTION_POINT_REQUIRED":
      return build("Please choose a collection point.", "COLLECTION_POINT_REQUIRED");
    case "INVALID_DELIVERY_METHOD":
      return build("Please choose a delivery method.", "INVALID_DELIVERY_METHOD");
    case "DELIVERY_POSTCODE_REQUIRED":
    case "DELIVERY_POSTCODE_NOT_ALLOWED":
      return build(
        "This address postcode is outside the delivery area.",
        "DELIVERY_POSTCODE_NOT_ALLOWED",
      );
    case "MINIMUM_ORDER_AMOUNT_NOT_MET":
      return build("The minimum order amount has not been reached.", "MINIMUM_ORDER_UNMET");
    case "MAX_LINE_QUANTITY_EXCEEDED":
      return build("Maximum quantity exceeded for an item in your order.", "ANTI_ABUSE_REJECTION");
    case "MAX_ORDER_QUANTITY_EXCEEDED":
    case "MAX_LINES_EXCEEDED":
      return build("Your order exceeds the maximum order size.", "ANTI_ABUSE_REJECTION");
    case "RATE_LIMITED":
      return build(
        "Too many order attempts. Please wait a few minutes before trying again.",
        "ANTI_ABUSE_REJECTION",
      );
  }
  switch (sqlState) {
    case "P0001":
    case "P0003":
      return build("Some items in your order are no longer available.", "STOCK_ERROR");
    case "P0004":
      return build("This store is currently not accepting orders.", "STORE_CLOSED");
    case "P0005":
      return build("The minimum order amount has not been reached.", "MINIMUM_ORDER_UNMET");
    case "P0006":
      return build(
        "Too many order attempts. Please wait a few minutes before trying again.",
        "ANTI_ABUSE_REJECTION",
      );
    case "42501":
      return build("Permission denied", "UNAUTHORIZED");
  }
  if (/^INVALID_[A-Z_]+$/.test(reason) || sqlState === "22023") {
    return build("Please check your order details.", "INVALID_INPUT");
  }

  // Log the SQLSTATE and the upper-case error prefix only: never the free-text message, which for
  // unexpected database errors (constraints, type errors) can echo submitted values.
  console.error("place_order failed", {
    sqlState,
    reason: /^[A-Z_]+$/.test(reason) ? reason : "UNKNOWN",
  });
  return build(PLACE_ORDER_GENERIC_MESSAGE, "INTERNAL_ERROR");
}

/** Fixed user-facing text per database reason prefix (allowlist); anything else gets a generic line. */
const ORDER_INVALID_INPUT_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_STATUS_TRANSITION: "This status change is not allowed.",
  INVALID_PAYMENT_STATE: "This payment change is not allowed for the order's current state.",
  INVALID_ORDER_ITEMS: "Please check the order items.",
  INVALID_ITEM_QUANTITY: "Item quantities must be whole numbers between 1 and 9999.",
};

/**
 * Maps the order-state functions' errors (cancel_order, transition_order_status, record_order_*,
 * mark_order_unpaid, replace_order_items) to OrderRepoError. Only the upper-case reason prefix and
 * SQLSTATE decide; free text from unexpected database errors is never surfaced.
 */
function mapOrderRpcError(error: { code?: string; message?: string }, fallback: string): Error {
  const msg = error.message || "";
  const reason = /^([A-Z_]+):/.exec(msg)?.[1] ?? "";
  if (reason === "OWNER_REQUIRED") return new OwnerRequiredError();
  switch (error.code) {
    case "P0002":
      return reason === "PRODUCT_NOT_FOUND"
        ? new OrderRepoError("Product not found", "PRODUCT_NOT_FOUND")
        : new OrderRepoError("Order not found", "ORDER_NOT_FOUND");
    case "P0001":
      return new OrderRepoError(
        "Some items are no longer available in the requested quantity.",
        "STOCK_ERROR",
      );
    case "P0007":
      // Fixed text only: the database message is never forwarded.
      return new OrderRepoError(
        "This order can no longer be changed, please reload.",
        "ORDER_STATE_CONFLICT",
      );
    case "22023":
      return new OrderRepoError(
        ORDER_INVALID_INPUT_MESSAGES[reason] ?? "Please check the order details.",
        "INVALID_INPUT",
      );
    case "42501":
      return new OrderRepoError("Permission denied", "UNAUTHORIZED");
    default:
      return new OrderRepoError(fallback, "INTERNAL_ERROR");
  }
}

/** Database role errors (`OWNER_REQUIRED`, `MANAGER_REQUIRED`, or RLS `42501`) become typed errors. */
function mapRoleError(error: { code?: string; message?: string }): unknown {
  if (error.message?.startsWith("OWNER_REQUIRED")) return new OwnerRequiredError();
  if (error.message?.startsWith("MANAGER_REQUIRED")) return new ManagerRequiredError();
  if (error.code === "42501" && error.message?.includes("row-level security policy")) {
    return new ManagerRequiredError();
  }
  return error;
}

/** Maps `erase_guest_contact_details` RPC failures without forwarding raw database text (#314). */
function mapGuestEraseRpcError(error: { code?: string; message?: string }): Error {
  const msg = error.message || "";
  const reason = /^([A-Z_]+)(?::|$)/.exec(msg)?.[1] ?? "";
  if (reason === "OWNER_REQUIRED" || error.code === "42501") {
    return new OwnerRequiredError();
  }
  if (error.code === "P0002" || reason === "GUEST_NOT_FOUND") {
    return new GuestRepoError("Customer not found.", "GUEST_NOT_FOUND");
  }
  if (error.code === "P0007" || reason === "GUEST_HAS_ACTIVE_ORDERS") {
    return new GuestRepoError(
      "Cannot erase contact details while the customer has an active order.",
      "GUEST_HAS_ACTIVE_ORDERS",
    );
  }
  return new GuestRepoError("Unable to erase customer contact details.", "INTERNAL_ERROR");
}

function mapMemberRow(
  row: Pick<Tables<"business_members">, "id" | "business_id" | "user_id" | "role" | "created_at"> &
    Partial<Pick<Tables<"business_members">, "display_name" | "avatar_path">>,
): BusinessMember {
  return businessMemberSchema.parse({
    id: row.id,
    businessId: row.business_id,
    userId: row.user_id,
    role: row.role,
    displayName: row.display_name ?? null,
    avatarPath: row.avatar_path ?? null,
    createdAt: toIsoUtc(row.created_at),
  });
}

const userMembershipQuerySchema = z.object({
  id: uuidSchema,
  business_id: uuidSchema,
  role: businessMemberRoleSchema,
  display_name: z.string().nullable().optional().default(null),
  avatar_path: z.string().nullable().optional().default(null),
  businesses: z
    .union([managerBusinessSummarySchema, z.array(managerBusinessSummarySchema).nonempty()])
    .nullable()
    .optional(),
});

export function createSupabaseRepositories(
  clientOrFactory?: SupabaseClientFactory,
  options?: SupabaseRepositoryOptions,
): Repositories {
  const getClient = async (): Promise<SupabaseClient<Database>> => {
    if (!clientOrFactory) {
      const { createClient } = await import("@/lib/supabase/server");
      return createClient();
    }
    if (typeof clientOrFactory === "function") {
      return clientOrFactory();
    }
    return clientOrFactory;
  };

  const products: ProductRepository = {
    async findById(businessId: string, id: string): Promise<Product | null> {
      const client = await getClient();
      const base = options?.publicOnly
        ? client.from("products").select(PUBLIC_PRODUCT_COLUMNS)
        : client.from("products").select();
      const { data, error } = await base.eq("business_id", businessId).eq("id", id).maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return options?.publicOnly
        ? mapPublicProductRow(data as Partial<Tables<"products">>)
        : mapProductRow(data as Tables<"products">);
    },

    async list(businessId: string, filter?: ProductFilter): Promise<Product[]> {
      const client = await getClient();
      const base = options?.publicOnly
        ? client.from("products").select(PUBLIC_PRODUCT_COLUMNS)
        : client.from("products").select();
      let query = base.eq("business_id", businessId);

      if (filter?.categoryId) {
        query = query.eq("category_id", filter.categoryId);
      }
      if (filter?.visibleOnly) {
        query = query.eq("visible", true);
      }

      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []) as unknown as Partial<Tables<"products">>[];
      return options?.publicOnly
        ? rows.map(mapPublicProductRow)
        : rows.map((row) => mapProductRow(row as Tables<"products">));
    },

    async create(businessId: string, input: CreateProductInput): Promise<Product> {
      const client = await getClient();
      const now = new Date().toISOString();
      const insertData: TablesInsert<"products"> = {
        id: input.id ?? crypto.randomUUID(),
        business_id: businessId,
        category_id: input.categoryId,
        name: input.name,
        description: input.description ?? null,
        price: input.price,
        unit_cost: input.unitCost ?? 0,
        stock: input.stock ?? 0,
        visible: input.visible ?? true,
        allergens: [...(input.allergens ?? [])],
        suggest_add_ons: input.suggestAddOns ?? true,
        image_url: input.imageUrl ?? null,
        created_at: now,
        updated_at: now,
      };

      const { data, error } = await client.from("products").insert(insertData).select().single();
      if (error) throw mapRoleError(error);
      return mapProductRow(data);
    },

    async update(businessId: string, id: string, input: UpdateProductInput): Promise<Product> {
      const client = await getClient();
      const updateData: TablesUpdate<"products"> = {};
      if (input.categoryId !== undefined) updateData.category_id = input.categoryId;
      if (input.name !== undefined) updateData.name = input.name;
      if (input.description !== undefined) updateData.description = input.description;
      if (input.price !== undefined) updateData.price = input.price;
      if (input.unitCost !== undefined) updateData.unit_cost = input.unitCost;
      if (input.stock !== undefined) updateData.stock = input.stock;
      if (input.visible !== undefined) updateData.visible = input.visible;
      if (input.allergens !== undefined) updateData.allergens = [...input.allergens];
      if (input.suggestAddOns !== undefined) updateData.suggest_add_ons = input.suggestAddOns;
      if (input.imageUrl !== undefined) updateData.image_url = input.imageUrl;

      const { data, error } = await client
        .from("products")
        .update(updateData)
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) throw mapRoleError(error);
      if (!data) throw new Error(`Product ${id} not found`);
      return mapProductRow(data);
    },

    async softDelete(businessId: string, id: string): Promise<Product> {
      return products.update(businessId, id, { visible: false });
    },
  };

  const categories: CategoryRepository = {
    async findById(businessId: string, id: string): Promise<ProductCategory | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("product_categories")
        .select()
        .eq("business_id", businessId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapCategoryRow(data);
    },

    async list(businessId: string): Promise<ProductCategory[]> {
      const client = await getClient();
      const { data, error } = await client
        .from("product_categories")
        .select()
        .eq("business_id", businessId)
        .order("sort_order", { ascending: true });

      if (error) throw error;
      return (data ?? []).map(mapCategoryRow);
    },

    async create(businessId: string, input: CreateCategoryInput): Promise<ProductCategory> {
      const client = await getClient();
      const now = new Date().toISOString();
      const insertData: TablesInsert<"product_categories"> = {
        id: input.id ?? crypto.randomUUID(),
        business_id: businessId,
        name: input.name,
        sort_order: input.sortOrder ?? 0,
        role: input.role ?? "regular",
        created_at: now,
      };

      const { data, error } = await client
        .from("product_categories")
        .insert(insertData)
        .select()
        .single();
      if (error) throw mapRoleError(error);
      return mapCategoryRow(data);
    },

    async update(
      businessId: string,
      id: string,
      input: UpdateCategoryInput,
    ): Promise<ProductCategory> {
      const client = await getClient();
      const updateData: TablesUpdate<"product_categories"> = {};
      if (input.name !== undefined) updateData.name = input.name;
      if (input.sortOrder !== undefined) updateData.sort_order = input.sortOrder;
      if (input.role !== undefined) updateData.role = input.role;

      const { data, error } = await client
        .from("product_categories")
        .update(updateData)
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) throw mapRoleError(error);
      if (!data) {
        if (await categories.findById(businessId, id)) throw new ManagerRequiredError();
        throw new Error(`Category ${id} not found`);
      }
      return mapCategoryRow(data);
    },

    async delete(businessId: string, id: string): Promise<void> {
      const client = await getClient();
      const { data, error } = await client
        .from("product_categories")
        .delete()
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) throw mapRoleError(error);
      if (!data) {
        if (await categories.findById(businessId, id)) throw new ManagerRequiredError();
        throw new Error(`Category ${id} not found`);
      }
    },
  };

  const collectionPoints: CollectionPointRepository = {
    async listByBusiness(businessId: string, options): Promise<CollectionPoint[]> {
      const client = await getClient();
      let query = client.from("collection_points").select().eq("business_id", businessId);
      if (options?.activeOnly) query = query.eq("is_active", true);
      const { data, error } = await query
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []).map(mapCollectionPointRow);
    },

    async create(businessId: string, input: CreateCollectionPointInput): Promise<CollectionPoint> {
      const client = await getClient();
      let sortOrder = input.sortOrder;
      if (sortOrder === undefined) {
        const { data: last, error: lastError } = await client
          .from("collection_points")
          .select("sort_order")
          .eq("business_id", businessId)
          .order("sort_order", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (lastError) throw lastError;
        sortOrder = last ? last.sort_order + 1 : 0;
      }
      const insertData: TablesInsert<"collection_points"> = {
        id: input.id ?? crypto.randomUUID(),
        business_id: businessId,
        name: input.name,
        description: input.description ?? null,
        address: input.address,
        postcode: input.postcode,
        fee_cents: input.feeCents ?? 0,
        weekly_hours: (input.weeklyHours ?? null) as Json | null,
        is_active: input.isActive ?? true,
        sort_order: sortOrder,
      };
      const { data, error } = await client
        .from("collection_points")
        .insert(insertData)
        .select()
        .single();
      if (error) {
        const mapped = mapCollectionPointError(error);
        throw mapped instanceof ActionError ? mapped : mapRoleError(error);
      }
      return mapCollectionPointRow(data);
    },

    async update(businessId, id, input): Promise<CollectionPoint> {
      const client = await getClient();
      const updateData: TablesUpdate<"collection_points"> = {};
      if (input.name !== undefined) updateData.name = input.name;
      if (input.description !== undefined) updateData.description = input.description;
      if (input.address !== undefined) updateData.address = input.address;
      if (input.postcode !== undefined) updateData.postcode = input.postcode;
      if (input.feeCents !== undefined) updateData.fee_cents = input.feeCents;
      if (input.weeklyHours !== undefined)
        updateData.weekly_hours = (input.weeklyHours ?? null) as Json | null;
      if (input.isActive !== undefined) updateData.is_active = input.isActive;
      if (input.sortOrder !== undefined) updateData.sort_order = input.sortOrder;

      const { data, error } = await client
        .from("collection_points")
        .update(updateData)
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();
      if (error) {
        const mapped = mapCollectionPointError(error);
        throw mapped instanceof ActionError ? mapped : mapRoleError(error);
      }
      if (!data) {
        const { data: existing } = await client
          .from("collection_points")
          .select("id")
          .eq("business_id", businessId)
          .eq("id", id)
          .maybeSingle();
        if (existing) throw new ManagerRequiredError();
        throw new Error(`Collection point ${id} not found`);
      }
      return mapCollectionPointRow(data);
    },

    async delete(businessId: string, id: string): Promise<void> {
      const client = await getClient();
      const { data, error } = await client
        .from("collection_points")
        .delete()
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();
      if (error) {
        const mapped = mapCollectionPointError(error);
        throw mapped instanceof ActionError ? mapped : mapRoleError(error);
      }
      if (!data) {
        const { data: existing } = await client
          .from("collection_points")
          .select("id")
          .eq("business_id", businessId)
          .eq("id", id)
          .maybeSingle();
        if (existing) throw new ManagerRequiredError();
        throw new Error(`Collection point ${id} not found`);
      }
    },

    async reorder(businessId: string, ids: readonly string[]): Promise<CollectionPoint[]> {
      if (ids.length > MAX_COLLECTION_POINTS) throw new Error("Too many collection points");
      const client = await getClient();
      // One atomic statement; the function requires `ids` to be the business's full set.
      const { error } = await client.rpc("reorder_collection_points", {
        p_business_id: businessId,
        p_ids: [...ids],
      });
      if (error) {
        const mapped = mapCollectionPointError(error);
        throw mapped instanceof ActionError ? mapped : mapRoleError(error);
      }
      return collectionPoints.listByBusiness(businessId);
    },
  };

  const orders: OrderRepository = {
    async sumQuantitiesByProduct(
      businessId: string,
      filter: ProductQuantityFilter,
    ): Promise<{ productId: string; quantity: number; lastOrderedAt: string }[]> {
      const client = await getClient();

      if (options?.publicOnly) {
        // Anonymous visitors cannot read `orders`; the SECURITY DEFINER function returns only
        // per-product aggregates for visible, in-stock products.
        const { data, error } = await client.rpc("storefront_featured_products", {
          p_business_id: businessId,
          p_from: filter.fromDate,
          p_to: filter.toDate,
        });
        if (error) throw error;
        return (data ?? []).map((row) => ({
          productId: row.product_id,
          quantity: Number(row.quantity),
          lastOrderedAt: toIsoUtc(row.last_ordered_at),
        }));
      }

      const { data, error } = await client
        .from("orders")
        .select("*, order_items(*)")
        .eq("business_id", businessId)
        .neq("status", "CANCELLED")
        .neq("paid", "refunded")
        .gte("created_at", filter.fromDate)
        .lte("created_at", filter.toDate);

      if (error) throw error;
      const mappedOrders = (data ?? []).map((row) => mapOrderRow(row as OrderRowWithItems));
      return sumOrderProductQuantities(mappedOrders, filter);
    },

    async findById(businessId: string, id: string): Promise<Order | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("orders")
        .select("*, order_items(*)")
        .eq("business_id", businessId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapOrderRow(data as OrderRowWithItems);
    },

    async findByTrackingToken(trackingToken: string): Promise<PublicOrder | null> {
      const client = await getClient();
      const { data, error } = await client.rpc("get_order_by_tracking_token", {
        p_tracking_token: trackingToken,
      });

      if (error) throw error;
      if (!data) return null;

      const raw = data as {
        order?: Record<string, unknown>;
        items?: Array<Record<string, unknown>>;
      };
      if (!raw.order || Object.keys(raw.order).length === 0) return null;

      const order = raw.order as Record<string, unknown>;
      const items = Array.isArray(raw.items) ? raw.items : [];
      const serviceType = order.service_type ?? order.serviceType;
      const deliveryMethod = order.delivery_method ?? order.deliveryMethod ?? null;

      return publicOrderSchema.parse({
        businessId: order.business_id ?? order.businessId,
        orderNumber: order.order_number ?? order.orderNumber,
        serviceType,
        deliveryMethod,
        status: order.status,
        paid: order.paid,
        paymentPreference: order.payment_preference ?? order.paymentPreference ?? "on_handover",
        requestedDate: order.requested_date ?? order.requestedDate,
        requestedTime: order.requested_time
          ? String(order.requested_time).slice(0, 5)
          : order.requestedTime
            ? String(order.requestedTime).slice(0, 5)
            : null,
        totalAmount: order.total_amount ?? order.totalAmount,
        cancellationReason: order.cancellation_reason ?? order.cancellationReason ?? null,
        deliveryAddress: publicDeliveryAddress(
          serviceType,
          order.delivery_address ?? order.deliveryAddress,
        ),
        deliveryPostcode:
          serviceType === "delivery" && deliveryMethod === "standard"
            ? (order.delivery_postcode ?? order.deliveryPostcode ?? null)
            : null,
        createdAt: toIsoUtc(order.created_at ?? order.createdAt),
        collectionPoint: publicCollectionPoint(
          serviceType,
          deliveryMethod,
          order.collection_point_name ?? order.collectionPointName,
          order.collection_point_address ?? order.collectionPointAddress,
        ),
        items: items.map((it) => ({
          productName: it.product_name ?? it.productName,
          quantity: it.quantity,
          unitPrice: it.unit_price ?? it.unitPrice,
          totalPrice: it.total_price ?? it.totalPrice,
        })),
      });
    },

    async place(businessId: string, input: PlaceOrderRepoInput): Promise<PlacedOrderSummary> {
      let normalizedPhone: string;
      try {
        normalizedPhone = normalizePhoneNumber(input.guestPhone);
      } catch {
        normalizedPhone = input.guestPhone.trim();
      }

      const client = await getClient();
      const rpcItems = input.items.map((it) => ({
        product_id: it.productId,
        quantity: it.quantity,
      }));

      const { data, error } = await client.rpc("place_order_with_postcode", {
        p_business_id: businessId,
        p_guest_name: normalizeGuestName(input.guestName),
        p_guest_phone: normalizedPhone,
        p_service_type: input.serviceType,
        p_channel: input.channel,
        p_requested_date: input.requestedDate,
        p_items: rpcItems as unknown as Json,
        p_requested_time: input.requestedTime ?? undefined,
        p_payment_preference: input.paymentPreference ?? "on_handover",
        p_delivery_address: input.deliveryAddress ?? undefined,
        p_notes: input.notes ?? undefined,
        p_update_guest_name: input.allowRename ?? false,
        p_idempotency_key: input.idempotencyKey,
        p_is_asap: input.isAsap ?? false,
        p_collection_point_id: input.collectionPointId ?? undefined,
        p_delivery_method: input.deliveryMethod ?? undefined,
        p_delivery_postcode: input.deliveryPostcode ?? undefined,
      });

      if (error) {
        throw mapPlaceOrderError(error);
      }

      const res = data as {
        order_id: string;
        order_number: number;
        tracking_token: string;
        submitted_name?: string | null;
        total_amount: number;
        replayed?: boolean;
      };

      return placedOrderSummarySchema.parse({
        replayed: res.replayed ?? false,
        orderId: res.order_id,
        orderNumber: res.order_number,
        trackingToken: res.tracking_token,
        submittedName: res.submitted_name ?? null,
        totalAmount: res.total_amount,
      });
    },

    async cancel(
      businessId: string,
      orderId: string,
      reason?: string | null,
    ): Promise<CancelOrderResult> {
      const client = await getClient();
      const { data, error } = await client.rpc("cancel_order", {
        p_business_id: businessId,
        p_order_id: orderId,
        p_cancellation_reason: reason ?? undefined,
      });

      if (error) {
        throw mapOrderRpcError(error, "Failed to cancel order");
      }

      const res = data as {
        order_id: string;
        status: OrderStatus;
        cancellation_reason?: string | null;
      };

      return cancelOrderResultSchema.parse({
        orderId: res.order_id,
        status: res.status,
        cancellationReason: res.cancellation_reason ?? null,
      });
    },

    async findTrackingTokenByTicketAndPhone(
      businessId: string,
      orderNumber: number,
      phone: string,
    ): Promise<string | null> {
      let normalizedPhone: string;
      try {
        normalizedPhone = normalizePhoneNumber(phone);
      } catch {
        return null;
      }

      const client = await getClient();
      const { data, error } = await client.rpc("storefront_order_tracking_token", {
        p_business_id: businessId,
        p_order_number: orderNumber,
        p_phone: normalizedPhone,
      });

      if (error) {
        // The database refuses after too many failed lookups for a phone (P0006 / RATE_LIMITED).
        if (error.code === "P0006" || error.message?.startsWith("RATE_LIMITED")) {
          throw new OrderRepoError("Too many attempts. Please try again later.", "RATE_LIMITED");
        }
        throw error;
      }
      return (data as string | null) ?? null;
    },

    async list(businessId: string, filter?: OrderFilter): Promise<Order[]> {
      const client = await getClient();
      let query = client.from("orders").select("*, order_items(*)").eq("business_id", businessId);

      if (filter?.status) {
        query = query.eq("status", filter.status);
      }
      if (filter?.guestId) {
        query = query.eq("guest_id", filter.guestId);
      }
      if (filter?.fromDate) {
        query = query.gte("requested_date", filter.fromDate);
      }
      if (filter?.toDate) {
        query = query.lte("requested_date", filter.toDate);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []).map((row) => mapOrderRow(row as OrderRowWithItems));
    },

    async transition(
      businessId: string,
      orderId: string,
      input: OrderStatusTransitionInput,
    ): Promise<Order> {
      const client = await getClient();
      const { error } = await client.rpc("transition_order_status", {
        p_business_id: businessId,
        p_order_id: orderId,
        p_expected_status: input.expectedStatus,
        p_new_status: input.nextStatus,
        p_reason: input.reason ?? undefined,
      });
      if (error) throw mapOrderRpcError(error, "Failed to update order status");
      return refetchOrder(businessId, orderId);
    },

    async recordPayment(
      businessId: string,
      orderId: string,
      input: OrderPaymentInput,
    ): Promise<Order> {
      const client = await getClient();
      const { error } = await client.rpc("record_order_payment", {
        p_business_id: businessId,
        p_order_id: orderId,
        p_payment_method: input.paymentMethod,
        p_and_complete: input.markCompleted ?? false,
      });
      if (error) throw mapOrderRpcError(error, "Failed to record payment");
      return refetchOrder(businessId, orderId);
    },

    async markUnpaid(businessId: string, orderId: string): Promise<Order> {
      const client = await getClient();
      const { error } = await client.rpc("mark_order_unpaid", {
        p_business_id: businessId,
        p_order_id: orderId,
      });
      if (error) throw mapOrderRpcError(error, "Failed to mark order as unpaid");
      return refetchOrder(businessId, orderId);
    },

    async recordRefund(
      businessId: string,
      orderId: string,
      reason?: string | null,
    ): Promise<Order> {
      const client = await getClient();
      const { error } = await client.rpc("record_order_refund", {
        p_business_id: businessId,
        p_order_id: orderId,
        p_reason: reason ?? undefined,
      });
      if (error?.code === "42501") throw new OwnerRequiredError();
      if (error) throw mapOrderRpcError(error, "Failed to record refund");
      return refetchOrder(businessId, orderId);
    },

    async replaceItems(
      businessId: string,
      orderId: string,
      items: readonly ReplaceOrderItemInput[],
    ): Promise<Order> {
      const client = await getClient();
      // Only product and quantity cross the wire: names and prices are read server-side.
      const { error } = await client.rpc("replace_order_items", {
        p_business_id: businessId,
        p_order_id: orderId,
        p_items: items.map((it) => ({
          product_id: it.productId,
          quantity: it.quantity,
        })) as unknown as Json,
      });
      if (error) throw mapOrderRpcError(error, "Failed to update order items");
      return refetchOrder(businessId, orderId);
    },
  };

  const refetchOrder = async (businessId: string, orderId: string): Promise<Order> => {
    const fetched = await orders.findById(businessId, orderId);
    if (!fetched) throw new OrderRepoError("Order not found", "ORDER_NOT_FOUND");
    return fetched;
  };

  const guests: GuestRepository = {
    async findById(businessId: string, id: string): Promise<Guest | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("guests")
        .select()
        .eq("business_id", businessId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapGuestRow(data);
    },

    async findByPhone(businessId: string, phone: string): Promise<Guest | null> {
      let normalizedPhone: string;
      try {
        normalizedPhone = normalizePhoneNumber(phone);
      } catch {
        return null;
      }

      const client = await getClient();
      const { data, error } = await client
        .from("guests")
        .select()
        .eq("business_id", businessId)
        .eq("phone", normalizedPhone)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapGuestRow(data);
    },

    async list(businessId: string): Promise<Guest[]> {
      const client = await getClient();
      const { data, error } = await client.from("guests").select().eq("business_id", businessId);

      if (error) throw error;
      return (data ?? []).map(mapGuestRow);
    },

    async create(businessId: string, input: CreateGuestInput): Promise<Guest> {
      const client = await getClient();
      let phone: string | null = null;
      if (input.phone) {
        phone = normalizePhoneNumber(input.phone);
        const existing = await guests.findByPhone(businessId, phone);
        if (existing) {
          throw new Error("A guest with this phone number already exists");
        }
      }

      const now = new Date().toISOString();
      const insertData: TablesInsert<"guests"> = {
        id: input.id ?? crypto.randomUUID(),
        business_id: businessId,
        name: normalizeGuestName(input.name),
        phone,
        email: input.email ?? null,
        address: input.address ?? null,
        notes: input.notes ?? null,
        created_at: now,
      };

      const { data, error } = await client.from("guests").insert(insertData).select().single();
      if (error) {
        if (
          error.code === "23505" ||
          error.message?.includes("unique") ||
          error.message?.includes("already exists")
        ) {
          throw new Error("A guest with this phone number already exists");
        }
        throw error;
      }
      return mapGuestRow(data);
    },

    async update(businessId: string, id: string, input: UpdateGuestInput): Promise<Guest> {
      const existing = await guests.findById(businessId, id);
      if (!existing) {
        throw new Error(`Guest ${id} not found`);
      }
      if (existing.erasedAt) {
        throw new GuestRepoError(
          "Contact details of an erased customer cannot be modified.",
          "GUEST_ERASED",
        );
      }

      let phone = existing.phone;
      if (input.phone !== undefined) {
        phone = input.phone ? normalizePhoneNumber(input.phone) : null;
        if (phone && phone !== existing.phone) {
          const duplicate = await guests.findByPhone(businessId, phone);
          if (duplicate && duplicate.id !== id) {
            throw new Error("A guest with this phone number already exists");
          }
        }
      }

      const name = input.name !== undefined ? normalizeGuestName(input.name) : existing.name;
      const updateData: TablesUpdate<"guests"> = {
        name,
        phone,
      };
      if (input.email !== undefined) updateData.email = input.email ?? null;
      if (input.address !== undefined) updateData.address = input.address ?? null;
      if (input.notes !== undefined) updateData.notes = input.notes ?? null;

      const client = await getClient();
      const { data, error } = await client
        .from("guests")
        .update(updateData)
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) {
        if (error.message?.startsWith("GUEST_ERASED")) {
          throw new GuestRepoError(
            "Contact details of an erased customer cannot be modified.",
            "GUEST_ERASED",
          );
        }
        if (
          error.code === "23505" ||
          error.message?.includes("unique") ||
          error.message?.includes("already exists")
        ) {
          throw new Error("A guest with this phone number already exists");
        }
        throw error;
      }
      if (!data) {
        throw new Error(`Guest ${id} not found`);
      }
      return mapGuestRow(data);
    },

    async eraseContactDetails(businessId: string, guestId: string): Promise<string> {
      const client = await getClient();
      const { data, error } = await client.rpc("erase_guest_contact_details", {
        p_business_id: businessId,
        p_guest_id: guestId,
      });

      if (error) throw mapGuestEraseRpcError(error);
      if (typeof data !== "string") {
        throw new GuestRepoError("Unable to erase customer contact details.", "INTERNAL_ERROR");
      }
      return isoDateTimeSchema.parse(toIsoUtc(data));
    },
  };

  const expenses: ExpenseRepository = {
    async findById(businessId: string, id: string): Promise<Expense | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("expenses")
        .select()
        .eq("business_id", businessId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapExpenseRow(data);
    },

    async list(businessId: string, filter?: ExpenseFilter): Promise<Expense[]> {
      const client = await getClient();
      let query = client.from("expenses").select().eq("business_id", businessId);

      if (filter?.tag) {
        query = query.contains("tags", [filter.tag]);
      }
      if (filter?.fromDate) {
        query = query.gte("date", filter.fromDate);
      }
      if (filter?.toDate) {
        query = query.lte("date", filter.toDate);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []).map(mapExpenseRow);
    },

    async create(businessId: string, input: CreateExpenseInput): Promise<Expense> {
      const client = await getClient();
      const now = new Date().toISOString();
      const insertData: TablesInsert<"expenses"> = {
        id: input.id ?? crypto.randomUUID(),
        business_id: businessId,
        amount: input.amount,
        date: input.date,
        description: input.description,
        tags: input.tags ? [...input.tags] : [],
        created_at: now,
      };

      const { data, error } = await client.from("expenses").insert(insertData).select().single();
      if (error) throw mapRoleError(error);
      return mapExpenseRow(data);
    },

    async update(businessId: string, id: string, input: UpdateExpenseInput): Promise<Expense> {
      const client = await getClient();
      const updateData: TablesUpdate<"expenses"> = {};
      if (input.amount !== undefined) updateData.amount = input.amount;
      if (input.date !== undefined) updateData.date = input.date;
      if (input.description !== undefined) updateData.description = input.description;
      if (input.tags !== undefined) updateData.tags = [...input.tags];

      const { data, error } = await client
        .from("expenses")
        .update(updateData)
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error(`Expense ${id} not found`);
      return mapExpenseRow(data);
    },

    async delete(businessId: string, id: string): Promise<void> {
      const client = await getClient();
      const { data, error } = await client
        .from("expenses")
        .delete()
        .eq("business_id", businessId)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        // RLS hides the row from a delete by a non-owner: tell "not allowed" from "not there".
        if (await expenses.findById(businessId, id)) throw new OwnerRequiredError();
        throw new Error(`Expense ${id} not found`);
      }
    },
  };

  const business: BusinessRepository = {
    async findById(id: string): Promise<Business | null> {
      const client = await getClient();
      const { data, error } = await client.from("businesses").select().eq("id", id).maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapBusinessRow(data);
    },

    async findBySlug(slug: string): Promise<Business | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("businesses")
        .select()
        .eq("slug", slug)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapBusinessRow(data);
    },

    async create(input: CreateBusinessInput): Promise<Business> {
      const client = await getClient();
      const businessId = input.id ?? crypto.randomUUID();
      const now = new Date().toISOString();

      const insertData: TablesInsert<"businesses"> = {
        id: businessId,
        name: input.name,
        slug: input.slug,
        currency: input.currency ?? "EUR",
        description: input.description ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        whatsapp_number: input.whatsappNumber ?? null,
        instagram_url: input.instagramUrl ?? null,
        facebook_url: input.facebookUrl ?? null,
        tiktok_url: input.tiktokUrl ?? null,
        address: input.address ?? null,
        registration_number: input.registrationNumber?.trim() || null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        logo_url: input.logoUrl ?? null,
        banner_url: input.bannerUrl ?? null,
        created_at: now,
        updated_at: now,
      };

      const { data, error } = await client.from("businesses").insert(insertData).select().single();
      if (error) throw error;

      const { error: settingsError } = await client.from("business_settings").insert({
        business_id: businessId,
      });
      if (settingsError) throw settingsError;

      return mapBusinessRow(data);
    },

    async update(id: string, input: UpdateBusinessInput): Promise<Business> {
      const client = await getClient();
      const updateData: TablesUpdate<"businesses"> = {};
      if (input.name !== undefined) updateData.name = input.name;
      if (input.slug !== undefined) updateData.slug = input.slug;
      if (input.currency !== undefined) updateData.currency = input.currency;
      if (input.description !== undefined) updateData.description = input.description;
      if (input.phone !== undefined) updateData.phone = input.phone;
      if (input.email !== undefined) updateData.email = input.email;
      if (input.whatsappNumber !== undefined) updateData.whatsapp_number = input.whatsappNumber;
      if (input.instagramUrl !== undefined) updateData.instagram_url = input.instagramUrl;
      if (input.facebookUrl !== undefined) updateData.facebook_url = input.facebookUrl;
      if (input.tiktokUrl !== undefined) updateData.tiktok_url = input.tiktokUrl;
      if (input.address !== undefined) updateData.address = input.address;
      if (input.registrationNumber !== undefined)
        updateData.registration_number = input.registrationNumber.trim() || null;
      if (input.latitude !== undefined) updateData.latitude = input.latitude;
      if (input.longitude !== undefined) updateData.longitude = input.longitude;
      if (input.logoUrl !== undefined) updateData.logo_url = input.logoUrl;
      if (input.bannerUrl !== undefined) updateData.banner_url = input.bannerUrl;

      const { data, error } = await client
        .from("businesses")
        .update(updateData)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) throw mapRoleError(error);
      if (!data) {
        if (await business.findById(id)) throw new ManagerRequiredError();
        throw new Error(`Business ${id} not found`);
      }
      return mapBusinessRow(data);
    },

    async getSettings(businessId: string): Promise<BusinessSettings | null> {
      const client = await getClient();
      const query = options?.publicOnly
        ? client.from("business_settings").select(PUBLIC_BUSINESS_SETTINGS_COLUMNS)
        : client.from("business_settings").select();

      const { data, error } = await query.eq("business_id", businessId).maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapSettingsRow(data as Partial<Tables<"business_settings">>);
    },

    async updateSettings(
      businessId: string,
      input: UpdateSettingsInput,
    ): Promise<BusinessSettings> {
      const client = await getClient();
      const updateData: TablesUpdate<"business_settings"> = {};
      if (input.currency !== undefined) updateData.currency = input.currency;
      if (input.dateFormat !== undefined) updateData.date_format = input.dateFormat;
      if (input.lowStockThreshold !== undefined)
        updateData.low_stock_threshold = input.lowStockThreshold;
      if (input.taxPercentage !== undefined) updateData.tax_percentage = input.taxPercentage;
      if (input.notifications !== undefined) updateData.notifications = input.notifications;
      if (input.acceptingOrders !== undefined) updateData.accepting_orders = input.acceptingOrders;
      if (input.serviceTypes !== undefined) updateData.service_types = input.serviceTypes as Json;
      if (input.openingHours !== undefined) updateData.opening_hours = input.openingHours;
      if (input.weeklyHours !== undefined)
        updateData.weekly_hours = (input.weeklyHours ?? null) as Json | null;
      if (input.hoursExceptions !== undefined)
        updateData.hours_exceptions = input.hoursExceptions as Json;
      if (input.orderTimingAsap !== undefined) updateData.order_timing_asap = input.orderTimingAsap;
      if (input.orderTimingScheduled !== undefined)
        updateData.order_timing_scheduled = input.orderTimingScheduled;
      if (input.orderTimingTimeOptional !== undefined)
        updateData.order_timing_time_optional = input.orderTimingTimeOptional;
      if (input.deliveryFee !== undefined) updateData.delivery_fee = input.deliveryFee;
      if (input.collectionPointFeeOverrideEnabled !== undefined)
        updateData.collection_point_fee_override_enabled = input.collectionPointFeeOverrideEnabled;
      if (input.collectionPointFeeOverrideCents !== undefined)
        updateData.collection_point_fee_override_cents = input.collectionPointFeeOverrideCents;
      if (input.minOrderAmount !== undefined) updateData.min_order_amount = input.minOrderAmount;
      if (input.deliveryPostcodeAllowlist !== undefined)
        updateData.delivery_postcode_allowlist = input.deliveryPostcodeAllowlist;
      if (input.leadTimeValue !== undefined) updateData.lead_time_value = input.leadTimeValue;
      if (input.leadTimeUnit !== undefined) updateData.lead_time_unit = input.leadTimeUnit;
      if (input.timezone !== undefined) updateData.timezone = input.timezone;
      if (input.revolutRevtag !== undefined) updateData.revolut_revtag = input.revolutRevtag;
      if (input.weroIdentifier !== undefined) updateData.wero_identifier = input.weroIdentifier;
      if (input.paymentMethods !== undefined)
        updateData.payment_methods = input.paymentMethods as Json;
      if (input.paymentInstructionsEn !== undefined)
        updateData.payment_instructions_en = input.paymentInstructionsEn;
      if (input.paymentInstructionsFr !== undefined)
        updateData.payment_instructions_fr = input.paymentInstructionsFr;
      if (input.inAppAlerts !== undefined) updateData.in_app_alerts = input.inAppAlerts;
      if (input.soundAlerts !== undefined) updateData.sound_alerts = input.soundAlerts;

      const { data, error } = await client
        .from("business_settings")
        .update(updateData)
        .eq("business_id", businessId)
        .select()
        .maybeSingle();

      if (error) {
        const pickupError = mapCollectionPointError(error);
        throw pickupError instanceof ActionError ? pickupError : mapRoleError(error);
      }
      if (!data) {
        if (await business.getSettings(businessId)) throw new ManagerRequiredError();
        throw new Error(`Settings for business ${businessId} not found`);
      }
      return mapSettingsRow(data);
    },

    async getManagerOnboarding(businessId: string, userId: string) {
      const client = await getClient();
      const { data, error } = await client
        .from("business_members")
        .select("preferred_locale, tour_status")
        .eq("business_id", businessId)
        .eq("user_id", userId)
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error(`Membership for business ${businessId} not found`);
      return managerOnboardingSchema.parse({
        preferredLocale: data.preferred_locale,
        tourStatus: data.tour_status,
      });
    },

    async updateManagerOnboarding(businessId: string, userId: string, patch) {
      // The database RPC is intentionally bound to auth.uid(); userId is retained in the
      // repository contract so mock and application callers address the same membership.
      void userId;
      const client = await getClient();
      const { data, error } = await client.rpc("update_my_onboarding", {
        p_business_id: businessId,
        ...(patch.preferredLocale !== undefined
          ? { p_preferred_locale: patch.preferredLocale }
          : {}),
        ...(patch.tourStatus !== undefined ? { p_tour_status: patch.tourStatus } : {}),
      });

      if (error) throw error;
      const [row] = data ?? [];
      if (!row) throw new Error(`Membership for business ${businessId} not found`);
      return managerOnboardingSchema.parse({
        preferredLocale: row.preferred_locale,
        tourStatus: row.tour_status,
      });
    },
  };

  const members: MemberRepository = {
    async list(businessId: string): Promise<BusinessMember[]> {
      const client = await getClient();
      const { data, error } = await client
        .from("business_members")
        .select()
        .eq("business_id", businessId);

      if (error) throw error;
      return (data ?? []).map(mapMemberRow);
    },

    async findById(businessId: string, id: string): Promise<BusinessMember | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("business_members")
        .select()
        .eq("business_id", businessId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapMemberRow(data);
    },

    async findByUserId(businessId: string, userId: string): Promise<BusinessMember | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("business_members")
        .select()
        .eq("business_id", businessId)
        .eq("user_id", userId)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapMemberRow(data);
    },

    async findMembershipForUser(userId: string): Promise<UserMembershipSummary | null> {
      const client = await getClient();
      // Single-business-per-user assumption: FoodBiz currently models exactly one active business per manager.
      // If a user has multiple memberships, deterministic ordering (created_at asc, id asc, limit 1) ensures
      // the earliest created membership is returned.
      const { data, error } = await client
        .from("business_members")
        .select(
          "id, business_id, role, display_name, avatar_path, created_at, businesses(id, name, slug, currency)",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;

      const parsed = userMembershipQuerySchema.parse(data);

      let businessSummary = Array.isArray(parsed.businesses)
        ? parsed.businesses[0]
        : (parsed.businesses ?? null);

      if (!businessSummary) {
        const { data: directBusiness, error: bizError } = await client
          .from("businesses")
          .select("id, name, slug, currency")
          .eq("id", parsed.business_id)
          .maybeSingle();

        if (bizError) throw bizError;
        if (!directBusiness) return null;
        businessSummary = managerBusinessSummarySchema.parse(directBusiness);
      }

      return {
        member: {
          id: parsed.id,
          businessId: parsed.business_id,
          role: parsed.role,
          displayName: parsed.display_name ?? null,
          avatarPath: parsed.avatar_path ?? null,
        },
        business: {
          id: businessSummary.id,
          name: businessSummary.name,
          slug: businessSummary.slug,
          currency: businessSummary.currency,
        },
      };
    },

    async add(businessId: string, input: CreateMemberInput): Promise<BusinessMember> {
      const client = await getClient();
      const now = new Date().toISOString();
      const insertData: TablesInsert<"business_members"> = {
        id: input.id ?? crypto.randomUUID(),
        business_id: businessId,
        user_id: input.userId,
        role: input.role,
        created_at: now,
      };

      const { data, error } = await client
        .from("business_members")
        .insert(insertData)
        .select()
        .single();

      if (error) throw error;
      return mapMemberRow(data);
    },

    async updateRole(
      businessId: string,
      id: string,
      role: BusinessMemberRole,
    ): Promise<BusinessMember> {
      if (!uuidSchema.safeParse(businessId).success || !uuidSchema.safeParse(id).success) {
        throw new MemberRepoError("Please check the team member details.", "MEMBER_INVALID");
      }
      const client = await getClient();
      const { data, error } = await client.rpc("update_business_member_role", {
        p_business_id: businessId,
        p_member_id: id,
        p_role: role,
      });

      if (error) throw mapMemberRpcError(error);
      const [row] = data ?? [];
      if (!row) throw new MemberRepoError("Team member not found.", "MEMBER_NOT_FOUND");
      return mapMemberRow(row);
    },

    async updateMyProfile(
      businessId: string,
      userId: string,
      input: UpdateMyProfileInput,
    ): Promise<UpdateMyProfileResult> {
      const setDisplayName = input.displayName !== undefined;
      const setAvatar = input.avatarPath !== undefined;
      if (!setDisplayName && !setAvatar) {
        throw new Error("PROFILE_UPDATE_REQUIRED");
      }
      const nextDisplayName = setDisplayName
        ? managerDisplayNameSchema.nullable().parse(input.displayName)
        : null;
      if (
        setAvatar &&
        input.avatarPath !== null &&
        !isOwnManagerAvatarPath(input.avatarPath, userId)
      ) {
        throw new Error("INVALID_AVATAR_PATH");
      }
      // The database RPC binds strictly to auth.uid() under a FOR UPDATE row lock; userId keeps
      // the mock adapter aligned and validates folder ownership before the RPC call.
      const client = await getClient();
      const { data, error } = await client.rpc("update_my_profile", {
        p_business_id: businessId,
        p_set_display_name: setDisplayName,
        ...(setDisplayName && nextDisplayName !== null ? { p_display_name: nextDisplayName } : {}),
        p_set_avatar: setAvatar,
        ...(setAvatar && input.avatarPath !== null ? { p_avatar_path: input.avatarPath } : {}),
      });

      if (error) throw error;
      const [row] = data ?? [];
      if (!row) throw new Error("BUSINESS_MEMBERSHIP_NOT_FOUND");
      return {
        member: mapMemberRow(row),
        previousAvatarPath: row.previous_avatar_path ?? null,
      };
    },

    async removeByUserId(businessId: string, memberUserId: string): Promise<void> {
      if (
        !uuidSchema.safeParse(businessId).success ||
        !uuidSchema.safeParse(memberUserId).success
      ) {
        throw new MemberRepoError("Please check the team member details.", "MEMBER_INVALID");
      }
      const client = await getClient();
      const { error } = await client.rpc("remove_business_member", {
        p_member_user_id: memberUserId,
      });

      if (error) throw mapMemberRpcError(error);
    },

    async remove(businessId: string, id: string): Promise<void> {
      if (!uuidSchema.safeParse(businessId).success || !uuidSchema.safeParse(id).success) {
        throw new MemberRepoError("Please check the team member details.", "MEMBER_INVALID");
      }
      const member = await members.findById(businessId, id);
      if (!member) throw new MemberRepoError("Team member not found.", "MEMBER_NOT_FOUND");
      await members.removeByUserId(businessId, member.userId);
    },
  };

  const feedback: FeedbackRepository = {
    async submit(input: SubmitFeedbackRepoInput): Promise<SubmitFeedbackResult> {
      const parsed = submitFeedbackRepoInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new FeedbackRepoError("Please check your feedback details.", "FEEDBACK_INVALID");
      }
      const data = parsed.data;
      const client = await getClient();
      const { data: rows, error } = await client.rpc("submit_beta_feedback", {
        p_business_id: data.businessId,
        p_surface: data.surface,
        p_path: data.path,
        p_locale: data.locale,
        ...(data.theme !== null ? { p_theme: data.theme } : {}),
        ...(data.viewport !== null ? { p_viewport: data.viewport } : {}),
        ...(data.userAgent !== null ? { p_user_agent: data.userAgent } : {}),
        ...(data.release !== null ? { p_release: data.release } : {}),
        p_message: data.message,
        p_attachment_count: data.attachmentCount,
      });

      if (error) {
        throw mapSubmitFeedbackError(error);
      }
      const [row] = rows ?? [];
      if (!row) {
        throw new FeedbackRepoError(SUBMIT_FEEDBACK_GENERIC_MESSAGE, "INTERNAL_ERROR");
      }
      return submitFeedbackResultSchema.parse({
        feedbackId: row.feedback_id,
        attachmentPaths: row.attachment_paths ?? [],
      });
    },
  };

  const invitations: InvitationRepository = {
    async listPending(businessId: string): Promise<BusinessInvitation[]> {
      const client = await getClient();
      const { data, error } = await client
        .from("business_invitations")
        .select(INVITATION_SAFE_COLUMNS)
        .eq("business_id", businessId)
        .is("accepted_at", null)
        .is("revoked_at", null)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return ((data ?? []) as unknown as SafeInvitationRow[]).map(mapInvitationRow);
    },

    async findById(businessId: string, id: string): Promise<BusinessInvitation | null> {
      const client = await getClient();
      const { data, error } = await client
        .from("business_invitations")
        .select(INVITATION_SAFE_COLUMNS)
        .eq("business_id", businessId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;
      return mapInvitationRow(data as unknown as SafeInvitationRow);
    },

    async create(
      businessId: string,
      input: CreateInvitationRepoInput,
    ): Promise<CreatedInvitationResult> {
      if (!uuidSchema.safeParse(businessId).success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const parsed = createInvitationRepoInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const client = await getClient();
      const { data: rows, error } = await client.rpc("create_business_invitation", {
        p_business_id: businessId,
        p_email: parsed.data.email,
        p_role: parsed.data.role,
      });

      if (error) throw mapInvitationRpcError(error);
      const [row] = rows ?? [];
      if (!row) {
        throw new InvitationRepoError(INVITATION_GENERIC_MESSAGE, "INTERNAL_ERROR");
      }
      return createdInvitationResultSchema.parse({
        invitationId: row.invitation_id,
        token: row.token,
        expiresAt: toIsoUtc(row.expires_at),
      });
    },

    async rotate(invitationId: string): Promise<RotatedInvitationResult> {
      if (!uuidSchema.safeParse(invitationId).success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const client = await getClient();
      const { data: rows, error } = await client.rpc("rotate_business_invitation", {
        p_invitation_id: invitationId,
      });

      if (error) throw mapInvitationRpcError(error);
      const [row] = rows ?? [];
      if (!row) {
        throw new InvitationRepoError(INVITATION_GENERIC_MESSAGE, "INTERNAL_ERROR");
      }
      return rotatedInvitationResultSchema.parse({
        token: row.token,
        expiresAt: toIsoUtc(row.expires_at),
      });
    },

    async rotateForEmail(invitationId: string): Promise<RotatedInvitationForEmailResult> {
      if (!uuidSchema.safeParse(invitationId).success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const client = await getClient();
      const { data: rows, error } = await client.rpc("rotate_business_invitation_for_email", {
        p_invitation_id: invitationId,
      });

      if (error) throw mapInvitationRpcError(error);
      const [row] = rows ?? [];
      if (!row) {
        throw new InvitationRepoError(INVITATION_GENERIC_MESSAGE, "INTERNAL_ERROR");
      }
      return rotatedInvitationForEmailResultSchema.parse({
        invitationId: row.invitation_id,
        businessId: row.business_id,
        email: row.email,
        role: row.role,
        token: row.token,
        expiresAt: toIsoUtc(row.expires_at),
      });
    },

    async recordEmailSent(businessId: string): Promise<void> {
      if (!uuidSchema.safeParse(businessId).success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const client = await getClient();
      const { error } = await client.rpc("record_invitation_email_sent", {
        p_business_id: businessId,
      });
      if (error) throw mapInvitationRpcError(error);
    },

    async revoke(invitationId: string): Promise<void> {
      if (!uuidSchema.safeParse(invitationId).success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const client = await getClient();
      const { error } = await client.rpc("revoke_business_invitation", {
        p_invitation_id: invitationId,
      });
      if (error) throw mapInvitationRpcError(error);
    },
  };

  const analytics: AnalyticsRepository = {
    async recordEvent(input: RecordAnalyticsEventRepoInput): Promise<{ readonly eventId: string }> {
      const parsed = recordAnalyticsEventRepoInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new AnalyticsRepoError("Invalid analytics event payload.", "ANALYTICS_INVALID");
      }
      const data = parsed.data;
      const client = await getClient();
      const { data: eventId, error } = await client.rpc("record_analytics_event", {
        p_kind: data.kind,
        p_surface: data.surface,
        p_path: data.path,
        ...(data.businessId !== null ? { p_business_id: data.businessId } : {}),
        ...(data.featureKey !== null ? { p_feature_key: data.featureKey } : {}),
        ...(data.locale !== null ? { p_locale: data.locale } : {}),
        ...(data.referrerHost !== null ? { p_referrer_host: data.referrerHost } : {}),
        ...(data.deviceClass !== null ? { p_device_class: data.deviceClass } : {}),
      });

      if (error) {
        throw mapRecordAnalyticsError(error);
      }
      if (!eventId || !uuidSchema.safeParse(eventId).success) {
        throw new AnalyticsRepoError("Unable to record analytics event.", "INTERNAL_ERROR");
      }
      return { eventId };
    },
  };

  return {
    products,
    categories,
    orders,
    guests,
    expenses,
    business,
    members,
    collectionPoints,
    feedback,
    invitations,
    analytics,
  };
}
