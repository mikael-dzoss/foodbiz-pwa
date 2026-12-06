import { formatDate } from "@/domain/formatting";
import {
  buildInvitationShareMessage,
  buildInvitationShareSubject,
  formatInvitationRoleLabel,
  normalizeInvitationEmail,
  sanitizeInvitationHeaderText,
  type InvitationShareInput,
} from "@/domain/invitations";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";

export interface InvitationEmailContent {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes HTML special characters before interpolating user-controlled text into email markup. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

function assertHttpUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Invitation email link must use http or https");
  }
  return parsed.toString();
}

/**
 * Builds localized EN/FR plain-text and minimal escaped HTML email content for a team invitation.
 * Always states the exact email address the invitee must sign in with.
 */
export function buildInvitationEmailContent(input: InvitationShareInput): InvitationEmailContent {
  const safeLinkUrl = assertHttpUrl(input.link);
  const timeZone = input.timeZone ?? DEFAULT_TIMEZONE;
  const normalizedEmail = normalizeInvitationEmail(input.email);
  const safeBusiness = sanitizeInvitationHeaderText(input.businessName);
  const safeInviter = input.inviterName ? sanitizeInvitationHeaderText(input.inviterName) : "";
  const roleLabel = formatInvitationRoleLabel(input.role, input.locale);
  const expiryLabel = formatDate(input.expiresAt, timeZone, input.locale, "long");

  const subject = buildInvitationShareSubject(safeBusiness, input.locale);
  const baseText = buildInvitationShareMessage({
    ...input,
    businessName: safeBusiness,
    inviterName: safeInviter || null,
    email: normalizedEmail,
    link: safeLinkUrl,
    timeZone,
  });

  const footerText =
    input.locale === "fr"
      ? "Si vous n'attendiez pas cette invitation, vous pouvez ignorer cet e-mail."
      : "If you weren't expecting this invitation, you can safely ignore this email.";

  const text = `${baseText}\n\n${footerText}`;

  const hBusiness = escapeHtml(safeBusiness);
  const hInviter = escapeHtml(safeInviter);
  const hRole = escapeHtml(roleLabel);
  const hEmail = escapeHtml(normalizedEmail);
  const hExpiry = escapeHtml(expiryLabel);
  const hLink = escapeHtml(safeLinkUrl);
  const hFooter = escapeHtml(footerText);

  const heading =
    input.locale === "fr"
      ? `Rejoindre ${hBusiness} sur FoodBiz`
      : `Join ${hBusiness} on FoodBiz`;

  const introHtml =
    input.locale === "fr"
      ? hInviter
        ? `${hInviter} vous invite à rejoindre <strong>${hBusiness}</strong> en tant que <strong>${hRole}</strong>.`
        : `Vous êtes invité(e) à rejoindre <strong>${hBusiness}</strong> en tant que <strong>${hRole}</strong>.`
      : hInviter
        ? `${hInviter} invited you to join <strong>${hBusiness}</strong> as a <strong>${hRole}</strong>.`
        : `You&#39;re invited to join <strong>${hBusiness}</strong> as a <strong>${hRole}</strong>.`;

  const signInNoticeHtml =
    input.locale === "fr"
      ? `Connectez-vous avec l&#39;adresse <strong>${hEmail}</strong> pour accepter cette invitation.`
      : `Sign in with <strong>${hEmail}</strong> to accept this invitation.`;

  const ctaLabel =
    input.locale === "fr" ? escapeHtml("Accepter l'invitation") : escapeHtml("Accept invitation");

  const expiryHtml =
    input.locale === "fr"
      ? `Ce lien à usage unique expire le ${hExpiry}.`
      : `This single-use link expires on ${hExpiry}.`;

  const fallbackLabel =
    input.locale === "fr"
      ? "Si le bouton ne fonctionne pas, copiez et collez ce lien dans votre navigateur :"
      : "If the button doesn&#39;t work, copy and paste this link into your browser:";

  const html = [
    "<!doctype html>",
    `<html lang="${input.locale}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background:#f7f7f5;color:#18181b;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;line-height:1.5;">',
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px;padding:24px;">',
    `<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;">${heading}</h1>`,
    `<p style="margin:0 0 16px;font-size:15px;">${introHtml}</p>`,
    `<p style="margin:0 0 20px;padding:12px 14px;background:#f4f4f5;border-radius:8px;font-size:14px;">${signInNoticeHtml}</p>`,
    `<p style="margin:0 0 20px;"><a href="${hLink}" style="display:inline-block;padding:12px 20px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:15px;">${ctaLabel}</a></p>`,
    `<p style="margin:0 0 12px;font-size:13px;color:#52525b;">${expiryHtml}</p>`,
    `<p style="margin:0 0 8px;font-size:12px;color:#52525b;">${fallbackLabel}</p>`,
    `<p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#3f3f46;">${hLink}</p>`,
    `<hr style="border:none;border-top:1px solid #e4e4e7;margin:16px 0;">`,
    `<p style="margin:0;font-size:12px;color:#71717a;">${hFooter}</p>`,
    "</div>",
    "</body>",
    "</html>",
  ].join("");

  return { subject, text, html };
}
