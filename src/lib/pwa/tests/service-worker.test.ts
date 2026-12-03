import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const workerSource = readFileSync("public/sw.js", "utf8");

const requestUrl = (request: RequestInfo | URL) =>
  new URL(typeof request === "string" || request instanceof URL ? String(request) : request.url)
    .href;

class MemoryCache {
  readonly entries = new Map<string, Response>();

  async put(request: RequestInfo | URL, response: Response) {
    this.entries.set(requestUrl(request), response.clone());
  }

  async match(request: RequestInfo | URL) {
    return this.entries.get(requestUrl(request))?.clone();
  }
}

class MemoryCacheStorage {
  readonly caches = new Map<string, MemoryCache>();

  async open(name: string) {
    const existing = this.caches.get(name);
    if (existing) return existing;
    const cache = new MemoryCache();
    this.caches.set(name, cache);
    return cache;
  }

  async keys() {
    return [...this.caches.keys()];
  }

  async delete(name: string) {
    return this.caches.delete(name);
  }
}

interface ExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerHarness {
  caches: MemoryCacheStorage;
  listeners: Map<string, (event: never) => void>;
  skipWaiting: ReturnType<typeof vi.fn>;
  claim: ReturnType<typeof vi.fn>;
  setOffline(offline: boolean): void;
  dispatchInstall(): Promise<void>;
  dispatchActivate(): Promise<void>;
  dispatchFetch(request: Request): Promise<Response | undefined>;
  dispatchMessage(data: unknown, source: { url: string } | null): void;
  cachedUrls(): string[];
}

