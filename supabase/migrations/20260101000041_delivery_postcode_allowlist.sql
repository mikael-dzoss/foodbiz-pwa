-- ============================================================================
-- Migration: 20260101000041_delivery_postcode_allowlist.sql
-- Description: Restrict standard deliveries to configured postcode entries (#378).
--   Full postcodes or 2-5 digit wildcard prefixes live on business_settings;
--   standard-delivery orders snapshot the postcode as a separate validated field.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   alter table public.orders drop column delivery_postcode;
--   alter table public.business_settings drop column delivery_postcode_allowlist;
--   restore the pre-041 place_order function before dropping the validation helpers.
-- ============================================================================

set lock_timeout = '5s';

alter table public.business_settings
  add column if not exists delivery_postcode_allowlist text[];

create or replace function public.valid_delivery_postcode_allowlist(p_allowlist text[])
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select coalesce(
    bool_and(entry ~ '^([0-9]{5}|[0-9]{2,5}\*)$'),
    true
  )
  from unnest(p_allowlist) as entries(entry);
$$;

alter table public.business_settings
  add constraint business_settings_delivery_postcode_allowlist_valid
  check (
    delivery_postcode_allowlist is null
    or public.valid_delivery_postcode_allowlist(delivery_postcode_allowlist)
  );

grant select (delivery_postcode_allowlist) on table public.business_settings to anon;

alter table public.orders
  add column if not exists delivery_postcode text;

alter table public.orders
  add constraint orders_delivery_postcode_valid
  check (delivery_postcode is null or delivery_postcode ~ '^[0-9]{5}$');

create or replace function public.delivery_postcode_allowed(p_postcode text, p_allowlist text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    coalesce(cardinality(p_allowlist), 0) = 0
    or exists (
      select 1
      from unnest(p_allowlist) as entries(entry)
      where
        entry = p_postcode
        or (
          right(entry, 1) = '*'
          and left(p_postcode, char_length(entry) - 1) = left(entry, char_length(entry) - 1)
        )
    );
$$;

-- Preserve the existing atomic placement implementation under a private name. The public
-- wrapper adds postcode enforcement, so older direct RPC calls cannot bypass the new rule.
alter function public.place_order(
  uuid, text, text, public.order_service_type, public.order_channel, date, jsonb,
  time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid,
  public.order_delivery_method
) rename to place_order_base_v37;

revoke all on function public.place_order_base_v37(
  uuid, text, text, public.order_service_type, public.order_channel, date, jsonb,
  time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid,
  public.order_delivery_method
) from public, anon, authenticated, service_role;

create or replace function public.place_order_with_postcode(
  p_business_id uuid,
  p_guest_name text,
  p_guest_phone text,
  p_service_type public.order_service_type,
  p_channel public.order_channel,
  p_requested_date date,
  p_items jsonb,
  p_requested_time time default null,
  p_payment_preference public.order_payment_preference default 'on_handover',
  p_delivery_address text default null,
  p_notes text default null,
  p_update_guest_name boolean default false,
  p_idempotency_key uuid default null,
  p_is_asap boolean default false,
  p_collection_point_id uuid default null,
  p_delivery_method public.order_delivery_method default null,
  p_delivery_postcode text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.business_settings%rowtype;
  v_postcode text := nullif(btrim(p_delivery_postcode), '');
  v_result jsonb;
  v_has_existing_order boolean;
begin
  v_has_existing_order := p_idempotency_key is not null and exists (
    select 1
    from public.orders
    where business_id = p_business_id
      and idempotency_key = p_idempotency_key
  );

  if p_delivery_method is distinct from 'standard' and v_postcode is not null then
    raise exception 'INVALID_DELIVERY_POSTCODE: only standard delivery has a postcode' using errcode = '22023';
  end if;

  if v_postcode is not null and v_postcode !~ '^[0-9]{5}$' then
    raise exception 'INVALID_DELIVERY_POSTCODE: postcode must contain exactly 5 digits' using errcode = '22023';
  end if;

  if p_delivery_method = 'standard' and not v_has_existing_order then
    select * into v_settings
    from public.business_settings
    where business_id = p_business_id
    for share;

    if found and coalesce(cardinality(v_settings.delivery_postcode_allowlist), 0) > 0 then
      if v_postcode is null then
        raise exception 'DELIVERY_POSTCODE_REQUIRED: postcode is required for standard delivery' using errcode = '22023';
      end if;
      if not public.delivery_postcode_allowed(v_postcode, v_settings.delivery_postcode_allowlist) then
        raise exception 'DELIVERY_POSTCODE_NOT_ALLOWED: postcode is outside the delivery area' using errcode = '22023';
      end if;
    end if;
  end if;

  v_result := public.place_order_base_v37(
    p_business_id,
    p_guest_name,
    p_guest_phone,
    p_service_type,
    p_channel,
    p_requested_date,
    p_items,
    p_requested_time,
    p_payment_preference,
    p_delivery_address,
    p_notes,
    p_update_guest_name,
    p_idempotency_key,
    p_is_asap,
    p_collection_point_id,
    p_delivery_method
  );

  if coalesce((v_result->>'replayed')::boolean, false) then
    if exists (
      select 1
      from public.orders
      where id = (v_result->>'order_id')::uuid
        and delivery_postcode is distinct from v_postcode
    ) then
      raise exception 'INVALID_IDEMPOTENCY_KEY: key was already used with a different postcode' using errcode = '22023';
    end if;
  else
    update public.orders
    set delivery_postcode = v_postcode
    where id = (v_result->>'order_id')::uuid;
  end if;

  return v_result;
end;
$$;

revoke all on function public.place_order_with_postcode(
  uuid, text, text, public.order_service_type, public.order_channel, date, jsonb,
  time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid,
  public.order_delivery_method, text
) from public;
grant execute on function public.place_order_with_postcode(
  uuid, text, text, public.order_service_type, public.order_channel, date, jsonb,
  time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid,
  public.order_delivery_method, text
) to anon, authenticated, service_role;

-- Backward-compatible 16-argument RPC: a missing postcode is still checked by the 17-argument
-- wrapper, so legacy clients cannot bypass the allowlist.
create or replace function public.place_order(
  p_business_id uuid,
  p_guest_name text,
  p_guest_phone text,
  p_service_type public.order_service_type,
  p_channel public.order_channel,
  p_requested_date date,
  p_items jsonb,
  p_requested_time time default null,
  p_payment_preference public.order_payment_preference default 'on_handover',
  p_delivery_address text default null,
  p_notes text default null,
  p_update_guest_name boolean default false,
  p_idempotency_key uuid default null,
  p_is_asap boolean default false,
  p_collection_point_id uuid default null,
  p_delivery_method public.order_delivery_method default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.place_order_with_postcode(
    p_business_id,
    p_guest_name,
    p_guest_phone,
    p_service_type,
    p_channel,
    p_requested_date,
    p_items,
    p_requested_time,
    p_payment_preference,
    p_delivery_address,
    p_notes,
    p_update_guest_name,
    p_idempotency_key,
    p_is_asap,
    p_collection_point_id,
    p_delivery_method,
    null
  );
end;
$$;

revoke all on function public.place_order(
  uuid, text, text, public.order_service_type, public.order_channel, date, jsonb,
  time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid,
  public.order_delivery_method
) from public;
grant execute on function public.place_order(
  uuid, text, text, public.order_service_type, public.order_channel, date, jsonb,
  time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid,
  public.order_delivery_method
) to anon, authenticated, service_role;

reset lock_timeout;
