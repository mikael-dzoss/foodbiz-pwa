"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { Image as ImageIcon, ImagePlus, X } from "lucide-react";
import { FEEDBACK, type FeedbackSurface } from "@/domain/feedback";
import { getDictionary, interpolate, type SupportedLocale } from "@/domain/i18n";
import { useTheme } from "@/components/theme";
import {
  Alert,
  Button,
  Field,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
  useToastOptional,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import { submitFeedbackAction } from "../actions";
import {
  getFeedbackDraftStore,
  type FeedbackDraftStore,
  type StoredDraftAttachment,
} from "../draft-store";
import { downscaleFeedbackImage } from "../image-downscale";
import {
  countFeedbackCodePoints,
  isValidFeedbackAttachmentBlob,
  validateFeedbackMessage,
} from "../validation";

export interface FeedbackSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  surface: FeedbackSurface;
  locale: SupportedLocale;
  draftStore?: FeedbackDraftStore;
  onSubmitAction?: typeof submitFeedbackAction;
  onClosedFocusReturn?: () => void;
}

interface AttachmentViewItem extends StoredDraftAttachment {
  readonly previewUrl: string | null;
}

function createPreviewUrl(blob: Blob): string | null {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return null;
  }
  return URL.createObjectURL(blob) || null;
}

function revokePreviewUrl(url: string | null | undefined): void {
  if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
}

interface FeedbackSheetBodyProps {
  onRequestClose: () => void;
  /** Closes unconditionally after a successful submit (the parent's pending state is stale there). */
  onSuccessClose: () => void;
  onPendingChange: (pending: boolean) => void;
  businessId: string;
  surface: FeedbackSurface;
  locale: SupportedLocale;
  store: FeedbackDraftStore;
  onSubmitAction: typeof submitFeedbackAction;
}

