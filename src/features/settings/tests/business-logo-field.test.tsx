import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { BusinessLogoField } from "../components/business-logo-field";
import { ManagerLocaleProvider } from "@/components/i18n";
import { getDictionary } from "@/domain/i18n";

const upload = vi.hoisted(() => vi.fn());
const compress = vi.hoisted(() => vi.fn());

vi.mock("../actions", () => ({ uploadBusinessImageAction: upload }));
vi.mock("@/features/products/utils/image-compression", () => ({ compressImageFile: compress }));

const x = getDictionary("en").settingsExtra;

function setup(logoUrl: string | null = null) {
  const onChange = vi.fn();
  render(
    <ManagerLocaleProvider locale="en">
      <BusinessLogoField businessName="Bakery" logoUrl={logoUrl} onChange={onChange} labels={x} />
    </ManagerLocaleProvider>,
  );
  return onChange;
}

const file = () => new File([new Uint8Array([1])], "logo.png", { type: "image/png" });

describe("BusinessLogoField", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    compress.mockResolvedValue({ dataUrl: "data:image/jpeg;base64,AAAA" });
  });

  it("shows the initial placeholder and an Upload label when empty", () => {
    setup();
    expect(screen.getByText("B")).toBeDefined();
    expect(screen.getByLabelText(x.logoUpload)).toBeDefined();
    expect(screen.queryByTestId("button-remove-logo")).toBeNull();
  });

  it("uploads a picked file as a logo and reports the URL", async () => {
    upload.mockResolvedValue({ ok: true, data: { imageUrl: "https://cdn/x.jpg" } });
    const onChange = setup();
    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("https://cdn/x.jpg"));
    expect(compress).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ format: "image/webp" }),
    );
    expect(compress.mock.calls[0]?.[1]).not.toHaveProperty("background");
    expect(upload).toHaveBeenCalledWith({
      kind: "logo",
      base64Data: "data:image/jpeg;base64,AAAA",
    });
  });

  it("announces a server error and keeps the logo unchanged", async () => {
    upload.mockResolvedValue({ ok: false, code: "VALIDATION", message: "Bad image" });
    const onChange = setup();
    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() => expect(screen.getByTestId("business-logo-error").textContent).not.toBe(""));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("announces a processing error when the image cannot be read", async () => {
    compress.mockRejectedValue(new Error("decode"));
    setup();
    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() =>
      expect(screen.getByTestId("business-logo-error").textContent).toBe(x.logoError),
    );
  });

  it("offers Change and Remove when a logo is set", () => {
    const onChange = setup("https://cdn/logo.jpg");
    expect(screen.getByTestId("business-logo-preview").getAttribute("src")).toContain(
      encodeURIComponent("https://cdn/logo.jpg"),
    );
    expect(screen.getByLabelText(x.logoChange)).toBeDefined();
    fireEvent.click(screen.getByTestId("button-remove-logo"));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
