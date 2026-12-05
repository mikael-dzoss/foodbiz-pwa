-- ============================================================================
-- Migration: 20260101000045_manager_onboarding.sql
-- Description: Per-manager locale and guided-tour persistence (#361).
-- Rollback note (development/emergency only; production migrations are forward-only):
--   revoke execute on function public.update_business_member_role(uuid, uuid, public.business_member_role) from authenticated, service_role;
--   drop function if exists public.update_business_member_role(uuid, uuid, public.business_member_role);
--   grant update on table public.business_members to authenticated;
--   create policy business_members_update_authenticated on public.business_members
--     for update to authenticated using (public.is_business_owner(business_id))
--     with check (public.is_business_owner(business_id));
--   revoke execute on function public.update_my_onboarding(uuid, text, text) from authenticated;
--   drop function if exists public.update_my_onboarding(uuid, text, text);
--   alter table public.business_members drop column tour_status, drop column preferred_locale;
-- ============================================================================

set lock_timeout = '5s';

alter table public.business_members
  add column preferred_locale text;

alter table public.business_members
  add column tour_status text not null default 'pending';

alter table public.business_members
  add constraint business_members_preferred_locale_check
    check (preferred_locale is null or preferred_locale in ('en', 'fr')),
  add constraint business_members_tour_status_check
    check (tour_status in ('pending', 'completed', 'dismissed'));

-- Direct authenticated updates to business_members are intentionally unavailable. The onboarding
-- RPC below can change only self-scoped preferences; the owner-only role RPC keeps existing member
-- management working without exposing role, business_id or user_id to direct writes.
drop policy if exists business_members_update_authenticated on public.business_members;
revoke update on table public.business_members from authenticated;

create or replace function public.update_my_onboarding(
  p_business_id uuid,
  p_preferred_locale text default null,
  p_tour_status text default null
)
returns table(preferred_locale text, tour_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_preferred_locale text;
  v_tour_status text;
begin
  if auth.uid() is null then
    raise insufficient_privilege using message = 'Authentication required';
  end if;

  if p_preferred_locale is not null and p_preferred_locale not in ('en', 'fr') then
    raise exception using errcode = '22023', message = 'INVALID_PREFERRED_LOCALE';
  end if;

  if p_tour_status is not null and p_tour_status not in ('pending', 'completed', 'dismissed') then
    raise exception using errcode = '22023', message = 'INVALID_TOUR_STATUS';
  end if;

  if p_preferred_locale is null and p_tour_status is null then
    raise exception using errcode = '22023', message = 'ONBOARDING_UPDATE_REQUIRED';
  end if;

  update public.business_members as member
  set
    preferred_locale = coalesce(p_preferred_locale, member.preferred_locale),
    tour_status = coalesce(p_tour_status, member.tour_status)
  where member.business_id = p_business_id
    and member.user_id = auth.uid()
  returning member.preferred_locale, member.tour_status
  into v_preferred_locale, v_tour_status;

  if not found then
    raise exception using errcode = 'P0002', message = 'BUSINESS_MEMBERSHIP_NOT_FOUND';
  end if;

  return query select v_preferred_locale, v_tour_status;
end;
$$;

revoke all on function public.update_my_onboarding(uuid, text, text) from public, anon;
grant execute on function public.update_my_onboarding(uuid, text, text) to authenticated;

create or replace function public.update_business_member_role(
  p_business_id uuid,
  p_member_id uuid,
  p_role public.business_member_role
)
returns table(
  id uuid,
  business_id uuid,
  user_id uuid,
  role public.business_member_role,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null and auth.role() is distinct from 'service_role' then
    raise insufficient_privilege using message = 'Authentication required';
  end if;

  if auth.role() is distinct from 'service_role'
    and not public.is_business_owner(p_business_id) then
    raise insufficient_privilege using message = 'OWNER_REQUIRED';
  end if;

  if p_role = 'owner' or exists (
    select 1
    from public.business_members as member
    where member.business_id = p_business_id
      and member.id = p_member_id
      and member.role = 'owner'
  ) then
    raise exception using errcode = '22023', message = 'OWNER_ROLE_IMMUTABLE';
  end if;

  return query
    update public.business_members as member
    set role = p_role
    where member.business_id = p_business_id
      and member.id = p_member_id
    returning member.id, member.business_id, member.user_id, member.role, member.created_at;

  if not found then
    raise exception using errcode = 'P0002', message = 'BUSINESS_MEMBER_NOT_FOUND';
  end if;
end;
$$;

revoke all on function public.update_business_member_role(uuid, uuid, public.business_member_role)
  from public, anon;
grant execute on function public.update_business_member_role(uuid, uuid, public.business_member_role)
  to authenticated, service_role;

reset lock_timeout;
