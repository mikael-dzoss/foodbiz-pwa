-- ============================================================================
-- Migration: 20260101000046_guest_erasure.sql
-- Description: GDPR guest data erasure and retention timestamp (#314).
--   Adds nullable guests.erased_at and an owner-only SECURITY DEFINER RPC
--   public.erase_guest_contact_details(p_business_id, p_guest_id) that scrubs
--   personal contact fields on the guest row and linked orders with a
--   language-neutral placeholder ('***') or NULL while keeping order and
--   accounting rows intact (10-year retention).
--   Direct UPDATE on public.orders stays revoked from authenticated (027).
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   revoke execute on function public.erase_guest_contact_details(uuid, uuid) from authenticated;
--   drop function if exists public.erase_guest_contact_details(uuid, uuid);
--   alter table public.guests drop column if exists erased_at;
-- ============================================================================

set lock_timeout = '5s';

alter table public.guests
  add column erased_at timestamptz;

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
  v_erased_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'OWNER_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if not public.is_business_owner(p_business_id) then
    raise exception 'OWNER_REQUIRED: only an owner can erase guest contact details'
      using errcode = '42501';
  end if;

  select g.erased_at
    into v_erased_at
    from public.guests g
   where g.business_id = p_business_id
     and g.id = p_guest_id
     for update;

  if not found then
    raise exception 'GUEST_NOT_FOUND: guest % not found for business %', p_guest_id, p_business_id
      using errcode = 'P0002';
  end if;

  -- Idempotent: calling again on an already-erased guest returns the original timestamp
  -- without modifying guest or order rows.
  if v_erased_at is not null then
    return v_erased_at;
  end if;

  -- Lock all orders of this guest in deterministic order before checking active status.
  perform 1
    from public.orders o
   where o.business_id = p_business_id
     and o.guest_id = p_guest_id
   order by o.id
     for update;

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

  -- guests.name requires char_length(trim(name)) between 2 and 50; '***' is 3 chars and language-neutral.
  -- Setting phone = null satisfies idx_guests_business_phone_unique (partial index where phone is not null).
  update public.guests
     set name = '***',
         phone = null,
         email = null,
         address = null,
         notes = null,
         erased_at = v_erased_at
   where business_id = p_business_id
     and id = p_guest_id;

  -- orders_fulfilment_consistency requires delivery_address IS NOT NULL when delivery_method = 'standard',
  -- so non-null delivery addresses are replaced with '***'. orders_delivery_postcode_valid allows NULL.
  -- Order ids, items, totals, payment fields, collection-point snapshots and statuses stay untouched.
  update public.orders
     set submitted_name = null,
         notes = null,
         delivery_address = case
           when delivery_address is not null then '***'
           else null
         end,
         delivery_postcode = null
   where business_id = p_business_id
     and guest_id = p_guest_id;

  return v_erased_at;
end;
$$;

revoke all on function public.erase_guest_contact_details(uuid, uuid) from public, anon, service_role;
grant execute on function public.erase_guest_contact_details(uuid, uuid) to authenticated;

reset lock_timeout;
