// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { MOCK_AUTH_COOKIE_NAME } from "@/domain/auth";
import { resetMockData, setMockManagerAvatarPreview } from "@/lib/repositories/mock";
import { GET } from "../route";

const mockGetUser = vi.fn();
const mockDownloadManagerAvatar = vi.fn();

const mockSupabaseClient = {
  auth: { getUser: mockGetUser },
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => mockSupabaseClient),
}));

vi.mock("@/lib/supabase/storage", () => ({
  downloadManagerAvatar: (...args: unknown[]) => mockDownloadManagerAvatar(...args),
}));

const userId = "a1111111-1111-4111-8111-111111111111";
const fileId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const validSegments = [userId, `${fileId}.webp`];
const validPath = `${userId}/${fileId}.webp`;
const webpBytes = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

function makeRequest(segments: string[], cookie?: string): NextRequest {
  return new NextRequest(`http://localhost:3000/manage/avatars/${segments.join("/")}`, {
    headers: cookie ? { cookie } : undefined,
  });
}

describe("GET /manage/avatars/[...path] (#369)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NODE_ENV", "production");
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetMockData();
  });

  it.each([
    ["single segment", [`${fileId}.webp`]],
    ["nested subfolder", [userId, "sub", `${fileId}.webp`]],
    ["traversal segment", [userId, "..", `${fileId}.webp`]],
    ["non-uuid folder", ["not-a-uuid", `${fileId}.webp`]],
    ["non-uuid filename", [userId, "avatar.webp"]],
    ["uppercase folder", [userId.toUpperCase(), `${fileId}.webp`]],
    ["disallowed extension svg", [userId, `${fileId}.svg`]],
    ["disallowed extension avif", [userId, `${fileId}.avif`]],
    ["empty segments", []],
  ])("returns 404 without touching Supabase for invalid path: %s", async (_label, segments) => {
    const res = await GET(makeRequest(segments), { params: Promise.resolve({ path: segments }) });
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockDownloadManagerAvatar).not.toHaveBeenCalled();
  });

  it("returns 404 when caller is unauthenticated", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });

    const res = await GET(makeRequest(validSegments), {
      params: Promise.resolve({ path: validSegments }),
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(mockDownloadManagerAvatar).not.toHaveBeenCalled();
  });

  it("returns 404 when storage download returns null or throws", async () => {
    mockDownloadManagerAvatar.mockResolvedValueOnce(null);
    const missing = await GET(makeRequest(validSegments), {
      params: Promise.resolve({ path: validSegments }),
    });
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");

    mockDownloadManagerAvatar.mockRejectedValueOnce(new Error("network fail"));
    const failed = await GET(makeRequest(validSegments), {
      params: Promise.resolve({ path: validSegments }),
    });
    expect(failed.status).toBe(404);
    expect(failed.headers.get("cache-control")).toBe("no-store");
  });

  it("streams bytes with stored content type and private 1-hour cache headers on success", async () => {
    const blob = new Blob([webpBytes], { type: "image/webp" });
    mockDownloadManagerAvatar.mockResolvedValueOnce(blob);

    const res = await GET(makeRequest(validSegments), {
      params: Promise.resolve({ path: validSegments }),
    });

    expect(mockDownloadManagerAvatar).toHaveBeenCalledWith(mockSupabaseClient, validPath);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(webpBytes);
  });

  it("falls back to extension MIME type when storage returns an empty or non-allowlisted type", async () => {
    const jpgSegments = [userId, `${fileId}.jpg`];
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    mockDownloadManagerAvatar.mockResolvedValueOnce(new Blob([jpegBytes], { type: "text/html" }));

    const res = await GET(makeRequest(jpgSegments), {
      params: Promise.resolve({ path: jpgSegments }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
  });

  it("serves mock inline preview only when mock auth cookie is active", async () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("NODE_ENV", "development");
    const dataUrl = `data:image/webp;base64,${Buffer.from(webpBytes).toString("base64")}`;
    setMockManagerAvatarPreview(validPath, dataUrl);

    const unauth = await GET(makeRequest(validSegments), {
      params: Promise.resolve({ path: validSegments }),
    });
    expect(unauth.status).toBe(404);

    const ok = await GET(makeRequest(validSegments, `${MOCK_AUTH_COOKIE_NAME}=active`), {
      params: Promise.resolve({ path: validSegments }),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/webp");
    expect(ok.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(webpBytes);
  });
});
