import { describe, expect, it } from "vitest";
import {
  CLOSE_TIME_REGEX,
  DAY_KEYS,
  DEFAULT_SLOT_LEAD_MINUTES,
  DEFAULT_SLOT_STEP_MINUTES,
  MAX_EXCEPTIONS,
  MAX_EXCEPTION_NOTE_LENGTH,
  MAX_EXCEPTION_SPAN_DAYS,
  MAX_RANGES_PER_DAY,
  OPEN_TIME_REGEX,
  OVERNIGHT_MAX_CLOSE,
  SLOT_HORIZON_DAYS,
  allowedDates,
  allowedTimes,
  dayRangesSchema,
  effectiveRangesForDate,
  formatWeeklyHours,
  groupWeeklyHours,
  hoursExceptionSchema,
  hoursExceptionsSchema,
  isOpenAt,
  nextOpening,
  rangesForDate,
  timeRangeSchema,
  upcomingExceptions,
  validateSlot,
  weeklyHoursSchema,
  type HoursException,
  type OpeningSchedule,
  type WeeklyHours,
} from "./opening-hours";
import { DEFAULT_TIMEZONE } from "./timezone";

const PARIS = DEFAULT_TIMEZONE; // "Europe/Paris"
const NEW_YORK = "America/New_York";

function schedule(
  weekly: WeeklyHours | null,
  exceptions: readonly HoursException[] = [],
): OpeningSchedule {
  return { weekly, exceptions };
}

const EMPTY_WEEK: WeeklyHours = {
  mon: [],
  tue: [],
  wed: [],
  thu: [],
  fri: [],
  sat: [],
  sun: [],
};

function makeWeek(overrides: Partial<WeeklyHours> = {}): WeeklyHours {
  return { ...EMPTY_WEEK, ...overrides };
}

/** Standard bistro: Mon–Fri 09:00–12:00 & 14:00–18:00, Sat 10:00–14:00, Sun closed. */
const STANDARD_WEEK: WeeklyHours = makeWeek({
  mon: [
    { open: "09:00", close: "12:00" },
    { open: "14:00", close: "18:00" },
  ],
  tue: [
    { open: "09:00", close: "12:00" },
    { open: "14:00", close: "18:00" },
  ],
  wed: [
    { open: "09:00", close: "12:00" },
    { open: "14:00", close: "18:00" },
  ],
  thu: [
    { open: "09:00", close: "12:00" },
    { open: "14:00", close: "18:00" },
  ],
  fri: [
    { open: "09:00", close: "12:00" },
    { open: "14:00", close: "18:00" },
  ],
  sat: [{ open: "10:00", close: "14:00" }],
  sun: [],
});

describe("opening-hours constants and schemas (#372)", () => {
  it("exports SQL-mirrorable constants and Monday-first day keys", () => {
    expect(DAY_KEYS).toEqual(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
    expect(MAX_RANGES_PER_DAY).toBe(3);
    expect(OVERNIGHT_MAX_CLOSE).toBe("06:00");
    expect(SLOT_HORIZON_DAYS).toBe(30);
    expect(DEFAULT_SLOT_STEP_MINUTES).toBe(15);
    expect(DEFAULT_SLOT_LEAD_MINUTES).toBe(0);

    expect(OPEN_TIME_REGEX.test("00:00")).toBe(true);
    expect(OPEN_TIME_REGEX.test("23:59")).toBe(true);
    expect(OPEN_TIME_REGEX.test("24:00")).toBe(false);
    expect(CLOSE_TIME_REGEX.test("00:00")).toBe(true);
    expect(CLOSE_TIME_REGEX.test("23:59")).toBe(true);
    expect(CLOSE_TIME_REGEX.test("24:00")).toBe(true);
    expect(CLOSE_TIME_REGEX.test("24:30")).toBe(false);
  });

  it.each([
    { label: "standard morning range", input: { open: "09:00", close: "12:00" } },
    { label: "midnight close 24:00", input: { open: "18:00", close: "24:00" } },
    { label: "full day 00:00–24:00", input: { open: "00:00", close: "24:00" } },
    { label: "one-minute range", input: { open: "23:58", close: "23:59" } },
    { label: "early morning overnight continuation", input: { open: "00:00", close: "01:00" } },
  ])("timeRangeSchema accepts $label", ({ input }) => {
    expect(timeRangeSchema.safeParse(input).success).toBe(true);
  });

  it.each([
    { label: "close === open", input: { open: "09:00", close: "09:00" } },
    { label: "close < open", input: { open: "18:00", close: "09:00" } },
    { label: "open === 24:00", input: { open: "24:00", close: "24:00" } },
    { label: "close === 24:30", input: { open: "18:00", close: "24:30" } },
    { label: "close === 24:01", input: { open: "18:00", close: "24:01" } },
    { label: "close === 25:00", input: { open: "18:00", close: "25:00" } },
    { label: "minute 60", input: { open: "09:60", close: "12:00" } },
    { label: "unpadded hour", input: { open: "9:00", close: "12:00" } },
    { label: "seconds included", input: { open: "09:00:00", close: "12:00" } },
    { label: "close === 00:00", input: { open: "00:00", close: "00:00" } },
    { label: "extra property on range", input: { open: "09:00", close: "12:00", extra: true } },
  ])("timeRangeSchema rejects $label", ({ input }) => {
    expect(timeRangeSchema.safeParse(input).success).toBe(false);
  });

  it.each([
    { label: "standard week", input: STANDARD_WEEK },
    { label: "fully closed week", input: EMPTY_WEEK },
    {
      label: "3 non-touching ranges on one day",
      input: makeWeek({
        mon: [
          { open: "06:00", close: "09:00" },
          { open: "09:01", close: "12:00" },
          { open: "14:00", close: "17:00" },
        ],
      }),
    },
    {
      label: "overnight split Fri 18:00–24:00 + Sat 00:00–01:00",
      input: makeWeek({
        fri: [{ open: "18:00", close: "24:00" }],
        sat: [{ open: "00:00", close: "01:00" }],
      }),
    },
  ])("weeklyHoursSchema accepts $label", ({ input }) => {
    expect(weeklyHoursSchema.safeParse(input).success).toBe(true);
  });

  it.each([
    {
      label: "overlapping ranges",
      input: makeWeek({
        mon: [
          { open: "09:00", close: "13:00" },
          { open: "12:00", close: "18:00" },
        ],
      }),
    },
    {
      label: "touching ranges (prev.close === next.open)",
      input: makeWeek({
        mon: [
          { open: "09:00", close: "12:00" },
          { open: "12:00", close: "18:00" },
        ],
      }),
    },
    {
      label: "unsorted ranges",
      input: makeWeek({
        mon: [
          { open: "14:00", close: "18:00" },
          { open: "09:00", close: "12:00" },
        ],
      }),
    },
    {
      label: "4 ranges on one day (> max 3)",
      input: makeWeek({
        mon: [
          { open: "05:00", close: "05:30" },
          { open: "06:00", close: "07:00" },
          { open: "08:00", close: "09:00" },
          { open: "10:00", close: "11:00" },
          { open: "12:00", close: "13:00" },
        ],
      }),
    },
    {
      label: "missing day key (sun omitted)",
      input: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] },
    },
    {
      label: "unknown extra key (strict object)",
      input: { ...EMPTY_WEEK, holiday: [] },
    },
    {
      label: "range with close 24:30",
      input: makeWeek({ fri: [{ open: "18:00", close: "24:30" }] }),
    },
  ])("weeklyHoursSchema rejects $label", ({ input }) => {
    expect(weeklyHoursSchema.safeParse(input).success).toBe(false);
  });
});

