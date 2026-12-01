"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Clock, MapPin, Plus } from "lucide-react";
import { getDictionary, interpolate, type SupportedLocale } from "@/domain/i18n";
import { formatMoney } from "@/domain/formatting/money";
import { groupWeeklyHours } from "@/domain/opening-hours";
import { MAX_COLLECTION_POINTS, type CollectionPoint } from "@/domain/collection-point";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { EmptyState } from "@/components/feedback";
import { Alert, Badge, Button, ConfirmDialog, useToastOptional } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  createCollectionPointAction,
  deleteCollectionPointAction,
  reorderCollectionPointsAction,
  updateCollectionPointAction,
} from "../collection-point-actions";
import { CollectionPointSheet, type CollectionPointFormValue } from "./collection-point-sheet";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface CollectionPointsSettingsProps {
  /** `service_types.collectionPoint` from the ordering settings; points are not offered when off. */
  collectionPointServiceEnabled?: boolean;
  collectionPointFeeOverrideEnabled?: boolean;
  collectionPointFeeOverrideCents?: number;
  initial: readonly CollectionPoint[];
  /** Pass `"new"` (from `?action=new`) to open the add sheet immediately when under the limit. */
  initialAction?: string;
  locale: SupportedLocale;
}

type FocusTarget =
  { type: "add" } | { type: "formError" } | { type: "move"; id: string; dir: "up" | "down" };

/** "Mon–Fri 09:00–17:00 · Sat 10:00–12:00", skipping closed days; null when no hours of its own. */
function compactHours(
  location: CollectionPoint,
  locale: SupportedLocale,
  closedLabel: string,
): string | null {
  if (!location.weeklyHours) return null;
  const open = groupWeeklyHours(location.weeklyHours, locale).filter(
    (group) => !group.closed && group.ranges.length > 0,
  );
  if (open.length === 0) return closedLabel;
  return open.map((group) => `${group.label} ${group.ranges.join(", ")}`).join(" · ");
}

