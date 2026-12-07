import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ManagerRequiredError, OwnerRequiredError } from "@/domain/auth";
import { INVITATION, InvitationRepoError } from "@/domain/invitations";
import type { Database } from "@/lib/supabase/database.types";
import {
  createMockRepositories,
  DEMO_BUSINESS_ID,
  DEMO_MANAGER_USER_ID,
  DEMO_OWNER_USER_ID,
} from "../mock";
import { createSupabaseRepositories, INVITATION_SAFE_COLUMNS } from "../supabase";

const INV_ID = "aa111111-1111-4111-8111-111111111111";
const OTHER_BIZ_ID = "bb222222-2222-4222-8222-222222222222";
const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
const TOKEN_1 = "1".repeat(64);
const TOKEN_2 = "2".repeat(64);

const sha256Hex = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

describe("InvitationRepository (#520)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("mock adapter", () => {
    it("creates invitations storing only sha256 token_hash with 7-day expiry and lists pending newest-first", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
      const repos = createMockRepositories();

      const first = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "  Alice@Example.COM ",
        role: "manager",
      });
      expect(first.token).toMatch(/^[0-9a-f]{64}$/);
      expect(first.expiresAt).toBe("2026-12-13T12:00:00.000Z");
      expect(repos.getInvitationTokenHash(first.invitationId)).toBe(sha256Hex(first.token));
      expect(repos.getInvitationTokenHash(first.invitationId)).not.toBe(first.token);

      vi.advanceTimersByTime(60_000);
      const second = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "bob@example.com",
        role: "staff",
      });

      const pending = await repos.invitations.listPending(DEMO_BUSINESS_ID);
      expect(pending.map((i) => i.email)).toEqual(["bob@example.com", "alice@example.com"]);
      expect("tokenHash" in pending[0]).toBe(false);

      // Cloned outputs cannot mutate internal store
      pending.pop();
      expect(await repos.invitations.listPending(DEMO_BUSINESS_ID)).toHaveLength(2);

      const found = await repos.invitations.findById(DEMO_BUSINESS_ID, second.invitationId);
      expect(found?.email).toBe("bob@example.com");
      expect(await repos.invitations.findById(OTHER_BIZ_ID, second.invitationId)).toBeNull();

      repos.reset();
      expect(await repos.invitations.listPending(DEMO_BUSINESS_ID)).toEqual([]);
      expect(repos.getInvitationTokenHash(first.invitationId)).toBeNull();
    });

    it("refreshes an existing pending invitation in place instead of duplicating", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
      const repos = createMockRepositories();

      const first = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "repeat@example.com",
        role: "staff",
      });
      const oldHash = repos.getInvitationTokenHash(first.invitationId);

      vi.advanceTimersByTime(2 * 24 * 60 * 60 * 1000);
      const refreshed = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "REPEAT@example.com",
        role: "manager",
      });

      expect(refreshed.invitationId).toBe(first.invitationId);
      expect(refreshed.token).not.toBe(first.token);
      expect(refreshed.expiresAt).toBe("2026-12-15T12:00:00.000Z");
      expect(repos.getInvitationTokenHash(first.invitationId)).toBe(sha256Hex(refreshed.token));
      expect(repos.getInvitationTokenHash(first.invitationId)).not.toBe(oldHash);

      const pending = await repos.invitations.listPending(DEMO_BUSINESS_ID);
      expect(pending).toHaveLength(1);
      expect(pending[0].role).toBe("manager");
    });

    it("rejects inviting an existing member of the business (case-insensitive)", async () => {
      const repos = createMockRepositories(undefined, {
        memberEmails: {
          [DEMO_OWNER_USER_ID]: "owner@shop.fr",
          [DEMO_MANAGER_USER_ID]: "manager@shop.fr",
        },
      });

      await expect(
        repos.invitations.create(DEMO_BUSINESS_ID, { email: "MANAGER@shop.fr", role: "staff" }),
      ).rejects.toMatchObject({ name: "InvitationRepoError", code: "INVITATION_MEMBER_EXISTS" });
    });

    it("enforces owner, manager (staff-only) and staff role rules via withRole", async () => {
      const repos = createMockRepositories();
      const mgrInvite = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "mgr@example.com",
        role: "manager",
      });

      const asManager = repos.withRole("manager");
      const staffInvite = await asManager.invitations.create(DEMO_BUSINESS_ID, {
        email: "staff@example.com",
        role: "staff",
      });
      expect(await asManager.invitations.listPending(DEMO_BUSINESS_ID)).toHaveLength(2);
      await expect(
        asManager.invitations.create(DEMO_BUSINESS_ID, {
          email: "other-mgr@example.com",
          role: "manager",
        }),
      ).rejects.toBeInstanceOf(OwnerRequiredError);
      await expect(
        asManager.invitations.create(DEMO_BUSINESS_ID, {
          email: "mgr@example.com",
          role: "staff",
        }),
      ).rejects.toBeInstanceOf(OwnerRequiredError);
      await expect(asManager.invitations.rotate(mgrInvite.invitationId)).rejects.toBeInstanceOf(
        OwnerRequiredError,
      );
      await expect(
        asManager.invitations.rotateForEmail(mgrInvite.invitationId),
      ).rejects.toBeInstanceOf(OwnerRequiredError);
      await expect(asManager.invitations.revoke(mgrInvite.invitationId)).rejects.toBeInstanceOf(
        OwnerRequiredError,
      );

      // Manager can rotate and revoke staff invites
      const rotated = await asManager.invitations.rotate(staffInvite.invitationId);
      expect(rotated.token).not.toBe(staffInvite.token);
      await asManager.invitations.revoke(staffInvite.invitationId);

      // Staff cannot read or write
      const asStaff = repos.withRole("staff");
      expect(await asStaff.invitations.listPending(DEMO_BUSINESS_ID)).toEqual([]);
      expect(
        await asStaff.invitations.findById(DEMO_BUSINESS_ID, mgrInvite.invitationId),
      ).toBeNull();
      await expect(
        asStaff.invitations.create(DEMO_BUSINESS_ID, { email: "x@example.com", role: "staff" }),
      ).rejects.toBeInstanceOf(ManagerRequiredError);
      await expect(asStaff.invitations.rotate(mgrInvite.invitationId)).rejects.toBeInstanceOf(
        ManagerRequiredError,
      );
      await expect(
        asStaff.invitations.rotateForEmail(mgrInvite.invitationId),
      ).rejects.toBeInstanceOf(ManagerRequiredError);
      await expect(asStaff.invitations.recordEmailSent(DEMO_BUSINESS_ID)).rejects.toBeInstanceOf(
        ManagerRequiredError,
      );
      await expect(asStaff.invitations.revoke(mgrInvite.invitationId)).rejects.toBeInstanceOf(
        ManagerRequiredError,
      );
    });

    it("preserves invitedBy as original creator and updates lastSentBy/lastSentAt on refresh and rotate", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-06T10:00:00.000Z"));
      const repos = createMockRepositories();
      const created = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "audit@example.com",
        role: "staff",
      });
      const initial = await repos.invitations.findById(DEMO_BUSINESS_ID, created.invitationId);
      expect(initial?.invitedBy).toBe(DEMO_OWNER_USER_ID);
      expect(initial?.lastSentBy).toBeNull();
      expect(initial?.lastSentAt).toBeNull();

      vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"));
      await repos.withRole("manager").invitations.create(DEMO_BUSINESS_ID, {
        email: "audit@example.com",
        role: "staff",
      });
      const refreshed = await repos.invitations.findById(DEMO_BUSINESS_ID, created.invitationId);
      expect(refreshed?.invitedBy).toBe(DEMO_OWNER_USER_ID);
      expect(refreshed?.lastSentBy).toBe(DEMO_MANAGER_USER_ID);
      expect(refreshed?.lastSentAt).toBe("2026-12-07T10:00:00.000Z");

      vi.setSystemTime(new Date("2026-12-08T10:00:00.000Z"));
      await repos.invitations.rotate(created.invitationId);
      const rotated = await repos.invitations.findById(DEMO_BUSINESS_ID, created.invitationId);
      expect(rotated?.invitedBy).toBe(DEMO_OWNER_USER_ID);
      expect(rotated?.lastSentBy).toBe(DEMO_OWNER_USER_ID);
      expect(rotated?.lastSentAt).toBe("2026-12-08T10:00:00.000Z");

      vi.setSystemTime(new Date("2026-12-09T10:00:00.000Z"));
      await repos.withRole("manager").invitations.rotateForEmail(created.invitationId);
      const emailed = await repos.invitations.findById(DEMO_BUSINESS_ID, created.invitationId);
      expect(emailed?.invitedBy).toBe(DEMO_OWNER_USER_ID);
      expect(emailed?.lastSentBy).toBe(DEMO_MANAGER_USER_ID);
      expect(emailed?.lastSentAt).toBe("2026-12-09T10:00:00.000Z");
    });

    it("caps pending invitations at 50 per business while allowing refresh of an existing pending email", async () => {
      const repos = createMockRepositories();
      for (let i = 0; i < INVITATION.MAX_PENDING_PER_BUSINESS; i++) {
        await repos.invitations.create(DEMO_BUSINESS_ID, {
          email: `cap-${i}@example.com`,
          role: "staff",
        });
      }

      await expect(
        repos.invitations.create(DEMO_BUSINESS_ID, {
          email: "cap-overflow@example.com",
          role: "staff",
        }),
      ).rejects.toMatchObject({ name: "InvitationRepoError", code: "INVITATION_LIMIT" });

      // Refreshing an existing pending email does not count against the cap
      const refreshed = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "cap-0@example.com",
        role: "manager",
      });
      expect(refreshed.token).toMatch(/^[0-9a-f]{64}$/);
    });

    it("rotates for email without burning quota until recordEmailSent, enforcing 10/business/24h", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-06T08:00:00.000Z"));
      const repos = createMockRepositories();
      const created = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "quota@example.com",
        role: "staff",
      });

      // Plain rotate and unrecorded rotateForEmail (failed delivery) do not consume quota
      await repos.invitations.rotate(created.invitationId);
      await repos.invitations.rotateForEmail(created.invitationId);

      let lastToken = "";
      for (let i = 0; i < INVITATION.EMAIL_RATE_LIMIT_BUSINESS_MAX_PER_DAY; i++) {
        const res = await repos.invitations.rotateForEmail(created.invitationId);
        expect(res.businessId).toBe(DEMO_BUSINESS_ID);
        expect(res.email).toBe("quota@example.com");
        await repos.invitations.recordEmailSent(DEMO_BUSINESS_ID);
        lastToken = res.token;
      }
      const hashAfter10 = repos.getInvitationTokenHash(created.invitationId);
      expect(hashAfter10).toBe(sha256Hex(lastToken));

      await expect(repos.invitations.rotateForEmail(created.invitationId)).rejects.toMatchObject({
        name: "InvitationRepoError",
        code: "RATE_LIMITED",
      });
      expect(repos.getInvitationTokenHash(created.invitationId)).toBe(hashAfter10);

      // After 24h window elapses, quota resets
      vi.advanceTimersByTime(INVITATION.EMAIL_RATE_LIMIT_WINDOW_MS + 1);
      const afterWindow = await repos.invitations.rotateForEmail(created.invitationId);
      expect(afterWindow.token).not.toBe(lastToken);
    });

    it("rejects rotating/revoking revoked invites and allows creating a new row for the email", async () => {
      const repos = createMockRepositories();
      const created = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "revoked@example.com",
        role: "staff",
      });
      await repos.invitations.revoke(created.invitationId);

      expect(await repos.invitations.listPending(DEMO_BUSINESS_ID)).toEqual([]);
      await expect(repos.invitations.revoke(created.invitationId)).rejects.toMatchObject({
        code: "INVITATION_NOT_PENDING",
      });
      await expect(repos.invitations.rotate(created.invitationId)).rejects.toMatchObject({
        code: "INVITATION_NOT_PENDING",
      });
      await expect(repos.invitations.revoke(UNKNOWN_ID)).rejects.toMatchObject({
        code: "INVITATION_NOT_FOUND",
      });
      await expect(repos.invitations.revoke("not-a-uuid")).rejects.toMatchObject({
        code: "INVITATION_INVALID",
      });

      const reInvited = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "revoked@example.com",
        role: "staff",
      });
      expect(reInvited.invitationId).not.toBe(created.invitationId);
    });

    it("previews pending unexpired invitations by token and returns null for unknown/expired/revoked/accepted (#523)", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
      const repos = createMockRepositories();

      const created = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "New.Hire@Example.COM",
        role: "staff",
      });
      const preview = await repos.previewInvitationByToken(created.token);
      expect(preview).toEqual({
        email: "new.hire@example.com",
        role: "staff",
        businessName: "Les Saveurs du Continent",
        expiresAt: created.expiresAt,
      });

      expect(await repos.previewInvitationByToken("not-a-hex-token")).toBeNull();
      expect(await repos.previewInvitationByToken("f".repeat(64))).toBeNull();

      // Accepted invite can no longer be previewed
      await repos.acceptInvitationByToken(created.token);
      expect(await repos.previewInvitationByToken(created.token)).toBeNull();

      // Revoked invite cannot be previewed
      const revoked = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "revoked-preview@example.com",
        role: "manager",
      });
      await repos.invitations.revoke(revoked.invitationId);
      expect(await repos.previewInvitationByToken(revoked.token)).toBeNull();

      // Expired invite cannot be previewed
      const expiring = await repos.invitations.create(DEMO_BUSINESS_ID, {
        email: "expiring-preview@example.com",
        role: "staff",
      });
      vi.advanceTimersByTime(INVITATION.TTL_MS + 1);
      expect(await repos.previewInvitationByToken(expiring.token)).toBeNull();
    });

    it("tracks mock auth accounts for existing-account detection and clears them on reset (#523)", () => {
      const repos = createMockRepositories();
      expect(repos.hasMockAuthAccount("existing@example.com")).toBe(true);
      expect(repos.hasMockAuthAccount("brand-new@example.com")).toBe(false);

      repos.registerMockAuthAccount("  Brand-New@Example.COM ");
      expect(repos.hasMockAuthAccount("brand-new@example.com")).toBe(true);

      repos.reset();
      expect(repos.hasMockAuthAccount("brand-new@example.com")).toBe(false);
    });
  });

  describe("supabase adapter", () => {
    it("excludes token_hash and includes last_sent_* in INVITATION_SAFE_COLUMNS and maps rows", async () => {
      expect(INVITATION_SAFE_COLUMNS).not.toContain("token_hash");
      expect(INVITATION_SAFE_COLUMNS).toContain("last_sent_by");
      expect(INVITATION_SAFE_COLUMNS).toContain("last_sent_at");

      const dbRow = {
        id: INV_ID,
        business_id: DEMO_BUSINESS_ID,
        email: "alice@example.com",
        role: "manager",
        invited_by: DEMO_OWNER_USER_ID,
        last_sent_by: DEMO_MANAGER_USER_ID,
        last_sent_at: "2026-12-07T09:30:00+00:00",
        created_at: "2026-12-06T12:00:00+00:00",
        expires_at: "2026-12-13T12:00:00+00:00",
        accepted_at: null,
        accepted_by: null,
        revoked_at: null,
      };

      const selectSpy = vi.fn();
      const orderSpy = vi.fn().mockResolvedValue({ data: [dbRow], error: null });
      const maybeSingleSpy = vi.fn().mockResolvedValue({ data: null, error: null });

      const chain = {
        select: selectSpy.mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        order: orderSpy,
        maybeSingle: maybeSingleSpy,
      };
      const client = {
        from: vi.fn(() => chain),
        rpc: vi.fn(),
      } as unknown as SupabaseClient<Database>;

      const repos = createSupabaseRepositories(client);
      const list = await repos.invitations.listPending(DEMO_BUSINESS_ID);

      expect(selectSpy).toHaveBeenCalledWith(INVITATION_SAFE_COLUMNS);
      expect(list).toEqual([
        {
          id: INV_ID,
          businessId: DEMO_BUSINESS_ID,
          email: "alice@example.com",
          role: "manager",
          invitedBy: DEMO_OWNER_USER_ID,
          lastSentBy: DEMO_MANAGER_USER_ID,
          lastSentAt: "2026-12-07T09:30:00.000Z",
          createdAt: "2026-12-06T12:00:00.000Z",
          expiresAt: "2026-12-13T12:00:00.000Z",
          acceptedAt: null,
          acceptedBy: null,
          revokedAt: null,
        },
      ]);

      expect(await repos.invitations.findById(DEMO_BUSINESS_ID, UNKNOWN_ID)).toBeNull();
      expect(selectSpy).toHaveBeenLastCalledWith(INVITATION_SAFE_COLUMNS);
    });

    it("calls create, rotate, rotateForEmail and revoke RPCs with expected args", async () => {
      const rpc = vi
        .fn()
        .mockResolvedValueOnce({
          data: [
            { invitation_id: INV_ID, token: TOKEN_1, expires_at: "2026-12-13T12:00:00+00:00" },
          ],
          error: null,
        })
        .mockResolvedValueOnce({
          data: [{ token: TOKEN_2, expires_at: "2026-12-14T12:00:00+00:00" }],
          error: null,
        })
        .mockResolvedValueOnce({
          data: [
            {
              invitation_id: INV_ID,
              business_id: DEMO_BUSINESS_ID,
              email: "alice@example.com",
              role: "staff",
              token: TOKEN_1,
              expires_at: "2026-12-15T12:00:00+00:00",
            },
          ],
          error: null,
        })
        .mockResolvedValueOnce({ data: null, error: null })
        .mockResolvedValueOnce({ data: null, error: null });

      const client = { from: vi.fn(), rpc } as unknown as SupabaseClient<Database>;
      const repos = createSupabaseRepositories(client);

      expect(
        await repos.invitations.create(DEMO_BUSINESS_ID, {
          email: " Alice@Example.COM ",
          role: "staff",
        }),
      ).toEqual({
        invitationId: INV_ID,
        token: TOKEN_1,
        expiresAt: "2026-12-13T12:00:00.000Z",
      });
      expect(rpc).toHaveBeenNthCalledWith(1, "create_business_invitation", {
        p_business_id: DEMO_BUSINESS_ID,
        p_email: "alice@example.com",
        p_role: "staff",
      });

      expect(await repos.invitations.rotate(INV_ID)).toEqual({
        token: TOKEN_2,
        expiresAt: "2026-12-14T12:00:00.000Z",
      });
      expect(rpc).toHaveBeenNthCalledWith(2, "rotate_business_invitation", {
        p_invitation_id: INV_ID,
      });

      expect(await repos.invitations.rotateForEmail(INV_ID)).toEqual({
        invitationId: INV_ID,
        businessId: DEMO_BUSINESS_ID,
        email: "alice@example.com",
        role: "staff",
        token: TOKEN_1,
        expiresAt: "2026-12-15T12:00:00.000Z",
      });
      expect(rpc).toHaveBeenNthCalledWith(3, "rotate_business_invitation_for_email", {
        p_invitation_id: INV_ID,
      });

      await repos.invitations.recordEmailSent(DEMO_BUSINESS_ID);
      expect(rpc).toHaveBeenNthCalledWith(4, "record_invitation_email_sent", {
        p_business_id: DEMO_BUSINESS_ID,
      });

      await repos.invitations.revoke(INV_ID);
      expect(rpc).toHaveBeenNthCalledWith(5, "revoke_business_invitation", {
        p_invitation_id: INV_ID,
      });
    });

    it("rejects invalid client inputs before hitting Supabase RPC", async () => {
      const rpc = vi.fn();
      const client = { from: vi.fn(), rpc } as unknown as SupabaseClient<Database>;
      const repos = createSupabaseRepositories(client);

      await expect(
        repos.invitations.create(DEMO_BUSINESS_ID, { email: "bad", role: "staff" }),
      ).rejects.toMatchObject({ code: "INVITATION_INVALID" });
      await expect(repos.invitations.rotate("bad-uuid")).rejects.toMatchObject({
        code: "INVITATION_INVALID",
      });
      await expect(repos.invitations.rotateForEmail("bad-uuid")).rejects.toMatchObject({
        code: "INVITATION_INVALID",
      });
      await expect(repos.invitations.recordEmailSent("bad-uuid")).rejects.toMatchObject({
        code: "INVITATION_INVALID",
      });
      await expect(repos.invitations.revoke("bad-uuid")).rejects.toMatchObject({
        code: "INVITATION_INVALID",
      });
      expect(rpc).not.toHaveBeenCalled();
    });

    it.each([
      [{ code: "42501", message: "OWNER_REQUIRED: secret" }, OwnerRequiredError, undefined],
      [{ code: "42501", message: "MANAGER_REQUIRED: secret" }, ManagerRequiredError, undefined],
      [
        { code: "42501", message: "AUTHENTICATION_REQUIRED: secret" },
        ManagerRequiredError,
        undefined,
      ],
      [{ code: "P0006", message: "RATE_LIMITED: secret" }, InvitationRepoError, "RATE_LIMITED"],
      [
        { code: "P0007", message: "INVITATION_MEMBER_EXISTS: alice@example.com" },
        InvitationRepoError,
        "INVITATION_MEMBER_EXISTS",
      ],
      [
        { code: "P0007", message: "INVITATION_NOT_PENDING: already revoked" },
        InvitationRepoError,
        "INVITATION_NOT_PENDING",
      ],
      [
        { code: "P0007", message: "INVITATION_LIMIT: cap reached" },
        InvitationRepoError,
        "INVITATION_LIMIT",
      ],
      [
        { code: "P0002", message: "INVITATION_NOT_FOUND: id" },
        InvitationRepoError,
        "INVITATION_NOT_FOUND",
      ],
      [
        { code: "22023", message: "INVITATION_INVALID: bad" },
        InvitationRepoError,
        "INVITATION_INVALID",
      ],
      [
        { code: "XX000", message: "raw postgres detail sensitive-value" },
        InvitationRepoError,
        "INTERNAL_ERROR",
      ],
    ])("maps DB error %o safely without forwarding raw text", async (dbError, ErrorCls, code) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const client = {
        from: vi.fn(),
        rpc: vi.fn().mockResolvedValue({ data: null, error: dbError }),
      } as unknown as SupabaseClient<Database>;
      const repos = createSupabaseRepositories(client);

      let caught: unknown;
      try {
        await repos.invitations.create(DEMO_BUSINESS_ID, {
          email: "alice@example.com",
          role: "staff",
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ErrorCls);
      if (code) {
        expect((caught as InvitationRepoError).code).toBe(code);
      }
      expect((caught as Error).message).not.toContain("secret");
      expect((caught as Error).message).not.toContain("sensitive-value");
    });
  });
});
