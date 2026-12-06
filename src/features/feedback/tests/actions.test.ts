import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEEDBACK, FeedbackRepoError } from "@/domain/feedback";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getMockRepositories } from "@/lib/repositories/mock";
import { DEMO_BUSINESS_ID } from "@/lib/repositories/mock/fixtures";
import { submitFeedbackAction } from "../actions";

const {
  mockReadClientIp,
  mockHeadersGet,
  mockGetManagerSession,
  mockCreateClient,
  mockUploadFeedbackAttachment,
  mockGetRepositories,
} = vi.hoisted(() => ({
  mockReadClientIp: vi.fn<() => Promise<string | null>>(async () => "203.0.113.42"),
  mockHeadersGet: vi.fn<(name: string) => string | null>((name: string) =>
    name.toLowerCase() === "user-agent" ? "Mozilla/5.0 TestBrowser/1.0" : null,
  ),
  mockGetManagerSession: vi.fn(),
  mockCreateClient: vi.fn(),
  mockUploadFeedbackAttachment: vi.fn(),
  mockGetRepositories: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: (name: string) => mockHeadersGet(name),
  })),
}));

vi.mock("@/lib/request/client-ip", () => ({
  readClientIp: () => mockReadClientIp(),
}));

vi.mock("@/lib/auth", () => ({
  getManagerSession: () => mockGetManagerSession(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/supabase/storage", () => ({
  uploadFeedbackAttachment: (...args: unknown[]) => mockUploadFeedbackAttachment(...args),
}));

vi.mock("@/lib/repositories", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/repositories")>();
  return {
    ...actual,
    getRepositories: (...args: unknown[]) => mockGetRepositories(...args),
  };
});

function makeFormData(overrides: Record<string, string | null> = {}, files: File[] = []): FormData {
  const formData = new FormData();
  const base: Record<string, string | null> = {
    surface: "storefront",
    path: "/en/cart",
    locale: "en",
    theme: "light",
    viewport: "390x844",
    message: "The cart total shifted below the screen fold.",
    ...overrides,
  };
  for (const [key, value] of Object.entries(base)) {
    if (value !== null) {
      formData.set(key, value);
    }
  }
  for (const file of files) {
    formData.append("attachments", file);
  }
  return formData;
}

function makeWebpFile(name = "shot.webp", sizeBytes = 1024, type = "image/webp"): File {
  const bytes = new Uint8Array(sizeBytes);
  // Minimal WebP RIFF header: "RIFF" <size> "WEBP".
  bytes.set([0x52, 0x49, 0x46, 0x46].slice(0, sizeBytes), 0);
  if (sizeBytes >= 12) bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  return new File([bytes.subarray(0, Math.max(sizeBytes, 0))], name, { type });
}

function makeSpoofedFile(content: Uint8Array | string, name = "shot.webp"): File {
  return new File([content as BlobPart], name, { type: "image/webp" });
}

