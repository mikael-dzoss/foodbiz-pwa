import type { Business, BusinessMember, BusinessMemberRole, BusinessSettings } from "../business";
import type { ProductQuantity, ProductQuantityFilter } from "../featured";
import type { Expense } from "../expense";
import type { SubmitFeedbackRepoInput, SubmitFeedbackResult } from "../feedback";
import type { RecordAnalyticsEventRepoInput } from "../product-analytics";
import type { Guest } from "../guest";
import type {
  BusinessInvitation,
  CreatedInvitationResult,
  CreateInvitationRepoInput,
  RotatedInvitationForEmailResult,
  RotatedInvitationResult,
} from "../invitations";
import type {
  CancelOrderResult,
  Order,
  OrderPaymentInput,
  OrderStatus,
  OrderStatusTransitionInput,
  PlaceOrderRepoInput,
  PlacedOrderSummary,
  PublicOrder,
  ReplaceOrderItemInput,
} from "../order";
import type { CollectionPoint } from "../collection-point";
import type { ManagerOnboarding, TourStatus } from "../onboarding";
import type { SupportedLocale } from "../i18n";
import type { Product, ProductCategory } from "../product";

export type { CancelOrderResult, PlaceOrderRepoInput, PlacedOrderSummary } from "../order";
export { OrderRepoError } from "../order";
export { MemberRepoError } from "../business";
export type { SubmitFeedbackRepoInput, SubmitFeedbackResult } from "../feedback";
export { FeedbackRepoError } from "../feedback";
export type { RecordAnalyticsEventRepoInput } from "../product-analytics";
export { AnalyticsRepoError } from "../product-analytics";
export type {
  BusinessInvitation,
  CreatedInvitationResult,
  CreateInvitationRepoInput,
  InvitableMemberRole,
  RotatedInvitationForEmailResult,
  RotatedInvitationResult,
} from "../invitations";
export { InvitationRepoError } from "../invitations";

export interface CreateProductInput {
  readonly id?: string;
  readonly categoryId: string;
  readonly name: string;
  readonly description?: string | null;
  readonly price: number;
  readonly unitCost?: number;
  readonly stock?: number;
  readonly visible?: boolean;
  readonly allergens?: Product["allergens"];
  readonly suggestAddOns?: boolean;
  readonly imageUrl?: string | null;
}

export type UpdateProductInput = Partial<Omit<CreateProductInput, "id">>;

export interface ProductFilter {
  readonly categoryId?: string;
  readonly visibleOnly?: boolean;
}

export interface ProductRepository {
  findById(businessId: string, id: string): Promise<Product | null>;
  list(businessId: string, filter?: ProductFilter): Promise<Product[]>;
  create(businessId: string, input: CreateProductInput): Promise<Product>;
  update(businessId: string, id: string, input: UpdateProductInput): Promise<Product>;
  softDelete(businessId: string, id: string): Promise<Product>;
}

export interface CreateCategoryInput {
  readonly id?: string;
  readonly name: string;
  readonly sortOrder?: number;
  readonly role?: ProductCategory["role"];
}

export type UpdateCategoryInput = Partial<Omit<CreateCategoryInput, "id">>;

export interface CategoryRepository {
  findById(businessId: string, id: string): Promise<ProductCategory | null>;
  list(businessId: string): Promise<ProductCategory[]>;
  create(businessId: string, input: CreateCategoryInput): Promise<ProductCategory>;
  update(businessId: string, id: string, input: UpdateCategoryInput): Promise<ProductCategory>;
  delete(businessId: string, id: string): Promise<void>;
}

export interface OrderFilter {
  readonly status?: OrderStatus;
  readonly guestId?: string;
  readonly fromDate?: string;
  readonly toDate?: string;
}

