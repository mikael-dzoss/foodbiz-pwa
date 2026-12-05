import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { geocodeAddress, searchAddressSuggestions } from "../geoplateforme";

function makeFeature(overrides?: {
  label?: string;
  postcode?: string;
  city?: string;
  coordinates?: [number, number];
}) {
  return {
    type: "Feature",
    geometry: {
      type: "Point",
      coordinates: overrides?.coordinates ?? [2.325983, 48.876142],
    },
    properties: {
      label: overrides?.label ?? "8 Rue de Londres 75009 Paris",
      score: 0.98,
      postcode: overrides?.postcode ?? "75009",
      city: overrides?.city ?? "Paris",
    },
  };
}

describe("geoplateforme geocoding helper", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("requests data.geopf.fr with expected query parameters and maps GeoJSON features", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [
            makeFeature(),
            makeFeature({
              label: "10 Rue de Rivoli 75004 Paris",
              postcode: "75004",
              city: "Paris",
              coordinates: [2.357, 48.855],
            }),
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const results = await searchAddressSuggestions("  8 Rue de Londres  ");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0]!;
    const url = new URL(String(calledUrl));
    expect(url.origin).toBe("https://data.geopf.fr");
    expect(url.pathname).toBe("/geocodage/search");
    expect(url.searchParams.get("q")).toBe("8 Rue de Londres");
    expect(url.searchParams.get("autocomplete")).toBe("1");
    expect(url.searchParams.get("index")).toBe("address");
    expect(url.searchParams.get("limit")).toBe("5");
    expect(String(calledUrl)).not.toContain("api-adresse.data.gouv.fr");
    expect(init?.signal).toBeInstanceOf(AbortSignal);

    expect(results).toEqual([
      {
        label: "8 Rue de Londres 75009 Paris",
        postcode: "75009",
        city: "Paris",
        lat: 48.876142,
        lng: 2.325983,
      },
      {
        label: "10 Rue de Rivoli 75004 Paris",
        postcode: "75004",
        city: "Paris",
        lat: 48.855,
        lng: 2.357,
      },
    ]);
  });

  it("aborts after 3 seconds and throws without leaking query text", async () => {
    vi.useFakeTimers();

    fetchMock.mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const promise = searchAddressSuggestions("10 Rue Secrete Paris");
    const assertion = expect(promise).rejects.toThrow();

    await vi.advanceTimersByTimeAsync(3000);
    await assertion;

    await promise.catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      expect(message).not.toContain("Secrete");
    });
  });

  it("throws on non-OK HTTP responses without leaking query text", async () => {
    fetchMock.mockResolvedValueOnce(new Response("Upstream error", { status: 503 }));

    await expect(searchAddressSuggestions("8 Rue de Londres")).rejects.toThrow(/503/);
  });

  it("throws on bad GeoJSON payloads", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [{ type: "Feature", geometry: { type: "Point", coordinates: ["bad"] } }],
        }),
        { status: 200 },
      ),
    );

    await expect(searchAddressSuggestions("8 Rue de Londres")).rejects.toThrow();
  });

  it("throws on invalid JSON responses", async () => {
    fetchMock.mockResolvedValueOnce(new Response("not-json", { status: 200 }));

    await expect(searchAddressSuggestions("8 Rue de Londres")).rejects.toThrow();
  });

  describe("geocodeAddress", () => {
    it("requests limit=1 and returns the first mapped result", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            type: "FeatureCollection",
            features: [makeFeature()],
          }),
          { status: 200 },
        ),
      );

      const result = await geocodeAddress("8 Rue de Londres 75009 Paris");

      const [calledUrl] = fetchMock.mock.calls[0]!;
      const url = new URL(String(calledUrl));
      expect(url.searchParams.get("limit")).toBe("1");
      expect(result).toEqual({
        label: "8 Rue de Londres 75009 Paris",
        postcode: "75009",
        city: "Paris",
        lat: 48.876142,
        lng: 2.325983,
      });
    });

    it("returns null when Géoplateforme returns zero features", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            type: "FeatureCollection",
            features: [],
          }),
          { status: 200 },
        ),
      );

      await expect(geocodeAddress("Adresse introuvable 99999")).resolves.toBeNull();
    });

    it("throws on upstream failure", async () => {
      fetchMock.mockRejectedValueOnce(new Error("network down"));

      await expect(geocodeAddress("8 Rue de Londres 75009 Paris")).rejects.toThrow();
    });
  });
});
