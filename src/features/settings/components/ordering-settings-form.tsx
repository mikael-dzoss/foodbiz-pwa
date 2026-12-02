"use client";

import Link from "next/link";
import { startTransition, useActionState, useRef, useState, type FormEvent } from "react";
import {
  ChevronRight,
  Clock,
  Truck,
  ShoppingBag,
  Store,
  AlertCircle,
  MapPin,
  Layers,
  X,
} from "lucide-react";
import type { BusinessSettings } from "@/domain/business";
import { deliveryPostcodeAllowlistEntrySchema } from "@/domain/delivery-postcode";
import { formatLeadTime, leadTimeUnitSchema, type LeadTimeUnit } from "@/domain/lead-time";
import type { SettingsDictionary } from "@/domain/i18n";
import { SELECTABLE_TIMEZONES } from "@/domain/timezone";
import { SoonBadge } from "@/components/feedback";
import {
  ActionBar,
  Alert,
  Badge,
  Button,
  Field,
  Input,
  NativeSelect,
  Switch,
  Textarea,
  useToast,
} from "@/components/ui";
import { MAX_COLLECTION_POINT_FEE_CENTS } from "@/domain/collection-point";
import { formatMoney } from "@/domain/formatting/money";
import { updateOrderingSettingsAction } from "../actions";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { useManagerLocale } from "@/components/i18n";
import { interpolate } from "@/domain/i18n";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface OrderingSettingsFormProps {
  settings: BusinessSettings;
  shopAddress?: string | null;
  activeCollectionPointCount?: number;
  dict: SettingsDictionary;
  locale?: "en" | "fr";
}

