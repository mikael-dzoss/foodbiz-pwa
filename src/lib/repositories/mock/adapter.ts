import { createHash, randomBytes } from "node:crypto";
import {
  isManagerOrOwnerRole,
  isOwnerRole,
  ManagerRequiredError,
  MOCK_MANAGER_SESSION,
  OwnerRequiredError,
} from "@/domain/auth";
import { uuidSchema } from "@/domain/common";
import {
  isOwnManagerAvatarPath,
  managerDisplayNameSchema,
  MemberRepoError,
  type Business,
  type BusinessMember,
  type BusinessMemberRole,
} from "@/domain/business";
import { managerOnboardingSchema, type ManagerOnboarding } from "@/domain/onboarding";
import { isTerminalOrderStatus, validateOrderTransition } from "@/domain/order-lifecycle";
import { SLOT_ERROR_MESSAGES, SLOT_ERROR_REASONS } from "@/domain/checkout";
import { validateSlot, type OpeningSchedule } from "@/domain/opening-hours";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";
import { isDeliveryPostcodeAllowed } from "@/domain/delivery-postcode";
import { sumOrderProductQuantities } from "@/domain/featured";
import type { Expense } from "@/domain/expense";
import {
  buildFeedbackAttachmentPaths,
  FEEDBACK,
  FeedbackRepoError,
  submitFeedbackRepoInputSchema,
  type BetaFeedback,
} from "@/domain/feedback";
import {
  AnalyticsRepoError,
  PRODUCT_ANALYTICS,
  recordAnalyticsEventRepoInputSchema,
  type AnalyticsEventRecord,
} from "@/domain/product-analytics";
import {
  canInviteRole,
  createInvitationRepoInputSchema,
  INVITATION,
  invitationPreviewSchema,
  InvitationRepoError,
  invitationTokenSchema,
  normalizeInvitationEmail,
  type BusinessInvitation,
  type InvitationPreview,
} from "@/domain/invitations";
import {
  ERASED_PLACEHOLDER,
  findOrCreateGuest,
  GuestRepoError,
  isGuestPhoneUnique,
  normalizeGuestName,
  normalizePhoneNumber,
} from "@/domain/guest";
import type { Guest } from "@/domain/guest";
import {
  publicDeliveryAddress,
  publicOrderSchema,
  publicCollectionPoint,
  fulfilmentIssues,
  serviceTypeSettingKey,
  OrderRepoError,
  type CancelOrderResult,
  type Order,
  type OrderStatus,
  type PlacedOrderSummary,
} from "@/domain/order";
import { resolveCollectionPointFee, type CollectionPoint } from "@/domain/collection-point";
import { MAX_COLLECTION_POINTS, collectionPointScheduleFor } from "@/domain/collection-point";
import type { Product, ProductCategory } from "@/domain/product";
import type {
  AnalyticsRepository,
  BusinessRepository,
  CategoryRepository,
  ExpenseRepository,
  FeedbackRepository,
  GuestRepository,
  InvitationRepository,
  MemberRepository,
  OrderRepository,
  CollectionPointRepository,
  ProductRepository,
  Repositories,
} from "@/domain/repositories";
import {
  LOOKUP_RATE_LIMIT_BUSINESS_MAX_REQUESTS,
  LOOKUP_RATE_LIMIT_PHONE_MAX_REQUESTS,
  MAX_LINES_PER_ORDER,
  MAX_QUANTITY_PER_LINE,
  MAX_QUANTITY_PER_ORDER,
  RATE_LIMIT_BUSINESS_MAX_ORDERS,
  RATE_LIMIT_PHONE_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
} from "@/domain/anti-abuse";
import {
  createDefaultFixtures,
  DEMO_MANAGER_USER_ID,
  DEMO_OWNER_USER_ID,
  DEMO_STAFF_USER_ID,
  type MockFixtures,
} from "./fixtures";

export interface MockRepositories extends Repositories {
  reset(customFixtures?: MockFixtures): void;
  resetManagerOnboarding(businessId: string, userId: string, onboarding?: ManagerOnboarding): void;
  /** The same data seen by a member with another role (owner-only rules apply to it). */
  withRole(role: BusinessMemberRole): Repositories;
  /** Test/dev inspection helper for in-memory beta feedback submissions (never exposed on `Repositories`). */
  listSubmittedFeedback(): BetaFeedback[];
  /** Test/dev inspection helper for in-memory analytics events (never exposed on `Repositories`). */
  listAnalyticsEvents(): AnalyticsEventRecord[];
  /** Test/dev inspection helper for the stored SHA-256 token hash (raw tokens are never persisted). */
  getInvitationTokenHash(id: string): string | null;
  /** Dev/test helper backing `/manage/invite/[token]` preview in mock mode (#523). */
  previewInvitationByToken(rawToken: string): Promise<InvitationPreview | null>;
  /** Dev/test helper marking a mock invitation accepted on mock sign-in/signup (#523). */
  acceptInvitationByToken(rawToken: string): Promise<void>;
  /** Dev/test helper detecting whether a mock email already has an auth account (#523). */
  hasMockAuthAccount(email: string): boolean;
  /** Dev/test helper recording a newly created mock auth account (#523). */
  registerMockAuthAccount(email: string): void;
}

function generateMockInvitationToken(): { readonly token: string; readonly tokenHash: string } {
  const token = randomBytes(INVITATION.TOKEN_BYTES).toString("hex");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  return { token, tokenHash };
}

function findIndexOrThrow<T>(list: readonly T[], pred: (item: T) => boolean, msg: string): number {
  const idx = list.findIndex(pred);
  if (idx === -1) throw new Error(msg);
  return idx;
}

export interface MockRepositoryOptions {
  /** Role of the acting member; mirrors the database's owner-only rules. Defaults to owner. */
  readonly actingRole?: BusinessMemberRole;
  /** Optional `userId -> email` map used by `invitations` to detect existing business members. */
  readonly memberEmails?: Readonly<Record<string, string>>;
}

/** Settings columns only an owner may change (mirrors enforce_owner_only_columns in the database). */
const OWNER_ONLY_SETTINGS_KEYS = [
  "revolutRevtag",
  "weroIdentifier",
  "paymentMethods",
  "paymentInstructionsEn",
  "paymentInstructionsFr",
] as const;

