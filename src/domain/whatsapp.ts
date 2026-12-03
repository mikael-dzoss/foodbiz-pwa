import { resolveFulfilmentDisplay } from "./collection-point";
import { formatCalendarDate, formatMoney } from "./formatting";
import { interpolate, type SupportedLocale, type WhatsAppOrderMessageCopy } from "./i18n";
import { deliveryAddressWithPostcode, publicDeliveryAddress, type PublicOrder } from "./order";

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
  readonly copy: WhatsAppOrderMessageCopy;
}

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
  copy,
}: WhatsAppOrderMessageInput): string {
  const reference = `#${order.orderNumber ?? "—"}`;
  const header = interpolate(copy.header, { businessName, reference });

  const itemLines = order.items.map(
    (item) => `• ${item.quantity} × ${item.productName} — ${formatMoney(item.totalPrice, locale)}`,
  );

  const totalLine = interpolate(copy.total, {
    amount: formatMoney(order.totalAmount, locale),
  });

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
    lines.push(interpolate(copy.deliveryTo, { address: deliveryAddress }));
  } else if (fulfilment?.kind === "collection_point") {
    const place = fulfilment.address
      ? `${fulfilment.name} (${fulfilment.address})`
      : fulfilment.name;
    lines.push(interpolate(copy.collectionPoint, { place }));
  } else if (fulfilment?.kind === "pickup") {
    const place = fulfilment.address
      ? `${fulfilment.name} (${fulfilment.address})`
      : fulfilment.name;
    lines.push(interpolate(copy.pickup, { place }));
  } else if (order.serviceType === "delivery") {
    lines.push(copy.fulfilmentDelivery);
  }

  const trimmedDate = order.requestedDate?.trim();
  if (trimmedDate) {
    const formattedDate = formatCalendarDate(trimmedDate, locale);
    const trimmedTime = order.requestedTime?.trim();
    const slot = trimmedTime
      ? interpolate(copy.slotWithTime, { date: formattedDate, time: trimmedTime })
      : formattedDate;
    lines.push(interpolate(copy.requestedFor, { slot }));
  }

  const paymentLabel = copy.paymentMethods[order.paymentPreference];
  lines.push(interpolate(copy.payment, { method: paymentLabel }));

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
