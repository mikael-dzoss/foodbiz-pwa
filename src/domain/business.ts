import { z } from "zod";
import {
  MAX_BUSINESS_IMAGE_DATA_URL_LENGTH,
  MAX_BUSINESS_IMAGE_URL_LENGTH,
} from "./business-image";
import { isoDateTimeSchema, uuidSchema } from "./common";
import { timeZoneSchema, DEFAULT_TIMEZONE } from "./timezone";
import { leadTimeUnitSchema, leadTimeValueSchema } from "./lead-time";
import { hoursExceptionsSchema, weeklyHoursSchema } from "./opening-hours";
import { deliveryPostcodeAllowlistSchema } from "./delivery-postcode";
import { MAX_COLLECTION_POINT_FEE_CENTS } from "./collection-point";
import { guestNameSchema } from "./guest";
import { parseProductImageDataUrl } from "./product-image";

const openingHoursTextSchema = z.string().trim().max(500);

const socialUrlSchema = z
  .url({ protocol: /^https$/ })
  .optional()
  .or(z.literal(""));

/**
 * Structural check for a business image URL (http/https storage URL, empty string to clear, or
 * inline raster data URL used as a save-time candidate or in mock mode). Ownership and origin are
 * enforced server-side via
 * `isOwnBusinessImageUrl` in the Server Action.
 */
const businessImageUrlSchema = z
  .union([
    z.literal(""),
    z
      .string()
      .trim()
      .max(MAX_BUSINESS_IMAGE_URL_LENGTH)
      .pipe(z.url({ protocol: /^https?$/ })),
    z
      .string()
      .trim()
      .max(MAX_BUSINESS_IMAGE_DATA_URL_LENGTH)
      .regex(/^data:image\/(jpeg|png|webp|avif);base64,[A-Za-z0-9+/=]+$/, "Invalid image URL"),
  ])
  .optional()
  .nullable();

export const latitudeSchema = z
  .number()
  .min(-90, "Latitude must be between -90 and 90")
  .max(90, "Latitude must be between -90 and 90")
  .optional()
  .nullable();

export const longitudeSchema = z
  .number()
  .min(-180, "Longitude must be between -180 and 180")
  .max(180, "Longitude must be between -180 and 180")
  .optional()
  .nullable();