export function createMockRepositories(
  initialFixtures: MockFixtures = createDefaultFixtures(),
  options: MockRepositoryOptions = {},
): MockRepositories {
  let actingRole = options.actingRole ?? "owner";
  const requireOwner = (): void => {
    if (!isOwnerRole(actingRole)) throw new OwnerRequiredError();
  };
  const requireManagerOrOwner = (): void => {
    if (!isManagerOrOwnerRole(actingRole)) throw new ManagerRequiredError();
  };
  // The role is only read synchronously at the start of the guarded methods, so switching it around
  // the call (not the awaited work) is enough.
  const runAs = <T>(role: BusinessMemberRole, call: () => Promise<T>): Promise<T> => {
    const previous = actingRole;
    actingRole = role;
    try {
      return call();
    } finally {
      actingRole = previous;
    }
  };
  let fixtures: MockFixtures = structuredClone(initialFixtures);
  const initialManagerOnboarding = (members: readonly BusinessMember[]) =>
    new Map<string, ManagerOnboarding>(
      members.map((member) => [
        `${member.businessId}:${member.userId}`,
        member.userId === DEMO_MANAGER_USER_ID
          ? ({ preferredLocale: "en", tourStatus: "completed" } as const)
          : ({ preferredLocale: null, tourStatus: "pending" } as const),
      ]),
    );
  let managerOnboarding = initialManagerOnboarding(fixtures.members);
  // Mirrors the database-side guards of place_order / storefront_order_tracking_token so the
  // shared contract suites behave the same on mock and live: idempotent replay, and attempt
  // logs for the per-phone and per-business rate limits (successful storefront placements) and
  // the failed-lookup limit.
  let placements = new Map<
    string,
    { phone: string; payload: string; summary: PlacedOrderSummary }
  >();
  let orderAttempts: Array<{ businessId: string; phone: string; at: number }> = [];
  let lookupMisses: Array<{ key: string; at: number }> = [];
  let feedbackSubmissions: BetaFeedback[] = [];
  let feedbackAttempts: Array<{ businessId: string; at: number }> = [];
  let analyticsEvents: AnalyticsEventRecord[] = [];
  let analyticsAttempts: Array<{ businessId: string | null; at: number }> = [];
  let invitationRows: Array<{ record: BusinessInvitation; tokenHash: string }> = [];
  let invitationEmailAttempts: Array<{ businessId: string; at: number }> = [];
  const memberEmailMap: Readonly<Record<string, string>> = options.memberEmails ?? {
    [DEMO_OWNER_USER_ID]: "owner@example.com",
    [DEMO_MANAGER_USER_ID]: MOCK_MANAGER_SESSION.user.email,
    [DEMO_STAFF_USER_ID]: "samira@example.com",
  };
  const buildInitialMockAuthAccounts = (): Set<string> =>
    new Set([
      "existing@example.com",
      ...Object.values(memberEmailMap).map(normalizeInvitationEmail),
    ]);
  let mockAuthAccounts = buildInitialMockAuthAccounts();
  const isExistingMemberEmail = (bId: string, normalizedEmail: string): boolean =>
    fixtures.members.some((member) => {
      if (member.businessId !== bId) return false;
      const email = memberEmailMap[member.userId];
      return email !== undefined && normalizeInvitationEmail(email) === normalizedEmail;
    });
  const reset = (custom?: MockFixtures): void => {
    fixtures = custom ? structuredClone(custom) : createDefaultFixtures();
    managerOnboarding = initialManagerOnboarding(fixtures.members);
    placements = new Map();
    orderAttempts = [];
    lookupMisses = [];
    feedbackSubmissions = [];
    feedbackAttempts = [];
    analyticsEvents = [];
    analyticsAttempts = [];
    invitationRows = [];
    invitationEmailAttempts = [];
    mockAuthAccounts = buildInitialMockAuthAccounts();
  };
  const resetManagerOnboarding = (
    businessId: string,
    userId: string,
    onboarding: ManagerOnboarding = { preferredLocale: null, tourStatus: "pending" },
  ): void => {
    if (
      !fixtures.members.some(
        (member) => member.businessId === businessId && member.userId === userId,
      )
    ) {
      throw new Error(`Member ${userId} not found in business ${businessId}`);
    }
    managerOnboarding.set(`${businessId}:${userId}`, managerOnboardingSchema.parse(onboarding));
  };
  const withinWindow = (at: number): boolean => Date.now() - at < RATE_LIMIT_WINDOW_MS;
  const rateLimitedError = (): OrderRepoError =>
    new OrderRepoError(
      "Too many order attempts. Please wait a few minutes before trying again.",
      "ANTI_ABUSE_REJECTION",
    );

  const products: ProductRepository = {
    async findById(bId, id) {
      const p = fixtures.products.find((x) => x.businessId === bId && x.id === id);
      return p ? structuredClone(p) : null;
    },
    async list(bId, filter) {
      let res = fixtures.products.filter((p) => p.businessId === bId);
      if (filter?.categoryId) res = res.filter((p) => p.categoryId === filter.categoryId);
      if (filter?.visibleOnly) res = res.filter((p) => p.visible === true);
      return structuredClone(res);
    },
    async create(bId, input) {
      requireManagerOrOwner();
      const now = new Date().toISOString();
      const p: Product = {
        id: input.id ?? crypto.randomUUID(),
        businessId: bId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description ?? null,
        price: input.price,
        unitCost: input.unitCost ?? 0,
        stock: input.stock ?? 0,
        visible: input.visible ?? true,
        allergens: [...(input.allergens ?? [])],
        suggestAddOns: input.suggestAddOns ?? true,
        imageUrl: input.imageUrl ?? null,
        createdAt: now,
        updatedAt: now,
      };
      fixtures.products.push(p);
      return structuredClone(p);
    },
    async update(bId, id, input) {
      const idx = findIndexOrThrow(
        fixtures.products,
        (p) => p.businessId === bId && p.id === id,
        `Product ${id} not found`,
      );
      const existing = fixtures.products[idx];
      const touchesNonStock = Object.entries(input).some(
        ([key, value]) =>
          key !== "stock" &&
          value !== undefined &&
          JSON.stringify(value) !== JSON.stringify(existing[key as keyof Product]),
      );
      if (touchesNonStock) requireManagerOrOwner();
      const updated = { ...existing, ...input, updatedAt: new Date().toISOString() };
      fixtures.products[idx] = updated;
      return structuredClone(updated);
    },
    async softDelete(bId, id) {
      requireManagerOrOwner();
      return products.update(bId, id, { visible: false });
    },
  };

  const categories: CategoryRepository = {
    async findById(bId, id) {
      const c = fixtures.categories.find((x) => x.businessId === bId && x.id === id);
      return c ? structuredClone(c) : null;
    },
    async list(bId) {
      return structuredClone(
        fixtures.categories
          .filter((c) => c.businessId === bId)
          .toSorted((a, b) => a.sortOrder - b.sortOrder),
      );
    },
    async create(bId, input) {
      requireManagerOrOwner();
      const c: ProductCategory = {
        id: input.id ?? crypto.randomUUID(),
        businessId: bId,
        name: input.name,
        sortOrder: input.sortOrder ?? fixtures.categories.length + 1,
        role: input.role ?? "regular",
        createdAt: new Date().toISOString(),
      };
      fixtures.categories.push(c);
      return structuredClone(c);
    },
    async update(bId, id, input) {
      requireManagerOrOwner();
      const idx = findIndexOrThrow(
        fixtures.categories,
        (c) => c.businessId === bId && c.id === id,
        `Category ${id} not found`,
      );
      const updated = { ...fixtures.categories[idx], ...input };
      fixtures.categories[idx] = updated;
      return structuredClone(updated);
    },
    async delete(bId, id) {
      requireManagerOrOwner();
      const idx = findIndexOrThrow(
        fixtures.categories,
        (c) => c.businessId === bId && c.id === id,
        `Category ${id} not found`,
      );
      fixtures.categories.splice(idx, 1);
    },
  };

  const sortedLocations = (bId: string): CollectionPoint[] =>
    fixtures.collectionPoints
      .filter((l) => l.businessId === bId)
      .toSorted((a, b) => a.sortOrder - b.sortOrder);

  const collectionPoints: CollectionPointRepository = {
    async listByBusiness(bId, options) {
      const list = sortedLocations(bId);
      return structuredClone(options?.activeOnly ? list.filter((l) => l.isActive) : list);
    },
    async create(bId, input) {
      requireManagerOrOwner();
      const existing = sortedLocations(bId);
      if (existing.length >= MAX_COLLECTION_POINTS) {
        throw new Error(`A business can have at most ${MAX_COLLECTION_POINTS} collection points`);
      }
      const now = new Date().toISOString();
      const location: CollectionPoint = {
        id: input.id ?? crypto.randomUUID(),
        businessId: bId,
        name: input.name,
        description: input.description ?? null,
        address: input.address,
        postcode: input.postcode,
        feeCents: input.feeCents ?? 0,
        weeklyHours: input.weeklyHours ?? null,
        isActive: input.isActive ?? true,
        sortOrder: input.sortOrder ?? (existing.at(-1)?.sortOrder ?? -1) + 1,
        createdAt: now,
        updatedAt: now,
      };
      fixtures.collectionPoints.push(location);
      return structuredClone(location);
    },
    async update(bId, id, input) {
      requireManagerOrOwner();
      const idx = findIndexOrThrow(
        fixtures.collectionPoints,
        (l) => l.businessId === bId && l.id === id,
        `Collection point ${id} not found`,
      );
      const definedPatch = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      );
      const updated: CollectionPoint = {
        ...fixtures.collectionPoints[idx],
        ...structuredClone(definedPatch),
        updatedAt: new Date().toISOString(),
      };
      fixtures.collectionPoints[idx] = updated;
      return structuredClone(updated);
    },
    async delete(bId, id) {
      requireManagerOrOwner();
      const idx = findIndexOrThrow(
        fixtures.collectionPoints,
        (l) => l.businessId === bId && l.id === id,
        `Collection point ${id} not found`,
      );
      fixtures.collectionPoints.splice(idx, 1);
      // Mirrors `on delete set null (collection_point_id)`: clear the FK while keeping the snapshot.
      fixtures.orders = fixtures.orders.map((order) =>
        order.businessId === bId && order.collectionPoint?.id === id
          ? { ...order, collectionPoint: { ...order.collectionPoint, id: null } }
          : order,
      );
    },
    async reorder(bId, ids) {
      requireManagerOrOwner();
      for (const id of ids) {
        findIndexOrThrow(
          fixtures.collectionPoints,
          (l) => l.businessId === bId && l.id === id,
          `Collection point ${id} not found`,
        );
      }
      fixtures.collectionPoints = fixtures.collectionPoints.map((l) => {
        const position = ids.indexOf(l.id);
        return l.businessId === bId && position !== -1 ? { ...l, sortOrder: position } : l;
      });
      return structuredClone(sortedLocations(bId));
    },
  };

  const findOrderByTicketAndPhone = (bId: string, orderNumber: number, phone: string) => {
    let targetPhone: string;
    try {
      targetPhone = normalizePhoneNumber(phone);
    } catch {
      targetPhone = phone.trim();
    }
    return fixtures.orders.find((x) => {
      if (x.businessId !== bId || x.orderNumber !== orderNumber) return false;
      if (!x.guestId) return false;
      const guest = fixtures.guests.find((g) => g.id === x.guestId);
      if (!guest || !guest.phone) return false;
      try {
        return normalizePhoneNumber(guest.phone) === targetPhone;
      } catch {
        return guest.phone === targetPhone;
      }
    });
  };

  const requireOrder = (bId: string, id: string): Order => {
    const order = fixtures.orders.find((o) => o.businessId === bId && o.id === id);
    if (!order) throw new OrderRepoError("Order not found", "ORDER_NOT_FOUND");
    return order;
  };

  // Mirrors apply_order_transition: transition table, reason and payment rules, stock restore on
  // cancellation and the history entry, all in one step.
  const applyTransition = (
    order: Order,
    nextStatus: OrderStatus,
    reason: string | null,
    requireReason: boolean,
  ): void => {
    const trimmed = reason?.trim() || null;
    const validation = validateOrderTransition({
      currentStatus: order.status,
      nextStatus,
      paid: order.paid,
      reason: requireReason ? trimmed : (trimmed ?? "n/a"),
    });
    if (!validation.ok) throw new OrderRepoError(validation.error, "INVALID_INPUT");

    const now = new Date().toISOString();
    if (nextStatus === "CANCELLED") {
      for (const item of order.items) {
        const prod = fixtures.products.find(
          (p) => p.businessId === order.businessId && p.id === item.productId,
        );
        if (prod) prod.stock += item.quantity;
      }
      order.cancellationReason = trimmed ?? order.cancellationReason ?? null;
    }
    order.status = nextStatus;
    order.statusHistory = [
      ...(order.statusHistory ?? []),
      { status: nextStatus, timestamp: now, note: trimmed },
    ];
    order.updatedAt = now;
  };

  const orders: OrderRepository = {
    async sumQuantitiesByProduct(bId, filter) {
      return sumOrderProductQuantities(
        fixtures.orders.filter((o) => o.businessId === bId),
        filter,
      );
    },
    async findById(bId, id) {
      const o = fixtures.orders.find((x) => x.businessId === bId && x.id === id);
      return o ? structuredClone(o) : null;
    },
    async findByTrackingToken(token) {
      const o = fixtures.orders.find((x) => x.trackingToken === token);
      if (!o) return null;
      return publicOrderSchema.parse({
        ...o,
        deliveryAddress: publicDeliveryAddress(o.serviceType, o.deliveryAddress),
        collectionPoint: publicCollectionPoint(
          o.serviceType,
          o.deliveryMethod,
          o.collectionPoint?.name,
          o.deliveryMethod === "collection_point"
            ? o.collectionPoint?.address
            : fixtures.business.address,
        ),
      });
    },
    async place(bId, input): Promise<PlacedOrderSummary> {
      let phoneKey: string;
      try {
        phoneKey = normalizePhoneNumber(input.guestPhone);
      } catch {
        phoneKey = input.guestPhone.trim();
      }

      // Idempotent replay: the same (business, key) returns the original order untouched.
      const idempotencyId = input.idempotencyKey ? `${bId}:${input.idempotencyKey}` : null;
      // Same normalized payload as place_order's hash: merged items, service type, date, time,
      // payment preference and phone. A key replayed with a different cart is rejected.
      const payload = JSON.stringify({
        items: [
          ...input.items
            .reduce(
              (acc, it) => acc.set(it.productId, (acc.get(it.productId) ?? 0) + it.quantity),
              new Map<string, number>(),
            )
            .entries(),
        ].toSorted(([a], [b]) => a.localeCompare(b)),
        serviceType: input.serviceType,
        ...(input.deliveryMethod ? { deliveryMethod: input.deliveryMethod } : {}),
        requestedDate: input.requestedDate,
        requestedTime: input.requestedTime ?? "",
        paymentPreference: input.paymentPreference ?? "on_handover",
        isAsap: input.isAsap ?? false,
        phone: phoneKey,
        // Only present when chosen, like place_order's payload.
        ...(input.collectionPointId ? { collectionPointId: input.collectionPointId } : {}),
        ...(input.deliveryPostcode ? { deliveryPostcode: input.deliveryPostcode } : {}),
      });
      if (idempotencyId) {
        const prior = placements.get(idempotencyId);
        if (prior) {
          if (prior.phone !== phoneKey || prior.payload !== payload) {
            throw new OrderRepoError("Please check your order details.", "INVALID_INPUT");
          }
          return { ...prior.summary, replayed: true };
        }
      }

      const settings = fixtures.settings.businessId === bId ? fixtures.settings : null;
      if (settings?.acceptingOrders === false) {
        throw new OrderRepoError("This store is currently not accepting orders.", "STORE_CLOSED");
      }

      // Delivery method and collection point (all channels), same rules as place_order.
      const fulfilmentIssue = fulfilmentIssues(input)[0];
      if (fulfilmentIssue) {
        if (fulfilmentIssue.path === "collectionPointId") {
          throw new OrderRepoError(
            fulfilmentIssue.message,
            input.collectionPointId ? "COLLECTION_POINT_INVALID" : "COLLECTION_POINT_REQUIRED",
          );
        }
        if (fulfilmentIssue.path === "deliveryMethod") {
          throw new OrderRepoError(fulfilmentIssue.message, "INVALID_DELIVERY_METHOD");
        }
        if (fulfilmentIssue.path === "deliveryPostcode") {
          throw new OrderRepoError(fulfilmentIssue.message, "INVALID_INPUT");
        }
      }
      let location: CollectionPoint | null = null;
      if (input.deliveryMethod === "collection_point") {
        location =
          fixtures.collectionPoints.find(
            (l) => l.id === input.collectionPointId && l.businessId === bId && l.isActive,
          ) ?? null;
        if (!location) {
          throw new OrderRepoError(
            "The chosen collection point is no longer available.",
            "COLLECTION_POINT_INVALID",
          );
        }
      }

      if (
        input.deliveryMethod === "standard" &&
        !isDeliveryPostcodeAllowed(input.deliveryPostcode, settings?.deliveryPostcodeAllowlist)
      ) {
        throw new OrderRepoError(
          "This address postcode is outside the delivery area.",
          "DELIVERY_POSTCODE_NOT_ALLOWED",
        );
      }

      if (input.channel === "storefront") {
        // Same slot rules as place_order (window, ASAP only while open, open day/time); a relay
        // follows its own hours minus the business closures.
        if (settings) {
          const businessSchedule: OpeningSchedule = {
            weekly: settings.weeklyHours ?? null,
            exceptions: settings.hoursExceptions ?? [],
          };
          const slot = validateSlot(
            location
              ? collectionPointScheduleFor(businessSchedule, location.weeklyHours)
              : businessSchedule,
            settings.timezone ?? DEFAULT_TIMEZONE,
            new Date(),
            { date: input.requestedDate, time: input.requestedTime, isAsap: input.isAsap ?? false },
          );
          if (!slot.ok) {
            throw new OrderRepoError(
              SLOT_ERROR_MESSAGES[slot.reason],
              SLOT_ERROR_REASONS[slot.reason],
            );
          }
        }

        const serviceKey = serviceTypeSettingKey(input.serviceType, input.deliveryMethod);
        if (settings?.serviceTypes?.[serviceKey] === false) {
          throw new OrderRepoError(
            "This service type is currently not available.",
            "SERVICE_TYPE_DISABLED",
          );
        }

        const pref = input.paymentPreference ?? "on_handover";
        const pm = settings?.paymentMethods;
        if (pm) {
          const allowed =
            pref === "on_handover"
              ? (pm.cash ?? true) || (pm.card ?? false)
              : pref === "revolut"
                ? (pm.revolut ?? true)
                : (pm.wero ?? true);
          if (!allowed) {
            throw new OrderRepoError("Please check your order details.", "INVALID_INPUT");
          }
        }

        // Same caps as place_order (MAX_* in src/domain/anti-abuse.ts), on per-product totals.
        const perProduct = new Map<string, number>();
        for (const item of input.items) {
          perProduct.set(item.productId, (perProduct.get(item.productId) ?? 0) + item.quantity);
        }
        const antiAbuse = (message: string) => new OrderRepoError(message, "ANTI_ABUSE_REJECTION");
        if (input.items.length > MAX_LINES_PER_ORDER) {
          throw antiAbuse("Your order exceeds the maximum order size.");
        }
        if ([...perProduct.values()].some((q) => q > MAX_QUANTITY_PER_LINE)) {
          throw antiAbuse("Maximum quantity exceeded for an item in your order.");
        }
        if ([...perProduct.values()].reduce((a, b) => a + b, 0) > MAX_QUANTITY_PER_ORDER) {
          throw antiAbuse("Your order exceeds the maximum order size.");
        }

        orderAttempts = orderAttempts.filter((a) => withinWindow(a.at));
        const forPhone = orderAttempts.filter(
          (a) => a.businessId === bId && a.phone === phoneKey,
        ).length;
        const forBusiness = orderAttempts.filter((a) => a.businessId === bId).length;
        if (
          forPhone >= RATE_LIMIT_PHONE_MAX_REQUESTS ||
          forBusiness >= RATE_LIMIT_BUSINESS_MAX_ORDERS
        ) {
          throw rateLimitedError();
        }
      }

      // 1. Stock check & availability
      for (const item of input.items) {
        const product = fixtures.products.find(
          (p) => p.businessId === bId && p.id === item.productId,
        );
        if (!product || (input.channel === "storefront" && !product.visible)) {
          throw new OrderRepoError("This product is unavailable.", "STOCK_ERROR");
        }
        if (product.stock < item.quantity) {
          throw new OrderRepoError(`Insufficient stock for product ${product.name}`, "STOCK_ERROR");
        }
      }

      // 2. Totals and minimum order amount (validated before anything is mutated)
      let subtotal = 0;
      const orderItems = input.items.map((it) => {
        const prod = fixtures.products.find((p) => p.businessId === bId && p.id === it.productId)!;
        const lineTotal = prod.price * it.quantity;
        subtotal += lineTotal;
        return {
          id: crypto.randomUUID(),
          productId: prod.id,
          productName: prod.name,
          quantity: it.quantity,
          unitPrice: prod.price,
          totalPrice: lineTotal,
        };
      });

      const deliveryFee = input.deliveryMethod === "standard" ? (settings?.deliveryFee ?? 0) : 0;
      const minOrder = settings?.minOrderAmount ?? 0;
      if (input.channel === "storefront" && minOrder > 0 && subtotal < minOrder) {
        throw new OrderRepoError(
          `Minimum order amount of ${(minOrder / 100).toFixed(2)} € not met.`,
          "MINIMUM_ORDER_UNMET",
        );
      }
      const collectionPointFee = location
        ? resolveCollectionPointFee(location.feeCents, settings)
        : 0;
      const totalAmount = subtotal + deliveryFee + collectionPointFee;

      // 3. Decrement stock
      for (const item of input.items) {
        const product = fixtures.products.find(
          (p) => p.businessId === bId && p.id === item.productId,
        )!;
        product.stock -= item.quantity;
      }

      // 4. Blind guest resolution
      const guestRes = findOrCreateGuest(
        fixtures.guests,
        {
          businessId: bId,
          name: input.guestName,
          phone: input.guestPhone,
          address: input.deliveryMethod === "standard" ? input.deliveryAddress : undefined,
        },
        { allowRename: input.allowRename },
      );

      // 5. Allocate order number
      const nextOrderNumber =
        fixtures.orders
          .filter((o) => o.businessId === bId)
          .reduce((max, o) => Math.max(max, o.orderNumber ?? 0), 0) + 1;

      const now = new Date().toISOString();
      const o: Order = {
        id: crypto.randomUUID(),
        businessId: bId,
        orderNumber: nextOrderNumber,
        guestId: guestRes.guestId,
        submittedName: guestRes.nameMismatch ? input.guestName : null,
        serviceType: input.serviceType,
        deliveryMethod: input.deliveryMethod ?? null,
        channel: input.channel,
        status: "NEW",
        paid: "unpaid",
        paymentPreference: input.paymentPreference ?? "on_handover",
        paymentMethod: null,
        paidAt: null,
        refundedAt: null,
        requestedDate: input.requestedDate,
        requestedTime: input.requestedTime ?? null,
        items: orderItems,
        totalAmount,
        trackingToken: crypto.randomUUID().replace(/-/g, ""),
        cancellationReason: null,
        notes: input.notes ?? null,
        deliveryAddress:
          input.deliveryMethod === "standard" ? (input.deliveryAddress ?? null) : null,
        deliveryPostcode:
          input.deliveryMethod === "standard" ? (input.deliveryPostcode ?? null) : null,
        collectionPoint: location
          ? {
              id: location.id,
              name: location.name,
              address: `${location.address}, ${location.postcode}`,
            }
          : null,
        collectionPointFeeCents: collectionPointFee,
        statusHistory: [
          {
            status: "NEW",
            timestamp: now,
            note:
              input.channel === "storefront"
                ? "Order placed via online storefront"
                : `Order placed via ${input.channel}`,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      fixtures.orders.push(o);

      const summary: PlacedOrderSummary = {
        orderId: o.id,
        orderNumber: o.orderNumber!,
        trackingToken: o.trackingToken!,
        submittedName: o.submittedName,
        totalAmount: o.totalAmount,
        replayed: false,
      };
      if (idempotencyId) placements.set(idempotencyId, { phone: phoneKey, payload, summary });
      if (input.channel === "storefront") {
        orderAttempts.push({ businessId: bId, phone: phoneKey, at: Date.now() });
      }
      return { ...summary };
    },

    async cancel(bId: string, orderId: string, reason?: string | null): Promise<CancelOrderResult> {
      const order = requireOrder(bId, orderId);
      // Same contract as cancel_order: no reason required, no expected status.
      applyTransition(order, "CANCELLED", reason ?? null, false);
      return {
        orderId: order.id,
        status: "CANCELLED",
        cancellationReason: order.cancellationReason,
      };
    },
    async transition(bId, orderId, input) {
      const order = requireOrder(bId, orderId);
      if (order.status !== input.expectedStatus) {
        throw new OrderRepoError(
          `ORDER_STATE_CONFLICT: expected status ${input.expectedStatus} but the order is ${order.status}`,
          "ORDER_STATE_CONFLICT",
        );
      }
      applyTransition(order, input.nextStatus, input.reason ?? null, true);
      return structuredClone(order);
    },
    async recordPayment(bId, orderId, input) {
      const order = requireOrder(bId, orderId);
      if (order.status === "CANCELLED") {
        throw new OrderRepoError(
          "Payment cannot be recorded for a cancelled order.",
          "INVALID_INPUT",
        );
      }
      if (order.paid === "refunded") {
        throw new OrderRepoError(
          "Payment cannot be recorded for a refunded order.",
          "INVALID_INPUT",
        );
      }
      if (order.paid === "paid") {
        throw new OrderRepoError("This order is already paid.", "INVALID_INPUT");
      }
      const now = new Date().toISOString();
      if (input.markCompleted) {
        if (order.status !== "READY") {
          throw new OrderRepoError(
            `ORDER_STATE_CONFLICT: order must be READY to mark paid and complete (it is ${order.status})`,
            "ORDER_STATE_CONFLICT",
          );
        }
        order.status = "COMPLETED";
        order.statusHistory = [
          ...(order.statusHistory ?? []),
          {
            status: "COMPLETED",
            timestamp: now,
            note: `Paid via ${input.paymentMethod} and completed`,
          },
        ];
      }
      order.paid = "paid";
      order.paymentMethod = input.paymentMethod;
      order.paidAt = now;
      order.updatedAt = now;
      return structuredClone(order);
    },
    async markUnpaid(bId, orderId) {
      const order = requireOrder(bId, orderId);
      if (order.status === "COMPLETED") {
        throw new OrderRepoError("Cannot mark a completed order as unpaid.", "INVALID_INPUT");
      }
      if (order.paid === "refunded") {
        throw new OrderRepoError("Cannot mark a refunded order as unpaid.", "INVALID_INPUT");
      }
      if (order.paid === "unpaid") {
        throw new OrderRepoError("Order is already marked as unpaid.", "INVALID_INPUT");
      }
      const now = new Date().toISOString();
      order.paid = "unpaid";
      order.paymentMethod = null;
      order.paidAt = null;
      order.statusHistory = [
        ...(order.statusHistory ?? []),
        { status: order.status, timestamp: now, note: "Payment marked as unpaid (undone)" },
      ];
      order.updatedAt = now;
      return structuredClone(order);
    },
    async recordRefund(bId, orderId, reason) {
      requireOwner();
      const order = requireOrder(bId, orderId);
      if (order.paid === "refunded") {
        throw new OrderRepoError("Order is already marked as refunded.", "INVALID_INPUT");
      }
      if (order.paid === "unpaid") {
        throw new OrderRepoError("Cannot refund an unpaid order.", "INVALID_INPUT");
      }
      const now = new Date().toISOString();
      const trimmed = reason?.trim();
      order.paid = "refunded";
      order.refundedAt = now;
      order.statusHistory = [
        ...(order.statusHistory ?? []),
        {
          status: order.status,
          timestamp: now,
          note: trimmed ? `Refund recorded: ${trimmed}` : "Refund recorded",
        },
      ];
      order.updatedAt = now;
      return structuredClone(order);
    },
    async replaceItems(bId, orderId, items) {
      const order = requireOrder(bId, orderId);
      if (
        order.status === "COMPLETED" ||
        order.status === "CANCELLED" ||
        order.paid === "paid" ||
        order.paid === "refunded"
      ) {
        throw new OrderRepoError(
          `ORDER_STATE_CONFLICT: order items cannot be changed once the order is ${order.status} (paid: ${order.paid})`,
          "ORDER_STATE_CONFLICT",
        );
      }
      if (items.length === 0) {
        throw new OrderRepoError("An order needs at least one item.", "INVALID_INPUT");
      }
      const wanted = new Map<string, number>();
      for (const it of items) {
        wanted.set(it.productId, (wanted.get(it.productId) ?? 0) + it.quantity);
      }
      const current = new Map<string, Order["items"][number]>();
      for (const it of order.items) current.set(it.productId, it);

      // Validate everything before mutating: unknown product, then stock for the delta.
      for (const [productId, quantity] of wanted) {
        const product = fixtures.products.find((p) => p.businessId === bId && p.id === productId);
        if (!product) throw new OrderRepoError("Product not found.", "PRODUCT_NOT_FOUND");
        const delta = quantity - (current.get(productId)?.quantity ?? 0);
        if (delta > product.stock) {
          throw new OrderRepoError(`Insufficient stock for product ${product.name}`, "STOCK_ERROR");
        }
      }

      for (const productId of new Set([...wanted.keys(), ...current.keys()])) {
        const product = fixtures.products.find((p) => p.businessId === bId && p.id === productId);
        if (!product) continue;
        product.stock -= (wanted.get(productId) ?? 0) - (current.get(productId)?.quantity ?? 0);
      }

      let subtotal = 0;
      const nextItems = [...wanted].map(([productId, quantity]) => {
        const existing = current.get(productId);
        const product = fixtures.products.find((p) => p.id === productId)!;
        const unitPrice = existing?.unitPrice ?? product.price;
        const totalPrice = unitPrice * quantity;
        subtotal += totalPrice;
        return {
          id: crypto.randomUUID(),
          productId,
          productName: existing?.productName ?? product.name,
          quantity,
          unitPrice,
          totalPrice,
        };
      });
      const deliveryFee =
        order.deliveryMethod === "standard" ? Math.max(0, fixtures.settings.deliveryFee ?? 0) : 0;
      const collectionPointFee =
        order.deliveryMethod === "collection_point"
          ? Math.max(0, order.collectionPointFeeCents ?? 0)
          : 0;
      order.items = nextItems;
      order.totalAmount = subtotal + deliveryFee + collectionPointFee;
      order.updatedAt = new Date().toISOString();
      return structuredClone(order);
    },
    async findTrackingTokenByTicketAndPhone(bId, orderNumber, phone) {
      // Same contract as storefront_order_tracking_token: failed lookups are counted per
      // (business, phone) and a limited phone is refused whether or not the order exists.
      const key = `${bId}:${phone.trim()}`;
      lookupMisses = lookupMisses.filter((m) => withinWindow(m.at));
      if (
        lookupMisses.filter((m) => m.key === key).length >= LOOKUP_RATE_LIMIT_PHONE_MAX_REQUESTS ||
        lookupMisses.filter((m) => m.key.startsWith(`${bId}:`)).length >=
          LOOKUP_RATE_LIMIT_BUSINESS_MAX_REQUESTS
      ) {
        throw new OrderRepoError("Too many attempts. Please try again later.", "RATE_LIMITED");
      }
      const token = findOrderByTicketAndPhone(bId, orderNumber, phone)?.trackingToken ?? null;
      if (token === null) lookupMisses.push({ key, at: Date.now() });
      return token;
    },
    async list(bId, filter) {
      let res = fixtures.orders.filter((o) => o.businessId === bId);
      if (filter?.status) res = res.filter((o) => o.status === filter.status);
      if (filter?.guestId) res = res.filter((o) => o.guestId === filter.guestId);
      if (filter?.fromDate) res = res.filter((o) => o.requestedDate >= filter.fromDate!);
      if (filter?.toDate) res = res.filter((o) => o.requestedDate <= filter.toDate!);
      return structuredClone(res);
    },
  };

  const guests: GuestRepository = {
    async findById(bId, id) {
      const g = fixtures.guests.find((x) => x.businessId === bId && x.id === id);
      return g ? structuredClone(g) : null;
    },
    async findByPhone(bId, phone) {
      let target: string;
      try {
        target = normalizePhoneNumber(phone);
      } catch {
        target = phone.trim();
      }
      const match = fixtures.guests.find((g) => {
        if (g.businessId !== bId || !g.phone) return false;
        try {
          return normalizePhoneNumber(g.phone) === target;
        } catch {
          return g.phone === target;
        }
      });
      return match ? structuredClone(match) : null;
    },
    async list(bId) {
      return structuredClone(fixtures.guests.filter((g) => g.businessId === bId));
    },
    async create(bId, input) {
      const phone = input.phone ? normalizePhoneNumber(input.phone) : null;
      if (phone && !isGuestPhoneUnique(fixtures.guests, bId, phone)) {
        throw new Error("A guest with this phone number already exists");
      }
      const g: Guest = {
        id: input.id ?? crypto.randomUUID(),
        businessId: bId,
        name: normalizeGuestName(input.name),
        phone,
        email: input.email ?? null,
        address: input.address ?? null,
        notes: input.notes ?? null,
        erasedAt: null,
        createdAt: new Date().toISOString(),
      };
      fixtures.guests.push(g);
      return structuredClone(g);
    },
    async update(bId, id, input) {
      const idx = findIndexOrThrow(
        fixtures.guests,
        (g) => g.businessId === bId && g.id === id,
        `Guest ${id} not found`,
      );
      const existing = fixtures.guests[idx];
      if (existing.erasedAt) {
        throw new GuestRepoError(
          "Contact details of an erased customer cannot be modified.",
          "GUEST_ERASED",
        );
      }
      const phone =
        input.phone !== undefined
          ? input.phone
            ? normalizePhoneNumber(input.phone)
            : null
          : existing.phone;
      if (phone && !isGuestPhoneUnique(fixtures.guests, bId, phone, id)) {
        throw new Error("A guest with this phone number already exists");
      }
      const name = input.name !== undefined ? normalizeGuestName(input.name) : existing.name;
      const updated = { ...existing, ...input, name, phone };
      fixtures.guests[idx] = updated;
      return structuredClone(updated);
    },
    async eraseContactDetails(bId, guestId) {
      requireOwner();
      const idx = fixtures.guests.findIndex((g) => g.businessId === bId && g.id === guestId);
      if (idx === -1) {
        throw new GuestRepoError("Customer not found.", "GUEST_NOT_FOUND");
      }
      const existing = fixtures.guests[idx];
      let erasedAt = existing.erasedAt ?? null;
      if (!erasedAt) {
        const hasActiveOrder = fixtures.orders.some(
          (o) => o.businessId === bId && o.guestId === guestId && !isTerminalOrderStatus(o.status),
        );
        if (hasActiveOrder) {
          throw new GuestRepoError(
            "Cannot erase contact details while the customer has an active order.",
            "GUEST_HAS_ACTIVE_ORDERS",
          );
        }
        erasedAt = new Date().toISOString();
      }
      if (
        !existing.erasedAt ||
        existing.name !== ERASED_PLACEHOLDER ||
        existing.phone !== null ||
        existing.email !== null ||
        existing.address !== null ||
        existing.notes !== null
      ) {
        fixtures.guests[idx] = {
          ...existing,
          name: ERASED_PLACEHOLDER,
          phone: null,
          email: null,
          address: null,
          notes: null,
          erasedAt,
        };
      }
      const scrubTime = new Date().toISOString();
      fixtures.orders = fixtures.orders.map((order) => {
        if (order.businessId !== bId || order.guestId !== guestId) return order;
        const hasHistoryNote =
          order.statusHistory?.some((entry) => entry.note !== null && entry.note !== undefined) ??
          false;
        const hasAddress = order.deliveryAddress !== null && order.deliveryAddress !== undefined;
        const needsScrub =
          (order.submittedName !== null && order.submittedName !== undefined) ||
          (order.notes !== null && order.notes !== undefined) ||
          (order.deliveryPostcode !== null && order.deliveryPostcode !== undefined) ||
          (hasAddress && order.deliveryAddress !== ERASED_PLACEHOLDER) ||
          hasHistoryNote;
        if (!needsScrub) return order;
        return {
          ...order,
          submittedName: null,
          notes: null,
          deliveryAddress: hasAddress ? ERASED_PLACEHOLDER : null,
          deliveryPostcode: null,
          statusHistory: order.statusHistory?.map((entry) => ({ ...entry, note: null })),
          updatedAt: scrubTime,
        };
      });
      return erasedAt;
    },
  };

  const expenses: ExpenseRepository = {
    async findById(bId, id) {
      if (!isManagerOrOwnerRole(actingRole)) return null;
      const e = fixtures.expenses.find((x) => x.businessId === bId && x.id === id);
      return e ? structuredClone(e) : null;
    },
    async list(bId, filter) {
      if (!isManagerOrOwnerRole(actingRole)) return [];
      let res = fixtures.expenses.filter((e) => e.businessId === bId);
      if (filter?.tag) res = res.filter((e) => e.tags.includes(filter.tag!));
      if (filter?.fromDate) res = res.filter((e) => e.date >= filter.fromDate!);
      if (filter?.toDate) res = res.filter((e) => e.date <= filter.toDate!);
      return structuredClone(res);
    },
    async create(bId, input) {
      requireManagerOrOwner();
      const e: Expense = {
        id: input.id ?? crypto.randomUUID(),
        businessId: bId,
        amount: input.amount,
        date: input.date,
        description: input.description,
        tags: input.tags ? [...input.tags] : [],
        createdAt: new Date().toISOString(),
      };
      fixtures.expenses.push(e);
      return structuredClone(e);
    },
    async update(bId, id, input) {
      requireManagerOrOwner();
      const idx = findIndexOrThrow(
        fixtures.expenses,
        (e) => e.businessId === bId && e.id === id,
        `Expense ${id} not found`,
      );
      const existing = fixtures.expenses[idx];
      const updated = { ...existing, ...input, tags: input.tags ? [...input.tags] : existing.tags };
      fixtures.expenses[idx] = updated;
      return structuredClone(updated);
    },
    async delete(bId, id) {
      requireOwner();
      const idx = findIndexOrThrow(
        fixtures.expenses,
        (e) => e.businessId === bId && e.id === id,
        `Expense ${id} not found`,
      );
      fixtures.expenses.splice(idx, 1);
    },
  };

  const business: BusinessRepository = {
    async findById(id) {
      return fixtures.business.id === id ? structuredClone(fixtures.business) : null;
    },
    async findBySlug(slug) {
      return fixtures.business.slug === slug ? structuredClone(fixtures.business) : null;
    },
    async create(input) {
      const now = new Date().toISOString();
      const b: Business = {
        id: input.id ?? crypto.randomUUID(),
        name: input.name,
        slug: input.slug,
        currency: input.currency ?? "EUR",
        description: input.description,
        phone: input.phone,
        email: input.email,
        whatsappNumber: input.whatsappNumber,
        instagramUrl: input.instagramUrl,
        facebookUrl: input.facebookUrl,
        tiktokUrl: input.tiktokUrl,
        address: input.address,
        registrationNumber: input.registrationNumber?.trim() || undefined,
        latitude: input.latitude,
        longitude: input.longitude,
        logoUrl: input.logoUrl,
        bannerUrl: input.bannerUrl,
        createdAt: now,
        updatedAt: now,
      };
      fixtures.business = b;
      return structuredClone(b);
    },
    async update(id, input) {
      if (fixtures.business.id !== id) throw new Error(`Business ${id} not found`);
      requireManagerOrOwner();
      if (input.slug !== undefined && input.slug !== fixtures.business.slug) requireOwner();
      const definedInput = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      );
      const normalizedInput = {
        ...definedInput,
        ...(input.registrationNumber !== undefined
          ? { registrationNumber: input.registrationNumber.trim() || undefined }
          : {}),
      };
      fixtures.business = {
        ...fixtures.business,
        ...normalizedInput,
        updatedAt: new Date().toISOString(),
      };
      return structuredClone(fixtures.business);
    },
    async getSettings(bId) {
      return fixtures.settings.businessId === bId ? structuredClone(fixtures.settings) : null;
    },
    async updateSettings(bId, input) {
      if (fixtures.settings.businessId !== bId)
        throw new Error(`Settings for business ${bId} not found`);
      requireManagerOrOwner();
      const touchesOwnerOnly = OWNER_ONLY_SETTINGS_KEYS.some(
        (key) =>
          input[key] !== undefined &&
          JSON.stringify(input[key]) !== JSON.stringify(fixtures.settings[key]),
      );
      if (touchesOwnerOnly) requireOwner();
      const definedPatch = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      ) as Partial<typeof fixtures.settings>;
      fixtures.settings = { ...fixtures.settings, ...structuredClone(definedPatch) };
      return structuredClone(fixtures.settings);
    },
    async getManagerOnboarding(bId, userId) {
      if (
        !fixtures.members.some((member) => member.businessId === bId && member.userId === userId)
      ) {
        throw new Error(`Member ${userId} not found in business ${bId}`);
      }
      const onboarding = managerOnboarding.get(`${bId}:${userId}`) ?? {
        preferredLocale: null,
        tourStatus: "pending" as const,
      };
      return structuredClone(onboarding);
    },
    async updateManagerOnboarding(bId, userId, patch) {
      const current = await business.getManagerOnboarding(bId, userId);
      const updated = managerOnboardingSchema.parse({ ...current, ...patch });
      managerOnboarding.set(`${bId}:${userId}`, updated);
      return structuredClone(updated);
    },
  };

  const members: MemberRepository = {
    async list(bId) {
      return structuredClone(fixtures.members.filter((m) => m.businessId === bId));
    },
    async findById(bId, id) {
      const m = fixtures.members.find((x) => x.businessId === bId && x.id === id);
      return m ? structuredClone(m) : null;
    },
    async findByUserId(bId, userId) {
      const m = fixtures.members.find((x) => x.businessId === bId && x.userId === userId);
      return m ? structuredClone(m) : null;
    },
    async findMembershipForUser(userId) {
      // Single-business-per-user assumption: FoodBiz currently models exactly one active business per manager.
      // Deterministically sort by created_at asc, id asc to select the earliest created membership.
      const userMemberships = fixtures.members
        .filter((m) => m.userId === userId)
        .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

      if (userMemberships.length === 0) {
        return null;
      }

      const oldest = userMemberships[0];
      const biz = fixtures.business.id === oldest.businessId ? fixtures.business : null;
      if (!biz) {
        return null;
      }

      return {
        member: {
          id: oldest.id,
          businessId: oldest.businessId,
          role: oldest.role,
          displayName: oldest.displayName ?? null,
          avatarPath: oldest.avatarPath ?? null,
        },
        business: {
          id: biz.id,
          name: biz.name,
          slug: biz.slug,
          currency: biz.currency,
        },
      };
    },
    async add(bId, input) {
      requireOwner();
      const m: BusinessMember = {
        id: input.id ?? crypto.randomUUID(),
        businessId: bId,
        userId: input.userId,
        role: input.role,
        displayName: null,
        avatarPath: null,
        createdAt: new Date().toISOString(),
      };
      fixtures.members.push(m);
      managerOnboarding.set(`${bId}:${input.userId}`, {
        preferredLocale: null,
        tourStatus: "pending",
      });
      return structuredClone(m);
    },
    async updateRole(bId, id, role) {
      requireOwner();
      if (!uuidSchema.safeParse(bId).success || !uuidSchema.safeParse(id).success) {
        throw new MemberRepoError("Please check the team member details.", "MEMBER_INVALID");
      }
      if (role === "owner") {
        throw new MemberRepoError("The owner role cannot be changed.", "OWNER_ROLE_IMMUTABLE");
      }
      const idx = fixtures.members.findIndex((m) => m.businessId === bId && m.id === id);
      if (idx === -1) {
        throw new MemberRepoError("Team member not found.", "MEMBER_NOT_FOUND");
      }
      if (fixtures.members[idx].role === "owner") {
        throw new MemberRepoError("The owner role cannot be changed.", "OWNER_ROLE_IMMUTABLE");
      }
      fixtures.members[idx] = { ...fixtures.members[idx], role };
      return structuredClone(fixtures.members[idx]);
    },
    async updateMyProfile(bId, userId, input) {
      const setDisplayName = input.displayName !== undefined;
      const setAvatar = input.avatarPath !== undefined;
      if (!setDisplayName && !setAvatar) {
        throw new Error("PROFILE_UPDATE_REQUIRED");
      }
      const nextDisplayName = setDisplayName
        ? managerDisplayNameSchema.nullable().parse(input.displayName)
        : undefined;
      if (
        setAvatar &&
        input.avatarPath !== null &&
        !isOwnManagerAvatarPath(input.avatarPath, userId)
      ) {
        throw new Error("INVALID_AVATAR_PATH");
      }
      const idx = findIndexOrThrow(
        fixtures.members,
        (m) => m.businessId === bId && m.userId === userId,
        "BUSINESS_MEMBERSHIP_NOT_FOUND",
      );
      const current = fixtures.members[idx];
      const previousAvatarPath = current.avatarPath ?? null;
      const updated: BusinessMember = {
        ...current,
        displayName: setDisplayName ? (nextDisplayName ?? null) : current.displayName,
        avatarPath: setAvatar ? (input.avatarPath ?? null) : current.avatarPath,
      };
      fixtures.members[idx] = updated;
      return {
        member: structuredClone(updated),
        previousAvatarPath,
      };
    },
    async removeByUserId(bId, memberUserId) {
      requireOwner();
      if (!uuidSchema.safeParse(bId).success || !uuidSchema.safeParse(memberUserId).success) {
        throw new MemberRepoError("Please check the team member details.", "MEMBER_INVALID");
      }
      if (memberUserId === actorUserId()) {
        throw new MemberRepoError(
          "You cannot remove yourself from the business.",
          "MEMBER_SELF_REMOVAL",
        );
      }
      const idx = fixtures.members.findIndex(
        (m) => m.businessId === bId && m.userId === memberUserId,
      );
      if (idx === -1) {
        throw new MemberRepoError("Team member not found.", "MEMBER_NOT_FOUND");
      }
      const target = fixtures.members[idx];
      if (target.role === "owner") {
        const ownerCount = fixtures.members.filter(
          (m) => m.businessId === bId && m.role === "owner",
        ).length;
        if (ownerCount <= 1) {
          throw new MemberRepoError(
            "Cannot remove the last owner of the business.",
            "MEMBER_LAST_OWNER",
          );
        }
      }
      const [removed] = fixtures.members.splice(idx, 1);
      if (removed) managerOnboarding.delete(`${bId}:${removed.userId}`);
    },
    async remove(bId, id) {
      requireOwner();
      if (!uuidSchema.safeParse(bId).success || !uuidSchema.safeParse(id).success) {
        throw new MemberRepoError("Please check the team member details.", "MEMBER_INVALID");
      }
      const member = fixtures.members.find((m) => m.businessId === bId && m.id === id);
      if (!member) {
        throw new MemberRepoError("Team member not found.", "MEMBER_NOT_FOUND");
      }
      await members.removeByUserId(bId, member.userId);
    },
  };

  const feedback: FeedbackRepository = {
    async submit(input) {
      const parsed = submitFeedbackRepoInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new FeedbackRepoError("Please check your feedback details.", "FEEDBACK_INVALID");
      }
      const data = parsed.data;

      if (fixtures.business.id !== data.businessId) {
        throw new FeedbackRepoError("Business not found.", "BUSINESS_NOT_FOUND");
      }

      const nowMs = Date.now();
      feedbackAttempts = feedbackAttempts.filter(
        (attempt) => nowMs - attempt.at < FEEDBACK.RATE_LIMIT_WINDOW_MS,
      );

      const businessCount = feedbackAttempts.filter(
        (attempt) => attempt.businessId === data.businessId,
      ).length;
      if (businessCount >= FEEDBACK.RATE_LIMIT_BUSINESS_MAX_PER_HOUR) {
        throw new FeedbackRepoError(
          "Too many feedback submissions. Please try again later.",
          "RATE_LIMITED",
        );
      }
      if (feedbackAttempts.length >= FEEDBACK.RATE_LIMIT_GLOBAL_MAX_PER_HOUR) {
        throw new FeedbackRepoError(
          "Too many feedback submissions. Please try again later.",
          "RATE_LIMITED",
        );
      }

      feedbackAttempts = [...feedbackAttempts, { businessId: data.businessId, at: nowMs }];

      const feedbackId = crypto.randomUUID();
      const attachmentPaths = buildFeedbackAttachmentPaths(feedbackId, data.attachmentCount);
      const record: BetaFeedback = {
        id: feedbackId,
        createdAt: new Date(nowMs).toISOString(),
        surface: data.surface,
        path: data.path,
        locale: data.locale,
        theme: data.theme,
        viewport: data.viewport,
        userAgent: data.userAgent,
        release: data.release,
        businessId: data.businessId,
        memberUserId: null,
        message: data.message,
        attachmentPaths,
        status: "new",
        triageNote: null,
      };
      feedbackSubmissions = [...feedbackSubmissions, record];

      return { feedbackId, attachmentPaths: [...attachmentPaths] };
    },
  };

  const listSubmittedFeedback = (): BetaFeedback[] => structuredClone(feedbackSubmissions);

  const analytics: AnalyticsRepository = {
    async recordEvent(input) {
      const parsed = recordAnalyticsEventRepoInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new AnalyticsRepoError("Invalid analytics event payload.", "ANALYTICS_INVALID");
      }
      const data = parsed.data;

      if (data.businessId !== null && fixtures.business.id !== data.businessId) {
        throw new AnalyticsRepoError("Business not found.", "BUSINESS_NOT_FOUND");
      }

      const nowMs = Date.now();
      analyticsAttempts = analyticsAttempts.filter(
        (attempt) => nowMs - attempt.at < PRODUCT_ANALYTICS.RATE_LIMIT_DB_WINDOW_MS,
      );

      if (data.businessId !== null) {
        const businessCount = analyticsAttempts.filter(
          (attempt) => attempt.businessId === data.businessId,
        ).length;
        if (businessCount >= PRODUCT_ANALYTICS.RATE_LIMIT_BUSINESS_MAX_PER_10_MIN) {
          throw new AnalyticsRepoError(
            "Too many analytics events. Please try again later.",
            "RATE_LIMITED",
          );
        }
      }

      if (analyticsAttempts.length >= PRODUCT_ANALYTICS.RATE_LIMIT_GLOBAL_MAX_PER_10_MIN) {
        throw new AnalyticsRepoError(
          "Too many analytics events. Please try again later.",
          "RATE_LIMITED",
        );
      }

      analyticsAttempts = [...analyticsAttempts, { businessId: data.businessId, at: nowMs }];

      const eventId = crypto.randomUUID();
      const record: AnalyticsEventRecord = {
        id: eventId,
        occurredAt: new Date(nowMs).toISOString(),
        kind: data.kind,
        surface: data.surface,
        businessId: data.businessId,
        path: data.path,
        featureKey: data.featureKey,
        locale: data.locale,
        referrerHost: data.referrerHost,
        deviceClass: data.deviceClass,
      };
      analyticsEvents = [...analyticsEvents, record];

      return { eventId };
    },
  };

  const listAnalyticsEvents = (): AnalyticsEventRecord[] => structuredClone(analyticsEvents);

  const actorUserId = (): string =>
    actingRole === "owner" ? DEMO_OWNER_USER_ID : DEMO_MANAGER_USER_ID;

  const findInvitationEntryOrThrow = (invitationId: string) => {
    if (!uuidSchema.safeParse(invitationId).success) {
      throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
    }
    const index = invitationRows.findIndex((entry) => entry.record.id === invitationId);
    if (index === -1) {
      throw new InvitationRepoError("Invitation not found.", "INVITATION_NOT_FOUND");
    }
    return { index, entry: invitationRows[index] };
  };

  const assertPendingAndEditable = (record: BusinessInvitation): void => {
    if (!canInviteRole(actingRole, record.role)) {
      throw new OwnerRequiredError("Only an owner can manage manager invitations.");
    }
    if (record.acceptedAt !== null || record.revokedAt !== null) {
      throw new InvitationRepoError(
        "This invitation is no longer pending.",
        "INVITATION_NOT_PENDING",
      );
    }
  };

  const invitations: InvitationRepository = {
    async listPending(bId) {
      if (!isManagerOrOwnerRole(actingRole)) return [];
      return structuredClone(
        invitationRows
          .map((entry) => entry.record)
          .filter(
            (record) =>
              record.businessId === bId && record.acceptedAt === null && record.revokedAt === null,
          )
          .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
      );
    },
    async findById(bId, id) {
      if (!isManagerOrOwnerRole(actingRole)) return null;
      const found = invitationRows.find(
        (entry) => entry.record.businessId === bId && entry.record.id === id,
      );
      return found ? structuredClone(found.record) : null;
    },
    async create(bId, input) {
      requireManagerOrOwner();
      if (!uuidSchema.safeParse(bId).success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const parsed = createInvitationRepoInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      const { email, role } = parsed.data;
      if (!canInviteRole(actingRole, role)) {
        throw new OwnerRequiredError("Only an owner can invite a manager.");
      }
      if (isExistingMemberEmail(bId, email)) {
        throw new InvitationRepoError(
          "This email address already belongs to a team member.",
          "INVITATION_MEMBER_EXISTS",
        );
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + INVITATION.TTL_MS).toISOString();
      const existingIdx = invitationRows.findIndex(
        (entry) =>
          entry.record.businessId === bId &&
          entry.record.email === email &&
          entry.record.acceptedAt === null &&
          entry.record.revokedAt === null,
      );

      if (existingIdx !== -1) {
        const existing = invitationRows[existingIdx].record;
        if (existing.role === "manager" && actingRole !== "owner") {
          throw new OwnerRequiredError("Only an owner can modify a manager invitation.");
        }
        const { token, tokenHash } = generateMockInvitationToken();
        const refreshed: BusinessInvitation = {
          ...existing,
          role,
          lastSentBy: actorUserId(),
          lastSentAt: nowIso,
          expiresAt,
        };
        invitationRows = invitationRows.map((entry, idx) =>
          idx === existingIdx ? { record: refreshed, tokenHash } : entry,
        );
        return { invitationId: refreshed.id, token, expiresAt };
      }

      const pendingCount = invitationRows.filter(
        (entry) =>
          entry.record.businessId === bId &&
          entry.record.acceptedAt === null &&
          entry.record.revokedAt === null,
      ).length;
      if (pendingCount >= INVITATION.MAX_PENDING_PER_BUSINESS) {
        throw new InvitationRepoError(
          "You can have up to 50 pending invitations at a time.",
          "INVITATION_LIMIT",
        );
      }

      const { token, tokenHash } = generateMockInvitationToken();
      const record: BusinessInvitation = {
        id: crypto.randomUUID(),
        businessId: bId,
        email,
        role,
        invitedBy: actorUserId(),
        lastSentBy: null,
        lastSentAt: null,
        createdAt: nowIso,
        expiresAt,
        acceptedAt: null,
        acceptedBy: null,
        revokedAt: null,
      };
      invitationRows = [...invitationRows, { record, tokenHash }];
      return { invitationId: record.id, token, expiresAt };
    },
    async rotate(invitationId) {
      requireManagerOrOwner();
      const { index, entry } = findInvitationEntryOrThrow(invitationId);
      assertPendingAndEditable(entry.record);
      if (isExistingMemberEmail(entry.record.businessId, entry.record.email)) {
        throw new InvitationRepoError(
          "This email address already belongs to a team member.",
          "INVITATION_MEMBER_EXISTS",
        );
      }
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const { token, tokenHash } = generateMockInvitationToken();
      const expiresAt = new Date(nowMs + INVITATION.TTL_MS).toISOString();
      const updated: BusinessInvitation = {
        ...entry.record,
        lastSentBy: actorUserId(),
        lastSentAt: nowIso,
        expiresAt,
      };
      invitationRows = invitationRows.map((row, idx) =>
        idx === index ? { record: updated, tokenHash } : row,
      );
      return { token, expiresAt };
    },
    async rotateForEmail(invitationId) {
      requireManagerOrOwner();
      const { index, entry } = findInvitationEntryOrThrow(invitationId);
      assertPendingAndEditable(entry.record);
      if (isExistingMemberEmail(entry.record.businessId, entry.record.email)) {
        throw new InvitationRepoError(
          "This email address already belongs to a team member.",
          "INVITATION_MEMBER_EXISTS",
        );
      }
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      invitationEmailAttempts = invitationEmailAttempts.filter(
        (attempt) => nowMs - attempt.at < INVITATION.EMAIL_RATE_LIMIT_WINDOW_MS,
      );
      const count = invitationEmailAttempts.filter(
        (attempt) => attempt.businessId === entry.record.businessId,
      ).length;
      if (count >= INVITATION.EMAIL_RATE_LIMIT_BUSINESS_MAX_PER_DAY) {
        throw new InvitationRepoError(
          "Too many invitation emails sent today. Please try again later.",
          "RATE_LIMITED",
        );
      }
      const { token, tokenHash } = generateMockInvitationToken();
      const expiresAt = new Date(nowMs + INVITATION.TTL_MS).toISOString();
      const updated: BusinessInvitation = {
        ...entry.record,
        lastSentBy: actorUserId(),
        lastSentAt: nowIso,
        expiresAt,
      };
      invitationRows = invitationRows.map((row, idx) =>
        idx === index ? { record: updated, tokenHash } : row,
      );
      return {
        invitationId: updated.id,
        businessId: updated.businessId,
        email: updated.email,
        role: updated.role,
        token,
        expiresAt,
      };
    },
    async recordEmailSent(bId) {
      requireManagerOrOwner();
      if (!uuidSchema.safeParse(bId).success) {
        throw new InvitationRepoError("Please check the invitation details.", "INVITATION_INVALID");
      }
      invitationEmailAttempts = [...invitationEmailAttempts, { businessId: bId, at: Date.now() }];
    },
    async revoke(invitationId) {
      requireManagerOrOwner();
      const { index, entry } = findInvitationEntryOrThrow(invitationId);
      assertPendingAndEditable(entry.record);
      const updated: BusinessInvitation = {
        ...entry.record,
        revokedAt: new Date().toISOString(),
      };
      invitationRows = invitationRows.map((row, idx) =>
        idx === index ? { ...row, record: updated } : row,
      );
    },
  };

  const getInvitationTokenHash = (id: string): string | null =>
    invitationRows.find((entry) => entry.record.id === id)?.tokenHash ?? null;

  const findPendingInvitationEntryByToken = (rawToken: string) => {
    const parsed = invitationTokenSchema.safeParse(rawToken);
    if (!parsed.success) return null;
    const tokenHash = createHash("sha256").update(parsed.data, "utf8").digest("hex");
    const nowMs = Date.now();
    return (
      invitationRows.find(
        (entry) =>
          entry.tokenHash === tokenHash &&
          entry.record.acceptedAt === null &&
          entry.record.revokedAt === null &&
          Date.parse(entry.record.expiresAt) > nowMs,
      ) ?? null
    );
  };

  const previewInvitationByToken = async (rawToken: string): Promise<InvitationPreview | null> => {
    const entry = findPendingInvitationEntryByToken(rawToken);
    if (!entry) return null;
    return invitationPreviewSchema.parse({
      email: entry.record.email,
      role: entry.record.role,
      businessName: fixtures.business.name,
      expiresAt: entry.record.expiresAt,
    });
  };

  const acceptInvitationByToken = async (rawToken: string): Promise<void> => {
    const entry = findPendingInvitationEntryByToken(rawToken);
    if (!entry) return;
    const nowIso = new Date().toISOString();
    invitationRows = invitationRows.map((row) =>
      row.record.id === entry.record.id
        ? {
            ...row,
            record: {
              ...row.record,
              acceptedAt: nowIso,
              acceptedBy: crypto.randomUUID(),
            },
          }
        : row,
    );
  };

  const hasMockAuthAccount = (email: string): boolean =>
    mockAuthAccounts.has(normalizeInvitationEmail(email));

  const registerMockAuthAccount = (email: string): void => {
    mockAuthAccounts.add(normalizeInvitationEmail(email));
  };

  const withRole = (role: BusinessMemberRole): Repositories => ({
    products: {
      ...products,
      create: (bId, input) => runAs(role, () => products.create(bId, input)),
      update: (bId, id, input) => runAs(role, () => products.update(bId, id, input)),
      softDelete: (bId, id) => runAs(role, () => products.softDelete(bId, id)),
    },
    categories: {
      ...categories,
      create: (bId, input) => runAs(role, () => categories.create(bId, input)),
      update: (bId, id, input) => runAs(role, () => categories.update(bId, id, input)),
      delete: (bId, id) => runAs(role, () => categories.delete(bId, id)),
    },
    orders: {
      ...orders,
      recordRefund: (bId, id, reason) => runAs(role, () => orders.recordRefund(bId, id, reason)),
    },
    guests: {
      ...guests,
      eraseContactDetails: (bId, guestId) =>
        runAs(role, () => guests.eraseContactDetails(bId, guestId)),
    },
    members: {
      ...members,
      add: (bId, input) => runAs(role, () => members.add(bId, input)),
      updateRole: (bId, id, nextRole) => runAs(role, () => members.updateRole(bId, id, nextRole)),
      removeByUserId: (bId, memberUserId) =>
        runAs(role, () => members.removeByUserId(bId, memberUserId)),
      remove: (bId, id) => runAs(role, () => members.remove(bId, id)),
    },
    collectionPoints: {
      ...collectionPoints,
      create: (bId, input) => runAs(role, () => collectionPoints.create(bId, input)),
      update: (bId, id, input) => runAs(role, () => collectionPoints.update(bId, id, input)),
      delete: (bId, id) => runAs(role, () => collectionPoints.delete(bId, id)),
      reorder: (bId, ids) => runAs(role, () => collectionPoints.reorder(bId, ids)),
    },
    expenses: {
      findById: (bId, id) => runAs(role, () => expenses.findById(bId, id)),
      list: (bId, filter) => runAs(role, () => expenses.list(bId, filter)),
      create: (bId, input) => runAs(role, () => expenses.create(bId, input)),
      update: (bId, id, input) => runAs(role, () => expenses.update(bId, id, input)),
      delete: (bId, id) => runAs(role, () => expenses.delete(bId, id)),
    },
    business: {
      ...business,
      update: (id, input) => runAs(role, () => business.update(id, input)),
      updateSettings: (bId, input) => runAs(role, () => business.updateSettings(bId, input)),
    },
    feedback,
    analytics,
    invitations: {
      listPending: (bId) => runAs(role, () => invitations.listPending(bId)),
      findById: (bId, id) => runAs(role, () => invitations.findById(bId, id)),
      create: (bId, input) => runAs(role, () => invitations.create(bId, input)),
      rotate: (invitationId) => runAs(role, () => invitations.rotate(invitationId)),
      rotateForEmail: (invitationId) => runAs(role, () => invitations.rotateForEmail(invitationId)),
      recordEmailSent: (bId) => runAs(role, () => invitations.recordEmailSent(bId)),
      revoke: (invitationId) => runAs(role, () => invitations.revoke(invitationId)),
    },
  });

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
    reset,
    resetManagerOnboarding,
    withRole,
    listSubmittedFeedback,
    listAnalyticsEvents,
    getInvitationTokenHash,
    previewInvitationByToken,
    acceptInvitationByToken,
    hasMockAuthAccount,
    registerMockAuthAccount,
  };
}

