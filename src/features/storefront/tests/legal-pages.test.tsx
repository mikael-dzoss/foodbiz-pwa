import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getDictionary, type SupportedLocale } from "@/domain/i18n";
import type { StorefrontBusiness } from "@/domain/storefront-business";
import { LegalPageView, type LegalPageKind } from "../components/legal-page-view";
import LegalPrivacyPage, {
  generateMetadata as generatePrivacyMetadata,
} from "@/app/[locale]/legal/privacy/page";
import LegalTermsPage, {
  generateMetadata as generateTermsMetadata,
} from "@/app/[locale]/legal/terms/page";
import LegalNoticePage, {
  generateMetadata as generateNoticeMetadata,
} from "@/app/[locale]/legal/notice/page";

const fullBusiness: StorefrontBusiness = {
  name: "Les Saveurs du Continent",
  description: "Cuisine maison",
  phone: "+33 6 39 98 00 01",
  email: "bonjour@saveurscontinent.fr",
  whatsappNumber: "+33 6 39 98 00 02",
  address: "12 Rue du Commerce, 75015 Paris",
  registrationNumber: "123 456 789 00012",
  latitude: 48.85,
  longitude: 2.35,
  logoUrl: null,
  bannerUrl: null,
  instagramUrl: "",
  facebookUrl: "",
  tiktokUrl: "",
};

const minimalBusiness: StorefrontBusiness = {
  name: "Boutique Sans Coordonnees",
  description: "",
  phone: "",
  email: "",
  whatsappNumber: "",
  address: "",
  registrationNumber: "",
};

vi.mock("@/features/storefront/catalog-data", () => ({
  getStorefrontCatalog: vi.fn(async () => ({
    business: fullBusiness,
    settings: null,
    collectionPoints: [],
    categories: [],
    products: [],
    currentYear: 2026,
  })),
}));

