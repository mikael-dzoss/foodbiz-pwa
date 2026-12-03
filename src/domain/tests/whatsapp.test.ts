import { describe, expect, it } from "vitest";
import { formatCalendarDate, formatMoney } from "../formatting";
import { getDictionary } from "../i18n";
import type { PublicOrder } from "../order";
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppOrderUrl,
  sanitizeWhatsAppNumber,
} from "../whatsapp";

const enCopy = getDictionary("en").orderConfirmation.whatsappMessage;
const frCopy = getDictionary("fr").orderConfirmation.whatsappMessage;

const baseOrder: PublicOrder = {
  businessId: "00000000-0000-0000-0000-000000000001",
  orderNumber: 42,
  serviceType: "pickup",
  deliveryMethod: null,
  status: "NEW",
  paid: "unpaid",
  paymentPreference: "on_handover",
  requestedDate: "2026-12-03",
  requestedTime: "14:30",
  totalAmount: 2450,
  cancellationReason: null,
  deliveryAddress: null,
  deliveryPostcode: null,
  collectionPoint: null,
  createdAt: "2026-12-03T10:00:00.000Z",
  items: [
    {
      productName: "Croissant",
      quantity: 2,
      unitPrice: 250,
      totalPrice: 500,
    },
    {
      productName: "Tarte aux pommes",
      quantity: 1,
      unitPrice: 1950,
      totalPrice: 1950,
    },
  ],
};

describe("sanitizeWhatsAppNumber", () => {
  it("strips spaces, plus signs, dashes, and parentheses", () => {
    expect(sanitizeWhatsAppNumber("+33 6 39 98 00 01")).toBe("33639980001");
    expect(sanitizeWhatsAppNumber("+1 (415) 555-0199")).toBe("14155550199");
    expect(sanitizeWhatsAppNumber("06-12-34-56-78")).toBe("0612345678");
  });

  it("returns null for missing, empty, or non-digit strings", () => {
    expect(sanitizeWhatsAppNumber(undefined)).toBeNull();
    expect(sanitizeWhatsAppNumber(null)).toBeNull();
    expect(sanitizeWhatsAppNumber("")).toBeNull();
    expect(sanitizeWhatsAppNumber("   ")).toBeNull();
    expect(sanitizeWhatsAppNumber("+ --- ()")).toBeNull();
  });
});

describe("buildWhatsAppOrderMessage", () => {
  it("formats a complete EN pickup order summary with scheduled slot and payment", () => {
    const message = buildWhatsAppOrderMessage({
      order: baseOrder,
      businessName: "Atelier Saveurs",
      businessAddress: "12 Rue des Martyrs, 75009 Paris",
      locale: "en",
      copy: enCopy,
    });

    expect(message).toContain("Hello Atelier Saveurs, here is my order #42:");
    expect(message).toContain(`• 2 × Croissant — ${formatMoney(500, "en")}`);
    expect(message).toContain(`• 1 × Tarte aux pommes — ${formatMoney(1950, "en")}`);
    expect(message).toContain(`Total: ${formatMoney(2450, "en")}`);
    expect(message).toContain("Pickup: Atelier Saveurs (12 Rue des Martyrs, 75009 Paris)");
    expect(message).toContain(`Requested for: ${formatCalendarDate("2026-12-03", "en")} at 14:30`);
    expect(message).toContain("Payment: Cash/card on handover");
  });

  it("formats a FR delivery order summary with address and postcode", () => {
    const message = buildWhatsAppOrderMessage({
      order: {
        ...baseOrder,
        serviceType: "delivery",
        deliveryMethod: "standard",
        deliveryAddress: "42 Avenue des Champs-Élysées",
        deliveryPostcode: "75008",
        paymentPreference: "revolut",
        requestedTime: null,
      },
      businessName: "Atelier Saveurs",
      locale: "fr",
      copy: frCopy,
    });

    expect(message).toContain("Bonjour Atelier Saveurs, voici ma commande #42\u00A0:");
    expect(message).toContain(`• 2 × Croissant — ${formatMoney(500, "fr")}`);
    expect(message).toContain(`Total\u00A0: ${formatMoney(2450, "fr")}`);
    expect(message).toContain("Livraison à\u00A0: 42 Avenue des Champs-Élysées, 75008");
    expect(message).toContain(`Prévu pour\u00A0: ${formatCalendarDate("2026-12-03", "fr")}`);
    expect(message).not.toContain(`${formatCalendarDate("2026-12-03", "fr")} à`);
    expect(message).toContain("Paiement\u00A0: Revolut");
  });

  it("formats collection point details in EN and FR", () => {
    const cpOrder: PublicOrder = {
      ...baseOrder,
      serviceType: "delivery",
      deliveryMethod: "collection_point",
      collectionPoint: {
        name: "Marché de Montreuil",
        address: "12 Place Jean Jaurès, 93100 Montreuil",
      },
      paymentPreference: "wero",
    };

    const enMessage = buildWhatsAppOrderMessage({
      order: cpOrder,
      businessName: "Atelier Saveurs",
      locale: "en",
      copy: enCopy,
    });
    expect(enMessage).toContain(
      "Collection point: Marché de Montreuil (12 Place Jean Jaurès, 93100 Montreuil)",
    );
    expect(enMessage).toContain("Payment: Wero");

    const frMessage = buildWhatsAppOrderMessage({
      order: cpOrder,
      businessName: "Atelier Saveurs",
      locale: "fr",
      copy: frCopy,
    });
    expect(frMessage).toContain(
      "Point de retrait\u00A0: Marché de Montreuil (12 Place Jean Jaurès, 93100 Montreuil)",
    );
    expect(frMessage).toContain("Paiement\u00A0: Wero");
  });

  it("falls back to #— when orderNumber is absent and never leaks trackingToken", () => {
    const orderWithToken = {
      ...baseOrder,
      orderNumber: undefined,
      trackingToken: "super-secret-token",
    } as PublicOrder & { trackingToken: string };

    const message = buildWhatsAppOrderMessage({
      order: orderWithToken,
      businessName: "Atelier Saveurs",
      locale: "en",
      copy: enCopy,
    });

    expect(message).toContain("Hello Atelier Saveurs, here is my order #—:");
    expect(message).not.toContain("super-secret-token");
  });
});

describe("buildWhatsAppOrderUrl", () => {
  it("builds a wa.me URL with sanitized digits and URL-encoded message", () => {
    const url = buildWhatsAppOrderUrl("+33 6 39 98 00 01", "Order #42\nTotal: €24.50");
    expect(url).toBe(
      `https://wa.me/33639980001?text=${encodeURIComponent("Order #42\nTotal: €24.50")}`,
    );
  });

  it("returns null when the WhatsApp number has no valid digits", () => {
    expect(buildWhatsAppOrderUrl(null, "Hello")).toBeNull();
    expect(buildWhatsAppOrderUrl("   ", "Hello")).toBeNull();
    expect(buildWhatsAppOrderUrl("invalid", "Hello")).toBeNull();
  });
});
