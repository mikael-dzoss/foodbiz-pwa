import { describe, expect, it } from "vitest";
import { MEMBER_ACTION_REASONS } from "@/domain/business";
import { enDictionary, frDictionary } from "@/domain/i18n";
import { INVITATION_ACTION_REASONS } from "@/domain/invitations";
import { ACTION_CODES } from "../types";
import { actionErrorMessage } from "../error-message";

describe("actionErrorMessage", () => {
  it.each(ACTION_CODES)("maps %s to localized copy in English and French", (code) => {
    expect(actionErrorMessage({ code })).toBe(enDictionary.common.actionErrors[code]);
    expect(actionErrorMessage({ code }, "fr")).toBe(frDictionary.common.actionErrors[code]);
    expect(actionErrorMessage({ code }, "fr")).not.toBe(actionErrorMessage({ code }));
  });

  it("prefers copy for a known reason over the code message", () => {
    expect(actionErrorMessage({ code: "CONFLICT", reason: "STOCK_ERROR" })).toBe(
      enDictionary.common.actionReasons.STOCK_ERROR,
    );
    expect(actionErrorMessage({ code: "CONFLICT", reason: "ORDER_STATE_CONFLICT" }, "fr")).toBe(
      frDictionary.common.actionReasons.ORDER_STATE_CONFLICT,
    );
    expect(actionErrorMessage({ code: "FORBIDDEN", reason: "MANAGER_REQUIRED" })).toBe(
      enDictionary.common.actionReasons.MANAGER_REQUIRED,
    );
    expect(actionErrorMessage({ code: "FORBIDDEN", reason: "MANAGER_REQUIRED" }, "fr")).toBe(
      frDictionary.common.actionReasons.MANAGER_REQUIRED,
    );
  });

  it("falls back to the code message for an unknown reason", () => {
    expect(actionErrorMessage({ code: "CONFLICT", reason: "SOMETHING_NEW" })).toBe(
      enDictionary.common.actionErrors.CONFLICT,
    );
  });

  it.each([
    ...new Set([
      ...Object.values(INVITATION_ACTION_REASONS),
      ...Object.values(MEMBER_ACTION_REASONS),
    ]),
  ])("maps team reason %s to non-empty EN and FR copy", (reason) => {
    const enText = actionErrorMessage({ code: "INTERNAL", reason }, "en");
    const frText = actionErrorMessage({ code: "INTERNAL", reason }, "fr");
    expect(enText).toBe(enDictionary.common.actionReasons[reason]);
    expect(frText).toBe(frDictionary.common.actionReasons[reason]);
    expect(enText.length).toBeGreaterThan(0);
    expect(frText.length).toBeGreaterThan(0);
    expect(frText).not.toBe(enText);
  });
});
