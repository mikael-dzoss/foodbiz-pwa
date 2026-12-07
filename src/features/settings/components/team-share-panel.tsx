"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Copy, Mail, MessageCircle, Send, Share2, X } from "lucide-react";
import { formatDate } from "@/domain/formatting";
import { interpolate, type SettingsDictionary, type SupportedLocale } from "@/domain/i18n";
import { Alert, Button, Input } from "@/components/ui";
import type { IssuedInvitationData } from "../team-actions";

export type ShareEmailStatus =
  | { readonly state: "sent"; readonly email: string }
  | { readonly state: "error"; readonly message: string; readonly hasFreshLink: boolean }
  | null;

export interface TeamSharePanelProps {
  issued: IssuedInvitationData;
  origin: "create" | "reshare" | "email";
  /** Incremented when creating or re-sharing so the panel focuses its heading and scrolls into view. */
  focusTrigger: number;
  emailEnabled: boolean;
  emailResult: ShareEmailStatus;
  sendingEmail: boolean;
  onSendEmail: (invitationId: string) => void;
  onClose: () => void;
  locale: SupportedLocale;
  timeZone: string;
  dict: SettingsDictionary["team"];
  roleLabel: string;
  closeLabel: string;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for restricted/non-secure contexts.
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.className = "sr-only";
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  try {
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

const subscribeNever = () => () => {};

/**
 * Displays a newly issued or rotated single-use invitation link with Web Share, WhatsApp,
 * mailto, clipboard copy with fallback, and explicit opt-in email delivery (#522).
 */
export function TeamSharePanel({
  issued,
  origin,
  focusTrigger,
  emailEnabled,
  emailResult,
  sendingEmail,
  onSendEmail,
  onClose,
  locale,
  timeZone,
  dict,
  roleLabel,
  closeLabel,
}: TeamSharePanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canNativeShare = useSyncExternalStore(
    subscribeNever,
    () => typeof navigator !== "undefined" && typeof navigator.share === "function",
    () => false,
  );
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [copyAnnouncement, setCopyAnnouncement] = useState("");
  const [copyErrorLink, setCopyErrorLink] = useState<string | null>(null);
  const [shareErrorLink, setShareErrorLink] = useState<string | null>(null);

  useEffect(() => {
    const heading = headingRef.current;
    if (!heading) return;
    heading.focus();
    heading.scrollIntoView?.({ block: "nearest" });
    // Re-focus after Radix ConfirmDialog finishes close-focus restoration on re-share.
    const timer = setTimeout(() => {
      heading.focus();
      heading.scrollIntoView?.({ block: "nearest" });
    }, 50);
    return () => clearTimeout(timer);
  }, [focusTrigger]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isCopied = copiedLink === issued.link;
  const copyError = copyErrorLink === issued.link ? dict.copyFailed : null;
  const shareError = shareErrorLink === issued.link ? dict.shareFailed : null;
  const expiryLabel = formatDate(issued.expiresAt, timeZone, locale, "long");

  const handleCopy = async () => {
    setCopyAnnouncement("");
    setCopyErrorLink(null);
    const ok = await copyTextWithFallback(issued.link);
    if (ok) {
      setCopiedLink(issued.link);
      setCopyAnnouncement(dict.linkCopiedAnnouncement);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedLink(null);
        setCopyAnnouncement("");
      }, 2500);
    } else {
      setCopiedLink(null);
      setCopyAnnouncement("");
      setCopyErrorLink(issued.link);
      linkInputRef.current?.focus();
      linkInputRef.current?.select();
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return;
    setShareErrorLink(null);
    try {
      await navigator.share({
        title: issued.share.subject,
        text: issued.share.message,
        url: issued.link,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setShareErrorLink(issued.link);
    }
  };

  return (
    <section
      aria-labelledby="team-share-heading"
      data-testid="team-share-panel"
      className="border-primary/40 bg-card mb-6 space-y-3 rounded-2xl border p-4 shadow-2xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h2
            ref={headingRef}
            id="team-share-heading"
            tabIndex={-1}
            className="text-title-sm text-foreground focus:outline-none"
          >
            {dict.sharePanelTitle}
          </h2>
          <p
            className="text-body-sm text-muted-foreground mt-0.5 wrap-anywhere"
            data-testid="team-share-meta"
          >
            {interpolate(dict.sharePanelMeta, {
              email: issued.email,
              role: roleLabel,
              date: expiryLabel,
            })}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label={closeLabel}
          data-testid="team-share-close"
          className="h-9 min-h-9 w-9 min-w-9 shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      {origin === "reshare" && (
        <Alert tone="info" data-testid="team-share-rotated-notice">
          {dict.sharePanelRotatedNotice}
        </Alert>
      )}

      <div>
        <Input
          ref={linkInputRef}
          type="text"
          readOnly
          value={issued.link}
          aria-label={dict.inviteLinkLabel}
          onClick={(event) => event.currentTarget.select()}
          data-testid="team-share-link-input"
          className="font-mono"
        />
      </div>

      <p role="status" className="sr-only" data-testid="team-share-copy-status">
        {copyAnnouncement}
      </p>

      {copyError && (
        <Alert tone="error" data-testid="team-share-copy-error">
          {copyError}
        </Alert>
      )}

      {shareError && (
        <Alert tone="error" data-testid="team-share-native-error">
          {shareError}
        </Alert>
      )}

      <div className="space-y-2">
        <div className="xs:flex-row flex flex-col gap-2">
          {canNativeShare && (
            <Button
              type="button"
              onClick={handleNativeShare}
              data-testid="team-share-native"
              className="w-full flex-1 touch-manipulation gap-2"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>{dict.shareNativeButton}</span>
            </Button>
          )}
          <Button
            type="button"
            variant={canNativeShare ? "outline" : "default"}
            onClick={handleCopy}
            data-testid="team-share-copy"
            className="w-full flex-1 touch-manipulation gap-2"
          >
            {isCopied ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isCopied ? dict.linkCopiedButton : dict.copyLinkButton}</span>
          </Button>
        </div>

        <div className="xs:grid-cols-2 grid grid-cols-1 gap-2">
          <Button asChild variant="whatsapp" className="w-full touch-manipulation gap-2">
            <a
              href={issued.share.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="team-share-whatsapp"
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{dict.shareWhatsappButton}</span>
            </a>
          </Button>

          <Button asChild variant="outline" className="w-full touch-manipulation gap-2">
            <a href={issued.share.mailtoUrl} data-testid="team-share-mailto">
              <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{dict.shareEmailAppButton}</span>
            </a>
          </Button>
        </div>

        {emailEnabled && (
          <Button
            type="button"
            variant="secondary"
            loading={sendingEmail}
            disabled={sendingEmail}
            onClick={() => onSendEmail(issued.invitationId)}
            data-testid="team-share-send-email"
            className="w-full touch-manipulation gap-2"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>{sendingEmail ? dict.sendingEmailButton : dict.sendEmailButton}</span>
          </Button>
        )}
      </div>

      {emailResult && (
        <Alert
          tone={
            emailResult.state === "sent" ? "info" : emailResult.hasFreshLink ? "warning" : "error"
          }
          icon={emailResult.state === "sent" ? <Check className="h-4 w-4" /> : undefined}
          data-testid="team-share-email-result"
        >
          {emailResult.state === "sent"
            ? interpolate(dict.emailSentNotice, { email: emailResult.email })
            : emailResult.message}
        </Alert>
      )}
    </section>
  );
}
