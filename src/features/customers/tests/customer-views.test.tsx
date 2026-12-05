import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import axe from "axe-core";
import { getDictionary, summarizeCustomers } from "@/domain";
import { demoGuests } from "@/lib/repositories/mock/fixtures/guests";
import { demoOrders } from "@/lib/repositories/mock/fixtures/orders";
import { CustomerList } from "../components/customer-list";
import { CustomerDetail } from "../components/customer-detail";
import { eraseCustomerContactDetailsAction, updateCustomerAction } from "../customer-actions";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../customer-actions", () => ({
  updateCustomerAction: vi.fn(),
  eraseCustomerContactDetailsAction: vi.fn(),
}));
afterEach(() => {
  vi.clearAllMocks();
});
const BUSINESS_TODAY = "2026-10-15";
const summaries = summarizeCustomers(demoGuests, demoOrders);
const guest = demoGuests[0];
const guestFirstWord = guest.name.split(" ")[0];
const guestLocalPhone = guest.phone!.replace(/^\+33/, "0").replace(/(\d{2})(?=\d)/g, "$1 ");
const orders = demoOrders.filter((o) => o.guestId === guest.id);

describe("customer list", () => {
  it("shows metrics and searches names and formatted national phone numbers", () => {
    render(
      <CustomerList
        customers={summaries}
        businessToday={BUSINESS_TODAY}
        locale="en"
        dict={getDictionary().customers}
      />,
    );
    expect(screen.getByRole("link", { name: new RegExp(guest.name) }).getAttribute("href")).toBe(
      `/manage/customers/${guest.id}`,
    );
    expect(screen.getAllByText("Total spent").length).toBe(demoGuests.length);
    const mixedCaseQuery = [...guestFirstWord]
      .map((ch, idx) => (idx % 2 === 0 ? ch.toLowerCase() : ch.toUpperCase()))
      .join("");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: mixedCaseQuery } });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: guestLocalPhone } });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "no match" } });
    expect(screen.getByRole("status").textContent).toContain("No customers match");
  });

  it("shows a distinct empty state and French copy", () => {
    render(
      <CustomerList
        customers={[]}
        businessToday={BUSINESS_TODAY}
        locale="fr"
        dict={getDictionary("fr").customers}
      />,
    );
    expect(screen.getByRole("heading", { name: "Clients" })).toBeDefined();
    expect(screen.getByRole("status").textContent).toContain("première commande");
  });

  it("shows live directory counts and the recent-order sort description", () => {
    render(
      <CustomerList
        customers={summaries}
        businessToday={BUSINESS_TODAY}
        locale="en"
        dict={getDictionary().customers}
      />,
    );
    expect(screen.getByText(`${summaries.length} customers listed`)).toBeDefined();
    expect(screen.getByText("Sorted by recent orders")).toBeDefined();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: guestFirstWord } });
    expect(screen.getByText("1 customer listed")).toBeDefined();
  });

  it("limits long lists and reveals more customers", () => {
    const customers = Array.from({ length: 21 }, (_, i) => ({
      ...summaries[0],
      guest: { ...guest, id: String(i), name: `Customer ${i}` },
    }));
    render(
      <CustomerList
        customers={customers}
        businessToday={BUSINESS_TODAY}
        locale="en"
        dict={getDictionary().customers}
      />,
    );
    expect(screen.getAllByRole("link")).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getAllByRole("link")).toHaveLength(21);
  });

  it("filters non-erased customers due for 3-year retention review using businessToday (#314)", () => {
    const dueWithOldOrder = {
      guest: {
        ...guest,
        id: "due-order",
        name: "Old Order Guest",
        createdAt: "2020-01-01T10:00:00.000Z",
        erasedAt: null,
      },
      orderCount: 1,
      totalSpent: 1500,
      lastOrderDate: "2023-10-14T10:00:00.000Z",
    };
    const exactBoundary = {
      guest: {
        ...guest,
        id: "boundary",
        name: "Exact Three Years",
        createdAt: "2020-01-01T10:00:00.000Z",
        erasedAt: null,
      },
      orderCount: 1,
      totalSpent: 1500,
      lastOrderDate: "2023-10-15T10:00:00.000Z",
    };
    const dueNeverOrdered = {
      guest: {
        ...guest,
        id: "due-created",
        name: "Never Ordered Old",
        createdAt: "2023-05-01T10:00:00.000Z",
        erasedAt: null,
      },
      orderCount: 0,
      totalSpent: 0,
      lastOrderDate: null,
    };
    const alreadyErasedOld = {
      guest: {
        ...guest,
        id: "erased-old",
        name: "***",
        phone: null,
        createdAt: "2020-01-01T10:00:00.000Z",
        erasedAt: "2025-06-01T10:00:00.000Z",
      },
      orderCount: 1,
      totalSpent: 1500,
      lastOrderDate: "2021-01-01T10:00:00.000Z",
    };

    render(
      <CustomerList
        customers={[dueWithOldOrder, exactBoundary, dueNeverOrdered, alreadyErasedOld]}
        businessToday="2026-10-15"
        locale="en"
        dict={getDictionary().customers}
      />,
    );

    expect(screen.getByTestId("customer-erased-badge-erased-old").textContent).toContain(
      "Contact details erased on",
    );
    expect(screen.getAllByRole("link")).toHaveLength(4);

    const radioGroup = screen.getByRole("radiogroup", { name: "Filter customers" });
    expect(radioGroup).toBeDefined();
    const allRadio = screen.getByTestId("customer-filter-all");
    const dueRadio = screen.getByTestId("customer-filter-due-review");
    expect(allRadio.getAttribute("role")).toBe("radio");
    expect(allRadio.getAttribute("aria-checked")).toBe("true");
    expect(dueRadio.getAttribute("role")).toBe("radio");
    expect(dueRadio.getAttribute("aria-checked")).toBe("false");
    expect(dueRadio.textContent).toContain("(2)");

    fireEvent.keyDown(allRadio, { key: "ArrowRight" });
    expect(dueRadio.getAttribute("aria-checked")).toBe("true");

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(screen.getByText("Old Order Guest")).toBeDefined();
    expect(screen.getByText("Never Ordered Old")).toBeDefined();
    expect(screen.queryByText("Exact Three Years")).toBeNull();
    expect(screen.queryByTestId("customer-erased-badge-erased-old")).toBeNull();

    fireEvent.click(allRadio);
    expect(allRadio.getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("link")).toHaveLength(4);
  });

  it("shows a specific empty state when no customers are due for review", () => {
    render(
      <CustomerList
        customers={summaries}
        businessToday="2026-10-15"
        locale="en"
        dict={getDictionary().customers}
      />,
    );
    fireEvent.click(screen.getByTestId("customer-filter-due-review"));
    expect(screen.getByRole("status").textContent).toContain("retention review");
  });
});

