"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import Cropper, { type Area } from "react-easy-crop";
import {
  Smartphone,
  Download,
  Trash2,
  LogOut,
  ShieldCheck,
  Loader2,
  KeyRound,
  ChevronRight,
} from "lucide-react";
import type { ManagerSession } from "@/domain/auth";
import {
  MANAGER_AVATAR_MAX_DIMENSION,
  managerDisplayNameSchema,
  MAX_MANAGER_AVATAR_BYTES,
} from "@/domain/business";
import { GUEST_NAME_MAX_LENGTH } from "@/domain/guest";
import { interpolate, type SettingsDictionary } from "@/domain/i18n";
import { SoonItem } from "@/components/feedback";
import { ManagerAvatar, managerRoleLabel } from "@/components/manager-avatar";
import { signOutAction } from "@/features/auth/actions";
import { APP_METADATA } from "@/config/app";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  useToast,
} from "@/components/ui";
import { useManagerLocale } from "@/components/i18n";
import { compressImageFile } from "@/features/products/utils/image-compression";
import { actionErrorMessage } from "@/lib/actions/error-message";
import {
  removeMyAvatarAction,
  updateMyDisplayNameAction,
  uploadMyAvatarAction,
} from "../profile-actions";
import { cropImageToFile, readFileAsDataUrl } from "../utils/crop-image";
import { SettingsSubpageHeader } from "./settings-subpage-header";

export interface AccountSettingsProps {
  session: ManagerSession;
  dict: SettingsDictionary;
}

const FORBIDDEN_NAME_CHARS = /[\u0000-\u001F\u007F-\u009F]/;

/** Opaque white canvas fill used when falling back to JPEG (JPEG has no alpha channel). */
const JPEG_BACKGROUND_FILL = "#ffffff";

