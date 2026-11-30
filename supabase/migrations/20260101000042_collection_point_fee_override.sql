-- ============================================================================
-- Migration: 20260101000042_collection_point_fee_override.sql (#429)
-- Description: Adds an opt-in shared collection point fee and applies it to
--              pricing, placement totals, and the stored fee snapshot. Per-point
--              collection_points.fee_cents values remain unchanged.
--
-- Rollback note (forward-only in production): restore migration 037 order_total_cents and
-- replace_order_items bodies plus migration 041 place_order_with_postcode body, then drop the
-- shared-fee constraint and columns after confirming no code still reads them.
-- ============================================================================

set lock_timeout = '5s';

alter table public.business_settings
  add column if not exists collection_point_fee_override_enabled boolean not null default false;

alter table public.business_settings
  add column if not exists collection_point_fee_override_cents integer not null default 0;

alter table public.business_settings
  drop constraint if exists business_settings_collection_point_fee_override_nonneg;
alter table public.business_settings
  add constraint business_settings_collection_point_fee_override_nonneg
    check (collection_point_fee_override_cents between 0 and 10000);

grant select (collection_point_fee_override_enabled, collection_point_fee_override_cents)
  on table public.business_settings to anon;

create or replace function public.order_total_cents(
  p_business_id uuid,
  p_service_type public.order_service_type,
  p_delivery_method public.order_delivery_method,
  p_subtotal integer,
  p_collection_point_fee integer default 0
)
returns integer
language sql
stable
set search_path = ''
as $$
  select p_subtotal
    + case
        when p_service_type = 'delivery' and p_delivery_method = 'collection_point' then coalesce(
          (
            select case
              when s.collection_point_fee_override_enabled
                then greatest(0, s.collection_point_fee_override_cents)
              else greatest(0, coalesce(p_collection_point_fee, 0))
            end
            from public.business_settings s
            where s.business_id = p_business_id
          ),
          greatest(0, coalesce(p_collection_point_fee, 0))
        )
        when p_service_type = 'delivery' then coalesce(
          (select greatest(0, s.delivery_fee) from public.business_settings s where s.business_id = p_business_id),
          0
        )
        else 0
      end;
$$;

revoke all on function public.order_total_cents(uuid, public.order_service_type, public.order_delivery_method, integer, integer)
  from public, anon, authenticated;
grant execute on function public.order_total_cents(uuid, public.order_service_type, public.order_delivery_method, integer, integer)
  to service_role;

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

  if p_delivery_method = 'collection_point' and not v_has_existing_order then
    select * into v_settings
    from public.business_settings
    where business_id = p_business_id
    for share;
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
    if p_delivery_method = 'collection_point'
       and coalesce(v_settings.collection_point_fee_override_enabled, false) then
      update public.orders
      set collection_point_fee_cents = v_settings.collection_point_fee_override_cents
      where id = (v_result->>'order_id')::uuid;
    end if;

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

-- Keep edited existing orders on their snapshotted fee. Only new placement may use the live
-- override above; changing settings later must not re-price an already accepted order.
create or replace function public.replace_order_items(p_business_id uuid, p_order_id uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_max_lines constant integer := 100;
  c_max_quantity constant integer := 9999;
  v_order public.orders%rowtype;
  v_line record;
  v_expected_products integer;
  v_found_products integer := 0;
  v_subtotal bigint := 0;
  v_unit_price integer;
  v_line_total bigint;
  v_new_items jsonb := '[]'::jsonb;
  v_orphan_total bigint;
  v_fee integer;
begin
  if not (coalesce(auth.jwt() ->> 'role', '') = 'service_role' or public.is_business_member(p_business_id)) then
    raise exception 'permission denied for replace_order_items' using errcode = '42501';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'INVALID_ORDER_ITEMS: p_items must be a non-empty JSON array' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > c_max_lines then
    raise exception 'INVALID_ORDER_ITEMS: at most % lines', c_max_lines using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) elem
    where jsonb_typeof(elem) <> 'object'
       or coalesce(elem->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'INVALID_ORDER_ITEMS: product_id (uuid) is required for every item' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) elem
    where case
            when coalesce(elem->>'quantity', '') ~ '^[0-9]{1,4}$' then (elem->>'quantity')::integer < 1
            else true
          end
  ) then
    raise exception 'INVALID_ITEM_QUANTITY: quantity must be a whole number between 1 and %', c_max_quantity using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id and business_id = p_business_id
  for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND: order % not found for business %', p_order_id, p_business_id using errcode = 'P0002';
  end if;

  if v_order.status in ('COMPLETED', 'CANCELLED') or v_order.paid in ('paid', 'refunded') then
    raise exception 'ORDER_STATE_CONFLICT: order items cannot be changed once the order is % (paid: %)', v_order.status, v_order.paid using errcode = 'P0007';
  end if;

  select count(distinct (elem->>'product_id')::uuid)
  into v_expected_products
  from jsonb_array_elements(p_items) elem;

  -- Lock every product involved (new and old lines) in id order, then apply the stock delta.
  for v_line in
    with new_lines as (
      select (elem->>'product_id')::uuid as product_id,
             sum((elem->>'quantity')::integer)::integer as quantity
      from jsonb_array_elements(p_items) elem
      group by 1
    ),
    old_lines as (
      select oi.product_id,
             sum(oi.quantity)::integer as quantity,
             (array_agg(oi.unit_price order by oi.created_at, oi.id))[1] as unit_price,
             (array_agg(oi.product_name order by oi.created_at, oi.id))[1] as product_name
      from public.order_items oi
      where oi.order_id = p_order_id
        and oi.business_id = p_business_id
        and oi.product_id is not null
      group by oi.product_id
    ),
    involved as (
      select product_id from new_lines
      union
      select product_id from old_lines
    )
    select
      p.id as product_id,
      p.name as current_name,
      p.price as current_price,
      p.stock as current_stock,
      coalesce(n.quantity, 0) as new_quantity,
      coalesce(o.quantity, 0) as old_quantity,
      o.unit_price as old_unit_price,
      o.product_name as old_name
    from involved i
    join public.products p on p.id = i.product_id and p.business_id = p_business_id
    left join new_lines n on n.product_id = p.id
    left join old_lines o on o.product_id = p.id
    order by p.id asc
    for update of p
  loop
    if v_line.new_quantity > 0 then
      v_found_products := v_found_products + 1;

      if v_line.new_quantity - v_line.old_quantity > v_line.current_stock then
        raise exception 'INSUFFICIENT_STOCK: product % has % in stock, % more requested', v_line.product_id, v_line.current_stock, v_line.new_quantity - v_line.old_quantity using errcode = 'P0001';
      end if;

      if v_line.old_quantity > 0 then
        v_unit_price := v_line.old_unit_price;
      else
        v_unit_price := v_line.current_price;
      end if;
      v_line_total := v_unit_price::bigint * v_line.new_quantity;
      v_subtotal := v_subtotal + v_line_total;

      v_new_items := v_new_items || jsonb_build_array(jsonb_build_object(
        'product_id', v_line.product_id,
        'product_name', case when v_line.old_quantity > 0 then v_line.old_name else v_line.current_name end,
        'quantity', v_line.new_quantity,
        'unit_price', v_unit_price,
        'total_price', v_line_total
      ));
    end if;

    if v_line.new_quantity <> v_line.old_quantity then
      update public.products
      set stock = stock - (v_line.new_quantity - v_line.old_quantity)
      where id = v_line.product_id;
    end if;
  end loop;

  if v_found_products <> v_expected_products then
    raise exception 'PRODUCT_NOT_FOUND: one or more products not found in business %', p_business_id using errcode = 'P0002';
  end if;

  -- Lines whose product was hard-deleted (product_id is null) cannot be re-priced or edited:
  -- keep them untouched and count them in the total.
  select coalesce(sum(total_price), 0) into v_orphan_total
  from public.order_items
  where order_id = p_order_id and business_id = p_business_id and product_id is null;
  v_subtotal := v_subtotal + v_orphan_total;

  if v_subtotal > 2000000000 then
    raise exception 'INVALID_ORDER_ITEMS: order total is too large' using errcode = '22023';
  end if;

  -- The cap covers subtotal + delivery/collection point fee (the sum is what order_total_cents adds in int).
  select case
           when v_order.service_type = 'delivery' and v_order.delivery_method = 'collection_point'
             then greatest(0, v_order.collection_point_fee_cents)
           when v_order.service_type = 'delivery'
             then coalesce((
               select greatest(0, s.delivery_fee)
               from public.business_settings s
               where s.business_id = p_business_id
             ), 0)
           else 0
         end
  into v_fee;
  if v_subtotal + v_fee > 2000000000 then
    raise exception 'INVALID_ORDER_ITEMS: order total is too large' using errcode = '22023';
  end if;

  delete from public.order_items
  where business_id = p_business_id
    and order_id = p_order_id
    and product_id is not null;

  insert into public.order_items (
    order_id, business_id, product_id, product_name, quantity, unit_price, total_price
  )
  select
    p_order_id,
    p_business_id,
    (item->>'product_id')::uuid,
    item->>'product_name',
    (item->>'quantity')::integer,
    (item->>'unit_price')::integer,
    (item->>'total_price')::integer
  from jsonb_array_elements(v_new_items) item;

  update public.orders
  set total_amount = v_subtotal::integer + v_fee
  where id = p_order_id and business_id = p_business_id
  returning * into v_order;

  return jsonb_build_object('order_id', v_order.id, 'total_amount', v_order.total_amount);
end;
$function$;

revoke all on function public.replace_order_items(uuid, uuid, jsonb) from public, anon;
grant execute on function public.replace_order_items(uuid, uuid, jsonb) to authenticated, service_role;

reset lock_timeout;