export interface OrderRepository {
  /** Public aggregate-only read; always excludes cancelled/refunded orders. Inclusive createdAt bounds. */
  sumQuantitiesByProduct(
    businessId: string,
    filter: ProductQuantityFilter,
  ): Promise<ProductQuantity[]>;
  findById(businessId: string, id: string): Promise<Order | null>;
  findByTrackingToken(trackingToken: string): Promise<PublicOrder | null>;
  /** Public lookup (#230): returns only the tracking token when ticket n° and guest phone match. */
  findTrackingTokenByTicketAndPhone(
    businessId: string,
    orderNumber: number,
    phone: string,
  ): Promise<string | null>;
  list(businessId: string, filter?: OrderFilter): Promise<Order[]>;
  /** Atomically validates stock, decrements stock, resolves guest, and places the order. */
  place(businessId: string, input: PlaceOrderRepoInput): Promise<PlacedOrderSummary>;
  /** Atomically cancels an order, restores product inventory stock and records the history entry. */
  cancel(businessId: string, orderId: string, reason?: string | null): Promise<CancelOrderResult>;
  /**
   * Moves an order along the lifecycle (`ALLOWED_ORDER_TRANSITIONS`), appending to its history in the
   * same step. Throws `OrderRepoError` `ORDER_STATE_CONFLICT` when the current status is not
   * `expectedStatus`, `INVALID_INPUT` when the transition or its preconditions are not allowed.
   */
  transition(
    businessId: string,
    orderId: string,
    input: OrderStatusTransitionInput,
  ): Promise<Order>;
  /** Records payment (never on a cancelled or refunded order); `markCompleted` also completes a READY order. */
  recordPayment(businessId: string, orderId: string, input: OrderPaymentInput): Promise<Order>;
  /** Undoes a payment (not on a completed, refunded or unpaid order). */
  markUnpaid(businessId: string, orderId: string): Promise<Order>;
  /** Refunds a paid order. */
  recordRefund(businessId: string, orderId: string, reason?: string | null): Promise<Order>;
  /**
   * Replaces the order lines. Names and prices come from the catalog (existing lines keep their
   * snapshot), stock moves by the delta and the order total is recomputed. Refused once the order is
   * completed, cancelled or refunded.
   */
  replaceItems(
    businessId: string,
    orderId: string,
    items: readonly ReplaceOrderItemInput[],
  ): Promise<Order>;
}

export interface CreateGuestInput {
  readonly id?: string;
  readonly name: string;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly address?: string | null;
  readonly notes?: string | null;
}

export type UpdateGuestInput = Partial<Omit<CreateGuestInput, "id">>;

export interface GuestRepository {
  findById(businessId: string, id: string): Promise<Guest | null>;
  findByPhone(businessId: string, phone: string): Promise<Guest | null>;
  list(businessId: string): Promise<Guest[]>;
  create(businessId: string, input: CreateGuestInput): Promise<Guest>;
  update(businessId: string, id: string, input: UpdateGuestInput): Promise<Guest>;
  /**
   * Owner-only GDPR erasure (#314): scrubs contact fields on the guest and linked orders while
   * keeping order rows and accounting totals intact. Throws `OwnerRequiredError` for non-owners,
   * `GuestRepoError("GUEST_NOT_FOUND")` when missing/cross-tenant, and
   * `GuestRepoError("GUEST_HAS_ACTIVE_ORDERS")` while any order is active. Idempotent.
   */
  eraseContactDetails(businessId: string, guestId: string): Promise<string>;
}

export interface CreateExpenseInput {
  readonly id?: string;
  readonly amount: number;
  readonly date: string;
  readonly description: string;
  readonly tags?: string[];
}

export type UpdateExpenseInput = Partial<Omit<CreateExpenseInput, "id">>;

export interface ExpenseFilter {
  readonly tag?: string;
  readonly fromDate?: string;
  readonly toDate?: string;
}

export interface ExpenseRepository {
  findById(businessId: string, id: string): Promise<Expense | null>;
  list(businessId: string, filter?: ExpenseFilter): Promise<Expense[]>;
  create(businessId: string, input: CreateExpenseInput): Promise<Expense>;
  update(businessId: string, id: string, input: UpdateExpenseInput): Promise<Expense>;
  delete(businessId: string, id: string): Promise<void>;
}

