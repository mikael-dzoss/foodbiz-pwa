import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { demoGuests } from "@/lib/repositories/mock/fixtures/guests";
import { isOwnerRole, OwnerRequiredError } from "@/domain/auth";
import { ERASED_PLACEHOLDER, GuestRepoError } from "@/domain/guest";
import { attachGuestNames } from "@/domain/order";
import { getCustomer, listCustomers } from "../customer-data";
import { eraseCustomerContactDetailsAction, updateCustomerAction } from "../customer-actions";

const { auth, revalidatePath } = vi.hoisted(() => ({
  auth: vi.fn(),
  revalidatePath: vi.fn(),
}));
const repos = createMockRepositories();
vi.mock("@/lib/repositories", () => ({ getRepositories: () => repos }));
vi.mock("@/features/auth", () => ({
  requireAuthenticatedAction: auth,
  requireManagerOrOwnerAction: vi.fn(),
  requireOwnerAction: async () => {
    const context = await auth();
    if (!isOwnerRole(context.session?.user?.role ?? "owner")) {
      throw new OwnerRequiredError();
    }
    return context;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath }));

const guest = demoGuests[0];
const input = { id: guest.id, name: "  Alex   Martin ", notes: " Updated notes " };

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  repos.reset();
  auth.mockResolvedValue({
    businessId: guest.businessId,
    session: { user: { role: "owner" }, business: { id: guest.businessId } },
  });
});

describe("customer reads", () => {
  it("lists customer metrics and resolves history by guest ID, newest first", async () => {
    expect(await listCustomers()).toHaveLength(demoGuests.length);
    const detail = await getCustomer(guest.id);
    expect(detail?.summary.guest).toEqual(guest);
    expect(detail?.orders.length).toBeGreaterThan(0);
    expect(detail?.orders.every((o) => o.guestId === guest.id)).toBe(true);
    expect(detail?.orders.map((o) => o.createdAt)).toEqual(
      detail?.orders
        .map((o) => o.createdAt)
        .sort()
        .reverse(),
    );
  });

  it("does not expose guests from another business and handles missing or invalid IDs", async () => {
    expect(await getCustomer("bad")).toBeNull();
    expect(await getCustomer("44444444-4444-4444-8444-444444444499")).toBeNull();
    auth.mockResolvedValue({ businessId: "11111111-1111-4111-8111-999999999999" });
    expect(await listCustomers()).toEqual([]);
    expect(await getCustomer(guest.id)).toBeNull();
  });

  it("propagates authentication and repository failures instead of returning empty data", async () => {
    auth.mockRejectedValueOnce(new Error("Unauthorized"));
    await expect(listCustomers()).rejects.toThrow("Unauthorized");
    vi.spyOn(repos.guests, "list").mockRejectedValueOnce(new Error("Offline"));
    await expect(listCustomers()).rejects.toThrow("Offline");
  });
});

