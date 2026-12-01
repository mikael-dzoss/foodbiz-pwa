import { renderToString } from "react-dom/server";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackToManagerButton } from "../components/back-to-manager-button";

const mockGetManagerStorefrontEntryAction = vi.hoisted(() => vi.fn());

vi.mock("@/features/auth/manager-entry-action", () => ({
  getManagerStorefrontEntryAction: mockGetManagerStorefrontEntryAction,
}));

function setDisplayMode(standalone: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: standalone && query.includes("standalone"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

beforeEach(() => {
  mockGetManagerStorefrontEntryAction.mockReset();
  setDisplayMode(true);
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("BackToManagerButton (#359)", () => {
  it("emits no manager markup in the cached server render", () => {
    const html = renderToString(<BackToManagerButton label="Back to manager" />);

    expect(html).toBe("");
  });

  it("shows the server-provided manager target only in standalone mode after the More entry", async () => {
    sessionStorage.setItem("foodbiz:manager-storefront-entry", "1");
    mockGetManagerStorefrontEntryAction.mockResolvedValue({
      ok: true,
      data: { show: true, redirectTarget: "/manage/more" },
    });

    render(<BackToManagerButton label="Back to manager" />);

    const link = await screen.findByRole("link", { name: "Back to manager" });
    expect(link.getAttribute("href")).toBe("/manage/more");
    expect(mockGetManagerStorefrontEntryAction).toHaveBeenCalledWith({
      source: "manager-more",
    });
  });

  it("uses the iOS standalone signal", async () => {
    setDisplayMode(false);
    vi.stubGlobal("navigator", { ...navigator, standalone: true });
    sessionStorage.setItem("foodbiz:manager-storefront-entry", "1");
    mockGetManagerStorefrontEntryAction.mockResolvedValue({
      ok: true,
      data: { show: true, redirectTarget: "/manage/more" },
    });

    render(<BackToManagerButton label="Back to manager" />);

    expect(await screen.findByRole("link", { name: "Back to manager" })).toBeDefined();
  });

  it("does not call the action outside standalone mode", async () => {
    setDisplayMode(false);
    sessionStorage.setItem("foodbiz:manager-storefront-entry", "1");

    await act(async () => render(<BackToManagerButton label="Back to manager" />));

    expect(mockGetManagerStorefrontEntryAction).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Back to manager" })).toBeNull();
  });

  it("does not call the action without arrival from the manager More page", async () => {
    await act(async () => render(<BackToManagerButton label="Back to manager" />));

    expect(mockGetManagerStorefrontEntryAction).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Back to manager" })).toBeNull();
  });

  it("stays hidden when the server reports no active manager session", async () => {
    sessionStorage.setItem("foodbiz:manager-storefront-entry", "1");
    mockGetManagerStorefrontEntryAction.mockResolvedValue({
      ok: true,
      data: { show: false, redirectTarget: null },
    });

    render(<BackToManagerButton label="Back to manager" />);

    await waitFor(() => expect(mockGetManagerStorefrontEntryAction).toHaveBeenCalledOnce());
    expect(screen.queryByRole("link", { name: "Back to manager" })).toBeNull();
  });
});
