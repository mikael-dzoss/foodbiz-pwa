-- Forward-only migration: #517 purge unbound accounts after 72h, beta_feedback after 180d,
-- orphan feedback-screenshots after 1d, and expired/revoked/accepted business_invitations after 90d.
-- Also closes #523 (unconfirmed email sign-ups & lapsed invitations) and #514 (feedback retention).
--
-- Rollback note:
--   Unschedule cron job: select cron.unschedule(jobid) from cron.job where jobname = 'purge-unbound-accounts';
--   Drop function:       drop function if exists public.purge_unbound_accounts(integer);
--   Drop indexes:        drop index if exists public.idx_beta_feedback_created_at,
--                          public.idx_business_invitations_retention_accepted,
--                          public.idx_business_invitations_retention_revoked,
--                          public.idx_business_invitations_retention_expired;
--
-- Hosted Supabase note:
--   pg_cron must be enabled on hosted projects (Database -> Extensions in the Supabase Dashboard;
--   owner to confirm on foodbiz-staging and production).
--
-- Storage deletion finding:
--   storage.objects installs a statement-level BEFORE DELETE trigger (storage.protect_objects_delete
--   -> storage.protect_delete()), which raises 42501 on direct SQL DELETE unless GUC
--   storage.allow_delete_query = 'true'. purge_unbound_accounts captures the prior GUC value, enables
--   set_config('storage.allow_delete_query', 'true', true) solely around the storage.objects delete
--   statements, and restores the prior setting in an exception-safe block. Backing physical blobs
--   in object storage are left for an external Storage API / bucket lifecycle sweep (follow-up).

set lock_timeout = '5s';

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create index if not exists idx_beta_feedback_created_at
  on public.beta_feedback (created_at);

create index if not exists idx_business_invitations_retention_accepted
  on public.business_invitations (accepted_at)
  where accepted_at is not null;

create index if not exists idx_business_invitations_retention_revoked
  on public.business_invitations (revoked_at)
  where revoked_at is not null and accepted_at is null;

create index if not exists idx_business_invitations_retention_expired
  on public.business_invitations (expires_at)
  where accepted_at is null and revoked_at is null;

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
  v_feedback_ids uuid[];
  v_feedback_paths text[] := '{}'::text[];
  v_avatar_objects_deleted integer := 0;
  v_unbound_users_deleted integer := 0;
  v_beta_feedback_deleted integer := 0;
  v_feedback_screenshots_deleted integer := 0;
  v_orphan_screenshots_deleted integer := 0;
  v_invitations_deleted integer := 0;
  v_prev_allow_delete text;