describe("canonical customer edits", () => {
  it("persists name and notes, resolves linked order names and preserves order audit data", async () => {
    const originalOrders = await repos.orders.list(guest.businessId, { guestId: guest.id });
    const result = await updateCustomerAction(input);
    expect(result).toMatchObject({
      ok: true,
      data: { id: guest.id, name: "Alex Martin", notes: "Updated notes" },
    });
    const orders = await repos.orders.list(guest.businessId, { guestId: guest.id });
    const guests = await repos.guests.list(guest.businessId);
    expect(attachGuestNames(orders, guests).every((o) => o.guestName === "Alex Martin")).toBe(true);
    expect(orders).toEqual(originalOrders);
    expect(revalidatePath).toHaveBeenCalledWith("/manage", "layout");
  });

  it("rejects invalid input without modifying the guest", async () => {
    expect(await updateCustomerAction({ ...input, name: " " })).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { name: expect.any(Array) },
    });
    expect(await repos.guests.findById(guest.businessId, guest.id)).toEqual(guest);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rechecks auth and never updates another business's guest", async () => {
    auth.mockRejectedValueOnce(new Error("Unauthorized"));
    await expect(updateCustomerAction(input)).rejects.toThrow("Unauthorized");
    auth.mockResolvedValue({ businessId: "11111111-1111-4111-8111-999999999999" });
    expect(await updateCustomerAction(input)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await repos.guests.findById(guest.businessId, guest.id)).toEqual(guest);
  });

  it("reports save failures without exposing repository internals or false success", async () => {
    vi.spyOn(repos.guests, "update").mockRejectedValueOnce(new Error("private database detail"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await updateCustomerAction(input)).toMatchObject({ ok: false, code: "INTERNAL" });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("private database detail");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses editing an erased guest with CONFLICT reason GUEST_ERASED (incl. concurrent DB race) (#314)", async () => {
    const target = await repos.guests.create(guest.businessId, {
      name: "To Erase",
      phone: "+33699000444",
    });
    await repos.guests.eraseContactDetails(guest.businessId, target.id);

    expect(
      await updateCustomerAction({ id: target.id, name: "Restored", notes: "New" }),
    ).toMatchObject({
      ok: false,
      code: "CONFLICT",
      reason: "GUEST_ERASED",
    });
    expect((await repos.guests.findById(guest.businessId, target.id))?.name).toBe(
      ERASED_PLACEHOLDER,
    );

    // Concurrent race: findById returned non-erased, then DB guard trigger raised GUEST_ERASED
    vi.spyOn(repos.guests, "update").mockRejectedValueOnce(
      new GuestRepoError("erased", "GUEST_ERASED"),
    );
    expect(await updateCustomerAction(input)).toMatchObject({
      ok: false,
      code: "CONFLICT",
      reason: "GUEST_ERASED",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("owner-only guest erasure (#314)", () => {
  it("erases contact details for an owner when the guest has no active orders and revalidates customer pages", async () => {
    const freshGuest = await repos.guests.create(guest.businessId, {
      name: "Old Regular",
      phone: "+33699000111",
      email: "old@example.com",
      address: "10 Rue de Lyon",
      notes: "VIP",
    });
    const result = await eraseCustomerContactDetailsAction({ id: freshGuest.id });
    expect(result).toMatchObject({ ok: true, data: { erasedAt: expect.any(String) } });
    const stored = await repos.guests.findById(guest.businessId, freshGuest.id);
    expect(stored).toMatchObject({
      id: freshGuest.id,
      name: ERASED_PLACEHOLDER,
      phone: null,
      email: null,
      address: null,
      notes: null,
      erasedAt: result.ok ? result.data.erasedAt : null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/manage/customers");
    expect(revalidatePath).toHaveBeenCalledWith(`/manage/customers/${freshGuest.id}`);
    expect(revalidatePath).toHaveBeenCalledWith("/manage", "layout");
  });

  it("returns typed FORBIDDEN for manager and staff without modifying the guest", async () => {
    const target = await repos.guests.create(guest.businessId, {
      name: "Protected Guest",
      phone: "+33699000222",
    });
    for (const role of ["manager", "staff"] as const) {
      auth.mockResolvedValue({
        businessId: guest.businessId,
        session: { user: { role }, business: { id: guest.businessId } },
      });
      expect(await eraseCustomerContactDetailsAction({ id: target.id })).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });
    }
    expect((await repos.guests.findById(guest.businessId, target.id))?.name).toBe(
      "Protected Guest",
    );
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns typed CONFLICT (GUEST_HAS_ACTIVE_ORDERS) while the guest has an active order", async () => {
    const [product] = await repos.products.list(guest.businessId, { visibleOnly: true });
    const activeGuest = await repos.guests.create(guest.businessId, {
      name: "Busy Guest",
      phone: "+33699000333",
    });
    await repos.orders.place(guest.businessId, {
      guestName: "Busy Guest",
      guestPhone: "+33699000333",
      serviceType: "pickup",
      channel: "phone",
      requestedDate: "2030-01-01",
      items: [{ productId: product.id, quantity: 1 }],
    });

    const result = await eraseCustomerContactDetailsAction({ id: activeGuest.id });
    expect(result).toMatchObject({
      ok: false,
      code: "CONFLICT",
      reason: "GUEST_HAS_ACTIVE_ORDERS",
    });
    expect((await repos.guests.findById(guest.businessId, activeGuest.id))?.erasedAt).toBeNull();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("validates strict input, checks auth, maps NOT_FOUND, and keeps internal errors opaque", async () => {
    auth.mockRejectedValueOnce(new Error("Unauthorized"));
    await expect(eraseCustomerContactDetailsAction({ id: guest.id })).rejects.toThrow(
      "Unauthorized",
    );

    expect(await eraseCustomerContactDetailsAction({ id: "bad-id" })).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { id: expect.any(Array) },
    });
    expect(
      await eraseCustomerContactDetailsAction({ id: guest.id, businessId: guest.businessId }),
    ).toMatchObject({ ok: false, code: "VALIDATION" });

    expect(
      await eraseCustomerContactDetailsAction({ id: "44444444-4444-4444-8444-444444444499" }),
    ).toMatchObject({ ok: false, code: "NOT_FOUND", reason: "GUEST_NOT_FOUND" });

    vi.spyOn(repos.guests, "eraseContactDetails").mockRejectedValueOnce(new OwnerRequiredError());
    expect(await eraseCustomerContactDetailsAction({ id: guest.id })).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });

    vi.spyOn(repos.guests, "eraseContactDetails").mockRejectedValueOnce(
      new Error("raw postgres leak"),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await eraseCustomerContactDetailsAction({ id: guest.id });
    expect(failed).toMatchObject({ ok: false, code: "INTERNAL" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("raw postgres leak");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
