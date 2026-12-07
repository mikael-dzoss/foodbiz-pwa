// @vitest-environment node
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";

const url = process.env.SUPABASE_TEST_URL;
const serviceKey = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const mailpitUrl = (process.env.SUPABASE_TEST_MAILPIT_URL ?? "http://127.0.0.1:54324").replace(
  /\/+$/,
  "",
);

const hasLiveSupabase = Boolean(url && serviceKey && anonKey);
const shouldSkip = !hasLiveSupabase && !process.env.CI;

if (shouldSkip) {
  console.warn(
    "[invite-signup-live.contract.test.ts] Skipping live invite signup suite: SUPABASE_TEST_URL, SUPABASE_TEST_SERVICE_ROLE_KEY, or SUPABASE_TEST_ANON_KEY not set.",
  );
}

interface MailpitAddress {
  readonly Address: string;
}

interface MailpitSummary {
  readonly ID: string;
  readonly Subject: string;
  readonly To: readonly MailpitAddress[];
}

interface MailpitMessageResponse {
  readonly ID: string;
  readonly Subject: string;
  readonly HTML: string;
  readonly Text: string;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchLatestMailpitMessage(
  recipientEmail: string,
  timeoutMs = 8000,
): Promise<MailpitMessageResponse> {
  const target = recipientEmail.toLowerCase();
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const listRes = await fetch(`${mailpitUrl}/api/v1/messages`);
    if (!listRes.ok) {
      throw new Error(`Mailpit GET /api/v1/messages failed with ${listRes.status}`);
    }
    const listData = (await listRes.json()) as { readonly messages?: readonly MailpitSummary[] };
    const match = (listData.messages ?? []).find((msg) =>
      msg.To.some((addr) => addr.Address.toLowerCase() === target),
    );
    if (match) {
      const msgRes = await fetch(`${mailpitUrl}/api/v1/message/${encodeURIComponent(match.ID)}`);
      if (!msgRes.ok) {
        throw new Error(`Mailpit GET /api/v1/message/${match.ID} failed with ${msgRes.status}`);
      }
      return (await msgRes.json()) as MailpitMessageResponse;
    }
    await delay(200);
  }

  throw new Error(`Timed out waiting for Mailpit confirmation email to ${recipientEmail}`);
}

async function listMailpitIdsForRecipient(recipientEmail: string): Promise<string[]> {
  const target = recipientEmail.toLowerCase();
  const listRes = await fetch(`${mailpitUrl}/api/v1/messages`);
  if (!listRes.ok) return [];
  const listData = (await listRes.json()) as { readonly messages?: readonly MailpitSummary[] };
  return (listData.messages ?? [])
    .filter((msg) => msg.To.some((addr) => addr.Address.toLowerCase() === target))
    .map((msg) => msg.ID);
}

function extractSixDigitCode(message: MailpitMessageResponse): string {
  const source = message.Text || message.HTML.replace(/<[^>]+>/g, " ");
  const match = /\b(\d{6})\b/.exec(source);
  if (!match?.[1]) {
    throw new Error(
      `Could not extract 6-digit signup token from message ${message.ID} (subject: ${message.Subject})`,
    );
  }
  return match[1];
}