describe("isOpenAt (#372)", () => {
  const overnightWeek = makeWeek({
    fri: [{ open: "18:00", close: "24:00" }],
    sat: [{ open: "00:00", close: "01:00" }],
  });

  // 2026-07-06 is Monday (CEST = UTC+2 in Paris, EDT = UTC-4 in New York)
  it.each([
    {
      label: "1 minute before open (Paris 08:59)",
      hours: STANDARD_WEEK,
      tz: PARIS,
      at: "2026-07-06T06:59:00Z",
      expected: false,
    },
    {
      label: "exact open minute (Paris 09:00)",
      hours: STANDARD_WEEK,
      tz: PARIS,
      at: "2026-07-06T07:00:00Z",
      expected: true,
    },
    {
      label: "1 minute before close (Paris 11:59)",
      hours: STANDARD_WEEK,
      tz: PARIS,
      at: "2026-07-06T09:59:00Z",
      expected: true,
    },
    {
      label: "exact close minute (Paris 12:00)",
      hours: STANDARD_WEEK,
      tz: PARIS,
      at: "2026-07-06T10:00:00Z",
      expected: false,
    },
    {
      label: "empty day (Sunday in Paris)",
      hours: STANDARD_WEEK,
      tz: PARIS,
      at: "2026-07-12T09:00:00Z",
      expected: false,
    },
    {
      label: "close 24:00 includes 23:59:59 local",
      hours: overnightWeek,
      tz: PARIS,
      at: "2026-07-10T21:59:59Z", // Fri 23:59:59 CEST
      expected: true,
    },
    {
      label: "overnight continuation 00:00 local on Saturday",
      hours: overnightWeek,
      tz: PARIS,
      at: "2026-07-10T22:00:00Z", // Sat 00:00 CEST
      expected: true,
    },
    {
      label: "overnight continuation closed at 01:00 local on Saturday",
      hours: overnightWeek,
      tz: PARIS,
      at: "2026-07-10T23:00:00Z", // Sat 01:00 CEST
      expected: false,
    },
    {
      label: "same UTC instant in New York is Friday 19:00 EDT (open)",
      hours: overnightWeek,
      tz: NEW_YORK,
      at: "2026-07-10T23:00:00Z", // Fri 19:00 EDT
      expected: true,
    },
    {
      label: "24:00 close when next day is closed returns false at 00:00",
      hours: makeWeek({ fri: [{ open: "18:00", close: "24:00" }] }),
      tz: PARIS,
      at: "2026-07-10T22:00:00Z", // Sat 00:00 CEST
      expected: false,
    },
    // DST spring-forward Sunday in Paris: 2026-03-29 (01:59 CET -> 03:00 CEST)
    {
      label: "Paris DST spring-forward: 01:59 CET before 03:00 open",
      hours: makeWeek({ sun: [{ open: "03:00", close: "12:00" }] }),
      tz: PARIS,
      at: "2026-03-29T00:59:00Z", // Sun 01:59 CET
      expected: false,
    },
    {
      label: "Paris DST spring-forward: 03:00 CEST exact open",
      hours: makeWeek({ sun: [{ open: "03:00", close: "12:00" }] }),
      tz: PARIS,
      at: "2026-03-29T01:00:00Z", // Sun 03:00 CEST
      expected: true,
    },
    // DST fall-back Sunday in Paris: 2026-10-25 (02:00–02:59 occurs twice: CEST then CET)
    {
      label: "Paris DST fall-back: first 02:30 (CEST) inside 02:00–03:00",
      hours: makeWeek({ sun: [{ open: "02:00", close: "03:00" }] }),
      tz: PARIS,
      at: "2026-10-25T00:30:00Z", // Sun 02:30 CEST
      expected: true,
    },
    {
      label: "Paris DST fall-back: second 02:30 (CET) inside 02:00–03:00",
      hours: makeWeek({ sun: [{ open: "02:00", close: "03:00" }] }),
      tz: PARIS,
      at: "2026-10-25T01:30:00Z", // Sun 02:30 CET
      expected: true,
    },
    {
      label: "Paris DST fall-back: 03:00 CET exact close",
      hours: makeWeek({ sun: [{ open: "02:00", close: "03:00" }] }),
      tz: PARIS,
      at: "2026-10-25T02:00:00Z", // Sun 03:00 CET
      expected: false,
    },
    // DST spring-forward Sunday in New York: 2026-03-08 (01:59 EST -> 03:00 EDT)
    {
      label: "New York DST spring-forward: 01:59 EST before 03:00 open",
      hours: makeWeek({ sun: [{ open: "03:00", close: "10:00" }] }),
      tz: NEW_YORK,
      at: "2026-03-08T06:59:00Z", // Sun 01:59 EST
      expected: false,
    },
    {
      label: "New York DST spring-forward: 03:00 EDT exact open",
      hours: makeWeek({ sun: [{ open: "03:00", close: "10:00" }] }),
      tz: NEW_YORK,
      at: "2026-03-08T07:00:00Z", // Sun 03:00 EDT
      expected: true,
    },
    // DST fall-back Sunday in New York: 2026-11-01 (01:30 EDT and 01:30 EST)
    {
      label: "New York DST fall-back: second 01:30 EST inside 01:00–02:00",
      hours: makeWeek({ sun: [{ open: "01:00", close: "02:00" }] }),
      tz: NEW_YORK,
      at: "2026-11-01T06:30:00Z", // Sun 01:30 EST
      expected: true,
    },
  ])("$label -> $expected", ({ hours, tz, at, expected }) => {
    expect(isOpenAt(schedule(hours), tz, new Date(at))).toBe(expected);
  });
});

describe("nextOpening (#372)", () => {
  it.each([
    {
      label: "already open mid-range returns current local day and time",
      hours: STANDARD_WEEK,
      tz: PARIS,
      from: "2026-07-06T08:23:00Z", // Mon 10:23 CEST
      expected: { date: "2026-07-06", time: "10:23" },
    },
    {
      label: "before first range today returns today open",
      hours: STANDARD_WEEK,
      tz: PARIS,
      from: "2026-07-06T06:15:00Z", // Mon 08:15 CEST
      expected: { date: "2026-07-06", time: "09:00" },
    },
    {
      label: "at exact close of first range returns second range open",
      hours: STANDARD_WEEK,
      tz: PARIS,
      from: "2026-07-06T10:00:00Z", // Mon 12:00 CEST
      expected: { date: "2026-07-06", time: "14:00" },
    },
    {
      label: "Saturday after close crosses Sunday to Monday",
      hours: STANDARD_WEEK,
      tz: PARIS,
      from: "2026-07-11T12:00:00Z", // Sat 14:00 CEST
      expected: { date: "2026-07-13", time: "09:00" },
    },
    {
      label: "Monday-only shop after close wraps 7 days to next Monday",
      hours: makeWeek({ mon: [{ open: "09:00", close: "12:00" }] }),
      tz: PARIS,
      from: "2026-07-06T10:00:00Z", // Mon 12:00 CEST
      expected: { date: "2026-07-13", time: "09:00" },
    },
    {
      label: "fully closed week returns null",
      hours: EMPTY_WEEK,
      tz: PARIS,
      from: "2026-07-06T10:00:00Z",
      expected: null,
    },
    {
      label: "Friday evening in New York (different day than Paris) crosses weekend",
      hours: makeWeek({ mon: [{ open: "08:00", close: "12:00" }] }),
      tz: NEW_YORK,
      from: "2026-07-11T01:00:00Z", // Fri 21:00 EDT (Sat 03:00 in Paris)
      expected: { date: "2026-07-13", time: "08:00" },
    },
    {
      label: "DST spring-forward Saturday evening finds Sunday opening",
      hours: makeWeek({ sun: [{ open: "09:00", close: "13:00" }] }),
      tz: PARIS,
      from: "2026-03-28T22:30:00Z", // Sat 23:30 CET
      expected: { date: "2026-03-29", time: "09:00" },
    },
    {
      label: "DST fall-back Saturday evening finds Sunday opening",
      hours: makeWeek({ sun: [{ open: "09:00", close: "13:00" }] }),
      tz: PARIS,
      from: "2026-10-24T21:30:00Z", // Sat 23:30 CEST
      expected: { date: "2026-10-25", time: "09:00" },
    },
  ])("$label", ({ hours, tz, from, expected }) => {
    expect(nextOpening(schedule(hours), tz, new Date(from))).toEqual(expected);
  });
});