function createHarness(): WorkerHarness {
  const caches = new MemoryCacheStorage();
  const listeners = new Map<string, (event: never) => void>();
  const skipWaiting = vi.fn(async () => undefined);
  const claim = vi.fn(async () => undefined);
  let offline = false;

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(requestUrl(input));
    if (offline) throw new TypeError("Failed to fetch");
    if (url.pathname === "/en/offline") {
      return new Response(
        '<link rel="stylesheet" href="/_next/static/css/offline.css"><script src="/_next/static/chunks/offline-en.js"></script>',
        { status: 200, headers: { "Content-Type": "text/html" } },
      );
    }
    if (url.pathname === "/fr/offline") {
      return new Response(
        '<link rel="stylesheet" href="/_next/static/css/offline.css"><script src="/_next/static/chunks/offline-fr.js"></script>',
        { status: 200, headers: { "Content-Type": "text/html" } },
      );
    }
    if (url.pathname === "/_next/static/private.js") {
      return new Response("private", {
        status: 200,
        headers: { "Set-Cookie": "sb-token=secret" },
      });
    }
    if (url.pathname === "/_next/static/private-control.js") {
      return new Response("private", {
        status: 200,
        headers: { "Cache-Control": "private, max-age=600" },
      });
    }
    if (url.pathname === "/_next/static/no-store.js") {
      return new Response("no-store", {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (url.pathname === "/_next/static/cookie-vary.js") {
      return new Response("cookie-vary", {
        status: 200,
        headers: { Vary: "Accept-Encoding, Cookie" },
      });
    }
    if (url.pathname === "/_next/static/unavailable.js") {
      return new Response("unavailable", { status: 503 });
    }
    return new Response(url.pathname, { status: 200 });
  });

  const scope: Record<string, unknown> = {
    URL,
    Request,
    Response,
    Headers,
    Promise,
    caches,
    fetch: fetchMock,
    clients: { claim },
    location: new URL("https://foodbiz.test/sw.js"),
    navigator: { language: "en-GB" },
    skipWaiting,
    addEventListener(type: string, listener: (event: never) => void) {
      listeners.set(type, listener);
    },
  };
  scope.self = scope;
  runInContext(workerSource, createContext(scope));

  async function dispatchExtendable(type: "install" | "activate") {
    const pending: Promise<unknown>[] = [];
    const event: ExtendableEvent = {
      waitUntil(promise) {
        pending.push(promise);
      },
    };
    listeners.get(type)?.(event as never);
    await Promise.all(pending);
  }

  return {
    caches,
    listeners,
    skipWaiting,
    claim,
    setOffline(value) {
      offline = value;
    },
    dispatchInstall: () => dispatchExtendable("install"),
    dispatchActivate: () => dispatchExtendable("activate"),
    async dispatchFetch(request) {
      let response: Promise<Response> | undefined;
      const pending: Promise<unknown>[] = [];
      listeners.get("fetch")?.({
        request,
        respondWith(result: Promise<Response>) {
          response = result;
        },
        waitUntil(promise: Promise<unknown>) {
          pending.push(promise);
        },
      } as never);
      await Promise.all(pending);
      return response ? await response : undefined;
    },
    dispatchMessage(data, source) {
      listeners.get("message")?.({ data, source } as never);
    },
    cachedUrls() {
      return [...caches.caches.values()].flatMap((cache) => [...cache.entries.keys()]);
    },
  };
}

describe("service worker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("precaches localized offline pages, icons, and their referenced static assets", async () => {
    const worker = createHarness();
    await worker.dispatchInstall();

    expect(worker.cachedUrls()).toEqual(
      expect.arrayContaining([
        "https://foodbiz.test/en/offline",
        "https://foodbiz.test/fr/offline",
        "https://foodbiz.test/icons/icon-192.png",
        "https://foodbiz.test/icons/icon-512.png",
        "https://foodbiz.test/icons/icon-maskable-512.png",
        "https://foodbiz.test/icons/icon.svg",
        "https://foodbiz.test/_next/static/css/offline.css",
        "https://foodbiz.test/_next/static/chunks/offline-en.js",
        "https://foodbiz.test/_next/static/chunks/offline-fr.js",
      ]),
    );
  });

  it("never stores manager, API, action, RSC, cross-origin, or authenticated responses", async () => {
    const worker = createHarness();
    await worker.dispatchInstall();
    const before = worker.cachedUrls();

    const requests = [
      new Request("https://foodbiz.test/manage"),
      new Request("https://foodbiz.test/manage/orders"),
      new Request("https://foodbiz.test/api/health"),
      new Request("https://foodbiz.test/_next/static/action.js", {
        headers: { "Next-Action": "action-id" },
      }),
      new Request("https://foodbiz.test/_next/static/flight.js", {
        headers: { RSC: "1" },
      }),
      new Request("https://foodbiz.test/_next/static/router-state.js", {
        headers: { "Next-Router-State-Tree": "state" },
      }),
      new Request("https://foodbiz.test/_next/static/rsc.js?_rsc=flight"),
      new Request("https://xxx.supabase.co/rest/v1/orders"),
      new Request("https://foodbiz.test/_next/static/authorization.js", {
        headers: { Authorization: "Bearer secret" },
      }),
      new Request("https://foodbiz.test/_next/static/cookie.js", {
        headers: { Cookie: "sb-token=secret" },
      }),
      new Request("https://foodbiz.test/_next/static/private.js"),
      new Request("https://foodbiz.test/_next/static/private-control.js"),
      new Request("https://foodbiz.test/_next/static/no-store.js"),
      new Request("https://foodbiz.test/_next/static/cookie-vary.js"),
      new Request("https://foodbiz.test/_next/static/unavailable.js"),
      new Request("https://foodbiz.test/auth/callback"),
      new Request("https://foodbiz.test/en/order/token"),
      new Request("https://foodbiz.test/en/checkout"),
      new Request("https://foodbiz.test/fr/cart"),
      new Request("https://foodbiz.test/sw.js"),
      new Request("https://foodbiz.test/en/cart", { method: "POST" }),
    ];

    await Promise.all(requests.map((request) => worker.dispatchFetch(request)));

    expect(worker.cachedUrls()).toEqual(before);
  });

  it("uses localized offline fallbacks for failed public and manager navigations", async () => {
    const worker = createHarness();
    await worker.dispatchInstall();
    worker.setOffline(true);

    const navigate = (url: string) => {
      const request = new Request(url);
      Object.defineProperty(request, "mode", { value: "navigate" });
      return request;
    };
    const en = await worker.dispatchFetch(navigate("https://foodbiz.test/en"));
    const fr = await worker.dispatchFetch(navigate("https://foodbiz.test/fr/cart"));
    const manager = await worker.dispatchFetch(navigate("https://foodbiz.test/manage/orders"));

    expect(en && (await en.text())).toContain("offline-en.js");
    expect(fr && (await fr.text())).toContain("offline-fr.js");
    expect(manager && (await manager.text())).toContain("offline-en.js");
    expect(worker.cachedUrls().some((url) => url.includes("/manage"))).toBe(false);
  });

  it("only skips waiting for a valid same-origin client message", () => {
    const worker = createHarness();

    worker.dispatchMessage({ type: "SKIP_WAITING" }, { url: "https://evil.test/" });
    worker.dispatchMessage({ type: "OTHER" }, { url: "https://foodbiz.test/en" });
    expect(worker.skipWaiting).not.toHaveBeenCalled();

    worker.dispatchMessage({ type: "SKIP_WAITING" }, { url: "https://foodbiz.test/en" });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it("deletes old FoodBiz caches and claims clients on activation", async () => {
    const worker = createHarness();
    await worker.caches.open("foodbiz-old");
    await worker.caches.open("foodbiz-static-v1");
    await worker.dispatchActivate();

    expect(await worker.caches.keys()).toEqual(["foodbiz-static-v1"]);
    expect(worker.claim).toHaveBeenCalledTimes(1);
  });
});
