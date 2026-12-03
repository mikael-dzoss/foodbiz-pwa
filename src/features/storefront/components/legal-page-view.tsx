import Link from "next/link";
import { z } from "zod";
import { ArrowLeft, Mail, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { interpolate, type LegalDictionary, type SupportedLocale } from "@/domain/i18n";
import type { StorefrontBusiness } from "@/domain/storefront-business";
import { normalizePhoneNumber } from "@/domain/guest";
import { cn } from "@/lib/utils";

export type LegalPageKind = "privacy" | "terms" | "notice";

export interface LegalPageViewProps {
  kind: LegalPageKind;
  business: StorefrontBusiness;
  locale: SupportedLocale;
  dict: LegalDictionary;
}

function buildBusinessContact(business: StorefrontBusiness) {
  const name = business.name?.trim() || "";
  const registrationNumber = business.registrationNumber?.trim() || "";
  const address = business.address?.trim() || "";
  const email = business.email?.trim() || "";
  const phone = business.phone?.trim() || "";
  const whatsapp = business.whatsappNumber?.trim() || "";

  const emailHref = email && z.email().safeParse(email).success ? `mailto:${email}` : "";
  const normalizePhone = (value: string) => {
    if (!value) return "";
    try {
      return normalizePhoneNumber(value);
    } catch {
      return "";
    }
  };
  const normalizedPhone = normalizePhone(phone);
  const normalizedWhatsapp = normalizePhone(whatsapp);

  return {
    name,
    registrationNumber,
    address,
    email,
    phone,
    whatsapp,
    emailHref,
    phoneHref: normalizedPhone ? `tel:${normalizedPhone}` : "",
    whatsappHref: normalizedWhatsapp ? `https://wa.me/${normalizedWhatsapp.slice(1)}` : "",
  };
}

export function LegalPageView({ kind, business, locale, dict }: LegalPageViewProps) {
  const page = dict[kind];
  const contact = buildBusinessContact(business);
  const businessName = contact.name;
  const hasContactChannels = Boolean(
    contact.emailHref || contact.phoneHref || contact.whatsappHref,
  );

  const navItems: ReadonlyArray<{ kind: LegalPageKind; href: string; label: string }> = [
    { kind: "privacy", href: `/${locale}/legal/privacy`, label: dict.navigation.privacy },
    { kind: "terms", href: `/${locale}/legal/terms`, label: dict.navigation.terms },
    { kind: "notice", href: `/${locale}/legal/notice`, label: dict.navigation.notice },
  ];

  const businessDetailRows: ReadonlyArray<{
    id: string;
    label: string;
    value: string;
    href?: string;
    external?: boolean;
  }> = [
    ...(contact.name
      ? [{ id: "business-name", label: dict.contact.businessName, value: contact.name }]
      : []),
    ...(contact.registrationNumber
      ? [
          {
            id: "registration-number",
            label: dict.contact.registrationNumber,
            value: contact.registrationNumber,
          },
        ]
      : []),
    ...(contact.address
      ? [{ id: "address", label: dict.contact.address, value: contact.address }]
      : []),
    ...(contact.email
      ? [
          {
            id: "email",
            label: dict.contact.email,
            value: contact.email,
            href: contact.emailHref || undefined,
          },
        ]
      : []),
    ...(contact.phone && contact.phoneHref
      ? [
          {
            id: "phone",
            label: dict.contact.phone,
            value: contact.phone,
            href: contact.phoneHref,
          },
        ]
      : []),
    ...(contact.whatsapp && contact.whatsappHref
      ? [
          {
            id: "whatsapp",
            label: dict.contact.whatsapp,
            value: contact.whatsapp,
            href: contact.whatsappHref,
            external: true,
          },
        ]
      : []),
  ];

  return (
    <article
      className="mx-auto w-full max-w-2xl space-y-6 px-4 py-6 sm:px-6"
      data-testid={`legal-page-${kind}`}
    >
      <div className="space-y-3">
        <Link
          href={`/${locale}`}
          data-testid="legal-back-link"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{dict.navigation.backToStorefront}</span>
        </Link>

        <header className="space-y-1.5">
          <h1 className="text-title-lg text-foreground" data-testid="legal-page-title">
            {page.title}
          </h1>
          <p className="text-body-sm text-muted-foreground">{page.description}</p>
        </header>

        <nav
          aria-label={dict.navigation.label}
          data-testid="legal-cross-nav"
          className="border-border flex flex-wrap items-center gap-2 border-b pb-4"
        >
          {navItems.map((item) => {
            const active = item.kind === kind;
            return (
              <Link
                key={item.kind}
                href={item.href}
                aria-current={active ? "page" : undefined}
                data-testid={`legal-nav-${item.kind}`}
                className={cn(
                  "focus-visible:ring-ring inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden",
                  active
                    ? "border-primary bg-primary-soft text-primary-soft-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {kind !== "privacy" && businessDetailRows.length > 0 && (
        <section
          aria-labelledby="legal-business-details-title"
          data-testid="legal-business-details"
          className="border-border bg-card rounded-2xl border p-4 shadow-2xs sm:p-5"
        >
          <h2 id="legal-business-details-title" className="text-title-sm text-foreground mb-3">
            {dict.contact.businessDetails}
          </h2>
          <dl className="divide-border divide-y">
            {businessDetailRows.map((row) => (
              <div
                key={row.id}
                data-testid={`legal-detail-${row.id}`}
                className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
              >
                <dt className="text-label-sm text-muted-foreground shrink-0">{row.label}</dt>
                <dd className="text-body-sm text-foreground min-w-0 font-medium wrap-anywhere sm:text-right">
                  {row.href ? (
                    <a
                      href={row.href}
                      target={row.external ? "_blank" : undefined}
                      rel={row.external ? "noopener noreferrer" : undefined}
                      className="text-primary focus-visible:ring-ring inline-flex min-h-9 items-center rounded-sm underline underline-offset-2 focus-visible:ring-2 focus-visible:outline-hidden"
                    >
                      {row.value}
                      {row.external && (
                        <span className="sr-only"> ({dict.contact.opensInNewTab})</span>
                      )}
                    </a>
                  ) : (
                    row.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="space-y-6">
        {page.sections.map((section) => (
          <section key={section.title} className="space-y-2">
            <h2 className="text-title-sm text-foreground">{section.title}</h2>
            <div className="space-y-2.5">
              {section.paragraphs.map((paragraph, index) => (
                <p
                  key={`${section.title}-${index}`}
                  className="text-body-md text-muted-foreground leading-relaxed"
                >
                  {interpolate(paragraph, { businessName })}
                </p>
              ))}
            </div>
          </section>
        ))}

        {kind === "privacy" && hasContactChannels && (
          <section
            aria-labelledby="legal-erasure-contact-title"
            data-testid="legal-erasure-contact"
            className="border-border bg-card space-y-3 rounded-2xl border p-4 shadow-2xs sm:p-5"
          >
            <h2 id="legal-erasure-contact-title" className="text-title-sm text-foreground">
              {dict.contact.rightsTitle}
            </h2>
            <div className="flex flex-wrap gap-2">
              {contact.emailHref && (
                <a
                  href={contact.emailHref}
                  data-testid="legal-erasure-email"
                  className="border-border bg-background text-foreground hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
                >
                  <Mail className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="wrap-anywhere">{contact.email}</span>
                </a>
              )}
              {contact.phone && contact.phoneHref && (
                <a
                  href={contact.phoneHref}
                  data-testid="legal-erasure-phone"
                  className="border-border bg-background text-foreground hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
                >
                  <Phone className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{contact.phone}</span>
                </a>
              )}
              {contact.whatsapp && contact.whatsappHref && (
                <a
                  href={contact.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="legal-erasure-whatsapp"
                  className="border-border bg-background text-foreground hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
                >
                  <MessageCircle className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {dict.contact.whatsapp}: {contact.whatsapp}
                  </span>
                  <span className="sr-only"> ({dict.contact.opensInNewTab})</span>
                </a>
              )}
            </div>
          </section>
        )}

        {kind === "privacy" && (
          <>
            <section className="space-y-3">
              <h2 className="text-title-sm text-foreground">{dict.privacy.storageTitle}</h2>
              <p className="text-body-md text-muted-foreground leading-relaxed">
                {dict.privacy.storageIntro}
              </p>
              <Alert
                tone="info"
                role="none"
                icon={<ShieldCheck className="h-4 w-4" />}
                data-testid="legal-no-cookie-banner"
              >
                {dict.privacy.noCookieBanner}
              </Alert>
              <ul
                data-testid="legal-storage-list"
                className="border-border bg-card divide-border divide-y rounded-2xl border shadow-2xs"
              >
                {dict.privacy.storageItems.map((item) => (
                  <li key={item.key} className="space-y-1.5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="text-foreground font-mono text-xs font-medium break-all">
                        {item.key}
                      </code>
                      <span className="border-border bg-muted text-muted-foreground rounded border px-2 py-0.5 text-xs font-medium">
                        {item.storage}
                      </span>
                    </div>
                    <p className="text-body-sm text-muted-foreground">{item.purpose}</p>
                    <p className="text-body-sm text-muted-foreground">{item.retention}</p>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </article>
  );
}
