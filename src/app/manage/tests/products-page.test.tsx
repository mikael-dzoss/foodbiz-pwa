import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import ProductsPage from "../(authenticated)/products/page";
import NewProductPage from "../(authenticated)/products/new/page";
import * as auth from "@/lib/auth";
import { DEMO_PRODUCT, demoBusiness, demoCategories } from "@/lib/repositories/mock/fixtures";

const mockRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (path: string) => mockRedirect(path),
}));

afterEach(() => {
  vi.clearAllMocks();
});

const mockSession = {
  user: {
    id: "00000000-0000-4000-8000-000000000002",
    email: "manager@test.com",
    name: "Manager",
    role: "manager" as const,
    businessId: "11111111-1111-4111-8111-111111111111",
    avatarUrl: null,
  },
  business: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Test Shop",
    slug: "test-shop",
    currency: "EUR" as const,
  },
  expiresAt: "2099-01-01T00:00:00.000Z",
  loginSessionKey: "test-login",
};

vi.mock("@/lib/auth", () => ({
  requireManagerSession: vi.fn(async () => mockSession),
  requireManagerOrOwnerSession: vi.fn(async () => mockSession),
}));

vi.mock("@/features/products/product-actions", () => ({
  listProductsAction: vi.fn(async () => ({
    success: true,
    data: {
      products: [
        {
          ...DEMO_PRODUCT.chaudChaudNoyaux,
          categoryName: demoCategories[0].name,
        },
      ],
      categories: [demoCategories[0]],
      lowStockThreshold: 5,
    },
  })),
  adjustProductStockAction: vi.fn(),
  toggleProductVisibilityAction: vi.fn(),
  createProductAction: vi.fn(),
  updateProductAction: vi.fn(),
}));

describe("ProductsPage (Screen M-40)", () => {
  it("authenticates manager session and renders product manager", async () => {
    expect(demoBusiness.id).toBe("11111111-1111-4111-8111-111111111111");
    const page = await ProductsPage();
    render(page);

    expect(auth.requireManagerSession).toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Products", level: 1 })).toBeDefined();
    expect(screen.getByText(DEMO_PRODUCT.chaudChaudNoyaux.name)).toBeDefined();
  });

  it("hides catalog edit controls and ignores action=new for staff (#519)", async () => {
    vi.mocked(auth.requireManagerSession).mockResolvedValueOnce({
      ...mockSession,
      user: { ...mockSession.user, role: "staff" },
    });
    const page = await ProductsPage({ searchParams: Promise.resolve({ action: "new" }) });
    render(page);

    expect(screen.queryByTestId("add-product-button")).toBeNull();
    expect(screen.queryByTestId("product-form-sheet")).toBeNull();
  });

  it("guards NewProductPage with requireManagerOrOwnerSession (#519)", async () => {
    await NewProductPage();
    expect(auth.requireManagerOrOwnerSession).toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith("/manage/products?action=new");
  });
});
