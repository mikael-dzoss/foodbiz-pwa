-- ============================================================================
-- Migration: 20260101000051_remove_business_member.sql
-- Description: Replaces direct authenticated DELETE on `public.business_members`
--              with the owner-only `public.remove_business_member(uuid)` RPC
--              (#522, epic #518):
--
--   1. Drops the `business_members_delete_authenticated` RLS policy and revokes
--      `DELETE` on `public.business_members` from `anon` and `authenticated`
--      (`service_role` retains explicit DML privileges for admin/fixture cleanup).
--   2. Adds `public.remove_business_member(p_member_user_id uuid)`
--      (`SECURITY DEFINER`, pinned empty `search_path`, `EXECUTE` granted to
--      `authenticated` only, revoked from `public`, `anon`, and `service_role`):
--        - Assumes a single business per user: resolves the caller's active
--          business (`business_members` for `auth.uid()` ordered by
--          `created_at asc, id asc limit 1`, matching `findMembershipForUser`).
--        - Only an `owner` of that business may remove members
--          (`OWNER_REQUIRED`, SQLSTATE `42501`).
--        - Rejects self-removal (`MEMBER_SELF_REMOVAL`, SQLSTATE `P0007`).
--        - Locks the target row in the caller's business (`MEMBER_NOT_FOUND`,
--          SQLSTATE `P0002` when missing or belonging to another business).
--        - Never removes the last owner (`MEMBER_LAST_OWNER`, SQLSTATE `P0007`;
--          defence in depth — unreachable today while `uq_business_members_one_owner`
--          enforces at most one `owner` per business and self-removal is rejected).
--        - Deletes the target membership row.
--
-- Error codes (keep in sync with `src/domain/business.ts` and `supabase/adapter.ts`):
--   42501  AUTHENTICATION_REQUIRED: authentication required
--   42501  OWNER_REQUIRED: only the business owner can remove members
--   22023  MEMBER_INVALID: member_user_id is required
--   P0002  MEMBER_NOT_FOUND: team member not found
--   P0007  MEMBER_SELF_REMOVAL: you cannot remove yourself from the business
--   P0007  MEMBER_LAST_OWNER: cannot remove the last owner of the business
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   revoke execute on function public.remove_business_member(uuid) from authenticated;
--   drop function if exists public.remove_business_member(uuid);
--   grant delete on table public.business_members to authenticated;
--   create policy business_members_delete_authenticated on public.business_members
--     for delete to authenticated using (public.is_business_owner(business_id));
-- ============================================================================

set lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. Revoke direct DELETE on business_members from authenticated
-- ----------------------------------------------------------------------------
drop policy if exists business_members_delete_authenticated on public.business_members;
revoke delete on table public.business_members from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. SECURITY DEFINER member removal RPC (`authenticated` only)
-- ----------------------------------------------------------------------------
create or replace function public.remove_business_member(
  p_member_user_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_business_id uuid;
  v_caller_role public.business_member_role;
  v_target public.business_members%rowtype;
  v_owner_count integer;
begin
  if v_uid is null then
    raise exception 'AUTHENTICATION_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if p_member_user_id is null then
    raise exception 'MEMBER_INVALID: member_user_id is required' using errcode = '22023';
  end if;

  select bm.business_id, bm.role
  into v_business_id, v_caller_role
  from public.business_members as bm
  where bm.user_id = v_uid
  order by bm.created_at asc, bm.id asc
  limit 1;

  if not found or v_caller_role <> 'owner' then
    raise exception 'OWNER_REQUIRED: only the business owner can remove members'
      using errcode = '42501';
  end if;

  -- Advisory lock serializes concurrent removals here only (other role mutations do not acquire it);
  -- the FOR UPDATE row locks below and uq_business_members_one_owner provide the cross-writer guarantee.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('member:' || v_business_id::text)
  );

  select bm.role
  into v_caller_role
  from public.business_members as bm
  where bm.business_id = v_business_id
    and bm.user_id = v_uid
  for update;

  if not found or v_caller_role <> 'owner' then
    raise exception 'OWNER_REQUIRED: only the business owner can remove members'
      using errcode = '42501';
  end if;

  if p_member_user_id = v_uid then
    raise exception 'MEMBER_SELF_REMOVAL: you cannot remove yourself from the business'
      using errcode = 'P0007';
  end if;

  select bm.*
  into v_target
  from public.business_members as bm
  where bm.business_id = v_business_id
    and bm.user_id = p_member_user_id
  for update;

  if not found then
    raise exception 'MEMBER_NOT_FOUND: team member not found' using errcode = 'P0002';
  end if;

  if v_target.role = 'owner' then
    select pg_catalog.count(*)
    into v_owner_count
    from public.business_members as bm
    where bm.business_id = v_business_id
      and bm.role = 'owner';

    if v_owner_count <= 1 then
      raise exception 'MEMBER_LAST_OWNER: cannot remove the last owner of the business'
        using errcode = 'P0007';
    end if;
  end if;

  delete from public.business_members as bm
  where bm.id = v_target.id;
end;
$$;

revoke all on function public.remove_business_member(uuid)
  from public, anon, service_role;
grant execute on function public.remove_business_member(uuid)
  to authenticated;

reset lock_timeout;