describe("allowedTimes (#372)", () => {
  // 2026-07-06 is Monday, 10:00 CEST = 08:00Z
  const mon1000Paris = new Date("2026-07-06T08:00:00Z");

  it.each([
    {
      label: "future date returns all 15-min slots aligned to range opens",
      hours: makeWeek({
        tue: [
          { open: "09:10", close: "10:00" },
          { open: "23:30", close: "24:00" },
        ],
      }),
      date: "2026-07-07",
      tz: PARIS,
      now: mon1000Paris,
      opts: undefined,
      expected: ["09:10", "09:25", "09:40", "09:55", "23:30", "23:45"],
    },
    {
      label: "today with lead=0 excludes current minute (strictly in future)",
      hours: makeWeek({ mon: [{ open: "09:30", close: "10:45" }] }),
      date: "2026-07-06",
      tz: PARIS,
      now: mon1000Paris, // 10:00 local
      opts: { stepMinutes: 15, leadMinutes: 0 },
      expected: ["10:15", "10:30"],
    },
    {
      label: "today at 09:59 with lead=0 includes 10:00",
      hours: makeWeek({ mon: [{ open: "09:30", close: "10:30" }] }),
      date: "2026-07-06",
      tz: PARIS,
      now: new Date("2026-07-06T07:59:00Z"), // 09:59 CEST
      opts: { stepMinutes: 15, leadMinutes: 0 },
      expected: ["10:00", "10:15"],
    },
    {
      label: "today with lead=30 includes exact now+30 (10:30)",
      hours: makeWeek({ mon: [{ open: "09:00", close: "11:00" }] }),
      date: "2026-07-06",
      tz: PARIS,
      now: mon1000Paris, // 10:00 local -> min 10:30
      opts: { stepMinutes: 15, leadMinutes: 30 },
      expected: ["10:30", "10:45"],
    },
    {
      label: "today at 10:01 with lead=30 excludes 10:30 and includes 10:45",
      hours: makeWeek({ mon: [{ open: "09:00", close: "11:00" }] }),
      date: "2026-07-06",
      tz: PARIS,
      now: new Date("2026-07-06T08:01:00Z"), // 10:01 local -> min 10:31
      opts: { stepMinutes: 15, leadMinutes: 30 },
      expected: ["10:45"],
    },
    {
      label: "today past last slot returns empty array",
      hours: makeWeek({ mon: [{ open: "09:00", close: "10:00" }] }),
      date: "2026-07-06",
      tz: PARIS,
      now: mon1000Paris,
      opts: undefined,
      expected: [],
    },
    {
      label: "closed weekday returns empty array",
      hours: STANDARD_WEEK,
      date: "2026-07-12", // Sunday
      tz: PARIS,
      now: mon1000Paris,
      opts: undefined,
      expected: [],
    },
    {
      label: "past date returns empty array",
      hours: STANDARD_WEEK,
      date: "2026-07-05",
      tz: PARIS,
      now: mon1000Paris,
      opts: undefined,
      expected: [],
    },
    {
      label: "invalid calendar date returns empty array",
      hours: STANDARD_WEEK,
      date: "2026-02-30",
      tz: PARIS,
      now: mon1000Paris,
      opts: undefined,
      expected: [],
    },
    {
      label: "malformed date string returns empty array",
      hours: STANDARD_WEEK,
      date: "not-a-date",
      tz: PARIS,
      now: mon1000Paris,
      opts: undefined,
      expected: [],
    },
    {
      label: "Paris DST spring-forward Sunday uses CEST (+02:00) for today cutoff",
      hours: makeWeek({ sun: [{ open: "09:00", close: "11:00" }] }),
      date: "2026-03-29",
      tz: PARIS,
      now: new Date("2026-03-29T08:00:00Z"), // 10:00 CEST (not 09:00 CET)
      opts: { stepMinutes: 30, leadMinutes: 0 },
      expected: ["10:30"],
    },
    {
      label: "custom stepMinutes=30 in New York on today",
      hours: makeWeek({ sun: [{ open: "22:00", close: "24:00" }] }),
      date: "2026-07-05",
      tz: NEW_YORK,
      now: new Date("2026-07-06T02:30:00Z"), // Sun 22:30 EDT
      opts: { stepMinutes: 30, leadMinutes: 0 },
      expected: ["23:00", "23:30"],
    },
  ])("$label", ({ hours, date, tz, now, opts, expected }) => {
    expect(allowedTimes(schedule(hours), date, tz, now, opts)).toEqual(expected);
  });

  it("throws on invalid stepMinutes or negative leadMinutes", () => {
    expect(() =>
      allowedTimes(schedule(STANDARD_WEEK), "2026-07-07", PARIS, mon1000Paris, { stepMinutes: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      allowedTimes(schedule(STANDARD_WEEK), "2026-07-07", PARIS, mon1000Paris, {
        leadMinutes: -5,
      }),
    ).toThrow(RangeError);
  });
});

describe("allowedDates (#372)", () => {
  it("returns today..today+horizonDays inclusive, skipping closed days and exhausted today", () => {
    // 2026-07-06 Mon 10:00 CEST (slots remain today)
    const morning = new Date("2026-07-06T08:00:00Z");
    expect(allowedDates(schedule(STANDARD_WEEK), PARIS, morning, { horizonDays: 7 })).toEqual([
      "2026-07-06", // Mon
      "2026-07-07", // Tue
      "2026-07-08", // Wed
      "2026-07-09", // Thu
      "2026-07-10", // Fri
      "2026-07-11", // Sat
      // 2026-07-12 Sun closed
      "2026-07-13", // Mon (+7 inclusive)
    ]);

    // 2026-07-06 Mon 17:45 CEST -> last slot is 17:45 (not strictly in future) -> Mon excluded
    const late = new Date("2026-07-06T15:45:00Z");
    expect(allowedDates(schedule(STANDARD_WEEK), PARIS, late, { horizonDays: 2 })).toEqual([
      "2026-07-07",
      "2026-07-08",
    ]);
  });

  it("uses default SLOT_HORIZON_DAYS (30) inclusive and returns empty for closed week", () => {
    const allOpen = makeWeek({
      mon: [{ open: "09:00", close: "18:00" }],
      tue: [{ open: "09:00", close: "18:00" }],
      wed: [{ open: "09:00", close: "18:00" }],
      thu: [{ open: "09:00", close: "18:00" }],
      fri: [{ open: "09:00", close: "18:00" }],
      sat: [{ open: "09:00", close: "18:00" }],
      sun: [{ open: "09:00", close: "18:00" }],
    });
    const now = new Date("2026-07-06T08:00:00Z"); // Mon 10:00 CEST
    const dates = allowedDates(schedule(allOpen), PARIS, now);
    expect(dates).toHaveLength(31); // today + 30 days inclusive
    expect(dates[0]).toBe("2026-07-06");
    expect(dates[dates.length - 1]).toBe("2026-08-05");

    expect(allowedDates(schedule(EMPTY_WEEK), PARIS, now)).toEqual([]);
  });

  it("throws on negative horizonDays", () => {
    expect(() =>
      allowedDates(schedule(STANDARD_WEEK), PARIS, new Date("2026-07-06T08:00:00Z"), {
        horizonDays: -1,
      }),
    ).toThrow(RangeError);
  });
});

describe("validateSlot (#372)", () => {
  // 2026-07-06 Mon 10:00 CEST = 08:00Z; today+30 = 2026-08-05 (Wed); today+31 = 2026-08-06
  const mon1000Paris = new Date("2026-07-06T08:00:00Z");
  // 2026-07-06 Mon 12:30 CEST = 10:30Z (closed between lunch and afternoon)
  const mon1230Paris = new Date("2026-07-06T10:30:00Z");
  // 2026-07-06 Mon 18:00 CEST = 16:00Z (no slots left today)
  const mon1800Paris = new Date("2026-07-06T16:00:00Z");

  it.each([
    // Window bounds (with hours)
    {
      label: "window bound: today valid",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-06", time: "10:30", isAsap: false },
      opts: undefined,
      expected: { ok: true },
    },
    {
      label: "window bound: today+30 valid",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-08-05", time: "10:30", isAsap: false },
      opts: undefined,
      expected: { ok: true },
    },
    {
      label: "window bound: yesterday rejected",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-05", time: "10:30", isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "date_out_of_window" },
    },
    {
      label: "window bound: today+31 rejected",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-08-06", time: "10:30", isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "date_out_of_window" },
    },
    {
      label: "window bound: invalid calendar date rejected",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-02-30", time: "10:30", isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "date_out_of_window" },
    },
    {
      label: "future open date with hours and no time passes",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-14", time: null, isAsap: false },
      opts: undefined,
      expected: { ok: true },
    },
    // Null hours skip
    {
      label: "null hours: skips closed/time checks inside window (scheduled)",
      hours: null,
      tz: PARIS,
      now: mon1800Paris,
      slot: { date: "2026-07-12", time: "03:00", isAsap: false },
      opts: undefined,
      expected: { ok: true },
    },
    {
      label: "null hours: skips closed_now for ASAP inside window",
      hours: null,
      tz: PARIS,
      now: mon1230Paris,
      slot: { date: "2026-07-06", time: null, isAsap: true },
      opts: undefined,
      expected: { ok: true },
    },
    {
      label: "null hours: still enforces window bound (yesterday rejected)",
      hours: null,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-05", time: null, isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "date_out_of_window" },
    },
    {
      label: "null hours: still enforces window bound (today+31 rejected)",
      hours: null,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-08-06", time: null, isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "date_out_of_window" },
    },
    // ASAP
    {
      label: "ASAP when open -> ok",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-06", isAsap: true },
      opts: undefined,
      expected: { ok: true },
    },
    {
      label: "ASAP when closed -> closed_now",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1230Paris,
      slot: { date: "2026-07-06", isAsap: true },
      opts: undefined,
      expected: { ok: false, reason: "closed_now" },
    },
    // Scheduled with time
    {
      label: "scheduled with time on closed weekday -> closed_day",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-12", time: "10:00", isAsap: false }, // Sunday
      opts: undefined,
      expected: { ok: false, reason: "closed_day" },
    },
    {
      label: "scheduled with time outside range (lunch break) -> time_outside_hours",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-07", time: "13:00", isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "time_outside_hours" },
    },
    {
      label: "scheduled with time at exact close -> time_outside_hours",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-07", time: "18:00", isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "time_outside_hours" },
    },
    {
      label: "scheduled with malformed time -> time_outside_hours",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-07", time: "24:00", isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "time_outside_hours" },
    },
    {
      label: "scheduled today at exact now (lead=0) -> time_in_past",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-06", time: "10:00", isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "time_in_past" },
    },
    {
      label: "scheduled today inside lead=30 window (10:15 at 10:00) -> time_in_past",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-06", time: "10:15", isAsap: false },
      opts: { leadMinutes: 30 },
      expected: { ok: false, reason: "time_in_past" },
    },
    {
      label: "scheduled today at exact now+lead (10:30 at 10:00, lead=30) -> ok",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-06", time: "10:30", isAsap: false },
      opts: { leadMinutes: 30 },
      expected: { ok: true },
    },
    // Scheduled without time
    {
      label: "scheduled without time on closed weekday -> closed_day",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-12", time: null, isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "closed_day" },
    },
    {
      label: "scheduled without time today when slots remain -> ok",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1000Paris,
      slot: { date: "2026-07-06", time: null, isAsap: false },
      opts: undefined,
      expected: { ok: true },
    },
    {
      label: "scheduled without time today when no slots remain -> time_in_past",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1800Paris,
      slot: { date: "2026-07-06", time: null, isAsap: false },
      opts: undefined,
      expected: { ok: false, reason: "time_in_past" },
    },
    {
      label: "scheduled without time on open future day -> ok",
      hours: STANDARD_WEEK,
      tz: PARIS,
      now: mon1800Paris,
      slot: { date: "2026-07-07", time: undefined, isAsap: false },
      opts: undefined,
      expected: { ok: true },
    },
    // Different timezone
    {
      label: "New York timezone treats 2026-07-06T02:00Z as Sunday 2026-07-05 (closed)",
      hours: STANDARD_WEEK,
      tz: NEW_YORK,
      now: new Date("2026-07-06T02:00:00Z"), // Sun 22:00 EDT
      slot: { date: "2026-07-05", isAsap: true },
      opts: undefined,
      expected: { ok: false, reason: "closed_now" },
    },
  ])("$label", ({ hours, tz, now, slot, opts, expected }) => {
    expect(validateSlot(schedule(hours), tz, now, slot, opts)).toEqual(expected);
  });

  it("throws on invalid horizonDays or negative leadMinutes", () => {
    expect(() =>
      validateSlot(
        schedule(STANDARD_WEEK),
        PARIS,
        mon1000Paris,
        { date: "2026-07-06", isAsap: true },
        { horizonDays: -1 },
      ),
    ).toThrow(RangeError);
    expect(() =>
      validateSlot(
        schedule(STANDARD_WEEK),
        PARIS,
        mon1000Paris,
        { date: "2026-07-06", isAsap: true },
        { leadMinutes: -1 },
      ),
    ).toThrow(RangeError);
  });
});

describe("formatWeeklyHours (#372)", () => {
  it("formats Monday-first with localized EN and FR labels and en-dash ranges", () => {
    const en = formatWeeklyHours(STANDARD_WEEK, "en");
    expect(en.map((d) => d.day)).toEqual(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
    expect(en.map((d) => d.label)).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);
    expect(en[0]).toEqual({
      day: "mon",
      label: "Monday",
      ranges: ["09:00–12:00", "14:00–18:00"],
      closed: false,
    });
    expect(en[6]).toEqual({
      day: "sun",
      label: "Sunday",
      ranges: [],
      closed: true,
    });

    const fr = formatWeeklyHours(STANDARD_WEEK, "fr");
    expect(fr.map((d) => d.label)).toEqual([
      "lundi",
      "mardi",
      "mercredi",
      "jeudi",
      "vendredi",
      "samedi",
      "dimanche",
    ]);
  });

  it("shows an overnight range on the day it starts with (+1), including sun -> mon", () => {
    const formatted = formatWeeklyHours(
      makeWeek({
        fri: [
          { open: "11:00", close: "14:00" },
          { open: "19:00", close: "02:00" },
        ],
        sun: [{ open: "19:00", close: "02:00" }],
      }),
      "en",
    );
    expect(formatted.find((d) => d.day === "fri")?.ranges).toEqual([
      "11:00–14:00",
      "19:00–02:00 (+1)",
    ]);
    expect(formatted.find((d) => d.day === "sun")?.ranges).toEqual(["19:00–02:00 (+1)"]);
    expect(formatted.find((d) => d.day === "sat")).toMatchObject({ ranges: [], closed: true });
  });

  it("shows a full day 00:00–24:00 as is and never absorbs it or merges into it", () => {
    const fullNext = makeWeek({
      fri: [{ open: "18:00", close: "24:00" }],
      sat: [{ open: "00:00", close: "24:00" }],
    });
    const f1 = formatWeeklyHours(fullNext, "en");
    expect(f1.find((d) => d.day === "fri")?.ranges).toEqual(["18:00–24:00"]);
    expect(f1.find((d) => d.day === "sat")?.ranges).toEqual(["00:00–24:00"]);

    const fullPrev = makeWeek({
      fri: [{ open: "00:00", close: "24:00" }],
      sat: [{ open: "00:00", close: "02:00" }],
    });
    const f2 = formatWeeklyHours(fullPrev, "en");
    expect(f2.find((d) => d.day === "fri")?.ranges).toEqual(["00:00–24:00"]);
    expect(f2.find((d) => d.day === "sat")?.ranges).toEqual(["00:00–02:00"]);
  });

  it("shows 24/7 weeks as full days", () => {
    const alwaysOpen: WeeklyHours = {
      mon: [{ open: "00:00", close: "24:00" }],
      tue: [{ open: "00:00", close: "24:00" }],
      wed: [{ open: "00:00", close: "24:00" }],
      thu: [{ open: "00:00", close: "24:00" }],
      fri: [{ open: "00:00", close: "24:00" }],
      sat: [{ open: "00:00", close: "24:00" }],
      sun: [{ open: "00:00", close: "24:00" }],
    };
    const formattedAlways = formatWeeklyHours(alwaysOpen, "en");
    for (const entry of formattedAlways) {
      expect(entry.ranges).toEqual(["00:00–24:00"]);
      expect(entry.closed).toBe(false);
    }
  });
});

describe("hoursExceptionSchema & hoursExceptionsSchema (#375)", () => {
  it("exports exception validation constants", () => {
    expect(MAX_EXCEPTIONS).toBe(100);
    expect(MAX_EXCEPTION_SPAN_DAYS).toBe(60);
    expect(MAX_EXCEPTION_NOTE_LENGTH).toBe(50);
  });

  it.each([
    {
      label: "single-day closed holiday with note",
      input: { from: "2026-07-14", to: "2026-07-14", ranges: [], note: "  Bastille Day  " },
      expectedNote: "Bastille Day",
    },
    {
      label: "holiday range across month boundary",
      input: { from: "2026-07-28", to: "2026-08-05", ranges: [], note: "Congés annuels" },
      expectedNote: "Congés annuels",
    },
    {
      label: "special custom hours without note including 24:00 close",
      input: {
        from: "2026-12-31",
        to: "2026-12-31",
        ranges: [
          { open: "11:00", close: "15:00" },
          { open: "18:00", close: "24:00" },
        ],
      },
      expectedNote: undefined,
    },
    {
      label: "exact 60-day inclusive span (Aug 1 to Sep 29)",
      input: { from: "2026-08-01", to: "2026-09-29", ranges: [] },
      expectedNote: undefined,
    },
    {
      label: "leap year Feb 29",
      input: { from: "2024-02-29", to: "2024-02-29", ranges: [{ open: "10:00", close: "14:00" }] },
      expectedNote: undefined,
    },
    {
      label: "note of exact max length 50",
      input: { from: "2026-08-01", to: "2026-08-01", ranges: [], note: "a".repeat(50) },
      expectedNote: "a".repeat(50),
    },
  ])("hoursExceptionSchema accepts $label", ({ input, expectedNote }) => {
    const parsed = hoursExceptionSchema.safeParse(input);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.note).toBe(expectedNote);
    }
  });

  it.each([
    { label: "to < from", input: { from: "2026-08-10", to: "2026-08-09", ranges: [] } },
    {
      label: "61-day inclusive span (> 60)",
      input: { from: "2026-08-01", to: "2026-09-30", ranges: [] },
    },
    {
      label: "invalid calendar date Feb 30",
      input: { from: "2026-02-30", to: "2026-02-30", ranges: [] },
    },
    {
      label: "non-leap year Feb 29",
      input: { from: "2026-02-29", to: "2026-02-29", ranges: [] },
    },
    {
      label: "unpadded month/day",
      input: { from: "2026-8-01", to: "2026-08-02", ranges: [] },
    },
    {
      label: "note longer than 50 chars",
      input: { from: "2026-08-01", to: "2026-08-01", ranges: [], note: "a".repeat(51) },
    },
    {
      label: "extra unknown key (strict object)",
      input: { from: "2026-08-01", to: "2026-08-01", ranges: [], extra: true },
    },
    {
      label: "touching ranges inside exception",
      input: {
        from: "2026-08-01",
        to: "2026-08-01",
        ranges: [
          { open: "09:00", close: "12:00" },
          { open: "12:00", close: "15:00" },
        ],
      },
    },
    {
      label: "5 ranges inside exception (> 4)",
      input: {
        from: "2026-08-01",
        to: "2026-08-01",
        ranges: [
          { open: "06:00", close: "07:00" },
          { open: "08:00", close: "09:00" },
          { open: "10:00", close: "11:00" },
          { open: "12:00", close: "13:00" },
          { open: "14:00", close: "15:00" },
        ],
      },
    },
  ])("hoursExceptionSchema rejects $label", ({ input }) => {
    expect(hoursExceptionSchema.safeParse(input).success).toBe(false);
  });

  it("hoursExceptionsSchema accepts adjacent, unsorted, and up to 100 non-overlapping periods", () => {
    expect(
      hoursExceptionsSchema.safeParse([
        { from: "2026-08-06", to: "2026-08-06", ranges: [{ open: "10:00", close: "14:00" }] },
        { from: "2026-08-01", to: "2026-08-05", ranges: [], note: "Holiday" },
      ]).success,
    ).toBe(true);

    const hundred = Array.from({ length: 100 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      return { from: d, to: d, ranges: [] };
    });
    expect(hoursExceptionsSchema.safeParse(hundred).success).toBe(true);
  });

  it.each([
    {
      label: "shared boundary day (to1 === from2)",
      input: [
        { from: "2026-08-01", to: "2026-08-05", ranges: [] },
        { from: "2026-08-05", to: "2026-08-07", ranges: [] },
      ],
    },
    {
      label: "nested overlap in unsorted order",
      input: [
        { from: "2026-08-03", to: "2026-08-04", ranges: [] },
        { from: "2026-08-01", to: "2026-08-10", ranges: [] },
      ],
    },
    {
      label: "101 entries (> MAX_EXCEPTIONS)",
      input: Array.from({ length: 101 }, (_, i) => {
        const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
        return { from: d, to: d, ranges: [] };
      }),
    },
  ])("hoursExceptionsSchema rejects $label", ({ input }) => {
    expect(hoursExceptionsSchema.safeParse(input).success).toBe(false);
  });
});

