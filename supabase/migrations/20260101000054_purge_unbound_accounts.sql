-- Forward-only migration: #517 purge unbound accounts after 72h, beta_feedback after 180d,
-- orphan feedback-screenshots after 1d, and expired/revoked/accepted business_invitations after 90d.
-- Also closes #523 (unconfirmed email sign-ups & lapsed invitations) and #514 (feedback retention).
--
-- Rollback note:
--   Unschedule cron job (if pg_cron installed):
--     select cron.unschedule(jobid) from cron.job where jobname = 'purge-unbound-accounts';
--   Drop functions:
--     drop function if exists public.purge_unbound_accounts(integer);
--     drop function if exists public.is_unbound_account_purgeable(uuid, timestamptz);
--   Drop table:
--     drop table if exists public.storage_purge_queue;
--   Drop indexes:
--     drop index if exists public.idx_beta_feedback_created_at,
--       public.idx_beta_feedback_attachment_paths_gin,
--       public.idx_business_invitations_pending_btrim_email,
--       public.idx_business_invitations_retention_accepted,
--       public.idx_business_invitations_retention_revoked,
--       public.idx_business_invitations_retention_expired;
--
-- Hosted Supabase note:
--   pg_cron must be enabled on hosted projects (Database -> Extensions in the Supabase Dashboard;
--   owner to confirm on foodbiz-staging and production). Migration guards extension installation and
--   scheduling on pg_available_extensions / pg_extension so environments without pg_cron still apply cleanly.
--
-- Storage queue design (#517 follow-up):
--   SQL NEVER deletes rows directly from storage.objects (deleting metadata rows leaves physical
--   blobs in object storage untraceable). Instead, purge_unbound_accounts() enqueues doomed
--   (bucket_id, object_name) pairs into public.storage_purge_queue until the Storage API sweeper ships.

set lock_timeout = '5s';

do $cron_ext$
begin
  if exists (
    select 1
    from pg_catalog.pg_available_extensions
    where name = 'pg_cron'
  ) then
    create extension if not exists pg_cron with schema pg_catalog;
  else
    raise notice 'pg_cron extension is not available; skipping install and purge-unbound-accounts schedule';
  end if;
end;
$cron_ext$;

create table if not exists public.storage_purge_queue (
  id bigint generated always as identity primary key,
  bucket_id text not null,
  object_name text not null,
  reason text not null check (
    reason in ('unbound_user_avatar', 'feedback_retention', 'orphan_feedback_screenshot')
  ),
  enqueued_at timestamptz not null default now(),
  unique (bucket_id, object_name)
);

comment on table public.storage_purge_queue is
  'Queue of storage objects scheduled for asynchronous deletion via Storage API sweeper (#517 follow-up).';

alter table public.storage_purge_queue enable row level security;

revoke all on table public.storage_purge_queue from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.storage_purge_queue to service_role;

create index if not exists idx_storage_purge_queue_enqueued_at
  on public.storage_purge_queue (enqueued_at, id);

create index if not exists idx_beta_feedback_created_at
  on public.beta_feedback (created_at);

create index if not exists idx_beta_feedback_attachment_paths_gin
  on public.beta_feedback using gin (attachment_paths);

create index if not exists idx_business_invitations_pending_btrim_email
  on public.business_invitations (lower(btrim(email)), expires_at)
  where accepted_at is null and revoked_at is null;

create index if not exists idx_business_invitations_retention_accepted
  on public.business_invitations (accepted_at)
  where accepted_at is not null;

create index if not exists idx_business_invitations_retention_revoked
  on public.business_invitations (revoked_at)
  where revoked_at is not null and accepted_at is null;

create index if not exists idx_business_invitations_retention_expired
  on public.business_invitations (expires_at)
  where accepted_at is null and revoked_at is null;

create or replace function public.is_unbound_account_purgeable(
  p_user_id uuid,
  p_now timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = p_user_id
      and u.deleted_at is null
      and coalesce(u.is_anonymous, false) = false
      and u.created_at < p_now - interval '72 hours'
      and (u.last_sign_in_at is null or u.last_sign_in_at < p_now - interval '72 hours')
      and (u.raw_app_meta_data->>'provider') in ('google', 'email')
      and (
        (u.raw_app_meta_data->'providers') is null
        or (u.raw_app_meta_data->'providers') = 'null'::jsonb
        or (
          pg_catalog.jsonb_typeof(u.raw_app_meta_data->'providers') = 'array'
          and not exists (
            select 1
            from pg_catalog.jsonb_array_elements_text(u.raw_app_meta_data->'providers') as elem(val)
            where elem.val not in ('google', 'email')
          )
        )
      )
      and not exists (
        select 1
        from auth.identities ai
        where ai.user_id = u.id
          and ai.provider not in ('google', 'email')
      )
      and not exists (
        select 1
        from public.business_members bm
        where bm.user_id = u.id
      )
      and not exists (
        select 1
        from public.business_invitations bi
        where bi.accepted_at is null
          and bi.revoked_at is null
          and bi.expires_at > p_now
          and u.email is not null
          and pg_catalog.lower(pg_catalog.btrim(bi.email)) = pg_catalog.lower(pg_catalog.btrim(u.email))
      )
  );
$$;

comment on function public.is_unbound_account_purgeable(uuid, timestamptz) is
  'Checks whether an auth.users row is still eligible for unbound-account purge (#517, #523). Callable only by postgres.';

revoke all on function public.is_unbound_account_purgeable(uuid, timestamptz)
  from public, anon, authenticated, service_role;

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
  v_now timestamptz := pg_catalog.now();
  v_user_cutoff timestamptz := v_now - interval '72 hours';
  v_feedback_cutoff timestamptz := v_now - interval '180 days';
  v_orphan_cutoff timestamptz := v_now - interval '1 day';
  v_invitation_cutoff timestamptz := v_now - interval '90 days';
  v_user_ids uuid[];
  v_deleted_user_ids uuid[] := '{}'::uuid[];
  v_deleted_feedback_paths text[] := '{}'::text[];
  v_unbound_users_deleted integer := 0;
  v_avatars_queued integer := 0;
  v_beta_feedback_deleted integer := 0;
  v_feedback_screenshots_queued integer := 0;
  v_orphan_screenshots_queued integer := 0;
  v_invitations_deleted integer := 0;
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

  return pg_catalog.jsonb_build_object(
    'unbound_users_deleted', v_unbound_users_deleted,
    'avatars_queued', v_avatars_queued,
    'beta_feedback_deleted', v_beta_feedback_deleted,
    'feedback_screenshots_queued', v_feedback_screenshots_queued,
    'orphan_screenshots_queued', v_orphan_screenshots_queued,
    'invitations_deleted', v_invitations_deleted,
    'batch_limit', p_batch_limit,
    'executed_at', v_now
  );
end;
$$;

comment on function public.purge_unbound_accounts(integer) is
  'Scheduled retention, unbound account purge, and storage_purge_queue enqueuer (#517, #523, #514). Callable only by postgres/pg_cron.';

revoke all on function public.purge_unbound_accounts(integer) from public, anon, authenticated, service_role;

do $cron_job$
declare
  v_job_id bigint;
begin
  if exists (
    select 1
    from pg_catalog.pg_extension
    where extname = 'pg_cron'
  ) then
    for v_job_id in
      select j.jobid
      from cron.job as j
      where j.jobname = 'purge-unbound-accounts'
    loop
      perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
      'purge-unbound-accounts',
      '17 * * * *',
      $$select public.purge_unbound_accounts()$$
    );
  end if;
end;
$cron_job$;

reset lock_timeout;
