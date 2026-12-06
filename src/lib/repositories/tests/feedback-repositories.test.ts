import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FEEDBACK, FeedbackRepoError } from "@/domain/feedback";
import type { Database } from "@/lib/supabase/database.types";
import { createMockRepositories, DEMO_BUSINESS_ID } from "../mock";
import { createSupabaseRepositories } from "../supabase";

const FEEDBACK_ID = "aa111111-1111-4111-8111-111111111111";
const UNKNOWN_BUSINESS_ID = "fb000000-0000-4000-8000-999999999999";

function makeBizId(index: number): string {
  return `fb000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

describe("FeedbackRepository (#514)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("mock adapter", () => {
    it("stores normalized feedback in memory and returns pre-recorded attachment paths", async () => {
      const repos = createMockRepositories();

      const zero = await repos.feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "storefront",
        path: "  /en/menu  ",
        locale: "en",
        viewport: "   ",
        userAgent: "Mozilla/5.0 Test",
        release: "",
        message: "\n  Line one\nLine two ok  \n",
      });
      expect(zero.attachmentPaths).toEqual([]);

      const three = await repos.feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "manager",
        path: "/manage/orders",
        locale: "fr",
        theme: "dark",
        viewport: "1280x800",
        release: "1952256",
        message: "Manager screenshot feedback entry.",
        attachmentCount: 3,
      });
      expect(three.attachmentPaths).toEqual([
        `${three.feedbackId}/0.webp`,
        `${three.feedbackId}/1.webp`,
        `${three.feedbackId}/2.webp`,
      ]);

      const stored = repos.listSubmittedFeedback();
      expect(stored).toHaveLength(2);
      expect(stored[0]).toMatchObject({
        id: zero.feedbackId,
        businessId: DEMO_BUSINESS_ID,
        surface: "storefront",
        path: "/en/menu",
        locale: "en",
        theme: null,
        viewport: null,
        userAgent: "Mozilla/5.0 Test",
        release: null,
        memberUserId: null,
        message: "Line one\nLine two ok",
        attachmentPaths: [],
        status: "new",
        triageNote: null,
      });

      // Returning clones keeps internal state immutable
      stored.pop();
      expect(repos.listSubmittedFeedback()).toHaveLength(2);

      repos.reset();
      expect(repos.listSubmittedFeedback()).toEqual([]);
    });

    it("allows staff and manager scoped repositories (withRole) to submit feedback", async () => {
      const repos = createMockRepositories();
      await repos.withRole("staff").feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "manager",
        path: "/manage/orders",
        locale: "en",
        message: "Staff tester reporting an issue.",
      });
      await repos.withRole("manager").feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "manager",
        path: "/manage/products",
        locale: "fr",
        message: "Manager tester reporting an issue.",
      });
      expect(repos.listSubmittedFeedback()).toHaveLength(2);
    });

    it("rejects invalid payloads and unknown businesses with typed FeedbackRepoError", async () => {
      const repos = createMockRepositories();

      await expect(
        repos.feedback.submit({
          businessId: DEMO_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "too short",
        }),
      ).rejects.toMatchObject({ name: "FeedbackRepoError", code: "FEEDBACK_INVALID" });

      await expect(
        repos.feedback.submit({
          businessId: DEMO_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "Too many screenshots requested.",
          attachmentCount: 4,
        }),
      ).rejects.toMatchObject({ name: "FeedbackRepoError", code: "FEEDBACK_INVALID" });

      await expect(
        repos.feedback.submit({
          businessId: UNKNOWN_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "Submitted against missing business.",
        }),
      ).rejects.toMatchObject({ name: "FeedbackRepoError", code: "BUSINESS_NOT_FOUND" });

      expect(repos.listSubmittedFeedback()).toEqual([]);
    });

    it("enforces per-business hourly limit without blocking another business and resets after 1 hour", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-06T10:00:00.000Z"));

      const repos = createMockRepositories();
      const secondBizId = makeBizId(2);

      for (let i = 0; i < FEEDBACK.RATE_LIMIT_BUSINESS_MAX_PER_HOUR; i++) {
        await repos.feedback.submit({
          businessId: DEMO_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: `Feedback entry number ${i}.`,
        });
      }

      await expect(
        repos.feedback.submit({
          businessId: DEMO_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "This 31st entry should be rate limited.",
        }),
      ).rejects.toMatchObject({ name: "FeedbackRepoError", code: "RATE_LIMITED" });

      // Another business is unaffected
      await repos.business.create({
        id: secondBizId,
        slug: "second-demo-biz",
        name: "Second Demo",
      });
      const other = await repos.feedback.submit({
        businessId: secondBizId,
        surface: "storefront",
        path: "/en",
        locale: "en",
        message: "Separate tenant still allowed.",
      });
      expect(other.feedbackId).toBeDefined();

      // Switch back to the original business; after the 1-hour window passes it can submit again
      await repos.business.create({
        id: DEMO_BUSINESS_ID,
        slug: "demo-biz",
        name: "Demo Biz",
      });
      vi.advanceTimersByTime(FEEDBACK.RATE_LIMIT_WINDOW_MS + 1);
      const afterWindow = await repos.feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "storefront",
        path: "/en",
        locale: "en",
        message: "Allowed once hourly window expires.",
      });
      expect(afterWindow.feedbackId).toBeDefined();
    });

    it("enforces global hourly flood brake across businesses", async () => {
      const repos = createMockRepositories();

      // Spread 60 submissions across 3 businesses (20 each < 30 per-business cap)
      for (let bizIndex = 1; bizIndex <= 3; bizIndex++) {
        const bizId = bizIndex === 1 ? DEMO_BUSINESS_ID : makeBizId(bizIndex);
        if (bizIndex > 1) {
          await repos.business.create({
            id: bizId,
            slug: `biz-${bizIndex}`,
            name: `Biz ${bizIndex}`,
          });
        }
        for (let n = 0; n < 20; n++) {
          await repos.feedback.submit({
            businessId: bizId,
            surface: "storefront",
            path: "/en",
            locale: "en",
            message: `Global flood entry ${bizIndex}-${n}.`,
          });
        }
      }

      await expect(
        repos.feedback.submit({
          businessId: makeBizId(3),
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "61st entry hits the global cap.",
        }),
      ).rejects.toMatchObject({
        name: "FeedbackRepoError",
        code: "RATE_LIMITED",
        message: "Too many feedback submissions. Please try again later.",
      });

      // Reset restores the demo business and clears rate-limit history
      repos.reset();
      const postReset = await repos.feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "storefront",
        path: "/en",
        locale: "en",
        message: "Allowed immediately after reset.",
      });
      expect(postReset.feedbackId).toBeDefined();
    });
  });

  describe("supabase adapter", () => {
    function makeClient(rpcImpl: ReturnType<typeof vi.fn>) {
      return {
        rpc: rpcImpl,
      } as unknown as SupabaseClient<Database>;
    }

    it("calls submit_beta_feedback omitting null/blank optional args and returns parsed result", async () => {
      const rpc = vi.fn().mockResolvedValue({
        data: [{ feedback_id: FEEDBACK_ID, attachment_paths: [] }],
        error: null,
      });
      const repos = createSupabaseRepositories(makeClient(rpc), { publicOnly: true });

      const result = await repos.feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "storefront",
        path: "  /en/cart  ",
        locale: "en",
        theme: null,
        viewport: "   ",
        message: "  Minimal feedback message  ",
      });

      expect(rpc).toHaveBeenCalledWith("submit_beta_feedback", {
        p_business_id: DEMO_BUSINESS_ID,
        p_surface: "storefront",
        p_path: "/en/cart",
        p_locale: "en",
        p_message: "Minimal feedback message",
        p_attachment_count: 0,
      });
      expect(result).toEqual({ feedbackId: FEEDBACK_ID, attachmentPaths: [] });
    });

    it("forwards non-null optional metadata and returns generated attachment paths", async () => {
      const expectedPaths = [`${FEEDBACK_ID}/0.webp`, `${FEEDBACK_ID}/1.webp`];
      const rpc = vi.fn().mockResolvedValue({
        data: [{ feedback_id: FEEDBACK_ID, attachment_paths: expectedPaths }],
        error: null,
      });
      const repos = createSupabaseRepositories(makeClient(rpc));

      const result = await repos.feedback.submit({
        businessId: DEMO_BUSINESS_ID,
        surface: "manager",
        path: "/manage/dashboard",
        locale: "fr",
        theme: "system",
        viewport: "390x844",
        userAgent: "Safari/18",
        release: "1952256",
        message: "Chart legend wraps awkwardly.",
        attachmentCount: 2,
      });

      expect(rpc).toHaveBeenCalledWith("submit_beta_feedback", {
        p_business_id: DEMO_BUSINESS_ID,
        p_surface: "manager",
        p_path: "/manage/dashboard",
        p_locale: "fr",
        p_theme: "system",
        p_viewport: "390x844",
        p_user_agent: "Safari/18",
        p_release: "1952256",
        p_message: "Chart legend wraps awkwardly.",
        p_attachment_count: 2,
      });
      expect(result).toEqual({ feedbackId: FEEDBACK_ID, attachmentPaths: expectedPaths });
    });

    it("validates input before invoking the RPC", async () => {
      const rpc = vi.fn();
      const repos = createSupabaseRepositories(makeClient(rpc));

      await expect(
        repos.feedback.submit({
          businessId: DEMO_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "short",
        }),
      ).rejects.toMatchObject({ name: "FeedbackRepoError", code: "FEEDBACK_INVALID" });

      expect(rpc).not.toHaveBeenCalled();
    });

    it.each([
      {
        dbError: { code: "P0006", message: "RATE_LIMITED: too many feedback submissions" },
        expectedCode: "RATE_LIMITED",
      },
      {
        dbError: { message: "RATE_LIMITED: cap hit" },
        expectedCode: "RATE_LIMITED",
      },
      {
        dbError: {
          code: "42501",
          message: "FEEDBACK_FORBIDDEN: manager feedback requires business membership",
        },
        expectedCode: "FORBIDDEN",
      },
      {
        dbError: { code: "P0002", message: "FEEDBACK_BUSINESS_NOT_FOUND: unknown business" },
        expectedCode: "BUSINESS_NOT_FOUND",
      },
      {
        dbError: { code: "22023", message: "FEEDBACK_INVALID: invalid message" },
        expectedCode: "FEEDBACK_INVALID",
      },
      {
        dbError: { code: "23514", message: "new row violates check constraint" },
        expectedCode: "FEEDBACK_INVALID",
      },
    ])(
      "maps DB error $dbError.code / $expectedCode to typed FeedbackRepoError without leaking raw text",
      async ({ dbError, expectedCode }) => {
        const rpc = vi.fn().mockResolvedValue({ data: null, error: dbError });
        const repos = createSupabaseRepositories(makeClient(rpc));

        const err = await repos.feedback
          .submit({
            businessId: DEMO_BUSINESS_ID,
            surface: "storefront",
            path: "/en",
            locale: "en",
            message: "Valid feedback text for error mapping.",
          })
          .catch((caught: unknown) => caught);

        expect(err).toBeInstanceOf(FeedbackRepoError);
        expect((err as FeedbackRepoError).code).toBe(expectedCode);
        expect((err as FeedbackRepoError).message).not.toContain("check constraint");
        expect((err as FeedbackRepoError).message).not.toContain("FEEDBACK_");
      },
    );

    it("maps unexpected DB errors to INTERNAL_ERROR without logging raw free text", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { code: "08006", message: "connection failure containing secret-user-text" },
      });
      const repos = createSupabaseRepositories(makeClient(rpc));

      const err = await repos.feedback
        .submit({
          businessId: DEMO_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "Valid feedback text for error mapping.",
        })
        .catch((caught: unknown) => caught);

      expect(err).toBeInstanceOf(FeedbackRepoError);
      expect((err as FeedbackRepoError).code).toBe("INTERNAL_ERROR");
      expect((err as FeedbackRepoError).message).not.toContain("secret-user-text");
      expect(consoleError).toHaveBeenCalledWith("submit_beta_feedback failed", {
        sqlState: "08006",
        reason: "UNKNOWN",
      });
    });

    it("throws INTERNAL_ERROR when the RPC returns no row", async () => {
      const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
      const repos = createSupabaseRepositories(makeClient(rpc));

      await expect(
        repos.feedback.submit({
          businessId: DEMO_BUSINESS_ID,
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "Valid feedback text expecting a row.",
        }),
      ).rejects.toMatchObject({ name: "FeedbackRepoError", code: "INTERNAL_ERROR" });
    });
  });
});
