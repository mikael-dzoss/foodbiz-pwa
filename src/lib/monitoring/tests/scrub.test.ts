import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubText, scrubUrlOrPath } from "../scrub";

const INVITE_HEX = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const ORDER_HEX = "a1b2c3d4e5f6789012345678abcdef01";

describe("scrubUrlOrPath", () => {
  it("redacts order tokens and invite tokens while preserving route templates", () => {
    expect(scrubUrlOrPath(`/fr/order/${ORDER_HEX}`)).toBe("/[locale]/order/[token]");
    expect(scrubUrlOrPath("/en/order/tk-secret-42")).toBe("/[locale]/order/[token]");
    expect(scrubUrlOrPath("/order/tk-secret-42")).toBe("/order/[token]");
    expect(scrubUrlOrPath("/[locale]/order/[token]")).toBe("/[locale]/order/[token]");

    expect(scrubUrlOrPath(`/manage/invite/${INVITE_HEX}`)).toBe("/manage/invite/[token]");
    expect(scrubUrlOrPath("/manage/invite/accept")).toBe("/manage/invite/accept");
    expect(scrubUrlOrPath("/manage/invite/[token]")).toBe("/manage/invite/[token]");
  });

  it("strips query strings and hashes containing tokens or search queries", () => {
    expect(
      scrubUrlOrPath(
        `https://foodbiz.example.com/fr/order/${ORDER_HEX}?phone=%2B33612345678&token=secret#frag`,
      ),
    ).toBe("https://foodbiz.example.com/[locale]/order/[token]");
    expect(scrubUrlOrPath("/auth/callback?code=pkce-secret-code")).toBe("/auth/callback");
    expect(scrubUrlOrPath("/api/address-suggestions?q=12+rue+de+la+Paix")).toBe(
      "/api/address-suggestions",
    );
  });
});

describe("scrubText", () => {
  it("scrubs emails, phone numbers, addresses, guest names, order/invite tokens, and secrets", () => {
    const raw = [
      "Failed for guestName='Marie Dupont'",
      "customer_name: Jean-Luc Picard",
      "Key (guest_name)=(Claire Bernard) already exists",
      "email=alice.dupont+vip@example.com",
      "phone=+33612345678 and 06 12 34 56 78 and 06.98.76.54.32 and (555) 234-5678",
      "address='14 Rue de la Paix, 75002 Paris'",
      "Key (delivery_address)=(28 Avenue Victor Hugo, 69002 Lyon)",
      `GET https://foodbiz.example.com/en/order/${ORDER_HEX}?token=secret-query`,
      `Invite link /manage/invite/${INVITE_HEX}`,
      "Authorization: Bearer super-secret-jwt-token",
      "Cookie: sb-access-token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456ghi789",
    ].join(" | ");

    const scrubbed = scrubText(raw);

    for (const secret of [
      "Marie Dupont",
      "Jean-Luc Picard",
      "Claire Bernard",
      "alice.dupont+vip@example.com",
      "+33612345678",
      "06 12 34 56 78",
      "06.98.76.54.32",
      "(555) 234-5678",
      "14 Rue de la Paix",
      "28 Avenue Victor Hugo",
      ORDER_HEX,
      "secret-query",
      INVITE_HEX,
      "super-secret-jwt-token",
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
    ]) {
      expect(scrubbed).not.toContain(secret);
    }

    expect(scrubbed).toContain("/[locale]/order/[token]");
    expect(scrubbed).toContain("/manage/invite/[token]");
  });

  it("scrubs labeled token, code, access_token, refresh_token, secret, and password across key=value, key: value, and JSON pairs", () => {
    const raw = [
      "token=tok-eq-1",
      "token: tok-col-2",
      '"token":"tok-json-3"',
      "code=pkce-eq-4",
      "code: pkce-col-5",
      '"code":"pkce-json-6"',
      "access_token=at-eq-7",
      "access_token: at-col-8",
      '"access_token":"at-json-9"',
      "refresh_token=rt-eq-10",
      "refresh_token: rt-col-11",
      '"refresh_token":"rt-json-12"',
      "secret=sec-eq-13",
      "secret: sec-col-14",
      '"secret":"sec-json-15"',
      "password=pwd-eq-16",
      "password: pwd-col-17",
      '"password":"pwd-json-18"',
    ].join(" | ");

    const scrubbed = scrubText(raw);
    for (const leaked of [
      "tok-eq-1",
      "tok-col-2",
      "tok-json-3",
      "pkce-eq-4",
      "pkce-col-5",
      "pkce-json-6",
      "at-eq-7",
      "at-col-8",
      "at-json-9",
      "rt-eq-10",
      "rt-col-11",
      "rt-json-12",
      "sec-eq-13",
      "sec-col-14",
      "sec-json-15",
      "pwd-eq-16",
      "pwd-col-17",
      "pwd-json-18",
    ]) {
      expect(scrubbed).not.toContain(leaked);
    }

    expect(scrubText('Error status_code: 400 with "code":"bad-secret"')).toBe(
      'Error status_code: 400 with "code":[redacted]',
    );
  });

  it("preserves safe error context, route templates, UUIDs, ISO timestamps, and scoped package names", () => {
    const safe =
      "Error on /[locale]/order/[token] at 2026-12-07T13:21:42Z for business 11111111-1111-4111-8111-111111111111 in @sentry/nextjs: Missing field? Status 500";
    expect(scrubText(safe)).toBe(safe);
  });
});

