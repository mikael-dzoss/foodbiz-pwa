-- ============================================================================
-- Migration: 20260101000046_guest_erasure.sql
-- Description: GDPR guest data erasure and retention timestamp (#314).
--   Adds nullable guests.erased_at, a BEFORE INSERT OR UPDATE guard trigger
--   (`guests_guard_erasure`) enforcing erasure immutability, and an owner-only
--   SECURITY DEFINER RPC public.erase_guest_contact_details(p_business_id, p_guest_id)
--   that serializes with find_or_create_guest via its (business_id, phone)
--   advisory transaction lock and scrubs personal contact fields on the guest row
--   and linked orders (including free-text notes in orders.status_history) while
--   keeping order and accounting rows intact (10-year retention). Only order rows
--   that still contain unscrubbed fields are updated so updated_at is not bumped
--   on already-scrubbed financial rows.
--   Direct UPDATE on public.orders stays revoked from authenticated (027).
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   revoke execute on function public.erase_guest_contact_details(uuid, uuid) from authenticated;
--   drop function if exists public.erase_guest_contact_details(uuid, uuid);
--   drop trigger if exists guests_guard_erasure on public.guests;
--   drop function if exists public.guard_guest_erasure();
--   alter table public.guests drop column if exists erased_at;
-- ============================================================================

set lock_timeout = '5s';

alter table public.guests
  add column erased_at timestamptz;

-- ----------------------------------------------------------------------------
-- 1. Guard trigger: erased_at can only be set by erase_guest_contact_details,
--    and erased guests stay scrubbed with an immutable erased_at.
-- ----------------------------------------------------------------------------
create or replace function public.guard_guest_erasure()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.erased_at is not null then
      raise exception 'GUEST_ERASED: cannot insert a guest with erased_at set'
        using errcode = 'P0007';
    end if;
    return new;
  end if;

  if old.erased_at is null and new.erased_at is not null then
    if pg_catalog.current_setting('app.guest_erasure', true) is distinct from 'on' then
      raise exception 'GUEST_ERASED: erased_at can only be set by erase_guest_contact_details'
        using errcode = 'P0007';
    end if;
    if new.name is distinct from '***'
       or new.phone is not null
       or new.email is not null
       or new.address is not null
       or new.notes is not null then
      raise exception 'GUEST_ERASED: erased guest contact fields must be scrubbed'
        using errcode = 'P0007';
    end if;
    return new;
  end if;

  if old.erased_at is not null then
    if new.erased_at is distinct from old.erased_at
       or new.name is distinct from '***'
       or new.phone is not null
       or new.email is not null
       or new.address is not null
       or new.notes is not null then
      raise exception 'GUEST_ERASED: contact details of an erased guest cannot be modified'
        using errcode = 'P0007';
    end if;
    return new;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_guest_erasure() from public, anon, authenticated;

drop trigger if exists guests_guard_erasure on public.guests;
create trigger guests_guard_erasure
  before insert or update on public.guests
  for each row execute function public.guard_guest_erasure();

-- ----------------------------------------------------------------------------
-- 2. Owner-only erasure RPC
-- ----------------------------------------------------------------------------
create or replace function public.erase_guest_contact_details(
  p_business_id uuid,
  p_guest_id uuid
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_guest public.guests%rowtype;
  v_erased_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'OWNER_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if not public.is_business_owner(p_business_id) then
    raise exception 'OWNER_REQUIRED: only an owner can erase guest contact details'
      using errcode = '42501';
  end if;

  select g.phone
    into v_phone
    from public.guests g
   where g.business_id = p_business_id
     and g.id = p_guest_id;

  if not found then
    raise exception 'GUEST_NOT_FOUND: guest % not found for business %', p_guest_id, p_business_id
      using errcode = 'P0002';
  end if;

  -- Serialize with find_or_create_guest (20260101000002 / 014) using its exact advisory lock key,
  -- so a concurrent place_order either commits first (triggering the active-order check below)
  -- or waits until phone is cleared and creates a brand-new guest row.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('guest:' || p_business_id::text || ':' || coalesce(v_phone, ''))
  );

  select g.*
    into v_guest
    from public.guests g
   where g.business_id = p_business_id
     and g.id = p_guest_id
     for update;

  if not found then
    raise exception 'GUEST_NOT_FOUND: guest % not found for business %', p_guest_id, p_business_id
      using errcode = 'P0002';
  end if;

  -- The phone was read before the advisory lock: if it changed in between, the lock sits on a
  -- stale key. Taking a second advisory lock here could deadlock with find_or_create_guest, so
  -- abort with a retryable serialization failure instead.
  if v_guest.phone is distinct from v_phone then
    raise exception 'GUEST_CHANGED: guest % changed during erasure, retry', p_guest_id
      using errcode = '40001';
  end if;

  -- Lock all orders of this guest in deterministic order before checking active status / scrubbing.
  perform 1
    from public.orders o
   where o.business_id = p_business_id
     and o.guest_id = p_guest_id
   order by o.id
     for update;

  if v_guest.erased_at is null then
    if exists (
      select 1
        from public.orders o
       where o.business_id = p_business_id
         and o.guest_id = p_guest_id
         and o.status in ('NEW', 'CONFIRMED', 'PREPARING', 'READY')
    ) then
      raise exception 'GUEST_HAS_ACTIVE_ORDERS: cannot erase contact details while active orders exist'
        using errcode = 'P0007';
    end if;

    v_erased_at := now();
  else
    -- Already erased: keep the original erased_at and fall through to idempotently scrub
    -- any contact field that might still be populated on the guest or its orders.
    v_erased_at := v_guest.erased_at;
  end if;

  -- guests.name requires char_length(trim(name)) between 2 and 50; '***' is 3 chars and language-neutral.
  -- Setting phone = null satisfies idx_guests_business_phone_unique (partial index where phone is not null).
  if v_guest.erased_at is null
     or v_guest.name is distinct from '***'
     or v_guest.phone is not null
     or v_guest.email is not null
     or v_guest.address is not null
     or v_guest.notes is not null then
    perform pg_catalog.set_config('app.guest_erasure', 'on', true);

    update public.guests
       set name = '***',
           phone = null,
           email = null,
           address = null,
           notes = null,
           erased_at = v_erased_at
     where business_id = p_business_id
       and id = p_guest_id;

    perform pg_catalog.set_config('app.guest_erasure', 'off', true);
  end if;

  -- orders_fulfilment_consistency requires delivery_address IS NOT NULL when delivery_method = 'standard',
  -- so non-null delivery addresses are replaced with '***'. orders_delivery_postcode_valid allows NULL.
  -- status_history preserves status and timestamps while setting every element's 'note' key to null.
  -- Only rows that still need scrubbing are updated so updated_at is not bumped on clean rows.
  update public.orders as o
     set submitted_name = null,
         notes = null,
         delivery_address = case
           when o.delivery_address is not null then '***'
           else null
         end,
         delivery_postcode = null,
         status_history = case
           when pg_catalog.jsonb_typeof(o.status_history) = 'array' then
             coalesce(
               (
                 select pg_catalog.jsonb_agg(
                   case
                     when pg_catalog.jsonb_typeof(elem) = 'object'
                       then elem || '{"note": null}'::jsonb
                     else elem
                   end
                   order by ord
                 )
                 from pg_catalog.jsonb_array_elements(o.status_history) with ordinality as t(elem, ord)
               ),
               '[]'::jsonb
             )
           else o.status_history
         end
   where o.business_id = p_business_id
     and o.guest_id = p_guest_id
     and (
       o.submitted_name is not null
       or o.notes is not null
       or o.delivery_postcode is not null
       or (o.delivery_address is not null and o.delivery_address <> '***')
       or (
         pg_catalog.jsonb_typeof(o.status_history) = 'array'
         and exists (
           select 1
             from pg_catalog.jsonb_array_elements(o.status_history) as elem
            where pg_catalog.jsonb_typeof(elem) = 'object'
              and elem ? 'note'
              and pg_catalog.jsonb_typeof(elem -> 'note') <> 'null'
         )
       )
     );

  return v_erased_at;
end;
$$;

revoke all on function public.erase_guest_contact_details(uuid, uuid) from public, anon, service_role;
grant execute on function public.erase_guest_contact_details(uuid, uuid) to authenticated;

reset lock_timeout;
