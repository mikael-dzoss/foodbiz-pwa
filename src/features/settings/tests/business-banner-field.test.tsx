import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { BusinessBannerField } from "../components/business-banner-field";
import { ManagerLocaleProvider } from "@/components/i18n";
import { getDictionary } from "@/domain/i18n";
import { BUSINESS_IMAGE_MAX_DIMENSIONS } from "@/domain/business-image";

const upload = vi.hoisted(() => vi.fn());
const compress = vi.hoisted(() => vi.fn());
const cropToFile = vi.hoisted(() => vi.fn());
const readDataUrl = vi.hoisted(() => vi.fn());

vi.mock("../actions", () => ({ uploadBusinessImageAction: upload }));
vi.mock("@/features/products/utils/image-compression", () => ({ compressImageFile: compress }));
vi.mock("../utils/crop-image", () => ({
  cropImageToFile: cropToFile,
  readFileAsDataUrl: readDataUrl,
}));
vi.mock("react-easy-crop", () => ({
  default: ({
    aspect,
    onCropComplete,
  }: {
    aspect: number;
    onCropComplete?: (
      area: unknown,
      pixels: { x: number; y: number; width: number; height: number },
    ) => void;
  }) => (
    <div data-testid="mock-cropper" data-aspect={String(aspect)}>
      <button
        type="button"
        data-testid="mock-cropper-complete"
        onClick={() => onCropComplete?.({}, { x: 10, y: 20, width: 800, height: 400 })}
      >
        Complete
      </button>
    </div>
  ),
}));

const x = getDictionary("en").settingsExtra;

function setup(bannerUrl: string | null = null) {
  const onChange = vi.fn();
  render(
    <ManagerLocaleProvider locale="en">
      <BusinessBannerField bannerUrl={bannerUrl} onChange={onChange} labels={x} />
    </ManagerLocaleProvider>,
  );
  return onChange;
}

const file = () => new File([new Uint8Array([1])], "banner.png", { type: "image/png" });

describe("BusinessBannerField", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readDataUrl.mockResolvedValue("data:image/png;base64,RAW");
    cropToFile.mockResolvedValue(
      new File([new Uint8Array([2])], "crop.png", { type: "image/png" }),
    );
    compress.mockResolvedValue({ dataUrl: "data:image/jpeg;base64,CROPPED" });
  });

  it("shows empty placeholder and Upload label when no banner is set", () => {
    setup();
    expect(screen.getByTestId("business-banner-empty")).toBeDefined();
    expect(screen.getByLabelText(x.bannerUpload)).toBeDefined();
    expect(screen.queryByTestId("button-remove-banner")).toBeNull();
  });

  it("opens 2:1 crop dialog on file select, crops, compresses, and uploads on confirm", async () => {
    upload.mockResolvedValue({ ok: true, data: { imageUrl: "https://cdn/banner-1.jpg" } });
    const onChange = setup();

    fireEvent.change(screen.getByTestId("input-business-banner"), { target: { files: [file()] } });

    const dialog = await screen.findByTestId("banner-crop-dialog");
    expect(dialog).toBeDefined();
    expect(screen.getByTestId("mock-cropper").getAttribute("data-aspect")).toBe("2");
    expect(upload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("mock-cropper-complete"));
    fireEvent.click(screen.getByTestId("button-crop-confirm"));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("https://cdn/banner-1.jpg"));
    expect(cropToFile).toHaveBeenCalledWith(
      "data:image/png;base64,RAW",
      {
        x: 10,
        y: 20,
        width: 800,
        height: 400,
      },
      "banner-crop.png",
      1600,
      800,
    );
    expect(compress).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({
        ...BUSINESS_IMAGE_MAX_DIMENSIONS.banner,
        format: "image/jpeg",
      }),
    );
    expect(upload).toHaveBeenCalledWith({
      kind: "banner",
      base64Data: "data:image/jpeg;base64,CROPPED",
    });
    await waitFor(() => expect(screen.queryByTestId("banner-crop-dialog")).toBeNull());
  });

  it("discards picked file and does not upload when crop is cancelled", async () => {
    const onChange = setup("https://cdn/existing.jpg");

    fireEvent.change(screen.getByTestId("input-business-banner"), { target: { files: [file()] } });
    await screen.findByTestId("banner-crop-dialog");

    fireEvent.click(screen.getByTestId("button-crop-cancel"));

    await waitFor(() => expect(screen.queryByTestId("banner-crop-dialog")).toBeNull());
    expect(upload).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("announces server error and keeps banner unchanged when upload fails", async () => {
    upload.mockResolvedValue({ ok: false, code: "VALIDATION", message: "Bad banner" });
    const onChange = setup();

    fireEvent.change(screen.getByTestId("input-business-banner"), { target: { files: [file()] } });
    await screen.findByTestId("banner-crop-dialog");
    fireEvent.click(screen.getByTestId("mock-cropper-complete"));
    fireEvent.click(screen.getByTestId("button-crop-confirm"));

    await waitFor(() =>
      expect(screen.getByTestId("business-banner-error").textContent).not.toBe(""),
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("offers Change and Remove when a banner is set", () => {
    const onChange = setup("https://cdn/banner.jpg");
    expect(screen.getByTestId("business-banner-preview").getAttribute("src")).toContain(
      encodeURIComponent("https://cdn/banner.jpg"),
    );
    expect(screen.getByLabelText(x.bannerChange)).toBeDefined();
    fireEvent.click(screen.getByTestId("button-remove-banner"));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
