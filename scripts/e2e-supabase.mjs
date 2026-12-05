// Runs the Supabase-backed storefront journey against the local Supabase stack.
// Prerequisite: `npm run db:start` (or CI's `supabase start`). Reads the stack's URL and keys
// from `supabase status`; nothing is hard-coded or committed.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const E2E_DIST_DIR = ".next-e2e";

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";
const status = spawnSync("supabase", ["status", "-o", "env"], { encoding: "utf8" });
if (status.status !== 0) {
  console.error("Could not read `supabase status`. Is the local stack running (npm run db:start)?");
  process.exit(1);
}

const values = Object.fromEntries(
  status.stdout
    .split("\n")
    .map((line) => line.match(/^([A-Z0-9_]+)="?(.*?)"?$/))
    .filter(Boolean)
    .map(([, key, value]) => [key, value]),
);

const publishableKey = values.PUBLISHABLE_KEY ?? values.ANON_KEY;
const serviceKey = values.SECRET_KEY ?? values.SERVICE_ROLE_KEY;
if (!values.API_URL || !publishableKey || !serviceKey) {
  console.error("`supabase status` did not report API_URL and API keys.");
  process.exit(1);
}

const admin = createClient(values.API_URL, serviceKey, { auth: { persistSession: false } });
const { data: original, error: readError } = await admin
  .from("business_settings")
  .select("opening_hours, min_order_amount, weekly_hours, hours_exceptions")
  .eq("business_id", BUSINESS_ID)
  .single();
if (readError) throw readError;

const { error: updateError } = await admin
  .from("business_settings")
  .update({
    opening_hours: "00:00 - 23:59",
    min_order_amount: 0,
    weekly_hours: null,
    hours_exceptions: [],
  })
  .eq("business_id", BUSINESS_ID);
if (updateError) throw updateError;

rmSync(E2E_DIST_DIR, { recursive: true, force: true });

let runStatus = 1;
try {
  const run = spawnSync(
    "npx",
    ["playwright", "test", "-c", "playwright.supabase.config.ts", ...process.argv.slice(2)],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        E2E_SUPABASE_URL: values.API_URL,
        E2E_SUPABASE_PUBLISHABLE_KEY: publishableKey,
        E2E_SUPABASE_SERVICE_KEY: serviceKey,
        NEXT_DIST_DIR: E2E_DIST_DIR,
      },
    },
  );
  runStatus = run.status ?? 1;
} finally {
  const { error: restoreError } = await admin
    .from("business_settings")
    .update(original)
    .eq("business_id", BUSINESS_ID);
  if (restoreError) {
    console.error("Failed to restore the Supabase E2E business settings:", restoreError.message);
    runStatus = 1;
  }
}
process.exit(runStatus);
