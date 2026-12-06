import { afterEach, describe, expect, it, vi } from "vitest";
import { buildInvitationEmailContent, escapeHtml } from "../invitation-template";
import {
  EmailSendError,
  INVITATION_EMAIL_FROM,
  isInvitationEmailEnabled,
  RESEND_API_URL,
  sendInvitationEmail,
  sendResendEmail,
} from "../resend";

const VALID_TOKEN = "b".repeat(64);
const INVITE_LINK = `https://shop.example.com/manage/invite/${VALID_TOKEN}`;
const EXPIRES_AT = "2026-12-13T18:00:00.000Z";

describe("email invitation templates (#520)", () => {
  it("escapes HTML special characters safely", () => {
    expect(escapeHtml(`<script>alert("x" & 'y')</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
    );
  });

  it("renders EN plain text and minimal escaped HTML naming the sign-in address", () => {
    const content = buildInvitationEmailContent({
      businessName: `Chez <Marie> & "Co"`,
      inviterName: "Jean <Admin>",
      email: "New.Staff@Example.COM",
      role: "staff",
      link: INVITE_LINK,
      expiresAt: EXPIRES_AT,
      locale: "en",
      timeZone: "Europe/Paris",
    });

    expect(content.subject).toContain(`Chez <Marie> & "Co"`);
    expect(content.text).toContain("new.staff@example.com");
    expect(content.text).toContain("staff member");
    expect(content.text).toContain(INVITE_LINK);
    expect(content.text).toContain("13 December 2026");

    expect(content.html).toContain("<!doctype html>");
    expect(content.html).toContain('lang="en"');
    expect(content.html).toContain("Chez &lt;Marie&gt; &amp; &quot;Co&quot;");
    expect(content.html).toContain("Jean &lt;Admin&gt;");
    expect(content.html).not.toContain("<Marie>");
    expect(content.html).not.toContain("<Admin>");
    expect(content.html).toContain(`href="${INVITE_LINK}"`);
    expect(content.html).toContain("new.staff@example.com");
  });

  it("renders FR plain text and HTML without inviter name", () => {
    const content = buildInvitationEmailContent({
      businessName: "Les Saveurs",
      email: "gerant@example.fr",
      role: "manager",
      link: INVITE_LINK,
      expiresAt: EXPIRES_AT,
      locale: "fr",
      timeZone: "Europe/Paris",
    });

    expect(content.subject).toContain("Vous êtes invité(e)");
    expect(content.text).toContain("gérant");
    expect(content.text).toContain("gerant@example.fr");
    expect(content.text).toContain("13 décembre 2026");
    expect(content.html).toContain('lang="fr"');
    expect(content.html).toContain("Accepter l&#39;invitation");
  });

  it("rejects non-http(s) invitation links", () => {
    expect(() =>
      buildInvitationEmailContent({
        businessName: "Shop",
        email: "user@example.com",
        role: "staff",
        link: "javascript:alert(1)",
        expiresAt: EXPIRES_AT,
        locale: "en",
      }),
    ).toThrow(/http/i);
  });
});

describe("Resend email client (#520)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("reports whether invitation email sending is enabled based on RESEND_API_KEY", () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("RESEND_API_KEY", "");
    expect(isInvitationEmailEnabled()).toBe(false);

    vi.stubEnv("RESEND_API_KEY", "   ");
    expect(isInvitationEmailEnabled()).toBe(false);

    vi.stubEnv("RESEND_API_KEY", "resend-test-key");
    expect(isInvitationEmailEnabled()).toBe(true);
  });

  it("throws EMAIL_DISABLED without calling fetch when RESEND_API_KEY is absent", async () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("RESEND_API_KEY", "");
    const fetchFn = vi.fn<typeof fetch>();

    await expect(
      sendResendEmail(
        { to: "alice@example.com", subject: "Hi", text: "Body", html: "<p>Body</p>" },
        { fetchFn },
      ),
    ).rejects.toMatchObject({ name: "EmailSendError", code: "EMAIL_DISABLED" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("posts to Resend HTTP API with the expected sender and auth header", async () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("RESEND_API_KEY", "resend-test-key");
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "email_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await sendInvitationEmail(
      {
        businessName: "Les Saveurs",
        email: "Alice@Example.com",
        role: "staff",
        link: INVITE_LINK,
        expiresAt: EXPIRES_AT,
        locale: "en",
      },
      { fetchFn },
    );

    expect(result).toEqual({ id: "email_123" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(RESEND_API_URL);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer resend-test-key",
      "Content-Type": "application/json",
    });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body.from).toBe(INVITATION_EMAIL_FROM);
    expect(body.from).toBe("FoodBiz <foodbiz-no-reply@mail.mg-portal.net>");
    expect(body.to).toEqual(["alice@example.com"]);
    expect(body.text).toEqual(expect.stringContaining(INVITE_LINK));
    expect(body.html).toEqual(expect.stringContaining(INVITE_LINK));
  });

  it("never leaks raw Resend error details, API key, email or token on non-2xx responses", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: "SECRET_PROVIDER_REASON domain xyz" }), {
        status: 422,
      }),
    );

    let caught: unknown;
    try {
      await sendResendEmail(
        {
          to: "private-user@example.com",
          subject: "Invite",
          text: INVITE_LINK,
          html: `<a href="${INVITE_LINK}">Join</a>`,
        },
        { fetchFn, apiKey: "resend-secret-test-key" },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(EmailSendError);
    expect((caught as EmailSendError).code).toBe("EMAIL_PROVIDER_ERROR");
    expect((caught as EmailSendError).message).not.toContain("SECRET_PROVIDER_REASON");
    expect((caught as EmailSendError).message).not.toContain("resend-secret-test-key");
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).not.toContain("SECRET_PROVIDER_REASON");
    expect(logged).not.toContain("private-user@example.com");
    expect(logged).not.toContain(VALID_TOKEN);
    expect(logged).not.toContain("resend-secret-test-key");
    expect(logged).toContain("422");
  });

  it("aborts and throws EMAIL_TIMEOUT when fetch exceeds timeoutMs", async () => {
    vi.useFakeTimers();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const promise = sendResendEmail(
      { to: "alice@example.com", subject: "Invite", text: "Body", html: "<p>Body</p>" },
      { fetchFn, apiKey: "resend-test-key", timeoutMs: 250 },
    );
    const assertion = expect(promise).rejects.toMatchObject({
      name: "EmailSendError",
      code: "EMAIL_TIMEOUT",
    });

    await vi.advanceTimersByTimeAsync(250);
    await assertion;
    expect(errorSpy).toHaveBeenCalled();
  });

  it("maps network errors and malformed 200 payloads to typed EmailSendError", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("socket hang up"));
    await expect(
      sendResendEmail(
        { to: "alice@example.com", subject: "Invite", text: "Body", html: "<p>Body</p>" },
        { fetchFn: failingFetch, apiKey: "resend-test-key" },
      ),
    ).rejects.toMatchObject({ name: "EmailSendError", code: "EMAIL_NETWORK_ERROR" });

    const badJsonFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await expect(
      sendResendEmail(
        { to: "alice@example.com", subject: "Invite", text: "Body", html: "<p>Body</p>" },
        { fetchFn: badJsonFetch, apiKey: "resend-test-key" },
      ),
    ).rejects.toMatchObject({ name: "EmailSendError", code: "EMAIL_PROVIDER_ERROR" });
  });
});
