import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccountSettings } from "../components/account-settings";
import { getDictionary, DEFAULT_LOCALE } from "@/domain/i18n";
import { MOCK_MANAGER_SESSION, type ManagerSession } from "@/domain/auth";
import { MANAGER_AVATAR_MAX_DIMENSION } from "@/domain/business";

const mockSession: ManagerSession = MOCK_MANAGER_SESSION;

const fullDict = getDictionary(DEFAULT_LOCALE);
const dict = fullDict.settings;
const profileDict = fullDict.profile;

const mockUpdateName = vi.hoisted(() => vi.fn());
const mockUploadAvatar = vi.hoisted(() => vi.fn());
const mockRemoveAvatar = vi.hoisted(() => vi.fn());
const mockCompress = vi.hoisted(() => vi.fn());
const mockCropToFile = vi.hoisted(() => vi.fn());
const mockReadDataUrl = vi.hoisted(() => vi.fn());

vi.mock("../profile-actions", () => ({
  updateMyDisplayNameAction: (...args: unknown[]) => mockUpdateName(...args),
  uploadMyAvatarAction: (...args: unknown[]) => mockUploadAvatar(...args),
  removeMyAvatarAction: (...args: unknown[]) => mockRemoveAvatar(...args),
}));
vi.mock("@/features/products/utils/image-compression", () => ({
  compressImageFile: (...args: unknown[]) => mockCompress(...args),
}));
vi.mock("../utils/crop-image", () => ({
  cropImageToFile: (...args: unknown[]) => mockCropToFile(...args),
  readFileAsDataUrl: (...args: unknown[]) => mockReadDataUrl(...args),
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
    <div data-testid="mock-avatar-cropper" data-aspect={String(aspect)}>
      <button
        type="button"
        data-testid="mock-avatar-cropper-complete"
        onClick={() => onCropComplete?.({}, { x: 0, y: 0, width: 400, height: 400 })}
      >
        Complete
      </button>
    </div>
  ),
}));

const mockShowToast = vi.fn();
const mockShowError = vi.fn();
vi.mock("@/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui")>();
  return { ...actual, useToast: () => ({ showToast: mockShowToast, showError: mockShowError }) };
});

