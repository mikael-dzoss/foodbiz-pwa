import { resolveFulfilmentDisplay } from "./collection-point";
import { formatCalendarDate, formatMoney } from "./formatting";
import type { SupportedLocale } from "./i18n/types";
import {
  deliveryAddressWithPostcode,
  publicDeliveryAddress,
  type PaymentPreference,
  type PublicOrder,
} from "./order";

export interface WhatsAppOrderMessageInput {
  readonly order: Pick<
    PublicOrder,
    | "orderNumber"
    | "items"
    | "totalAmount"
    | "serviceType"
    | "deliveryMethod"
    | "deliveryAddress"
    | "deliveryPostcode"
    | "collectionPoint"
    | "requestedDate"
    | "requestedTime"
    | "paymentPreference"
  >;
  readonly businessName: string;
  readonly businessAddress?: string | null;
  readonly locale: SupportedLocale;
}

const PAYMENT_LABELS: Record<SupportedLocale, Record<PaymentPreference, string>> = {
  en: {
    on_handover: "Cash/card on handover",
    revolut: "Revolut",
    wero: "Wero",
  },
  fr: {
    on_handover: "Espèces/carte à la remise",
    revolut: "Revolut",
    wero: "Wero",
  },
};

/**
 * Strips all non-digit characters from a WhatsApp phone number.
 * Returns `null` when missing, empty, or containing no digits.
 */
export function sanitizeWhatsAppNumber(whatsappNumber: string | null | undefined): string | null {
  if (!whatsappNumber) return null;
  const digits = whatsappNumber.replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
}

/**
 * Builds a clean, localized prefilled order summary message for WhatsApp.
 * Never includes tracking tokens or secrets.
 */
export function buildWhatsAppOrderMessage({
  order,
  businessName,
  businessAddress,
  locale,
}: WhatsAppOrderMessageInput): string {
  const reference = `#${order.orderNumber ?? "—"}`;
  const isFr = locale === "fr";

  const header = isFr
    ? `Bonjour ${businessName}, voici ma commande ${reference} :`
    : `Hello ${businessName}, here is my order ${reference}:`;

  const itemLines = order.items.map(
    (item) => `• ${item.quantity} × ${item.productName} — ${formatMoney(item.totalPrice, locale)}`,
  );

  const totalLine = isFr
    ? `Total : ${formatMoney(order.totalAmount, locale)}`
    : `Total: ${formatMoney(order.totalAmount, locale)}`;

  const lines: string[] = [header, ...itemLines, totalLine];

  const deliveryAddress = deliveryAddressWithPostcode(
    publicDeliveryAddress(order.serviceType, order.deliveryAddress),
    order.deliveryPostcode,
  );
  const fulfilment = resolveFulfilmentDisplay(
    order.serviceType,
    order.deliveryMethod,
    order.collectionPoint,
    { name: businessName, address: businessAddress },
    order.deliveryAddress,
    businessName,
  );

  if (deliveryAddress) {
    lines.push(isFr ? `Livraison à : ${deliveryAddress}` : `Delivery to: ${deliveryAddress}`);
  } else if (fulfilment?.kind === "collection_point") {
    const place = fulfilment.address
      ? `${fulfilment.name} (${fulfilment.address})`
      : fulfilment.name;
    lines.push(isFr ? `Point de retrait : ${place}` : `Collection point: ${place}`);
  } else if (fulfilment?.kind === "pickup") {
    const place = fulfilment.address
      ? `${fulfilment.name} (${fulfilment.address})`
      : fulfilment.name;
    lines.push(isFr ? `Retrait : ${place}` : `Pickup: ${place}`);
  } else if (order.serviceType === "delivery") {
    lines.push(isFr ? "Mode : Livraison" : "Fulfilment: Delivery");
  }

  const trimmedDate = order.requestedDate?.trim();
  if (trimmedDate) {
    const formattedDate = formatCalendarDate(trimmedDate, locale);
    const trimmedTime = order.requestedTime?.trim();
    const slot = trimmedTime
      ? `${formattedDate} ${isFr ? "à" : "at"} ${trimmedTime}`
      : formattedDate;
    lines.push(isFr ? `Prévu pour : ${slot}` : `Requested for: ${slot}`);
  }

  const paymentLabel = PAYMENT_LABELS[locale][order.paymentPreference];
  lines.push(isFr ? `Paiement : ${paymentLabel}` : `Payment: ${paymentLabel}`);

  return lines.join("\n");
}

/**
 * Builds a `https://wa.me/<digits>?text=<encoded>` URL or returns `null` when
 * the WhatsApp number has no valid digits.
 */
export function buildWhatsAppOrderUrl(
  whatsappNumber: string | null | undefined,
  message: string,
): string | null {
  const digits = sanitizeWhatsAppNumber(whatsappNumber);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