function FeedbackSheetBody({
  onRequestClose,
  onSuccessClose,
  onPendingChange,
  businessId,
  surface,
  locale,
  store,
  onSubmitAction,
}: FeedbackSheetBodyProps) {
  const dict = getDictionary(locale);
  const feedbackDict = dict.feedback;
  const { theme } = useTheme();
  const toast = useToastOptional();
  const pathname = usePathname();

  const attachmentsLabelId = useId();
  const attachmentHintId = useId();
  const attachmentErrorId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submitErrorRef = useRef<HTMLDivElement>(null);
  const activeUrlsRef = useRef<string[]>([]);

  const [message, setMessage] = useState(() => store.loadMessage(surface, businessId));
  const [attachments, setAttachments] = useState<AttachmentViewItem[]>([]);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [isPending, setIsPending] = useState(false);

  // Sync ref for cleanup on unmount without triggering setState inside effects.
  useEffect(() => {
    activeUrlsRef.current = attachments
      .map((item) => item.previewUrl)
      .filter((url): url is string => url !== null);
  }, [attachments]);

  useEffect(() => {
    return () => {
      for (const url of activeUrlsRef.current) {
        revokePreviewUrl(url);
      }
    };
  }, []);

  // Load saved IndexedDB screenshot Blobs asynchronously when the sheet opens.
  useEffect(() => {
    let active = true;
    void store.loadAttachments(surface, businessId).then((savedAttachments) => {
      const items = savedAttachments.slice(0, FEEDBACK.MAX_ATTACHMENTS).map((item) => ({
        ...item,
        previewUrl: createPreviewUrl(item.blob),
      }));
      if (!active) {
        for (const item of items) revokePreviewUrl(item.previewUrl);
        return;
      }
      setAttachments(items);
    });

    return () => {
      active = false;
    };
  }, [store, surface, businessId]);

  const setPendingState = (next: boolean) => {
    setIsPending(next);
    onPendingChange(next);
  };

  const characterCount = countFeedbackCodePoints(message);
  const isOverMaxLength = characterCount > FEEDBACK.MESSAGE_MAX_LENGTH;
  const remainingSlots = Math.max(0, FEEDBACK.MAX_ATTACHMENTS - attachments.length);
  const attachmentDescribedBy = [attachmentHintId, attachmentError ? attachmentErrorId : undefined]
    .filter(Boolean)
    .join(" ");

  const handleMessageChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = event.target.value;
    setMessage(nextValue);
    store.saveMessage(surface, businessId, nextValue);
    if (submitError) setSubmitError(null);
    if (messageError && validateFeedbackMessage(nextValue, feedbackDict).ok) {
      setMessageError(null);
    }
  };

  const handleMessageBlur = () => {
    if (message.length === 0) return;
    const validation = validateFeedbackMessage(message, feedbackDict);
    if (!validation.ok) {
      setMessageError(validation.error);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const pickedFiles = Array.from(input.files ?? []);
    if (pickedFiles.length === 0) return;

    setAttachmentError(null);
    setSubmitError(null);

    if (remainingSlots <= 0) {
      setAttachmentError(
        interpolate(feedbackDict.validationTooManyImages, { max: FEEDBACK.MAX_ATTACHMENTS }),
      );
      input.value = "";
      return;
    }

    const overflowed = pickedFiles.length > remainingSlots;
    const batch = pickedFiles.slice(0, remainingSlots);
    setIsProcessingImages(true);

    try {
      const added: AttachmentViewItem[] = [];
      let batchError: string | null = overflowed
        ? interpolate(feedbackDict.validationTooManyImages, { max: FEEDBACK.MAX_ATTACHMENTS })
        : null;

      for (const file of batch) {
        const result = await downscaleFeedbackImage(file);
        if (!result.ok) {
          if (result.code === "UNSUPPORTED_TYPE") {
            batchError = feedbackDict.validationImageType;
          } else if (result.code === "TOO_LARGE") {
            batchError = feedbackDict.validationImageTooLarge;
          } else {
            batchError = feedbackDict.validationImageFailed;
          }
          continue;
        }

        if (!isValidFeedbackAttachmentBlob(result.blob)) {
          batchError = feedbackDict.validationImageFailed;
          continue;
        }

        added.push({
          id:
            typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: result.name,
          blob: result.blob,
          previewUrl: createPreviewUrl(result.blob),
        });
      }

      if (added.length > 0) {
        const nextAttachments = [...attachments, ...added].slice(0, FEEDBACK.MAX_ATTACHMENTS);
        setAttachments(nextAttachments);
        await store.saveAttachments(
          surface,
          businessId,
          nextAttachments.map(({ id, name, blob }) => ({ id, name, blob })),
        );
      }

      if (batchError) {
        setAttachmentError(batchError);
      }
    } finally {
      setIsProcessingImages(false);
      input.value = "";
    }
  };

  const handleRemoveAttachment = async (id: string) => {
    if (isPending) return;
    const target = attachments.find((item) => item.id === id);
    if (target) revokePreviewUrl(target.previewUrl);

    const nextAttachments = attachments.filter((item) => item.id !== id);
    setAttachments(nextAttachments);
    setAttachmentError(null);
    setSubmitError(null);
    await store.saveAttachments(
      surface,
      businessId,
      nextAttachments.map(({ id: attId, name, blob }) => ({ id: attId, name, blob })),
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending || isProcessingImages) return;

    setSubmitError(null);

    const messageValidation = validateFeedbackMessage(message, feedbackDict);
    if (!messageValidation.ok) {
      setMessageError(messageValidation.error);
      textareaRef.current?.focus();
      return;
    }

    if (
      attachments.length > FEEDBACK.MAX_ATTACHMENTS ||
      attachments.some((item) => !isValidFeedbackAttachmentBlob(item.blob))
    ) {
      setAttachmentError(feedbackDict.validationImageFailed);
      return;
    }

    setMessageError(null);
    setAttachmentError(null);
    setPendingState(true);

    try {
      const formData = new FormData();
      const currentPath =
        pathname || (typeof window !== "undefined" ? window.location.pathname : "/");
      const viewport =
        typeof window !== "undefined"
          ? `${window.innerWidth}x${window.innerHeight}`.slice(0, FEEDBACK.VIEWPORT_MAX_LENGTH)
          : "";

      formData.set("surface", surface);
      formData.set("path", currentPath);
      formData.set("locale", locale);
      formData.set("theme", theme);
      if (viewport) {
        formData.set("viewport", viewport);
      }
      formData.set("message", message);

      for (const item of attachments) {
        const file = new File([item.blob], item.name, { type: "image/webp" });
        formData.append("attachments", file);
      }

      const result = await onSubmitAction(formData);
      if (!result.ok) {
        setSubmitError(feedbackDict.errors[result.code] ?? feedbackDict.errors.INTERNAL);
        if (result.fieldErrors?.message?.length) {
          setMessageError(feedbackDict.errors.VALIDATION);
        }
        submitErrorRef.current?.focus();
        return;
      }

      for (const item of attachments) {
        revokePreviewUrl(item.previewUrl);
      }
      await store.clearDraft(surface, businessId);
      setMessage("");
      setAttachments([]);
      setMessageError(null);
      setAttachmentError(null);
      setSubmitError(null);
      setPendingState(false);
      onSuccessClose();

      if (result.data.failedAttachmentCount > 0) {
        toast?.showToast(
          interpolate(feedbackDict.partialUploadToast, {
            count: result.data.failedAttachmentCount,
          }),
        );
      } else {
        toast?.showToast(feedbackDict.submitSuccessToast);
      }
    } catch {
      setSubmitError(feedbackDict.errors.INTERNAL);
      submitErrorRef.current?.focus();
    } finally {
      setPendingState(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      data-testid="feedback-form"
      className="flex shrink-0 grow flex-col pt-4"
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Field
            label={feedbackDict.messageLabel}
            required
            hint={feedbackDict.privacyNote}
            error={messageError}
            data-testid="feedback-message-field"
          >
            <Textarea
              ref={textareaRef}
              name="message"
              rows={5}
              value={message}
              onChange={handleMessageChange}
              onBlur={handleMessageBlur}
              placeholder={feedbackDict.messagePlaceholder}
              disabled={isPending}
              data-testid="feedback-textarea"
              className="min-h-32 resize-y"
            />
          </Field>
          <p
            data-testid="feedback-character-count"
            className={cn(
              "text-label-sm text-right tabular-nums",
              isOverMaxLength ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {interpolate(feedbackDict.characterCount, {
              count: characterCount,
              max: FEEDBACK.MESSAGE_MAX_LENGTH,
            })}
          </p>
        </div>

        <div className="space-y-2">
          <div
            role="group"
            aria-labelledby={attachmentsLabelId}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span id={attachmentsLabelId} className="text-label-md text-foreground">
              {feedbackDict.attachmentsLabel}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={isPending || isProcessingImages || remainingSlots <= 0}
              aria-describedby={attachmentDescribedBy}
              data-testid="feedback-attach-button"
              className="min-h-9 gap-2"
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              <span>{feedbackDict.attachButton}</span>
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              tabIndex={-1}
              aria-hidden="true"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={handleFileChange}
              disabled={isPending || isProcessingImages || remainingSlots <= 0}
              className="sr-only"
              data-testid="feedback-file-input"
            />
          </div>

          <p id={attachmentHintId} className="text-body-sm text-muted-foreground">
            {interpolate(feedbackDict.attachmentsHint, { max: FEEDBACK.MAX_ATTACHMENTS })}
          </p>

          {attachmentError ? (
            <Alert tone="error" id={attachmentErrorId} data-testid="feedback-attachment-error">
              {attachmentError}
            </Alert>
          ) : null}

          {attachments.length > 0 ? (
            <ul data-testid="feedback-attachments-list" className="grid grid-cols-3 gap-2 pt-1">
              {attachments.map((item, index) => (
                <li
                  key={item.id}
                  data-testid={`feedback-attachment-${index}`}
                  className="border-border bg-muted relative aspect-square overflow-hidden rounded-lg border"
                >
                  {item.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local Object URL preview of client-downscaled WebP Blob
                    <img
                      src={item.previewUrl}
                      alt={interpolate(feedbackDict.screenshotAlt, { index: index + 1 })}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="text-muted-foreground flex h-full w-full items-center justify-center">
                      <ImageIcon className="h-6 w-6" aria-hidden="true" />
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="unstyled"
                    size="none"
                    onClick={() => void handleRemoveAttachment(item.id)}
                    disabled={isPending}
                    aria-label={interpolate(feedbackDict.removeScreenshotAria, {
                      index: index + 1,
                    })}
                    data-testid={`feedback-remove-attachment-${index}`}
                    className="border-border bg-card/95 text-destructive hover:bg-muted focus-visible:ring-ring absolute top-1 right-1 flex min-h-9 min-w-9 items-center justify-center rounded-full border shadow-xs focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {submitError ? (
          <Alert
            ref={submitErrorRef}
            tabIndex={-1}
            tone="error"
            data-testid="feedback-submit-error"
          >
            {submitError}
          </Alert>
        ) : null}
      </div>

      <SheetFooter className="mt-auto">
        <Button
          type="button"
          variant="outline"
          onClick={onRequestClose}
          disabled={isPending}
          data-testid="feedback-cancel"
        >
          {feedbackDict.cancel}
        </Button>
        <Button
          type="submit"
          loading={isPending}
          disabled={isPending || isProcessingImages}
          data-testid="feedback-submit"
        >
          {isPending ? feedbackDict.submitting : feedbackDict.submit}
        </Button>
      </SheetFooter>
    </form>
  );
}

export function FeedbackSheet({
  open,
  onOpenChange,
  businessId,
  surface,
  locale,
  draftStore,
  onSubmitAction = submitFeedbackAction,
  onClosedFocusReturn,
}: FeedbackSheetProps) {
  const dict = getDictionary(locale);
  const feedbackDict = dict.feedback;
  const store = draftStore ?? getFeedbackDraftStore();
  const [isPending, setIsPending] = useState(false);

  const handleSheetOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isPending) return;
    onOpenChange(nextOpen);
  };

  return (
    <Sheet open={open} onOpenChange={handleSheetOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={dict.common.close}
        data-testid="feedback-sheet"
        className="h-feedback-sheet max-h-feedback-sheet flex flex-col gap-0"
        onCloseAutoFocus={(event) => {
          if (onClosedFocusReturn) {
            event.preventDefault();
            onClosedFocusReturn();
          }
        }}
      >
        <SheetHeader className="shrink-0">
          <SheetTitle>{feedbackDict.sheetTitle}</SheetTitle>
          <SheetDescription>{feedbackDict.sheetDescription}</SheetDescription>
        </SheetHeader>

        <FeedbackSheetBody
          onRequestClose={() => handleSheetOpenChange(false)}
          onSuccessClose={() => onOpenChange(false)}
          onPendingChange={setIsPending}
          businessId={businessId}
          surface={surface}
          locale={locale}
          store={store}
          onSubmitAction={onSubmitAction}
        />
      </SheetContent>
    </Sheet>
  );
}