begin
  if p_batch_limit is null or p_batch_limit < 1 or p_batch_limit > 10000 then
    raise exception 'PURGE_INVALID: p_batch_limit must be between 1 and 10000'
      using errcode = '22023';
  end if;

  -- -------------------------------------------------------------------------
  -- 1. Select eligible unbound auth.users (>72h inactive, explicit provider,
  --    never anonymous, no business membership, no pending unexpired invite)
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
      and (
        (u.raw_app_meta_data->>'provider') in ('google', 'email')
        or (
          pg_catalog.jsonb_typeof(u.raw_app_meta_data->'providers') = 'array'
          and pg_catalog.jsonb_array_length(u.raw_app_meta_data->'providers') > 0
        )
      )
      and (
        (u.raw_app_meta_data->>'provider') is null
        or (u.raw_app_meta_data->>'provider') in ('google', 'email')
      )
      and (
        (u.raw_app_meta_data->'providers') is null
        or (u.raw_app_meta_data->'providers') = 'null'::jsonb
        or (
          pg_catalog.jsonb_typeof(u.raw_app_meta_data->'providers') = 'array'
          and pg_catalog.jsonb_array_length(u.raw_app_meta_data->'providers') > 0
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
          and bi.expires_at > v_now
          and u.email is not null
          and pg_catalog.lower(bi.email) = pg_catalog.lower(pg_catalog.btrim(u.email))
      )
    order by u.created_at asc, u.id asc
    limit p_batch_limit
    for update of u skip locked
  ) candidate;

  -- -------------------------------------------------------------------------
  -- 2. Select expired beta_feedback rows (>180 days) and their attachment paths
  -- -------------------------------------------------------------------------
  with doomed_feedback as materialized (
    select bf.id, bf.created_at, bf.attachment_paths
    from public.beta_feedback bf
    where bf.created_at < v_feedback_cutoff
    order by bf.created_at asc, bf.id asc
    limit p_batch_limit
    for update of bf skip locked
  )
  select
    pg_catalog.array_agg(df.id order by df.created_at asc, df.id asc),
    coalesce(
      (
        select pg_catalog.array_agg(distinct path_item)
        from doomed_feedback df_paths
        cross join lateral pg_catalog.unnest(df_paths.attachment_paths) as path_item
      ),
      '{}'::text[]
    )
  into v_feedback_ids, v_feedback_paths
  from doomed_feedback df;

  -- -------------------------------------------------------------------------
  -- 3. Remove storage.objects metadata rows under storage.allow_delete_query
  -- -------------------------------------------------------------------------
  v_prev_allow_delete := pg_catalog.current_setting('storage.allow_delete_query', true);

  begin
    perform pg_catalog.set_config('storage.allow_delete_query', 'true', true);

    if coalesce(pg_catalog.array_length(v_user_ids, 1), 0) > 0 then
      with avatar_targets as (
        select so.id
        from storage.objects so
        where so.bucket_id = 'manager-avatars'
          and exists (
            select 1
            from pg_catalog.unnest(v_user_ids) as uid(val)
            where so.name like (uid.val::text || '/%')
          )
        for update of so skip locked
      )
      delete from storage.objects so
      using avatar_targets t
      where so.id = t.id;

      get diagnostics v_avatar_objects_deleted = row_count;
    end if;

    if coalesce(pg_catalog.array_length(v_feedback_ids, 1), 0) > 0 then
      with feedback_shot_targets as (
        select so.id
        from storage.objects so
        where so.bucket_id = 'feedback-screenshots'
          and (
            so.name = any(v_feedback_paths)
            or exists (
              select 1
              from pg_catalog.unnest(v_feedback_ids) as fid(val)
              where so.name like (fid.val::text || '/%')
            )
          )
        for update of so skip locked
      )
      delete from storage.objects so
      using feedback_shot_targets t
      where so.id = t.id;

      get diagnostics v_feedback_screenshots_deleted = row_count;
    end if;

    with orphan_targets as (
      select so.id
      from storage.objects so
      where so.bucket_id = 'feedback-screenshots'
        and so.created_at < v_orphan_cutoff
        and not (
          case
            when so.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
            then exists (
              select 1
              from public.beta_feedback bf
              where bf.id = (pg_catalog.split_part(so.name, '/', 1))::uuid
                and so.name = any(bf.attachment_paths)
                and not (bf.id = any(coalesce(v_feedback_ids, '{}'::uuid[])))
            )
            else false
          end
        )
      order by so.created_at asc, so.id asc
      limit p_batch_limit
      for update of so skip locked
    )
    delete from storage.objects so
    using orphan_targets t
    where so.id = t.id;

    get diagnostics v_orphan_screenshots_deleted = row_count;

    perform pg_catalog.set_config(
      'storage.allow_delete_query',
      coalesce(v_prev_allow_delete, ''),
      true
    );
  exception
    when others then
      perform pg_catalog.set_config(
        'storage.allow_delete_query',
        coalesce(v_prev_allow_delete, ''),
        true
      );
      raise;
  end;

  -- -------------------------------------------------------------------------
  -- 4. Delete locked unbound auth.users (cascades identities/sessions;
  --    business_invitations / beta_feedback user FKs are ON DELETE SET NULL)
  -- -------------------------------------------------------------------------
  if coalesce(pg_catalog.array_length(v_user_ids, 1), 0) > 0 then
    delete from auth.users u
    where u.id = any(v_user_ids);

    get diagnostics v_unbound_users_deleted = row_count;
  end if;

  -- -------------------------------------------------------------------------
  -- 5. Delete locked >180d beta_feedback rows
  -- -------------------------------------------------------------------------
  if coalesce(pg_catalog.array_length(v_feedback_ids, 1), 0) > 0 then
    delete from public.beta_feedback bf
    where bf.id = any(v_feedback_ids);

    get diagnostics v_beta_feedback_deleted = row_count;
  end if;

  -- -------------------------------------------------------------------------
  -- 6. Delete accepted, revoked, or expired business_invitations (>90 days)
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
    'avatar_objects_deleted', v_avatar_objects_deleted,
    'beta_feedback_deleted', v_beta_feedback_deleted,
    'feedback_screenshots_deleted', v_feedback_screenshots_deleted,
    'orphan_screenshots_deleted', v_orphan_screenshots_deleted,
    'invitations_deleted', v_invitations_deleted,
    'batch_limit', p_batch_limit,
    'executed_at', v_now
  );
end;
$$;

comment on function public.purge_unbound_accounts(integer) is
  'Scheduled retention & unbound account purge (#517, #523, #514). Callable only by postgres/pg_cron.';

revoke all on function public.purge_unbound_accounts(integer) from public, anon, authenticated, service_role;

do $cron$
declare
  v_job_id bigint;
begin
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
end;
$cron$;

reset lock_timeout;