describe("rangesForDate & exception overrides (#375)", () => {
  const holidayAcrossMonth: HoursException = {
    from: "2026-07-30",
    to: "2026-08-03",
    ranges: [],
    note: "Congés annuels",
  };
  const specialSunday: HoursException = {
    from: "2026-07-12",
    to: "2026-07-12",
    ranges: [{ open: "10:00", close: "14:00" }],
    note: "Ouverture exceptionnelle",
  };
  const blankNoteException: HoursException = {
    from: "2026-07-08",
    to: "2026-07-08",
    ranges: [],
    note: "   ",
  };

  it.each([
    {
      label: "closed holiday overrides open weekday with note",
      sched: schedule(STANDARD_WEEK, [holidayAcrossMonth]),
      date: "2026-08-01",
      expected: { ranges: [], note: "Congés annuels", source: "exception" },
    },
    {
      label: "special hours overrides normally closed Sunday with note",
      sched: schedule(STANDARD_WEEK, [specialSunday]),
      date: "2026-07-12",
      expected: {
        ranges: [{ open: "10:00", close: "14:00" }],
        note: "Ouverture exceptionnelle",
        source: "exception",
      },
    },
    {
      label: "blank note normalizes to null",
      sched: schedule(STANDARD_WEEK, [blankNoteException]),
      date: "2026-07-08",
      expected: { ranges: [], note: null, source: "exception" },
    },
    {
      label: "date outside exception falls back to weekly hours",
      sched: schedule(STANDARD_WEEK, [holidayAcrossMonth]),
      date: "2026-07-29",
      expected: { ranges: STANDARD_WEEK.wed, note: null, source: "weekly" },
    },
    {
      label: "exception applies even when weekly is null",
      sched: schedule(null, [specialSunday]),
      date: "2026-07-12",
      expected: {
        ranges: [{ open: "10:00", close: "14:00" }],
        note: "Ouverture exceptionnelle",
        source: "exception",
      },
    },
    {
      label: "returns null when weekly is null and no exception covers date",
      sched: schedule(null, [specialSunday]),
      date: "2026-07-13",
      expected: null,
    },
    {
      label: "returns null for invalid calendar date",
      sched: schedule(STANDARD_WEEK, [holidayAcrossMonth]),
      date: "2026-02-30",
      expected: null,
    },
  ])("rangesForDate: $label", ({ sched, date, expected }) => {
    expect(rangesForDate(sched, date)).toEqual(expected);
  });

  it.each([
    {
      label: "isOpenAt: holiday closes normally open day",
      sched: schedule(STANDARD_WEEK, [holidayAcrossMonth]),
      at: "2026-07-31T08:00:00Z", // Fri 10:00 CEST (normally open)
      expected: false,
    },
    {
      label: "isOpenAt: special hours opens normally closed Sunday",
      sched: schedule(STANDARD_WEEK, [specialSunday]),
      at: "2026-07-12T09:00:00Z", // Sun 11:00 CEST
      expected: true,
    },
    {
      label: "isOpenAt: closed exception applies when weekly is null",
      sched: schedule(null, [holidayAcrossMonth]),
      at: "2026-08-01T10:00:00Z", // Sat 12:00 CEST
      expected: false,
    },
    {
      label: "isOpenAt: non-exception day with weekly null is open",
      sched: schedule(null, [holidayAcrossMonth]),
      at: "2026-08-04T02:00:00Z", // Tue 04:00 CEST
      expected: true,
    },
    {
      label: "isOpenAt: special hours exception applies when weekly is null (outside -> false)",
      sched: schedule(null, [specialSunday]),
      at: "2026-07-12T13:00:00Z", // Sun 15:00 CEST (closes 14:00)
      expected: false,
    },
  ])("$label -> $expected", ({ sched, at, expected }) => {
    expect(isOpenAt(sched, PARIS, new Date(at))).toBe(expected);
  });

  it("nextOpening skips multi-week holidays across month boundary and finds special openings", () => {
    const longHoliday: HoursException = {
      from: "2026-07-25",
      to: "2026-08-09", // 16 days (> 7 days), Sun Aug 9
      ranges: [],
      note: "Fermeture estivale",
    };
    expect(
      nextOpening(schedule(STANDARD_WEEK, [longHoliday]), PARIS, new Date("2026-07-26T08:00:00Z")),
    ).toEqual({ date: "2026-08-10", time: "09:00" });

    // Special opening on normally closed Sunday is found before Monday
    expect(
      nextOpening(
        schedule(STANDARD_WEEK, [specialSunday]),
        PARIS,
        new Date("2026-07-11T12:00:00Z"), // Sat 14:00 CEST (after Sat close)
      ),
    ).toEqual({ date: "2026-07-12", time: "10:00" });

    // Weekly null + holiday today -> next opening is 00:00 on day after holiday
    expect(
      nextOpening(schedule(null, [holidayAcrossMonth]), PARIS, new Date("2026-07-31T10:00:00Z")),
    ).toEqual({ date: "2026-08-04", time: "00:00" });

    // Weekly null + no exception today -> open right now
    expect(nextOpening(schedule(null, []), PARIS, new Date("2026-07-06T08:15:00Z"))).toEqual({
      date: "2026-07-06",
      time: "10:15",
    });

    // Empty week + future special opening 15 days out -> finds it
    expect(
      nextOpening(
        schedule(EMPTY_WEEK, [
          { from: "2026-07-21", to: "2026-07-21", ranges: [{ open: "12:00", close: "16:00" }] },
        ]),
        PARIS,
        new Date("2026-07-06T08:00:00Z"),
      ),
    ).toEqual({ date: "2026-07-21", time: "12:00" });
  });

  it("emits structured overnight params on dayRangesSchema, weeklyHoursSchema, and multi-day hoursExceptionSchema (#420)", () => {
    const notLast = dayRangesSchema.safeParse([
      { open: "19:00", close: "02:00" },
      { open: "20:00", close: "22:00" },
    ]);
    expect(notLast.success).toBe(false);
    if (!notLast.success) {
      const issue = notLast.error.issues.find((i) => i.code === "custom" && i.path[1] === "close");
      expect(issue && "params" in issue ? issue.params : undefined).toEqual({
        reason: "overnight_not_last",
      });
    }

    const nextDay = weeklyHoursSchema.safeParse(
      makeWeek({
        fri: [{ open: "19:00", close: "02:00" }],
        sat: [{ open: "02:00", close: "10:00" }],
      }),
    );
    expect(nextDay.success).toBe(false);
    if (!nextDay.success) {
      const issue = nextDay.error.issues[0];
      expect(issue.path).toEqual(["fri", 0, "close"]);
      expect(issue.code === "custom" ? issue.params : undefined).toEqual({
        reason: "overnight_next_day",
        nextDay: "sat",
      });
    }

    const multiDayBad = hoursExceptionSchema.safeParse({
      from: "2026-07-10",
      to: "2026-07-12",
      ranges: [
        { open: "01:00", close: "05:00" },
        { open: "19:00", close: "02:00" },
      ],
    });
    expect(multiDayBad.success).toBe(false);
    if (!multiDayBad.success) {
      const issue = multiDayBad.error.issues[0];
      expect(issue.path).toEqual(["ranges", 1, "close"]);
      expect(issue.code === "custom" ? issue.params : undefined).toEqual({
        reason: "overnight_multi_day",
      });
    }

    const multiDayOk = hoursExceptionSchema.safeParse({
      from: "2026-07-10",
      to: "2026-07-12",
      ranges: [
        { open: "03:00", close: "05:00" },
        { open: "19:00", close: "02:00" },
      ],
    });
    expect(multiDayOk.success).toBe(true);
  });

  it("allowedTimes & allowedDates honor exceptions with both weekly hours and weekly null", () => {
    const mon1000 = new Date("2026-07-06T08:00:00Z"); // Mon 10:00 CEST
    const closedWed: HoursException = { from: "2026-07-08", to: "2026-07-08", ranges: [] };
    const sched = schedule(STANDARD_WEEK, [closedWed, specialSunday]);

    expect(allowedTimes(sched, "2026-07-08", PARIS, mon1000)).toEqual([]);
    expect(allowedTimes(sched, "2026-07-12", PARIS, mon1000, { stepMinutes: 60 })).toEqual([
      "10:00",
      "11:00",
      "12:00",
      "13:00",
    ]);
    expect(allowedDates(sched, PARIS, mon1000, { horizonDays: 6 })).toEqual([
      "2026-07-06", // Mon
      "2026-07-07", // Tue
      // 2026-07-08 Wed closed by exception
      "2026-07-09", // Thu
      "2026-07-10", // Fri
      "2026-07-11", // Sat
      "2026-07-12", // Sun opened by special exception!
    ]);

    // When weekly is null, unconstrained dates stay allowed while closed exceptions are skipped
    expect(allowedDates(schedule(null, [closedWed]), PARIS, mon1000, { horizonDays: 3 })).toEqual([
      "2026-07-06",
      "2026-07-07",
      // 2026-07-08 skipped
      "2026-07-09",
    ]);
    expect(allowedTimes(schedule(null, [closedWed]), "2026-07-07", PARIS, mon1000)).toEqual([]);
  });

  it.each([
    {
      label: "closed exception on open day rejects ASAP -> closed_now",
      sched: schedule(STANDARD_WEEK, [holidayAcrossMonth]),
      now: "2026-07-31T08:00:00Z", // Fri 10:00 CEST
      slot: { date: "2026-07-31", isAsap: true },
      expected: { ok: false, reason: "closed_now" },
    },
    {
      label: "closed exception on open day rejects scheduled -> closed_day",
      sched: schedule(STANDARD_WEEK, [holidayAcrossMonth]),
      now: "2026-07-28T08:00:00Z",
      slot: { date: "2026-08-01", time: "11:00", isAsap: false },
      expected: { ok: false, reason: "closed_day" },
    },
    {
      label: "special hours on normally closed Sunday accepts in-range slot",
      sched: schedule(STANDARD_WEEK, [specialSunday]),
      now: "2026-07-06T08:00:00Z",
      slot: { date: "2026-07-12", time: "11:30", isAsap: false },
      expected: { ok: true },
    },
    {
      label:
        "special hours on normally closed Sunday rejects out-of-range slot -> time_outside_hours",
      sched: schedule(STANDARD_WEEK, [specialSunday]),
      now: "2026-07-06T08:00:00Z",
      slot: { date: "2026-07-12", time: "15:00", isAsap: false },
      expected: { ok: false, reason: "time_outside_hours" },
    },
    {
      label: "special hours on normally closed Sunday accepts ASAP while open",
      sched: schedule(STANDARD_WEEK, [specialSunday]),
      now: "2026-07-12T09:00:00Z", // Sun 11:00 CEST
      slot: { date: "2026-07-12", isAsap: true },
      expected: { ok: true },
    },
    {
      label: "weekly null + closed holiday rejects scheduled on holiday -> closed_day",
      sched: schedule(null, [holidayAcrossMonth]),
      now: "2026-07-28T08:00:00Z",
      slot: { date: "2026-08-01", time: "11:00", isAsap: false },
      expected: { ok: false, reason: "closed_day" },
    },
    {
      label: "weekly null + closed holiday rejects ASAP during holiday -> closed_now",
      sched: schedule(null, [holidayAcrossMonth]),
      now: "2026-08-01T10:00:00Z",
      slot: { date: "2026-08-01", isAsap: true },
      expected: { ok: false, reason: "closed_now" },
    },
    {
      label: "weekly null + special hours enforces custom hours on that date -> time_outside_hours",
      sched: schedule(null, [specialSunday]),
      now: "2026-07-06T08:00:00Z",
      slot: { date: "2026-07-12", time: "16:00", isAsap: false },
      expected: { ok: false, reason: "time_outside_hours" },
    },
    {
      label: "weekly null + exception skips hours checks on uncovered date inside window",
      sched: schedule(null, [specialSunday]),
      now: "2026-07-06T08:00:00Z",
      slot: { date: "2026-07-13", time: "03:00", isAsap: false },
      expected: { ok: true },
    },
  ])("validateSlot with exceptions: $label", ({ sched, now, slot, expected }) => {
    expect(validateSlot(sched, PARIS, new Date(now), slot)).toEqual(expected);
  });
});

