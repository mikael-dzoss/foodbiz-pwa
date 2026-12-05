import type { ReactElement } from "react";
import { act, fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManagerShell } from "../components/manager-shell";
import { ActionBar } from "@/components/ui/action-bar";
import { BLUR_CLOSE_DELAY_MS } from "@/lib/pwa/use-virtual-keyboard";
import { enDictionary } from "@/domain/i18n";
import { ToastProvider } from "@/components/ui";

// The shell hosts SoonItem rows, which need the root ToastProvider the app layout provides.
const render = (ui: ReactElement) => rtlRender(<ToastProvider>{ui}</ToastProvider>);

const { pathname } = vi.hoisted(() => ({ pathname: vi.fn(() => "/manage") }));
vi.mock("next/navigation", () => ({
  usePathname: pathname,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

beforeEach(() => {
  window.sessionStorage.clear();
  pathname.mockReturnValue("/manage");
});

describe("Manager App Shell & Navigation (#29)", () => {
  it.each([
    "/manage/customers/44444444-4444-4444-8444-444444444401",
    "/manage/orders/66666666-6666-4666-8666-666666666636",
  ])("omits the mobile bottom navigation on detail route %s", (route) => {
    pathname.mockReturnValue(route);
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>Detail view</div>
      </ManagerShell>,
    );
    expect(screen.queryByRole("navigation", { name: /Manager mobile navigation/i })).toBeNull();
    expect(screen.getByRole("complementary", { name: /Manager desktop sidebar/i })).toBeDefined();
  });

  it("keeps the mobile bottom navigation on the customer list", () => {
    pathname.mockReturnValue("/manage/customers");
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>Customer list</div>
      </ManagerShell>,
    );
    expect(screen.getByRole("navigation", { name: /Manager mobile navigation/i })).toBeDefined();
  });

  it("starts with a skip link that targets the focusable main landmark", () => {
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>Dashboard View</div>
      </ManagerShell>,
    );
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(skip.getAttribute("href")).toBe("#main-content");
    expect(document.querySelector("a[href], button")).toBe(skip);
    const main = screen.getByRole("main");
    expect(main.id).toBe("main-content");
    expect(main.getAttribute("tabindex")).toBe("-1");
  });

  it("renders both mobile bottom nav and desktop sidebar", () => {
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>Dashboard View</div>
      </ManagerShell>,
    );

    expect(screen.getByText("Dashboard View")).toBeDefined();
    expect(screen.getByRole("navigation", { name: /Manager mobile navigation/i })).toBeDefined();
    expect(screen.getByRole("complementary", { name: /Manager desktop sidebar/i })).toBeDefined();
  });

  it("marks active route on mobile navigation with aria-current", () => {
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>Dashboard View</div>
      </ManagerShell>,
    );

    const activeLinks = screen.getAllByRole("link", { current: "page" });
    expect(activeLinks.length).toBeGreaterThan(0);
    expect(activeLinks[0]?.getAttribute("href")).toBe("/manage");
  });

  it("opens quick-add sheet when Add button is clicked", () => {
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>Dashboard View</div>
      </ManagerShell>,
    );

    // Click the mobile add button
    const mobileNav = screen.getByRole("navigation", { name: /Manager mobile navigation/i });
    const addButton = screen.getAllByRole("button", { name: enDictionary.nav.add })[1] ?? mobileNav;
    fireEvent.click(addButton);

    // Sheet should be opened
    expect(screen.getByRole("heading", { name: enDictionary.quickAdd.title })).toBeDefined();
    expect(screen.getByText(enDictionary.quickAdd.newOrder)).toBeDefined();
    expect(screen.getByText(enDictionary.quickAdd.newProduct)).toBeDefined();
    expect(screen.getByText(enDictionary.quickAdd.newExpense)).toBeDefined();
  });

  it("handles desktop sidebar add button click", () => {
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>Dashboard View</div>
      </ManagerShell>,
    );

    const desktopSidebar = screen.getByRole("complementary", { name: /Manager desktop sidebar/i });
    const addButton =
      screen.getAllByRole("button", { name: enDictionary.nav.add })[0] ?? desktopSidebar;
    fireEvent.click(addButton);

    expect(screen.getByRole("heading", { name: enDictionary.quickAdd.title })).toBeDefined();

    // Click quick action link
    const newOrderLink = screen.getByText(enDictionary.quickAdd.newOrder);
    fireEvent.click(newOrderLink);
  });

  it("links More on mobile bottom nav to /manage/more and marks it active when there", () => {
    pathname.mockReturnValue("/manage/more");
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>More View</div>
      </ManagerShell>,
    );

    const moreLink = screen.getByRole("link", { name: enDictionary.nav.more });
    expect(moreLink.getAttribute("href")).toBe("/manage/more");
    expect(moreLink.getAttribute("aria-current")).toBe("page");
  });

  it("renders a single dismissible tip per session when onboarding is done and hides it during onboarding (#362)", () => {
    const first = render(
      <ManagerShell
        navDict={enDictionary.nav}
        quickAddDict={enDictionary.quickAdd}
        initialOnboarding={{ preferredLocale: null, tourStatus: "pending" }}
      >
        <div>Dashboard View</div>
      </ManagerShell>,
    );
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
    first.unmount();

    const second = render(
      <ManagerShell
        navDict={enDictionary.nav}
        quickAddDict={enDictionary.quickAdd}
        initialOnboarding={{ preferredLocale: "en", tourStatus: "completed" }}
      >
        <div>Dashboard View</div>
      </ManagerShell>,
    );
    expect(screen.getByTestId("manager-tip-card")).toBeDefined();
    second.unmount();

    // Same browser session -> tip does not appear a second time
    render(
      <ManagerShell
        navDict={enDictionary.nav}
        quickAddDict={enDictionary.quickAdd}
        initialOnboarding={{ preferredLocale: "en", tourStatus: "completed" }}
      >
        <div>Dashboard View</div>
      </ManagerShell>,
    );
    expect(screen.queryByTestId("manager-tip-card")).toBeNull();
  });
});