export interface CreateBusinessInput {
  readonly id?: string;
  readonly name: string;
  readonly slug: string;
  readonly currency?: Business["currency"];
  readonly description?: string;
  readonly phone?: string;
  readonly email?: string;
  readonly whatsappNumber?: string;
  readonly instagramUrl?: string;
  readonly facebookUrl?: string;
  readonly tiktokUrl?: string;
  readonly address?: string;
  readonly registrationNumber?: string;
  readonly latitude?: number | null;
  readonly longitude?: number | null;
  readonly logoUrl?: string | null;
  readonly bannerUrl?: string | null;
}

export type UpdateBusinessInput = Partial<Omit<CreateBusinessInput, "id">>;

export type UpdateSettingsInput = Partial<Omit<BusinessSettings, "businessId" | "id">>;

export interface BusinessRepository {
  findById(id: string): Promise<Business | null>;
  findBySlug(slug: string): Promise<Business | null>;
  create(input: CreateBusinessInput): Promise<Business>;
  update(id: string, input: UpdateBusinessInput): Promise<Business>;
  getSettings(businessId: string): Promise<BusinessSettings | null>;
  updateSettings(businessId: string, input: UpdateSettingsInput): Promise<BusinessSettings>;
  getManagerOnboarding(businessId: string, userId: string): Promise<ManagerOnboarding>;
  updateManagerOnboarding(
    businessId: string,
    userId: string,
    patch: { readonly preferredLocale?: SupportedLocale; readonly tourStatus?: TourStatus },
  ): Promise<ManagerOnboarding>;
}

export interface CreateMemberInput {
  readonly id?: string;
  readonly userId: string;
  readonly role: BusinessMemberRole;
}

export interface UserMembershipSummary {
  readonly member: {
    readonly id: string;
    readonly businessId: string;
    readonly role: BusinessMemberRole;
    readonly displayName: string | null;
    readonly avatarPath: string | null;
  };
  readonly business: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly currency: "EUR";
  };
}

export interface UpdateMyProfileInput {
  readonly displayName?: string | null;
  readonly avatarPath?: string | null;
}

export interface UpdateMyProfileResult {
  readonly member: BusinessMember;
  readonly previousAvatarPath: string | null;
}

export interface MemberRepository {
  list(businessId: string): Promise<BusinessMember[]>;
  findById(businessId: string, id: string): Promise<BusinessMember | null>;
  findByUserId(businessId: string, userId: string): Promise<BusinessMember | null>;
  /**
   * Deterministically finds the earliest created membership and business summary for a user.
   * Single-business-per-user assumption: FoodBiz currently models exactly one active business per manager.
   * If a user has multiple memberships, ordered by created_at asc, id asc to deterministically select the oldest.
   */
  findMembershipForUser(userId: string): Promise<UserMembershipSummary | null>;
  add(businessId: string, input: CreateMemberInput): Promise<BusinessMember>;
  updateRole(businessId: string, id: string, role: BusinessMemberRole): Promise<BusinessMember>;
  /**
   * Partially updates the signed-in member's own `displayName` and/or `avatarPath`.
   * Only defined fields are written (`null` clears that field); omitting both fields throws.
   * Returns the updated member together with `previousAvatarPath` captured atomically under a
   * `FOR UPDATE` row lock so callers can clean up replaced storage objects best-effort.
   */
  updateMyProfile(
    businessId: string,
    userId: string,
    input: UpdateMyProfileInput,
  ): Promise<UpdateMyProfileResult>;
  /**
   * Removes a business member by their `userId` via `remove_business_member` (owner of caller's
   * business only; rejects self-removal and removing the last owner).
   */
  removeByUserId(businessId: string, memberUserId: string): Promise<void>;
  remove(businessId: string, id: string): Promise<void>;
}