describe("upcomingExceptions (#375)", () => {
  const past: HoursException = { from: "2026-07-01", to: "2026-07-05", ranges: [], note: "Past" };
  const ongoing: HoursException = {
    from: "2026-07-04",
    to: "2026-07-08",
    ranges: [],
    note: "Ongoing",
  };
  const futureLate: HoursException = {
    from: "2026-08-15",
    to: "2026-08-15",
    ranges: [{ open: "10:00", close: "14:00" }],
    note: "Late",
  };
  const futureEarly: HoursException = {
    from: "2026-07-14",
    to: "2026-07-14",
    ranges: [],
    note: "Early",
  };

  it("filters to current or future exceptions in tz, sorts ascending, respects limit, and does not mutate input", () => {
    const input = [futureLate, past, futureEarly, ongoing];
    const snapshot = structuredClone(input);
    // 2026-07-06 04:00 CEST in Paris, 2026-07-05 22:00 EDT in New York
    const instant = new Date("2026-07-06T02:00:00Z");

    expect(upcomingExceptions(input, PARIS, instant)).toEqual([ongoing, futureEarly, futureLate]);
    expect(upcomingExceptions(input, PARIS, instant, 2)).toEqual([ongoing, futureEarly]);
    expect(upcomingExceptions(input, PARIS, instant, 0)).toEqual([]);
    // In New York it is still 2026-07-05, so `past` (ending 2026-07-05) is still current!
    expect(upcomingExceptions(input, NEW_YORK, instant)).toEqual([
      past,
      ongoing,
      futureEarly,
      futureLate,
    ]);
    expect(input).toEqual(snapshot);
  });

  it("throws RangeError for negative or non-integer limit", () => {
    expect(() => upcomingExceptions([], PARIS, new Date("2026-07-06T08:00:00Z"), -1)).toThrow(
      RangeError,
    );
    expect(() => upcomingExceptions([], PARIS, new Date("2026-07-06T08:00:00Z"), 1.5)).toThrow(
      RangeError,
    );
  });
});

