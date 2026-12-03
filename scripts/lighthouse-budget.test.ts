// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BUDGETS, evaluateScores, formatSummary } from "./lighthouse-budget.mjs";

describe("Lighthouse budgets", () => {
  it("defines the mobile storefront category budgets", () => {
    expect(BUDGETS).toEqual({ performance: 90, accessibility: 95, seo: 95 });
  });

  it("rounds Lighthouse scores before evaluating them", () => {
    expect(
      evaluateScores({
        performance: { score: 0.895 },
        accessibility: { score: 0.95 },
        seo: { score: 0.946 },
      }),
    ).toEqual([
      { category: "performance", score: 90, budget: 90, passed: true },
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
      { category: "performance", score: 90, budget: 90, passed: true },
      { category: "accessibility", score: 94, budget: 95, passed: false },
      { category: "seo", score: 95, budget: 95, passed: true },
    ]);
  });

  it("fails closed when a category is missing or invalid", () => {
    expect(evaluateScores({ performance: { score: 0.9 }, seo: { score: Number.NaN } })).toEqual([
      { category: "performance", score: 90, budget: 90, passed: true },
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
