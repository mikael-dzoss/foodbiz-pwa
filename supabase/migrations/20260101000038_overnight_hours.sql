-- ============================================================================
-- Migration: 20260101000038_overnight_hours.sql
-- Description: Overnight opening ranges and at most 3 ranges per day (#420).
--
--   An overnight shift is stored as ONE range owned by the day it starts
--   (e.g. Fri 19:00-02:00, `close < open`) instead of two ranges split at
--   midnight. Rules (mirrors src/domain/opening-hours.ts, keep both in sync):
--     - at most 3 ranges per weekday / exception day (was 4);
--     - `close < open` is allowed only on the LAST range of a day, with
--       00:00 < close <= 06:00 (OVERNIGHT_MAX_CLOSE); close = open is invalid;
--     - weekly hours: an overnight close must be strictly before the next
--       day's first range open (sun wraps to mon);
--     - exception days: last range may be overnight; the spill is not
--       cross-checked against the following day (evaluation merges it).
--
--   Adds:
--     - IMMUTABLE `public.valid_day_ranges(jsonb)`: per-day range-list rules
--       shared by both validators.
--     - `public.valid_weekly_hours` / `public.valid_hours_exceptions` replaced
--       (same signatures) to use it.
--     - STABLE `public.raw_day_ranges` and `public.effective_day_ranges`
--       (mirror `rangesForDate` / `effectiveRangesForDate`): the day's own
--       ranges (overnight last range clipped at 24:00) plus the previous
--       day's spill (00:00-close). The spill belongs to the day the range
--       starts, so a closure exception on day D+1 does not cut D's spill.
--     - `public.is_open_at` and `public.slot_error` resolve ranges through
--       `effective_day_ranges`; all other logic is unchanged.
--       (`collection_point_schedule_hours` needs no change: it only empties or
--       replaces whole days, and the helper reads its output.)
--     - IMMUTABLE `public.merge_overnight_weekly(jsonb)` + data migration:
--       merges `D ...-24:00` + `D+1 00:00-x` pairs (x <= 06:00, D range not
--       starting at 00:00) in business_settings.weekly_hours and
--       collection_points.weekly_hours, failing loudly beforehand if any
--       weekly or exception day would still have more than 3 ranges.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   restore the 20260101000033 bodies of valid_weekly_hours, valid_hours_exceptions,
--   is_open_at and slot_error; drop function public.effective_day_ranges(jsonb, jsonb, date),
--   public.raw_day_ranges(jsonb, jsonb, date), public.valid_day_ranges(jsonb),
--   public.merge_overnight_weekly(jsonb).
--   Merged overnight ranges are not split back.
-- ============================================================================

-- One explicit transaction: the CLI does not wrap migration files, and LOCK TABLE plus the
-- fail-loud check must roll back the validator replacements too.
begin;

set local lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. Validators
-- ----------------------------------------------------------------------------
create or replace function public.valid_day_ranges(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_count integer;
  v_i integer;
  v_range jsonb;
  v_key_count integer;
  v_open text;
  v_close text;
  v_prev_close text;
begin
  if p is null or jsonb_typeof(p) <> 'array' then
    return false;
  end if;

  v_count := jsonb_array_length(p);
  if v_count > 3 then
    return false;
  end if;

  for v_i in 0 .. v_count - 1 loop
    v_range := p -> v_i;
    if jsonb_typeof(v_range) <> 'object' then
      return false;
    end if;

    select count(*) into v_key_count from jsonb_object_keys(v_range);
    if v_key_count <> 2 or not (v_range ? 'open') or not (v_range ? 'close') then
      return false;
    end if;

    if jsonb_typeof(v_range -> 'open') <> 'string' or jsonb_typeof(v_range -> 'close') <> 'string' then
      return false;
    end if;

    v_open := v_range ->> 'open';
    v_close := v_range ->> 'close';

    -- OPEN_TIME_REGEX: 00:00..23:59; CLOSE_TIME_REGEX: 00:00..23:59 or 24:00
    if v_open !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      return false;
    end if;
    if v_close !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' then
      return false;
    end if;

    -- Zero-padded HH:MM ASCII ordering (no ::time cast; locale-independent via COLLATE "C")
    if v_close collate "C" > v_open collate "C" then
      null; -- same-day range
    elsif v_close collate "C" < v_open collate "C"
      and v_i = v_count - 1
      and v_close collate "C" > '00:00' collate "C"
      and v_close collate "C" <= '06:00' collate "C"
    then
      null; -- overnight range: last of the day, closes by 06:00 the next morning
    else
      return false;
    end if;

    -- Strictly sorted, non-overlapping, and non-touching (prev.close < next.open)
    if v_prev_close is not null and not (v_prev_close collate "C" < v_open collate "C") then
      return false;
    end if;

    v_prev_close := v_close;
  end loop;

  return true;
end;
$$;

create or replace function public.valid_weekly_hours(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_days constant text[] := array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  v_key_count integer;
  v_i integer;
  v_day text;
  v_ranges jsonb;
  v_next jsonb;
  v_last jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return false;
  end if;

  select count(*) into v_key_count from jsonb_object_keys(p);
  if v_key_count <> 7 then
    return false;
  end if;

  for v_i in 1 .. 7 loop
    v_day := v_days[v_i];
    if not (p ? v_day) or not public.valid_day_ranges(p -> v_day) then
      return false;
    end if;
  end loop;

  -- An overnight close must stay strictly before the next day's first range (sun wraps to mon).
  for v_i in 1 .. 7 loop
    v_ranges := p -> v_days[v_i];
    v_next := p -> v_days[(v_i % 7) + 1];
    if jsonb_array_length(v_ranges) > 0 and jsonb_array_length(v_next) > 0 then
      v_last := v_ranges -> (jsonb_array_length(v_ranges) - 1);
      if (v_last ->> 'close') collate "C" < (v_last ->> 'open') collate "C"
        and (v_last ->> 'close') collate "C" >= ((v_next -> 0) ->> 'open') collate "C"
      then
        return false;
      end if;
    end if;
  end loop;

  return true;
end;
$$;

create or replace function public.valid_hours_exceptions(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_len integer;
  v_i integer;
  v_ex jsonb;
  v_key_count integer;
  v_has_note boolean;
  v_from text;
  v_to text;
  v_fy integer;
  v_fm integer;
  v_fd integer;
  v_ty integer;
  v_tm integer;
  v_td integer;
  v_max_day integer;
begin
  if p is null or jsonb_typeof(p) <> 'array' then
    return false;
  end if;

  v_len := jsonb_array_length(p);
  if v_len > 100 then
    return false;
  end if;

  for v_i in 0 .. v_len - 1 loop
    v_ex := p -> v_i;
    if jsonb_typeof(v_ex) <> 'object' then
      return false;
    end if;

    v_has_note := v_ex ? 'note';
    select count(*) into v_key_count from jsonb_object_keys(v_ex);
    if v_key_count <> (case when v_has_note then 4 else 3 end)
      or not (v_ex ? 'from')
      or not (v_ex ? 'to')
      or not (v_ex ? 'ranges')
    then
      return false;
    end if;

    if jsonb_typeof(v_ex -> 'from') <> 'string'
      or jsonb_typeof(v_ex -> 'to') <> 'string'
    then
      return false;
    end if;

    v_from := v_ex ->> 'from';
    v_to := v_ex ->> 'to';

    if v_from !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
      or v_to !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
    then
      return false;
    end if;

    -- Validate real calendar dates without non-immutable ::date casts
    v_fy := substr(v_from, 1, 4)::integer;
    v_fm := substr(v_from, 6, 2)::integer;
    v_fd := substr(v_from, 9, 2)::integer;
    if v_fy < 1 then
      return false;
    end if;
    v_max_day := case
      when v_fm in (4, 6, 9, 11) then 30
      when v_fm = 2 then case when (v_fy % 4 = 0 and (v_fy % 100 <> 0 or v_fy % 400 = 0)) then 29 else 28 end
      else 31
    end;
    if v_fd > v_max_day then
      return false;
    end if;

    v_ty := substr(v_to, 1, 4)::integer;
    v_tm := substr(v_to, 6, 2)::integer;
    v_td := substr(v_to, 9, 2)::integer;
    if v_ty < 1 then
      return false;
    end if;
    v_max_day := case
      when v_tm in (4, 6, 9, 11) then 30
      when v_tm = 2 then case when (v_ty % 4 = 0 and (v_ty % 100 <> 0 or v_ty % 400 = 0)) then 29 else 28 end
      else 31
    end;
    if v_td > v_max_day then
      return false;
    end if;

    -- Lexicographical order on zero-padded YYYY-MM-DD (to >= from)
    if v_to collate "C" < v_from collate "C" then
      return false;
    end if;

    -- Inclusive span <= 60 days using IMMUTABLE pg_catalog.make_date & date_mi
    if (pg_catalog.make_date(v_ty, v_tm, v_td) - pg_catalog.make_date(v_fy, v_fm, v_fd)) + 1 > 60 then
      return false;
    end if;

    -- Optional note: string, <= 50 characters
    if v_has_note then
      if jsonb_typeof(v_ex -> 'note') <> 'string' or char_length(btrim(v_ex ->> 'note')) > 50 then
        return false;
      end if;
    end if;

    -- Per-day ranges: same rules as weekly_hours (<= 3, sorted, non-touching, last may be overnight)
    if not public.valid_day_ranges(v_ex -> 'ranges') then
      return false;
    end if;

    -- Multi-day exception (to > from): an overnight last range spills into the next day of the
    -- same exception, so its close must be strictly before that day's first range open.
    if v_to collate "C" > v_from collate "C"
      and jsonb_array_length(v_ex -> 'ranges') > 0
    then
      if (((v_ex -> 'ranges') -> (jsonb_array_length(v_ex -> 'ranges') - 1)) ->> 'close') collate "C"
           < (((v_ex -> 'ranges') -> (jsonb_array_length(v_ex -> 'ranges') - 1)) ->> 'open') collate "C"
        and (((v_ex -> 'ranges') -> (jsonb_array_length(v_ex -> 'ranges') - 1)) ->> 'close') collate "C"
           >= (((v_ex -> 'ranges') -> 0) ->> 'open') collate "C"
      then
        return false;
      end if;
    end if;
  end loop;

  -- Periods must not overlap each other (adjacent days to1 + 1 = from2 are allowed).
  if v_len > 1 and exists (
    select 1
    from jsonb_array_elements(p) with ordinality as a(elem, ord)
    join jsonb_array_elements(p) with ordinality as b(elem, ord)
      on a.ord < b.ord
     and (a.elem ->> 'from') collate "C" <= (b.elem ->> 'to') collate "C"
     and (b.elem ->> 'from') collate "C" <= (a.elem ->> 'to') collate "C"
  ) then
    return false;
  end if;

  return true;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Data migration: merge `D ...-24:00` + `D+1 00:00-x` into one overnight range
--    (Validators in section 1 are already updated so the merged overnight
--     ranges satisfy the CHECK constraints on UPDATE.)
-- ----------------------------------------------------------------------------
create or replace function public.merge_overnight_weekly(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_days constant text[] := array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  v_result jsonb := p;
  v_i integer;
  v_day text;
  v_next_day text;
  v_ranges jsonb;
  v_next jsonb;
  v_last jsonb;
  v_first jsonb;
  v_len integer;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return p;
  end if;

  for v_i in 1 .. 7 loop
    v_day := v_days[v_i];
    v_next_day := v_days[(v_i % 7) + 1];
    v_ranges := v_result -> v_day;
    v_next := v_result -> v_next_day;
    v_len := jsonb_array_length(v_ranges);
    if v_len > 0 and jsonb_array_length(v_next) > 0 then
      v_last := v_ranges -> (v_len - 1);
      v_first := v_next -> 0;
      if (v_last ->> 'close') = '24:00'
        and (v_last ->> 'open') <> '00:00'
        and (v_first ->> 'open') = '00:00'
        and (v_first ->> 'close') collate "C" <= '06:00' collate "C"
        and (v_first ->> 'close') collate "C" < (v_last ->> 'open') collate "C"
      then
        v_result := jsonb_set(
          v_result,
          array[v_day],
          (v_ranges - (v_len - 1))
            || jsonb_build_array(jsonb_build_object('open', v_last ->> 'open', 'close', v_first ->> 'close'))
        );
        v_result := jsonb_set(v_result, array[v_next_day], v_next - 0);
      end if;
    end if;
  end loop;
  return v_result;
end;
$$;

-- Prevent concurrent writes while validating and migrating legacy rows (lock_timeout still applies).
lock table public.business_settings, public.collection_points in share row exclusive mode;

-- Fail loudly before updating if any merged weekly_hours or hours_exceptions would still fail
-- the new validators (manual cleanup needed before the stricter CHECK constraints can hold).
do $$
declare
  v_bad_bs_weekly integer;
  v_bad_cp_weekly integer;
  v_bad_bs_exceptions integer;
begin
  select count(*)
    into v_bad_bs_weekly
    from public.business_settings bs
   where bs.weekly_hours is not null
     and not public.valid_weekly_hours(public.merge_overnight_weekly(bs.weekly_hours));

  select count(*)
    into v_bad_cp_weekly
    from public.collection_points cp
   where cp.weekly_hours is not null
     and not public.valid_weekly_hours(public.merge_overnight_weekly(cp.weekly_hours));

  select count(*)
    into v_bad_bs_exceptions
    from public.business_settings bs
   where not public.valid_hours_exceptions(bs.hours_exceptions);

  if v_bad_bs_weekly + v_bad_cp_weekly + v_bad_bs_exceptions > 0 then
    raise exception 'OVERNIGHT_HOURS_MIGRATION: invalid hours remain after overnight merge (business_settings.weekly_hours=%, collection_points.weekly_hours=%, business_settings.hours_exceptions=%); fix them before applying 20260101000038',
      v_bad_bs_weekly, v_bad_cp_weekly, v_bad_bs_exceptions;
  end if;
end;
$$;

update public.business_settings
set weekly_hours = public.merge_overnight_weekly(weekly_hours)
where weekly_hours is not null
  and public.merge_overnight_weekly(weekly_hours) is distinct from weekly_hours;

update public.collection_points
set weekly_hours = public.merge_overnight_weekly(weekly_hours)
where weekly_hours is not null
  and public.merge_overnight_weekly(weekly_hours) is distinct from weekly_hours;

-- ----------------------------------------------------------------------------
-- 3. Evaluation helpers (mirror rangesForDate and effectiveRangesForDate)
-- ----------------------------------------------------------------------------
-- The day's own ranges as stored: an exception covering the date overrides weekly hours (even
-- when weekly is null). NULL = no structured data for that date (unconstrained).
create or replace function public.raw_day_ranges(p_hours jsonb, p_exceptions jsonb, p_date date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_days constant text[] := array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  v_date_str text := to_char(p_date::timestamp, 'YYYY-MM-DD');
  v_ex_ranges jsonb;
begin
  if p_exceptions is not null and jsonb_typeof(p_exceptions) = 'array' then
    select ex -> 'ranges'
      into v_ex_ranges
    from jsonb_array_elements(p_exceptions) as ex
    where (ex ->> 'from') collate "C" <= v_date_str collate "C"
      and v_date_str collate "C" <= (ex ->> 'to') collate "C"
    limit 1;

    if found then
      return v_ex_ranges;
    end if;
  end if;

  if p_hours is null then
    return null;
  end if;
  return p_hours -> v_days[extract(isodow from p_date)::integer];
end;
$$;

-- Same-day ranges for the date: own ranges (an overnight last range clipped at 24:00) plus the
-- previous day's overnight spill (00:00-close), merged when they overlap or touch. NULL exactly
-- when raw_day_ranges is NULL. The spill is read from the previous day's own ranges, so a closure
-- exception on `p_date` does not cut it.
create or replace function public.effective_day_ranges(p_hours jsonb, p_exceptions jsonb, p_date date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_own jsonb := public.raw_day_ranges(p_hours, p_exceptions, p_date);
  v_prev jsonb;
  v_prev_last jsonb;
  v_pieces jsonb := '[]'::jsonb;
  v_piece record;
  v_out jsonb := '[]'::jsonb;
  v_cur_open text;
  v_cur_close text;
begin
  if v_own is null or jsonb_typeof(v_own) <> 'array' then
    return v_own;
  end if;

  v_prev := public.raw_day_ranges(p_hours, p_exceptions, p_date - 1);
  if v_prev is not null and jsonb_typeof(v_prev) = 'array' and jsonb_array_length(v_prev) > 0 then
    v_prev_last := v_prev -> (jsonb_array_length(v_prev) - 1);
    if (v_prev_last ->> 'close') collate "C" < (v_prev_last ->> 'open') collate "C" then
      v_pieces := jsonb_build_array(jsonb_build_object('open', '00:00', 'close', v_prev_last ->> 'close'));
    end if;
  end if;

  v_pieces := v_pieces || coalesce(
    (
      select jsonb_agg(
        case
          when (r ->> 'close') collate "C" < (r ->> 'open') collate "C"
            then jsonb_build_object('open', r ->> 'open', 'close', '24:00')
          else r
        end
      )
      from jsonb_array_elements(v_own) as r
    ),
    '[]'::jsonb
  );

  for v_piece in
    select r ->> 'open' as o, r ->> 'close' as c
    from jsonb_array_elements(v_pieces) as r
    order by (r ->> 'open') collate "C"
  loop
    if v_cur_open is not null and v_piece.o collate "C" <= v_cur_close collate "C" then
      if v_piece.c collate "C" > v_cur_close collate "C" then
        v_cur_close := v_piece.c;
      end if;
    else
      if v_cur_open is not null then
        v_out := v_out || jsonb_build_array(jsonb_build_object('open', v_cur_open, 'close', v_cur_close));
      end if;
      v_cur_open := v_piece.o;
      v_cur_close := v_piece.c;
    end if;
  end loop;

  if v_cur_open is not null then
    v_out := v_out || jsonb_build_array(jsonb_build_object('open', v_cur_open, 'close', v_cur_close));
  end if;

  return v_out;
end;
$$;

create or replace function public.is_open_at(
  p_hours jsonb,
  p_exceptions jsonb,
  p_tz text,
  p_at timestamptz
)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_local timestamp;
  v_hhmm text;
  v_ranges jsonb;
begin
  if p_tz is null or p_at is null then
    raise exception 'INVALID_ARGUMENT: p_tz and p_at must not be null'
      using errcode = '22023';
  end if;

  v_local := p_at at time zone p_tz;
  v_hhmm := to_char(v_local, 'HH24:MI');

  v_ranges := public.effective_day_ranges(p_hours, p_exceptions, v_local::date);
  if v_ranges is null then
    -- No structured data for the date: unconstrained (open).
    return true;
  end if;

  if jsonb_typeof(v_ranges) <> 'array' then
    return false;
  end if;

  return exists (
    select 1
    from jsonb_array_elements(v_ranges) as r
    where (r ->> 'open') collate "C" <= v_hhmm collate "C"
      and v_hhmm collate "C" < (r ->> 'close') collate "C"
  );
end;
$$;

create or replace function public.slot_error(
  p_hours jsonb,
  p_exceptions jsonb,
  p_tz text,
  p_now timestamptz,
  p_date date,
  p_time time,
  p_is_asap boolean,
  p_horizon_days integer default 30,
  p_step_minutes integer default 15,
  p_lead_minutes integer default 0
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_local_now timestamp;
  v_today date;
  v_now_min integer;
  v_ranges jsonb;
  v_time_min integer;
  v_min_min integer;
begin
  if p_now is null or p_tz is null then
    raise exception 'INVALID_ARGUMENT: p_now and p_tz must not be null'
      using errcode = '22023';
  end if;

  if p_step_minutes is null or p_step_minutes <= 0 then
    raise exception 'INVALID_ARGUMENT: p_step_minutes must be a positive integer'
      using errcode = '22023';
  end if;

  if p_lead_minutes is null or p_lead_minutes < 0 then
    raise exception 'INVALID_ARGUMENT: p_lead_minutes must be a non-negative integer'
      using errcode = '22023';
  end if;

  if p_horizon_days is null or p_horizon_days < 0 then
    raise exception 'INVALID_HORIZON_DAYS: horizon must be a non-negative integer'
      using errcode = '22023';
  end if;

  v_local_now := p_now at time zone p_tz;
  v_today := v_local_now::date;

  -- Booking window [today, today + horizon] always applies, even when weekly_hours is null.
  if p_date is null or p_date < v_today or p_date > (v_today + p_horizon_days) then
    return 'date_out_of_window';
  end if;

  if coalesce(p_is_asap, false) then
    if public.is_open_at(p_hours, p_exceptions, p_tz, p_now) then
      return null;
    end if;
    return 'closed_now';
  end if;

  -- Same-day ranges for p_date incl. the previous day's overnight spill (mirrors
  -- effectiveRangesForDate); NULL = no structured data for the date, hours checks skipped.
  v_ranges := public.effective_day_ranges(p_hours, p_exceptions, p_date);
  if v_ranges is null then
    return null;
  end if;

  if jsonb_typeof(v_ranges) <> 'array' or jsonb_array_length(v_ranges) = 0 then
    return 'closed_day';
  end if;

  v_now_min := extract(hour from v_local_now)::integer * 60
    + extract(minute from v_local_now)::integer;

  if p_time is not null then
    -- Parity with TS OPEN_TIME_REGEX (HH:MM only): non-zero seconds are invalid.
    if extract(second from p_time) <> 0 then
      return 'time_outside_hours';
    end if;

    v_time_min := extract(hour from p_time)::integer * 60
      + extract(minute from p_time)::integer;

    -- Half-open [open, close) check first (24:00:00 -> 1440, always outside [open, close)).
    if not exists (
      select 1
      from jsonb_array_elements(v_ranges) as r
      where (left(r ->> 'open', 2)::integer * 60 + right(r ->> 'open', 2)::integer) <= v_time_min
        and v_time_min < (left(r ->> 'close', 2)::integer * 60 + right(r ->> 'close', 2)::integer)
    ) then
      return 'time_outside_hours';
    end if;

    -- Lead = 0 -> strictly after current local minute (time >= now + 1); else time >= now + lead.
    if p_date = v_today
      and v_time_min < v_now_min + (case when p_lead_minutes > 0 then p_lead_minutes else 1 end)
    then
      return 'time_in_past';
    end if;

    return null;
  end if;

  -- Time-optional scheduled order: require at least one stepped slot (p_step_minutes, p_lead_minutes)
  -- remaining on p_date. Each range [open, close) has last stepped slot:
  --   open + ((close - 1 - open) / step) * step.
  v_min_min := case
    when p_date = v_today then v_now_min + (case when p_lead_minutes > 0 then p_lead_minutes else 1 end)
    else 0
  end;

  if not exists (
    select 1
    from jsonb_array_elements(v_ranges) as r,
    lateral (
      select
        left(r ->> 'open', 2)::integer * 60 + right(r ->> 'open', 2)::integer as open_min,
        left(r ->> 'close', 2)::integer * 60 + right(r ->> 'close', 2)::integer as close_min
    ) as bounds
    where bounds.close_min > bounds.open_min
      and (bounds.open_min + ((bounds.close_min - 1 - bounds.open_min) / p_step_minutes) * p_step_minutes) >= v_min_min
  ) then
    return 'time_in_past';
  end if;

  -- Time-less order for today is dispatched like ASAP (null time = ASAP in order views):
  -- reject with closed_now unless open now (after time_in_past, mirrors validateSlot).
  if p_date = v_today and not public.is_open_at(p_hours, p_exceptions, p_tz, p_now) then
    return 'closed_now';
  end if;

  return null;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Function execute grants
-- ----------------------------------------------------------------------------
revoke all on function public.valid_day_ranges(jsonb) from public, anon, authenticated;
grant execute on function public.valid_day_ranges(jsonb) to authenticated, service_role;

revoke all on function public.raw_day_ranges(jsonb, jsonb, date) from public, anon, authenticated;
grant execute on function public.raw_day_ranges(jsonb, jsonb, date) to service_role;

revoke all on function public.effective_day_ranges(jsonb, jsonb, date) from public, anon, authenticated;
grant execute on function public.effective_day_ranges(jsonb, jsonb, date) to service_role;

revoke all on function public.merge_overnight_weekly(jsonb) from public, anon, authenticated;
grant execute on function public.merge_overnight_weekly(jsonb) to service_role;

commit;
