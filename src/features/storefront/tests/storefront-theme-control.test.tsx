import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ThemeProvider, THEME_STORAGE_KEY } from "@/components/theme";
import { enDictionary, frDictionary } from "@/domain/i18n";
import { StorefrontThemeControl } from "../components/storefront-theme-control";

function renderControl(locale: "en" | "fr" = "en") {
  const dict = locale === "fr" ? frDictionary.storefront : enDictionary.storefront;
  return render(
    <ThemeProvider>
      <StorefrontThemeControl dict={dict} />
    </ThemeProvider>,
  );
}

describe("StorefrontThemeControl (#508)", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
  });

  it("renders System, Light, and Dark options in EN and FR", () => {
    const { unmount } = renderControl("en");
    const groupEn = screen.getByRole("radiogroup", { name: enDictionary.storefront.themeLabel });
    expect(groupEn).toBeDefined();
    expect(screen.getByTestId("storefront-theme-system").textContent).toContain("System");
    expect(screen.getByTestId("storefront-theme-light").textContent).toContain("Light");
    expect(screen.getByTestId("storefront-theme-dark").textContent).toContain("Dark");
    unmount();

    renderControl("fr");
    const groupFr = screen.getByRole("radiogroup", { name: frDictionary.storefront.themeLabel });
    expect(groupFr).toBeDefined();
    expect(screen.getByTestId("storefront-theme-system").textContent).toContain("Système");
    expect(screen.getByTestId("storefront-theme-light").textContent).toContain("Clair");
    expect(screen.getByTestId("storefront-theme-dark").textContent).toContain("Sombre");
  });

  it("reflects the current theme, switches on click/keyboard, and persists to localStorage", () => {
    const { unmount } = renderControl("en");

    expect(screen.getByTestId("storefront-theme-system").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("storefront-theme-dark").getAttribute("aria-checked")).toBe("false");

    fireEvent.click(screen.getByTestId("storefront-theme-dark"));
    expect(screen.getByTestId("storefront-theme-dark").getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByTestId("storefront-theme-light"));
    expect(screen.getByTestId("storefront-theme-light").getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    fireEvent.keyDown(screen.getByTestId("storefront-theme-light"), { key: "ArrowRight" });
    expect(screen.getByTestId("storefront-theme-dark").getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    unmount();

    // Remounting reads persisted theme from foodbiz-theme storage
    renderControl("en");
    expect(screen.getByTestId("storefront-theme-dark").getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
