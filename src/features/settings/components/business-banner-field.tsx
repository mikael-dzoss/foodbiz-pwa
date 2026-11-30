"use client";

import Image from "next/image";
import { useId, useRef, useState, type ChangeEvent } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { Image as ImageIcon, Loader2, Trash2 } from "lucide-react";
import type { SettingsExtraDictionary } from "@/domain/i18n/areas/settings-extra";
import { BUSINESS_IMAGE_MAX_DIMENSIONS } from "@/domain/business-image";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { compressImageFile } from "@/features/products/utils/image-compression";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { useManagerLocale } from "@/components/i18n";
import { uploadBusinessImageAction } from "../actions";
import { cropImageToFile, readFileAsDataUrl } from "../utils/crop-image";

export interface BusinessBannerFieldProps {
  bannerUrl: string | null;
  onChange: (bannerUrl: string | null) => void;
  labels: Pick<
    SettingsExtraDictionary,
    | "bannerHint"
    | "bannerUpload"
    | "bannerChange"
    | "bannerRemove"
    | "bannerUploading"
    | "bannerError"
    | "cropBannerTitle"
    | "cropBannerInstructions"
    | "cropZoomLabel"
    | "cropSave"
    | "cropCancel"
  >;
  disabled?: boolean;
}

/** Banner picker: opens a 2:1 crop dialog, compresses client-side, uploads right away; profile save persists the URL. */
export function BusinessBannerField({
  bannerUrl,
  onChange,
  labels,
  disabled,
}: BusinessBannerFieldProps) {
  const { locale } = useManagerLocale();
  const inputId = useId();
  const errorId = useId();
  const zoomId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Crop dialog state
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);

  const resetCropState = () => {
    setCropSrc(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setCroppedAreaPixels(null);
      setCropSrc(dataUrl);
    } catch {
      setError(labels.bannerError);
      input.value = "";
    }
  };

  const handleCropCancel = () => {
    if (uploading) return;
    resetCropState();
  };

  const handleCropConfirm = async () => {
    if (!cropSrc || !croppedAreaPixels || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const croppedFile = await cropImageToFile(
        cropSrc,
        croppedAreaPixels,
        "banner-crop.png",
        BUSINESS_IMAGE_MAX_DIMENSIONS.banner.maxWidth,
        BUSINESS_IMAGE_MAX_DIMENSIONS.banner.maxHeight,
      );
      const compressed = await compressImageFile(croppedFile, {
        ...BUSINESS_IMAGE_MAX_DIMENSIONS.banner,
        format: "image/jpeg",
        quality: 0.85,
        background: "#ffffff",
      });
      const res = await uploadBusinessImageAction({
        kind: "banner",
        base64Data: compressed.dataUrl,
      });
      if (res.ok) {
        onChange(res.data.imageUrl);
        resetCropState();
      } else {
        setError(actionErrorMessage(res, locale));
        resetCropState();
      }
    } catch {
      setError(labels.bannerError);
      resetCropState();
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2.5" data-testid="business-banner-field">
      <div className="relative aspect-2/1 w-full overflow-hidden rounded-xl">
        {bannerUrl ? (
          <Image
            src={bannerUrl}
            alt=""
            fill
            sizes="(max-width: 448px) 100vw, 400px"
            unoptimized={bannerUrl.startsWith("data:")}
            data-testid="business-banner-preview"
            className="border-border rounded-xl border object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            data-testid="business-banner-empty"
            className="border-border bg-muted/40 text-muted-foreground flex h-full w-full items-center justify-center rounded-xl border border-dashed"
          >
            <ImageIcon className="h-7 w-7 opacity-60" />
          </div>
        )}
        {uploading && (
          <div className="bg-background/80 absolute inset-0 flex items-center justify-center rounded-xl">
            <Loader2 className="text-primary h-5 w-5 animate-spin motion-reduce:animate-none" />
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            variant="secondary"
            size="sm"
            className="has-focus-visible:ring-ring cursor-pointer rounded-lg has-focus-visible:ring-2 has-focus-visible:ring-offset-2 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            <label htmlFor={inputId} aria-disabled={uploading || disabled}>
              {bannerUrl ? labels.bannerChange : labels.bannerUpload}
              <input
                ref={inputRef}
                id={inputId}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFile}
                disabled={uploading || disabled}
                aria-describedby={error ? errorId : undefined}
                className="sr-only"
                data-testid="input-business-banner"
              />
            </label>
          </Button>
          {bannerUrl && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setError(null);
                onChange(null);
              }}
              disabled={uploading || disabled}
              className="text-destructive hover:bg-destructive/10 min-h-9"
              data-testid="button-remove-banner"
            >
              <Trash2 className="mr-1 h-4 w-4" aria-hidden="true" /> {labels.bannerRemove}
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs">{labels.bannerHint}</p>
        <p role="status" className="sr-only">
          {uploading ? labels.bannerUploading : ""}
        </p>
        <p
          id={errorId}
          aria-live="assertive"
          className="text-destructive text-xs"
          data-testid="business-banner-error"
        >
          {error}
        </p>
      </div>

      <Dialog
        open={cropSrc !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) handleCropCancel();
        }}
      >
        <DialogContent data-testid="banner-crop-dialog" className="max-w-md">
          <DialogHeader>
            <DialogTitle>{labels.cropBannerTitle}</DialogTitle>
            <DialogDescription>{labels.cropBannerInstructions}</DialogDescription>
          </DialogHeader>

          {cropSrc && (
            <div className="space-y-3">
              <div
                role="application"
                aria-label={labels.cropBannerTitle}
                className="bg-muted relative h-56 w-full overflow-hidden rounded-lg"
              >
                <Cropper
                  image={cropSrc}
                  crop={crop}
                  zoom={zoom}
                  aspect={2}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={(_, areaPixels) => setCroppedAreaPixels(areaPixels)}
                />
              </div>
              <div className="flex items-center gap-3">
                <label htmlFor={zoomId} className="text-muted-foreground text-xs font-medium">
                  {labels.cropZoomLabel}
                </label>
                <input
                  id={zoomId}
                  type="range"
                  min={1}
                  max={3}
                  step={0.1}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  disabled={uploading}
                  className="accent-primary h-9 flex-1"
                  data-testid="banner-crop-zoom"
                />
              </div>
              <p role="status" className="sr-only">
                {uploading ? labels.bannerUploading : ""}
              </p>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleCropCancel}
              disabled={uploading}
              data-testid="button-crop-cancel"
            >
              {labels.cropCancel}
            </Button>
            <Button
              type="button"
              onClick={handleCropConfirm}
              disabled={!croppedAreaPixels || uploading}
              loading={uploading}
              data-testid="button-crop-confirm"
            >
              {labels.cropSave}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
