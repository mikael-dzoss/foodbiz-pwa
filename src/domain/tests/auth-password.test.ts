import { describe, expect, it } from "vitest";
import {
  INITIAL_PASSWORD_ACTION_STATE,
  MANAGER_PASSWORD_MAX_LENGTH,
  MANAGER_PASSWORD_MIN_LENGTH,
  MOCK_PASSWORD_RESET_CODE,
  PASSWORD_CODE_LENGTH,
  inviteCreatePasswordSchema,
  inviteVerifyCodeSchema,
  managerEmailSchema,
  managerPasswordSchema,
  passwordCodeSchema,
  passwordRuleChecks,
  requestPasswordCodeSchema,
  resetPasswordWithCodeSchema,
  signInWithPasswordSchema,
} from "../auth";

describe("domain: auth-password", () => {
  it("exports expected policy constants and initial state", () => {
    expect(MANAGER_PASSWORD_MIN_LENGTH).toBe(12);
    expect(MANAGER_PASSWORD_MAX_LENGTH).toBe(72);
    expect(PASSWORD_CODE_LENGTH).toBe(6);
    expect(MOCK_PASSWORD_RESET_CODE).toBe("000000");
    expect(INITIAL_PASSWORD_ACTION_STATE).toEqual({ status: "idle" });
  });

  describe("passwordRuleChecks", () => {
    it("returns all false for an empty string", () => {
      expect(passwordRuleChecks("")).toEqual({
        length: false,
        lower: false,
        upper: false,
        digit: false,
        symbol: false,
      });
    });

    it("returns all true for a compliant 12-char password and 72-char password", () => {
      expect(passwordRuleChecks("Abcdefgh123!")).toEqual({
        length: true,
        lower: true,
        upper: true,
        digit: true,
        symbol: true,
      });
      expect(passwordRuleChecks(`Ab1!${"a".repeat(68)}`)).toEqual({
        length: true,
        lower: true,
        upper: true,
        digit: true,
        symbol: true,
      });
    });

    it("flags length false for 11 chars and 73 chars", () => {
      expect(passwordRuleChecks("Abcdefg123!").length).toBe(false);
      expect(passwordRuleChecks(`Ab1!${"a".repeat(69)}`).length).toBe(false);
    });

    it("checks each character class independently", () => {
      expect(passwordRuleChecks("ABCDEFGHIJ1!")).toMatchObject({ lower: false, upper: true });
      expect(passwordRuleChecks("abcdefghij1!")).toMatchObject({ lower: true, upper: false });
      expect(passwordRuleChecks("Abcdefghijk!")).toMatchObject({ digit: false, symbol: true });
      expect(passwordRuleChecks("Abcdefghij12")).toMatchObject({ digit: true, symbol: false });
    });

    it("does not count whitespace or non-ASCII characters as ASCII symbols", () => {
      expect(passwordRuleChecks("Abcdefghij1 ").symbol).toBe(false);
      expect(passwordRuleChecks("Abcdefghij1€").symbol).toBe(false);
    });

    it("recognizes every Supabase GoTrue ASCII symbol character", () => {
      const symbols = "!@#$%^&*()_+-=[]{};':\"\\|,.<>/?`~";
      expect(symbols).toHaveLength(32);
      for (const ch of symbols) {
        expect(passwordRuleChecks(`Abcdefghij1${ch}`).symbol, `symbol ${ch}`).toBe(true);
      }
    });
  });

  describe("managerPasswordSchema", () => {
    it("accepts valid passwords without trimming spaces", () => {
      const pw = " Abcdefg123! ";
      const result = managerPasswordSchema.safeParse(pw);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBe(pw);
      }
    });

    it("accepts boundary lengths 12 and 72", () => {
      expect(managerPasswordSchema.safeParse("Abcdefgh123!").success).toBe(true);
      expect(managerPasswordSchema.safeParse(`Ab1!${"x".repeat(68)}`).success).toBe(true);
    });

    it("rejects passwords shorter than 12 or longer than 72 characters", () => {
      const tooShort = managerPasswordSchema.safeParse("Abcdefg123!");
      expect(tooShort.success).toBe(false);
      if (!tooShort.success) {
        expect(tooShort.error.issues.map((i) => i.message)).toContain("password_too_short");
      }

      const tooLong = managerPasswordSchema.safeParse(`Ab1!${"x".repeat(69)}`);
      expect(tooLong.success).toBe(false);
      if (!tooLong.success) {
        expect(tooLong.error.issues.map((i) => i.message)).toContain("password_too_long");
      }
    });

    it("rejects passwords missing lowercase, uppercase, digit, or symbol", () => {
      expect(managerPasswordSchema.safeParse("ABCDEFGHIJ1!").success).toBe(false);
      expect(managerPasswordSchema.safeParse("abcdefghij1!").success).toBe(false);
      expect(managerPasswordSchema.safeParse("Abcdefghijk!").success).toBe(false);
      expect(managerPasswordSchema.safeParse("Abcdefghij12").success).toBe(false);
      expect(managerPasswordSchema.safeParse("Abcdefghij1 ").success).toBe(false);
    });
  });

  describe("managerEmailSchema", () => {
    it("trims and lowercases valid emails", () => {
      const result = managerEmailSchema.safeParse("  Marie.Dupont@Example.COM  ");
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBe("marie.dupont@example.com");
      }
    });

    it("rejects blank, malformed, and overly long emails", () => {
      expect(managerEmailSchema.safeParse("").success).toBe(false);
      expect(managerEmailSchema.safeParse("   ").success).toBe(false);
      expect(managerEmailSchema.safeParse("not-an-email").success).toBe(false);
      expect(managerEmailSchema.safeParse("a@b").success).toBe(false);
      expect(managerEmailSchema.safeParse(`${"a".repeat(245)}@example.com`).success).toBe(false);
    });
  });

  describe("passwordCodeSchema", () => {
    it("accepts strictly 6 ASCII digits including leading zeros", () => {
      expect(passwordCodeSchema.safeParse("000000").success).toBe(true);
      expect(passwordCodeSchema.safeParse("042918").success).toBe(true);
      expect(passwordCodeSchema.safeParse("999999").success).toBe(true);
    });

    it("rejects wrong lengths, whitespace, and non-digits", () => {
      expect(passwordCodeSchema.safeParse("").success).toBe(false);
      expect(passwordCodeSchema.safeParse("12345").success).toBe(false);
      expect(passwordCodeSchema.safeParse("1234567").success).toBe(false);
      expect(passwordCodeSchema.safeParse("12345a").success).toBe(false);
      expect(passwordCodeSchema.safeParse(" 123456").success).toBe(false);
      expect(passwordCodeSchema.safeParse("123 456").success).toBe(false);
    });
  });

  describe("action input schemas", () => {
    it("parses signInWithPasswordSchema and normalizes email", () => {
      const result = signInWithPasswordSchema.safeParse({
        email: " Admin@FoodBiz.fr ",
        password: "any-non-empty-password",
        next: "/manage/orders",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe("admin@foodbiz.fr");
      }
      expect(
        signInWithPasswordSchema.safeParse({ email: "a@example.com", password: "" }).success,
      ).toBe(false);
      expect(
        signInWithPasswordSchema.safeParse({
          email: "a@example.com",
          password: "x".repeat(73),
        }).success,
      ).toBe(false);
    });

    it("parses requestPasswordCodeSchema", () => {
      const result = requestPasswordCodeSchema.safeParse({ email: " USER@EXAMPLE.COM " });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe("user@example.com");
      }
    });

    it("rejects resetPasswordWithCodeSchema when confirm does not match password", () => {
      const result = resetPasswordWithCodeSchema.safeParse({
        email: "manager@example.com",
        code: "123456",
        password: "StrongPass123!",
        confirm: "DifferentPass123!",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: ["confirm"], message: "password_mismatch" }),
          ]),
        );
      }
    });

    it("parses inviteCreatePasswordSchema with manager password policy and confirm match", () => {
      expect(
        inviteCreatePasswordSchema.safeParse({
          password: "StrongPass123!",
          confirm: "StrongPass123!",
        }).success,
      ).toBe(true);

      const weak = inviteCreatePasswordSchema.safeParse({
        password: "short",
        confirm: "short",
      });
      expect(weak.success).toBe(false);

      const mismatch = inviteCreatePasswordSchema.safeParse({
        password: "StrongPass123!",
        confirm: "OtherPass123!",
      });
      expect(mismatch.success).toBe(false);
      if (!mismatch.success) {
        expect(mismatch.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: ["confirm"], message: "password_mismatch" }),
          ]),
        );
      }
    });

    it("parses inviteVerifyCodeSchema strictly as 6 digits", () => {
      expect(inviteVerifyCodeSchema.parse({ code: "042918" })).toEqual({ code: "042918" });
      expect(inviteVerifyCodeSchema.safeParse({ code: "12345" }).success).toBe(false);
      expect(inviteVerifyCodeSchema.safeParse({ code: "abcdef" }).success).toBe(false);
    });
  });
});
