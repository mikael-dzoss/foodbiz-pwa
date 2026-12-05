import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressSuggestion } from "@/domain/address-suggestion";
import { getDictionary } from "@/domain/i18n";
import { Field } from "@/components/ui/field";
import { AddressAutocomplete } from "../components/address-autocomplete";

const enDict = getDictionary("en").storefront;

const sampleSuggestions: AddressSuggestion[] = [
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
];

function Harness({
  initialValue = "",
  onSelectSuggestion,
}: {
  initialValue?: string;
  onSelectSuggestion?: (s: AddressSuggestion) => void;
}) {
  const [address, setAddress] = useState(initialValue);
  const [postcode, setPostcode] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      <AddressAutocomplete
        value={address}
        onValueChange={setAddress}
        onSelectSuggestion={(suggestion) => {
          setAddress(suggestion.label);
          setPostcode(suggestion.postcode);
          onSelectSuggestion?.(suggestion);
        }}
        labels={{
          suggestionsLabel: enDict.addressSuggestionsLabel,
          noSuggestions: enDict.addressNoSuggestions,
          countSingular: enDict.addressSuggestionsCountSingular,
          countPlural: enDict.addressSuggestionsCountPlural,
        }}
        data-testid="checkout-address-input"
      />
      <input
        data-testid="postcode-mirror"
        value={postcode}
        onChange={(e) => setPostcode(e.target.value)}
      />
    </form>
  );
}

