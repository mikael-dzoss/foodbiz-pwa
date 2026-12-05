"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronRight,
  Info,
  MessageSquare,
  Pencil,
  Phone,
  ShieldAlert,
  Trash2,
  UserRound,
} from "lucide-react";
import { Alert } from "@/components/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  formatDate,
  formatMoney,
  formatPhoneNumber,
  formatTime,
  resolveFulfilmentDisplay,
  type CustomerSummary,
  type Dictionary,
  type Order,
} from "@/domain";
import { ERASED_PLACEHOLDER } from "@/domain/guest";
import { interpolate } from "@/domain/i18n/format";
import type { ActionCode } from "@/lib/actions/types";
import { eraseCustomerContactDetailsAction, updateCustomerAction } from "../customer-actions";
import { useBusinessTimeZone } from "@/components/time/business-timezone";
import { CustomerMetrics } from "./customer-metrics";

const CUSTOMER_ERROR_KEYS: Partial<Record<ActionCode, "invalid" | "notFound">> = {
  VALIDATION: "invalid",
  NOT_FOUND: "notFound",
};

const statusVariants = {
  NEW: "new",
  CONFIRMED: "confirmed",
  PREPARING: "preparing",
  READY: "ready",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
} as const;

export function CustomerDetail({
  summary,
  orders,
  dict,
  eraseDisabledReason,
}: {
  summary: CustomerSummary;
  orders: Order[];
  dict: Dictionary;
  /** Set when the signed-in member is not an owner; disables erasure with an inline note. */
  eraseDisabledReason?: string;
}) {
  const text = dict.customers;
  const router = useRouter();
  const timeZone = useBusinessTimeZone();
  const erasedAlertRef = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(20);
  const [guest, setGuest] = useState(summary.guest);
  const [currentOrders, setCurrentOrders] = useState(orders);
  const [name, setName] = useState(summary.guest.name);
  const [notes, setNotes] = useState(summary.guest.notes ?? "");
  const [confirmEraseOpen, setConfirmEraseOpen] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [eraseError, setEraseError] = useState<string | null>(null);
  const [erasedJustNow, setErasedJustNow] = useState(false);

  useEffect(() => {
    if (erasedJustNow) {
      erasedAlertRef.current?.focus();
    }
  }, [erasedJustNow]);
  const [result, action, pending] = useActionState(
    async (
      _previous: Awaited<ReturnType<typeof updateCustomerAction>> | null,
      formData: FormData,
    ) => {
      const saved = await updateCustomerAction({
        id: summary.guest.id,
        name: formData.get("name"),
        notes: formData.get("notes"),
      });
      if (saved.ok) {
        setGuest(saved.data);
        setName(saved.data.name);
        setNotes(saved.data.notes ?? "");
      }
      return saved;
    },
    null,
  );
  const errors = result && !result.ok ? result.fieldErrors : undefined;
  const isErased = Boolean(guest.erasedAt);

  async function handleConfirmErase() {
    setErasing(true);
    setEraseError(null);
    try {
      const res = await eraseCustomerContactDetailsAction({ id: guest.id });
      if (res.ok) {
        setGuest((prev) => ({
          ...prev,
          name: ERASED_PLACEHOLDER,
          phone: null,
          email: null,
          address: null,
          notes: null,
          erasedAt: res.data.erasedAt,
        }));
        setName(ERASED_PLACEHOLDER);
        setNotes("");
        setCurrentOrders((prev) =>
          prev.map((order) => ({
            ...order,
            submittedName: null,
            notes: null,
            deliveryAddress:
              order.deliveryAddress !== null && order.deliveryAddress !== undefined
                ? ERASED_PLACEHOLDER
                : null,
            deliveryPostcode: null,
            statusHistory: order.statusHistory?.map((entry) => ({ ...entry, note: null })),
          })),
        );
        setErasedJustNow(true);
        router.refresh();
        return;
      }
      if (res.reason === "GUEST_HAS_ACTIVE_ORDERS") {
        setEraseError(text.eraseActiveOrders);
      } else if (res.code === "FORBIDDEN") {
        setEraseError(text.eraseForbidden);
      } else if (res.code === "NOT_FOUND") {
        setEraseError(text.notFound);
      } else {
        setEraseError(text.eraseFailed);
      }
    } catch {
      setEraseError(text.eraseFailed);
    } finally {
      setErasing(false);
      setConfirmEraseOpen(false);
    }
  }

  return (
    <section className="space-y-4" data-testid="customer-detail-screen">
      <div className="border-border bg-background pt-safe-min-1 sticky top-0 z-20 -mx-4 -mt-4 flex min-h-14 items-center border-b px-3 py-1 md:static md:mx-0 md:mt-0 md:px-0">
        <Button asChild variant="ghost" className="h-11 gap-2 px-1 text-sm">
          <Link href="/manage/customers" aria-label={text.back} data-testid="back-to-customers">
            <ArrowLeft aria-hidden="true" className="h-5 w-5" />
            {text.title}
          </Link>
        </Button>
      </div>
      <header className="border-border bg-card space-y-4 rounded-xl border p-4">
        <div className="flex items-center gap-3">
          {isErased ? (
            <div
              aria-hidden="true"
              className="border-border bg-muted text-muted-foreground flex h-12 w-12 shrink-0 items-center justify-center rounded-full border"
            >
              <UserRound className="h-5 w-5" />
            </div>
          ) : (
            <div
              aria-hidden="true"
              className="border-primary/20 bg-primary-soft text-primary-soft-foreground flex h-12 w-12 shrink-0 items-center justify-center rounded-full border text-lg font-semibold"
            >
              {guest.name
                .split(/\s+/u)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => Array.from(part)[0])
                .join("")
                .toLocaleUpperCase(dict.locale)}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-title-lg break-words">{guest.name}</h1>
            {guest.erasedAt ? (
              <Badge
                variant="outline"
                className="text-muted-foreground mt-1.5 whitespace-normal"
                data-testid="customer-erased-badge"
              >
                {interpolate(text.erasedOn, {
                  date: formatDate(guest.erasedAt, timeZone, dict.locale),
                })}
              </Badge>
            ) : (
              <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                {guest.phone ? formatPhoneNumber(guest.phone) : text.noPhone}
              </p>
            )}
          </div>
        </div>
        {!isErased && guest.phone && (
          <div className="border-border/60 grid grid-cols-2 gap-2 border-t pt-1">
            <Button asChild variant="outline" className="h-11 gap-2 font-semibold">
              <a href={`tel:${guest.phone}`} data-testid="customer-call">
                <Phone aria-hidden="true" className="text-primary h-4 w-4" />
                {text.call}
              </a>
            </Button>
            <Button asChild variant="outline" className="h-11 gap-2 font-semibold">
              <a
                href={`https://wa.me/${guest.phone.slice(1)}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="customer-whatsapp"
              >
                <MessageSquare aria-hidden="true" className="text-primary h-4 w-4" />
                {text.whatsapp}
              </a>
            </Button>
          </div>
        )}
      </header>
      {erasedJustNow && (
        <Alert
          ref={erasedAlertRef}
          tone="info"
          role="status"
          tabIndex={-1}
          icon={<Check className="h-4 w-4" />}
          data-testid="customer-erased-alert"
        >
          {text.erasedSuccess}
        </Alert>
      )}
      <CustomerMetrics summary={summary} dict={text} locale={dict.locale} />
      {!isErased && (
        <form
          action={action}
          className="border-border bg-card space-y-3.5 rounded-xl border p-4"
          data-testid="customer-edit-form"
        >
          <div className="border-border/60 flex items-start justify-between gap-3 border-b pb-1.5">
            <h2 className="text-label-sm text-muted-foreground flex items-center gap-1.5 tracking-wider uppercase">
              <BadgeCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
              {text.edit}
            </h2>
            <span className="text-muted-foreground text-xs">{text.internal}</span>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="customer-name" className="text-sm font-medium">
              {text.name}
            </label>
            <div className="relative">
              <Input
                id="customer-name"
                name="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={pending}
                required
                autoComplete="name"
                className="h-11 pr-10"
                aria-invalid={Boolean(errors?.name)}
                aria-describedby={`customer-name-hint${errors?.name ? " customer-save-error" : ""}`}
                data-testid="customer-name-input"
              />
              <Pencil
                aria-hidden="true"
                className="text-muted-foreground pointer-events-none absolute top-3 right-3 h-4 w-4"
              />
            </div>
            <p id="customer-name-hint" className="text-muted-foreground text-xs leading-relaxed">
              {text.nameHint}
            </p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="customer-notes" className="text-sm font-medium">
              {text.notes}
            </label>
            <Textarea
              id="customer-notes"
              name="notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              disabled={pending}
              maxLength={2000}
              rows={3}
              className="resize-y leading-relaxed"
              aria-invalid={Boolean(errors?.notes)}
              aria-describedby={`customer-notes-hint${errors?.notes ? " customer-save-error" : ""}`}
              data-testid="customer-notes-input"
            />
            <p id="customer-notes-hint" className="text-muted-foreground text-xs leading-relaxed">
              {text.notesHint}
            </p>
          </div>
          {result && !result.ok && (
            <Alert tone="error" id="customer-save-error">
              {result.reason === "GUEST_ERASED"
                ? text.erasedCannotEdit
                : text[CUSTOMER_ERROR_KEYS[result.code] ?? "saveFailed"]}
            </Alert>
          )}
          {result?.ok && (
            <Alert tone="info" icon={<Check className="h-4 w-4" />}>
              {text.saved}
            </Alert>
          )}
          <Button
            type="submit"
            loading={pending}
            className="h-11 w-full gap-2 font-semibold"
            data-testid="customer-save-button"
          >
            <Check aria-hidden="true" className="h-4 w-4" />
            {text.save}
          </Button>
        </form>
      )}
      {!isErased && (
        <section
          aria-labelledby="customer-erasure-title"
          className="border-border bg-card space-y-3 rounded-xl border p-4"
          data-testid="customer-erasure-section"
        >
          <h2
            id="customer-erasure-title"
            className="text-label-sm text-muted-foreground flex items-center gap-1.5 tracking-wider uppercase"
          >
            <ShieldAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
            {text.erasureTitle}
          </h2>
          <p
            className="text-muted-foreground text-xs leading-relaxed"
            data-testid="customer-erasure-description"
          >
            {text.erasureDescription}
          </p>
          {eraseError && (
            <Alert tone="error" id="customer-erase-error">
              {eraseError}
            </Alert>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={Boolean(eraseDisabledReason)}
            aria-describedby={eraseDisabledReason ? "customer-erase-owner-only" : undefined}
            onClick={() => {
              setEraseError(null);
              setConfirmEraseOpen(true);
            }}
            className={
              eraseDisabledReason
                ? "border-border bg-muted text-muted-foreground h-11 w-full cursor-not-allowed gap-2 font-semibold disabled:opacity-100"
                : "border-destructive/40 text-destructive hover:bg-destructive/10 active:bg-destructive/15 h-11 w-full gap-2 font-semibold"
            }
            data-testid="customer-erase-button"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            {text.eraseButton}
          </Button>
          {eraseDisabledReason && (
            <p
              id="customer-erase-owner-only"
              className="text-muted-foreground text-xs leading-relaxed"
              data-testid="customer-erase-owner-only"
            >
              {eraseDisabledReason}
            </p>
          )}
          <ConfirmDialog
            open={confirmEraseOpen}
            onOpenChange={setConfirmEraseOpen}
            destructive
            loading={erasing}
            title={text.eraseConfirmTitle}
            description={text.eraseConfirmDescription}
            confirmLabel={text.eraseConfirmAction}
            cancelLabel={text.eraseCancel}
            onConfirm={handleConfirmErase}
            data-testid="customer-erase-dialog"
          />
        </section>
      )}
      <section
        aria-labelledby="customer-history-title"
        className="space-y-2.5 pt-1"
        data-testid="customer-order-history"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 id="customer-history-title" className="text-title-sm">
              {text.history}
            </h2>
            <span className="bg-muted text-muted-foreground rounded-full px-2 text-xs font-semibold tabular-nums">
              {currentOrders.length.toLocaleString(dict.locale)}
            </span>
          </div>
          <span className="text-muted-foreground text-xs">{text.newestFirst}</span>
        </div>
        {currentOrders.length === 0 ? (
          <p className="border-border bg-card text-muted-foreground rounded-xl border p-4 text-sm">
            {text.noOrders}
          </p>
        ) : (
          <ul className="space-y-2.5">
            {currentOrders.slice(0, limit).map((order) => {
              const itemCount = order.items.reduce((total, item) => total + item.quantity, 0);
              const mismatch = order.submittedName && order.submittedName !== guest.name;
              const fulfilment = resolveFulfilmentDisplay(
                order.serviceType,
                order.deliveryMethod,
                order.collectionPoint,
                undefined,
                order.deliveryAddress,
                dict.orders.storePickup,
              );
              const fulfilmentLabel =
                fulfilment?.kind === "collection_point"
                  ? order.collectionPoint?.name?.trim()
                    ? `${dict.orders.detail.collectionPoint} · ${fulfilment.name}`
                    : dict.orders.detail.collectionPoint
                  : fulfilment?.kind === "standard"
                    ? dict.orders.manual.standardDeliveryOption
                    : dict.orders.storePickup;
              return (
                <li key={order.id}>
                  <Link
                    href={`/manage/orders/${order.id}`}
                    className="border-border bg-card hover:bg-muted active:bg-muted focus-visible:ring-ring block min-h-11 space-y-2.5 rounded-xl border p-3.5 transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none motion-reduce:transition-none"
                    data-testid={`customer-order-${order.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold tabular-nums">
                            #{order.orderNumber ?? order.id.slice(0, 8)}
                          </span>
                          <Badge
                            variant={statusVariants[order.status]}
                            className="rounded-full px-2"
                            data-testid={`customer-order-status-${order.id}`}
                          >
                            {dict.orderTracking.statuses[order.status]}
                          </Badge>
                          <Badge variant={order.paid} className="rounded-full px-2">
                            {text[order.paid]}
                          </Badge>
                        </div>
                        <p className="text-muted-foreground text-xs leading-relaxed">
                          <time dateTime={order.createdAt}>
                            {formatDate(order.createdAt, timeZone, dict.locale)} ·{" "}
                            {formatTime(order.createdAt, timeZone, dict.locale)}
                          </time>{" "}
                          ({fulfilmentLabel})
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-base font-semibold tabular-nums">
                          {formatMoney(order.totalAmount, dict.locale)}
                        </p>
                        <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                          {itemCount.toLocaleString(dict.locale)}{" "}
                          {itemCount === 1 ? text.item : text.items}
                        </p>
                      </div>
                    </div>
                    <div className="border-border/60 flex items-start justify-between gap-2 border-t pt-2">
                      <p className="text-muted-foreground flex min-w-0 items-start gap-1.5 text-xs leading-5">
                        {mismatch ? (
                          <>
                            <Info
                              aria-hidden="true"
                              className="text-secondary mt-0.5 h-4 w-4 shrink-0"
                            />
                            <span className="text-secondary">
                              <span className="sr-only">{guest.name} · </span>
                              {text.orderedAs}{" "}
                              <span className="font-semibold">{order.submittedName}</span>
                            </span>
                          </>
                        ) : (
                          <>
                            <UserRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                            <span className="break-words">{guest.name}</span>
                          </>
                        )}
                      </p>
                      <span className="text-primary flex shrink-0 items-center gap-1 text-xs leading-5 font-medium">
                        {text.viewOrder}
                        <ChevronRight aria-hidden="true" className="h-4 w-4" />
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {currentOrders.length > limit && (
          <Button
            variant="outline"
            className="w-full"
            onClick={() => setLimit(limit + 20)}
            data-testid="customer-orders-show-more"
          >
            {text.showMore}
          </Button>
        )}
      </section>
      <p className="text-muted-foreground pt-1 text-xs leading-relaxed">{text.spentHint}</p>
    </section>
  );
}
