// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  SEED_BUSINESS_ID,
  buildEnv,
  liveTestEnv,
  parseStatus,
  resolveLiveTestEnv,
} from "../supabase-status.mjs";

const output = [
  'API_URL="http://127.0.0.1:54321"',
  'ANON_KEY="anon-value"',
  "PUBLISHABLE_KEY=pub-value",
  'SERVICE_ROLE_KEY="service-value"',
  "Stopped services: [imgproxy]",
].join("\n");

describe("parseStatus", () => {
  it("reads quoted and bare KEY=value lines and ignores prose", () => {
    expect(parseStatus(output)).toEqual({
      API_URL: "http://127.0.0.1:54321",
      ANON_KEY: "anon-value",
      PUBLISHABLE_KEY: "pub-value",
      SERVICE_ROLE_KEY: "service-value",
    });
  });
});

describe("buildEnv", () => {
  it("points the build at the local stack and the seeded business", () => {
    expect(buildEnv(parseStatus(output), {})).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub-value",
      STOREFRONT_BUSINESS_ID: SEED_BUSINESS_ID,
      DATA_SOURCE: "supabase",
      NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3107",
      NEXT_TELEMETRY_DISABLED: "1",
    });
  });

  it("uses the default Lighthouse origin for a blank port", () => {
    expect(buildEnv(parseStatus(output), { LIGHTHOUSE_PORT: "  " })).toMatchObject({
      NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3107",
    });
  });

  it("uses the requested Lighthouse origin when a custom port is set", () => {
    expect(buildEnv(parseStatus(output), { LIGHTHOUSE_PORT: "43123" })).toMatchObject({
      NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:43123",
    });
  });

  it("falls back to the anon key when the stack has no publishable key", () => {
    const status = parseStatus('API_URL="http://x"\nANON_KEY="anon-value"');
    expect(buildEnv(status, {}).NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe("anon-value");
  });
});

describe("liveTestEnv", () => {
  it("maps local stack values to the live contract test variables", () => {
    expect(liveTestEnv(parseStatus(output))).toEqual({
      SUPABASE_TEST_URL: "http://127.0.0.1:54321",
      SUPABASE_TEST_SERVICE_ROLE_KEY: "service-value",
      SUPABASE_TEST_ANON_KEY: "anon-value",
    });
  });
});

describe("resolveLiveTestEnv", () => {
  const localStatus = parseStatus(output);

  it("rejects partial explicit live test variables without consulting local status", () => {
    expect(() =>
      resolveLiveTestEnv({ SUPABASE_TEST_URL: "http://127.0.0.1:54321" }, localStatus),
    ).toThrow(/all three SUPABASE_TEST_/);
  });

  it("rejects empty explicit values", () => {
    expect(() =>
      resolveLiveTestEnv(
        {
          SUPABASE_TEST_URL: "http://127.0.0.1:54321",
          SUPABASE_TEST_ANON_KEY: "",
          SUPABASE_TEST_SERVICE_ROLE_KEY: "service",
        },
        localStatus,
      ),
    ).toThrow(/non-empty values/);
  });

  it("uses local status only when no explicit live test variable is present", () => {
    expect(resolveLiveTestEnv({}, localStatus)).toEqual(liveTestEnv(localStatus));
  });

  it("refuses a remote target without explicit opt-in", () => {
    expect(() =>
      resolveLiveTestEnv(
        {
          SUPABASE_TEST_URL: "https://project.supabase.co",
          SUPABASE_TEST_ANON_KEY: "anon",
          SUPABASE_TEST_SERVICE_ROLE_KEY: "service",
        },
        localStatus,
      ),
    ).toThrow(/SUPABASE_TEST_ALLOW_REMOTE=1/);
  });

  it("allows a complete remote target with explicit opt-in", () => {
    const explicit = {
      SUPABASE_TEST_URL: "https://project.supabase.co",
      SUPABASE_TEST_ANON_KEY: "anon",
      SUPABASE_TEST_SERVICE_ROLE_KEY: "service",
      SUPABASE_TEST_ALLOW_REMOTE: "1",
    };

    expect(resolveLiveTestEnv(explicit, localStatus)).toEqual({
      SUPABASE_TEST_URL: explicit.SUPABASE_TEST_URL,
      SUPABASE_TEST_ANON_KEY: explicit.SUPABASE_TEST_ANON_KEY,
      SUPABASE_TEST_SERVICE_ROLE_KEY: explicit.SUPABASE_TEST_SERVICE_ROLE_KEY,
    });
  });

  it.each(["http://127.0.0.1:54321", "http://localhost:54321", "http://[::1]:54321"])(
    "accepts loopback target %s",
    (target) => {
      expect(
        resolveLiveTestEnv({
          SUPABASE_TEST_URL: target,
          SUPABASE_TEST_ANON_KEY: "anon",
          SUPABASE_TEST_SERVICE_ROLE_KEY: "service",
        }),
      ).toMatchObject({ SUPABASE_TEST_URL: target });
    },
  );
});