describe("groupWeeklyHours (#375)", () => {
  it("groups consecutive days with identical display ranges in EN and FR", () => {
    const en = groupWeeklyHours(STANDARD_WEEK, "en");
    expect(en).toEqual([
      {
        days: ["mon", "tue", "wed", "thu", "fri"],
        label: "Mon–Fri",
        ranges: ["09:00–12:00", "14:00–18:00"],
        closed: false,
      },
      {
        days: ["sat"],
        label: "Saturday",
        ranges: ["10:00–14:00"],
        closed: false,
      },
      {
        days: ["sun"],
        label: "Sunday",
        ranges: [],
        closed: true,
      },
    ]);

    const fr = groupWeeklyHours(STANDARD_WEEK, "fr");
    expect(fr.map((g) => g.label)).toEqual(["lun.–ven.", "samedi", "dimanche"]);
  });

  it("groups overnight ranges by their (+1) display", () => {
    const hours = makeWeek({
      tue: [{ open: "18:00", close: "22:00" }],
      wed: [{ open: "18:00", close: "22:00" }],
      fri: [{ open: "18:00", close: "01:00" }],
    });
    expect(groupWeeklyHours(hours, "en")).toEqual([
      { days: ["mon"], label: "Monday", ranges: [], closed: true },
      { days: ["tue", "wed"], label: "Tue–Wed", ranges: ["18:00–22:00"], closed: false },
      { days: ["thu"], label: "Thursday", ranges: [], closed: true },
      { days: ["fri"], label: "Friday", ranges: ["18:00–01:00 (+1)"], closed: false },
      { days: ["sat", "sun"], label: "Sat–Sun", ranges: [], closed: true },
    ]);
  });

  it("groups an all-closed week", () => {
    expect(groupWeeklyHours(EMPTY_WEEK, "en")).toEqual([
      {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        label: "Mon–Sun",
        ranges: [],
        closed: true,
      },
    ]);
  });
});
describe("overnight ranges (#420)", () => {
  const FRI_NIGHT = makeWeek({ fri: [{ open: "19:00", close: "02:00" }] });
  // 2026-07-10 is Friday, 2026-07-11 Saturday (CEST = UTC+2)
  const at = (iso: string) => new Date(iso);

  it.each([
    {
      label: "overnight 19:00–02:00",
      input: { open: "19:00", close: "02:00" },
      ok: true,
    },
    {
      label: "close at the 06:00 cap",
      input: { open: "19:00", close: "06:00" },
      ok: true,
    },
    {
      label: "close 07:00",
      input: { open: "19:00", close: "07:00" },
      ok: false,
    },
    {
      label: "close 06:01",
      input: { open: "19:00", close: "06:01" },
      ok: false,
    },
    {
      label: "close 00:00 (use 24:00)",
      input: { open: "19:00", close: "00:00" },
      ok: false,
    },
    {
      label: "close equals open",
      input: { open: "02:00", close: "02:00" },
      ok: false,
    },
  ])("timeRangeSchema $label -> $ok", ({ input, ok }) => {
    expect(timeRangeSchema.safeParse(input).success).toBe(ok);
  });

  it("accepts an overnight range only as the last range of a day", () => {
    expect(
      weeklyHoursSchema.safeParse(
        makeWeek({
          fri: [
            { open: "11:00", close: "14:00" },
            { open: "19:00", close: "02:00" },
          ],
        }),
      ).success,
    ).toBe(true);
    expect(
      weeklyHoursSchema.safeParse(
        makeWeek({
          fri: [
            { open: "19:00", close: "02:00" },
            { open: "20:00", close: "22:00" },
          ],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a 4th range", () => {
    const four = [
      { open: "06:00", close: "07:00" },
      { open: "08:00", close: "09:00" },
      { open: "10:00", close: "11:00" },
      { open: "12:00", close: "13:00" },
    ];
    expect(weeklyHoursSchema.safeParse(makeWeek({ mon: four })).success).toBe(false);
  });

  it.each([
    { label: "overlaps", next: { open: "01:00", close: "03:00" } },
    { label: "touches", next: { open: "02:00", close: "05:00" } },
  ])("rejects a spill that $label the next day's first range, on day D", ({ next }) => {
    const parsed = weeklyHoursSchema.safeParse(
      makeWeek({ fri: [{ open: "19:00", close: "02:00" }], sat: [next] }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(["fri", 0, "close"]);
      expect(parsed.error.issues[0].message).toContain("sat");
    }
  });

  it("checks the spill against the next day wrapping sun -> mon", () => {
    expect(
      weeklyHoursSchema.safeParse(
        makeWeek({
          sun: [{ open: "19:00", close: "02:00" }],
          mon: [{ open: "02:01", close: "05:00" }],
        }),
      ).success,
    ).toBe(true);
    expect(
      weeklyHoursSchema.safeParse(
        makeWeek({
          sun: [{ open: "19:00", close: "02:00" }],
          mon: [{ open: "00:00", close: "05:00" }],
        }),
      ).success,
    ).toBe(false);
  });

  it("effectiveRangesForDate clips the start day at 24:00 and adds the spill to the next", () => {
    const sched = schedule(FRI_NIGHT);
    expect(effectiveRangesForDate(sched, "2026-07-10")?.ranges).toEqual([
      { open: "19:00", close: "24:00" },
    ]);
    expect(effectiveRangesForDate(sched, "2026-07-11")?.ranges).toEqual([
      { open: "00:00", close: "02:00" },
    ]);
    expect(effectiveRangesForDate(schedule(null), "2026-07-11")).toBeNull();
  });

  it("is open Sat 01:30 and closed at 02:00, even with a Saturday closure exception", () => {
    const closure: HoursException = {
      from: "2026-07-11",
      to: "2026-07-11",
      ranges: [],
    };
    for (const sched of [schedule(FRI_NIGHT), schedule(FRI_NIGHT, [closure])]) {
      expect(isOpenAt(sched, PARIS, at("2026-07-10T23:30:00Z"))).toBe(true); // Sat 01:30
      expect(isOpenAt(sched, PARIS, at("2026-07-11T00:00:00Z"))).toBe(false); // Sat 02:00
    }
  });

  it("an exception day's last range may be overnight", () => {
    const ex: HoursException = {
      from: "2026-07-14",
      to: "2026-07-14",
      ranges: [{ open: "20:00", close: "03:00" }],
    };
    const sched = schedule(STANDARD_WEEK, [ex]);
    expect(isOpenAt(sched, PARIS, at("2026-07-14T23:00:00Z"))).toBe(true); // Wed 01:00
    expect(hoursExceptionSchema.safeParse(ex).success).toBe(true);
  });

  it("lists slots after midnight and validates them", () => {
    const sched = schedule(FRI_NIGHT);
    const now = at("2026-07-09T10:00:00Z");
    expect(allowedTimes(sched, "2026-07-11", PARIS, now)).toEqual([
      "00:00",
      "00:15",
      "00:30",
      "00:45",
      "01:00",
      "01:15",
      "01:30",
      "01:45",
    ]);
    expect(allowedTimes(sched, "2026-07-10", PARIS, now).at(-1)).toBe("23:45");
    expect(allowedDates(sched, PARIS, now, { horizonDays: 3 })).toEqual([
      "2026-07-10",
      "2026-07-11",
    ]);
    expect(
      validateSlot(sched, PARIS, now, {
        date: "2026-07-11",
        time: "01:00",
        isAsap: false,
      }),
    ).toEqual({ ok: true });
    expect(
      validateSlot(sched, PARIS, now, {
        date: "2026-07-11",
        time: "02:00",
        isAsap: false,
      }),
    ).toEqual({ ok: false, reason: "time_outside_hours" });
  });

  it("nextOpening reports now while the spill is open, else the next start", () => {
    const sched = schedule(FRI_NIGHT);
    expect(nextOpening(sched, PARIS, at("2026-07-10T23:30:00Z"))).toEqual({
      date: "2026-07-11",
      time: "01:30",
    });
    expect(nextOpening(sched, PARIS, at("2026-07-11T10:00:00Z"))).toEqual({
      date: "2026-07-17",
      time: "19:00",
    });
  });
});