// Kept on globalThis: Next bundles route handlers and pages separately, so a module-level
// variable would give each its own copy of the "shared" in-memory data.
const SINGLETON_KEY = Symbol.for("foodbiz.mockRepositories");
const MOCK_AVATARS_KEY = Symbol.for("foodbiz.mockManagerAvatars");
const MOCK_ROLE_KEY = Symbol.for("foodbiz.mockSessionRole");
type MockGlobal = {
  [SINGLETON_KEY]?: MockRepositories;
  [MOCK_AVATARS_KEY]?: Map<string, string>;
  [MOCK_ROLE_KEY]?: BusinessMemberRole | null;
};

/** Overrides the active mock session & repository role (dev/test mock mode only). */
export function setMockSessionRole(role: BusinessMemberRole | null): void {
  (globalThis as MockGlobal)[MOCK_ROLE_KEY] = role;
}

/** Returns the active mock session role override, or null when using the default owner role. */
export function getMockSessionRole(): BusinessMemberRole | null {
  return (globalThis as MockGlobal)[MOCK_ROLE_KEY] ?? null;
}

function getMockAvatarMap(): Map<string, string> {
  const holder = globalThis as MockGlobal;
  holder[MOCK_AVATARS_KEY] ??= new Map<string, string>();
  return holder[MOCK_AVATARS_KEY];
}

/** Stores an inline data-URL preview for a validated mock `avatarPath` (dev/mock mode only). */
export function setMockManagerAvatarPreview(path: string, dataUrl: string): void {
  getMockAvatarMap().set(path, dataUrl);
}

/** Looks up the mock inline preview URL for a stored `avatarPath`, or null if absent. */
export function getMockManagerAvatarPreview(path: string): string | null {
  return getMockAvatarMap().get(path) ?? null;
}

/** Removes a stored mock avatar preview (best-effort cleanup in dev/mock mode). */
export function deleteMockManagerAvatarPreview(path: string): void {
  getMockAvatarMap().delete(path);
}

export function getMockRepositories(): MockRepositories {
  const holder = globalThis as MockGlobal;
  holder[SINGLETON_KEY] ??= createMockRepositories();
  return holder[SINGLETON_KEY];
}

/** Puts the shared mock data (and its rate-limit logs) back to the seed state. */
export function resetMockData(): void {
  getMockRepositories().reset();
  getMockAvatarMap().clear();
  setMockSessionRole(null);
}
