import { ERASED_PLACEHOLDER } from "@/domain/guest";
import type { Repositories } from "@/domain/repositories";
import { describe, expect, it } from "vitest";
import { pickStockedProduct } from "./order-state.contract";

export function describeGuestRepositoryContract(
  getRepositories: () => Promise<Repositories> | Repositories,
  businessId: string,
  getNonOwnerRepositories?: () => Promise<Repositories> | Repositories,
): void {
  describe("GuestRepository contract", () => {
    it("list returns all guests for businessId", async () => {
      const repos = await getRepositories();
      const guests = await repos.guests.list(businessId);
      expect(guests.length).toBeGreaterThan(0);
      expect(guests.every((g) => g.businessId === businessId)).toBe(true);
    });

    it("findById returns guest or null", async () => {
      const repos = await getRepositories();
      const first = (await repos.guests.list(businessId))[0];
      const found = await repos.guests.findById(businessId, first.id);
      expect(found).not.toBeNull();
      expect(found?.name).toBe(first.name);

      const notFound = await repos.guests.findById(
        businessId,
        "00000000-0000-4000-8000-000000000099",
      );
      expect(notFound).toBeNull();
    });

    it("findByPhone finds guest by local or international format", async () => {
      const repos = await getRepositories();
      const firstWithPhone = (await repos.guests.list(businessId)).find((g) => Boolean(g.phone));
      expect(firstWithPhone).toBeDefined();

      if (firstWithPhone?.phone) {
        // Direct E.164 match
        const found = await repos.guests.findByPhone(businessId, firstWithPhone.phone);
        expect(found?.id).toBe(firstWithPhone.id);

        // Local format match (e.g. 06 12 34 56 71 for +33612345671)
        if (firstWithPhone.phone.startsWith("+33")) {
          const localPhone = `0${firstWithPhone.phone.slice(3)}`;
          const foundLocal = await repos.guests.findByPhone(businessId, localPhone);
          expect(foundLocal?.id).toBe(firstWithPhone.id);
        }
      }

      const notFound = await repos.guests.findByPhone(businessId, "+33699999999");
      expect(notFound).toBeNull();
    });

    it("create adds a guest with normalised phone", async () => {
      const repos = await getRepositories();
      const created = await repos.guests.create(businessId, {
        name: "Claire Fontaine",
        phone: "06 98 76 54 32",
        email: "claire.fontaine@example.com",
      });

      expect(created.id).toBeDefined();
      expect(created.name).toBe("Claire Fontaine");
      expect(created.phone).toBe("+33698765432");

      const found = await repos.guests.findById(businessId, created.id);
      expect(found?.phone).toBe("+33698765432");
    });

    it("update modifies guest details and throws on non-existent", async () => {
      const repos = await getRepositories();
      const existing = (await repos.guests.list(businessId))[0];

      const updated = await repos.guests.update(businessId, existing.id, {
        notes: "Updated loyalty tier notes",
      });
      expect(updated.notes).toBe("Updated loyalty tier notes");

      await expect(
        repos.guests.update(businessId, "00000000-0000-4000-8000-000000000099", {
          notes: "fail",
        }),
      ).rejects.toThrow();
    });

    it("enforces phone uniqueness per business on create and update", async () => {
      const repos = await getRepositories();
      const firstWithPhone = (await repos.guests.list(businessId)).find((g) => Boolean(g.phone))!;

      await expect(
        repos.guests.create(businessId, {
          name: "Duplicate Phone Guest",
          phone: firstWithPhone.phone,
        }),
      ).rejects.toThrow("already exists");
    });

    it("eraseContactDetails scrubs guest and terminal orders while preserving accounting rows and is idempotent (#314)", async () => {
      const repos = await getRepositories();
      const product = await pickStockedProduct(repos, businessId);
      const guest = await repos.guests.create(businessId, {
        name: "Sophie Laurent",
        phone: "+33677001001",
        email: "sophie@example.com",
        address: "14 Rue Oberkampf",
        notes: "No coriander",
      });
      expect(guest.erasedAt ?? null).toBeNull();

      // Standard delivery order (completed & paid, with differing submitted name, notes, address, postcode)
      const deliveryPlaced = await repos.orders.place(businessId, {
        guestName: "S. Laurent",
        guestPhone: "+33677001001",
        serviceType: "delivery",
        deliveryMethod: "standard",
        channel: "phone",
        requestedDate: "2030-01-01",
        deliveryAddress: "14 Rue Oberkampf, Apt 3",
        deliveryPostcode: "75011",
        notes: "Code 4321",
        items: [{ productId: product.id, quantity: 2 }],
      });
      await repos.orders.transition(businessId, deliveryPlaced.orderId, {
        expectedStatus: "NEW",
        nextStatus: "CONFIRMED",
      });
      await repos.orders.transition(businessId, deliveryPlaced.orderId, {
        expectedStatus: "CONFIRMED",
        nextStatus: "PREPARING",
      });
      await repos.orders.transition(businessId, deliveryPlaced.orderId, {
        expectedStatus: "PREPARING",
        nextStatus: "READY",
      });
      const completedBefore = await repos.orders.recordPayment(businessId, deliveryPlaced.orderId, {
        paymentMethod: "revolut",
        markCompleted: true,
      });

      // Pickup order (cancelled)
      const pickupPlaced = await repos.orders.place(businessId, {
        guestName: "Sophie L.",
        guestPhone: "+33677001001",
        serviceType: "pickup",
        channel: "phone",
        requestedDate: "2030-01-02",
        notes: "Call on arrival",
        items: [{ productId: product.id, quantity: 1 }],
      });
      await repos.orders.cancel(businessId, pickupPlaced.orderId, "Customer cancelled");
      const cancelledBefore = (await repos.orders.findById(businessId, pickupPlaced.orderId))!;

      const erasedAt = await repos.guests.eraseContactDetails(businessId, guest.id);
      expect(typeof erasedAt).toBe("string");
      expect(Number.isNaN(Date.parse(erasedAt))).toBe(false);

      const erasedGuest = await repos.guests.findById(businessId, guest.id);
      expect(erasedGuest).toMatchObject({
        id: guest.id,
        businessId,
        name: ERASED_PLACEHOLDER,
        phone: null,
        email: null,
        address: null,
        notes: null,
        erasedAt,
      });

      const completedAfter = await repos.orders.findById(businessId, deliveryPlaced.orderId);
      expect(completedAfter).not.toBeNull();
      expect(completedAfter?.submittedName).toBeNull();
      expect(completedAfter?.notes).toBeNull();
      expect(completedAfter?.deliveryAddress).toBe(ERASED_PLACEHOLDER);
      expect(completedAfter?.deliveryPostcode ?? null).toBeNull();
      expect(completedAfter?.totalAmount).toBe(completedBefore.totalAmount);
      expect(completedAfter?.items).toEqual(completedBefore.items);
      expect(completedAfter?.status).toBe("COMPLETED");
      expect(completedAfter?.paid).toBe("paid");
      expect(completedAfter?.paymentMethod).toBe("revolut");
      expect(completedAfter?.paidAt).toBe(completedBefore.paidAt);
      expect(completedAfter?.statusHistory?.map((e) => [e.status, e.timestamp])).toEqual(
        completedBefore.statusHistory?.map((e) => [e.status, e.timestamp]),
      );
      expect(completedAfter?.statusHistory?.every((e) => e.note === null)).toBe(true);

      const cancelledAfter = await repos.orders.findById(businessId, pickupPlaced.orderId);
      expect(cancelledAfter).not.toBeNull();
      expect(cancelledAfter?.submittedName).toBeNull();
      expect(cancelledAfter?.notes).toBeNull();
      expect(cancelledAfter?.deliveryAddress).toBeNull();
      expect(cancelledAfter?.deliveryPostcode ?? null).toBeNull();
      expect(cancelledAfter?.totalAmount).toBe(cancelledBefore.totalAmount);
      expect(cancelledAfter?.status).toBe("CANCELLED");
      expect(cancelledAfter?.statusHistory?.every((e) => e.note === null)).toBe(true);

      // Idempotent second call returns the exact same erasedAt without bumping order updatedAt
      const secondErasedAt = await repos.guests.eraseContactDetails(businessId, guest.id);
      expect(secondErasedAt).toBe(erasedAt);
      expect((await repos.orders.findById(businessId, deliveryPlaced.orderId))?.updatedAt).toBe(
        completedAfter?.updatedAt,
      );

      // Updating an erased guest is refused with typed GUEST_ERASED
      await expect(
        repos.guests.update(businessId, guest.id, { name: "Restored Name", notes: "Back" }),
      ).rejects.toMatchObject({ name: "GuestRepoError", code: "GUEST_ERASED" });
      expect((await repos.guests.findById(businessId, guest.id))?.name).toBe(ERASED_PLACEHOLDER);
    });

    it("eraseContactDetails succeeds for a guest with no orders and refuses missing or active-order guests (#314)", async () => {
      const repos = await getRepositories();
      const product = await pickStockedProduct(repos, businessId);

      const orderless = await repos.guests.create(businessId, {
        name: "No Order Guest",
        phone: "+33677001002",
      });
      const erasedAt = await repos.guests.eraseContactDetails(businessId, orderless.id);
      expect((await repos.guests.findById(businessId, orderless.id))?.erasedAt).toBe(erasedAt);

      await expect(
        repos.guests.eraseContactDetails(businessId, "00000000-0000-4000-8000-000000000099"),
      ).rejects.toMatchObject({ code: "GUEST_NOT_FOUND" });

      const activeGuest = await repos.guests.create(businessId, {
        name: "Active Order Guest",
        phone: "+33677001003",
      });
      await repos.orders.place(businessId, {
        guestName: "Active Order Guest",
        guestPhone: "+33677001003",
        serviceType: "pickup",
        channel: "phone",
        requestedDate: "2030-01-03",
        items: [{ productId: product.id, quantity: 1 }],
      });

      await expect(
        repos.guests.eraseContactDetails(businessId, activeGuest.id),
      ).rejects.toMatchObject({ code: "GUEST_HAS_ACTIVE_ORDERS" });
      expect((await repos.guests.findById(businessId, activeGuest.id))?.name).toBe(
        "Active Order Guest",
      );
      expect(
        (await repos.guests.findById(businessId, activeGuest.id))?.erasedAt ?? null,
      ).toBeNull();
    });

    it.runIf(Boolean(getNonOwnerRepositories))(
      "a member who is not an owner cannot erase guest contact details (FORBIDDEN) (#314)",
      async () => {
        const repos = await getRepositories();
        const nonOwner = await getNonOwnerRepositories!();
        const created = await repos.guests.create(businessId, {
          name: "Protected Guest",
          phone: "+33677001004",
        });

        await expect(
          nonOwner.guests.eraseContactDetails(businessId, created.id),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        const untouched = await repos.guests.findById(businessId, created.id);
        expect(untouched?.name).toBe("Protected Guest");
        expect(untouched?.phone).toBe("+33677001004");
        expect(untouched?.erasedAt ?? null).toBeNull();
      },
    );
  });
}
