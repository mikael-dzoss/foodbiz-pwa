-- ============================================================================
-- Migration: 20260101000055_analytics_events.sql
-- Description: Cookieless product analytics & feature_interest events (#110):
--
--   1. `public.analytics_events`: write-only (for API roles) cookieless events
--      recording `page_view` and `feature_interest` across storefront and
--      manager surfaces without cookies, user IDs, IP addresses, or raw user
--      agents (optional coarse `device_class`: `'mobile' | 'desktop'`, optional
--      `referrer_host` lowercase hostname only, normalized token-stripped `path`).
--      RLS enabled with NO policies and all privileges revoked from `public`,
--      `anon`, and `authenticated` (owner reads via Supabase dashboard /
--      `service_role`).
--   2. Widens `public.rate_limit_attempts` `bucket` CHECK constraint with
--      `'analytics_business'` and `'analytics_global'`, preserving all buckets
--      from migrations 049 and 050.
--   3. `public.record_analytics_event(...)`: `SECURITY DEFINER` RPC (empty
--      `search_path`) callable by `anon` and `authenticated`.
--      - Sanitisation & validation (direct PostgREST calls bypass the TS
--        normaliser): rejects control chars, query strings (`?`), fragments
--        (`#`), protocol-relative/double slashes (`//`), raw order tokens
--        (anything under `/order/` or `/<locale>/order/` other than `[token]`),
--        raw invite tokens (anything under `/manage/invite/` other than
--        `[token]` or `accept`), `feature_key` outside `^[a-z0-9_.-]{1,128}$`,
--        and `referrer_host` outside `^[a-z0-9.-]{1,253}$`. Mirrored as table
--        CHECK constraints on `public.analytics_events`.
--      - Trust model: `manager` events with non-null `p_business_id` require
--        `auth.uid()` + `public.is_business_member(p_business_id)` (`42501`).
--        Storefront events (`p_surface = 'storefront'`) are NOT membership-
--        checked: any caller (`anon` or `authenticated`) can attribute
--        storefront events to an existing `business_id`. Because `anon` and
--        `authenticated` have no read path on `analytics_events`, the impact
--        of spoofed attribution is metrics-only.
--      - Rate caps & concurrency: `anon` can invoke this RPC directly and
--        Postgres cannot read client IPs, so DB rate caps (`analytics_business`
--        = 2,000 / 10 min, `analytics_global` = 4,000 / 10 min) serve as a
--        shared abuse backstop sized with headroom above normal busy-day
--        storefront + manager traffic. A sustained flood can trip the shared
--        cap and drop legitimate events (silent, analytics telemetry only).
--        Both buckets use lock-free check-then-record (`p_lock = false`) so
--        analytics writes never block behind advisory locks; concurrent bursts
--        at the boundary can therefore overshoot slightly. Revoking `anon`
--        `EXECUTE` would require a server-only `service_role` path we
--        deliberately avoid.
--   4. Retention math in `public.purge_unbound_accounts(integer)`:
--      - Worst-case global insert ceiling under the DB caps:
--        4,000 events / 10 min * 6 windows/hr * 24 hr/day = 576,000 rows/day
--        (per-business ceiling: 2,000 / 10 min = 288,000 rows/day).
--      - Retention purge runs hourly (`'17 * * * *'` via `pg_cron`) and
--        deletes expired `analytics_events` (> 13 months) in a bounded loop of
--        up to 20 batches of 5,000 rows (exiting early when a batch deletes
--        fewer than 5,000 rows): up to 100,000 rows/hour = 2,400,000 rows/day,
--        more than 4.1x the 24/7 global insert ceiling so retention always
--        keeps up with inserts.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   -- Restore purge_unbound_accounts(integer) from migration 054 if needed.
--   revoke execute on function public.record_analytics_event(text, text, text, uuid, text, text, text, text) from anon, authenticated;
--   drop function if exists public.record_analytics_event(text, text, text, uuid, text, text, text, text);
--   drop table if exists public.analytics_events;
--   -- Remove analytics rate-limit rows before narrowing the CHECK constraint:
--   --   delete from public.rate_limit_attempts where bucket in ('analytics_business', 'analytics_global');
--   --   alter table public.rate_limit_attempts drop constraint if exists rate_limit_attempts_bucket_check;
--   --   alter table public.rate_limit_attempts add constraint rate_limit_attempts_bucket_check
--   --     check (bucket in (
--   --       'order_phone', 'order_business', 'lookup_phone', 'lookup_business',
--   --       'feedback_business', 'feedback_global', 'feedback_user',
--   --       'invitation_email_business'
--   --     ));
-- ============================================================================

set lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. Private analytics_events table (owner reads via dashboard / service_role)
-- ----------------------------------------------------------------------------
create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  kind text not null check (kind in ('page_view', 'feature_interest')),
  surface text not null check (surface in ('storefront', 'manager')),
  business_id uuid references public.businesses(id) on delete cascade,
  path text not null check (
    char_length(path) between 1 and 512
    and path ~ '^/[^\s]*$'
    and path !~ '//'
    and path !~ '[?#]'
    and path !~ '[\u0001-\u001F\u007F-\u009F]'
    and (
      path !~* '^(/[a-z]{2})?/order/'
      or path ~ '^(/[a-z]{2})?/order/\[token\](/.*)?$'
    )
    and (
      path !~* '^/manage/invite/'
      or path ~ '^/manage/invite/(\[token\]|accept)(/.*)?$'
    )
  ),
  feature_key text check (
    feature_key is null
    or feature_key ~ '^[a-z0-9_.-]{1,128}$'
  ),
  locale text check (locale is null or locale in ('en', 'fr')),
  referrer_host text check (
    referrer_host is null
    or referrer_host ~ '^[a-z0-9.-]{1,253}$'
  ),
  device_class text check (device_class is null or device_class in ('mobile', 'desktop')),
  constraint analytics_events_feature_key_consistency check (
    (kind = 'feature_interest' and feature_key is not null)
    or (kind = 'page_view' and feature_key is null)
  )
);

