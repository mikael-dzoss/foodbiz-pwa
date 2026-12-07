-- ============================================================================
-- Migration: 20260101000049_beta_feedback.sql
-- Description: Storage foundation for in-app beta feedback (#514):
--
--   1. `public.beta_feedback`: write-only (for API roles) tester feedback rows
--      with surface/path/locale/theme/viewport/user_agent/release context,
--      nullable `member_user_id` set to `auth.uid()` only when the caller is a
--      member of `business_id` (else `null`), trimmed message (10..4000 code
--      points using the explicit ECMAScript whitespace class so SQL and Zod
--      never diverge on NBSP/NNBSP/BOM across locales), pre-recorded
--      `attachment_paths` (<= 3), and owner triage fields (`status`,
--      `triage_note`). RLS enabled with NO policies and all privileges revoked
--      from `public`, `anon`, and `authenticated` (owner reads/triages via
--      Supabase dashboard / `service_role`).
--   2. Widens `public.rate_limit_attempts` `bucket` CHECK constraint with
--      `'feedback_business'`, `'feedback_global'` and `'feedback_user'`.
--   3. `public.submit_beta_feedback(...)`: `SECURITY DEFINER` RPC (empty
--      `search_path`) callable by `anon` and `authenticated`. Validates all
--      inputs, requires `auth.uid()` + `public.is_business_member(p_business_id)`
--      for `p_surface = 'manager'`, keeps `p_surface = 'storefront'` open to
--      `anon` (recording `member_user_id` only for members of `p_business_id`),
--      verifies the business exists, enforces per-business (30/hour) and global
--      (60/hour) and, for signed-in callers, per-person (20/hour) database rate limits via `rate_limit_*` helpers (raising the
--      same `RATE_LIMITED` error for both so callers cannot distinguish buckets),
--      pre-records `<feedback_id>/<n>.webp` paths for `n` in `0..count-1`,
--      inserts the row, and returns `(feedback_id, attachment_paths)`.
--      Per-IP rate limiting stays in the application layer (#491 / #515).
--   4. Private `feedback-screenshots` storage bucket (2 MB, `image/webp` only —
--      client downscales to WebP in #515 so stored `.webp` paths match content)
--      with INSERT-only policies for `anon` and `authenticated` gated by
--      `public.can_upload_feedback_attachment(object_name)` (exact match in a
--      row's `attachment_paths` created within the last 15 minutes). No
--      SELECT/UPDATE/DELETE policies so objects cannot be listed, read,
--      overwritten/upserted, or deleted by API callers. Orphan attachments are
--      purged by #517.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   -- 1. Delete all objects in `feedback-screenshots` via Storage API (or SQL
--   --    with `storage.allow_delete_query` enabled for `storage.protect_delete()`):
--   --    set local storage.allow_delete_query = 'true';
--   --    delete from storage.objects where bucket_id = 'feedback-screenshots';
--   drop policy if exists feedback_screenshots_insert_authenticated on storage.objects;
--   drop policy if exists feedback_screenshots_insert_anon on storage.objects;
--   delete from storage.buckets where id = 'feedback-screenshots';
--   revoke execute on function public.can_upload_feedback_attachment(text) from anon, authenticated;
--   drop function if exists public.can_upload_feedback_attachment(text);
--   revoke execute on function public.submit_beta_feedback(uuid, text, text, text, text, text, text, text, text, integer) from anon, authenticated;
--   drop function if exists public.submit_beta_feedback(uuid, text, text, text, text, text, text, text, text, integer);
--   drop table if exists public.beta_feedback;
--   -- 2. Remove feedback rate-limit rows before narrowing the CHECK constraint:
--   --    delete from public.rate_limit_attempts where bucket in ('feedback_business', 'feedback_global', 'feedback_user');
--   --    alter table public.rate_limit_attempts drop constraint if exists rate_limit_attempts_bucket_check;
--   --    alter table public.rate_limit_attempts add constraint rate_limit_attempts_bucket_check
--   --      check (bucket in ('order_phone', 'order_business', 'lookup_phone', 'lookup_business'));
-- ============================================================================

set lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. Private beta_feedback table (owner reads via dashboard / service_role)
-- ----------------------------------------------------------------------------
create table if not exists public.beta_feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  surface text not null check (surface in ('storefront', 'manager')),
  path text not null check (char_length(path) between 1 and 512),
  locale text not null check (locale in ('en', 'fr')),
  theme text check (theme is null or theme in ('light', 'dark', 'system')),
  viewport text check (viewport is null or char_length(viewport) <= 32),
  user_agent text check (user_agent is null or char_length(user_agent) <= 512),
  release text check (release is null or char_length(release) <= 64),
  business_id uuid not null references public.businesses(id) on delete cascade,
  member_user_id uuid references auth.users(id) on delete set null,
  -- Explicit ECMAScript WhiteSpace | LineTerminator class (matches `trimFeedbackText` in
  -- `src/domain/feedback.ts`) so NBSP (U+00A0), figure space (U+2007), narrow NBSP (U+202F),
  -- and BOM (U+FEFF) are trimmed identically regardless of Postgres LC_CTYPE.
  message text not null check (
    char_length(message) between 10 and 4000
    and char_length(
      pg_catalog.regexp_replace(
        message,
        '^[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
        '',
        'g'
      )
    ) >= 10
  ),
  attachment_paths text[] not null default '{}' check (cardinality(attachment_paths) <= 3),
  status text not null default 'new' check (status in ('new', 'triaged', 'done')),
  triage_note text
);

alter table public.beta_feedback enable row level security;

-- Default deny: no RLS policies and no direct privileges for public/anon/authenticated.
-- Explicit DML grant for service_role so owner triage and purge jobs (#517) work with
-- hosted Supabase's empty default privileges (migration 030).
revoke all on table public.beta_feedback from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.beta_feedback to service_role;

create index if not exists idx_beta_feedback_business_created
  on public.beta_feedback (business_id, created_at desc);

create index if not exists idx_beta_feedback_member_user_id
  on public.beta_feedback (member_user_id)
  where member_user_id is not null;

-- ----------------------------------------------------------------------------
-- 2. Widen rate_limit_attempts bucket CHECK constraint safely
-- ----------------------------------------------------------------------------
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_catalog.pg_constraint as c
    join pg_catalog.pg_attribute as a
      on a.attrelid = c.conrelid
     and a.attnum = any(c.conkey)
    where c.conrelid = 'public.rate_limit_attempts'::regclass
      and c.contype = 'c'
      and a.attname = 'bucket'
  loop
    execute pg_catalog.format(
      'alter table public.rate_limit_attempts drop constraint %I',
      v_conname
    );
  end loop;
end $$;

alter table public.rate_limit_attempts
  add constraint rate_limit_attempts_bucket_check
  check (
    bucket in (
      'order_phone',
      'order_business',
      'lookup_phone',
      'lookup_business',
      'feedback_business',
      'feedback_global',
      'feedback_user'
    )
  );

-- ----------------------------------------------------------------------------
-- 3. SECURITY DEFINER submit RPC (anon + authenticated)
-- ----------------------------------------------------------------------------
-- Validates every input, requires membership (`public.is_business_member`) when
-- `p_surface = 'manager'`, verifies the target business exists, sets
-- `member_user_id` to `auth.uid()` only when the caller is a member of
-- `p_business_id` (else `null`), enforces database-side per-business (30/hour,
-- advisory-locked) and global (60/hour, lock-free soft flood brake) rate limits
-- returning an identical `RATE_LIMITED` error for both, and pre-records exact
-- `<feedback_id>/<n>.webp` attachment paths for `n` in `0..p_attachment_count - 1`.
--
-- Per-IP rate limiting stays in the application layer (`src/lib/request/client-ip.ts`
-- from #491) inside the feedback Server Action (#515), because the database cannot
-- trust client IP headers. Lower global cap (60/hour) bounds direct PostgREST callers
-- that bypass the Server Action.
--
-- Nullable arguments carry `default null` (keeping the canonical parameter order)
-- so both PostgREST callers and `scripts/db-types.mjs` treat them as optional;
-- `p_message` is still required and validated non-null inside the body.
--
-- Error codes (keep in sync with `src/domain/feedback.ts` and `supabase/adapter.ts`):
--   22023  FEEDBACK_INVALID: ...
--   42501  FEEDBACK_FORBIDDEN: manager feedback requires business membership
--   P0002  FEEDBACK_BUSINESS_NOT_FOUND: unknown business
--   P0006  RATE_LIMITED: too many feedback submissions, try again later
create or replace function public.submit_beta_feedback(
  p_business_id uuid,
  p_surface text,
  p_path text,
  p_locale text,
  p_theme text default null,
  p_viewport text default null,
  p_user_agent text default null,
  p_release text default null,
  p_message text default null,
  p_attachment_count integer default 0
)
returns table(
  feedback_id uuid,
  attachment_paths text[]
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_business_limit constant integer := 30;
  c_global_limit constant integer := 60;
  c_user_limit constant integer := 20;
  c_rate_window constant interval := interval '1 hour';
  c_global_bucket_uuid constant uuid := '00000000-0000-0000-0000-000000000000';
  c_min_message_length constant integer := 10;
  c_max_message_length constant integer := 4000;
  c_max_path_length constant integer := 512;
  c_max_viewport_length constant integer := 32;
  c_max_user_agent_length constant integer := 512;
  c_max_release_length constant integer := 64;
  c_max_attachments constant integer := 3;
  -- Matches ECMAScript String.prototype.trim() / `trimFeedbackText` in src/domain/feedback.ts.
  c_trim_pattern constant text := '^[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+$';

  v_uid uuid := auth.uid();
  v_is_member boolean := false;
  v_member_user_id uuid := null;
  v_path text;
  v_viewport text;
  v_user_agent text;
  v_release text;
  v_message text;
  v_business_key text;
  v_global_key text;
  v_user_key text;
  v_feedback_id uuid;
  v_attachment_paths text[];
begin
  if p_business_id is null then
    raise exception 'FEEDBACK_INVALID: business_id is required' using errcode = '22023';
  end if;

  if p_surface is null or p_surface not in ('storefront', 'manager') then
    raise exception 'FEEDBACK_INVALID: invalid surface' using errcode = '22023';
  end if;

  v_is_member := v_uid is not null and public.is_business_member(p_business_id);

  if p_surface = 'manager' and not v_is_member then
    raise exception 'FEEDBACK_FORBIDDEN: manager feedback requires business membership'
      using errcode = '42501';
  end if;

  v_member_user_id := case when v_is_member then v_uid else null end;

  if p_path is null or p_path ~ '[\u0001-\u001F\u007F-\u009F]' then
    raise exception 'FEEDBACK_INVALID: invalid path' using errcode = '22023';
  end if;
  v_path := pg_catalog.regexp_replace(p_path, c_trim_pattern, '', 'g');
  if pg_catalog.char_length(v_path) < 1 or pg_catalog.char_length(v_path) > c_max_path_length then
    raise exception 'FEEDBACK_INVALID: invalid path' using errcode = '22023';
  end if;

  if p_locale is null or p_locale not in ('en', 'fr') then
    raise exception 'FEEDBACK_INVALID: invalid locale' using errcode = '22023';
  end if;

  if p_theme is not null and p_theme not in ('light', 'dark', 'system') then
    raise exception 'FEEDBACK_INVALID: invalid theme' using errcode = '22023';
  end if;

  if p_viewport is not null then
    if p_viewport ~ '[\u0001-\u001F\u007F-\u009F]' then
      raise exception 'FEEDBACK_INVALID: invalid viewport' using errcode = '22023';
    end if;
    v_viewport := nullif(pg_catalog.regexp_replace(p_viewport, c_trim_pattern, '', 'g'), '');
    if v_viewport is not null and pg_catalog.char_length(v_viewport) > c_max_viewport_length then
      raise exception 'FEEDBACK_INVALID: invalid viewport' using errcode = '22023';
    end if;
  end if;

  if p_user_agent is not null then
    if p_user_agent ~ '[\u0001-\u001F\u007F-\u009F]' then
      raise exception 'FEEDBACK_INVALID: invalid user_agent' using errcode = '22023';
    end if;
    v_user_agent := nullif(pg_catalog.regexp_replace(p_user_agent, c_trim_pattern, '', 'g'), '');
    if v_user_agent is not null and pg_catalog.char_length(v_user_agent) > c_max_user_agent_length then
      raise exception 'FEEDBACK_INVALID: invalid user_agent' using errcode = '22023';
    end if;
  end if;

  if p_release is not null then
    if p_release ~ '[\u0001-\u001F\u007F-\u009F]' then
      raise exception 'FEEDBACK_INVALID: invalid release' using errcode = '22023';
    end if;
    v_release := nullif(pg_catalog.regexp_replace(p_release, c_trim_pattern, '', 'g'), '');
    if v_release is not null and pg_catalog.char_length(v_release) > c_max_release_length then
      raise exception 'FEEDBACK_INVALID: invalid release' using errcode = '22023';
    end if;
  end if;

  if p_message is null then
    raise exception 'FEEDBACK_INVALID: message must be between 10 and 4000 characters' using errcode = '22023';
  end if;
  v_message := pg_catalog.regexp_replace(p_message, c_trim_pattern, '', 'g');
  if pg_catalog.char_length(v_message) < c_min_message_length
     or pg_catalog.char_length(v_message) > c_max_message_length then
    raise exception 'FEEDBACK_INVALID: message must be between 10 and 4000 characters' using errcode = '22023';
  end if;

  if p_attachment_count is null
     or p_attachment_count < 0
     or p_attachment_count > c_max_attachments then
    raise exception 'FEEDBACK_INVALID: attachment_count must be between 0 and 3' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.businesses as b
    where b.id = p_business_id
  ) then
    raise exception 'FEEDBACK_BUSINESS_NOT_FOUND: unknown business' using errcode = 'P0002';
  end if;

  v_business_key := public.rate_limit_key(p_business_id, '');
  v_global_key := public.rate_limit_key(c_global_bucket_uuid, 'global');

  -- Per-business first (advisory-locked on the business key; feedback traffic is low),
  -- then lock-free global flood brake so one tenant cannot stall another. Both raise the
  -- exact same error so callers cannot tell which bucket tripped.
  if public.rate_limit_is_exceeded('feedback_business', v_business_key, c_business_limit, c_rate_window, true) then
    raise exception 'RATE_LIMITED: too many feedback submissions, try again later' using errcode = 'P0006';
  end if;

  if public.rate_limit_is_exceeded('feedback_global', v_global_key, c_global_limit, c_rate_window, false) then
    raise exception 'RATE_LIMITED: too many feedback submissions, try again later' using errcode = 'P0006';
  end if;

  -- Per person (20/hour) for signed-in callers, across businesses. Anonymous storefront
  -- testers are limited per IP in the Server Action (#515).
  if v_uid is not null then
    v_user_key := public.rate_limit_key(c_global_bucket_uuid, 'user:' || v_uid::text);
    if public.rate_limit_is_exceeded('feedback_user', v_user_key, c_user_limit, c_rate_window, false) then
      raise exception 'RATE_LIMITED: too many feedback submissions, try again later' using errcode = 'P0006';
    end if;
  end if;

  perform public.rate_limit_record('feedback_business', v_business_key);
  perform public.rate_limit_record('feedback_global', v_global_key);
  if v_user_key is not null then
    perform public.rate_limit_record('feedback_user', v_user_key);
  end if;

  v_feedback_id := pg_catalog.gen_random_uuid();
  if p_attachment_count > 0 then
    select pg_catalog.array_agg(v_feedback_id::text || '/' || n::text || '.webp' order by n)
    into v_attachment_paths
    from pg_catalog.generate_series(0, p_attachment_count - 1) as n;
  else
    v_attachment_paths := '{}'::text[];
  end if;

  insert into public.beta_feedback (
    id,
    surface,
    path,
    locale,
    theme,
    viewport,
    user_agent,
    release,
    business_id,
    member_user_id,
    message,
    attachment_paths
  ) values (
    v_feedback_id,
    p_surface,
    v_path,
    p_locale,
    p_theme,
    v_viewport,
    v_user_agent,
    v_release,
    p_business_id,
    v_member_user_id,
    v_message,
    v_attachment_paths
  );

  return query select v_feedback_id, v_attachment_paths;
end;
$$;

revoke all on function public.submit_beta_feedback(uuid, text, text, text, text, text, text, text, text, integer)
  from public, service_role;
grant execute on function public.submit_beta_feedback(uuid, text, text, text, text, text, text, text, text, integer)
  to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Private feedback-screenshots bucket & write-once INSERT policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'feedback-screenshots',
  'feedback-screenshots',
  false,
  2097152, -- 2 MB (2 * 1024 * 1024)
  array['image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Allows uploading an object only if a `beta_feedback` row created strictly within
-- the last 15 minutes pre-recorded `object_name` verbatim in `attachment_paths`.
-- Extracting the leading canonical lowercase UUID turns the check into a PK lookup.
create or replace function public.can_upload_feedback_attachment(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when object_name is not null
      and object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
    then exists (
      select 1
      from public.beta_feedback as fb
      where fb.id = (pg_catalog.split_part(object_name, '/', 1))::uuid
        and object_name = any(fb.attachment_paths)
        and fb.created_at > now() - interval '15 minutes'
    )
    else false
  end;
$$;

revoke all on function public.can_upload_feedback_attachment(text) from public, service_role;
grant execute on function public.can_upload_feedback_attachment(text) to anon, authenticated;

-- Explicit INSERT-only policies per role (no SELECT/UPDATE/DELETE policies, so API
-- callers cannot list, read, upsert/overwrite, or delete feedback screenshots).
create policy feedback_screenshots_insert_anon
  on storage.objects for insert to anon
  with check (
    bucket_id = 'feedback-screenshots'
    and public.can_upload_feedback_attachment(name)
  );

create policy feedback_screenshots_insert_authenticated
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'feedback-screenshots'
    and public.can_upload_feedback_attachment(name)
  );

reset lock_timeout;
