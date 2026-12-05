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
    "[password-recovery-live.contract.test.ts] Skipping live password recovery suite: SUPABASE_TEST_URL, SUPABASE_TEST_SERVICE_ROLE_KEY, or SUPABASE_TEST_ANON_KEY not set.\n" +
      "To run this suite locally:\n" +
      "  1. npm run db:start\n" +
      "  2. SUPABASE_TEST_URL=... SUPABASE_TEST_ANON_KEY=... SUPABASE_TEST_SERVICE_ROLE_KEY=... npx vitest run src/features/auth/tests/password-recovery-live.contract.test.ts\n",
  );
}

interface MailpitAddress {
  readonly Address: string;
}

interface MailpitSummary {
  readonly ID: string;
  readonly Subject: string;
  readonly To: readonly MailpitAddress[];
  readonly Created: string;
}

interface MailpitListResponse {
  readonly messages?: readonly MailpitSummary[];
}

interface MailpitMessageResponse {
  readonly ID: string;
  readonly Subject: string;
  readonly HTML: string;
  readonly Text: string;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchLatestRecoveryMessage(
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
    const listData = (await listRes.json()) as MailpitListResponse;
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

  throw new Error(`Timed out waiting for Mailpit recovery email to ${recipientEmail}`);
}

function extractSixDigitCode(message: MailpitMessageResponse): string {
  const source = message.Text || message.HTML.replace(/<[^>]+>/g, " ");
  const match = /\b(\d{6})\b/.exec(source);
  if (!match?.[1]) {
    throw new Error(
      `Could not extract 6-digit recovery token from message ${message.ID} (subject: ${message.Subject})`,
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
  "Supabase Auth Live Password Recovery with require_current_password = true (#360)",
  () => {
    let adminClient: SupabaseClient<Database>;
    const createdUserIds: string[] = [];
    const seenMessageIds: string[] = [];

    const runId = crypto.randomUUID().slice(0, 8);
    const passwordUserEmail = `pw-recovery-${runId}@example.com`;
    const googleOnlyUserEmail = `google-only-${runId}@example.com`;
    const initialPassword = "InitialPass123!#";
    const updatedPasswordA = "UpdatedPass456!#";
    const updatedPasswordB = "GoogleSetPass789!#";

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

      const passwordUserRes = await adminClient.auth.admin.createUser({
        email: passwordUserEmail,
        password: initialPassword,
        email_confirm: true,
      });
      if (passwordUserRes.error || !passwordUserRes.data.user) {
        throw new Error(
          `Failed to create password user: ${passwordUserRes.error?.message ?? "unknown"}`,
        );
      }
      createdUserIds.push(passwordUserRes.data.user.id);

      const googleOnlyRes = await adminClient.auth.admin.createUser({
        email: googleOnlyUserEmail,
        email_confirm: true,
        app_metadata: { provider: "google", providers: ["google"] },
      });
      if (googleOnlyRes.error || !googleOnlyRes.data.user) {
        throw new Error(
          `Failed to create Google-only user: ${googleOnlyRes.error?.message ?? "unknown"}`,
        );
      }
      createdUserIds.push(googleOnlyRes.data.user.id);
    });

    afterAll(async () => {
      if (adminClient) {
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

    it("enforces require_current_password on regular password-authenticated updateUser without current_password", async () => {
      const client = createFreshAnonClient(url!, anonKey!);
      const signIn = await client.auth.signInWithPassword({
        email: passwordUserEmail,
        password: initialPassword,
      });
      expect(signIn.error).toBeNull();

      const update = await client.auth.updateUser({ password: updatedPasswordA });
      expect(update.error?.code).toBe("current_password_required");
    });

    it("allows recovery OTP password reset without current_password for (a) a user with an existing password", async () => {
      const client = createFreshAnonClient(url!, anonKey!);

      const resetRes = await client.auth.resetPasswordForEmail(passwordUserEmail);
      expect(resetRes.error).toBeNull();

      const message = await fetchLatestRecoveryMessage(passwordUserEmail);
      seenMessageIds.push(message.ID);

      expect(message.Subject).toBe("FoodBiz – Votre code / Your code");
      expect(message.HTML).not.toMatch(/<a\s/i);
      expect(message.HTML).not.toMatch(/https?:\/\//i);
      expect(message.HTML).not.toMatch(/<img\s/i);

      const token = extractSixDigitCode(message);
      const verifyRes = await client.auth.verifyOtp({
        email: passwordUserEmail,
        token,
        type: "recovery",
      });
      expect(verifyRes.error).toBeNull();
      expect(verifyRes.data.session).not.toBeNull();

      const updateRes = await client.auth.updateUser({ password: updatedPasswordA });
      expect(updateRes.error).toBeNull();

      const loginClient = createFreshAnonClient(url!, anonKey!);
      const loginRes = await loginClient.auth.signInWithPassword({
        email: passwordUserEmail,
        password: updatedPasswordA,
      });
      expect(loginRes.error).toBeNull();
    });

    it("allows recovery OTP password set without current_password for (b) a Google-only user without a password", async () => {
      const client = createFreshAnonClient(url!, anonKey!);

      const preLoginRes = await client.auth.signInWithPassword({
        email: googleOnlyUserEmail,
        password: updatedPasswordB,
      });
      expect(preLoginRes.error).not.toBeNull();

      const resetRes = await client.auth.resetPasswordForEmail(googleOnlyUserEmail);
      expect(resetRes.error).toBeNull();

      const message = await fetchLatestRecoveryMessage(googleOnlyUserEmail);
      seenMessageIds.push(message.ID);

      expect(message.Subject).toBe("FoodBiz – Votre code / Your code");
      const token = extractSixDigitCode(message);

      const verifyRes = await client.auth.verifyOtp({
        email: googleOnlyUserEmail,
        token,
        type: "recovery",
      });
      expect(verifyRes.error).toBeNull();
      expect(verifyRes.data.session).not.toBeNull();

      const updateRes = await client.auth.updateUser({ password: updatedPasswordB });
      expect(updateRes.error).toBeNull();

      const loginClient = createFreshAnonClient(url!, anonKey!);
      const loginRes = await loginClient.auth.signInWithPassword({
        email: googleOnlyUserEmail,
        password: updatedPasswordB,
      });
      expect(loginRes.error).toBeNull();
    });
  },
);