describe("Legal pages (#97)", () => {
  it.each<SupportedLocale>(["en", "fr"])(
    "renders Privacy, Terms, and Legal Notice pages in %s with cross-navigation and back link",
    async (locale) => {
      const dict = getDictionary(locale).legal;
      const pages: ReadonlyArray<[LegalPageKind, typeof LegalPrivacyPage]> = [
        ["privacy", LegalPrivacyPage],
        ["terms", LegalTermsPage],
        ["notice", LegalNoticePage],
      ];

      for (const [kind, PageComponent] of pages) {
        const element = await PageComponent({ params: Promise.resolve({ locale }) });
        const { unmount } = render(element);

        expect(screen.getByTestId(`legal-page-${kind}`)).toBeDefined();
        expect(screen.getByRole("heading", { level: 1, name: dict[kind].title })).toBeDefined();

        const backLink = screen.getByTestId("legal-back-link");
        expect(backLink.getAttribute("href")).toBe(`/${locale}`);

        const privacyNav = screen.getByTestId("legal-nav-privacy");
        const termsNav = screen.getByTestId("legal-nav-terms");
        const noticeNav = screen.getByTestId("legal-nav-notice");

        expect(privacyNav.getAttribute("href")).toBe(`/${locale}/legal/privacy`);
        expect(termsNav.getAttribute("href")).toBe(`/${locale}/legal/terms`);
        expect(noticeNav.getAttribute("href")).toBe(`/${locale}/legal/notice`);

        expect(screen.getByTestId(`legal-nav-${kind}`).getAttribute("aria-current")).toBe("page");
        unmount();
      }
    },
  );

  it.each<SupportedLocale>(["en", "fr"])(
    "renders privacy policy required disclosures, retention, processors, storage keys, and erasure contact in %s",
    (locale) => {
      const dict = getDictionary(locale).legal;
      const { container } = render(
        <LegalPageView kind="privacy" business={fullBusiness} locale={locale} dict={dict} />,
      );

      const text = container.textContent ?? "";
      // Data collected, retention, processors & hosting region
      expect(text).toContain("Supabase");
      expect(text).toContain("Vercel");
      expect(text).toContain("IGN Géoplateforme");
      expect(text).toContain(locale === "fr" ? "Union européenne" : "European Union");
      expect(text).toContain(locale === "fr" ? "3 ans" : "3 years");
      expect(text).toContain(locale === "fr" ? "10 ans" : "10 years");
      expect(text).toContain(locale === "fr" ? "13 mois" : "13 months");
      expect(text).toContain("Do-Not-Track");
      expect(text).toContain("Global Privacy Control");
      expect(text).toContain(
        locale === "fr"
          ? "Votre adresse IP n'est pas transmise et le texte n'est pas conservé."
          : "Your IP address is not shared and the text is not stored.",
      );

      // No cookie banner notice & essential storage keys
      expect(screen.getByTestId("legal-no-cookie-banner").textContent).toBe(
        dict.privacy.noCookieBanner,
      );
      const storageList = screen.getByTestId("legal-storage-list");
      expect(storageList.textContent).toContain("foodbiz_storefront_cart");
      expect(storageList.textContent).toContain("foodbiz_guest_contact");
      expect(storageList.textContent).toContain("foodbiz_locale");
      expect(storageList.textContent).toContain("foodbiz_orders_default_period");
      expect(storageList.textContent).toContain("foodbiz_manager_tip_shown");
      expect(storageList.textContent).toContain("foodbiz_manager_tour_session_dismissed");

      // Clickable erasure contact channels
      const erasureContact = screen.getByTestId("legal-erasure-contact");
      expect(erasureContact).toBeDefined();
      expect(screen.getByTestId("legal-erasure-email").getAttribute("href")).toBe(
        "mailto:bonjour@saveurscontinent.fr",
      );
      expect(screen.getByTestId("legal-erasure-phone").getAttribute("href")).toBe(
        "tel:+33639980001",
      );
      expect(screen.getByTestId("legal-erasure-whatsapp").getAttribute("href")).toBe(
        "https://wa.me/33639980002",
      );
    },
  );

  it.each(["not a phone", "   "])("omits unparseable phone links for %j", (phone) => {
    const dict = getDictionary("en").legal;
    render(
      <LegalPageView
        kind="privacy"
        business={{ ...minimalBusiness, phone }}
        locale="en"
        dict={dict}
      />,
    );

    expect(screen.queryByTestId("legal-erasure-phone")).toBeNull();
  });

  it("omits invalid email links while preserving the displayed value", () => {
    const dict = getDictionary("en").legal;
    const invalidEmail = "not-an-email?subject=x";
    render(
      <LegalPageView
        kind="notice"
        business={{ ...minimalBusiness, email: invalidEmail }}
        locale="en"
        dict={dict}
      />,
    );

    expect(screen.getByTestId("legal-detail-email").textContent).toContain(invalidEmail);
    expect(screen.getByTestId("legal-detail-email").querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it("hides business details on privacy and shows them on terms", () => {
    const dict = getDictionary("en").legal;
    const { unmount } = render(
      <LegalPageView kind="privacy" business={fullBusiness} locale="en" dict={dict} />,
    );
    expect(screen.queryByTestId("legal-business-details")).toBeNull();
    expect(screen.queryByRole("region", { name: dict.contact.businessDetails })).toBeNull();
    unmount();

    render(<LegalPageView kind="terms" business={fullBusiness} locale="en" dict={dict} />);
    expect(screen.getByTestId("legal-business-details")).toBeDefined();
    expect(screen.getByRole("region", { name: dict.contact.businessDetails })).toBeDefined();
  });

  it.each<SupportedLocale>(["en", "fr"])(
    "labels legal navigation and rights contact distinctly in %s",
    (locale) => {
      const dict = getDictionary(locale).legal;
      render(<LegalPageView kind="privacy" business={fullBusiness} locale={locale} dict={dict} />);
      expect(screen.getByRole("navigation", { name: dict.navigation.label })).toBeDefined();
      expect(screen.getByRole("region", { name: dict.contact.rightsTitle })).toBeDefined();
      const hiddenNewTabNotice = screen.getByText((_, element) =>
        Boolean(
          element?.classList.contains("sr-only") &&
          element.textContent?.includes(dict.contact.opensInNewTab),
        ),
      );
      expect(hiddenNewTabNotice).toBeDefined();
    },
  );

  it("renders dynamic business details when configured and omits empty optional fields", () => {
    const dict = getDictionary("en").legal;

    const { unmount } = render(
      <LegalPageView kind="notice" business={fullBusiness} locale="en" dict={dict} />,
    );

    expect(screen.getByTestId("legal-detail-business-name").textContent).toContain(
      fullBusiness.name,
    );
    expect(screen.getByTestId("legal-detail-registration-number").textContent).toContain(
      fullBusiness.registrationNumber!,
    );
    expect(screen.getByTestId("legal-detail-address").textContent).toContain(fullBusiness.address!);
    expect(screen.getByTestId("legal-detail-email").textContent).toContain(fullBusiness.email!);
    expect(screen.getByTestId("legal-detail-phone").textContent).toContain(fullBusiness.phone!);
    expect(screen.getByTestId("legal-detail-whatsapp").textContent).toContain(
      fullBusiness.whatsappNumber!,
    );
    unmount();

    // Minimal business: empty fields must NOT be rendered
    render(<LegalPageView kind="notice" business={minimalBusiness} locale="en" dict={dict} />);
    expect(screen.getByTestId("legal-detail-business-name").textContent).toContain(
      minimalBusiness.name,
    );
    expect(screen.queryByTestId("legal-detail-registration-number")).toBeNull();
    expect(screen.queryByTestId("legal-detail-address")).toBeNull();
    expect(screen.queryByTestId("legal-detail-email")).toBeNull();
    expect(screen.queryByTestId("legal-detail-phone")).toBeNull();
    expect(screen.queryByTestId("legal-detail-whatsapp")).toBeNull();
  });

  it("omits erasure contact block on privacy page when no contact channel is configured", () => {
    const dict = getDictionary("fr").legal;
    render(<LegalPageView kind="privacy" business={minimalBusiness} locale="fr" dict={dict} />);
    expect(screen.queryByTestId("legal-erasure-contact")).toBeNull();
  });

  it.each<SupportedLocale>(["en", "fr"])(
    "builds localized metadata and hreflang alternates for all 3 legal routes in %s",
    async (locale) => {
      const dict = getDictionary(locale).legal;

      const privacyMeta = await generatePrivacyMetadata({ params: Promise.resolve({ locale }) });
      expect(privacyMeta.title).toBe(dict.privacy.title);
      expect(privacyMeta.description).toBe(dict.privacy.description);
      expect(privacyMeta.alternates?.canonical).toBe(`/${locale}/legal/privacy`);
      expect(privacyMeta.alternates?.languages).toEqual({
        en: "/en/legal/privacy",
        fr: "/fr/legal/privacy",
        "x-default": "/en/legal/privacy",
      });

      const termsMeta = await generateTermsMetadata({ params: Promise.resolve({ locale }) });
      expect(termsMeta.title).toBe(dict.terms.title);
      expect(termsMeta.alternates?.canonical).toBe(`/${locale}/legal/terms`);

      const noticeMeta = await generateNoticeMetadata({ params: Promise.resolve({ locale }) });
      expect(noticeMeta.title).toBe(dict.notice.title);
      expect(noticeMeta.alternates?.canonical).toBe(`/${locale}/legal/notice`);
    },
  );
});