export function buildOpenStreetMapEmbedUrl(
  latitude: number,
  longitude: number,
  delta = 0.004,
): string {
  const minLng = Number((longitude - delta).toFixed(6));
  const minLat = Number((latitude - delta).toFixed(6));
  const maxLng = Number((longitude + delta).toFixed(6));
  const maxLat = Number((latitude + delta).toFixed(6));
  const lat = Number(latitude.toFixed(6));
  const lng = Number(longitude.toFixed(6));
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLng},${minLat},${maxLng},${maxLat}&layer=mapnik&marker=${lat},${lng}`;
}

export const businessSchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  currency: z.literal("EUR").default("EUR"),
  description: z.string().trim().max(500).optional(),
  phone: z.string().trim().optional(),
  email: z.string().trim().pipe(z.email()).optional().or(z.literal("")),
  whatsappNumber: z.string().trim().optional(),
  instagramUrl: socialUrlSchema,
  facebookUrl: socialUrlSchema,
  tiktokUrl: socialUrlSchema,
  address: z.string().trim().optional(),
  registrationNumber: z.string().trim().max(100).optional(),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  logoUrl: z.string().trim().optional().nullable(),
  bannerUrl: z.string().trim().optional().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export type Business = z.infer<typeof businessSchema>;

export const updateBusinessProfileSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  slug: z
    .string()
    .trim()
    .min(1, "Slug is required")
    .regex(/^[a-z0-9-]+$/, "Slug must contain only lowercase alphanumeric characters and hyphens"),
  description: z.string().trim().max(500, "Description must be 500 characters or less").optional(),
  phone: z.string().trim().optional(),
  email: z.string().trim().pipe(z.email("Invalid email")).optional().or(z.literal("")),
  whatsappNumber: z.string().trim().optional(),
  instagramUrl: socialUrlSchema,
  facebookUrl: socialUrlSchema,
  tiktokUrl: socialUrlSchema,
  address: z.string().trim().optional(),
  registrationNumber: z.string().trim().max(100).optional(),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  logoUrl: businessImageUrlSchema,
  bannerUrl: businessImageUrlSchema,
});

export type UpdateBusinessProfileInput = z.infer<typeof updateBusinessProfileSchema>;

export const businessMemberRoleSchema = z.enum(["owner", "manager", "staff"]);
export type BusinessMemberRole = z.infer<typeof businessMemberRoleSchema>;

export const manageableMemberRoleSchema = z.enum(["manager", "staff"]);
export type ManageableMemberRole = z.infer<typeof manageableMemberRoleSchema>;

/** Stable domain sub-codes attached to `ActionFailure.reason` for team member mutations (#522). */
export const MEMBER_ACTION_REASONS = {
  INVALID: "MEMBER_INVALID",
  NOT_FOUND: "MEMBER_NOT_FOUND",
  SELF_REMOVAL: "MEMBER_SELF_REMOVAL",
  LAST_OWNER: "MEMBER_LAST_OWNER",
  OWNER_ROLE_IMMUTABLE: "OWNER_ROLE_IMMUTABLE",
  OWNER_REQUIRED: "OWNER_REQUIRED",
} as const;

export type MemberActionReason = (typeof MEMBER_ACTION_REASONS)[keyof typeof MEMBER_ACTION_REASONS];

export type MemberRepoErrorCode =
  | "MEMBER_INVALID"
  | "MEMBER_NOT_FOUND"
  | "MEMBER_SELF_REMOVAL"
  | "MEMBER_LAST_OWNER"
  | "OWNER_ROLE_IMMUTABLE"
  | "INTERNAL_ERROR";

/** Typed repository error for team member role and removal operations with client-safe messages. */
export class MemberRepoError extends Error {
  readonly code: MemberRepoErrorCode;

  constructor(message: string, code: MemberRepoErrorCode = "INTERNAL_ERROR") {
    super(message);
    this.name = "MemberRepoError";
    this.code = code;
  }
}

export const changeMemberRoleInputSchema = z.object({
  memberId: uuidSchema,
  role: manageableMemberRoleSchema,
});
export type ChangeMemberRoleInput = z.infer<typeof changeMemberRoleInputSchema>;

export const removeMemberInputSchema = z.object({
  memberUserId: uuidSchema,
});
export type RemoveMemberInput = z.infer<typeof removeMemberInputSchema>;

export const MANAGER_AVATARS_BUCKET = "manager-avatars";
export const MAX_MANAGER_AVATAR_BYTES = 1 * 1024 * 1024; // 1 MB (1,048,576 bytes)
/** Base64 ceiling for a 1 MB raster image (`ceil(1048576 / 3) * 4` ≈ 1,398,104 + data URL prefix). */
export const MAX_MANAGER_AVATAR_DATA_URL_LENGTH = 1_450_000;
/** Private browser cache TTL (seconds) for immutable UUID-named avatar responses. */
export const MANAGER_AVATAR_CACHE_MAX_AGE_SECONDS = 3600;
export const MANAGER_AVATAR_ROUTE_PREFIX = "/manage/avatars/";
export const MANAGER_AVATAR_MAX_DIMENSION = 512;

export const ALLOWED_MANAGER_AVATAR_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type AllowedManagerAvatarMimeType = (typeof ALLOWED_MANAGER_AVATAR_MIME_TYPES)[number];

const LOWERCASE_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MANAGER_AVATAR_FILE_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;

/** Per-manager display name; reuses canonical guest name rules (trimmed, collapsed, NFC, 2–50 chars). */
export const managerDisplayNameSchema = guestNameSchema;

/** Storage object path inside the private `manager-avatars` bucket: `<userId>/<uuid>.<ext>`. */
export const managerAvatarPathSchema = z
  .string()
  .max(255)
  .refine((value) => {
    if (value.indexOf("/") !== 36) return false;
    return (
      LOWERCASE_UUID_REGEX.test(value.slice(0, 36)) &&
      MANAGER_AVATAR_FILE_REGEX.test(value.slice(37))
    );
  }, "Invalid avatar path");

/** Builds and validates `<userId>/<id>.<extension>` under the user's canonical lowercase UUID folder. */
export function buildManagerAvatarPath(userId: string, id: string, extension: string): string {
  return managerAvatarPathSchema.parse(
    `${userId.toLowerCase()}/${id.toLowerCase()}.${extension.toLowerCase()}`,
  );
}

/** Builds the stable same-origin authenticated Route Handler URL for a validated avatar path. */
export function buildManagerAvatarUrl(avatarPath: string): string {
  return `${MANAGER_AVATAR_ROUTE_PREFIX}${managerAvatarPathSchema.parse(avatarPath)}`;
}

/** Returns true iff `path` is a valid object path inside `userId`'s own `manager-avatars` folder. */
export function isOwnManagerAvatarPath(
  path: string | null | undefined,
  userId: string,
): path is string {
  if (!path || !userId) return false;
  const folder = userId.toLowerCase();
  if (!LOWERCASE_UUID_REGEX.test(folder)) return false;
  return managerAvatarPathSchema.safeParse(path).success && path.startsWith(`${folder}/`);
}

/** Returns the stable `/manage/avatars/...` URL when `avatarPath` belongs to `userId`, else `null`. */
export function getMemberAvatarUrl(
  avatarPath: string | null | undefined,
  userId: string,
): string | null {
  return isOwnManagerAvatarPath(avatarPath, userId) ? buildManagerAvatarUrl(avatarPath) : null;
}

export type ParsedManagerAvatar =
  | {
      ok: true;
      mimeType: AllowedManagerAvatarMimeType;
      extension: string;
      bytes: Uint8Array;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Validates a base64 manager avatar data URL by reusing `parseProductImageDataUrl` (MIME + magic
 * bytes) and enforcing the tighter `manager-avatars` bucket rules (JPEG/PNG/WebP, max 1 MB).
 */
export function parseManagerAvatarDataUrl(base64Data: string): ParsedManagerAvatar {
  const parsed = parseProductImageDataUrl(base64Data);
  if (!parsed.ok) return parsed;
  if (
    !ALLOWED_MANAGER_AVATAR_MIME_TYPES.includes(parsed.mimeType as AllowedManagerAvatarMimeType)
  ) {
    return {
      ok: false,
      error: `Unsupported image format (${parsed.mimeType}). Allowed formats: ${ALLOWED_MANAGER_AVATAR_MIME_TYPES.join(", ")}.`,
    };
  }
  if (parsed.bytes.byteLength > MAX_MANAGER_AVATAR_BYTES) {
    return {
      ok: false,
      error: `Image exceeds maximum allowed size of 1 MB (${parsed.bytes.byteLength} bytes).`,
    };
  }
  return {
    ok: true,
    mimeType: parsed.mimeType as AllowedManagerAvatarMimeType,
    extension: parsed.extension,
    bytes: parsed.bytes,
  };
}

export const updateManagerDisplayNameSchema = z.object({
  displayName: managerDisplayNameSchema.nullable(),
});
export type UpdateManagerDisplayNameInput = z.infer<typeof updateManagerDisplayNameSchema>;

export const uploadManagerAvatarSchema = z.object({
  base64Data: z
    .string()
    .min(1, "Image file is required")
    .max(MAX_MANAGER_AVATAR_DATA_URL_LENGTH, "Image exceeds maximum allowed size of 1 MB"),
});
export type UploadManagerAvatarInput = z.infer<typeof uploadManagerAvatarSchema>;

/** Derives 1–2 uppercase initials (code-point safe) for a manager avatar fallback. */
export function getManagerInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return "M";
  const first = [...parts[0]][0] ?? "M";
  if (parts.length === 1) return first.toUpperCase();
  const last = [...parts[parts.length - 1]][0] ?? "";
  return `${first}${last}`.toUpperCase();
}

export const businessMemberSchema = z
  .object({
    id: uuidSchema,
    businessId: uuidSchema,
    userId: uuidSchema,
    role: businessMemberRoleSchema,
    displayName: managerDisplayNameSchema.nullable().default(null),
    avatarPath: managerAvatarPathSchema.nullable().default(null),
    createdAt: isoDateTimeSchema,
  })
  .superRefine((member, ctx) => {
    if (member.avatarPath !== null && !isOwnManagerAvatarPath(member.avatarPath, member.userId)) {
      ctx.addIssue({
        code: "custom",
        path: ["avatarPath"],
        message: "Avatar path must belong to the member's own folder",
      });
    }
  });

export type BusinessMember = z.infer<typeof businessMemberSchema>;

export const dateFormatSchema = z.enum(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]);
export type DateFormat = z.infer<typeof dateFormatSchema>;

export const businessSettingsSchema = z.object({
  id: uuidSchema.optional(),
  businessId: uuidSchema,
  currency: z.literal("EUR").default("EUR"),
  dateFormat: dateFormatSchema.default("DD/MM/YYYY"),
  lowStockThreshold: z.number().int().min(0).default(5),
  taxPercentage: z.number().min(0).max(100).default(0),
  notifications: z.boolean().default(true),

  // Ordering settings (#71)
  acceptingOrders: z.boolean().default(true),
  serviceTypes: z
    .object({
      /** Store pickup (the shop itself). */
      pickup: z.boolean().default(true),
      standardDelivery: z.boolean().default(true),
      /** Offered only while enabled AND at least one active collection point exists. */
      collectionPoint: z.boolean().default(false),
      dineIn: z.boolean().default(true),
    })
    .default({ pickup: true, standardDelivery: true, collectionPoint: false, dineIn: true }),
  openingHours: openingHoursTextSchema.optional().default(""),
  weeklyHours: weeklyHoursSchema.nullable().optional(),
  hoursExceptions: hoursExceptionsSchema.optional(),
  orderTimingAsap: z.boolean().default(true),
  orderTimingScheduled: z.boolean().default(true),
  orderTimingTimeOptional: z.boolean().default(true),
  deliveryFee: z.number().int().min(0).default(0), // cents
  collectionPointFeeOverrideEnabled: z.boolean().default(false),
  collectionPointFeeOverrideCents: z
    .number()
    .int()
    .min(0)
    .max(MAX_COLLECTION_POINT_FEE_CENTS)
    .default(0),
  minOrderAmount: z.number().int().min(0).default(0), // cents
  deliveryPostcodeAllowlist: deliveryPostcodeAllowlistSchema.optional(),
  leadTimeValue: leadTimeValueSchema.default(1),
  leadTimeUnit: leadTimeUnitSchema.default("business_days"),
  // Operating time zone (#168): every date is computed and shown in it
  timezone: timeZoneSchema.default(DEFAULT_TIMEZONE),

  // Payment settings (#72)
  revolutRevtag: z.string().trim().optional().default(""),
  weroIdentifier: z.string().trim().optional().default(""),
  paymentMethods: z
    .object({
      cash: z.boolean().default(true),
      card: z.boolean().default(false),
      revolut: z.boolean().default(true),
      wero: z.boolean().default(true),
    })
    .default({ cash: true, card: false, revolut: true, wero: true }),
  paymentInstructionsEn: z.string().trim().max(1000).optional().default(""),
  paymentInstructionsFr: z.string().trim().max(1000).optional().default(""),

  // Notifications & sound (#74)
  inAppAlerts: z.boolean().default(true),
  soundAlerts: z.boolean().default(true),
});

export type BusinessSettings = z.infer<typeof businessSettingsSchema>;

export const updateOrderingSettingsSchema = z
  .object({
    acceptingOrders: z.boolean(),
    serviceTypes: z.object({
      pickup: z.boolean(),
      standardDelivery: z.boolean(),
      collectionPoint: z.boolean(),
      dineIn: z.boolean(),
    }),
    openingHours: openingHoursTextSchema.optional().default(""),
    orderTimingAsap: z.boolean().default(true),
    orderTimingScheduled: z.boolean().default(true),
    orderTimingTimeOptional: z.boolean().default(true),
    deliveryFee: z.number().int().min(0, "Delivery fee must be 0 or positive").default(0),
    collectionPointFeeOverrideEnabled: z.boolean().default(false),
    collectionPointFeeOverrideCents: z
      .number()
      .int()
      .min(0)
      .max(MAX_COLLECTION_POINT_FEE_CENTS)
      .default(0),
    minOrderAmount: z
      .number()
      .int()
      .min(0, "Minimum order amount must be 0 or positive")
      .default(0),
    deliveryPostcodeAllowlist: deliveryPostcodeAllowlistSchema.optional(),
    leadTimeValue: leadTimeValueSchema.default(1),
    leadTimeUnit: leadTimeUnitSchema.default("business_days"),
    timezone: timeZoneSchema.default(DEFAULT_TIMEZONE),
  })
  .refine(
    (data) =>
      data.serviceTypes.pickup ||
      data.serviceTypes.standardDelivery ||
      data.serviceTypes.collectionPoint ||
      data.serviceTypes.dineIn,
    {
      error: "At least one service type must be enabled",
      path: ["serviceTypes"],
    },
  );

export type UpdateOrderingSettingsInput = z.infer<typeof updateOrderingSettingsSchema>;

export const updateOpeningHoursSchema = z.object({
  weeklyHours: weeklyHoursSchema.nullable(),
  hoursExceptions: hoursExceptionsSchema.optional(),
  openingHours: openingHoursTextSchema.optional(),
});

export type UpdateOpeningHoursInput = z.infer<typeof updateOpeningHoursSchema>;

export const updateHoursExceptionsSchema = z.object({
  hoursExceptions: hoursExceptionsSchema,
});

export type UpdateHoursExceptionsInput = z.infer<typeof updateHoursExceptionsSchema>;

export const updatePaymentSettingsSchema = z
  .object({
    revolutRevtag: z.string().trim().optional().default(""),
    weroIdentifier: z.string().trim().optional().default(""),
    paymentMethods: z.object({
      cash: z.boolean(),
      card: z.boolean(),
      revolut: z.boolean(),
      wero: z.boolean(),
    }),
    paymentInstructionsEn: z.string().trim().max(1000).optional().default(""),
    paymentInstructionsFr: z.string().trim().max(1000).optional().default(""),
  })
  .refine(
    (data) =>
      data.paymentMethods.cash ||
      data.paymentMethods.card ||
      data.paymentMethods.revolut ||
      data.paymentMethods.wero,
    {
      error: "At least one payment option must be enabled",
      path: ["paymentMethods"],
    },
  );

export type UpdatePaymentSettingsInput = z.infer<typeof updatePaymentSettingsSchema>;

export const updateInventoryFinanceSettingsSchema = z.object({
  lowStockThreshold: z
    .number()
    .int("Low-stock threshold must be an integer")
    .min(0, "Low-stock threshold must be 0 or greater")
    .default(5),
  taxPercentage: z
    .number()
    .min(0, "Tax percentage must be at least 0")
    .max(100, "Tax percentage cannot exceed 100")
    .default(0),
  currency: z.literal("EUR").default("EUR"),
  dateFormat: dateFormatSchema.default("DD/MM/YYYY"),
});

export type UpdateInventoryFinanceSettingsInput = z.infer<
  typeof updateInventoryFinanceSettingsSchema
>;

export const updateNotificationSettingsSchema = z.object({
  notifications: z.boolean().default(true),
  inAppAlerts: z.boolean().default(true),
  soundAlerts: z.boolean().default(true),
});

export type UpdateNotificationSettingsInput = z.infer<typeof updateNotificationSettingsSchema>;

/** Delivery service is on when either delivery method is enabled. */
export function isDeliveryEnabled(
  serviceTypes: Pick<BusinessSettings["serviceTypes"], "standardDelivery" | "collectionPoint">,
): boolean {
  return serviceTypes.standardDelivery || serviceTypes.collectionPoint;
}
