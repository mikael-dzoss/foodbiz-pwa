import type { Area } from "react-easy-crop";

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Unexpected file reader result."));
      }
    };
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode image."));
    img.src = src;
  });
}

/**
 * Draws the cropped pixel region onto an offscreen canvas, scaled down to fit within
 * `maxWidth`/`maxHeight` (preserving the crop's aspect ratio), and returns a PNG File ready
 * for `compressImageFile`. Scaling down here (not just in `compressImageFile`) matters because
 * `pixelCrop` is measured in the *source* image's native resolution: an uncapped canvas for a
 * crop of a high-megapixel photo can exceed mobile Safari's canvas pixel-area limit and silently
 * fail or produce a blank export.
 */
export async function cropImageToFile(
  imageSrc: string,
  pixelCrop: Area,
  fileName = "banner-crop.png",
  maxWidth = 1600,
  maxHeight = 800,
): Promise<File> {
  const image = await loadHtmlImage(imageSrc);
  const scale = Math.min(1, maxWidth / pixelCrop.width, maxHeight / pixelCrop.height);
  const width = Math.max(1, Math.round(pixelCrop.width * scale));
  const height = Math.max(1, Math.round(pixelCrop.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to create canvas 2D context.");
  }

  ctx.drawImage(
    image,
    Math.round(pixelCrop.x),
    Math.round(pixelCrop.y),
    Math.round(pixelCrop.width),
    Math.round(pixelCrop.height),
    0,
    0,
    width,
    height,
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to export cropped image."));
    }, "image/png");
  });

  return new File([blob], fileName, { type: "image/png" });
}