alter table public.analytics_events enable row level security;

-- Default deny: no RLS policies and no direct privileges for public/anon/authenticated.
-- Explicit DML grant for service_role so owner queries and retention jobs work with
-- hosted Supabase's empty default privileges (migration 030).
revoke all on table public.analytics_events from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.analytics_events to service_role;

create index if not exists idx_analytics_events_business_kind_occurred
  on public.analytics_events (business_id, kind, occurred_at desc);

create index if not exists idx_analytics_events_occurred_at
  on public.analytics_events (occurred_at, id);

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
      'feedback_user',
      'invitation_email_business',
      'analytics_business',
      'analytics_global'
    )
  );

-- ----------------------------------------------------------------------------
-- 3. SECURITY DEFINER record RPC (anon + authenticated)
-- ----------------------------------------------------------------------------
-- Error codes (keep in sync with `src/domain/product-analytics.ts` and `supabase/adapter.ts`):
--   22023  ANALYTICS_INVALID: ...
--   42501  ANALYTICS_FORBIDDEN: manager business_id requires business membership
--   P0002  ANALYTICS_BUSINESS_NOT_FOUND: unknown business
--   P0006  RATE_LIMITED: too many analytics events, try again later
create or replace function public.record_analytics_event(
  p_kind text,
  p_surface text,
  p_path text,
  p_business_id uuid default null,
  p_feature_key text default null,
  p_locale text default null,
  p_referrer_host text default null,
  p_device_class text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_business_limit constant integer := 2000;
  c_global_limit constant integer := 4000;
  c_rate_window constant interval := interval '10 minutes';
  c_global_bucket_uuid constant uuid := '00000000-0000-0000-0000-000000000000';
  c_max_path_length constant integer := 512;
  c_trim_pattern constant text := '^[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+$';

  v_uid uuid := auth.uid();
  v_path text;
  v_feature_key text;
  v_referrer_host text;
  v_business_key text;
  v_global_key text;
  v_event_id uuid;
begin
  if p_kind is null or p_kind not in ('page_view', 'feature_interest') then
    raise exception 'ANALYTICS_INVALID: invalid kind' using errcode = '22023';
  end if;

  if p_surface is null or p_surface not in ('storefront', 'manager') then
    raise exception 'ANALYTICS_INVALID: invalid surface' using errcode = '22023';
  end if;

  if p_path is null or p_path ~ '[\u0001-\u001F\u007F-\u009F]' then
    raise exception 'ANALYTICS_INVALID: invalid path' using errcode = '22023';
  end if;
  v_path := pg_catalog.regexp_replace(p_path, c_trim_pattern, '', 'g');
  if pg_catalog.char_length(v_path) < 1
     or pg_catalog.char_length(v_path) > c_max_path_length
     or v_path !~ '^/[^\s]*$'
     or v_path ~ '//'
     or v_path ~ '[?#]' then
    raise exception 'ANALYTICS_INVALID: invalid path' using errcode = '22023';
  end if;

  if (v_path ~* '^(/[a-z]{2})?/order/' and v_path !~ '^(/[a-z]{2})?/order/\[token\](/.*)?$')
     or (v_path ~* '^/manage/invite/' and v_path !~ '^/manage/invite/(\[token\]|accept)(/.*)?$') then
    raise exception 'ANALYTICS_INVALID: raw token paths are not permitted' using errcode = '22023';
  end if;

  if p_feature_key is not null then
    if p_feature_key ~ '[\u0001-\u001F\u007F-\u009F]' then
      raise exception 'ANALYTICS_INVALID: invalid feature_key' using errcode = '22023';
    end if;
    v_feature_key := nullif(pg_catalog.regexp_replace(p_feature_key, c_trim_pattern, '', 'g'), '');
    if v_feature_key is not null and v_feature_key !~ '^[a-z0-9_.-]{1,128}$' then
      raise exception 'ANALYTICS_INVALID: invalid feature_key' using errcode = '22023';
    end if;
  end if;

  if p_kind = 'feature_interest' and v_feature_key is null then
    raise exception 'ANALYTICS_INVALID: feature_key is required for feature_interest' using errcode = '22023';
  end if;
  if p_kind = 'page_view' and v_feature_key is not null then
    raise exception 'ANALYTICS_INVALID: feature_key must be null for page_view' using errcode = '22023';
  end if;

  if p_locale is not null and p_locale not in ('en', 'fr') then
    raise exception 'ANALYTICS_INVALID: invalid locale' using errcode = '22023';
  end if;

  if p_referrer_host is not null then
    if p_referrer_host ~ '[\u0001-\u001F\u007F-\u009F]' then
      raise exception 'ANALYTICS_INVALID: invalid referrer_host' using errcode = '22023';
    end if;
    v_referrer_host := nullif(
      pg_catalog.lower(pg_catalog.regexp_replace(p_referrer_host, c_trim_pattern, '', 'g')),
      ''
    );
    if v_referrer_host is not null and v_referrer_host !~ '^[a-z0-9.-]{1,253}$' then
      raise exception 'ANALYTICS_INVALID: invalid referrer_host' using errcode = '22023';
    end if;
  end if;

  if p_device_class is not null and p_device_class not in ('mobile', 'desktop') then
    raise exception 'ANALYTICS_INVALID: invalid device_class' using errcode = '22023';
  end if;

  if p_business_id is not null then
    if p_surface = 'manager' and (v_uid is null or not public.is_business_member(p_business_id)) then
      raise exception 'ANALYTICS_FORBIDDEN: manager analytics requires business membership'
        using errcode = '42501';
    end if;

    if not exists (
      select 1
      from public.businesses as b
      where b.id = p_business_id
    ) then
      raise exception 'ANALYTICS_BUSINESS_NOT_FOUND: unknown business' using errcode = 'P0002';
    end if;

    v_business_key := public.rate_limit_key(p_business_id, '');
    if public.rate_limit_is_exceeded('analytics_business', v_business_key, c_business_limit, c_rate_window, false) then
      raise exception 'RATE_LIMITED: too many analytics events, try again later' using errcode = 'P0006';
    end if;
  end if;

  v_global_key := public.rate_limit_key(c_global_bucket_uuid, 'global');
  if public.rate_limit_is_exceeded('analytics_global', v_global_key, c_global_limit, c_rate_window, false) then
    raise exception 'RATE_LIMITED: too many analytics events, try again later' using errcode = 'P0006';
  end if;

  if v_business_key is not null then
    perform public.rate_limit_record('analytics_business', v_business_key);
  end if;
  perform public.rate_limit_record('analytics_global', v_global_key);

  v_event_id := pg_catalog.gen_random_uuid();

  insert into public.analytics_events (
    id,
    kind,
    surface,
    business_id,
    path,
    feature_key,
    locale,
    referrer_host,
    device_class
  ) values (
    v_event_id,
    p_kind,
    p_surface,
    p_business_id,
    v_path,
    v_feature_key,
    p_locale,
    v_referrer_host,
    p_device_class
  );

  return v_event_id;
end;
$$;

revoke all on function public.record_analytics_event(text, text, text, uuid, text, text, text, text)
  from public, service_role;
grant execute on function public.record_analytics_event(text, text, text, uuid, text, text, text, text)
  to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Extend scheduled retention purge with 13-month analytics_events retention
-- ----------------------------------------------------------------------------
create or replace function public.purge_unbound_accounts(
  p_batch_limit integer default 500
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_analytics_batch_size constant integer := 5000;
  c_analytics_max_batches constant integer := 20;
  v_now timestamptz := pg_catalog.now();
  v_user_cutoff timestamptz := v_now - interval '72 hours';
  v_feedback_cutoff timestamptz := v_now - interval '180 days';
  v_orphan_cutoff timestamptz := v_now - interval '1 day';
  v_invitation_cutoff timestamptz := v_now - interval '90 days';
  v_analytics_cutoff timestamptz := v_now - interval '13 months';
  v_user_ids uuid[];
  v_deleted_user_ids uuid[] := '{}'::uuid[];
  v_deleted_feedback_paths text[] := '{}'::text[];
  v_unbound_users_deleted integer := 0;
  v_avatars_queued integer := 0;
  v_beta_feedback_deleted integer := 0;
  v_feedback_screenshots_queued integer := 0;
  v_orphan_screenshots_queued integer := 0;
  v_invitations_deleted integer := 0;
  v_analytics_events_deleted integer := 0;
  v_batch_deleted integer := 0;
begin
  if p_batch_limit is null or p_batch_limit < 1 or p_batch_limit > 10000 then
    raise exception 'PURGE_INVALID: p_batch_limit must be between 1 and 10000'
      using errcode = '22023';
  end if;

  -- -------------------------------------------------------------------------
  -- 1. Lock candidate unbound auth.users (>72h inactive, explicit provider,
  --    never anonymous, no membership, no pending unexpired invitation)
  -- -------------------------------------------------------------------------
  select pg_catalog.array_agg(candidate.id order by candidate.created_at asc, candidate.id asc)
  into v_user_ids
  from (
    select u.id, u.created_at
    from auth.users u
    where u.deleted_at is null
      and coalesce(u.is_anonymous, false) = false
      and u.created_at < v_user_cutoff
      and (u.last_sign_in_at is null or u.last_sign_in_at < v_user_cutoff)
      and public.is_unbound_account_purgeable(u.id, v_now)
    order by u.created_at asc, u.id asc
    limit p_batch_limit
    for update of u skip locked
  ) candidate;

  -- -------------------------------------------------------------------------
  -- 2. Re-check full eligibility in fresh READ COMMITTED snapshot and delete
  --    users first; only users actually deleted get their avatars queued.
  -- -------------------------------------------------------------------------
  if coalesce(pg_catalog.array_length(v_user_ids, 1), 0) > 0 then
    with deleted_users as (
      delete from auth.users u
      where u.id = any(v_user_ids)
        and public.is_unbound_account_purgeable(u.id, v_now)
      returning u.id
    )
    select coalesce(pg_catalog.array_agg(du.id), '{}'::uuid[])
    into v_deleted_user_ids
    from deleted_users du;

    v_unbound_users_deleted := coalesce(pg_catalog.array_length(v_deleted_user_ids, 1), 0);
  end if;

  if v_unbound_users_deleted > 0 then
    insert into public.storage_purge_queue (bucket_id, object_name, reason)
    select 'manager-avatars', so.name, 'unbound_user_avatar'
    from storage.objects so
    where so.bucket_id = 'manager-avatars'
      and so.name is not null
      and exists (
        select 1
        from pg_catalog.unnest(v_deleted_user_ids) as uid(val)
        where so.name like (uid.val::text || '/%')
      )
      and not exists (
        select 1
        from public.storage_purge_queue q
        where q.bucket_id = so.bucket_id
          and q.object_name = so.name
      )
    on conflict (bucket_id, object_name) do nothing;

    get diagnostics v_avatars_queued = row_count;
  end if;

  -- -------------------------------------------------------------------------
  -- 3. Delete expired beta_feedback (>180 days) and enqueue listed screenshots
  -- -------------------------------------------------------------------------
  with doomed_feedback as (
    select bf.id
    from public.beta_feedback bf
    where bf.created_at < v_feedback_cutoff
    order by bf.created_at asc, bf.id asc
    limit p_batch_limit
    for update of bf skip locked
  ),
  deleted_feedback as (
    delete from public.beta_feedback bf
    using doomed_feedback df
    where bf.id = df.id
    returning bf.attachment_paths
  )
  select
    count(*)::integer,
    coalesce(
      (
        select pg_catalog.array_agg(distinct path_item)
        from deleted_feedback df_paths
        cross join lateral pg_catalog.unnest(df_paths.attachment_paths) as path_item
      ),
      '{}'::text[]
    )
  into v_beta_feedback_deleted, v_deleted_feedback_paths
  from deleted_feedback;

  if coalesce(pg_catalog.array_length(v_deleted_feedback_paths, 1), 0) > 0 then
    insert into public.storage_purge_queue (bucket_id, object_name, reason)
    select 'feedback-screenshots', so.name, 'feedback_retention'
    from storage.objects so
    where so.bucket_id = 'feedback-screenshots'
      and so.name is not null
      and so.name = any(v_deleted_feedback_paths)
      and not exists (
        select 1
        from public.storage_purge_queue q
        where q.bucket_id = so.bucket_id
          and q.object_name = so.name
      )
    on conflict (bucket_id, object_name) do nothing;

    get diagnostics v_feedback_screenshots_queued = row_count;
  end if;

  -- -------------------------------------------------------------------------
  -- 4. Enqueue orphan feedback-screenshots (>1 day, not referenced by any
  --    remaining beta_feedback.attachment_paths, and not already queued)
  -- -------------------------------------------------------------------------
  insert into public.storage_purge_queue (bucket_id, object_name, reason)
  select 'feedback-screenshots', orphan.name, 'orphan_feedback_screenshot'
  from (
    select so.name
    from storage.objects so
    where so.bucket_id = 'feedback-screenshots'
      and so.name is not null
      and so.created_at < v_orphan_cutoff
      and not exists (
        select 1
        from public.storage_purge_queue q
        where q.bucket_id = so.bucket_id
          and q.object_name = so.name
      )
      and not exists (
        select 1
        from public.beta_feedback bf
        where bf.attachment_paths @> array[so.name]
      )
    order by so.created_at asc, so.id asc
    limit p_batch_limit
  ) orphan
  on conflict (bucket_id, object_name) do nothing;

  get diagnostics v_orphan_screenshots_queued = row_count;

  -- -------------------------------------------------------------------------
  -- 5. Delete accepted, revoked, or expired business_invitations (>90 days)
  -- -------------------------------------------------------------------------
  with doomed_invitations as (
    select bi.id
    from public.business_invitations bi
    where (
      (bi.accepted_at is not null and bi.accepted_at < v_invitation_cutoff)
      or (bi.revoked_at is not null and bi.accepted_at is null and bi.revoked_at < v_invitation_cutoff)
      or (bi.accepted_at is null and bi.revoked_at is null and bi.expires_at < v_invitation_cutoff)
    )
    order by coalesce(bi.accepted_at, bi.revoked_at, bi.expires_at) asc, bi.id asc
    limit p_batch_limit
    for update of bi skip locked
  )
  delete from public.business_invitations bi
  using doomed_invitations di
  where bi.id = di.id;

  get diagnostics v_invitations_deleted = row_count;

  -- -------------------------------------------------------------------------
  -- 6. Delete expired analytics_events (>13 months) in bounded multi-batch
  --    loop (up to 20 x 5,000 = 100,000/hour) so purge clears >4x daily max.
  -- -------------------------------------------------------------------------
  for i in 1..c_analytics_max_batches loop
    with doomed_analytics as (
      select ae.id
      from public.analytics_events ae
      where ae.occurred_at < v_analytics_cutoff
      order by ae.occurred_at asc, ae.id asc
      limit c_analytics_batch_size
      for update of ae skip locked
    )
    delete from public.analytics_events ae
    using doomed_analytics da
    where ae.id = da.id;

    get diagnostics v_batch_deleted = row_count;
    v_analytics_events_deleted := v_analytics_events_deleted + v_batch_deleted;
    exit when v_batch_deleted < c_analytics_batch_size;
  end loop;

  return pg_catalog.jsonb_build_object(
    'unbound_users_deleted', v_unbound_users_deleted,
    'avatars_queued', v_avatars_queued,
    'beta_feedback_deleted', v_beta_feedback_deleted,
    'feedback_screenshots_queued', v_feedback_screenshots_queued,
    'orphan_screenshots_queued', v_orphan_screenshots_queued,
    'invitations_deleted', v_invitations_deleted,
    'analytics_events_deleted', v_analytics_events_deleted,
    'batch_limit', p_batch_limit,
    'executed_at', v_now
  );
end;
$$;

comment on function public.purge_unbound_accounts(integer) is
  'Scheduled retention, unbound account purge, and storage_purge_queue enqueuer (#517, #523, #514, #110). Callable only by postgres/pg_cron.';

revoke all on function public.purge_unbound_accounts(integer) from public, anon, authenticated, service_role;

reset lock_timeout;
