import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceWorkerManager } from "../service-worker-manager";

const copy = {
  title: "New version available",
  description: "Refresh to use the latest version of FoodBiz.",
  update: "Update",
  later: "Later",
};

class MockWorker extends EventTarget {
  state = "installing";
  postMessage = vi.fn();
}

class MockRegistration extends EventTarget {
  waiting: ServiceWorker | null = null;
  installing: ServiceWorker | null = null;
}

function installServiceWorkerMock(registration = new MockRegistration()) {
  const register = vi.fn(async () => registration as unknown as ServiceWorkerRegistration);
  const container = Object.assign(new EventTarget(), {
    controller: {} as ServiceWorker,
    register,
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: container,
  });
  return { container, register, registration };
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("ServiceWorkerManager", () => {
  it("registers only in production with root scope and uncached worker updates", async () => {
    const { register } = installServiceWorkerMock();
    render(<ServiceWorkerManager copy={copy} />);

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    expect(register).toHaveBeenCalledWith("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
  });

  it("does not register outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { register } = installServiceWorkerMock();
    render(<ServiceWorkerManager copy={copy} />);

    expect(register).not.toHaveBeenCalled();
  });

  it("shows an update prompt when an installed worker is waiting", async () => {
    const { register, registration } = installServiceWorkerMock();
    render(<ServiceWorkerManager copy={copy} />);
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.queryByTestId("sw-update-prompt")).toBeNull();

    const worker = new MockWorker();
    registration.installing = worker as unknown as ServiceWorker;
    registration.dispatchEvent(new Event("updatefound"));
    worker.state = "installed";
    registration.waiting = worker as unknown as ServiceWorker;
    worker.dispatchEvent(new Event("statechange"));

    await waitFor(() => expect(screen.getByRole("status").textContent).toContain(copy.title));
  });

  it("accepts an update, posts SKIP_WAITING, and reloads after controllerchange", async () => {
    const registration = new MockRegistration();
    const worker = new MockWorker();
    registration.waiting = worker as unknown as ServiceWorker;
    const { container } = installServiceWorkerMock(registration);
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    render(<ServiceWorkerManager copy={copy} />);

    fireEvent.click(await screen.findByRole("button", { name: copy.update }));
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("dismisses an update without messaging the worker or reloading", async () => {
    const registration = new MockRegistration();
    const worker = new MockWorker();
    registration.waiting = worker as unknown as ServiceWorker;
    const { container } = installServiceWorkerMock(registration);
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    render(<ServiceWorkerManager copy={copy} />);

    fireEvent.click(await screen.findByRole("button", { name: copy.later }));
    container.dispatchEvent(new Event("controllerchange"));

    expect(screen.queryByTestId("sw-update-prompt")).toBeNull();
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
