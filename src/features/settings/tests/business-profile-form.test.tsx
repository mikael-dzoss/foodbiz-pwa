import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { BusinessProfileForm } from "../components/business-profile-form";
import { ManagerLocaleProvider } from "@/components/i18n";
import { getDictionary, DEFAULT_LOCALE } from "@/domain/i18n";
import { demoBusiness } from "@/lib/repositories/mock/fixtures";
import type { Business } from "@/domain/business";
import * as actions from "../actions";

const mockBusiness: Business = { ...demoBusiness };

const dict = getDictionary(DEFAULT_LOCALE).settings;

const mockCompressImage = vi.hoisted(() => vi.fn());
vi.mock("@/features/products/utils/image-compression", () => ({
  compressImageFile: mockCompressImage,
}));

const mockShowToast = vi.fn();
const mockShowError = vi.fn();
vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return { ...actual, useToast: () => ({ showToast: mockShowToast, showError: mockShowError }) };
});

vi.mock("../actions", () => ({
  updateBusinessProfileAction: vi.fn(async () => ({
    ok: true,
    data: mockBusiness,
  })),
}));

const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

describe("BusinessProfileForm component", () => {
  it("renders, submits and discards social links", async () => {
    const business = { ...mockBusiness, instagramUrl: "https://instagram.com/original" };
    render(<BusinessProfileForm business={business} dict={dict} />);
    for (const [field, label] of [
      ["instagramUrl", dict.business.instagramLabel],
      ["facebookUrl", dict.business.facebookLabel],
      ["tiktokUrl", dict.business.tiktokLabel],
    ]) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect(input.type).toBe("url");
      fireEvent.change(input, { target: { value: `https://example.com/${field}` } });
    }
    fireEvent.click(screen.getByTestId("button-discard"));
    expect((screen.getByLabelText(dict.business.instagramLabel) as HTMLInputElement).value).toBe(
      business.instagramUrl,
    );
    expect((screen.getByLabelText(dict.business.tiktokLabel) as HTMLInputElement).value).toBe("");
    for (const [field, label] of [
      ["instagramUrl", dict.business.instagramLabel],
      ["facebookUrl", dict.business.facebookLabel],
      ["tiktokUrl", dict.business.tiktokLabel],
    ]) {
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: `https://example.com/${field}` },
      });
    }
    fireEvent.click(screen.getByTestId("button-save-profile"));
    await waitFor(() =>
      expect(actions.updateBusinessProfileAction).toHaveBeenCalledWith(
        expect.objectContaining({
          instagramUrl: "https://example.com/instagramUrl",
          facebookUrl: "https://example.com/facebookUrl",
          tiktokUrl: "https://example.com/tiktokUrl",
        }),
      ),
    );
  });
  it("announces social URL validation errors", async () => {
    vi.mocked(actions.updateBusinessProfileAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Invalid URL",
      fieldErrors: { instagramUrl: ["HTTPS required"] },
    });
    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);
    fireEvent.click(screen.getByTestId("button-save-profile"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("HTTPS required"));
  });
  it("renders form fields pre-populated with business values", () => {
    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    expect(screen.getByRole("heading", { name: dict.business.title, level: 1 })).toBeDefined();
    expect((screen.getByTestId("input-business-name") as HTMLInputElement).value).toBe(
      demoBusiness.name,
    );
    expect((screen.getByTestId("input-business-slug") as HTMLInputElement).value).toBe(
      demoBusiness.slug,
    );
    expect((screen.getByTestId("input-business-description") as HTMLTextAreaElement).value).toBe(
      demoBusiness.description,
    );
    expect((screen.getByTestId("input-business-phone") as HTMLInputElement).value).toBe(
      demoBusiness.phone,
    );
    expect((screen.getByTestId("input-business-email") as HTMLInputElement).value).toBe(
      demoBusiness.email,
    );
    expect((screen.getByTestId("input-business-whatsapp") as HTMLInputElement).value).toBe(
      demoBusiness.whatsappNumber,
    );
    expect((screen.getByTestId("input-business-address") as HTMLTextAreaElement).value).toBe(
      demoBusiness.address,
    );

    expect(screen.getByTestId("business-logo-field")).toBeDefined();
    expect(screen.getByTestId("business-banner-field")).toBeDefined();
    expect(screen.getByTestId("soon-cover-image")).toBeDefined();
    expect(screen.getByTestId("soon-brand-color")).toBeDefined();
  });

  it("handles input modifications and discards changes", () => {
    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    const nameInput = screen.getByTestId("input-business-name") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Modified Shop Name" } });
    expect(nameInput.value).toBe("Modified Shop Name");

    const discardBtn = screen.getByTestId("button-discard");
    fireEvent.click(discardBtn);

    expect(nameInput.value).toBe(demoBusiness.name);
    expect(mockShowToast).toHaveBeenCalledWith("Changes discarded");
  });

  it("discards a selected logo without submitting it", async () => {
    const candidate = "data:image/png;base64,Q0FORElEQVRF";
    mockCompressImage.mockResolvedValueOnce({ dataUrl: candidate });
    render(<BusinessProfileForm business={{ ...mockBusiness, logoUrl: null }} dict={dict} />);

    fireEvent.change(screen.getByTestId("input-business-logo"), {
      target: { files: [new File([new Uint8Array([1])], "logo.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(screen.getByTestId("business-logo-preview")).toBeDefined());

    fireEvent.click(screen.getByTestId("button-discard"));

    expect(screen.queryByTestId("business-logo-preview")).toBeNull();
    expect(actions.updateBusinessProfileAction).not.toHaveBeenCalled();
  });

  it("clears a logo processing error when the form is discarded", async () => {
    mockCompressImage.mockRejectedValueOnce(new Error("decode"));
    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    fireEvent.change(screen.getByTestId("input-business-logo"), {
      target: { files: [new File([new Uint8Array([1])], "logo.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(screen.getByTestId("business-logo-error").textContent).not.toBe(""));

    fireEvent.click(screen.getByTestId("button-discard"));

    expect(screen.getByTestId("business-logo-error").textContent).toBe("");
  });

  it("disables save and discard while a logo is being prepared", async () => {
    let finishCompression: (value: { dataUrl: string }) => void = () => {};
    mockCompressImage.mockReturnValueOnce(
      new Promise((resolve) => {
        finishCompression = resolve;
      }),
    );
    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    fireEvent.change(screen.getByTestId("input-business-logo"), {
      target: { files: [new File([new Uint8Array([1])], "logo.png", { type: "image/png" })] },
    });
    await waitFor(() => {
      expect((screen.getByTestId("button-save-profile") as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByTestId("button-discard") as HTMLButtonElement).disabled).toBe(true);
    });

    finishCompression({ dataUrl: "data:image/png;base64,READY" });
    await waitFor(() =>
      expect((screen.getByTestId("button-save-profile") as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it("uses the persisted logo URL for saves after a deferred upload", async () => {
    const candidate = "data:image/png;base64,Q0FORElEQVRF";
    const persisted =
      "https://proj.supabase.co/storage/v1/object/public/business-images/biz/logo-new.png";
    mockCompressImage.mockResolvedValueOnce({ dataUrl: candidate });
    vi.mocked(actions.updateBusinessProfileAction).mockResolvedValueOnce({
      ok: true,
      data: { ...mockBusiness, logoUrl: persisted },
    });
    render(<BusinessProfileForm business={{ ...mockBusiness, logoUrl: null }} dict={dict} />);

    fireEvent.change(screen.getByTestId("input-business-logo"), {
      target: { files: [new File([new Uint8Array([1])], "logo.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(screen.getByTestId("business-logo-preview")).toBeDefined());
    fireEvent.click(screen.getByTestId("button-save-profile"));
    await waitFor(() =>
      expect(actions.updateBusinessProfileAction).toHaveBeenCalledWith(
        expect.objectContaining({ logoUrl: candidate }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId("business-logo-preview").getAttribute("src")).toContain(
        encodeURIComponent(persisted),
      ),
    );

    await waitFor(() =>
      expect((screen.getByTestId("button-save-profile") as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByTestId("button-save-profile"));
    await waitFor(() => expect(actions.updateBusinessProfileAction).toHaveBeenCalledTimes(2));
    expect(vi.mocked(actions.updateBusinessProfileAction).mock.calls[1]?.[0]).toMatchObject({
      logoUrl: persisted,
    });
  });

  it("submits updated profile and calls updateBusinessProfileAction", async () => {
    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    const nameInput = screen.getByTestId("input-business-name") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Les Nouvelles Saveurs" } });

    const submitBtn = screen.getByTestId("button-save-profile");
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(actions.updateBusinessProfileAction).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Les Nouvelles Saveurs",
          slug: demoBusiness.slug,
        }),
      );
    });
  });

  it("displays validation error when action returns fieldErrors", async () => {
    vi.mocked(actions.updateBusinessProfileAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Store web address slug is already taken",
      fieldErrors: {
        slug: ["This web address is already in use by another shop"],
      },
    });

    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    const submitBtn = screen.getByTestId("button-save-profile");
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("This web address is already in use by another shop")).toBeDefined();
    });
  });

  it("renders, submits, discards, and validates optional latitude and longitude inputs (#195)", async () => {
    const businessWithCoords: Business = {
      ...mockBusiness,
      latitude: 48.8553,
      longitude: 2.3726,
    };

    render(<BusinessProfileForm business={businessWithCoords} dict={dict} />);

    expect(screen.getByText(dict.business.coordinatesHelper)).toBeDefined();

    const latInput = screen.getByTestId("input-business-latitude") as HTMLInputElement;
    const lngInput = screen.getByTestId("input-business-longitude") as HTMLInputElement;
    expect(latInput.value).toBe("48.8553");
    expect(lngInput.value).toBe("2.3726");

    fireEvent.change(latInput, { target: { value: "48.86" } });
    fireEvent.change(lngInput, { target: { value: "2.35" } });
    fireEvent.click(screen.getByTestId("button-discard"));
    expect(latInput.value).toBe("48.8553");
    expect(lngInput.value).toBe("2.3726");

    fireEvent.change(latInput, { target: { value: "48.86" } });
    fireEvent.change(lngInput, { target: { value: "2.35" } });
    fireEvent.click(screen.getByTestId("button-save-profile"));
    await waitFor(() => {
      expect(actions.updateBusinessProfileAction).toHaveBeenCalledWith(
        expect.objectContaining({
          latitude: 48.86,
          longitude: 2.35,
        }),
      );
    });

    // Wait for the first save transition to settle before submitting again.
    await waitFor(() =>
      expect((screen.getByTestId("button-save-profile") as HTMLButtonElement).disabled).toBe(false),
    );

    vi.mocked(actions.updateBusinessProfileAction).mockResolvedValueOnce({
      ok: false,
      code: "INTERNAL",
      message: "Invalid coordinates",
      fieldErrors: {
        latitude: ["Latitude must be between -90 and 90"],
        longitude: ["Longitude must be between -180 and 180"],
      },
    });

    fireEvent.click(screen.getByTestId("button-save-profile"));
    await waitFor(() => {
      expect(screen.getByText("Latitude must be between -90 and 90")).toBeDefined();
      expect(screen.getByText("Longitude must be between -180 and 180")).toBeDefined();
    });
  });

  it("locks the slug with an explanation for a member who is not the owner", () => {
    const reason = getDictionary(DEFAULT_LOCALE).common.ownerOnlyNotice;
    render(<BusinessProfileForm business={mockBusiness} dict={dict} slugLockedReason={reason} />);

    expect((screen.getByTestId("input-business-slug") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByTestId("slug-owner-only-notice").textContent).toBe(reason);
  });

  it("lets the owner edit the slug", () => {
    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    expect((screen.getByTestId("input-business-slug") as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByTestId("slug-owner-only-notice")).toBeNull();
  });

  it("displays the storefront URL in a separate link row without foodbiz.app or slug", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com/");

    render(
      <ManagerLocaleProvider locale="fr">
        <BusinessProfileForm business={mockBusiness} dict={getDictionary("fr").settings} />
      </ManagerLocaleProvider>,
    );

    const linkRow = screen.getByTestId("storefront-link-row");
    const preview = screen.getByTestId("storefront-url-preview");
    const copyButton = screen.getByTestId("button-copy-storefront-url") as HTMLButtonElement;
    const slugInput = screen.getByTestId("input-business-slug");

    expect(linkRow.contains(preview)).toBe(true);
    expect(linkRow.contains(copyButton)).toBe(true);
    expect(linkRow.contains(slugInput)).toBe(false);
    expect(copyButton.disabled).toBe(false);
    expect(preview.textContent).toBe("shop.example.com/fr");
    expect(screen.queryByText(/foodbiz\.app/)).toBeNull();
  });

  it("keeps the storefront link row rendered with disabled copy button before hydration when site URL is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");

    const html = renderToString(<BusinessProfileForm business={mockBusiness} dict={dict} />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const linkRow = doc.querySelector('[data-testid="storefront-link-row"]');
    const preview = doc.querySelector('[data-testid="storefront-url-preview"]');
    const copyButton = doc.querySelector(
      '[data-testid="button-copy-storefront-url"]',
    ) as HTMLButtonElement | null;

    expect(linkRow).not.toBeNull();
    expect(preview?.textContent).toBe("");
    expect(copyButton?.disabled).toBe(true);
  });

  it("copies the full storefront URL to the clipboard using NEXT_PUBLIC_SITE_URL when set", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com/");
    const writeText = vi.fn(async () => undefined);
    stubClipboard(writeText);

    render(
      <ManagerLocaleProvider locale="fr">
        <BusinessProfileForm business={mockBusiness} dict={getDictionary("fr").settings} />
      </ManagerLocaleProvider>,
    );

    const frCopyLabel = getDictionary("fr").settingsExtra.copyUrl;
    fireEvent.click(screen.getByRole("button", { name: frCopyLabel }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://shop.example.com/fr"));
    expect(mockShowToast).toHaveBeenCalledWith(getDictionary("fr").settingsExtra.urlCopied);
  });

  it("falls back to window.location.origin when NEXT_PUBLIC_SITE_URL is unset and copies the full URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    const writeText = vi.fn(async () => undefined);
    stubClipboard(writeText);

    render(<BusinessProfileForm business={mockBusiness} dict={dict} />);

    const expectedOrigin = window.location.origin;
    const expectedDisplay = `${expectedOrigin.replace(/^https?:\/\//, "")}/${DEFAULT_LOCALE}`;
    expect(screen.getByTestId("storefront-url-preview").textContent).toBe(expectedDisplay);

    const copyLabel = getDictionary(DEFAULT_LOCALE).settingsExtra.copyUrl;
    fireEvent.click(screen.getByRole("button", { name: copyLabel }));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${expectedOrigin}/${DEFAULT_LOCALE}`),
    );
  });

  it("renders, discards, and submits optional registrationNumber (#97)", async () => {
    const businessWithReg = { ...mockBusiness, registrationNumber: "987 654 321 00010" };
    render(<BusinessProfileForm business={businessWithReg} dict={dict} />);

    const regInput = screen.getByTestId("input-business-registration-number") as HTMLInputElement;
    expect(regInput.value).toBe("987 654 321 00010");
    expect(screen.getByLabelText(dict.business.registrationNumberLabel)).toBe(regInput);

    fireEvent.change(regInput, { target: { value: "111 222 333 00044" } });
    expect(regInput.value).toBe("111 222 333 00044");

    fireEvent.click(screen.getByTestId("button-discard"));
    expect(regInput.value).toBe("987 654 321 00010");

    fireEvent.change(regInput, { target: { value: "111 222 333 00044" } });
    fireEvent.click(screen.getByTestId("button-save-profile"));

    await waitFor(() =>
      expect(actions.updateBusinessProfileAction).toHaveBeenCalledWith(
        expect.objectContaining({
          registrationNumber: "111 222 333 00044",
        }),
      ),
    );
  });
});
