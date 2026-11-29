import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { compressImageFile } from "../utils/image-compression";

describe("compressImageFile", () => {
  const originalFileReader = globalThis.FileReader;
  const originalImage = globalThis.Image;

  beforeEach(() => {
    // Mock FileReader
    class MockFileReader {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      result: string | null = null;

      readAsDataURL() {
        setTimeout(() => {
          this.result = "data:image/jpeg;base64,mockrawimagedata";
          this.onload?.();
        }, 10);
      }
    }
    // @ts-expect-error test mock
    globalThis.FileReader = MockFileReader;

    // Mock Image
    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 1600;
      naturalHeight = 1200;
      width = 1600;
      height = 1200;
      private _src = "";

      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
        setTimeout(() => {
          this.onload?.();
        }, 10);
      }
    }
    // @ts-expect-error test mock
    globalThis.Image = MockImage;

    // Mock HTMLCanvasElement.prototype.getContext & toDataURL
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          drawImage: vi.fn(),
        }) as unknown as CanvasRenderingContext2D,
    );

    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64,mockcompresseddata",
    );
  });

  afterEach(() => {
    globalThis.FileReader = originalFileReader;
    globalThis.Image = originalImage;
    vi.restoreAllMocks();
  });

  it("resizes and compresses an image maintaining aspect ratio", async () => {
    const file = new File(["dummycontent"], "burger.jpg", { type: "image/jpeg" });
    const result = await compressImageFile(file, { maxWidth: 800, maxHeight: 800 });

    expect(result.dataUrl).toBe("data:image/jpeg;base64,mockcompresseddata");
    // 1600x1200 scaled to maxWidth 800 -> 800x600
    expect(result.width).toBe(800);
    expect(result.height).toBe(600);
    expect(result.sizeBytes).toBeGreaterThan(0);
  });

  it("handles images within max bounds without scaling up", async () => {
    // Modify MockImage to be smaller than max bounds
    class SmallMockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 400;
      naturalHeight = 300;
      width = 400;
      height = 300;
      private _src = "";
      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
        setTimeout(() => this.onload?.(), 10);
      }
    }
    // @ts-expect-error test mock
    globalThis.Image = SmallMockImage;

    const file = new File(["dummycontent"], "small.jpg", { type: "image/jpeg" });
    const result = await compressImageFile(file, { maxWidth: 800, maxHeight: 800 });

    expect(result.width).toBe(400);
    expect(result.height).toBe(300);
  });

  it("encodes WebP without background fill when format is image/webp, and falls back to PNG if unsupported", async () => {
    const fillRect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          drawImage: vi.fn(),
          fillRect,
        }) as unknown as CanvasRenderingContext2D,
    );

    const toDataURLSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "toDataURL")
      .mockReturnValueOnce("data:image/webp;base64,webpdata");

    const file = new File(["dummycontent"], "logo.png", { type: "image/png" });
    const webpResult = await compressImageFile(file, {
      maxWidth: 512,
      maxHeight: 512,
      format: "image/webp",
    });

    expect(toDataURLSpy).toHaveBeenCalledWith("image/webp", 0.8);
    expect(fillRect).not.toHaveBeenCalled();
    expect(webpResult.dataUrl).toBe("data:image/webp;base64,webpdata");

    // Simulate a browser that returns PNG instead of WebP when WebP encoding is unsupported
    toDataURLSpy
      .mockReturnValueOnce("data:image/png;base64,fallbackpng")
      .mockReturnValueOnce("data:image/png;base64,fallbackpng");
    const fallbackResult = await compressImageFile(file, {
      maxWidth: 512,
      maxHeight: 512,
      format: "image/webp",
    });
    expect(fallbackResult.dataUrl).toBe("data:image/png;base64,fallbackpng");

    // Explicit image/png preserves transparency and encodes directly as PNG
    toDataURLSpy.mockReturnValueOnce("data:image/png;base64,directpng");
    const pngResult = await compressImageFile(file, {
      maxWidth: 512,
      maxHeight: 512,
      format: "image/png",
    });
    expect(toDataURLSpy).toHaveBeenLastCalledWith("image/png");
    expect(pngResult.dataUrl).toBe("data:image/png;base64,directpng");
  });
});