describe("scrubSentryEvent", () => {
  it("strips cookies, headers, request bodies, query strings, user context, frame vars, and PII while keeping route template, release, environment and error type", () => {
    const original: ErrorEvent = {
      type: undefined,
      event_id: "evt-1",
      release: "abc123def456",
      environment: "staging",
      transaction: `GET /fr/order/${ORDER_HEX}`,
      message: "Checkout failed for alice@example.com (+33612345678)",
      user: {
        id: "user-123",
        email: "manager@example.com",
        username: "Marie",
        ip_address: "203.0.113.10",
      },
      request: {
        method: "POST",
        url: `https://foodbiz.example.com/fr/order/${ORDER_HEX}?token=secret&phone=0612345678`,
        headers: {
          cookie: "sb-access-token=secret",
          authorization: "Bearer topsecret",
          "x-real-ip": "203.0.113.10",
        },
        cookies: { sb_session: "secret-cookie" },
        data: {
          name: "Marie Dupont",
          phone: "+33612345678",
          deliveryAddress: "12 Rue de Rivoli, 75001 Paris",
        },
        query_string: "token=secret&phone=0612345678",
        env: { REMOTE_ADDR: "203.0.113.10" },
      },
      contexts: {
        nextjs: {
          request_path: `/fr/order/${ORDER_HEX}?phone=0612345678`,
          router_kind: "App Router",
          router_path: "/[locale]/order/[token]",
          route_type: "render",
        },
        runtime: { name: "node", version: "26.0.0" },
      },
      tags: {
        route: "/[locale]/order/[token]",
        phone: "+33612345678",
        guestName: "Marie Dupont",
        boundary: "storefront",
      },
      extra: {
        guest: {
          name: "Marie Dupont",
          email: "alice@example.com",
          address: "12 Rue de Rivoli",
          phone: "0612345678",
        },
        trackingToken: ORDER_HEX,
        inviteUrl: `/manage/invite/${INVITE_HEX}`,
        attemptCount: 2,
      },
      exception: {
        values: [
          {
            type: "DatabaseError",
            value: "duplicate key (email)=(alice@example.com) (phone)=(0612345678)",
            stacktrace: {
              frames: [
                {
                  filename: "app:///src/features/orders/actions.ts",
                  lineno: 42,
                  vars: { guestEmail: "alice@example.com", phone: "0612345678" },
                },
              ],
            },
          },
        ],
      },
      breadcrumbs: [
        {
          category: "console",
          message: "Marie Dupont 0612345678",
        },
        {
          category: "fetch",
          message: `POST /manage/invite/${INVITE_HEX}`,
          data: {
            url: `https://foodbiz.example.com/api/address-suggestions?q=12+rue+de+Rivoli`,
            "url.query": "q=12+rue+de+Rivoli",
            method: "GET",
            status_code: 200,
            request_body: { email: "alice@example.com" },
          },
        },
      ],
    };

    const snapshot = JSON.stringify(original);
    const scrubbed = scrubSentryEvent(original);

    // Immutability: original event is never mutated.
    expect(JSON.stringify(original)).toBe(snapshot);

    // Retained non-PII metadata.
    expect(scrubbed.release).toBe("abc123def456");
    expect(scrubbed.environment).toBe("staging");
    expect(scrubbed.transaction).toBe("GET /[locale]/order/[token]");
    expect(scrubbed.exception?.values?.[0]?.type).toBe("DatabaseError");
    expect(scrubbed.contexts?.nextjs).toMatchObject({
      request_path: "/[locale]/order/[token]",
      router_kind: "App Router",
      router_path: "/[locale]/order/[token]",
      route_type: "render",
    });
    expect(scrubbed.contexts?.runtime).toEqual({ name: "node", version: "26.0.0" });
    expect(scrubbed.tags?.route).toBe("/[locale]/order/[token]");
    expect(scrubbed.tags?.boundary).toBe("storefront");
    expect(scrubbed.extra?.attemptCount).toBe(2);

    // Stripped sensitive fields.
    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.request?.cookies).toBeUndefined();
    expect(scrubbed.request?.headers).toBeUndefined();
    expect(scrubbed.request?.data).toBeUndefined();
    expect(scrubbed.request?.query_string).toBeUndefined();
    expect(scrubbed.request?.env).toBeUndefined();
    expect(scrubbed.request?.url).toBe("https://foodbiz.example.com/[locale]/order/[token]");
    expect(scrubbed.request?.method).toBe("POST");
    expect(scrubbed.exception?.values?.[0]?.stacktrace?.frames?.[0]?.vars).toBeUndefined();
    expect(scrubbed.tags?.phone).toBeUndefined();
    expect(scrubbed.tags?.guestName).toBeUndefined();
    expect(scrubbed.breadcrumbs?.map((b) => b.category)).toEqual(["fetch"]);

    // No PII anywhere in serialized payload.
    const serialized = JSON.stringify(scrubbed);
    for (const secret of [
      "alice@example.com",
      "manager@example.com",
      "+33612345678",
      "0612345678",
      "Marie Dupont",
      "12 Rue de Rivoli",
      "75001",
      "203.0.113.10",
      "sb-access-token",
      "secret-cookie",
      "topsecret",
      ORDER_HEX,
      INVITE_HEX,
      "12+rue+de+Rivoli",
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });
});

describe("scrubSentryBreadcrumb", () => {
  it("drops console breadcrumbs completely", () => {
    expect(
      scrubSentryBreadcrumb({
        category: "console",
        message: "Marie Dupont 0612345678 alice@example.com",
        data: { logger: "console" },
      }),
    ).toBeNull();
  });

  it("scrubs navigation urls, fetch queries, and request bodies", () => {
    const crumb: Breadcrumb = {
      category: "navigation",
      message: `Navigated for bob@example.com to /fr/order/${ORDER_HEX}?phone=0612345678`,
      data: {
        from: `/manage/invite/${INVITE_HEX}`,
        to: `/fr/order/${ORDER_HEX}?token=secret`,
        "url.query": "token=secret",
        "url.fragment": "secret-hash",
        headers: { cookie: "session=abc" },
        body: { guestName: "Bob", phone: "0612345678" },
        status_code: 200,
      },
    };

    const scrubbed = scrubSentryBreadcrumb(crumb);
    expect(scrubbed).not.toBeNull();
    expect(scrubbed?.data?.from).toBe("/manage/invite/[token]");
    expect(scrubbed?.data?.to).toBe("/[locale]/order/[token]");
    expect(scrubbed?.data?.status_code).toBe(200);
    expect(scrubbed?.data?.["url.query"]).toBeUndefined();
    expect(scrubbed?.data?.["url.fragment"]).toBeUndefined();
    expect(scrubbed?.data?.headers).toBeUndefined();
    expect(scrubbed?.data?.body).toBeUndefined();
    expect(JSON.stringify(scrubbed)).not.toMatch(/bob@example\.com|0612345678|secret|session=abc/);
  });
});
