import type { ReactElement } from "react";
import { act, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/theme";
import { ToastProvider } from "@/components/ui";
import { enDictionary, frDictionary } from "@/domain/i18n";
import { DEMO_BUSINESS_ID } from "@/lib/repositories/mock/fixtures";
import { FeedbackSheet } from "../components/feedback-sheet";
import {
  createFeedbackDraftStore,
  type FeedbackAttachmentStore,
  type FeedbackTextStorage,
  type StoredDraftAttachment,
} from "../draft-store";
import * as imageDownscale from "../image-downscale";

let mockPathname = "/en/cart";
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

function renderWithProviders(ui: ReactElement) {
  return rtlRender(
    <ThemeProvider>
      <ToastProvider>{ui}</ToastProvider>
    </ThemeProvider>,
  );
}

function makeDraftStore(initialMessage = "", initialAttachments: StoredDraftAttachment[] = []) {
  const textMap = new Map<string, string>();
  const blobMap = new Map<string, StoredDraftAttachment[]>();

  const textStorage: FeedbackTextStorage = {
    getItem: (key) => textMap.get(key) ?? null,
    setItem: (key, value) => {
      textMap.set(key, value);
    },
    removeItem: (key) => {
      textMap.delete(key);
    },
  };
  const attachmentStore: FeedbackAttachmentStore = {
    async get(scopeKey) {
      return [...(blobMap.get(scopeKey) ?? [])];
    },
    async set(scopeKey, items) {
      blobMap.set(scopeKey, [...items]);
    },
    async delete(scopeKey) {
      blobMap.delete(scopeKey);
    },
  };

  const store = createFeedbackDraftStore({ textStorage, attachmentStore });
  if (initialMessage) {
    store.saveMessage("storefront", DEMO_BUSINESS_ID, initialMessage);
  }
  if (initialAttachments.length > 0) {
    void store.saveAttachments("storefront", DEMO_BUSINESS_ID, initialAttachments);
  }
  return { store, textMap, blobMap };
}

describe("FeedbackSheet (#515)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = "/en/cart";
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders 75dvh sheet with labelled textarea, privacy note, live character count and EN/FR copy", async () => {
    const { store } = makeDraftStore();
    const { rerender } = renderWithProviders(
      <FeedbackSheet
        open
        onOpenChange={vi.fn()}
        businessId={DEMO_BUSINESS_ID}
        surface="storefront"
        locale="en"
        draftStore={store}
      />,
    );

    const sheet = await screen.findByTestId("feedback-sheet");
    expect(sheet.className).toContain("h-feedback-sheet");
    expect(sheet.className).toContain("max-h-feedback-sheet");
    // tailwind-merge must drop SheetContent's own max-h-[90vh] so the sheet is exactly 75dvh.
    expect(sheet.className).not.toContain("max-h-[90vh]");

    const fileInput = screen.getByTestId("feedback-file-input");
    expect(fileInput.getAttribute("tabindex")).toBe("-1");
    expect(fileInput.getAttribute("aria-hidden")).toBe("true");
    expect(
      screen.getByTestId("feedback-attach-button").getAttribute("aria-describedby"),
    ).toBeTruthy();

    const textarea = screen.getByTestId("feedback-textarea");
    expect(textarea.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(enDictionary.feedback.privacyNote)).toBeDefined();
    expect(screen.getByTestId("feedback-character-count").textContent).toBe("0 / 4000");

    fireEvent.change(textarea, { target: { value: "Hello beta" } });
    expect(screen.getByTestId("feedback-character-count").textContent).toBe("10 / 4000");

    rerender(
      <ThemeProvider>
        <ToastProvider>
          <FeedbackSheet
            open
            onOpenChange={vi.fn()}
            businessId={DEMO_BUSINESS_ID}
            surface="storefront"
            locale="fr"
            draftStore={store}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(screen.getByText(frDictionary.feedback.sheetTitle)).toBeDefined();
    expect(screen.getByText(frDictionary.feedback.privacyNote)).toBeDefined();
    expect(screen.getByTestId("feedback-cancel").textContent).toBe(frDictionary.feedback.cancel);
    expect(screen.getByTestId("feedback-submit").textContent).toBe(frDictionary.feedback.submit);
  });

  it("validates with shared zod rules, announces accessible inline errors and keeps draft", async () => {
    const { store } = makeDraftStore();
    const onSubmitAction = vi.fn();

    renderWithProviders(
      <FeedbackSheet
        open
        onOpenChange={vi.fn()}
        businessId={DEMO_BUSINESS_ID}
        surface="storefront"
        locale="en"
        draftStore={store}
        onSubmitAction={onSubmitAction}
      />,
    );

    const textarea = await screen.findByTestId("feedback-textarea");
    fireEvent.change(textarea, { target: { value: "too short" } });
    fireEvent.click(screen.getByTestId("feedback-submit"));

    const errorEl = await screen.findByRole("alert");
    expect(errorEl.textContent).toContain("10");
    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(textarea.getAttribute("aria-describedby")).toContain(errorEl.id);
    expect(onSubmitAction).not.toHaveBeenCalled();

    // Error clears as soon as input becomes valid
    fireEvent.change(textarea, { target: { value: "Valid feedback message length." } });
    expect(screen.queryByRole("alert")).toBeNull();

    // Blur with too-short message validates and shows error; over-4000 and null-byte messages validate too
    fireEvent.change(textarea, { target: { value: "abc" } });
    fireEvent.blur(textarea);
    expect((await screen.findByRole("alert")).textContent).toContain("10");

    fireEvent.change(textarea, { target: { value: "x".repeat(4001) } });
    fireEvent.blur(textarea);
    expect((await screen.findByRole("alert")).textContent).toContain("4000");

    fireEvent.change(textarea, { target: { value: "has\u0000nullbyte" } });
    fireEvent.blur(textarea);
    expect((await screen.findByRole("alert")).textContent).toBe(
      enDictionary.feedback.validationMessageInvalid,
    );
  });

  it("keeps draft when cancelled and restores message + attachments when reopened", async () => {
    const webpBlob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });
    const { store } = makeDraftStore("", [{ id: "shot-1", name: "shot-1.webp", blob: webpBlob }]);
    const onOpenChange = vi.fn();

    const { rerender } = renderWithProviders(
      <FeedbackSheet
        open
        onOpenChange={onOpenChange}
        businessId={DEMO_BUSINESS_ID}
        surface="storefront"
        locale="en"
        draftStore={store}
      />,
    );

    const textarea = (await screen.findByTestId("feedback-textarea")) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Persisted draft message." } });
    await screen.findByTestId("feedback-attachment-0");

    fireEvent.click(screen.getByTestId("feedback-cancel"));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Simulate closing and reopening (fresh mount inside Portal)
    rerender(
      <ThemeProvider>
        <ToastProvider>
          <FeedbackSheet
            open={false}
            onOpenChange={onOpenChange}
            businessId={DEMO_BUSINESS_ID}
            surface="storefront"
            locale="en"
            draftStore={store}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    rerender(
      <ThemeProvider>
        <ToastProvider>
          <FeedbackSheet
            open
            onOpenChange={onOpenChange}
            businessId={DEMO_BUSINESS_ID}
            surface="storefront"
            locale="en"
            draftStore={store}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    const reopenedTextarea = (await screen.findByTestId(
      "feedback-textarea",
    )) as HTMLTextAreaElement;
    expect(reopenedTextarea.value).toBe("Persisted draft message.");
    await screen.findByTestId("feedback-attachment-0");
  });

  it("attaches downscaled WebP images up to 3, supports removal, and reports image errors accessibly", async () => {
    const createObjectURL = vi.fn(() => "blob:preview-url");
    const revokeObjectURL = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    try {
      const { store } = makeDraftStore();
      vi.spyOn(imageDownscale, "downscaleFeedbackImage").mockImplementation(async (file) => {
        if (file.type === "image/gif") {
          return { ok: false, code: "UNSUPPORTED_TYPE" };
        }
        if (file.name === "huge.png") {
          return { ok: false, code: "TOO_LARGE" };
        }
        if (file.name === "corrupt.png") {
          return { ok: false, code: "PROCESSING_FAILED" };
        }
        return {
          ok: true,
          blob: new Blob([new Uint8Array([82, 73, 70, 70])], { type: "image/webp" }),
          name: `${file.name}.webp`,
          width: 800,
          height: 600,
        };
      });

      renderWithProviders(
        <FeedbackSheet
          open
          onOpenChange={vi.fn()}
          businessId={DEMO_BUSINESS_ID}
          surface="storefront"
          locale="en"
          draftStore={store}
        />,
      );

      const fileInput = (await screen.findByTestId("feedback-file-input")) as HTMLInputElement;
      const inputClickSpy = vi.spyOn(fileInput, "click");
      fireEvent.click(screen.getByTestId("feedback-attach-button"));
      expect(inputClickSpy).toHaveBeenCalledTimes(1);

      // Invalid file type
      const badFile = new File(["gif"], "bad.gif", { type: "image/gif" });
      fireEvent.change(fileInput, { target: { files: [badFile] } });
      expect(await screen.findByTestId("feedback-attachment-error")).toHaveProperty(
        "textContent",
        expect.stringContaining(enDictionary.feedback.validationImageType),
      );

      // Oversized post-compression image
      const hugeFile = new File(["big"], "huge.png", { type: "image/png" });
      fireEvent.change(fileInput, { target: { files: [hugeFile] } });
      expect(await screen.findByTestId("feedback-attachment-error")).toHaveProperty(
        "textContent",
        expect.stringContaining(enDictionary.feedback.validationImageTooLarge),
      );

      // Corrupt image decode failure
      const corruptFile = new File(["bad"], "corrupt.png", { type: "image/png" });
      fireEvent.change(fileInput, { target: { files: [corruptFile] } });
      expect(await screen.findByTestId("feedback-attachment-error")).toHaveProperty(
        "textContent",
        expect.stringContaining(enDictionary.feedback.validationImageFailed),
      );

      // Attach 4 files at once -> caps at 3 and displays max notice
      const files = [
        new File(["1"], "one.png", { type: "image/png" }),
        new File(["2"], "two.jpg", { type: "image/jpeg" }),
        new File(["3"], "three.webp", { type: "image/webp" }),
        new File(["4"], "four.png", { type: "image/png" }),
      ];
      fireEvent.change(fileInput, { target: { files } });

      await screen.findByTestId("feedback-attachment-2");
      expect(screen.queryByTestId("feedback-attachment-3")).toBeNull();
      expect(screen.getByTestId("feedback-attachment-error").textContent).toContain("3");
      expect((screen.getByTestId("feedback-attach-button") as HTMLButtonElement).disabled).toBe(
        true,
      );

      // Selecting another file while already at max (3) reports limit error
      fireEvent.change(fileInput, {
        target: { files: [new File(["5"], "five.png", { type: "image/png" })] },
      });
      expect(await screen.findByTestId("feedback-attachment-error")).toHaveProperty(
        "textContent",
        expect.stringContaining("3"),
      );

      // Remove one attachment (revokes preview URL)
      fireEvent.click(screen.getByTestId("feedback-remove-attachment-1"));
      await waitFor(() => expect(screen.queryByTestId("feedback-attachment-2")).toBeNull());
      expect(revokeObjectURL).toHaveBeenCalled();
      expect((screen.getByTestId("feedback-attach-button") as HTMLButtonElement).disabled).toBe(
        false,
      );
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("shows pending state while submitting, clears draft + closes + toasts on success, and keeps draft on error", async () => {
    const { store } = makeDraftStore("Initial draft message for submit.");
    const onOpenChange = vi.fn();

    let resolveSubmit!: (
      value: Awaited<
        ReturnType<NonNullable<Parameters<typeof FeedbackSheet>[0]["onSubmitAction"]>>
      >,
    ) => void;
    const onSubmitAction = vi.fn(
      () =>
        new Promise<
          Awaited<ReturnType<NonNullable<Parameters<typeof FeedbackSheet>[0]["onSubmitAction"]>>>
        >((resolve) => {
          resolveSubmit = resolve;
        }),
    );

    renderWithProviders(
      <FeedbackSheet
        open
        onOpenChange={onOpenChange}
        businessId={DEMO_BUSINESS_ID}
        surface="storefront"
        locale="en"
        draftStore={store}
        onSubmitAction={onSubmitAction}
      />,
    );

    const submitBtn = (await screen.findByTestId("feedback-submit")) as HTMLButtonElement;
    const cancelBtn = screen.getByTestId("feedback-cancel") as HTMLButtonElement;

    // First attempt returns RATE_LIMITED error -> keeps draft and stays open
    fireEvent.click(submitBtn);
    expect(submitBtn.disabled).toBe(true);
    expect(cancelBtn.disabled).toBe(true);

    await act(async () => {
      resolveSubmit({ ok: false, code: "RATE_LIMITED", message: "Too many" });
    });

    const errAlert = await screen.findByTestId("feedback-submit-error");
    expect(errAlert.textContent).toContain(enDictionary.feedback.errors.RATE_LIMITED);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(store.loadMessage("storefront", DEMO_BUSINESS_ID)).toBe(
      "Initial draft message for submit.",
    );

    // Second attempt succeeds with partial upload note -> clears draft, closes sheet, shows toast
    fireEvent.click(submitBtn);
    await act(async () => {
      resolveSubmit({
        ok: true,
        data: {
          feedbackId: "aa111111-1111-4111-8111-111111111111",
          attachmentPaths: [],
          failedAttachmentCount: 1,
        },
      });
    });

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(store.loadMessage("storefront", DEMO_BUSINESS_ID)).toBe("");
    const toast = await screen.findByTestId("toast-item");
    expect(toast.textContent).toContain("1 screenshot(s) could not be uploaded");
  });

  it("shows standard success toast when all uploads succeed and handles validation/network errors cleanly", async () => {
    const webpBlob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });
    const { store } = makeDraftStore();
    store.saveMessage("manager", DEMO_BUSINESS_ID, "Another valid feedback message.");
    await store.saveAttachments("manager", DEMO_BUSINESS_ID, [
      { id: "shot-mgr", name: "shot-mgr.webp", blob: webpBlob },
    ]);
    const onOpenChange = vi.fn();
    const onSubmitAction = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        code: "VALIDATION",
        message: "Invalid",
        fieldErrors: { message: ["Invalid feedback"] },
      })
      .mockRejectedValueOnce(new Error("Network dropped"))
      .mockResolvedValueOnce({
        ok: true,
        data: {
          feedbackId: "cc333333-3333-4333-8333-333333333333",
          attachmentPaths: ["biz/cc333333/0.webp"],
          failedAttachmentCount: 0,
        },
      });

    renderWithProviders(
      <FeedbackSheet
        open
        onOpenChange={onOpenChange}
        businessId={DEMO_BUSINESS_ID}
        surface="manager"
        locale="en"
        draftStore={store}
        onSubmitAction={onSubmitAction}
      />,
    );

    await screen.findByTestId("feedback-attachment-0");
    const submitBtn = await screen.findByTestId("feedback-submit");

    // 1. Server field error on message keeps draft
    fireEvent.click(submitBtn);
    const errAlert = await screen.findByTestId("feedback-submit-error");
    expect(errAlert.textContent).toContain(enDictionary.feedback.errors.VALIDATION);
    expect((await screen.findByTestId("feedback-message-field-error")).textContent).toContain(
      enDictionary.feedback.errors.VALIDATION,
    );

    // 2. Thrown rejection keeps draft and announces internal error
    fireEvent.click(submitBtn);
    await waitFor(() =>
      expect(screen.getByTestId("feedback-submit-error").textContent).toContain(
        enDictionary.feedback.errors.INTERNAL,
      ),
    );
    expect(store.loadMessage("manager", DEMO_BUSINESS_ID)).toBe("Another valid feedback message.");

    // 3. Clean upload succeeds, clears draft, closes sheet and shows success toast
    fireEvent.click(submitBtn);
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSubmitAction).toHaveBeenCalledTimes(3);
    const submittedFormData = onSubmitAction.mock.calls[2]?.[0] as FormData;
    expect(submittedFormData.getAll("attachments")).toHaveLength(1);
    expect(store.loadMessage("manager", DEMO_BUSINESS_ID)).toBe("");
    const toast = await screen.findByTestId("toast-item");
    expect(toast.textContent).toContain(enDictionary.feedback.submitSuccessToast);
  });
});
