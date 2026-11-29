import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  WeeklyHoursEditor,
  createDefaultWeeklyHours,
  detectPresetMode,
} from "../components/opening-hours/weekly-hours-editor";
import {
  insertDefaultRange,
  nextDefaultRange,
} from "../components/opening-hours/day-ranges-editor";
import { dayRangesSchema, type TimeRange, type WeeklyHours } from "@/domain/opening-hours";
import { enDictionary, frDictionary } from "@/domain/i18n";

function ControlledEditor({
  initial,
  locale = "en",
  onChangeSpy,
}: {
  initial: WeeklyHours;
  locale?: "en" | "fr";
  onChangeSpy?: (next: WeeklyHours) => void;
}) {
  const [value, setValue] = useState<WeeklyHours>(initial);
  return (
    <WeeklyHoursEditor
      value={value}
      locale={locale}
      onChange={(next) => {
        setValue(next);
        onChangeSpy?.(next);
      }}
    />
  );
}

describe("WeeklyHoursEditor (#372)", () => {
  it("detects initial preset mode from per-day data", () => {
    expect(detectPresetMode(createDefaultWeeklyHours())).toBe("every_day");
    expect(
      detectPresetMode({
        mon: [{ open: "09:00", close: "18:00" }],
        tue: [{ open: "09:00", close: "18:00" }],
        wed: [{ open: "09:00", close: "18:00" }],
        thu: [{ open: "09:00", close: "18:00" }],
        fri: [{ open: "09:00", close: "18:00" }],
        sat: [{ open: "10:00", close: "14:00" }],
        sun: [{ open: "10:00", close: "14:00" }],
      }),
    ).toBe("weekdays_weekend");
    expect(
      detectPresetMode({
        ...createDefaultWeeklyHours(),
        mon: [],
      }),
    ).toBe("custom");
  });

  it("presets only write per-day WeeklyHours data without mutating input", () => {
    const initial: WeeklyHours = {
      mon: [],
      tue: [{ open: "11:30", close: "14:30" }],
      wed: [{ open: "11:30", close: "14:30" }],
      thu: [{ open: "11:30", close: "14:30" }],
      fri: [{ open: "11:30", close: "22:00" }],
      sat: [{ open: "12:00", close: "16:00" }],
      sun: [],
    };
    const snapshot = structuredClone(initial);
    const spy = vi.fn();

    render(<ControlledEditor initial={initial} onChangeSpy={spy} />);

    // Initial schedule is custom (7 individual day groups)
    expect(screen.getByTestId("preset-custom").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("hours-group-mon")).toBeDefined();
    expect(screen.getByTestId("hours-group-sun")).toBeDefined();

    // Switch to Weekdays + weekend -> writes per-day data
    fireEvent.click(screen.getByTestId("preset-weekdays-weekend"));
    expect(screen.getByTestId("hours-group-weekdays")).toBeDefined();
    expect(screen.getByTestId("hours-group-weekend")).toBeDefined();
    const afterWeekdaysWeekend = spy.mock.lastCall?.[0] as WeeklyHours;
    expect(afterWeekdaysWeekend.mon).toEqual([{ open: "11:30", close: "14:30" }]);
    expect(afterWeekdaysWeekend.fri).toEqual([{ open: "11:30", close: "14:30" }]);
    expect(afterWeekdaysWeekend.sat).toEqual([{ open: "12:00", close: "16:00" }]);
    expect(afterWeekdaysWeekend.sun).toEqual([{ open: "12:00", close: "16:00" }]);

    // Switch to Every day -> copies template to all 7 days
    fireEvent.click(screen.getByTestId("preset-every-day"));
    expect(screen.getByTestId("hours-group-every_day")).toBeDefined();
    const afterEveryDay = spy.mock.lastCall?.[0] as WeeklyHours;
    for (const day of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const) {
      expect(afterEveryDay[day]).toEqual([{ open: "11:30", close: "14:30" }]);
    }

    // Input was never mutated
    expect(initial).toEqual(snapshot);
  });

  it("supports adding up to 3 ranges and removing ranges", () => {
    const spy = vi.fn();
    render(<ControlledEditor initial={createDefaultWeeklyHours()} onChangeSpy={spy} />);

    // Starts with 1 range in every_day mode
    expect(screen.getByTestId("time-open-every_day-0")).toBeDefined();
    expect(screen.getByTestId("add-range-every_day")).toBeDefined();

    // Add 2 more ranges -> total 3 (MAX_RANGES_PER_DAY)
    fireEvent.click(screen.getByTestId("add-range-every_day"));
    fireEvent.click(screen.getByTestId("add-range-every_day"));

    expect(screen.getByTestId("time-open-every_day-2")).toBeDefined();
    expect(screen.queryByTestId("add-range-every_day")).toBeNull();
    expect((spy.mock.lastCall?.[0] as WeeklyHours).mon).toHaveLength(3);

    // Remove range 2 -> back to 2 and Add button reappears
    fireEvent.click(screen.getByTestId("remove-range-every_day-1"));
    expect((spy.mock.lastCall?.[0] as WeeklyHours).mon).toHaveLength(2);
    expect(screen.getByTestId("add-range-every_day")).toBeDefined();
  });

  it("toggles a day/group closed and restores previous ranges when re-opened", () => {
    const initial: WeeklyHours = {
      ...createDefaultWeeklyHours(),
      mon: [{ open: "11:30", close: "15:00" }],
      sun: [],
    };
    const spy = vi.fn();
    render(<ControlledEditor initial={initial} onChangeSpy={spy} />);

    // Toggle Monday closed
    expect(screen.getByTestId("status-mon").textContent).toBe("Open");
    fireEvent.click(screen.getByTestId("toggle-mon"));
    expect(screen.getByTestId("status-mon").textContent).toBe("Closed");
    expect((spy.mock.lastCall?.[0] as WeeklyHours).mon).toEqual([]);
    expect(screen.queryByTestId("time-open-mon-0")).toBeNull();

    // Toggle Monday back open -> restores 11:30–15:00
    fireEvent.click(screen.getByTestId("toggle-mon"));
    expect(screen.getByTestId("status-mon").textContent).toBe("Open");
    expect((spy.mock.lastCall?.[0] as WeeklyHours).mon).toEqual([
      { open: "11:30", close: "15:00" },
    ]);

    // Toggle initially closed Sunday open -> starts with 09:00–18:00 and auto-expands for editing
    expect(screen.getByTestId("status-sun").textContent).toBe("Closed");
    expect(screen.queryByTestId("expand-sun")).toBeNull();
    fireEvent.click(screen.getByTestId("toggle-sun"));
    expect((spy.mock.lastCall?.[0] as WeeklyHours).sun).toEqual([
      { open: "09:00", close: "18:00" },
    ]);
    expect(screen.getByTestId("expand-sun").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("time-open-sun-0")).toBeDefined();
  });

  it("renders all 7 custom days collapsed with summaries and expands a day on click", () => {
    const initial: WeeklyHours = {
      mon: [],
      tue: [
        { open: "11:30", close: "14:30" },
        { open: "18:00", close: "22:00" },
      ],
      wed: [{ open: "11:30", close: "14:30" }],
      thu: [{ open: "11:30", close: "14:30" }],
      fri: [{ open: "18:00", close: "24:00" }],
      sat: [{ open: "12:00", close: "16:00" }],
      sun: [],
    };
    render(<ControlledEditor initial={initial} />);

    for (const day of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) {
      expect(screen.getByTestId(`hours-group-${day}`)).toBeDefined();
    }
    expect(screen.getByTestId("expand-tue").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("summary-tue").textContent).toBe("11:30–14:30 · 18:00–22:00");
    expect(screen.queryByTestId("time-open-tue-0")).toBeNull();

    fireEvent.click(screen.getByTestId("expand-tue"));
    expect(screen.getByTestId("expand-tue").getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByTestId("summary-tue")).toBeNull();
    expect(screen.getByTestId("time-open-tue-0")).toBeDefined();

    fireEvent.click(screen.getByTestId("expand-tue"));
    expect(screen.getByTestId("expand-tue").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("time-open-tue-0")).toBeNull();
  });

  it("restores the previous custom schedule when switching back to Custom", () => {
    const initial: WeeklyHours = {
      ...createDefaultWeeklyHours(),
      mon: [{ open: "11:30", close: "15:00" }],
      sun: [],
    };
    const spy = vi.fn();
    render(<ControlledEditor initial={initial} onChangeSpy={spy} />);
    expect(screen.getByTestId("preset-custom").getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByTestId("preset-every-day"));
    expect((spy.mock.lastCall?.[0] as WeeklyHours).sun.length).toBe(1);

    fireEvent.click(screen.getByTestId("preset-custom"));
    expect(spy.mock.lastCall?.[0]).toEqual(initial);
  });

  it("labels time selects with field, group and range for screen readers", () => {
    render(<ControlledEditor initial={createDefaultWeeklyHours()} />);
    expect(screen.getByLabelText("Open, Every day, range 1")).toBeDefined();
    expect(screen.getByLabelText("Close, Every day, range 1")).toBeDefined();
  });

  it("shows inline validation errors from weeklyHoursSchema for close <= open, overlap, and order", () => {
    const initial: WeeklyHours = {
      mon: [
        { open: "11:30", close: "14:30" },
        { open: "18:00", close: "22:00" },
      ],
      tue: [{ open: "09:00", close: "18:00" }],
      wed: [{ open: "09:00", close: "18:00" }],
      thu: [{ open: "09:00", close: "18:00" }],
      fri: [{ open: "09:00", close: "18:00" }],
      sat: [{ open: "09:00", close: "18:00" }],
      sun: [],
    };
    render(<ControlledEditor initial={initial} />);

    // Expand Monday and make second range overlap first range (14:00 <= 14:30)
    fireEvent.click(screen.getByTestId("expand-mon"));
    const openSecond = screen.getByTestId("time-open-mon-1") as HTMLSelectElement;
    fireEvent.change(openSecond, { target: { value: "14:00" } });
    expect(openSecond.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("range-error-mon-1").textContent).toContain(
      enDictionary.settings.openingHours.errorRangeOverlap,
    );

    // 2. Make second range out of order (08:00 < 14:30)
    fireEvent.change(openSecond, { target: { value: "08:00" } });
    expect(screen.getByTestId("range-error-mon-1").textContent).toContain(
      enDictionary.settings.openingHours.errorRangeOverlap,
    );

    // Fix range 2 back to 18:00 -> error disappears
    fireEvent.change(openSecond, { target: { value: "18:00" } });
    expect(screen.queryByTestId("range-error-mon-1")).toBeNull();

    // 3. Expand Tuesday and open after the 18:00 close (not an overnight close)
    fireEvent.click(screen.getByTestId("expand-tue"));
    const closeTue = screen.getByTestId("time-close-tue-0") as HTMLSelectElement;
    fireEvent.change(screen.getByTestId("time-open-tue-0"), { target: { value: "19:00" } });
    expect(closeTue.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("range-error-tue-0").textContent).toContain(
      enDictionary.settings.openingHours.errorCloseAfterOpen,
    );
  });

  it("keeps at least one range on an open day and moves focus after a remove", async () => {
    const initial: WeeklyHours = {
      ...createDefaultWeeklyHours(),
      mon: [
        { open: "11:30", close: "14:30" },
        { open: "18:00", close: "22:00" },
      ],
      sun: [],
    };
    render(<ControlledEditor initial={initial} />);
    fireEvent.click(screen.getByTestId("expand-mon"));

    fireEvent.click(screen.getByTestId("remove-range-mon-1"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("time-open-mon-0")));
    // The sole range has no Remove button: the day's Switch is the only way to close it.
    expect(screen.queryByTestId("remove-range-mon-0")).toBeNull();
    expect(screen.getByTestId("expand-mon").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("status-mon").textContent).toBe("Open");
  });

  it("lets an invalid day collapse, flags it, and sets aria-controls only while expanded", () => {
    const initial: WeeklyHours = {
      ...createDefaultWeeklyHours(),
      tue: [{ open: "09:00", close: "18:00" }],
      sun: [],
    };
    render(<ControlledEditor initial={initial} />);
    const trigger = screen.getByTestId("expand-tue");
    expect(trigger.getAttribute("aria-controls")).toBeNull();

    fireEvent.click(trigger);
    const panelId = trigger.getAttribute("aria-controls");
    expect(panelId).not.toBeNull();
    expect(document.getElementById(panelId ?? "")).not.toBeNull();
    fireEvent.change(screen.getByTestId("time-close-tue-0"), { target: { value: "08:00" } });

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-controls")).toBeNull();
    expect(screen.queryByTestId("time-close-tue-0")).toBeNull();
    expect(screen.getByTestId("needs-fix-tue").textContent).toBe(
      enDictionary.settings.openingHours.dayNeedsFix,
    );
  });

  it("expands invalid days and focuses the first invalid field when asked to reveal errors", async () => {
    const invalid: WeeklyHours = {
      ...createDefaultWeeklyHours(),
      wed: [{ open: "12:00", close: "10:00" }],
      sun: [],
    };
    const { rerender } = render(
      <WeeklyHoursEditor value={invalid} onChange={() => {}} revealErrorsKey={0} />,
    );
    expect(screen.getByTestId("needs-fix-wed")).toBeDefined();
    expect(screen.queryByTestId("time-close-wed-0")).toBeNull();

    rerender(<WeeklyHoursEditor value={invalid} onChange={() => {}} revealErrorsKey={1} />);
    expect(screen.getByTestId("expand-wed").getAttribute("aria-expanded")).toBe("true");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("time-close-wed-0")),
    );
  });

  it("supports 24:00 close time for overnight shifts and renders French labels", () => {
    const spy = vi.fn();
    render(<ControlledEditor initial={createDefaultWeeklyHours()} locale="fr" onChangeSpy={spy} />);

    expect(screen.getByTestId("preset-every-day").textContent).toBe(
      frDictionary.settings.openingHours.presetEveryDay,
    );

    const closeSelect = screen.getByTestId("time-close-every_day-0") as HTMLSelectElement;
    fireEvent.change(closeSelect, { target: { value: "24:00" } });
    expect((spy.mock.lastCall?.[0] as WeeklyHours).fri).toEqual([
      { open: "09:00", close: "24:00" },
    ]);
    expect(screen.queryByTestId("range-error-every_day-0")).toBeNull();
  });

  it("inserts a valid daytime range before an overnight last range and disables Add when no gap exists", () => {
    const spy = vi.fn();
    const initial: WeeklyHours = {
      mon: [],
      tue: [],
      wed: [],
      thu: [],
      fri: [{ open: "19:00", close: "02:00" }],
      sat: [{ open: "02:15", close: "02:00" }],
      sun: [
        { open: "00:00", close: "18:45" },
        { open: "19:00", close: "02:00" },
      ],
    };
    render(<ControlledEditor initial={initial} onChangeSpy={spy} />);

    // Friday has a daytime gap before 19:00-02:00: Add range inserts before it, producing a valid day.
    fireEvent.click(screen.getByTestId("expand-fri"));
    fireEvent.click(screen.getByTestId("add-range-fri"));
    const nextFri = (spy.mock.lastCall?.[0] as WeeklyHours).fri;
    expect(nextFri).toHaveLength(2);
    expect(nextFri[1]).toEqual({ open: "19:00", close: "02:00" });
    expect(dayRangesSchema.safeParse(nextFri).success).toBe(true);
    expect(screen.queryByTestId("range-error-fri-0")).toBeNull();
    expect(screen.queryByTestId("range-error-fri-1")).toBeNull();

    // Saturday has no gap between Friday's 02:00 spill and 02:15-02:00: Add range is disabled.
    fireEvent.click(screen.getByTestId("expand-sat"));
    expect((screen.getByTestId("add-range-sat") as HTMLButtonElement).disabled).toBe(true);

    // Sunday has no daytime gap at all before 19:00-02:00: Add range is disabled.
    fireEvent.click(screen.getByTestId("expand-sun"));
    expect((screen.getByTestId("add-range-sun") as HTMLButtonElement).disabled).toBe(true);
  });

  it("merges preset group errors across all days in group and focuses the first invalid field (#420)", async () => {
    const invalid: WeeklyHours = {
      mon: [{ open: "19:00", close: "02:00" }],
      tue: [{ open: "19:00", close: "02:00" }],
      wed: [{ open: "19:00", close: "02:00" }],
      thu: [{ open: "19:00", close: "02:00" }],
      fri: [{ open: "19:00", close: "02:00" }],
      sat: [{ open: "00:00", close: "24:00" }],
      sun: [{ open: "00:00", close: "24:00" }],
    };
    const { rerender } = render(
      <WeeklyHoursEditor value={invalid} onChange={() => {}} locale="en" revealErrorsKey={0} />,
    );
    // Detected as weekdays_weekend preset; Friday's spill overlaps Saturday's 00:00 even though Mon is representativeDay.
    expect(screen.getByTestId("range-error-weekdays-0").textContent).toContain(
      "Must end before Saturday's first range",
    );
    expect(screen.getByTestId("time-close-weekdays-0").getAttribute("aria-invalid")).toBe("true");

    rerender(
      <WeeklyHoursEditor value={invalid} onChange={() => {}} locale="en" revealErrorsKey={1} />,
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("time-close-weekdays-0")),
    );
  });

  it("labels an off-list saved overnight close with (+1) in sorted order and localises named next-day errors in FR (#420)", () => {
    const initial: WeeklyHours = {
      mon: [],
      tue: [],
      wed: [],
      thu: [],
      fri: [{ open: "19:00", close: "01:15" }],
      sat: [{ open: "01:00", close: "10:00" }],
      sun: [],
    };
    render(<ControlledEditor initial={initial} locale="fr" />);
    fireEvent.click(screen.getByTestId("expand-fri"));

    const closeSelect = screen.getByTestId("time-close-fri-0") as HTMLSelectElement;
    const labels = Array.from(closeSelect.options).map((o) => o.textContent);
    const idx0100 = labels.indexOf("01:00 (+1)");
    const idx0115 = labels.indexOf("01:15 (+1)");
    const idx0130 = labels.indexOf("01:30 (+1)");
    expect(idx0115).toBeGreaterThan(idx0100);
    expect(idx0115).toBeLessThan(idx0130);

    expect(screen.getByTestId("range-error-fri-0").textContent).toContain(
      "Doit finir avant la première plage de samedi",
    );
  });
});

