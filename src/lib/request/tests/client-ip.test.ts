import { beforeEach, describe, expect, it, vi } from "vitest";

const mockHeaders = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({
  headers: mockHeaders,
}));

import { getClientIp, readClientIp } from "../client-ip";

describe("getClientIp", () => {
  it("prefers x-real-ip over a spoofed x-forwarded-for header", () => {
    const headers = new Headers({
      "x-real-ip": "198.51.100.7",
      "x-forwarded-for": "203.0.113.99, 10.0.0.1",
    });

    expect(getClientIp(headers)).toBe("198.51.100.7");
  });

  it("returns null when headers are missing", () => {
    expect(getClientIp(new Headers())).toBeNull();
  });

  it("extracts the first entry from a multi-hop x-forwarded-for header when x-real-ip is absent", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.10, 10.0.0.1, 172.16.0.1",
    });

    expect(getClientIp(headers)).toBe("203.0.113.10");
  });

  it("trims surrounding whitespace and rejects empty or whitespace-only values", () => {
    expect(getClientIp(new Headers({ "x-real-ip": "  198.51.100.42  " }))).toBe("198.51.100.42");
    expect(getClientIp(new Headers({ "x-forwarded-for": "  203.0.113.10 , 10.0.0.1 " }))).toBe(
      "203.0.113.10",
    );
    expect(getClientIp(new Headers({ "x-real-ip": "   ", "x-forwarded-for": "   " }))).toBeNull();
    expect(getClientIp(new Headers({ "x-forwarded-for": ", 10.0.0.1" }))).toBeNull();
  });

  it("falls back to x-forwarded-for when x-real-ip is empty whitespace", () => {
    const headers = new Headers({
      "x-real-ip": "   ",
      "x-forwarded-for": "203.0.113.10",
    });

    expect(getClientIp(headers)).toBe("203.0.113.10");
  });

  it("accepts valid IPv6 addresses and rejects obviously invalid values", () => {
    expect(getClientIp(new Headers({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(getClientIp(new Headers({ "x-forwarded-for": "::ffff:192.0.2.1, 10.0.0.1" }))).toBe(
      "::ffff:192.0.2.1",
    );
    expect(getClientIp(new Headers({ "x-real-ip": "not-an-ip" }))).toBeNull();
    expect(getClientIp(new Headers({ "x-real-ip": "999.999.999.999" }))).toBeNull();
    expect(getClientIp(new Headers({ "x-forwarded-for": "unknown, 10.0.0.1" }))).toBeNull();
    expect(
      getClientIp(new Headers({ "x-real-ip": "not-an-ip", "x-forwarded-for": "203.0.113.10" })),
    ).toBeNull();
  });
});

describe("readClientIp", () => {
  beforeEach(() => {
    mockHeaders.mockReset();
  });

  it("reads headers from next/headers and resolves the client IP", async () => {
    mockHeaders.mockResolvedValueOnce(
      new Headers({
        "x-real-ip": "198.51.100.8",
        "x-forwarded-for": "203.0.113.99",
      }),
    );

    await expect(readClientIp()).resolves.toBe("198.51.100.8");
    expect(mockHeaders).toHaveBeenCalledTimes(1);
  });

  it("returns null when next/headers has no client IP headers", async () => {
    mockHeaders.mockResolvedValueOnce(new Headers());

    await expect(readClientIp()).resolves.toBeNull();
  });
});