export interface CreateCollectionPointInput {
  readonly id?: string;
  readonly name: string;
  readonly description?: string | null;
  readonly address: string;
  readonly postcode: string;
  readonly feeCents?: number;
  readonly weeklyHours?: CollectionPoint["weeklyHours"];
  readonly isActive?: boolean;
  /** Defaults to after the last location. */
  readonly sortOrder?: number;
}

export type UpdateCollectionPointInput = Partial<Omit<CreateCollectionPointInput, "id">>;

export interface CollectionPointRepository {
  /** Ordered by `sortOrder`; `activeOnly` is what the storefront shows. */
  listByBusiness(
    businessId: string,
    options?: { readonly activeOnly?: boolean },
  ): Promise<CollectionPoint[]>;
  create(businessId: string, input: CreateCollectionPointInput): Promise<CollectionPoint>;
  update(
    businessId: string,
    id: string,
    input: UpdateCollectionPointInput,
  ): Promise<CollectionPoint>;
  delete(businessId: string, id: string): Promise<void>;
  /** Sets `sortOrder` to the position in `ids`; every id must belong to the business. */
  reorder(businessId: string, ids: readonly string[]): Promise<CollectionPoint[]>;
}

export interface FeedbackRepository {
  /**
   * Write-only beta feedback submission (#514): inserts through `submit_beta_feedback` (deriving
   * `member_user_id` from `auth.uid()` in Supabase) and returns the generated id plus the exact
   * pre-recorded screenshot paths (`<feedbackId>/<n>.webp`). Throws `FeedbackRepoError`.
   */
  submit(input: SubmitFeedbackRepoInput): Promise<SubmitFeedbackResult>;
}

export interface InvitationRepository {
  /** Lists non-accepted, non-revoked invitations for a business (newest first), excluding `token_hash`. */
  listPending(businessId: string): Promise<BusinessInvitation[]>;
  /** Finds one invitation of a business by id (excluding `token_hash`), or `null` when missing. */
  findById(businessId: string, id: string): Promise<BusinessInvitation | null>;
  /**
   * Creates a pending invitation or refreshes an existing pending invitation for the same
   * normalized email, returning the raw 32-byte hex token ONCE.
   */
  create(businessId: string, input: CreateInvitationRepoInput): Promise<CreatedInvitationResult>;
  /**
   * Rotates a pending invitation's token and resets its 7-day expiry, invalidating the prior link.
   * Does not consume email quota (used for re-share).
   */
  rotate(invitationId: string): Promise<RotatedInvitationResult>;
  /**
   * Checks the per-business daily invitation email quota (10/24h), rotates the pending
   * invitation's token, resets its 7-day expiry, updates `lastSentBy`/`lastSentAt` (keeping
   * `invitedBy` unchanged), and returns metadata + raw token ONCE. Does NOT record the quota row
   * yet — call `recordEmailSent` only after the email provider accepts delivery.
   */
  rotateForEmail(invitationId: string): Promise<RotatedInvitationForEmailResult>;
  /**
   * Appends one `invitation_email_business` attempt in `rate_limit_attempts` after successful
   * email delivery. Monotonic so callers cannot decrement/refund quota via PostgREST.
   */
  recordEmailSent(businessId: string): Promise<void>;
  /** Revokes a pending invitation so its link can no longer be accepted. */
  revoke(invitationId: string): Promise<void>;
}

export interface AnalyticsRepository {
  /**
   * Write-only cookieless product analytics event (#110): records a page_view or
   * feature_interest event through `record_analytics_event`. Throws `AnalyticsRepoError`.
   */
  recordEvent(input: RecordAnalyticsEventRepoInput): Promise<{ readonly eventId: string }>;
}

export interface Repositories {
  readonly products: ProductRepository;
  readonly categories: CategoryRepository;
  readonly orders: OrderRepository;
  readonly guests: GuestRepository;
  readonly expenses: ExpenseRepository;
  readonly business: BusinessRepository;
  readonly members: MemberRepository;
  readonly collectionPoints: CollectionPointRepository;
  readonly feedback: FeedbackRepository;
  readonly invitations: InvitationRepository;
  readonly analytics: AnalyticsRepository;
}