function createFreshAnonClient(supabaseUrl: string, key: string): SupabaseClient<Database> {
  return createClient<Database>(supabaseUrl, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

describe.skipIf(shouldSkip)(
  "Supabase Auth Live Invited Email+Password Signup & Before-User-Created Hook (#523)",
  () => {
    let adminClient: SupabaseClient<Database>;
    let ownerClient: SupabaseClient<Database>;
    const createdUserIds: string[] = [];
    const seenMessageIds: string[] = [];

    const runId = crypto.randomUUID().slice(0, 8);
    const businessId = crypto.randomUUID();
    const ownerEmail = `invite-hook-owner-${runId}@example.com`;
    const invitedEmail = `invite-hook-new-${runId}@example.com`;
    const revokedEmail = `invite-hook-revoked-${runId}@example.com`;
    const googleExistingEmail = `invite-hook-google-${runId}@example.com`;
    const uninvitedEmail = `invite-hook-stranger-${runId}@example.com`;
    const password = "InviteUserPass123!";

    beforeAll(async () => {
      if (process.env.CI && (!url || !serviceKey || !anonKey)) {
        throw new Error(
          "Missing SUPABASE_TEST_URL, SUPABASE_TEST_SERVICE_ROLE_KEY, or SUPABASE_TEST_ANON_KEY in CI environment.",
        );
      }
      if (!url || !serviceKey || !anonKey) {
        return;
      }

      adminClient = createClient<Database>(url, serviceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // Verify service-role admin.createUser keeps working with the before_user_created hook enabled.
      const ownerRes = await adminClient.auth.admin.createUser({
        email: ownerEmail,
        password,
        email_confirm: true,
      });
      if (ownerRes.error || !ownerRes.data.user) {
        throw new Error(`Failed to create owner user: ${ownerRes.error?.message ?? "unknown"}`);
      }
      createdUserIds.push(ownerRes.data.user.id);

      const googleRes = await adminClient.auth.admin.createUser({
        email: googleExistingEmail,
        email_confirm: true,
        app_metadata: { provider: "google", providers: ["google"] },
      });
      if (googleRes.error || !googleRes.data.user) {
        throw new Error(`Failed to create Google user: ${googleRes.error?.message ?? "unknown"}`);
      }
      createdUserIds.push(googleRes.data.user.id);

      const { error: bizErr } = await adminClient.from("businesses").insert({
        id: businessId,
        name: `Invite Hook Biz ${runId}`,
        slug: `invite-hook-${runId}`,
        currency: "EUR",
      });
      if (bizErr) throw new Error(`Failed to insert business: ${bizErr.message}`);

      const { error: memberErr } = await adminClient.from("business_members").insert({
        id: crypto.randomUUID(),
        business_id: businessId,
        user_id: ownerRes.data.user.id,
        role: "owner",
      });
      if (memberErr) throw new Error(`Failed to insert owner member: ${memberErr.message}`);

      ownerClient = createFreshAnonClient(url, anonKey);
      const { error: signInErr } = await ownerClient.auth.signInWithPassword({
        email: ownerEmail,
        password,
      });
      if (signInErr) throw new Error(`Owner sign-in failed: ${signInErr.message}`);
    });

    afterAll(async () => {
      if (adminClient) {
        await adminClient.from("businesses").delete().eq("id", businessId);
        for (const userId of createdUserIds) {
          await adminClient.auth.admin.deleteUser(userId);
        }
      }
      if (seenMessageIds.length > 0) {
        await fetch(`${mailpitUrl}/api/v1/messages`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ IDs: seenMessageIds }),
        }).catch(() => undefined);
      }
    });

    it("blocks public email signUp without an invitation (including user_metadata bypass attempts)", async () => {
      const anonClient = createFreshAnonClient(url!, anonKey!);

      const plainRes = await anonClient.auth.signUp({
        email: uninvitedEmail,
        password,
      });
      expect(plainRes.error).not.toBeNull();
      expect(plainRes.error?.status).toBe(403);
      expect(plainRes.data.user).toBeNull();

      const bypassRes = await anonClient.auth.signUp({
        email: uninvitedEmail,
        password,
        options: {
          data: {
            provider: "google",
            invited: true,
            bypass: true,
          },
        },
      });
      expect(bypassRes.error).not.toBeNull();
      expect(bypassRes.error?.status).toBe(403);
      expect(bypassRes.data.user).toBeNull();
    });

    it("rejects revoked invitations in both preview RPC and signUp", async () => {
      const created = await ownerClient.rpc("create_business_invitation", {
        p_business_id: businessId,
        p_email: revokedEmail,
        p_role: "staff",
      });
      expect(created.error).toBeNull();
      const row = created.data?.[0];
      expect(row).toBeDefined();

      const revoked = await ownerClient.rpc("revoke_business_invitation", {
        p_invitation_id: row!.invitation_id,
      });
      expect(revoked.error).toBeNull();

      const anonClient = createFreshAnonClient(url!, anonKey!);
      const preview = await anonClient.rpc("preview_business_invitation", { p_token: row!.token });
      expect(preview.error).toBeNull();
      expect(preview.data).toEqual([]);

      const signUpRes = await anonClient.auth.signUp({
        email: revokedEmail,
        password,
      });
      expect(signUpRes.error).not.toBeNull();
      expect(signUpRes.error?.status).toBe(403);
    });

    it("previews valid invite, sends 6-digit signup code to Mailpit, verifies OTP, and accepts membership", async () => {
      const created = await ownerClient.rpc("create_business_invitation", {
        p_business_id: businessId,
        p_email: invitedEmail,
        p_role: "staff",
      });
      expect(created.error).toBeNull();
      const token = created.data?.[0]?.token;
      expect(token).toMatch(/^[0-9a-f]{64}$/);

      const anonClient = createFreshAnonClient(url!, anonKey!);

      const preview = await anonClient.rpc("preview_business_invitation", { p_token: token! });
      expect(preview.error).toBeNull();
      expect(preview.data).toHaveLength(1);
      expect(preview.data?.[0]).toMatchObject({
        email: invitedEmail,
        role: "staff",
        business_name: `Invite Hook Biz ${runId}`,
      });
      expect("token_hash" in (preview.data?.[0] ?? {})).toBe(false);

      const signUpRes = await anonClient.auth.signUp({
        email: invitedEmail,
        password,
      });
      expect(signUpRes.error).toBeNull();
      expect(signUpRes.data.session).toBeNull();
      expect(signUpRes.data.user).not.toBeNull();
      expect((signUpRes.data.user?.identities ?? []).length).toBeGreaterThan(0);
      if (signUpRes.data.user?.id) {
        createdUserIds.push(signUpRes.data.user.id);
      }

      const message = await fetchLatestMailpitMessage(invitedEmail);
      seenMessageIds.push(message.ID);
      expect(message.Subject).toBe("FoodBiz – Votre code / Your code");
      expect(message.HTML).not.toMatch(/<a\s/i);
      expect(message.HTML).not.toMatch(/https?:\/\//i);
      expect(message.HTML).not.toMatch(/<img\s/i);

      const code = extractSixDigitCode(message);
      const verifyRes = await anonClient.auth.verifyOtp({
        email: invitedEmail,
        token: code,
        type: "signup",
      });
      expect(verifyRes.error).toBeNull();
      expect(verifyRes.data.session).not.toBeNull();

      const acceptRes = await anonClient.rpc("accept_business_invitation", { p_token: token! });
      expect(acceptRes.error).toBeNull();
      expect(acceptRes.data).toEqual([{ business_id: businessId, role: "staff" }]);

      // Once accepted, preview returns empty
      const afterPreview = await anonClient.rpc("preview_business_invitation", { p_token: token! });
      expect(afterPreview.data).toEqual([]);
    });

    it("detects an already-registered account without sending email when invited email already exists", async () => {
      const created = await ownerClient.rpc("create_business_invitation", {
        p_business_id: businessId,
        p_email: googleExistingEmail,
        p_role: "manager",
      });
      expect(created.error).toBeNull();

      const anonClient = createFreshAnonClient(url!, anonKey!);
      const signUpRes = await anonClient.auth.signUp({
        email: googleExistingEmail,
        password,
      });

      // Local Supabase sets GOTRUE_SMS_AUTOCONFIRM=true, so GoTrue returns 422 user_already_exists;
      // when both autoconfirm flags are off (e.g. hosted Supabase), GoTrue returns 200 with identities: [].
      if (signUpRes.error) {
        expect(signUpRes.error.code).toBe("user_already_exists");
        expect(signUpRes.data.user).toBeNull();
      } else {
        expect(signUpRes.data.session).toBeNull();
        expect(signUpRes.data.user).not.toBeNull();
        expect(signUpRes.data.user?.identities).toEqual([]);
      }

      await delay(300);
      const mailIds = await listMailpitIdsForRecipient(googleExistingEmail);
      expect(mailIds).toEqual([]);
    });
  },
);