export function OrderingSettingsForm({
  settings,
  shopAddress = null,
  activeCollectionPointCount = 0,
  dict,
  locale = "en",
}: OrderingSettingsFormProps) {
  const { showToast, showError } = useToast();
  const { locale: managerLocale, dict: managerDict } = useManagerLocale();
  const x = managerDict.settingsExtra;
  type SaveResult = Awaited<ReturnType<typeof updateOrderingSettingsAction>> | null;
  const [dismissed, setDismissed] = useState<SaveResult>(null);

  // 1. Store acceptance status
  const [acceptingOrders, setAcceptingOrders] = useState(settings.acceptingOrders ?? true);

  // 2. Service types
  const [pickup, setPickup] = useState(settings.serviceTypes?.pickup ?? true);
  const [standardDelivery, setStandardDelivery] = useState(
    settings.serviceTypes?.standardDelivery ?? true,
  );
  const [collectionPoint, setCollectionPoint] = useState(
    settings.serviceTypes?.collectionPoint ?? false,
  );
  const [dineIn, setDineIn] = useState(settings.serviceTypes?.dineIn ?? true);

  // 3. Opening hours (optional)
  const [openingHours, setOpeningHours] = useState(settings.openingHours ?? "");

  // 4. Order timing & scheduling
  const [orderTimingAsap, setOrderTimingAsap] = useState(settings.orderTimingAsap ?? true);
  const [orderTimingScheduled, setOrderTimingScheduled] = useState(
    settings.orderTimingScheduled ?? true,
  );
  const [orderTimingTimeOptional, setOrderTimingTimeOptional] = useState(
    settings.orderTimingTimeOptional ?? true,
  );

  // 5. Delivery parameters (in euros string for input, converted to cents for action)
  const [deliveryFeeEuros, setDeliveryFeeEuros] = useState(
    ((settings.deliveryFee ?? 0) / 100).toFixed(2),
  );
  const [minOrderEuros, setMinOrderEuros] = useState(
    ((settings.minOrderAmount ?? 0) / 100).toFixed(2),
  );
  const [collectionPointFeeOverrideEnabled, setCollectionPointFeeOverrideEnabled] = useState(
    settings.collectionPointFeeOverrideEnabled ?? false,
  );
  const [collectionPointFeeOverrideEuros, setCollectionPointFeeOverrideEuros] = useState(
    ((settings.collectionPointFeeOverrideCents ?? 0) / 100).toFixed(2),
  );
  const [lastValidCollectionPointFeeOverrideCents, setLastValidCollectionPointFeeOverrideCents] =
    useState(settings.collectionPointFeeOverrideCents ?? 0);
  const [collectionPointFeeInputError, setCollectionPointFeeInputError] = useState<string | null>(
    null,
  );

  // 6. Preparation lead time (#225)
  const [leadTimeValue, setLeadTimeValue] = useState(String(settings.leadTimeValue ?? 1));
  const [leadTimeUnit, setLeadTimeUnit] = useState<LeadTimeUnit>(
    settings.leadTimeUnit ?? "business_days",
  );
  const parsedLeadTimeValue = Number.parseInt(leadTimeValue, 10);
  const leadTimePreview =
    Number.isInteger(parsedLeadTimeValue) && parsedLeadTimeValue >= 1
      ? formatLeadTime({ value: parsedLeadTimeValue, unit: leadTimeUnit }, locale)
      : null;

  // 7. Business time zone (#168)
  const [timezone, setTimezone] = useState(settings.timezone);
  const timezoneOptions = SELECTABLE_TIMEZONES.includes(
    timezone as (typeof SELECTABLE_TIMEZONES)[number],
  )
    ? SELECTABLE_TIMEZONES
    : [timezone, ...SELECTABLE_TIMEZONES];

  // 8. Delivery postcode allowlist (#378)
  const [deliveryPostcodeAllowlist, setDeliveryPostcodeAllowlist] = useState<string[]>(
    () => settings.deliveryPostcodeAllowlist ?? [],
  );
  const [postcodeDraft, setPostcodeDraft] = useState("");
  const [postcodeInputError, setPostcodeInputError] = useState<string | null>(null);
  const [postcodeAnnouncement, setPostcodeAnnouncement] = useState("");
  const postcodeInputRef = useRef<HTMLInputElement>(null);

  // Errors

  const handleDiscard = () => {
    setAcceptingOrders(settings.acceptingOrders ?? true);
    setPickup(settings.serviceTypes?.pickup ?? true);
    setStandardDelivery(settings.serviceTypes?.standardDelivery ?? true);
    setCollectionPoint(settings.serviceTypes?.collectionPoint ?? false);
    setDineIn(settings.serviceTypes?.dineIn ?? true);
    setOpeningHours(settings.openingHours ?? "");
    setOrderTimingAsap(settings.orderTimingAsap ?? true);
    setOrderTimingScheduled(settings.orderTimingScheduled ?? true);
    setOrderTimingTimeOptional(settings.orderTimingTimeOptional ?? true);
    setDeliveryFeeEuros(((settings.deliveryFee ?? 0) / 100).toFixed(2));
    setMinOrderEuros(((settings.minOrderAmount ?? 0) / 100).toFixed(2));
    setCollectionPointFeeOverrideEnabled(settings.collectionPointFeeOverrideEnabled ?? false);
    setCollectionPointFeeOverrideEuros(
      ((settings.collectionPointFeeOverrideCents ?? 0) / 100).toFixed(2),
    );
    setLastValidCollectionPointFeeOverrideCents(settings.collectionPointFeeOverrideCents ?? 0);
    setCollectionPointFeeInputError(null);
    setLeadTimeValue(String(settings.leadTimeValue ?? 1));
    setLeadTimeUnit(settings.leadTimeUnit ?? "business_days");
    setTimezone(settings.timezone);
    setDeliveryPostcodeAllowlist(settings.deliveryPostcodeAllowlist ?? []);
    setPostcodeDraft("");
    setPostcodeInputError(null);
    setPostcodeAnnouncement("");
    setDismissed(result);
    showToast(x.discarded);
  };

  const handleAddPostcode = () => {
    const trimmed = postcodeDraft.trim();
    if (!trimmed) {
      setPostcodeInputError(dict.ordering.postcodeAllowlistInvalidError);
      return;
    }
    const parsed = deliveryPostcodeAllowlistEntrySchema.safeParse(trimmed);
    if (!parsed.success) {
      setPostcodeInputError(dict.ordering.postcodeAllowlistInvalidError);
      return;
    }
    if (deliveryPostcodeAllowlist.includes(parsed.data)) {
      setPostcodeInputError(dict.ordering.postcodeAllowlistDuplicateError);
      return;
    }
    setDeliveryPostcodeAllowlist((prev) => [...prev, parsed.data]);
    setPostcodeAnnouncement(
      interpolate(dict.ordering.postcodeAllowlistAdded, { postcode: parsed.data }),
    );
    setPostcodeDraft("");
    setPostcodeInputError(null);
  };

  const handleRemovePostcode = (entry: string) => {
    setDeliveryPostcodeAllowlist((prev) => prev.filter((item) => item !== entry));
    setPostcodeAnnouncement(
      interpolate(dict.ordering.postcodeAllowlistRemoved, { postcode: entry }),
    );
    postcodeInputRef.current?.focus();
  };

  const activeServiceCount = [pickup, standardDelivery, collectionPoint, dineIn].filter(
    Boolean,
  ).length;
  const collectionPointFeeError = interpolate(managerDict.settings.collectionPoints.errorFee, {
    max: formatMoney(MAX_COLLECTION_POINT_FEE_CENTS, managerLocale),
  });

  const [result, formAction, isPending] = useActionState(async (): Promise<SaveResult> => {
    // Client check: at least one service type must be enabled
    if (!pickup && !standardDelivery && !collectionPoint && !dineIn) {
      showError(x.atLeastOneMode);
      return {
        ok: false,
        code: "VALIDATION",
        message: x.atLeastOneMode,
        fieldErrors: { serviceTypes: [x.atLeastOneMode] },
      };
    }

    const collectionPointFeeInput = collectionPointFeeOverrideEuros.trim();
    const collectionPointFeeEuros = Number(collectionPointFeeInput);
    const collectionPointFeeCents = Math.round(collectionPointFeeEuros * 100);
    if (
      collectionPointFeeOverrideEnabled &&
      (!collectionPointFeeInput ||
        !Number.isFinite(collectionPointFeeEuros) ||
        collectionPointFeeCents < 0 ||
        collectionPointFeeCents > MAX_COLLECTION_POINT_FEE_CENTS)
    ) {
      showError(collectionPointFeeError);
      return {
        ok: false,
        code: "VALIDATION",
        message: collectionPointFeeError,
        fieldErrors: { collectionPointFeeOverrideCents: [collectionPointFeeError] },
      };
    }

    const trimmedPostcodeDraft = postcodeDraft.trim();
    let nextAllowlist = deliveryPostcodeAllowlist;
    if (trimmedPostcodeDraft.length > 0) {
      const parsedDraft = deliveryPostcodeAllowlistEntrySchema.safeParse(trimmedPostcodeDraft);
      if (!parsedDraft.success) {
        setPostcodeInputError(dict.ordering.postcodeAllowlistInvalidError);
        showError(dict.ordering.postcodeAllowlistInvalidError);
        return {
          ok: false,
          code: "VALIDATION",
          message: dict.ordering.postcodeAllowlistInvalidError,
          fieldErrors: {
            deliveryPostcodeAllowlist: [dict.ordering.postcodeAllowlistInvalidError],
          },
        };
      }
      if (!deliveryPostcodeAllowlist.includes(parsedDraft.data)) {
        nextAllowlist = [...deliveryPostcodeAllowlist, parsedDraft.data];
        setDeliveryPostcodeAllowlist(nextAllowlist);
      }
      setPostcodeDraft("");
      setPostcodeInputError(null);
    }

    const deliveryFeeCents = Math.round((parseFloat(deliveryFeeEuros) || 0) * 100);
    const minOrderCents = Math.round((parseFloat(minOrderEuros) || 0) * 100);
    const collectionPointFeeOverrideCents = collectionPointFeeOverrideEnabled
      ? collectionPointFeeCents
      : lastValidCollectionPointFeeOverrideCents;

    const res = await updateOrderingSettingsAction({
      acceptingOrders,
      serviceTypes: {
        pickup,
        standardDelivery,
        collectionPoint,
        dineIn,
      },
      openingHours,
      orderTimingAsap,
      orderTimingScheduled,
      orderTimingTimeOptional,
      deliveryFee: deliveryFeeCents,
      minOrderAmount: minOrderCents,
      collectionPointFeeOverrideEnabled,
      collectionPointFeeOverrideCents,
      leadTimeValue: parsedLeadTimeValue,
      leadTimeUnit,
      timezone,
      deliveryPostcodeAllowlist: nextAllowlist,
    });

    if (res.ok) {
      showToast(dict.ordering.saveSuccess);
    } else {
      if (res.fieldErrors?.collectionPointFeeOverrideCents) {
        showError(collectionPointFeeError);
        return {
          ...res,
          message: collectionPointFeeError,
          fieldErrors: {
            ...res.fieldErrors,
            collectionPointFeeOverrideCents: [collectionPointFeeError],
          },
        };
      }
      showError(actionErrorMessage(res, managerLocale));
    }
    return res;
  }, null);
  const errors: Record<string, string[]> =
    result && result !== dismissed && !result.ok ? (result.fieldErrors ?? {}) : {};
  const savedCollectionPoint =
    result && result !== dismissed && result.ok
      ? result.data.serviceTypes.collectionPoint
      : (settings.serviceTypes?.collectionPoint ?? false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    // Keep controlled Radix switches from being reset to mount values by React 19's automatic form.reset().
    event.preventDefault();
    startTransition(() => formAction());
  };

  return (
    <form
      action={formAction}
      onSubmit={handleSubmit}
      className="mx-auto w-full max-w-md px-4 py-6 pb-32"
      data-testid="ordering-settings-form"
    >
      <SettingsSubpageHeader
        backHref="/manage/settings"
        backLabel={interpolate(managerDict.common.backTo, { destination: dict.title })}
        title={dict.ordering.title}
        description={dict.ordering.description}
      />

      {/* Section 1: Store Acceptance Status */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.ordering.statusSection}
        </h2>
        <div className="border-border bg-card rounded-2xl border p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-foreground text-sm font-semibold">
                  {dict.ordering.acceptingOrdersLabel}
                </span>
                <span
                  data-testid="store-status-badge"
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    acceptingOrders
                      ? "bg-primary-soft text-primary-soft-foreground"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {acceptingOrders ? "Live / Accepting" : "Paused"}
                </span>
              </div>
              <p className="text-body-sm text-muted-foreground mt-1">
                {dict.ordering.acceptingOrdersDesc}
              </p>
            </div>
            <Switch
              checked={acceptingOrders}
              onCheckedChange={setAcceptingOrders}
              data-testid="switch-accepting-orders"
              aria-label={dict.ordering.acceptingOrdersLabel}
            />
          </div>
        </div>
      </div>

      {/* Section 2: Fulfilment */}
      <div className="mb-6">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <h2 className="text-label-sm text-muted-foreground tracking-wider uppercase">
            {dict.ordering.serviceTypesSection}
          </h2>
          <Badge
            variant="completed"
            data-testid="fulfilment-active-count"
            className="rounded-full tabular-nums"
          >
            {interpolate(x.activeOfThree, { count: activeServiceCount })}
          </Badge>
        </div>
        <div className="border-border bg-card divide-border divide-y rounded-2xl border shadow-2xs">
          {/* Row 1: Store pickup */}
          <div
            data-testid="fulfilment-row-pickup"
            className="flex items-start justify-between gap-4 p-4"
          >
            <div className="flex min-w-0 items-start gap-3">
              <div className="bg-primary-soft text-primary-soft-foreground mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <Store className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="text-foreground text-label-md block">
                  {dict.ordering.pickupLabel}
                </span>
                <span
                  data-testid="pickup-shop-address"
                  className={
                    shopAddress?.trim()
                      ? "text-body-sm text-muted-foreground mt-0.5 block wrap-anywhere"
                      : "text-body-sm text-muted-foreground mt-0.5 block italic"
                  }
                >
                  {shopAddress?.trim() || dict.ordering.pickupNoAddress}
                </span>
              </div>
            </div>
            <Switch
              checked={pickup}
              onCheckedChange={setPickup}
              data-testid="switch-service-pickup"
              aria-label={dict.ordering.pickupLabel}
            />
          </div>

          {/* Row 2: Standard delivery (switch + fee & minimum order inputs) */}
          <div data-testid="fulfilment-row-standard-delivery" className="p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="bg-primary-soft text-primary-soft-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                  <Truck className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-foreground text-label-md min-w-0">
                  {dict.ordering.deliveryLabel}
                </span>
              </div>
              <Switch
                checked={standardDelivery}
                onCheckedChange={setStandardDelivery}
                data-testid="switch-service-standard-delivery"
                aria-label={dict.ordering.deliveryLabel}
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5">
              <Field
                id="delivery-fee-input"
                label={dict.ordering.deliveryFeeLabel}
                error={errors.deliveryFee?.[0]}
                className="row-span-3 grid min-w-0 grid-rows-subgrid items-end"
              >
                {(control) => (
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="text-muted-foreground pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-medium"
                    >
                      €
                    </span>
                    <Input
                      {...control}
                      data-testid="input-delivery-fee"
                      type="number"
                      step="0.10"
                      min="0"
                      value={deliveryFeeEuros}
                      onChange={(e) => setDeliveryFeeEuros(e.target.value)}
                      className="h-11 rounded-xl py-2 pr-3 pl-8 font-mono tabular-nums"
                    />
                  </div>
                )}
              </Field>

              <Field
                id="min-order-input"
                label={dict.ordering.minOrderLabel}
                error={errors.minOrderAmount?.[0]}
                className="row-span-3 grid min-w-0 grid-rows-subgrid items-end"
              >
                {(control) => (
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="text-muted-foreground pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-medium"
                    >
                      €
                    </span>
                    <Input
                      {...control}
                      aria-describedby={[control["aria-describedby"], "min-order-helper"]
                        .filter(Boolean)
                        .join(" ")}
                      data-testid="input-min-order"
                      type="number"
                      step="0.50"
                      min="0"
                      value={minOrderEuros}
                      onChange={(e) => setMinOrderEuros(e.target.value)}
                      className="h-11 rounded-xl py-2 pr-3 pl-8 font-mono tabular-nums"
                    />
                  </div>
                )}
              </Field>
            </div>
            <p
              id="min-order-helper"
              data-testid="min-order-helper"
              className="text-body-sm text-muted-foreground mt-2"
            >
              {dict.ordering.minOrderHelper}
            </p>
          </div>

          {/* Row 3: Collection points (#385, #416) */}
          <div data-testid="fulfilment-row-collection-points" className="p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="bg-primary-soft text-primary-soft-foreground mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                  <MapPin className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <span className="text-foreground text-label-md block">
                    {dict.collectionPoints.title}
                  </span>
                  <span
                    data-testid="collection-points-active-count"
                    className="text-body-sm text-muted-foreground mt-0.5 block tabular-nums"
                  >
                    {interpolate(
                      activeCollectionPointCount <= 1
                        ? dict.collectionPoints.activeCountOne
                        : dict.collectionPoints.activeCountOther,
                      { count: activeCollectionPointCount },
                    )}
                  </span>
                  <Link
                    href="/manage/settings/collection-points"
                    aria-label={dict.collectionPoints.manageAria}
                    data-testid="link-collection-points"
                    className="text-primary focus-visible:ring-ring -ml-1 inline-flex min-h-11 items-center gap-0.5 rounded-lg px-1 text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <span>{dict.collectionPoints.manageAction}</span>
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </div>
              <Switch
                checked={collectionPoint}
                onCheckedChange={setCollectionPoint}
                data-testid="switch-service-collection-point"
                aria-label={dict.collectionPoints.title}
              />
            </div>

            <div className="bg-muted/40 mt-3 rounded-xl p-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span className="text-label-md text-foreground block">
                    {dict.ordering.sharedCollectionPointFeeLabel}
                  </span>
                  <span className="text-body-sm text-muted-foreground mt-0.5 block">
                    {dict.ordering.sharedCollectionPointFeeDesc}
                  </span>
                </div>
                <Switch
                  checked={collectionPointFeeOverrideEnabled}
                  onCheckedChange={setCollectionPointFeeOverrideEnabled}
                  data-testid="switch-collection-point-fee-override"
                  aria-label={dict.ordering.sharedCollectionPointFeeLabel}
                />
              </div>
              <Field
                id="collection-point-fee-override-input"
                label={dict.ordering.sharedCollectionPointFeeAmountLabel}
                error={
                  collectionPointFeeOverrideEnabled
                    ? (collectionPointFeeInputError ?? errors.collectionPointFeeOverrideCents?.[0])
                    : undefined
                }
                hint={dict.ordering.sharedCollectionPointFeeAmountHelper}
                required={collectionPointFeeOverrideEnabled}
                className="mt-3"
              >
                {(control) => (
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="text-muted-foreground pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-medium"
                    >
                      €
                    </span>
                    <Input
                      {...control}
                      data-testid="input-collection-point-fee-override"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      required={collectionPointFeeOverrideEnabled}
                      disabled={!collectionPointFeeOverrideEnabled}
                      value={collectionPointFeeOverrideEuros}
                      onInvalid={(event) => {
                        event.preventDefault();
                        setCollectionPointFeeInputError(collectionPointFeeError);
                      }}
                      onChange={(event) => {
                        setCollectionPointFeeOverrideEuros(event.target.value);
                        setCollectionPointFeeInputError(null);
                        if (
                          event.currentTarget.value.trim() &&
                          event.currentTarget.validity.valid
                        ) {
                          setLastValidCollectionPointFeeOverrideCents(
                            Math.round(Number(event.currentTarget.value) * 100),
                          );
                        }
                      }}
                      className="h-11 rounded-xl py-2 pr-3 pl-8 font-mono tabular-nums"
                    />
                  </div>
                )}
              </Field>
            </div>

            {collectionPoint && activeCollectionPointCount === 0 && (
              <Alert tone="warning" data-testid="collection-points-empty-warning" className="mt-3">
                <p>{dict.collectionPoints.emptyServiceWarning}</p>
                {savedCollectionPoint ? (
                  <Link
                    href="/manage/settings/collection-points?action=new"
                    data-testid="link-add-collection-point"
                    className="focus-visible:ring-ring mt-1 inline-flex min-h-11 items-center font-semibold underline underline-offset-2 focus-visible:ring-2 focus-visible:outline-none"
                  >
                    {dict.collectionPoints.addPointLink}
                  </Link>
                ) : (
                  <p
                    data-testid="collection-points-save-first-hint"
                    className="text-label-md mt-1.5"
                  >
                    {dict.collectionPoints.saveBeforeAddingPoint}
                  </p>
                )}
              </Alert>
            )}
          </div>

          {/* Row 4: Dine-in */}
          <div
            data-testid="fulfilment-row-dinein"
            className="flex items-start justify-between gap-4 p-4"
          >
            <div className="flex min-w-0 items-start gap-3">
              <div className="bg-primary-soft text-primary-soft-foreground mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="text-foreground text-label-md block">
                  {dict.ordering.dineInLabel}
                </span>
                <span className="text-body-sm text-muted-foreground mt-0.5 block">
                  {dict.ordering.dineInDesc}
                </span>
              </div>
            </div>
            <Switch
              checked={dineIn}
              onCheckedChange={setDineIn}
              data-testid="switch-service-dinein"
              aria-label={dict.ordering.dineInLabel}
            />
          </div>
        </div>
        {errors.serviceTypes && (
          <p className="text-destructive mt-1.5 flex items-center gap-1 px-1 text-xs font-medium">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{errors.serviceTypes[0]}</span>
          </p>
        )}
      </div>

      {/* Section 3: Opening Hours (Optional) */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.ordering.hoursSection}
        </h2>
        <div className="border-border bg-card rounded-2xl border p-4 shadow-2xs">
          <div className="flex items-start gap-3">
            <div className="bg-muted text-muted-foreground mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
              <Clock className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <Field
                id="opening-hours-input"
                label={dict.ordering.hoursLabel}
                hint={dict.ordering.hoursHelper}
                hintPosition="above"
              >
                <Textarea
                  data-testid="input-opening-hours"
                  rows={2}
                  value={openingHours}
                  onChange={(e) => setOpeningHours(e.target.value)}
                  placeholder={x.hoursPlaceholder}
                  className="min-h-0 rounded-xl py-2"
                />
              </Field>
              <p className="text-muted-foreground mt-1 text-xs">{x.hoursEmptyHint}</p>
              {settings.weeklyHours && (
                <p
                  className="text-muted-foreground mt-1 text-xs"
                  data-testid="structured-hours-active-hint"
                >
                  {dict.openingHours.structuredActiveHint}
                </p>
              )}
              <Link
                href="/manage/settings/opening-hours"
                data-testid="link-manage-opening-hours"
                className="text-primary focus-visible:ring-ring mt-1 inline-flex min-h-9 items-center rounded text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
              >
                {dict.openingHours.manageStructuredLink}
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Section 4: Order Timing */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.ordering.timingSection}
        </h2>
        <div className="border-border bg-card divide-border divide-y rounded-2xl border shadow-2xs">
          {/* ASAP Orders */}
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <span className="text-foreground block text-sm font-semibold">
                {dict.ordering.asapLabel}
              </span>
              <span className="text-body-sm text-muted-foreground block truncate">
                {dict.ordering.asapDesc}
              </span>
            </div>
            <Switch
              checked={orderTimingAsap}
              onCheckedChange={setOrderTimingAsap}
              data-testid="switch-timing-asap"
              aria-label={dict.ordering.asapLabel}
            />
          </div>

          {/* Scheduled Orders */}
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <span className="text-foreground block text-sm font-semibold">
                {dict.ordering.scheduledLabel}
              </span>
              <span className="text-body-sm text-muted-foreground block truncate">
                {dict.ordering.scheduledDesc}
              </span>
            </div>
            <Switch
              checked={orderTimingScheduled}
              onCheckedChange={setOrderTimingScheduled}
              data-testid="switch-timing-scheduled"
              aria-label={dict.ordering.scheduledLabel}
            />
          </div>

          {/* Time Optional */}
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <span className="text-foreground block text-sm font-semibold">
                {dict.ordering.timeOptionalLabel}
              </span>
              <span className="text-body-sm text-muted-foreground block truncate">
                {dict.ordering.timeOptionalDesc}
              </span>
            </div>
            <Switch
              checked={orderTimingTimeOptional}
              onCheckedChange={setOrderTimingTimeOptional}
              data-testid="switch-timing-time-optional"
              aria-label={dict.ordering.timeOptionalLabel}
            />
          </div>
        </div>
      </div>

      {/* Section 5b: Preparation lead time (#225) */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.ordering.leadTimeSection}
        </h2>
        <div className="border-border bg-card space-y-4 rounded-2xl border p-4 shadow-2xs">
          <fieldset>
            <legend className="text-foreground block text-sm font-semibold">
              {dict.ordering.leadTimeLabel}
            </legend>
            <p className="text-body-sm text-muted-foreground mt-0.5">
              {dict.ordering.leadTimeHelper}
            </p>
            <div className="mt-2 flex gap-2">
              <Input
                id="lead-time-value-input"
                data-testid="input-lead-time-value"
                type="number"
                inputMode="numeric"
                min="1"
                max="999"
                step="1"
                aria-label={dict.ordering.leadTimeLabel}
                aria-invalid={errors.leadTimeValue ? true : undefined}
                value={leadTimeValue}
                onChange={(e) => setLeadTimeValue(e.target.value)}
                className="h-11 w-24 shrink-0 rounded-xl py-2 font-mono"
              />
              <NativeSelect
                id="lead-time-unit-select"
                data-testid="select-lead-time-unit"
                aria-label={dict.ordering.leadTimeUnitLabel}
                value={leadTimeUnit}
                onChange={(e) => {
                  const parsed = leadTimeUnitSchema.safeParse(e.target.value);
                  if (parsed.success) setLeadTimeUnit(parsed.data);
                }}
                className="h-11 rounded-xl"
              >
                <option value="minutes">{dict.ordering.leadTimeUnitMinutes}</option>
                <option value="hours">{dict.ordering.leadTimeUnitHours}</option>
                <option value="business_days">{dict.ordering.leadTimeUnitBusinessDays}</option>
              </NativeSelect>
            </div>
            {leadTimePreview && (
              <p
                data-testid="lead-time-preview"
                aria-live="polite"
                className="text-muted-foreground mt-2 text-xs"
              >
                {dict.ordering.leadTimePreview.replace("{leadTime}", leadTimePreview)}
              </p>
            )}
            {errors.leadTimeValue && (
              <p
                role="alert"
                className="text-body-sm text-destructive mt-1 flex items-start gap-1.5"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errors.leadTimeValue[0]}</span>
              </p>
            )}
          </fieldset>
        </div>
      </div>

      {/* Section 5c: Business time zone (#168) */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.ordering.timezoneSection}
        </h2>
        <div className="border-border bg-card space-y-2 rounded-2xl border p-4 shadow-2xs">
          <Field
            id="timezone-select"
            label={dict.ordering.timezoneLabel}
            hint={dict.ordering.timezoneHelper}
            hintPosition="above"
            error={errors.timezone?.[0]}
          >
            <NativeSelect
              data-testid="select-timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="h-11 rounded-xl"
            >
              {timezoneOptions.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </div>

      {/* Section 6: Delivery area (#378) */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.ordering.postcodeAllowlistSection}
        </h2>
        <div className="border-border bg-card rounded-2xl border shadow-2xs">
          <div className="space-y-3 p-4" data-testid="postcode-allowlist-section">
            <Field
              id="delivery-postcode-allowlist-input"
              label={dict.ordering.postcodeAllowlistLabel}
              hint={dict.ordering.postcodeAllowlistHelper}
              hintPosition="above"
              error={postcodeInputError ?? errors.deliveryPostcodeAllowlist?.[0]}
              data-testid="postcode-allowlist-field"
            >
              {(control) => (
                <div className="flex items-center gap-2">
                  <Input
                    {...control}
                    ref={postcodeInputRef}
                    type="text"
                    value={postcodeDraft}
                    onChange={(e) => {
                      setPostcodeDraft(e.target.value);
                      if (postcodeInputError) {
                        setPostcodeInputError(null);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddPostcode();
                      }
                    }}
                    placeholder={dict.ordering.postcodeAllowlistPlaceholder}
                    data-testid="input-postcode-allowlist"
                    className="h-11 rounded-xl"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddPostcode}
                    data-testid="button-add-postcode"
                    className="h-11 shrink-0 rounded-xl"
                  >
                    {dict.ordering.postcodeAllowlistAdd}
                  </Button>
                </div>
              )}
            </Field>

            {deliveryPostcodeAllowlist.length === 0 ? (
              <p className="text-muted-foreground text-xs" data-testid="postcode-allowlist-empty">
                {dict.ordering.postcodeAllowlistEmpty}
              </p>
            ) : (
              <ul
                role="list"
                className="flex flex-wrap gap-2"
                data-testid="postcode-allowlist-list"
              >
                {deliveryPostcodeAllowlist.map((entry) => (
                  <li key={entry}>
                    <Badge
                      variant="secondary"
                      className="gap-1 py-0.5 pr-0.5 pl-2.5 font-mono text-xs"
                    >
                      <span>{entry}</span>
                      <Button
                        type="button"
                        variant="unstyled"
                        size="none"
                        onClick={() => handleRemovePostcode(entry)}
                        aria-label={interpolate(dict.ordering.postcodeAllowlistRemove, {
                          postcode: entry,
                        })}
                        data-testid={`remove-postcode-${entry}`}
                        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-9 min-w-9 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <p
              className="sr-only"
              role="status"
              aria-live="polite"
              aria-atomic="true"
              data-testid="postcode-allowlist-announcement"
            >
              {postcodeAnnouncement}
            </p>
          </div>
        </div>
      </div>

      {/* Section 7: Upcoming Capabilities */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.ordering.soonSection}
        </h2>
        <div className="border-border bg-card rounded-2xl border shadow-2xs">
          <div className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="bg-muted text-muted-foreground flex h-8 w-8 items-center justify-center rounded-lg">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <span className="text-foreground block text-sm font-medium">
                  {x.soon.slotsTitle}
                </span>
                <span className="text-muted-foreground block text-xs">{x.soon.slotsDesc}</span>
              </div>
            </div>
            {/* TODO(ordering): wire kitchen order throttling (#71) */}
            <SoonBadge />
          </div>
        </div>
      </div>

      {/* Sticky Save/Discard bar: above the manager bottom nav, static on desktop */}
      <ActionBar data-testid="settings-action-bar">
        <Button
          type="button"
          variant="outline"
          onClick={handleDiscard}
          disabled={isPending}
          data-testid="discard-button"
          className="flex-1 rounded-xl"
        >
          {dict.ordering.discardButton}
        </Button>
        <Button
          type="submit"
          disabled={isPending}
          loading={isPending}
          data-testid="save-ordering-button"
          className="flex-1 rounded-xl"
        >
          {isPending ? dict.saving : dict.ordering.saveButton}
        </Button>
      </ActionBar>
    </form>
  );
}