describe("AddressAutocomplete", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("debounces ~250ms, skips queries under 3 chars, and does not fetch on initial mount", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ suggestions: sampleSuggestions }), { status: 200 }),
    );

    render(<Harness initialValue="10 Rue de Rivoli" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const input = screen.getByRole("combobox");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(input.getAttribute("autocomplete")).toBe("off");

    // Under 3 chars -> no fetch
    fireEvent.change(input, { target: { value: "8 " } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // 3+ chars -> waits ~250ms before fetching
    fireEvent.change(input, { target: { value: "8 rue" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/address-suggestions?q=8%20rue");
  });

  it("aborts stale requests when the user keeps typing", async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_url, init) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise(() => {
        // Never resolves for first request
      });
    });

    render(<Harness />);
    const input = screen.getByRole("combobox");

    fireEvent.change(input, { target: { value: "8 rue" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ suggestions: sampleSuggestions }), { status: 200 }),
    );

    fireEvent.change(input, { target: { value: "8 rue de" } });
    expect(signals[0]?.aborted).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("listbox")).toBeDefined();
  });

  it("supports ARIA 1.2 keyboard navigation, selection fills address + postcode, and Escape closes without propagating", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ suggestions: sampleSuggestions }), { status: 200 }),
    );
    const parentKeyDown = vi.fn();
    const onSelect = vi.fn();

    render(
      <div onKeyDown={parentKeyDown}>
        <Harness onSelectSuggestion={onSelect} />
      </div>,
    );

    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "8 rue" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(input.getAttribute("aria-expanded")).toBe("true");
    const listbox = screen.getByRole("listbox");
    expect(input.getAttribute("aria-controls")).toBe(listbox.id);

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0]?.className).toContain("min-h-11");
    expect(screen.getByTestId("address-suggestions-status").textContent).toBe(
      "2 suggestions available",
    );

    // ArrowDown highlights first option, ArrowDown highlights second, ArrowUp goes back to first
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(options[1]?.id);
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]?.id);

    // Escape closes listbox and stops propagation so parent dialogs stay open
    parentKeyDown.mockClear();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(input.getAttribute("aria-activedescendant")).toBeNull();
    expect(parentKeyDown).not.toHaveBeenCalled();

    // ArrowDown re-opens existing suggestions, Enter selects highlighted option without submitting
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeDefined();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith(sampleSuggestions[1]);
    expect(input.value).toBe("10 Rue de Rivoli 75004 Paris");
    expect((screen.getByTestId("postcode-mirror") as HTMLInputElement).value).toBe("75004");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("supports pointer selection with mousedown + click and closes on blur", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ suggestions: sampleSuggestions }), { status: 200 }),
    );
    const onSelect = vi.fn();
    const onBlur = vi.fn();

    render(
      <div>
        <AddressAutocomplete
          value="8 rue"
          onValueChange={vi.fn()}
          onSelectSuggestion={onSelect}
          onBlur={onBlur}
          labels={{
            suggestionsLabel: enDict.addressSuggestionsLabel,
            noSuggestions: enDict.addressNoSuggestions,
            countSingular: enDict.addressSuggestionsCountSingular,
            countPlural: enDict.addressSuggestionsCountPlural,
          }}
          data-testid="checkout-address-input"
        />
        <button type="button">Outside</button>
      </div>,
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "8 rue de" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    const firstOption = screen.getByTestId("address-suggestion-option-0");
    const mouseDownEvent = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    firstOption.dispatchEvent(mouseDownEvent);
    expect(mouseDownEvent.defaultPrevented).toBe(true);

    fireEvent.click(firstOption);
    expect(onSelect).toHaveBeenCalledWith(sampleSuggestions[0]);
    expect(screen.queryByRole("listbox")).toBeNull();

    // Blur forwards to parent onBlur handler
    fireEvent.blur(input, { relatedTarget: screen.getByRole("button", { name: "Outside" }) });
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("announces and shows 'No suggestions' tied to input via aria-describedby", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ suggestions: [] }), { status: 200 }),
    );

    const { container } = render(
      <main>
        <h1>Checkout</h1>
        <Field label={enDict.deliveryAddress} hint="Include building if needed">
          {(control) => (
            <AddressAutocomplete
              {...control}
              value=""
              onValueChange={vi.fn()}
              onSelectSuggestion={vi.fn()}
              labels={{
                suggestionsLabel: enDict.addressSuggestionsLabel,
                noSuggestions: enDict.addressNoSuggestions,
                countSingular: enDict.addressSuggestionsCountSingular,
                countPlural: enDict.addressSuggestionsCountPlural,
              }}
              data-testid="checkout-address-input"
            />
          )}
        </Field>
      </main>,
    );
    const input = screen.getByRole("combobox");
    const initialDescribedBy = input.getAttribute("aria-describedby") ?? "";
    expect(initialDescribedBy).toBeTruthy();

    fireEvent.change(input, { target: { value: "xyz unknown" } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(screen.queryByRole("listbox")).toBeNull();
    const emptyEl = screen.getByTestId("address-suggestions-empty");
    expect(emptyEl.textContent).toBe("No suggestions");
    expect(emptyEl.id).toBeTruthy();
    expect((input.getAttribute("aria-describedby") ?? "").split(/\s+/)).toEqual(
      expect.arrayContaining([initialDescribedBy, emptyEl.id]),
    );
    expect(screen.getByTestId("address-suggestions-status").textContent).toBe("No suggestions");

    vi.useRealTimers();
    const axeResults = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(axeResults.violations).toEqual([]);

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("address-suggestions-empty")).toBeNull();
    expect(input.getAttribute("aria-describedby")).toBe(initialDescribedBy);
  });

  it("clears stale suggestions and live announcement on input change so ArrowDown does not reopen old results and identical counts re-announce", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ suggestions: sampleSuggestions }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ suggestions: sampleSuggestions }), { status: 200 }),
      );

    render(<Harness />);
    const input = screen.getByRole("combobox");
    const status = screen.getByTestId("address-suggestions-status");

    fireEvent.change(input, { target: { value: "8 rue" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(screen.getByRole("listbox")).toBeDefined();
    expect(status.textContent).toBe("2 suggestions available");

    // Typing a new >= 3-char query clears announcement and stale suggestions during debounce
    fireEvent.change(input, { target: { value: "10 rue" } });
    expect(status.textContent).toBe("");
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.queryByRole("listbox")).toBeNull();

    // New fetch with the same count re-populates the live announcement
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(screen.getByRole("listbox")).toBeDefined();
    expect(status.textContent).toBe("2 suggestions available");

    // Deleting below 3 chars also clears stale suggestions so ArrowDown cannot reopen them
    fireEvent.change(input, { target: { value: "10" } });
    expect(status.textContent).toBe("");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("behaves as a plain input with no error message when the request fails or returns non-200", async () => {
    fetchMock.mockRejectedValueOnce(new Error("Network error"));

    render(<Harness />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "8 rue libre" } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(input.value).toBe("8 rue libre");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByTestId("address-suggestions-empty")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("address-suggestions-status").textContent).toBe("");

    // Also on 429 / 500
    fetchMock.mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    fireEvent.change(input, { target: { value: "8 rue libre 2" } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(input.value).toBe("8 rue libre 2");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByTestId("address-suggestions-empty")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes on Tab and outside pointerdown, and passes axe-core WCAG 2.2 AA when closed and expanded", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ suggestions: sampleSuggestions }), { status: 200 }),
    );

    const { container } = render(
      <main>
        <h1>Checkout</h1>
        <Field label={enDict.deliveryAddress} required>
          {(control) => (
            <AddressAutocomplete
              {...control}
              value="8 rue"
              onValueChange={vi.fn()}
              onSelectSuggestion={vi.fn()}
              labels={{
                suggestionsLabel: enDict.addressSuggestionsLabel,
                noSuggestions: enDict.addressNoSuggestions,
                countSingular: enDict.addressSuggestionsCountSingular,
                countPlural: enDict.addressSuggestionsCountPlural,
              }}
              data-testid="checkout-address-input"
            />
          )}
        </Field>
      </main>,
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "8 rue de" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(screen.getByRole("listbox")).toBeDefined();

    // Switch back to real timers so axe-core completes asynchronously.
    vi.useRealTimers();
    const expandedAxe = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(expandedAxe.violations).toEqual([]);

    // Outside pointerdown closes
    fireEvent(document, new Event("pointerdown", { bubbles: true }));
    expect(screen.queryByRole("listbox")).toBeNull();

    // Re-open with ArrowDown then close with Tab
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeDefined();
    fireEvent.keyDown(input, { key: "Tab" });
    expect(screen.queryByRole("listbox")).toBeNull();

    const collapsedAxe = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(collapsedAxe.violations).toEqual([]);
  });
});
