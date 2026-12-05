"use client";

import * as React from "react";
import { MapPin } from "lucide-react";
import {
  ADDRESS_SUGGESTION_MAX_QUERY_LENGTH,
  ADDRESS_SUGGESTION_MIN_QUERY_LENGTH,
  addressSuggestionsResponseSchema,
  type AddressSuggestion,
} from "@/domain/address-suggestion";
import { interpolate } from "@/domain/i18n/format";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const AUTOCOMPLETE_DEBOUNCE_MS = 250;

export interface AddressAutocompleteLabels {
  suggestionsLabel: string;
  noSuggestions: string;
  countSingular: string;
  countPlural: string;
}

export interface AddressAutocompleteProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "role"
> {
  value: string;
  onValueChange: (value: string) => void;
  onSelectSuggestion: (suggestion: AddressSuggestion) => void;
  labels: AddressAutocompleteLabels;
  error?: boolean;
  "data-testid"?: string;
}

type PopupState = "closed" | "options" | "empty";

/**
 * ARIA 1.2 combobox input for French delivery address autocomplete backed by `/api/address-suggestions`.
 * Debounces typing, aborts stale requests, supports keyboard navigation, and degrades silently to a
 * plain text input on network or server errors.
 */
export const AddressAutocomplete = React.forwardRef<HTMLInputElement, AddressAutocompleteProps>(
  (
    {
      value,
      onValueChange,
      onSelectSuggestion,
      labels,
      error,
      autoComplete,
      "aria-describedby": ariaDescribedBy,
      onBlur,
      onKeyDown,
      className,
      "data-testid": testId,
      ...inputProps
    },
    ref,
  ) => {
    const baseId = React.useId();
    const listboxId = `${baseId}-listbox`;
    const labelId = `${baseId}-label`;
    const emptyStatusId = `${baseId}-empty`;
    const optionId = (index: number) => `${baseId}-option-${index}`;

    const containerRef = React.useRef<HTMLDivElement>(null);
    const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const abortControllerRef = React.useRef<AbortController | null>(null);

    const [suggestions, setSuggestions] = React.useState<AddressSuggestion[]>([]);
    const [popupState, setPopupState] = React.useState<PopupState>("closed");
    const [activeIndex, setActiveIndex] = React.useState<number>(-1);
    const [announcement, setAnnouncement] = React.useState<string>("");

    const cancelPendingFetch = React.useCallback(() => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    }, []);

    React.useEffect(() => cancelPendingFetch, [cancelPendingFetch]);

    React.useEffect(() => {
      if (popupState === "closed") return;
      const handlePointerDown = (event: PointerEvent) => {
        if (!containerRef.current?.contains(event.target as Node | null)) {
          setPopupState("closed");
          setActiveIndex(-1);
        }
      };
      document.addEventListener("pointerdown", handlePointerDown);
      return () => document.removeEventListener("pointerdown", handlePointerDown);
    }, [popupState]);

    const closePopup = React.useCallback(() => {
      setPopupState("closed");
      setActiveIndex(-1);
    }, []);

    const resetSuggestions = React.useCallback(() => {
      setSuggestions([]);
      setActiveIndex(-1);
      setPopupState("closed");
      setAnnouncement("");
    }, []);

    const selectSuggestion = React.useCallback(
      (suggestion: AddressSuggestion) => {
        cancelPendingFetch();
        resetSuggestions();
        onSelectSuggestion(suggestion);
      },
      [cancelPendingFetch, onSelectSuggestion, resetSuggestions],
    );

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;
      onValueChange(nextValue);
      cancelPendingFetch();
      resetSuggestions();

      const trimmed = nextValue.trim();
      if (
        trimmed.length < ADDRESS_SUGGESTION_MIN_QUERY_LENGTH ||
        trimmed.length > ADDRESS_SUGGESTION_MAX_QUERY_LENGTH
      ) {
        return;
      }

      debounceTimerRef.current = setTimeout(async () => {
        debounceTimerRef.current = null;
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
          const response = await fetch(
            `/api/address-suggestions?q=${encodeURIComponent(trimmed)}`,
            { signal: controller.signal },
          );
          if (controller.signal.aborted) return;

          if (!response.ok) {
            resetSuggestions();
            return;
          }

          const rawJson: unknown = await response.json();
          if (controller.signal.aborted) return;

          const parsed = addressSuggestionsResponseSchema.safeParse(rawJson);
          if (!parsed.success) {
            resetSuggestions();
            return;
          }

          const nextSuggestions = parsed.data.suggestions;
          setSuggestions(nextSuggestions);
          setActiveIndex(-1);

          if (nextSuggestions.length > 0) {
            setPopupState("options");
            setAnnouncement(
              interpolate(
                nextSuggestions.length === 1 ? labels.countSingular : labels.countPlural,
                { count: nextSuggestions.length },
              ),
            );
          } else {
            setPopupState("empty");
            setAnnouncement(labels.noSuggestions);
          }
        } catch {
          if (!controller.signal.aborted) {
            resetSuggestions();
          }
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
        }
      }, AUTOCOMPLETE_DEBOUNCE_MS);
    };

    const isListOpen = popupState === "options" && suggestions.length > 0;
    const describedBy =
      [ariaDescribedBy, popupState === "empty" ? emptyStatusId : undefined]
        .filter(Boolean)
        .join(" ") || undefined;

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;

      switch (event.key) {
        case "ArrowDown": {
          if (isListOpen) {
            event.preventDefault();
            setActiveIndex((prev) => (prev + 1) % suggestions.length);
          } else if (popupState === "closed" && suggestions.length > 0) {
            event.preventDefault();
            setPopupState("options");
            setActiveIndex(0);
          }
          break;
        }
        case "ArrowUp": {
          if (isListOpen) {
            event.preventDefault();
            setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
          }
          break;
        }
        case "Enter": {
          if (event.nativeEvent.isComposing) return;
          if (isListOpen && activeIndex >= 0 && activeIndex < suggestions.length) {
            event.preventDefault();
            selectSuggestion(suggestions[activeIndex]!);
          }
          break;
        }
        case "Escape": {
          if (popupState !== "closed") {
            event.preventDefault();
            event.stopPropagation();
            event.nativeEvent.stopPropagation();
            closePopup();
          }
          break;
        }
        case "Tab": {
          if (popupState !== "closed") {
            closePopup();
          }
          break;
        }
      }
    };

    const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
      if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
        closePopup();
      }
      onBlur?.(event);
    };

    return (
      <div
        ref={containerRef}
        className="relative w-full"
        data-testid="address-autocomplete-container"
      >
        <Input
          {...inputProps}
          ref={ref}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isListOpen}
          aria-controls={isListOpen ? listboxId : undefined}
          aria-activedescendant={isListOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          aria-describedby={describedBy}
          autoComplete={autoComplete ?? "off"}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          error={error}
          className={className}
          data-testid={testId}
        />

        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sr-only"
          data-testid="address-suggestions-status"
        >
          {announcement}
        </p>

        {isListOpen ? (
          <div
            data-testid="address-suggestions-popover"
            className="border-border bg-card text-card-foreground absolute z-40 mt-1 w-full overflow-hidden rounded-md border shadow-md"
          >
            <p
              id={labelId}
              className="text-label-sm text-muted-foreground border-border/60 border-b px-3 py-1.5"
            >
              {labels.suggestionsLabel}
            </p>
            <ul
              id={listboxId}
              role="listbox"
              aria-labelledby={labelId}
              data-testid="address-suggestions-listbox"
              className="max-h-64 overflow-y-auto overscroll-contain p-1"
            >
              {suggestions.map((suggestion, index) => {
                const isActive = index === activeIndex;
                return (
                  <li
                    key={`${suggestion.label}-${suggestion.lat}-${suggestion.lng}`}
                    id={optionId(index)}
                    role="option"
                    aria-selected={isActive}
                    data-testid={`address-suggestion-option-${index}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectSuggestion(suggestion)}
                    className={cn(
                      "flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-sm px-3 py-2 text-left transition-colors duration-150 select-none motion-reduce:transition-none",
                      isActive
                        ? "bg-primary-soft text-primary-soft-foreground"
                        : "text-card-foreground hover:bg-muted/70 active:bg-muted",
                    )}
                  >
                    <MapPin
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        isActive ? "text-primary-soft-foreground" : "text-muted-foreground",
                      )}
                      aria-hidden="true"
                    />
                    <span className="text-body-sm min-w-0 flex-1 wrap-anywhere">
                      {suggestion.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : popupState === "empty" ? (
          <div
            id={emptyStatusId}
            data-testid="address-suggestions-empty"
            className="border-border bg-card text-muted-foreground text-body-sm absolute z-40 mt-1 w-full rounded-md border px-3 py-3 shadow-md"
          >
            {labels.noSuggestions}
          </div>
        ) : null}
      </div>
    );
  },
);

AddressAutocomplete.displayName = "AddressAutocomplete";
