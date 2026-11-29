"use client";

import Image from "next/image";
import { useId, useState, type ChangeEvent } from "react";
import { Loader2, Trash2 } from "lucide-react";
import type { SettingsExtraDictionary } from "@/domain/i18n/areas/settings-extra";
import { BUSINESS_IMAGE_MAX_DIMENSIONS } from "@/domain/business-image";
import { Button } from "@/components/ui";
import { compressImageFile } from "@/features/products/utils/image-compression";
import { actionErrorMessage } from "@/lib/actions/error-message";
import { useManagerLocale } from "@/components/i18n";
import { uploadBusinessImageAction } from "../actions";

export interface BusinessLogoFieldProps {
  businessName: string;
  logoUrl: string | null;
  onChange: (logoUrl: string | null) => void;
  labels: Pick<
    SettingsExtraDictionary,
    "logoHint" | "logoUpload" | "logoChange" | "logoRemove" | "logoUploading" | "logoError"
  >;
  disabled?: boolean;
}

/** Logo picker: compresses client-side, uploads right away, the profile save persists the URL. */
export function BusinessLogoField({
  businessName,
  logoUrl,
  onChange,
  labels,
  disabled,
}: BusinessLogoFieldProps) {
  const { locale } = useManagerLocale();
  const inputId = useId();
  const errorId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initial = businessName ? businessName[0].toUpperCase() : "B";

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const compressed = await compressImageFile(file, {
        ...BUSINESS_IMAGE_MAX_DIMENSIONS.logo,
        quality: 0.85,
        format: "image/webp",
      });
      const res = await uploadBusinessImageAction({ kind: "logo", base64Data: compressed.dataUrl });
      if (res.ok) onChange(res.data.imageUrl);
      else setError(actionErrorMessage(res, locale));
    } catch {
      setError(labels.logoError);
    } finally {
      setUploading(false);
      input.value = "";
    }
  };

  return (
    <div className="flex items-center gap-4" data-testid="business-logo-field">
      <div className="relative shrink-0">
        {logoUrl ? (
          <Image
            src={logoUrl}
            alt=""
            width={64}
            height={64}
            sizes="64px"
            unoptimized={logoUrl.startsWith("data:")}
            data-testid="business-logo-preview"
            className="border-border h-16 w-16 rounded-full border object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="bg-primary-soft text-primary-soft-foreground flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold"
          >
            {initial}
          </div>
        )}
        {uploading && (
          <div className="bg-background/80 absolute inset-0 flex items-center justify-center rounded-full">
            <Loader2 className="text-primary h-5 w-5 animate-spin motion-reduce:animate-none" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            variant="secondary"
            size="sm"
            className="has-focus-visible:ring-ring cursor-pointer rounded-lg has-focus-visible:ring-2 has-focus-visible:ring-offset-2 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            <label htmlFor={inputId} aria-disabled={uploading || disabled}>
              {logoUrl ? labels.logoChange : labels.logoUpload}
              <input
                id={inputId}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFile}
                disabled={uploading || disabled}
                aria-describedby={error ? errorId : undefined}
                className="sr-only"
                data-testid="input-business-logo"
              />
            </label>
          </Button>
          {logoUrl && (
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
              data-testid="button-remove-logo"
            >
              <Trash2 className="mr-1 h-4 w-4" aria-hidden="true" /> {labels.logoRemove}
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs">{labels.logoHint}</p>
        <p role="status" className="sr-only">
          {uploading ? labels.logoUploading : ""}
        </p>
        <p
          id={errorId}
          aria-live="assertive"
          className="text-destructive text-xs"
          data-testid="business-logo-error"
        >
          {error}
        </p>
      </div>
    </div>
  );
}