describe("nextDefaultRange / insertDefaultRange (#420)", () => {
  it("returns the default range at index 0 when there are no ranges", () => {
    expect(nextDefaultRange([])).toEqual({
      range: { open: "09:00", close: "18:00" },
      index: 0,
    });
    const inserted = insertDefaultRange([]);
    expect(inserted).toEqual([{ open: "09:00", close: "18:00" }]);
    expect(dayRangesSchema.safeParse(inserted).success).toBe(true);
  });

  it("appends a valid range after a normal daytime last range", () => {
    const existing: TimeRange[] = [{ open: "09:00", close: "14:00" }];
    const result = nextDefaultRange(existing);
    expect(result).toEqual({ range: { open: "18:00", close: "22:00" }, index: 1 });
    const inserted = insertDefaultRange(existing);
    expect(inserted).toEqual([
      { open: "09:00", close: "14:00" },
      { open: "18:00", close: "22:00" },
    ]);
    expect(dayRangesSchema.safeParse(inserted).success).toBe(true);
  });

  it("inserts before an overnight last range when a daytime gap exists", () => {
    const single: TimeRange[] = [{ open: "19:00", close: "02:00" }];
    const singleResult = nextDefaultRange(single);
    expect(singleResult).not.toBeNull();
    expect(singleResult?.index).toBe(0);
    const singleInserted = insertDefaultRange(single);
    expect(singleInserted).not.toBeNull();
    expect(singleInserted?.at(-1)).toEqual({ open: "19:00", close: "02:00" });
    expect(dayRangesSchema.safeParse(singleInserted).success).toBe(true);

    const two: TimeRange[] = [
      { open: "11:00", close: "14:00" },
      { open: "19:00", close: "02:00" },
    ];
    const twoResult = nextDefaultRange(two);
    expect(twoResult?.index).toBe(1);
    const twoInserted = insertDefaultRange(two);
    expect(twoInserted).toHaveLength(3);
    expect(twoInserted?.[0]).toEqual({ open: "11:00", close: "14:00" });
    expect(twoInserted?.[2]).toEqual({ open: "19:00", close: "02:00" });
    expect(dayRangesSchema.safeParse(twoInserted).success).toBe(true);
  });

  it("returns null when an overnight last range leaves no valid daytime gap", () => {
    expect(nextDefaultRange([{ open: "00:15", close: "00:10" }])).toBeNull();
    expect(
      nextDefaultRange([
        { open: "00:00", close: "18:45" },
        { open: "19:00", close: "02:00" },
      ]),
    ).toBeNull();
    expect(nextDefaultRange([{ open: "02:15", close: "02:00" }], "02:00")).toBeNull();
  });

  it("returns null when already at MAX_RANGES_PER_DAY (3)", () => {
    const full: TimeRange[] = [
      { open: "08:00", close: "10:00" },
      { open: "12:00", close: "14:00" },
      { open: "19:00", close: "02:00" },
    ];
    expect(nextDefaultRange(full)).toBeNull();
    expect(insertDefaultRange(full)).toBeNull();
  });
});