describe("customer detail", () => {
  const renderDetail = (phone: string | null = guest.phone ?? null) =>
    render(
      <CustomerDetail
        summary={{ ...summaries[0], guest: { ...guest, phone } }}
        orders={[
          { ...orders[0], submittedName: "Alex" },
          { ...orders[1], submittedName: guest.name },
        ]}
        dict={getDictionary()}
      />,
    );

  it("links contact actions and order history, showing only mismatched submitted names", () => {
    renderDetail();
    expect(screen.getByRole("link", { name: "Call" }).getAttribute("href")).toBe(
      `tel:${guest.phone}`,
    );
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe(
      `https://wa.me/${guest.phone?.slice(1)}`,
    );
    expect(screen.getByTestId(`customer-order-${orders[0].id}`).textContent).toContain(
      "Ordered as Alex",
    );
    expect(screen.queryByText(`Ordered as ${guest.name}`)).toBeNull();
    expect(screen.getByTestId(`customer-order-${orders[0].id}`).getAttribute("href")).toBe(
      `/manage/orders/${orders[0].id}`,
    );
  });

  it("omits contact links for a guest without a phone", () => {
    renderDetail(null);
    expect(screen.queryByRole("link", { name: "Call" })).toBeNull();
    expect(screen.queryByRole("link", { name: "WhatsApp" })).toBeNull();
    expect(screen.getByText("No phone number")).toBeDefined();
  });

  it("shows history status badges, fulfillment and item quantities", () => {
    renderDetail();
    const order = screen.getByTestId(`customer-order-${orders[0].id}`);
    const dict = getDictionary();
    expect(order.querySelectorAll("[data-testid^='customer-order-status-']")).toHaveLength(1);
    expect(order.textContent).toContain(
      orders[0].serviceType === "pickup"
        ? dict.orders.storePickup
        : dict.orders.manual.standardDeliveryOption,
    );
    const itemCount = orders[0].items.reduce((total, item) => total + item.quantity, 0);
    expect(order.textContent).toContain(
      `${itemCount} ${itemCount === 1 ? dict.customers.item : dict.customers.items}`,
    );
    expect(screen.getByText("Newest first")).toBeDefined();
  });

  it("shows Store Pickup, Standard delivery, and Collection point labels in order history (#419)", () => {
    render(
      <CustomerDetail
        summary={{ ...summaries[0], guest }}
        orders={[
          { ...orders[0], id: "ord-p", serviceType: "pickup", deliveryMethod: null },
          {
            ...orders[0],
            id: "ord-s",
            serviceType: "delivery",
            deliveryMethod: "standard",
            deliveryAddress: "12 Rue de Paris",
          },
          {
            ...orders[0],
            id: "ord-c",
            serviceType: "delivery",
            deliveryMethod: "collection_point",
            collectionPoint: { id: null, name: "Marché Central", address: "1 Place Centrale" },
          },
        ]}
        dict={getDictionary()}
      />,
    );

    expect(screen.getByTestId("customer-order-ord-p").textContent).toContain("Store Pickup");
    expect(screen.getByTestId("customer-order-ord-s").textContent).toContain("Standard delivery");
    expect(screen.getByTestId("customer-order-ord-c").textContent).toContain(
      "Collection point · Marché Central",
    );
  });

  it("saves name and notes and updates the canonical name in history", async () => {
    vi.mocked(updateCustomerAction).mockResolvedValue({
      ok: true,
      data: { ...guest, name: "Alex Martin", notes: "New note" },
    });
    renderDetail();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Alex Martin" } });
    fireEvent.change(screen.getByLabelText("Private notes"), { target: { value: "New note" } });
    await act(async () => fireEvent.submit(screen.getByTestId("customer-edit-form")));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("saved"));
    expect(updateCustomerAction).toHaveBeenCalledWith({
      id: guest.id,
      name: "Alex Martin",
      notes: "New note",
    });
    expect(screen.getByRole("heading", { name: "Alex Martin" })).toBeDefined();
    expect(screen.getByTestId("customer-order-history").textContent).toContain("Alex Martin");
  });

  it("announces server validation errors and keeps unsaved input", async () => {
    vi.mocked(updateCustomerAction).mockResolvedValue({
      ok: false,
      code: "VALIDATION",
      message: "invalid",
      fieldErrors: { name: ["Invalid name"] },
    });
    renderDetail();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "A" } });
    await act(async () => fireEvent.submit(screen.getByTestId("customer-edit-form")));
    expect(screen.getByRole("alert").textContent).toContain("Check the name");
    expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).toBe("true");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("A");
  });

  it("has no automated accessibility violations", async () => {
    const { container } = renderDetail();
    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it("lets an owner erase contact details after confirming in a dialog explaining orders are kept (#314)", async () => {
    vi.mocked(eraseCustomerContactDetailsAction).mockResolvedValue({
      ok: true,
      data: { erasedAt: "2026-10-15T12:00:00.000Z" },
    });
    renderDetail();

    fireEvent.click(screen.getByTestId("customer-erase-button"));
    const dialog = screen.getByTestId("customer-erase-dialog");
    expect(dialog.getAttribute("role")).toBe("alertdialog");
    expect(dialog.textContent).toContain("kept for accounting");

    await act(async () => {
      fireEvent.click(screen.getByTestId("customer-erase-dialog-confirm"));
    });

    expect(eraseCustomerContactDetailsAction).toHaveBeenCalledWith({ id: guest.id });
    await waitFor(() => expect(screen.getByTestId("customer-erased-badge")).toBeDefined());
    expect(screen.getByTestId("customer-erased-badge").textContent).toContain(
      "Contact details erased on",
    );
    const successAlert = screen.getByTestId("customer-erased-alert");
    expect(successAlert.getAttribute("role")).toBe("status");
    expect(successAlert.getAttribute("tabindex")).toBe("-1");
    await waitFor(() => expect(document.activeElement).toBe(successAlert));
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole("link", { name: "Call" })).toBeNull();
    expect(screen.queryByRole("link", { name: "WhatsApp" })).toBeNull();
    expect(screen.queryByTestId("customer-edit-form")).toBeNull();
    expect(screen.queryByTestId("customer-erase-button")).toBeNull();
    expect(screen.getByTestId("customer-order-history").textContent).toContain("***");
    expect(screen.queryByText("Ordered as Alex")).toBeNull();
  });

  it("closes the dialog, resets pending state and shows eraseFailed when the action throws (#314)", async () => {
    vi.mocked(eraseCustomerContactDetailsAction).mockRejectedValueOnce(new Error("network drop"));
    renderDetail();

    fireEvent.click(screen.getByTestId("customer-erase-button"));
    expect(screen.getByTestId("customer-erase-dialog")).toBeDefined();

    await act(async () => {
      fireEvent.click(screen.getByTestId("customer-erase-dialog-confirm"));
    });

    expect(screen.queryByTestId("customer-erase-dialog")).toBeNull();
    expect((screen.getByTestId("customer-erase-button") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe(getDictionary().customers.eraseFailed);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows a localized conflict alert when saving an erased guest concurrently (#314)", async () => {
    vi.mocked(updateCustomerAction).mockResolvedValueOnce({
      ok: false,
      code: "CONFLICT",
      reason: "GUEST_ERASED",
      message: "erased",
    });
    renderDetail();
    await act(async () => fireEvent.submit(screen.getByTestId("customer-edit-form")));
    expect(screen.getByRole("alert").textContent).toBe(getDictionary().customers.erasedCannotEdit);
  });

  it("shows a localized conflict alert when erasure is refused due to active orders (#314)", async () => {
    vi.mocked(eraseCustomerContactDetailsAction).mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      reason: "GUEST_HAS_ACTIVE_ORDERS",
      message: "active",
    });
    renderDetail();

    fireEvent.click(screen.getByTestId("customer-erase-button"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("customer-erase-dialog-confirm"));
    });

    expect(screen.getByRole("alert").textContent).toContain("active order");
    expect(screen.queryByTestId("customer-erased-badge")).toBeNull();
  });

  it("disables the erase button with an owner-only explanation for non-owners (#314)", () => {
    const dict = getDictionary();
    render(
      <CustomerDetail
        summary={{ ...summaries[0], guest }}
        orders={orders}
        dict={dict}
        eraseDisabledReason={dict.common.ownerOnlyNotice}
      />,
    );
    const button = screen.getByTestId("customer-erase-button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.className).toContain("bg-muted");
    expect(button.className).toContain("text-muted-foreground");
    expect(button.className).toContain("disabled:opacity-100");
    const ownerNote = screen.getByTestId("customer-erase-owner-only");
    const description = screen.getByTestId("customer-erasure-description");
    expect(ownerNote.textContent).toBe(dict.common.ownerOnlyNotice);
    expect(ownerNote.className).toContain("text-xs");
    expect(description.className).toContain("text-xs");
  });

  it("renders a French erased badge instead of contact info and passes axe-core (#314)", async () => {
    const erasedGuest = {
      ...guest,
      name: "***",
      phone: null,
      email: null,
      address: null,
      notes: null,
      erasedAt: "2026-05-12T10:00:00.000Z",
    };
    const { container } = render(
      <CustomerDetail
        summary={{ ...summaries[0], guest: erasedGuest }}
        orders={[]}
        dict={getDictionary("fr")}
      />,
    );
    expect(screen.getByTestId("customer-erased-badge").textContent).toContain(
      "Coordonnées effacées le",
    );
    expect(screen.queryByText("Aucun numéro de téléphone")).toBeNull();
    expect(screen.queryByTestId("customer-edit-form")).toBeNull();
    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