describe("ManagerBottomNav virtual keyboard hiding (#357)", () => {
  const originalMatchMedia = window.matchMedia;
  const originalVisualViewport = window.visualViewport;
  const originalInnerHeight = window.innerHeight;

  function mockPointerCoarse(coarse: boolean) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(pointer: coarse)" ? coarse : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }

  function mockVisualViewport(initialHeight: number) {
    const resizeListeners = new Set<() => void>();
    const vv = {
      height: initialHeight,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === "resize") resizeListeners.add(cb);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === "resize") resizeListeners.delete(cb);
      }),
    };
    Object.defineProperty(window, "visualViewport", {
      writable: true,
      configurable: true,
      value: vv,
    });
    return {
      setHeight(nextHeight: number) {
        vv.height = nextHeight;
        for (const cb of resizeListeners) cb();
      },
    };
  }

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    Object.defineProperty(window, "visualViewport", {
      writable: true,
      configurable: true,
      value: originalVisualViewport,
    });
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: originalInnerHeight,
    });
  });

  it("hides bottom nav on touch devices when focusing text input, textarea, or contenteditable, and restores on blur", () => {
    vi.useFakeTimers();
    mockPointerCoarse(true);
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <form>
          <input type="text" aria-label="Product name" />
          <textarea aria-label="Description" />
          <div contentEditable aria-label="Rich notes" tabIndex={0} />
        </form>
      </ManagerShell>,
    );

    const getNav = () =>
      document.querySelector('nav[aria-label="Manager mobile navigation"]') as HTMLElement;

    expect(getNav().hidden).toBe(false);
    expect(screen.getByRole("navigation", { name: /Manager mobile navigation/i })).toBeDefined();

    // Text input
    const input = screen.getByLabelText("Product name");
    fireEvent.focusIn(input);
    expect(getNav().hidden).toBe(true);
    expect(screen.queryByRole("navigation", { name: /Manager mobile navigation/i })).toBeNull();

    fireEvent.focusOut(input);
    act(() => {
      vi.advanceTimersByTime(BLUR_CLOSE_DELAY_MS);
    });
    expect(getNav().hidden).toBe(false);
    expect(screen.getByRole("navigation", { name: /Manager mobile navigation/i })).toBeDefined();

    // Textarea
    const textarea = screen.getByLabelText("Description");
    fireEvent.focusIn(textarea);
    expect(getNav().hidden).toBe(true);
    fireEvent.focusOut(textarea);
    act(() => {
      vi.advanceTimersByTime(BLUR_CLOSE_DELAY_MS);
    });
    expect(getNav().hidden).toBe(false);

    // Contenteditable
    const editable = screen.getByLabelText("Rich notes");
    fireEvent.focusIn(editable);
    expect(getNav().hidden).toBe(true);
    fireEvent.focusOut(editable);
    act(() => {
      vi.advanceTimersByTime(BLUR_CLOSE_DELAY_MS);
    });
    expect(getNav().hidden).toBe(false);
  });

  it("keeps bottom nav hidden without flashing when focus moves directly between two text inputs", () => {
    mockPointerCoarse(true);
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <form>
          <input type="text" aria-label="First field" />
          <input type="email" aria-label="Second field" />
        </form>
      </ManagerShell>,
    );

    const getNav = () =>
      document.querySelector('nav[aria-label="Manager mobile navigation"]') as HTMLElement;
    const first = screen.getByLabelText("First field");
    const second = screen.getByLabelText("Second field");

    fireEvent.focusIn(first);
    expect(getNav().hidden).toBe(true);

    // Simulate direct focus transition: focusOut on first with relatedTarget = second
    fireEvent.focusOut(first, { relatedTarget: second });
    expect(getNav().hidden).toBe(true);
    fireEvent.focusIn(second);
    expect(getNav().hidden).toBe(true);
  });

  it("keeps bottom nav visible when focusing non-text controls on touch devices", () => {
    mockPointerCoarse(true);
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <div>
          <button type="button">Save</button>
          <input type="checkbox" aria-label="Active" />
          <input type="radio" aria-label="Option A" />
          <select aria-label="Category">
            <option value="a">A</option>
          </select>
        </div>
      </ManagerShell>,
    );

    const getNav = () =>
      document.querySelector('nav[aria-label="Manager mobile navigation"]') as HTMLElement;

    fireEvent.focusIn(screen.getByRole("button", { name: "Save" }));
    expect(getNav().hidden).toBe(false);

    fireEvent.focusIn(screen.getByLabelText("Active"));
    expect(getNav().hidden).toBe(false);

    fireEvent.focusIn(screen.getByLabelText("Option A"));
    expect(getNav().hidden).toBe(false);

    fireEvent.focusIn(screen.getByLabelText("Category"));
    expect(getNav().hidden).toBe(false);
  });

  it("keeps bottom nav visible on desktop fine-pointer devices without visualViewport shrink", () => {
    mockPointerCoarse(false);
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 900,
    });
    mockVisualViewport(900);

    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <input type="text" aria-label="Desktop search" />
      </ManagerShell>,
    );

    const getNav = () =>
      document.querySelector('nav[aria-label="Manager mobile navigation"]') as HTMLElement;

    fireEvent.focusIn(screen.getByLabelText("Desktop search"));
    expect(getNav().hidden).toBe(false);
    expect(screen.getByRole("navigation", { name: /Manager mobile navigation/i })).toBeDefined();
  });

  it("detects keyboard via visualViewport shrink even when pointer is fine, and restores when viewport expands", () => {
    mockPointerCoarse(false);
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 844,
    });
    const vv = mockVisualViewport(844);

    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <input type="tel" aria-label="Phone" />
      </ManagerShell>,
    );

    const getNav = () =>
      document.querySelector('nav[aria-label="Manager mobile navigation"]') as HTMLElement;

    const phone = screen.getByLabelText("Phone");
    phone.focus();
    fireEvent.focusIn(phone);
    expect(getNav().hidden).toBe(false);

    act(() => {
      vv.setHeight(500);
    });
    expect(getNav().hidden).toBe(true);

    act(() => {
      vv.setHeight(844);
    });
    expect(getNav().hidden).toBe(false);
  });

  it("keeps primary submit ActionBar reachable and unfixed when keyboard is open", () => {
    mockPointerCoarse(true);
    render(
      <ManagerShell navDict={enDictionary.nav} quickAddDict={enDictionary.quickAdd}>
        <form>
          <input type="text" aria-label="Business name" />
          <ActionBar data-testid="form-action-bar">
            <button type="submit">Save changes</button>
          </ActionBar>
        </form>
      </ManagerShell>,
    );

    const bar = screen.getByTestId("form-action-bar");
    const submitBtn = screen.getByRole("button", { name: "Save changes" });
    expect(bar.className).toContain("fixed");

    fireEvent.focusIn(screen.getByLabelText("Business name"));
    expect(bar.getAttribute("data-keyboard-open")).toBe("true");
    expect(bar.className).toContain("static");
    expect(bar.className).not.toMatch(/\bfixed\b/);
    expect(submitBtn).toBeDefined();
  });
});