/** Collection points list (#385): points, add/edit sheet. */
export function CollectionPointsSettings({
  collectionPointServiceEnabled = true,
  collectionPointFeeOverrideEnabled = false,
  collectionPointFeeOverrideCents = 0,
  initial,
  initialAction,
  locale,
}: CollectionPointsSettingsProps) {
  const fullDict = getDictionary(locale);
  const dict = fullDict.settings;
  const t = dict.collectionPoints;
  const toast = useToastOptional();
  const router = useRouter();

  const [locations, setLocations] = useState<readonly CollectionPoint[]>(initial);
  const [pageError, setPageError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(
    initialAction === "new" && initial.length < MAX_COLLECTION_POINTS,
  );
  const consumedInitialAction = useRef(false);
  useEffect(() => {
    if (initialAction !== "new" || consumedInitialAction.current) return;
    consumedInitialAction.current = true;
    router.replace("/manage/settings/collection-points", { scroll: false });
  }, [initialAction, router]);
  const [editing, setEditing] = useState<CollectionPoint | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const moveRefs = useRef(new Map<string, HTMLButtonElement>());
  const refocusAddOnClose = useRef(false);

  // Runs after the commit; the short delay lets Radix finish returning focus to its own trigger first.
  useEffect(() => {
    if (!focusTarget) return;
    setTimeout(() => {
      const element =
        focusTarget.type === "add"
          ? addRef.current
          : focusTarget.type === "move"
            ? moveRefs.current.get(`${focusTarget.id}:${focusTarget.dir}`)
            : document.querySelector<HTMLElement>('[data-testid="collection-point-form-error"]');
      element?.focus();
    }, 50);
  }, [focusTarget]);

  const limitReached = locations.length >= MAX_COLLECTION_POINTS;

  const openAdd = () => {
    setEditing(null);
    setSubmitError(null);
    setSheetOpen(true);
  };

  const openEdit = (location: CollectionPoint) => {
    setEditing(location);
    setSubmitError(null);
    setSheetOpen(true);
  };

  const handleSave = async (value: CollectionPointFormValue) => {
    setBusy(true);
    setSubmitError(null);
    try {
      const res = editing
        ? await updateCollectionPointAction({ id: editing.id, ...value })
        : await createCollectionPointAction(value);
      if (res.ok) {
        const saved = res.data;
        setLocations((prev) =>
          editing ? prev.map((l) => (l.id === saved.id ? saved : l)) : [...prev, saved],
        );
        toast?.showToast(t.saveSuccess);
        if (editing) setSheetOpen(false);
        else setEditing(saved); // stay open in edit mode so "Edit hours" is reachable
        return;
      }
      const message = actionErrorMessage(res, locale);
      setSubmitError(message);
      toast?.showError(message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const res = await deleteCollectionPointAction({ id: editing.id });
      if (res.ok) {
        setLocations((prev) => prev.filter((l) => l.id !== editing.id));
        toast?.showToast(t.deleteSuccess);
        refocusAddOnClose.current = true;
        setSheetOpen(false);
        setFocusTarget({ type: "add" });
      } else {
        const message = actionErrorMessage(res, locale);
        setSubmitError(message);
        toast?.showError(message);
        setFocusTarget({ type: "formError" });
      }
      // Always close the dialog so a refusal (inline error in the sheet, toast) stays visible.
      setDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (busy || target < 0 || target >= locations.length) return;
    const moved = locations[index];
    const next = locations.slice();
    [next[index], next[target]] = [next[target], next[index]];
    setBusy(true);
    setPageError(null);
    try {
      const res = await reorderCollectionPointsAction({ ids: next.map((l) => l.id) });
      if (res.ok) {
        setLocations(res.data);
        setAnnouncement(
          interpolate(t.movedAnnouncement, {
            name: moved.name,
            n: String(target + 1),
            total: String(locations.length),
          }),
        );
        // Keep focus on the same direction, or the opposite one when the row hit the list edge.
        const atEdge = offset === -1 ? target === 0 : target === locations.length - 1;
        setFocusTarget({
          type: "move",
          id: moved.id,
          dir: atEdge ? (offset === -1 ? "down" : "up") : offset === -1 ? "up" : "down",
        });
      } else {
        const message = actionErrorMessage(res, locale);
        setPageError(message);
        toast?.showError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mx-auto w-full max-w-md px-4 py-6 pb-24"
      data-testid="collection-points-settings"
    >
      <SettingsSubpageHeader
        backHref="/manage/settings/ordering"
        backLabel={interpolate(fullDict.common.backTo, { destination: dict.ordering.title })}
        backTestId="back-to-ordering"
        title={t.title}
        description={t.description}
        action={
          <Button
            ref={addRef}
            type="button"
            onClick={openAdd}
            disabled={limitReached}
            aria-describedby={limitReached ? "collection-points-limit" : undefined}
            data-testid="collection-point-add"
            className="min-h-11 rounded-xl"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t.addButton}</span>
          </Button>
        }
      />

      {limitReached && (
        <p
          id="collection-points-limit"
          data-testid="collection-points-limit"
          className="text-body-sm text-muted-foreground -mt-3 mb-4"
        >
          {interpolate(t.limitHint, { max: String(MAX_COLLECTION_POINTS) })}
        </p>
      )}

      {collectionPointFeeOverrideEnabled && (
        <Alert
          tone="info"
          role="none"
          data-testid="collection-point-fee-override-notice"
          className="mb-4"
        >
          <p>
            {t.feeOverrideActiveHint} (
            {collectionPointFeeOverrideCents === 0
              ? t.free
              : formatMoney(collectionPointFeeOverrideCents, locale)}
            )
          </p>
        </Alert>
      )}

      {!collectionPointServiceEnabled && (
        <Alert
          tone="info"
          role="none"
          data-testid="collection-point-service-off-notice"
          className="mb-4"
        >
          <p>{t.serviceOffNotice}</p>
          <Link
            href="/manage/settings/ordering"
            data-testid="collection-point-service-off-ordering-link"
            className="focus-visible:ring-ring mt-1 inline-flex min-h-11 items-center font-semibold underline underline-offset-2 focus-visible:ring-2 focus-visible:outline-none"
          >
            {dict.ordering.title}
          </Link>
        </Alert>
      )}

      <p role="status" className="sr-only" data-testid="collection-points-announcement">
        {announcement}
      </p>

      {pageError && (
        <Alert tone="error" data-testid="collection-points-error" className="mb-4">
          {pageError}
        </Alert>
      )}

      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h2 className="text-label-sm text-muted-foreground tracking-wider uppercase">
          {t.relaySection}
        </h2>
        <span
          data-testid="collection-points-count"
          className="text-label-sm text-muted-foreground tabular-nums"
        >
          {interpolate(t.countOfMax, {
            count: String(locations.length),
            max: String(MAX_COLLECTION_POINTS),
          })}
        </span>
      </div>

      <ul
        data-testid="collection-points-list"
        className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border shadow-2xs empty:hidden"
      >
        {locations.map((location, index) => {
          const hours = compactHours(location, locale, dict.openingHours.closed);
          const isFree = location.feeCents === 0;
          return (
            <li
              key={location.id}
              data-testid={`collection-point-row-${location.id}`}
              className="flex items-stretch"
            >
              <Button
                type="button"
                variant="unstyled"
                size="none"
                onClick={() => openEdit(location)}
                data-testid={`collection-point-edit-${location.id}`}
                className="hover:bg-muted/50 active:bg-muted flex min-h-14 min-w-0 flex-1 flex-col gap-1 p-4 text-left focus-visible:ring-offset-0 focus-visible:ring-inset"
              >
                <span className="sr-only">{`${t.editPrefix} `}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      "text-label-md line-clamp-2 min-w-0 wrap-anywhere",
                      location.isActive ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {location.name}
                  </span>
                  <Badge
                    variant={
                      collectionPointFeeOverrideEnabled
                        ? "outline"
                        : isFree
                          ? "success"
                          : "completed"
                    }
                    data-testid={`collection-point-fee-${location.id}`}
                    className={cn(
                      "shrink-0 tabular-nums",
                      !isFree && "text-foreground",
                      collectionPointFeeOverrideEnabled && "text-muted-foreground",
                    )}
                  >
                    {isFree ? t.free : formatMoney(location.feeCents, locale)}
                  </Badge>
                  {collectionPointFeeOverrideEnabled && (
                    <Badge
                      variant="outline"
                      data-testid={`collection-point-overridden-${location.id}`}
                    >
                      {t.overriddenBySharedFee}
                    </Badge>
                  )}
                  {!location.isActive && (
                    <Badge
                      variant="outline"
                      data-testid={`collection-point-inactive-${location.id}`}
                    >
                      {t.inactive}
                    </Badge>
                  )}
                </span>
                <span className="text-body-sm text-muted-foreground flex items-start gap-1.5">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 wrap-anywhere">
                    {location.address}, {location.postcode}
                  </span>
                </span>
                <span className="text-body-sm text-muted-foreground flex items-start gap-1.5 tabular-nums">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span data-testid={`collection-point-hours-${location.id}`} className="min-w-0">
                    {hours ?? t.sameAsShopHours}
                  </span>
                </span>
              </Button>
              <div className="flex shrink-0 flex-col justify-center pr-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  ref={(el) => {
                    if (el) moveRefs.current.set(`${location.id}:up`, el);
                    else moveRefs.current.delete(`${location.id}:up`);
                  }}
                  disabled={index === 0}
                  aria-disabled={busy || undefined}
                  onClick={() => handleMove(index, -1)}
                  aria-label={interpolate(t.moveUpAria, { name: location.name })}
                  data-testid={`collection-point-up-${location.id}`}
                  className="min-h-9 min-w-9"
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  ref={(el) => {
                    if (el) moveRefs.current.set(`${location.id}:down`, el);
                    else moveRefs.current.delete(`${location.id}:down`);
                  }}
                  disabled={index === locations.length - 1}
                  aria-disabled={busy || undefined}
                  onClick={() => handleMove(index, 1)}
                  aria-label={interpolate(t.moveDownAria, { name: location.name })}
                  data-testid={`collection-point-down-${location.id}`}
                  className="min-h-9 min-w-9"
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {locations.length === 0 && (
        <EmptyState
          icon={<MapPin className="h-6 w-6" aria-hidden="true" />}
          title={t.emptyTitle}
          description={t.emptyHint}
          className="mt-4 rounded-2xl"
          data-testid="collection-points-empty"
        />
      )}

      <CollectionPointSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        location={editing}
        locale={locale}
        collectionPointFeeOverrideEnabled={collectionPointFeeOverrideEnabled}
        collectionPointFeeOverrideCents={collectionPointFeeOverrideCents}
        busy={busy}
        submitError={submitError}
        onSave={handleSave}
        onDelete={() => setDeleteOpen(true)}
        onCloseAutoFocus={(event) => {
          if (!refocusAddOnClose.current) return;
          refocusAddOnClose.current = false;
          event.preventDefault();
          addRef.current?.focus();
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        destructive
        loading={busy}
        title={interpolate(t.deleteConfirmTitle, { name: editing?.name ?? "" })}
        description={t.deleteConfirmDescription}
        cancelLabel={t.cancelButton}
        confirmLabel={t.deleteButton}
        onConfirm={handleDelete}
        data-testid="collection-point-delete-dialog"
      />
    </div>
  );
}
