// @vitest-environment node
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import {
  BUDGETS,
  assertPortAvailable,
  calibrateCpuSlowdownMultiplier,
  chromeLaunchFlags,
  evaluateScores,
  formatSummary,
  selectMedianRun,
  serverEnvironment,
} from "../lighthouse-budget.mjs";
import { resolveLighthousePort } from "../lighthouse-port.mjs";

describe("Lighthouse budgets", () => {
  it("defines the mobile storefront category budgets", () => {
    expect(BUDGETS).toEqual({ performance: 80, accessibility: 95, seo: 95 });
  });

  it("rounds Lighthouse scores before evaluating them", () => {
    expect(
      evaluateScores({
        performance: { score: 0.895 },
        accessibility: { score: 0.95 },
        seo: { score: 0.946 },
      }),
    ).toEqual([
      { category: "performance", score: 90, budget: 80, passed: true },
      { category: "accessibility", score: 95, budget: 95, passed: true },
      { category: "seo", score: 95, budget: 95, passed: true },
    ]);
  });

  it("fails a rounded score below its category budget", () => {
    expect(
      evaluateScores({
        performance: { score: 0.9 },
        accessibility: { score: 0.944 },
        seo: { score: 0.95 },
      }),
    ).toEqual([
      { category: "performance", score: 90, budget: 80, passed: true },
      { category: "accessibility", score: 94, budget: 95, passed: false },
      { category: "seo", score: 95, budget: 95, passed: true },
    ]);
  });

  it("fails closed when a category is missing or invalid", () => {
    expect(evaluateScores({ performance: { score: 0.9 }, seo: { score: Number.NaN } })).toEqual([
      { category: "performance", score: 90, budget: 80, passed: true },
      { category: "accessibility", score: null, budget: 95, passed: false },
      { category: "seo", score: null, budget: 95, passed: false },
    ]);
  });

  it("formats scores and budgets as a readable table", () => {
    expect(
      formatSummary([
        { category: "performance", score: 91, budget: 90, passed: true },
        { category: "accessibility", score: 94, budget: 95, passed: false },
        { category: "seo", score: null, budget: 95, passed: false },
      ]),
    ).toBe(
      [
        "| Category | Score | Budget | Result |",
        "| --- | ---: | ---: | --- |",
        "| performance | 91 | 90 | PASS |",
        "| accessibility | 94 | 95 | FAIL |",
        "| seo | — | 95 | FAIL |",
      ].join("\n"),
    );
  });
});

describe("Lighthouse hardening", () => {
  it.each([undefined, "", "   "])("normalizes a blank port %j to 3107", (LIGHTHOUSE_PORT) => {
    expect(resolveLighthousePort({ LIGHTHOUSE_PORT })).toBe(3107);
  });

  it("trims and validates the configured port", () => {
    expect(resolveLighthousePort({ LIGHTHOUSE_PORT: " 43123 " })).toBe(43123);
    expect(() => resolveLighthousePort({ LIGHTHOUSE_PORT: "0" })).toThrow(/1 to 65535/);
  });

  it("rejects a port already bound by another process", async () => {
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an IPv4 address");

    try {
      await expect(assertPortAvailable(address.port)).rejects.toThrow(/EADDRINUSE/);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it("only disables Chromium sandboxing in CI or containers", () => {
    expect(chromeLaunchFlags({ ci: undefined, container: false })).not.toContain("--no-sandbox");
    expect(chromeLaunchFlags({ ci: "1", container: false })).toContain("--no-sandbox");
    expect(chromeLaunchFlags({ ci: undefined, container: true })).toContain("--no-sandbox");
  });

  it("does not pass unrelated shell secrets to Next.js", () => {
    expect(
      serverEnvironment(
        {
          PATH: "/bin",
          HOME: "/home/developer",
          NODE_ENV: "production",
          SUPABASE_TEST_SERVICE_ROLE_KEY: "do-not-pass",
        },
        { NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3107", DATA_SOURCE: "supabase" },
      ),
    ).toEqual({
      PATH: "/bin",
      HOME: "/home/developer",
      NODE_ENV: "production",
      NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3107",
      DATA_SOURCE: "supabase",
    });
  });

  it("calibrates mobile CPU slowdown to a mid-tier target while keeping 4x on fast hosts", () => {
    expect(calibrateCpuSlowdownMultiplier(4300)).toBe(4);
    expect(calibrateCpuSlowdownMultiplier(1600)).toBe(4);
    expect(calibrateCpuSlowdownMultiplier(1000)).toBe(2.5);
    expect(calibrateCpuSlowdownMultiplier(800)).toBe(2);
    expect(calibrateCpuSlowdownMultiplier(250)).toBe(1);
    expect(calibrateCpuSlowdownMultiplier(undefined)).toBe(4);
    expect(calibrateCpuSlowdownMultiplier(Number.NaN)).toBe(4);
  });

  it("selects the median performance run across 3 audits", () => {
    const low = { categories: { performance: { score: 0.88 } } };
    const mid = { categories: { performance: { score: 0.96 } } };
    const high = { categories: { performance: { score: 0.99 } } };
    expect(selectMedianRun([high, low, mid])).toBe(mid);
  });
});
