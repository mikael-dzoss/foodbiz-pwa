import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDictionary } from "@/domain/i18n";
import { publicOrderSchema } from "@/domain/order";
import { createDefaultFixtures } from "@/lib/repositories/mock/fixtures";
import { formatMoney } from "@/domain/formatting";
import { OrderConfirmationView } from "../components/order-confirmation-view";

afterEach(() => {
  vi.unstubAllGlobals();
});

for (const locale of ["en", "fr"] as const) {
  describe(`${locale} confirmation`, () => {
    const dict = getDictionary(locale);
    const fixtures = createDefaultFixtures();
    const order = publicOrderSchema.parse({ ...fixtures.orders[0], paid: "unpaid", status: "NEW" });
    const props = {
      order,
      locale,
      dict,
      token: "secret-link",
      businessName: fixtures.business.name,
      businessAddress: fixtures.business.address,
    };

    it.each(["revolut", "wero"] as const)(
      "shows exact %s recipient, amount and reference",
      (method) => {
        render(
          <OrderConfirmationView
            {...props}
            order={{ ...order, paymentPreference: method }}
            settings={{
              ...fixtures.settings,
              revolutRevtag: "@recipient",
              weroIdentifier: "pay@example.test",
            }}
          />,
        );
        expect(screen.getByTestId("confirmation-payment").textContent).toContain(
          method === "revolut" ? "@recipient" : "pay@example.test",
        );
        expect(screen.getByTestId("confirmation-payment").textContent).toContain(
          formatMoney(order.totalAmount, locale),
        );
        expect(screen.getByTestId("confirmation-payment").textContent).toContain(
          `#${order.orderNumber}`,
        );
        // #234: emphasised reference instruction, no handover note, italic disclaimer
        expect(screen.getByTestId("confirmation-payment-reference").textContent).toBe(
          dict.orderConfirmation.paymentReference.replace("{reference}", `#${order.orderNumber}`),
        );
        expect(screen.queryByTestId("confirmation-handover-prepare")).toBeNull();
        const disclaimer = screen.getByTestId("confirmation-payment-disclaimer");
        expect(disclaimer.textContent?.startsWith("*")).toBe(true);
        expect(disclaimer.className).toContain("italic");
        expect(
          screen.getByRole("link", { name: dict.storefront.trackOrder }).getAttribute("href"),
        ).toBe(`/${locale}/order/secret-link`);
        expect(screen.getByText(order.items[0].productName)).toBeDefined();
      },
    );

    it("shows handover instructions matching enabled cash/card methods without exposing payment identifiers", () => {
      const { rerender } = render(
        <OrderConfirmationView
          {...props}
          order={{ ...order, paymentPreference: "on_handover" }}
          settings={{
            ...fixtures.settings,
            revolutRevtag: "@hidden",
            paymentMethods: { cash: true, card: false, revolut: true, wero: true },
          }}
        />,
      );
      expect(screen.getByText(dict.orderConfirmation.handoverCash)).toBeDefined();
      expect(screen.queryByText("@hidden")).toBeNull();
      expect(screen.getByTestId("confirmation-handover-prepare").textContent).toBe(
        dict.orderConfirmation.handoverPrepare,
      );
      expect(screen.queryByTestId("confirmation-payment-reference")).toBeNull();

      rerender(
        <OrderConfirmationView
          {...props}
          order={{ ...order, paymentPreference: "on_handover" }}
          settings={{
            ...fixtures.settings,
            paymentMethods: { cash: false, card: true, revolut: true, wero: true },
          }}
        />,
      );
      expect(screen.getByText(dict.orderConfirmation.handoverCard)).toBeDefined();
      expect(screen.getByTestId("confirmation-handover-prepare").textContent).toBe(
        dict.orderConfirmation.handoverPrepareCard,
      );

      rerender(
        <OrderConfirmationView
          {...props}
          order={{ ...order, paymentPreference: "on_handover" }}
          settings={{
            ...fixtures.settings,
            paymentMethods: { cash: true, card: true, revolut: true, wero: true },
          }}
        />,
      );
      expect(screen.getByText(dict.orderConfirmation.handoverCashCard)).toBeDefined();
      expect(screen.getByTestId("confirmation-handover-prepare").textContent).toBe(
        dict.orderConfirmation.handoverPrepare,
      );
    });

    it("explains missing configuration instead of inventing a recipient", () => {
      render(
        <OrderConfirmationView
          {...props}
          order={{ ...order, paymentPreference: "revolut" }}
          settings={null}
        />,
      );
      expect(screen.getByText(dict.orderConfirmation.unavailable)).toBeDefined();
    });

    it.each(["paid", "refunded"] as const)("does not request another payment when %s", (paid) => {
      render(
        <OrderConfirmationView
          {...props}
          order={{ ...order, paid }}
          settings={fixtures.settings}
        />,
      );
      expect(screen.queryByRole("button", { name: dict.orderConfirmation.copy })).toBeNull();
      expect(screen.queryByTestId("confirmation-payment-disclaimer")).toBeNull();
    });

    it("does not request payment for a cancelled order", () => {
      render(
        <OrderConfirmationView
          {...props}
          order={{ ...order, status: "CANCELLED" }}
          settings={fixtures.settings}
        />,
      );
      expect(screen.queryByTestId("confirmation-payment-disclaimer")).toBeNull();
      expect(screen.getByText(dict.orderTracking.statuses.CANCELLED)).toBeDefined();
    });

    it("copies only the recipient and announces clipboard failures", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      render(
        <OrderConfirmationView
          {...props}
          order={{ ...order, paymentPreference: "revolut" }}
          settings={{ ...fixtures.settings, revolutRevtag: "@recipient" }}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: dict.orderConfirmation.copy }));
      await waitFor(() =>
        expect(screen.getByRole("status").textContent).toBe(dict.orderConfirmation.copied),
      );
      expect(writeText).toHaveBeenCalledWith("@recipient");
      writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
      fireEvent.click(screen.getByRole("button", { name: dict.orderConfirmation.copy }));
      await waitFor(() =>
        expect(screen.getByRole("status").textContent).toBe(dict.orderConfirmation.copyFailed),
      );
    });

    it("shows the delivery address for delivery orders and hides it for pickup (#352)", () => {
      const deliveryAddress = "42 Avenue des Champs-Élysées";
      const { rerender } = render(
        <OrderConfirmationView
          {...props}
          order={{
            ...order,
            serviceType: "delivery",
            deliveryAddress,
            deliveryPostcode: "75008",
          }}
          settings={fixtures.settings}
        />,
      );

      const addressSection = screen.getByTestId("confirmation-delivery-address");
      expect(
        screen.getByRole("heading", { name: dict.orderTracking.fulfillmentDetails }),
      ).toBeDefined();
      expect(addressSection.querySelector("dl dt")?.textContent).toBe(
        locale === "fr" ? "Livraison à" : "Delivery to",
      );
      expect(addressSection.querySelector("dl dd")?.textContent).toBe(`${deliveryAddress}, 75008`);

      rerender(
        <OrderConfirmationView
          {...props}
          order={{ ...order, serviceType: "pickup", deliveryAddress }}
          settings={fixtures.settings}
        />,
      );
      expect(screen.queryByTestId("confirmation-delivery-address")).toBeNull();
      expect(screen.queryByText(deliveryAddress)).toBeNull();

      rerender(
        <OrderConfirmationView
          {...props}
          order={{ ...order, serviceType: "delivery", deliveryAddress: null }}
          settings={fixtures.settings}
        />,
      );
      expect(screen.queryByTestId("confirmation-delivery-address")).toBeNull();
    });

    it("shows Collect at block with relay or shop fallback and encoded Directions link only for pickup (#387)", () => {
      const relayAddress = "12 Place Jean Jaurès, 93100 Montreuil";
      const { rerender } = render(
        <OrderConfirmationView
          {...props}
          order={{
            ...order,
            serviceType: "delivery",
            deliveryMethod: "collection_point",
            collectionPoint: { name: "Marché de Montreuil", address: relayAddress },
          }}
          settings={fixtures.settings}
        />,
      );

      const pickupSection = screen.getByTestId("confirmation-collection-point");
      expect(
        screen.getByRole("heading", { name: dict.orderTracking.collectAt, level: 2 }),
      ).toBeDefined();
      expect(pickupSection.querySelector("h2")?.textContent).toBe(dict.orderTracking.collectAt);
      expect(screen.getByTestId("confirmation-pickup-name").textContent).toBe(
        "Marché de Montreuil",
      );
      expect(screen.getByTestId("confirmation-pickup-address").textContent).toBe(relayAddress);
      const directionsLink = screen.getByTestId("confirmation-directions-link");
      expect(directionsLink.getAttribute("href")).toBe(
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(relayAddress)}`,
      );
      expect(directionsLink.getAttribute("target")).toBe("_blank");
      expect(directionsLink.getAttribute("rel")).toBe("noopener noreferrer");
      expect(directionsLink.getAttribute("aria-label")).toBe(
        locale === "fr"
          ? "Itinéraire vers Marché de Montreuil (ouvre un nouvel onglet)"
          : "Directions to Marché de Montreuil (opens in a new tab)",
      );

      // Shop fallback when collectionPoint name is null (tracking RPC shop pickup)
      rerender(
        <OrderConfirmationView
          {...props}
          order={{
            ...order,
            serviceType: "pickup",
            collectionPoint: { name: null, address: fixtures.business.address ?? null },
          }}
          settings={fixtures.settings}
        />,
      );
      expect(screen.getByTestId("confirmation-pickup-name").textContent).toBe(
        fixtures.business.name,
      );
      expect(screen.getByTestId("confirmation-pickup-address").textContent).toBe(
        fixtures.business.address,
      );
      expect(screen.getByTestId("confirmation-directions-link").getAttribute("href")).toBe(
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fixtures.business.address!)}`,
      );

      // Delivery shows nothing for Collect at
      rerender(
        <OrderConfirmationView
          {...props}
          order={{
            ...order,
            serviceType: "delivery",
            deliveryAddress: "10 Rue de Rivoli, Paris",
            collectionPoint: { name: "Marché de Montreuil", address: relayAddress },
          }}
          settings={fixtures.settings}
        />,
      );
      expect(screen.queryByTestId("confirmation-collection-point")).toBeNull();
      expect(screen.queryByTestId("confirmation-directions-link")).toBeNull();
    });

    it("renders WhatsApp order link with encoded summary, reference, and aria-label (#92)", () => {
      render(
        <OrderConfirmationView
          {...props}
          businessWhatsappNumber="+33 6 39 98 00 01"
          settings={fixtures.settings}
        />,
      );

      const waLink = screen.getByTestId("confirmation-whatsapp-link");
      expect(waLink.getAttribute("target")).toBe("_blank");
      expect(waLink.getAttribute("rel")).toBe("noopener noreferrer");
      expect(waLink.getAttribute("aria-label")).toBe(dict.orderConfirmation.sendOnWhatsAppAria);
      expect(waLink.textContent).toContain(dict.orderConfirmation.sendOnWhatsApp);

      const href = waLink.getAttribute("href") ?? "";
      expect(href.startsWith("https://wa.me/33639980001?text=")).toBe(true);
      const decoded = decodeURIComponent(href.split("?text=")[1] ?? "");
      expect(decoded).toContain(`#${order.orderNumber}`);
      expect(decoded).toContain(order.items[0].productName);
      expect(decoded).toContain(formatMoney(order.totalAmount, locale));
      expect(decoded).not.toContain("secret-link");
      if (locale === "fr") {
        expect(decoded).toContain("Bonjour ");
        expect(decoded).toContain("Total\u00A0:");
      } else {
        expect(decoded).toContain("Hello ");
        expect(decoded).toContain("Total:");
      }
    });

    it("hides WhatsApp order link when businessWhatsappNumber is missing (#92)", () => {
      render(
        <OrderConfirmationView
          {...props}
          businessWhatsappNumber={null}
          settings={fixtures.settings}
        />,
      );
      expect(screen.queryByTestId("confirmation-whatsapp-link")).toBeNull();
    });

    it("hides WhatsApp order link when businessWhatsappNumber is blank (#92)", () => {
      render(
        <OrderConfirmationView
          {...props}
          businessWhatsappNumber="   "
          settings={fixtures.settings}
        />,
      );
      expect(screen.queryByTestId("confirmation-whatsapp-link")).toBeNull();
    });

    it.each(["CANCELLED", "COMPLETED"] as const)(
      "hides WhatsApp order link when order is in terminal status %s (#92)",
      (terminalStatus) => {
        render(
          <OrderConfirmationView
            {...props}
            order={{ ...order, status: terminalStatus }}
            businessWhatsappNumber="+33 6 39 98 00 01"
            settings={fixtures.settings}
          />,
        );
        expect(screen.queryByTestId("confirmation-whatsapp-link")).toBeNull();
      },
    );
  });
}
