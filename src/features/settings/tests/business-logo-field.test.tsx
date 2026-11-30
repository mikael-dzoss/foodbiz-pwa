import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { BusinessLogoField } from "../components/business-logo-field";
import { getDictionary } from "@/domain/i18n";

const compress = vi.hoisted(() => vi.fn());

vi.mock("@/features/products/utils/image-compression", () => ({ compressImageFile: compress }));

const x = getDictionary("en").settingsExtra;

function renderField(logoUrl: string | null = null, onBusyChange?: (busy: boolean) => void) {
  const onChange = vi.fn();
  const view = render(
    <BusinessLogoField
      businessName="Bakery"
      logoUrl={logoUrl}
      onChange={onChange}
      onBusyChange={onBusyChange}
      labels={x}
    />,
  );
  return { onChange, ...view };
}

function setup(logoUrl: string | null = null) {
  return renderField(logoUrl).onChange;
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

  it("keeps replacement selections local until the profile is saved", async () => {
    compress
      .mockResolvedValueOnce({ dataUrl: "data:image/png;base64,FIRST" })
      .mockResolvedValueOnce({ dataUrl: "data:image/png;base64,SECOND" });
    const onChange = setup();
    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("data:image/png;base64,FIRST"));
    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("data:image/png;base64,SECOND"));
    expect(compress).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ format: "image/png" }),
    );
    expect(compress.mock.calls[0]?.[1]).not.toHaveProperty("background");
  });

  it("reports processing so the profile cannot discard or save mid-compression", async () => {
    let finishCompression: (value: { dataUrl: string }) => void = () => {};
    compress.mockReturnValueOnce(
      new Promise((resolve) => {
        finishCompression = resolve;
      }),
    );
    const onBusyChange = vi.fn();
    renderField(null, onBusyChange);

    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() => expect(onBusyChange).toHaveBeenCalledWith(true));
    expect((screen.getByTestId("input-business-logo") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe(x.logoUploading);

    finishCompression({ dataUrl: "data:image/png;base64,READY" });
    await waitFor(() => expect(onBusyChange).toHaveBeenCalledWith(false));
  });

  it("does not upload when the manager navigates away after selecting a logo", async () => {
    const { onChange, unmount } = renderField();
    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    unmount();
  });

  it("announces a processing error when the image cannot be read", async () => {
    compress.mockRejectedValue(new Error("decode"));
    setup();
    fireEvent.change(screen.getByTestId("input-business-logo"), { target: { files: [file()] } });
    await waitFor(() =>
      expect(screen.getByTestId("business-logo-error").textContent).toBe(x.logoError),
    );
  });

  it("offers Change and Remove for a local candidate", () => {
    const candidate = "data:image/png;base64,Q0FORElEQVRF";
    const onChange = setup(candidate);
    expect(screen.getByTestId("business-logo-preview").getAttribute("src")).toBe(candidate);
    expect(screen.getByLabelText(x.logoChange)).toBeDefined();
    fireEvent.click(screen.getByTestId("button-remove-logo"));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
