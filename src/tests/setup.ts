import { afterEach, vi } from "vitest";
import { cleanup, configure } from "@testing-library/react";

// waitFor/findBy return as soon as they pass; the 1 s default only bites on a loaded machine
// (parallel worktrees, CI), where it made settings and checkout tests flaky (#325, #422).
configure({ asyncUtilTimeout: 3000 });

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

if (typeof window !== "undefined" && window.CustomEvent) {
  globalThis.CustomEvent = window.CustomEvent;
}

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

// The manager locale reads a request cookie: render tests default to English (override per test).
vi.mock("@/lib/i18n/manager-locale", () => ({
  getManagerLocale: vi.fn(async () => "en"),
}));

afterEach(() => {
  cleanup();
});