beforeEach(() => {
  mockReadDataUrl.mockResolvedValue("data:image/png;base64,RAW");
  mockCropToFile.mockResolvedValue(
    new File([new Uint8Array([1])], "avatar-crop.png", { type: "image/png" }),
  );
  mockCompress.mockResolvedValue({
    dataUrl: "data:image/webp;base64,CROPPED",
    width: 512,
    height: 512,
    sizeBytes: 1200,
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("AccountSettings component", () => {
  it("renders manager profile details", () => {
    render(<AccountSettings session={mockSession} dict={dict} />);

    expect(screen.getByRole("heading", { name: dict.account.title, level: 1 })).toBeDefined();
    expect(screen.getByText(mockSession.user.name)).toBeDefined();
    expect(screen.getByText(mockSession.user.email)).toBeDefined();
    expect(screen.getByText("Owner & Manager")).toBeDefined();
    expect(screen.getByTestId("back-to-settings")).toBeDefined();
  });

  it("renders password row linking to /manage/login/password alongside soon items", () => {
    render(<AccountSettings session={mockSession} dict={dict} />);

    const passwordLink = screen.getByTestId("link-account-password");
    expect(passwordLink.getAttribute("href")).toBe("/manage/login/password");
    expect(passwordLink.textContent).toContain(dict.account.passwordLabel);
    expect(passwordLink.textContent).toContain(dict.account.passwordAction);
    expect(passwordLink.textContent).toContain(dict.account.passwordHelper);

    expect(screen.getByTestId("soon-devices")).toBeDefined();
    expect(screen.getByTestId("soon-export-data")).toBeDefined();
    expect(screen.getByTestId("soon-delete-account")).toBeDefined();
  });

  it("renders sign out button", () => {
    render(<AccountSettings session={mockSession} dict={dict} />);

    expect(screen.getByRole("button", { name: dict.account.signOut })).toBeDefined();
  });

  it("shows text-xl initials fallback when avatarUrl is null and photo when present (#369)", () => {
    const { rerender } = render(<AccountSettings session={mockSession} dict={dict} />);
    const fallback = screen.getByTestId("account-avatar-fallback");
    expect(fallback.textContent).toBe("MD");
    expect(fallback.className).toContain("text-xl");
    expect(screen.queryByTestId("account-avatar-image")).toBeNull();
    expect(screen.queryByTestId("button-remove-avatar")).toBeNull();
    expect(screen.queryAllByRole("status")).toHaveLength(0);

    const withPhoto: ManagerSession = {
      ...mockSession,
      user: {
        ...mockSession.user,
        avatarUrl:
          "/manage/avatars/a1111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp",
      },
    };
    rerender(<AccountSettings session={withPhoto} dict={dict} />);
    expect(screen.getByTestId("account-avatar-image")).toBeDefined();
    expect(screen.queryByTestId("account-avatar-fallback")).toBeNull();
    expect(screen.getByTestId("button-remove-avatar")).toBeDefined();
  });

  it("validates and saves an updated display name", async () => {
    mockUpdateName.mockResolvedValue({ ok: true, data: { displayName: "Chef Léa" } });
    render(<AccountSettings session={mockSession} dict={dict} />);

    const input = screen.getByTestId("input-manager-display-name") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.submit(screen.getByTestId("profile-name-form"));

    expect(await screen.findByText(profileDict.displayNameErrorLength)).toBeDefined();
    expect(mockUpdateName).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "  Chef  Léa  " } });
    fireEvent.submit(screen.getByTestId("profile-name-form"));

    await waitFor(() => {
      expect(mockUpdateName).toHaveBeenCalledWith({ displayName: "Chef Léa" });
    });
    expect(await screen.findByText("Chef Léa")).toBeDefined();
    expect(mockShowToast).toHaveBeenCalledWith(profileDict.nameSaved);
  });

  it("crops square 1:1 photo, uploads, updates avatar, and supports photo removal", async () => {
    const signedUrl =
      "https://proj.supabase.co/storage/v1/object/sign/manager-avatars/u/new.webp?token=2";
    mockUploadAvatar.mockResolvedValue({ ok: true, data: { avatarUrl: signedUrl } });
    mockRemoveAvatar.mockResolvedValue({ ok: true, data: { avatarUrl: null } });

    render(<AccountSettings session={mockSession} dict={dict} />);
    const file = new File([new Uint8Array([1])], "me.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("input-manager-avatar"), { target: { files: [file] } });

    const cropper = await screen.findByTestId("mock-avatar-cropper");
    expect(cropper.getAttribute("data-aspect")).toBe("1");
    fireEvent.click(screen.getByTestId("mock-avatar-cropper-complete"));
    fireEvent.click(screen.getByTestId("button-avatar-crop-confirm"));

    await waitFor(() => {
      expect(mockCropToFile).toHaveBeenCalledWith(
        "data:image/png;base64,RAW",
        { x: 0, y: 0, width: 400, height: 400 },
        "avatar-crop.png",
        MANAGER_AVATAR_MAX_DIMENSION,
        MANAGER_AVATAR_MAX_DIMENSION,
      );
      expect(mockUploadAvatar).toHaveBeenCalledWith({
        base64Data: "data:image/webp;base64,CROPPED",
      });
    });

    expect(await screen.findByTestId("account-avatar-image")).toBeDefined();
    expect(mockShowToast).toHaveBeenCalledWith(profileDict.photoSaved);

    fireEvent.click(screen.getByTestId("button-remove-avatar"));
    await waitFor(() => {
      expect(mockRemoveAvatar).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByTestId("account-avatar-fallback")).toBeDefined();
    expect(mockShowToast).toHaveBeenCalledWith(profileDict.photoRemoved);
  });

  it("falls back to JPEG compression when WebP output exceeds 1 MB and handles server failure", async () => {
    mockCompress
      .mockResolvedValueOnce({
        dataUrl: "data:image/png;base64,HUGE",
        width: 512,
        height: 512,
        sizeBytes: 1_200_000,
      })
      .mockResolvedValueOnce({
        dataUrl: "data:image/jpeg;base64,SMALL",
        width: 512,
        height: 512,
        sizeBytes: 42_000,
      });
    mockUploadAvatar.mockResolvedValue({ ok: false, code: "VALIDATION", message: "bad" });

    render(<AccountSettings session={mockSession} dict={dict} />);
    const file = new File([new Uint8Array([1])], "big.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("input-manager-avatar"), { target: { files: [file] } });
    fireEvent.click(await screen.findByTestId("mock-avatar-cropper-complete"));
    fireEvent.click(screen.getByTestId("button-avatar-crop-confirm"));

    await waitFor(() => {
      expect(mockUploadAvatar).toHaveBeenCalledWith({
        base64Data: "data:image/jpeg;base64,SMALL",
      });
    });
    expect(await screen.findByTestId("manager-avatar-error")).toBeDefined();
  });

  it("shows character validation error for control characters and renders staff role badge", async () => {
    const staffSession: ManagerSession = {
      ...mockSession,
      user: { ...mockSession.user, role: "staff" },
    };
    render(<AccountSettings session={staffSession} dict={dict} />);
    expect(screen.getByText(profileDict.roleStaff)).toBeDefined();

    const input = screen.getByTestId("input-manager-display-name");
    fireEvent.change(input, { target: { value: "Al\u0007ice" } });
    fireEvent.submit(screen.getByTestId("profile-name-form"));

    expect(await screen.findByText(profileDict.displayNameErrorChars)).toBeDefined();
    expect(mockUpdateName).not.toHaveBeenCalled();
  });

  it("keeps the display name input readOnly (not disabled) while saving and renders at most one status region during upload", async () => {
    let resolveName!: (value: { ok: true; data: { displayName: string } }) => void;
    mockUpdateName.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveName = resolve;
        }),
    );

    render(<AccountSettings session={mockSession} dict={dict} />);
    const input = screen.getByTestId("input-manager-display-name") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Chef Marie" } });
    fireEvent.submit(screen.getByTestId("profile-name-form"));

    await waitFor(() => {
      expect(input.readOnly).toBe(true);
      expect(input.disabled).toBe(false);
    });
    resolveName({ ok: true, data: { displayName: "Chef Marie" } });
    await waitFor(() => {
      expect(input.readOnly).toBe(false);
    });

    let resolveUpload!: (value: { ok: true; data: { avatarUrl: string } }) => void;
    mockUploadAvatar.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve;
        }),
    );
    const file = new File([new Uint8Array([1])], "me.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("input-manager-avatar"), { target: { files: [file] } });
    fireEvent.click(await screen.findByTestId("mock-avatar-cropper-complete"));
    fireEvent.click(screen.getByTestId("button-avatar-crop-confirm"));

    await waitFor(() => {
      const statuses = screen.getAllByRole("status");
      expect(statuses).toHaveLength(1);
      expect(statuses[0].textContent).toBe(profileDict.photoUploading);
    });
    resolveUpload({
      ok: true,
      data: {
        avatarUrl:
          "/manage/avatars/a1111111-1111-4111-8111-111111111111/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp",
      },
    });
    await waitFor(() => {
      expect(screen.queryAllByRole("status")).toHaveLength(0);
    });
  });
});