export function AccountSettings({ session, dict }: AccountSettingsProps) {
  const { locale, dict: managerDict } = useManagerLocale();
  const { showToast, showError } = useToast();
  const x = managerDict.settingsExtra;
  const p = managerDict.profile;

  const avatarInputId = useId();
  const avatarErrorId = useId();
  const zoomId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [nameOverride, setNameOverride] = useState<{ forProp: string; value: string } | null>(null);
  const [avatarOverride, setAvatarOverride] = useState<{
    forProp: string | null;
    value: string | null;
  } | null>(null);

  const savedName =
    nameOverride && nameOverride.forProp === session.user.name
      ? nameOverride.value
      : session.user.name;
  const avatarUrl =
    avatarOverride && avatarOverride.forProp === session.user.avatarUrl
      ? avatarOverride.value
      : session.user.avatarUrl;

  const [nameInput, setNameInput] = useState(session.user.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, startSaveName] = useTransition();

  const [photoBusy, setPhotoBusy] = useState<"uploading" | "removing" | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);

  const roleLabel = managerRoleLabel(session.user.role, {
    roleOwner: x.roleOwner,
    roleManager: x.roleManager,
    roleStaff: p.roleStaff,
  });
  const isNameDirty = nameInput.trim().replace(/\s+/g, " ").normalize("NFC") !== savedName;
  const isBusy = savingName || photoBusy !== null;

  const resetCropState = () => {
    setCropSrc(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setPhotoError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setCroppedAreaPixels(null);
      setCropSrc(dataUrl);
    } catch {
      setPhotoError(p.photoError);
      input.value = "";
    }
  };

  const handleCropCancel = () => {
    if (photoBusy !== null) return;
    resetCropState();
  };

  const handleCropConfirm = async () => {
    if (!cropSrc || !croppedAreaPixels || isBusy) return;
    setPhotoBusy("uploading");
    setPhotoError(null);
    try {
      const croppedFile = await cropImageToFile(
        cropSrc,
        croppedAreaPixels,
        "avatar-crop.png",
        MANAGER_AVATAR_MAX_DIMENSION,
        MANAGER_AVATAR_MAX_DIMENSION,
      );
      let compressed = await compressImageFile(croppedFile, {
        maxWidth: MANAGER_AVATAR_MAX_DIMENSION,
        maxHeight: MANAGER_AVATAR_MAX_DIMENSION,
        format: "image/webp",
        quality: 0.85,
      });
      if (compressed.sizeBytes > MAX_MANAGER_AVATAR_BYTES) {
        compressed = await compressImageFile(croppedFile, {
          maxWidth: MANAGER_AVATAR_MAX_DIMENSION,
          maxHeight: MANAGER_AVATAR_MAX_DIMENSION,
          format: "image/jpeg",
          quality: 0.85,
          background: JPEG_BACKGROUND_FILL,
        });
      }
      if (compressed.sizeBytes > MAX_MANAGER_AVATAR_BYTES) {
        setPhotoError(p.photoError);
        resetCropState();
        return;
      }

      const res = await uploadMyAvatarAction({ base64Data: compressed.dataUrl });
      if (res.ok) {
        setAvatarOverride({ forProp: session.user.avatarUrl, value: res.data.avatarUrl });
        showToast(p.photoSaved);
      } else {
        setPhotoError(actionErrorMessage(res, locale));
      }
      resetCropState();
    } catch {
      setPhotoError(p.photoError);
      resetCropState();
    } finally {
      setPhotoBusy(null);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!avatarUrl || isBusy) return;
    setPhotoBusy("removing");
    setPhotoError(null);
    try {
      const res = await removeMyAvatarAction();
      if (res.ok) {
        setAvatarOverride({ forProp: session.user.avatarUrl, value: null });
        showToast(p.photoRemoved);
      } else {
        const message = actionErrorMessage(res, locale);
        setPhotoError(message);
        showError(message);
      }
    } catch {
      setPhotoError(p.photoError);
      showError(p.photoError);
    } finally {
      setPhotoBusy(null);
    }
  };

  const handleNameSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;

    const parsed = managerDisplayNameSchema.safeParse(nameInput);
    if (!parsed.success) {
      const hasForbidden = FORBIDDEN_NAME_CHARS.test(nameInput) || !nameInput.isWellFormed();
      setNameError(hasForbidden ? p.displayNameErrorChars : p.displayNameErrorLength);
      return;
    }

    setNameError(null);
    const normalized = parsed.data;
    startSaveName(async () => {
      const res = await updateMyDisplayNameAction({ displayName: normalized });
      if (res.ok) {
        const nextName = res.data.displayName ?? normalized;
        setNameOverride({ forProp: session.user.name, value: nextName });
        setNameInput(nextName);
        showToast(p.nameSaved);
      } else {
        const message = actionErrorMessage(res, locale);
        setNameError(message);
        showError(message);
      }
    });
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-24" data-testid="account-settings">
      <SettingsSubpageHeader
        backHref="/manage/settings"
        backLabel={interpolate(managerDict.common.backTo, { destination: dict.title })}
        title={dict.account.title}
        description={dict.account.description}
      />

      {/* Section 1: Manager Profile Card & Edit Form */}
      <section
        aria-label={p.sectionTitle}
        className="border-border bg-card mb-6 rounded-2xl border p-5 shadow-2xs"
      >
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <ManagerAvatar
              name={savedName}
              avatarUrl={avatarUrl}
              size="lg"
              imageTestId="account-avatar-image"
              fallbackTestId="account-avatar-fallback"
            />
            {photoBusy !== null && (
              <div className="bg-background/80 absolute inset-0 flex items-center justify-center rounded-full">
                <Loader2 className="text-primary h-5 w-5 animate-spin motion-reduce:animate-none" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-title-sm text-foreground">{savedName}</span>
              <span className="bg-primary-soft text-primary-soft-foreground text-label-sm rounded-full px-2 py-0.5 uppercase">
                {roleLabel}
              </span>
            </div>
            <p className="text-body-sm text-muted-foreground truncate">{session.user.email}</p>
            <p className="text-body-sm text-muted-foreground/80 mt-0.5 truncate">
              {session.business.name}
            </p>
          </div>
        </div>

        {/* Photo Picker / Remove */}
        <div className="border-border mt-5 space-y-2 border-t pt-4">
          <p className="text-label-sm text-foreground">{p.photoLabel}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              variant="secondary"
              size="sm"
              className="has-focus-visible:ring-ring cursor-pointer touch-manipulation rounded-lg has-focus-visible:ring-2 has-focus-visible:ring-offset-2 aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              <label htmlFor={avatarInputId} aria-disabled={isBusy}>
                {avatarUrl ? p.photoChange : p.photoUpload}
                <input
                  ref={fileInputRef}
                  id={avatarInputId}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  disabled={isBusy}
                  aria-describedby={photoError ? avatarErrorId : undefined}
                  className="sr-only"
                  data-testid="input-manager-avatar"
                />
              </label>
            </Button>
            {avatarUrl && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleRemoveAvatar}
                disabled={isBusy}
                loading={photoBusy === "removing"}
                className="text-destructive hover:bg-destructive/10 active:bg-destructive/20 touch-manipulation"
                data-testid="button-remove-avatar"
              >
                <Trash2 className="mr-1 h-4 w-4" aria-hidden="true" />
                <span>{p.photoRemove}</span>
              </Button>
            )}
          </div>
          <p className="text-body-sm text-muted-foreground">{p.photoHint}</p>
          {cropSrc === null && photoBusy !== null && (
            <p role="status" className="sr-only">
              {photoBusy === "uploading" ? p.photoUploading : p.photoRemoving}
            </p>
          )}
          {photoError && (
            <p
              id={avatarErrorId}
              role="alert"
              className="text-body-sm text-destructive"
              data-testid="manager-avatar-error"
            >
              {photoError}
            </p>
          )}
        </div>

        {/* Display Name Form */}
        <form
          onSubmit={handleNameSubmit}
          noValidate
          className="border-border mt-4 space-y-3 border-t pt-4"
          data-testid="profile-name-form"
        >
          <Field label={p.displayNameLabel} hint={p.displayNameHint} error={nameError} required>
            <Input
              name="displayName"
              type="text"
              autoComplete="name"
              maxLength={GUEST_NAME_MAX_LENGTH}
              value={nameInput}
              placeholder={p.displayNamePlaceholder}
              readOnly={savingName}
              aria-busy={savingName || undefined}
              disabled={photoBusy !== null}
              onChange={(e) => {
                setNameInput(e.currentTarget.value);
                if (nameError) setNameError(null);
              }}
              data-testid="input-manager-display-name"
            />
          </Field>
          <Button
            type="submit"
            disabled={isBusy || !isNameDirty}
            loading={savingName}
            className="w-full touch-manipulation"
            data-testid="button-save-display-name"
          >
            {savingName ? p.savingName : p.saveName}
          </Button>
        </form>
      </section>

      {/* Square 1:1 Avatar Crop Dialog */}
      <Dialog
        open={cropSrc !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) handleCropCancel();
        }}
      >
        <DialogContent data-testid="avatar-crop-dialog" className="max-w-md">
          <DialogHeader>
            <DialogTitle>{p.cropTitle}</DialogTitle>
            <DialogDescription>{p.cropInstructions}</DialogDescription>
          </DialogHeader>

          {cropSrc && (
            <div className="space-y-3">
              <div
                role="application"
                aria-label={p.cropTitle}
                className="bg-muted relative h-64 w-full overflow-hidden rounded-lg"
              >
                <Cropper
                  image={cropSrc}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  cropShape="round"
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={(_, areaPixels) => setCroppedAreaPixels(areaPixels)}
                />
              </div>
              <div className="flex items-center gap-3">
                <label htmlFor={zoomId} className="text-label-sm text-muted-foreground">
                  {p.cropZoomLabel}
                </label>
                <input
                  id={zoomId}
                  type="range"
                  min={1}
                  max={3}
                  step={0.1}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  disabled={photoBusy !== null}
                  className="accent-primary h-9 flex-1"
                  data-testid="avatar-crop-zoom"
                />
              </div>
              {photoBusy !== null && (
                <p role="status" className="sr-only">
                  {p.photoUploading}
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleCropCancel}
              disabled={photoBusy !== null}
              data-testid="button-avatar-crop-cancel"
            >
              {p.cropCancel}
            </Button>
            <Button
              type="button"
              onClick={handleCropConfirm}
              disabled={!croppedAreaPixels || photoBusy !== null}
              loading={photoBusy === "uploading"}
              data-testid="button-avatar-crop-confirm"
            >
              {p.cropSave}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Section 2: Security & Data */}
      <div className="mb-6">
        <h2 className="text-label-sm text-muted-foreground mb-2 px-1 tracking-wider uppercase">
          {dict.account.securityTitle}
        </h2>
        <div className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border shadow-2xs">
          <Link
            href="/manage/login/password"
            data-testid="link-account-password"
            className="hover:bg-muted/50 active:bg-muted focus-visible:ring-ring flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="bg-primary-soft text-primary-soft-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <KeyRound className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-label-sm text-muted-foreground block">
                  {dict.account.passwordLabel}
                </span>
                <span className="text-label-md text-foreground block">
                  {dict.account.passwordAction}
                </span>
                <span className="text-body-sm text-muted-foreground block">
                  {dict.account.passwordHelper}
                </span>
              </div>
            </div>
            <ChevronRight className="text-muted-foreground h-5 w-5 shrink-0" aria-hidden="true" />
          </Link>
          <SoonItem
            featureKey="account.devices"
            leading={<Smartphone className="h-5 w-5" />}
            data-testid="soon-devices"
          />
          <SoonItem
            featureKey="account.export_data"
            leading={<Download className="h-5 w-5" />}
            data-testid="soon-export-data"
          />
          <SoonItem
            featureKey="account.delete"
            leading={<Trash2 className="text-destructive/80 h-5 w-5" />}
            data-testid="soon-delete-account"
          />
        </div>
      </div>

      {/* Section 4: Sign out */}
      <div className="border-border mt-8 border-t pt-6">
        <form action={signOutAction} data-testid="signout-form">
          <Button
            variant="unstyled"
            size="none"
            type="submit"
            className="border-destructive/30 text-destructive hover:bg-destructive/10 active:bg-destructive/20 focus-visible:ring-destructive text-label-md flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <LogOut className="h-5 w-5" />
            <span>{dict.account.signOut}</span>
          </Button>
        </form>

        <div className="text-label-sm text-muted-foreground mt-4 flex flex-col items-center justify-center gap-1 text-center">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="text-primary h-4 w-4" />
            <span>
              {interpolate(x.posLine, {
                name: APP_METADATA.manager.name,
                version: dict.about.version,
              })}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