describe("submitFeedbackAction (#515)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("BETA_MODE", "true");
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    getGlobalRateLimiter().reset();
    getMockRepositories().reset();

    mockReadClientIp.mockResolvedValue("203.0.113.42");
    mockHeadersGet.mockImplementation((name) =>
      name.toLowerCase() === "user-agent" ? "Mozilla/5.0 TestBrowser/1.0" : null,
    );
    mockGetManagerSession.mockResolvedValue({
      user: {
        id: "00000000-0000-4000-8000-000000000002",
        email: "manager@example.com",
        name: "Manager",
        role: "manager",
        businessId: DEMO_BUSINESS_ID,
      },
      business: {
        id: DEMO_BUSINESS_ID,
        name: "Demo Shop",
        slug: "demo-shop",
        currency: "EUR",
      },
      expiresAt: "2099-01-01T00:00:00.000Z",
      loginSessionKey: "session-1",
    });
    mockCreateClient.mockResolvedValue({ storage: {} });
    mockUploadFeedbackAttachment.mockResolvedValue("stored/0.webp");
    mockGetRepositories.mockImplementation(() => getMockRepositories());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects submissions when BETA_MODE is off", async () => {
    vi.stubEnv("BETA_MODE", "false");
    const result = await submitFeedbackAction(makeFormData());
    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(getMockRepositories().listSubmittedFeedback()).toHaveLength(0);
  });

  it("rejects non-FormData input with VALIDATION", async () => {
    const result = await submitFeedbackAction({ message: "Not FormData" });
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("validates message bounds (10-4000 trimmed code points) and sets fieldErrors", async () => {
    const tooShort = await submitFeedbackAction(makeFormData({ message: "   short   " }));
    expect(tooShort).toMatchObject({ ok: false, code: "VALIDATION" });
    if (!tooShort.ok) {
      expect(tooShort.fieldErrors?.message?.length).toBeGreaterThan(0);
    }

    const tooLong = await submitFeedbackAction(
      makeFormData({ message: "a".repeat(FEEDBACK.MESSAGE_MAX_LENGTH + 1) }),
    );
    expect(tooLong).toMatchObject({ ok: false, code: "VALIDATION" });

    const emojiExactMin = await submitFeedbackAction(
      makeFormData({ message: "\u00A0" + "😀".repeat(10) + "\u202F" }),
    );
    expect(emojiExactMin.ok).toBe(true);
  });

  it("rejects invalid attachment count, non-file values, wrong MIME type, empty or >2 MB files", async () => {
    const tooMany = await submitFeedbackAction(
      makeFormData({}, [
        makeWebpFile("1.webp"),
        makeWebpFile("2.webp"),
        makeWebpFile("3.webp"),
        makeWebpFile("4.webp"),
      ]),
    );
    expect(tooMany).toMatchObject({ ok: false, code: "VALIDATION" });

    const wrongMime = await submitFeedbackAction(
      makeFormData({}, [makeWebpFile("shot.png", 500, "image/png")]),
    );
    expect(wrongMime).toMatchObject({ ok: false, code: "VALIDATION" });

    const emptyFile = await submitFeedbackAction(makeFormData({}, [makeWebpFile("empty.webp", 0)]));
    expect(emptyFile).toMatchObject({ ok: false, code: "VALIDATION" });

    const oversized = await submitFeedbackAction(
      makeFormData({}, [makeWebpFile("big.webp", FEEDBACK.MAX_ATTACHMENT_BYTES + 1)]),
    );
    expect(oversized).toMatchObject({ ok: false, code: "VALIDATION" });

    const nonFileForm = makeFormData();
    nonFileForm.append("attachments", "not-a-file");
    const nonFileResult = await submitFeedbackAction(nonFileForm);
    expect(nonFileResult).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("rejects files whose bytes are not WebP even when the client claims image/webp", async () => {
    const submitSpy = vi.spyOn(getMockRepositories().feedback, "submit");
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0]);
    const html = "<html><script>alert(1)</script></html>";
    const riffNotWebp = Uint8Array.from([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45,
    ]);

    for (const spoof of [png, html, riffNotWebp]) {
      const res = await submitFeedbackAction(makeFormData({}, [makeSpoofedFile(spoof)]));
      expect(res).toMatchObject({ ok: false, code: "VALIDATION" });
    }
    expect(submitSpy).not.toHaveBeenCalled();
  });

  it("accepts a real WebP header", async () => {
    const res = await submitFeedbackAction(makeFormData({}, [makeWebpFile("ok.webp", 64)]));
    expect(res.ok).toBe(true);
  });

  it("truncates a user-agent by code point so a surrogate pair is never split", async () => {
    mockHeadersGet.mockImplementation((name) =>
      name.toLowerCase() === "user-agent"
        ? "x".repeat(FEEDBACK.USER_AGENT_MAX_LENGTH - 1) + "😀😀"
        : null,
    );
    const res = await submitFeedbackAction(makeFormData());
    expect(res.ok).toBe(true);
    const ua = getMockRepositories().listSubmittedFeedback()[0]?.userAgent ?? "";
    expect(ua.isWellFormed()).toBe(true);
    expect(Array.from(ua)).toHaveLength(FEEDBACK.USER_AGENT_MAX_LENGTH);
  });

  it("rejects a path without leading slash and a malformed viewport", async () => {
    const badPath = await submitFeedbackAction(makeFormData({ path: "en/cart" }));
    expect(badPath).toMatchObject({ ok: false, code: "VALIDATION" });
    const spacedPath = await submitFeedbackAction(makeFormData({ path: "/en/a b" }));
    expect(spacedPath).toMatchObject({ ok: false, code: "VALIDATION" });
    const badViewport = await submitFeedbackAction(makeFormData({ viewport: "wide" }));
    expect(badViewport).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("uses a per-user bucket for signed-in callers and a small shared bucket for anonymous callers without an IP", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mockReadClientIp.mockResolvedValue(null);

    for (let i = 0; i < 5; i++) {
      const res = await submitFeedbackAction(
        makeFormData({ message: `Anonymous no-ip message ${i}.` }),
      );
      expect(res.ok).toBe(true);
    }
    const blocked = await submitFeedbackAction(
      makeFormData({ message: "Anonymous sixth message." }),
    );
    expect(blocked).toMatchObject({ ok: false, code: "RATE_LIMITED" });

    // A signed-in manager is not throttled by the exhausted anonymous bucket.
    const manager = await submitFeedbackAction(
      makeFormData({ surface: "manager", path: "/manage", message: "Manager message without IP." }),
    );
    expect(manager.ok).toBe(true);
  });

  it("submits anonymous storefront feedback with server-captured user-agent and release", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef1234567890");
    mockGetManagerSession.mockResolvedValue(null);

    const result = await submitFeedbackAction(
      makeFormData({ surface: "storefront", locale: "fr", theme: "dark", viewport: "390x844" }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.failedAttachmentCount).toBe(0);
    }

    const stored = getMockRepositories().listSubmittedFeedback();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      businessId: DEMO_BUSINESS_ID,
      surface: "storefront",
      path: "/en/cart",
      locale: "fr",
      theme: "dark",
      viewport: "390x844",
      userAgent: "Mozilla/5.0 TestBrowser/1.0",
      release: "abcdef1234567890",
      attachmentPaths: [],
    });
  });

  it("sanitizes overly long or control-character user-agent headers instead of failing validation", async () => {
    mockHeadersGet.mockImplementation((name) =>
      name.toLowerCase() === "user-agent"
        ? `Bad\u0007Agent/${"x".repeat(FEEDBACK.USER_AGENT_MAX_LENGTH + 50)}`
        : null,
    );

    const result = await submitFeedbackAction(makeFormData());
    expect(result.ok).toBe(true);
    const stored = getMockRepositories().listSubmittedFeedback();
    expect(stored[0]?.userAgent?.length).toBeLessThanOrEqual(FEEDBACK.USER_AGENT_MAX_LENGTH);
    expect(stored[0]?.userAgent).not.toContain("\u0007");
  });

  it("requires a manager session for manager surface feedback", async () => {
    mockGetManagerSession.mockResolvedValueOnce(null);

    const unauth = await submitFeedbackAction(
      makeFormData({ surface: "manager", path: "/manage/orders" }),
    );
    expect(unauth).toMatchObject({ ok: false, code: "FORBIDDEN" });

    const authed = await submitFeedbackAction(
      makeFormData({ surface: "manager", path: "/manage/orders" }),
    );
    expect(authed.ok).toBe(true);
  });

  it("enforces per-IP rate limit of 20/hour BEFORE calling the repository", async () => {
    const submitSpy = vi.spyOn(getMockRepositories().feedback, "submit");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    for (let i = 0; i < 20; i++) {
      const res = await submitFeedbackAction(
        makeFormData({ message: `Rate limit check number ${i + 1}.` }),
      );
      expect(res.ok).toBe(true);
    }
    expect(submitSpy).toHaveBeenCalledTimes(20);

    const blocked = await submitFeedbackAction(
      makeFormData({ message: "21st attempt in the same hour should fail." }),
    );
    expect(blocked).toMatchObject({ ok: false, code: "RATE_LIMITED" });
    expect(submitSpy).toHaveBeenCalledTimes(20);
  });

  it.each([
    ["FEEDBACK_INVALID", "VALIDATION"],
    ["FORBIDDEN", "FORBIDDEN"],
    ["BUSINESS_NOT_FOUND", "NOT_FOUND"],
    ["RATE_LIMITED", "RATE_LIMITED"],
    ["INTERNAL_ERROR", "INTERNAL"],
  ] as const)("maps FeedbackRepoError %s to ActionResult code %s", async (repoCode, actionCode) => {
    vi.spyOn(getMockRepositories().feedback, "submit").mockRejectedValueOnce(
      new FeedbackRepoError("Raw internal message must not leak", repoCode),
    );

    const res = await submitFeedbackAction(makeFormData());
    expect(res).toMatchObject({ ok: false, code: actionCode });
    if (!res.ok) {
      expect(res.message).not.toContain("Raw internal message");
    }
  });

  it("uploads WebP attachments via per-request Supabase client when DATA_SOURCE=supabase", async () => {
    vi.stubEnv("DATA_SOURCE", "supabase");
    const feedbackId = "aa111111-1111-4111-8111-111111111111";
    const paths = [`${feedbackId}/0.webp`, `${feedbackId}/1.webp`];
    const mockSupabase = { storage: { from: vi.fn() } };
    mockCreateClient.mockResolvedValueOnce(mockSupabase);

    const repoSubmit = vi.fn().mockResolvedValue({
      feedbackId,
      attachmentPaths: paths,
    });
    mockGetRepositories.mockReturnValueOnce({
      ...getMockRepositories(),
      feedback: { submit: repoSubmit },
    });

    const files = [makeWebpFile("one.webp", 256), makeWebpFile("two.webp", 512)];
    const res = await submitFeedbackAction(makeFormData({}, files));

    expect(res).toEqual({
      ok: true,
      data: {
        feedbackId,
        attachmentPaths: paths,
        failedAttachmentCount: 0,
      },
    });
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    expect(mockUploadFeedbackAttachment).toHaveBeenCalledTimes(2);
    expect(mockUploadFeedbackAttachment).toHaveBeenNthCalledWith(
      1,
      mockSupabase,
      paths[0],
      expect.any(Uint8Array),
      "image/webp",
    );
    expect(mockUploadFeedbackAttachment).toHaveBeenNthCalledWith(
      2,
      mockSupabase,
      paths[1],
      expect.any(Uint8Array),
      "image/webp",
    );
  });

  it("reports partial upload failure as non-blocking success with failedAttachmentCount", async () => {
    vi.stubEnv("DATA_SOURCE", "supabase");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const feedbackId = "bb222222-2222-4222-8222-222222222222";
    const paths = [`${feedbackId}/0.webp`, `${feedbackId}/1.webp`];
    const mockSupabase = { storage: { from: vi.fn() } };
    mockCreateClient.mockResolvedValueOnce(mockSupabase);

    mockGetRepositories.mockReturnValueOnce({
      ...getMockRepositories(),
      feedback: {
        submit: vi.fn().mockResolvedValue({ feedbackId, attachmentPaths: paths }),
      },
    });

    mockUploadFeedbackAttachment
      .mockRejectedValueOnce(new Error("Storage transient failure"))
      .mockResolvedValueOnce(paths[1]);

    const res = await submitFeedbackAction(
      makeFormData({}, [makeWebpFile("one.webp", 200), makeWebpFile("two.webp", 300)]),
    );

    expect(res).toEqual({
      ok: true,
      data: {
        feedbackId,
        attachmentPaths: paths,
        failedAttachmentCount: 1,
      },
    });
    expect(mockUploadFeedbackAttachment).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
