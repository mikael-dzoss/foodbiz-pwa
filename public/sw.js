const CACHE_NAME = "foodbiz-static-v1";
const OFFLINE_PAGES = ["/en/offline", "/fr/offline"];
const PWA_ICONS = [
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/icon.svg",
];
const STATIC_PREFIXES = ["/_next/static/", "/icons/"];
const BLOCKED_PREFIXES = ["/manage", "/api/", "/auth/", "/en/order/", "/fr/order/", "/sw.js"];
const BLOCKED_PATHS = new Set(["/en/checkout", "/fr/checkout", "/en/cart", "/fr/cart"]);
const ACTION_HEADERS = ["Next-Action", "RSC", "Next-Router-State-Tree"];
const STATIC_ASSET_PATTERN = /(?:src|href)=["'](\/_next\/static\/[^"']+)["']/g;

function sameOrigin(url) {
  return url.origin === self.location.origin;
}

function blockedPath(pathname) {
  return (
    BLOCKED_PATHS.has(pathname) || BLOCKED_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

function allowedCachePath(pathname) {
  return (
    OFFLINE_PAGES.includes(pathname) ||
    STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

function cacheableRequest(request) {
  const url = new URL(request.url);
  return (
    request.method === "GET" &&
    sameOrigin(url) &&
    allowedCachePath(url.pathname) &&
    !blockedPath(url.pathname) &&
    !url.searchParams.has("_rsc") &&
    !ACTION_HEADERS.some((header) => request.headers.has(header)) &&
    !request.headers.has("Authorization")
  );
}

function cacheableResponse(response, request) {
  const cacheControl = response.headers.get("Cache-Control")?.toLowerCase() ?? "";
  const vary = response.headers.get("Vary")?.toLowerCase() ?? "";
  let responseUrl;
  try {
    if (!response.url) return false;
    responseUrl = new URL(response.url);
  } catch {
    return false;
  }
  return (
    cacheableRequest(request) &&
    response.type === "basic" &&
    !response.redirected &&
    sameOrigin(responseUrl) &&
    allowedCachePath(responseUrl.pathname) &&
    !blockedPath(responseUrl.pathname) &&
    response.status === 200 &&
    // Browsers hide Set-Cookie; this remains a defense for exposed/synthetic responses.
    !response.headers.has("Set-Cookie") &&
    !/(^|[\s,])(private|no-store)(?=[\s,=]|$)/i.test(cacheControl) &&
    !vary.split(",").some((header) => ["cookie", "authorization", "*"].includes(header.trim()))
  );
}

function staticAsset(url) {
  return STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

async function fetchAndCache(cache, url) {
  const request = new Request(url, {
    cache: "reload",
    credentials: "omit",
    redirect: "error",
  });
  const response = await fetch(request);
  if (!cacheableResponse(response, request)) throw new Error(`Cannot cache ${url}`);
  await cache.put(request, response.clone());
  return response;
}

function extractStaticAssets(html) {
  const assets = new Set();
  for (const match of html.matchAll(STATIC_ASSET_PATTERN)) {
    const url = new URL(match[1], self.location.origin);
    if (sameOrigin(url) && staticAsset(url)) assets.add(url.href);
  }
  return [...assets];
}

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  const pageAssets = [];
  for (const path of OFFLINE_PAGES) {
    const response = await fetchAndCache(cache, new URL(path, self.location.origin));
    pageAssets.push(...extractStaticAssets(await response.clone().text()));
  }
  await Promise.all(
    PWA_ICONS.map((url) => fetchAndCache(cache, new URL(url, self.location.origin))),
  );
  await Promise.allSettled(
    [...new Set(pageAssets)].map((url) => fetchAndCache(cache, new URL(url, self.location.origin))),
  );
}

function offlinePath(requestUrl) {
  const { pathname } = requestUrl;
  if (pathname === "/fr" || pathname.startsWith("/fr/")) return "/fr/offline";
  if (pathname === "/en" || pathname.startsWith("/en/")) return "/en/offline";
  return self.navigator.language?.toLowerCase().startsWith("fr") ? "/fr/offline" : "/en/offline";
}

async function networkNavigation(request) {
  try {
    return await fetch(request, { cache: "no-store" });
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const fallback = await cache.match(
      new URL(offlinePath(new URL(request.url)), self.location.origin),
    );
    return (
      fallback ??
      new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } })
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (cacheableResponse(response, request)) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("foodbiz-") && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (!sameOrigin(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkNavigation(request));
    return;
  }

  if (!cacheableRequest(request)) return;
  event.respondWith(cacheFirst(request));
});

self.addEventListener("message", (event) => {
  const sourceUrl = event.source?.url;
  const data = event.data;
  if (
    !sourceUrl ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== 1 ||
    data.type !== "SKIP_WAITING"
  ) {
    return;
  }
  try {
    if (new URL(sourceUrl).origin === self.location.origin) void self.skipWaiting();
  } catch {
    // Ignore malformed client URLs.
  }
});
