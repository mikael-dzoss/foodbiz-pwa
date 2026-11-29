-- ============================================================================
-- Migration: 20260101000037_collection_points.sql
-- Description: Fulfilment rework (#415, epic #414): store pickup, standard delivery and
--              collection points.
--
--   * pickup_locations -> collection_points (table, constraints, indexes, policies, triggers,
--     functions); orders.pickup_location_* / pickup_fee_cents -> collection_point_* columns.
--   * New enum public.order_delivery_method ('standard', 'collection_point') and column
--     orders.delivery_method: NOT NULL exactly when service_type = 'delivery'. A relay order used
--     to be pickup + pickup_location_id; it becomes delivery + collection_point.
--   * orders checks replace orders_pickup_location_consistency: standard needs a delivery
--     address, collection_point needs the collection_point_name snapshot, pickup/dine-in carry no
--     delivery method, collection-point snapshot or fee.
--   * business_settings.service_types keys become {pickup, standardDelivery, collectionPoint,
--     dineIn}; shop_pickup_enabled folds into `pickup` and is dropped together with the
--     enforce_pickup_option_available triggers (a collection point is only offered while enabled
--     AND at least one active point exists, so there is no dead mode to guard against).
--   * order_total_cents, replace_order_items, place_order and get_order_by_tracking_token are
--     rewritten for the delivery method. The fee is the delivery fee (standard) or the
--     collection point fee (collection_point); pickup and dine-in pay no fee.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   restore from a backup taken before this migration: it rewrites orders.service_type for relay
--   orders, folds shop_pickup_enabled into service_types and drops the old function overloads.
-- ============================================================================

set lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. Drop the "at least one pickup option" triggers first (the data migration below
--    updates service_types and must not trip them).
-- ----------------------------------------------------------------------------
drop trigger if exists trigger_pickup_locations_option_available on public.pickup_locations;
drop trigger if exists trigger_business_settings_pickup_option_available on public.business_settings;
drop function if exists public.enforce_pickup_option_available();

-- ----------------------------------------------------------------------------
-- 2. Rename table, constraints, indexes, policies, triggers
-- ----------------------------------------------------------------------------
alter table public.pickup_locations rename to collection_points;

alter table public.collection_points rename constraint pickup_locations_pkey to collection_points_pkey;
alter table public.collection_points rename constraint pickup_locations_business_id_fkey to collection_points_business_id_fkey;
alter table public.collection_points rename constraint pickup_locations_name_length to collection_points_name_length;
alter table public.collection_points rename constraint pickup_locations_description_length to collection_points_description_length;
alter table public.collection_points rename constraint pickup_locations_address_length to collection_points_address_length;
alter table public.collection_points rename constraint pickup_locations_postcode_format to collection_points_postcode_format;
alter table public.collection_points rename constraint pickup_locations_fee_range to collection_points_fee_range;
alter table public.collection_points rename constraint pickup_locations_weekly_hours_valid to collection_points_weekly_hours_valid;
alter table public.collection_points rename constraint pickup_locations_business_id_id_key to collection_points_business_id_id_key;

alter index public.idx_pickup_locations_business_sort rename to idx_collection_points_business_sort;

alter trigger trigger_pickup_locations_updated_at on public.collection_points rename to trigger_collection_points_updated_at;

alter policy pickup_locations_select_anon on public.collection_points rename to collection_points_select_anon;
alter policy pickup_locations_select_authenticated on public.collection_points rename to collection_points_select_authenticated;
alter policy pickup_locations_insert_authenticated on public.collection_points rename to collection_points_insert_authenticated;
alter policy pickup_locations_update_authenticated on public.collection_points rename to collection_points_update_authenticated;
alter policy pickup_locations_delete_authenticated on public.collection_points rename to collection_points_delete_authenticated;

-- ----------------------------------------------------------------------------
-- 3. Renamed helper functions (bodies mention the table, so they are recreated)
-- ----------------------------------------------------------------------------
create or replace function public.enforce_collection_points_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Relies on READ COMMITTED (the default): after the advisory lock is acquired the count
  -- statement takes a fresh snapshot, so it sees rows committed by the previous holder.
  perform pg_advisory_xact_lock(hashtextextended('collection_points:' || new.business_id::text, 0));

  if (select count(*) from public.collection_points where business_id = new.business_id) >= 20 then
    raise exception 'COLLECTION_POINTS_LIMIT: a business can have at most 20 collection points'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_collection_points_limit() from public, anon, authenticated;

drop trigger trigger_pickup_locations_limit on public.collection_points;
create trigger trigger_collection_points_limit
  before insert on public.collection_points
  for each row execute function public.enforce_collection_points_limit();
drop function public.enforce_pickup_locations_limit();

create or replace function public.forbid_collection_point_business_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'collection_points.business_id is immutable'
    using errcode = '42501';
end;
$$;

revoke all on function public.forbid_collection_point_business_change() from public, anon, authenticated;

drop trigger trigger_pickup_locations_business_immutable on public.collection_points;
create trigger trigger_collection_points_business_immutable
  before update of business_id on public.collection_points
  for each row
  when (old.business_id is distinct from new.business_id)
  execute function public.forbid_collection_point_business_change();
drop function public.forbid_pickup_location_business_change();

create or replace function public.reorder_collection_points(p_business_id uuid, p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_ids is null
     or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or (select count(*) from public.collection_points where business_id = p_business_id)
          <> cardinality(p_ids)
     or exists (
       select 1 from unnest(p_ids) x
        where not exists (
          select 1 from public.collection_points cp
           where cp.id = x and cp.business_id = p_business_id
        )
     )
  then
    raise exception 'COLLECTION_POINT_REORDER_MISMATCH: ids must be exactly the business collection points'
      using errcode = '22023';
  end if;

  update public.collection_points cp
     set sort_order = o.position - 1
    from unnest(p_ids) with ordinality as o(id, position)
   where cp.id = o.id and cp.business_id = p_business_id;
end;
$$;

revoke all on function public.reorder_collection_points(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_collection_points(uuid, uuid[]) to authenticated, service_role;
drop function public.reorder_pickup_locations(uuid, uuid[]);

-- ----------------------------------------------------------------------------
-- 4. orders: renamed columns, delivery method, data migration, checks
-- ----------------------------------------------------------------------------
alter table public.orders drop constraint orders_pickup_location_consistency;

alter table public.orders rename column pickup_location_id to collection_point_id;
alter table public.orders rename column pickup_location_name to collection_point_name;
alter table public.orders rename column pickup_location_address to collection_point_address;
alter table public.orders rename column pickup_fee_cents to collection_point_fee_cents;
alter table public.orders rename constraint orders_pickup_fee_cents_nonneg to orders_collection_point_fee_cents_nonneg;
alter table public.orders rename constraint orders_business_pickup_location_fkey to orders_business_collection_point_fkey;
alter index public.idx_orders_pickup_location_id rename to idx_orders_collection_point_id;

create type public.order_delivery_method as enum ('standard', 'collection_point');

alter table public.orders add column delivery_method public.order_delivery_method null;

-- Relay orders (pickup + a relay snapshot; the id is null when the point was deleted) become
-- delivery / collection_point; shop orders stay pickup; delivery orders are standard.
update public.orders
   set service_type = 'delivery',
       delivery_method = 'collection_point',
       delivery_address = null
 where service_type = 'pickup'
   and (collection_point_id is not null or collection_point_name is not null);

update public.orders
   set delivery_method = 'standard'
 where service_type = 'delivery' and delivery_method is null;

alter table public.orders
  add constraint orders_delivery_method_consistency
  check ((service_type = 'delivery') = (delivery_method is not null)) not valid;

alter table public.orders
  add constraint orders_fulfilment_consistency
  check (
    case
      when delivery_method = 'standard' then
        delivery_address is not null
        and collection_point_id is null
        and collection_point_name is null
        and collection_point_address is null
        and collection_point_fee_cents = 0
      when delivery_method = 'collection_point' then
        collection_point_name is not null
      else
        collection_point_id is null
        and collection_point_name is null
        and collection_point_address is null
        and collection_point_fee_cents = 0
    end
  ) not valid;

alter table public.orders validate constraint orders_delivery_method_consistency;
alter table public.orders validate constraint orders_fulfilment_consistency;

-- ----------------------------------------------------------------------------
-- 5. business_settings: service_types keys, shop_pickup_enabled folded in and dropped
-- ----------------------------------------------------------------------------
update public.business_settings bs
   set service_types = jsonb_build_object(
     'pickup', coalesce((bs.service_types->>'pickup')::boolean, false) and bs.shop_pickup_enabled,
     'standardDelivery', coalesce((bs.service_types->>'delivery')::boolean, false),
     'collectionPoint', coalesce((bs.service_types->>'pickup')::boolean, false)
       and exists (
         select 1 from public.collection_points cp
          where cp.business_id = bs.business_id and cp.is_active
       ),
     'dineIn', coalesce((bs.service_types->>'dineIn')::boolean, (bs.service_types->>'dine-in')::boolean, false)
   );

alter table public.business_settings
  alter column service_types
  set default '{"pickup": true, "standardDelivery": true, "collectionPoint": false, "dineIn": true}'::jsonb;

alter table public.business_settings drop column shop_pickup_enabled;

-- ----------------------------------------------------------------------------
-- 6. Collection point schedule (mirror of collectionPointScheduleFor)
-- ----------------------------------------------------------------------------
create or replace function public.collection_point_schedule_hours(
  p_business_weekly jsonb,
  p_business_exceptions jsonb,
  p_point_weekly jsonb
)
returns table (weekly jsonb, exceptions jsonb)
language sql
immutable
set search_path = ''
as $$
  select
    case
      when p_point_weekly is null then p_business_weekly
      else (
        select jsonb_object_agg(
          d,
          case
            when p_business_weekly is not null
              and jsonb_typeof(p_business_weekly -> d) = 'array'
              and jsonb_array_length(p_business_weekly -> d) = 0
            then '[]'::jsonb
            else coalesce(p_point_weekly -> d, '[]'::jsonb)
          end
        )
        from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) as d
      )
    end,
    case
      when p_point_weekly is null then p_business_exceptions
      else coalesce(
        (
          select jsonb_agg(e.ex order by e.ord)
          from jsonb_array_elements(p_business_exceptions) with ordinality as e(ex, ord)
          where jsonb_typeof(e.ex -> 'ranges') = 'array'
            and jsonb_array_length(e.ex -> 'ranges') = 0
        ),
        '[]'::jsonb
      )
    end;
$$;

revoke all on function public.collection_point_schedule_hours(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.collection_point_schedule_hours(jsonb, jsonb, jsonb) to service_role;
drop function public.pickup_schedule_hours(jsonb, jsonb, jsonb);

-- ----------------------------------------------------------------------------
-- 7. order_total_cents with the delivery method
-- ----------------------------------------------------------------------------
drop function public.order_total_cents(uuid, public.order_service_type, integer, integer);

create function public.order_total_cents(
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
        when p_service_type = 'delivery' and p_delivery_method = 'collection_point'
          then greatest(0, coalesce(p_collection_point_fee, 0))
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

-- ----------------------------------------------------------------------------
-- 8. replace_order_items keeps the stored collection point fee
-- ----------------------------------------------------------------------------
create or replace function public.replace_order_items(
  p_business_id uuid,
  p_order_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  v_fee := public.order_total_cents(p_business_id, v_order.service_type, v_order.delivery_method, 0, v_order.collection_point_fee_cents);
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
  set total_amount = public.order_total_cents(p_business_id, v_order.service_type, v_order.delivery_method, v_subtotal::integer, v_order.collection_point_fee_cents)
  where id = p_order_id and business_id = p_business_id
  returning * into v_order;

  return jsonb_build_object('order_id', v_order.id, 'total_amount', v_order.total_amount);
end;
$$;

revoke all on function public.replace_order_items(uuid, uuid, jsonb) from public, anon;
grant execute on function public.replace_order_items(uuid, uuid, jsonb) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. place_order with p_delivery_method and p_collection_point_id
-- ----------------------------------------------------------------------------
drop function public.place_order(uuid, text, text, public.order_service_type, public.order_channel, date, jsonb, time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid);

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
declare
  c_max_line_quantity constant integer := 50;
  c_max_order_quantity constant integer := 100;
  c_max_lines constant integer := 50;
  c_max_address_length constant integer := 300;
  c_max_notes_length constant integer := 500;
  c_rate_window constant interval := interval '10 minutes';
  c_rate_phone_limit constant integer := 3;
  c_rate_business_limit constant integer := 120;

  v_settings public.business_settings%rowtype;
  v_slot_error text;
  v_location public.collection_points%rowtype;
  v_location_id uuid;
  v_point_fee integer := 0;
  v_point_name text;
  v_point_address text;
  v_sched_weekly jsonb;
  v_sched_exceptions jsonb;
  v_is_privileged boolean;
  v_existing record;
  v_payload jsonb;
  v_payload_hash text;
  v_legacy_hash text;
  v_max_line numeric;
  v_total_quantity numeric;
  v_phone_key text;
  v_business_key text;
  v_guest_result jsonb;
  v_guest_id uuid;
  v_name_mismatch boolean;
  v_submitted_name text;
  v_order_number integer;
  v_subtotal integer := 0;
  v_total_amount integer := 0;
  v_expected_product_count integer;
  v_actual_product_count integer := 0;
  v_order public.orders%rowtype;
  v_item record;
  v_order_items_to_insert jsonb := '[]'::jsonb;
begin
  -- 1. Validate business exists
  if not exists (select 1 from public.businesses where id = p_business_id) then
    raise exception 'BUSINESS_NOT_FOUND: business % not found', p_business_id using errcode = 'P0002';
  end if;

  -- 2. Validate channel & caller privileges
  if p_channel is null then
    raise exception 'INVALID_CHANNEL: p_channel is required' using errcode = '22023';
  end if;

  v_is_privileged := coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or public.is_business_member(p_business_id);

  if p_channel <> 'storefront' and not v_is_privileged then
    raise exception 'UNAUTHORIZED_CHANNEL: channel % requires business membership or service_role', p_channel using errcode = '42501';
  end if;

  -- 4. Input shape and length limits (all channels)
  if p_guest_phone is null or p_guest_phone !~ '^\+[1-9]\d{6,14}$' then
    raise exception 'INVALID_GUEST_PHONE: phone must be in E.164 format' using errcode = '22023';
  end if;

  if p_notes is not null and char_length(p_notes) > c_max_notes_length then
    raise exception 'INVALID_NOTES: notes must not exceed 500 characters' using errcode = '22023';
  end if;

  if p_delivery_address is not null and char_length(p_delivery_address) > c_max_address_length then
    raise exception 'INVALID_DELIVERY_ADDRESS: delivery address must not exceed 300 characters' using errcode = '22023';
  end if;

  -- Delivery method (#415): delivery orders choose standard delivery (to an address) or a
  -- collection point; every other service type carries neither a method nor a collection point.
  if p_service_type = 'delivery' then
    if p_delivery_method is null then
      raise exception 'INVALID_DELIVERY_METHOD: delivery orders need a delivery method' using errcode = '22023';
    end if;
  elsif p_delivery_method is not null then
    raise exception 'INVALID_DELIVERY_METHOD: only delivery orders have a delivery method' using errcode = '22023';
  end if;

  if p_delivery_method = 'standard' then
    if p_delivery_address is null or char_length(trim(p_delivery_address)) = 0 then
      raise exception 'INVALID_DELIVERY_ADDRESS: delivery address is required for standard delivery' using errcode = '22023';
    end if;
    if p_collection_point_id is not null then
      raise exception 'INVALID_COLLECTION_POINT: standard delivery has no collection point' using errcode = '22023';
    end if;
  elsif p_delivery_method = 'collection_point' then
    if p_collection_point_id is null then
      raise exception 'COLLECTION_POINT_REQUIRED: choose a collection point' using errcode = '22023';
    end if;
  elsif p_collection_point_id is not null then
    raise exception 'INVALID_COLLECTION_POINT: only collection point deliveries have a collection point' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'INVALID_ORDER_ITEMS: p_items must be a non-empty JSON array' using errcode = '22023';
  end if;

  if p_channel = 'storefront' and jsonb_array_length(p_items) > c_max_lines then
    raise exception 'MAX_LINES_EXCEEDED: an order may contain at most % lines', c_max_lines using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) elem
    where jsonb_typeof(elem) <> 'object'
       or elem->>'product_id' is null and elem->>'productId' is null
  ) then
    raise exception 'INVALID_ORDER_ITEMS: product_id is required for every item' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) elem
    where coalesce(elem->>'product_id', elem->>'productId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'INVALID_ORDER_ITEMS: product_id must be a uuid' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) elem
    where coalesce(elem->>'quantity', elem->>'qty') is null
       or coalesce(elem->>'quantity', elem->>'qty') !~ '^[0-9]{1,9}$'
       or coalesce(elem->>'quantity', elem->>'qty')::numeric < 1
  ) then
    raise exception 'INVALID_ITEM_QUANTITY: item quantity must be a whole number of at least 1' using errcode = '22023';
  end if;

  -- 4b. Idempotent replay: the same (business, key) returns the original order, provided the
  --     payload is the same. Serialized per key so two concurrent retries cannot both create
  --     an order. Runs after input validation (the payload hash needs well-formed items).
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtext('place_order_idem:' || p_business_id::text || ':' || p_idempotency_key::text));

    v_payload := jsonb_build_object(
      'items', (
        select jsonb_agg(jsonb_build_object('product_id', t.product_id, 'quantity', t.quantity) order by t.product_id)
        from (
          select
            coalesce(elem->>'product_id', elem->>'productId')::uuid as product_id,
            sum(coalesce(elem->>'quantity', elem->>'qty')::numeric) as quantity
          from jsonb_array_elements(p_items) elem
          group by coalesce(elem->>'product_id', elem->>'productId')::uuid
        ) t
      ),
      'service_type', p_service_type,
      'requested_date', p_requested_date,
      'requested_time', coalesce(p_requested_time::text, ''),
      'payment_preference', p_payment_preference,
      'is_asap', coalesce(p_is_asap, false),
      'phone', p_guest_phone
    ) || case
      -- Only present when set, so pickup payloads hash exactly as in 034.
      when p_delivery_method is not null then jsonb_build_object('delivery_method', p_delivery_method)
      else '{}'::jsonb
    end || case
      when p_collection_point_id is not null then jsonb_build_object('collection_point_id', p_collection_point_id)
      else '{}'::jsonb
    end;
    v_payload_hash := encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex');
    -- Pre-034 orders stored a hash without is_asap; jsonb key order is canonical, so removing the key reproduces it.
    v_legacy_hash := encode(sha256(convert_to((v_payload - 'is_asap')::text, 'UTF8')), 'hex');

    select o.id, o.order_number, o.tracking_token, o.submitted_name, o.total_amount,
           o.idempotency_payload_hash, g.phone as guest_phone
    into v_existing
    from public.orders o
    join public.guests g on g.id = o.guest_id
    where o.business_id = p_business_id
      and o.idempotency_key = p_idempotency_key;

    if found then
      if v_existing.guest_phone is distinct from p_guest_phone
         or (v_existing.idempotency_payload_hash is not null
             and v_existing.idempotency_payload_hash <> v_payload_hash
             and not (v_existing.idempotency_payload_hash = v_legacy_hash
                      and coalesce(p_is_asap, false) is false)) then
        raise exception 'INVALID_IDEMPOTENCY_KEY: key was already used for a different order' using errcode = '22023';
      end if;
      return jsonb_build_object(
        'order_id', v_existing.id,
        'order_number', v_existing.order_number,
        'tracking_token', v_existing.tracking_token,
        'submitted_name', v_existing.submitted_name,
        'total_amount', v_existing.total_amount,
        'replayed', true
      );
    end if;
  end if;

  -- 5. Retrieve business settings
  select * into v_settings
  from public.business_settings
  where business_id = p_business_id;

  if not found then
    raise exception 'BUSINESS_SETTINGS_NOT_FOUND: settings for business % not found', p_business_id using errcode = 'P0002';
  end if;

  -- 5b. Collection point (all channels): must exist, belong to this business and be active.
  --     Name, address and fee are snapshotted below.
  if p_delivery_method = 'collection_point' then
    select * into v_location
    from public.collection_points cp
    where cp.id = p_collection_point_id
      and cp.business_id = p_business_id
      and cp.is_active
    for share of cp;

    if not found then
      raise exception 'INVALID_COLLECTION_POINT: collection point % is not available', p_collection_point_id using errcode = '22023';
    end if;

    v_location_id := v_location.id;
  end if;

  -- 6. Storefront-specific checks
  if p_channel = 'storefront' then
    if v_settings.accepting_orders is not true then
      raise exception 'ORDERS_NOT_ACCEPTED: business % is currently not accepting orders', p_business_id using errcode = 'P0004';
    end if;

    if p_service_type = 'pickup' and coalesce((v_settings.service_types->>'pickup')::boolean, false) is false then
      raise exception 'SERVICE_TYPE_NOT_AVAILABLE: pickup is not available' using errcode = '22023';
    elsif p_delivery_method = 'standard' and coalesce((v_settings.service_types->>'standardDelivery')::boolean, false) is false then
      raise exception 'SERVICE_TYPE_NOT_AVAILABLE: standard delivery is not available' using errcode = '22023';
    elsif p_delivery_method = 'collection_point' and coalesce((v_settings.service_types->>'collectionPoint')::boolean, false) is false then
      raise exception 'SERVICE_TYPE_NOT_AVAILABLE: collection points are not available' using errcode = '22023';
    elsif p_service_type = 'dine-in' and coalesce((v_settings.service_types->>'dineIn')::boolean, (v_settings.service_types->>'dine-in')::boolean, false) is false then
      raise exception 'SERVICE_TYPE_NOT_AVAILABLE: dine-in is not available' using errcode = '22023';
    end if;

    -- Slot rules (#373/#374): booking window [today, today + 30] in the business timezone,
    -- ASAP only while open, scheduled slots on open days/times. Mirrors validateSlot in
    -- src/domain/opening-hours.ts. Null hours = no hours check (window still applies).
    -- Called with the first 7 args only so later optional params keep their defaults.
    -- A collection point follows its own weekly hours, minus the business closed days and closures (#386).
    v_sched_weekly := v_settings.weekly_hours;
    v_sched_exceptions := v_settings.hours_exceptions;
    if v_location_id is not null then
      select s.weekly, s.exceptions into v_sched_weekly, v_sched_exceptions
      from public.collection_point_schedule_hours(v_settings.weekly_hours, v_settings.hours_exceptions, v_location.weekly_hours) s;
    end if;

    v_slot_error := public.slot_error(
      v_sched_weekly,
      v_sched_exceptions,
      v_settings.timezone,
      now(),
      p_requested_date,
      p_requested_time,
      coalesce(p_is_asap, false)
    );

    if v_slot_error is not null then
      raise exception 'SLOT_INVALID: %', v_slot_error using errcode = '22023';
    end if;

    if p_requested_time is not null and extract(second from p_requested_time) <> 0 then
      raise exception 'INVALID_REQUESTED_TIME: requested_time must be a whole minute' using errcode = '22023';
    end if;

    -- on_handover is allowed when cash OR card is enabled; the others map to the same-named method.
    if p_payment_preference = 'on_handover' then
      if not (
        coalesce((v_settings.payment_methods ->> 'cash')::boolean, true)
        or coalesce((v_settings.payment_methods ->> 'card')::boolean, false)
      ) then
        raise exception 'INVALID_PAYMENT_PREFERENCE: % is not an enabled payment method', p_payment_preference using errcode = '22023';
      end if;
    elsif not coalesce((v_settings.payment_methods ->> p_payment_preference::text)::boolean, true) then
      raise exception 'INVALID_PAYMENT_PREFERENCE: % is not an enabled payment method', p_payment_preference using errcode = '22023';
    end if;

    -- Quantity caps on the per-product totals (duplicate lines are merged, as the app does).
    select max(line_qty), sum(line_qty)
    into v_max_line, v_total_quantity
    from (
      select sum(coalesce(elem->>'quantity', elem->>'qty')::numeric) as line_qty
      from jsonb_array_elements(p_items) elem
      group by coalesce(elem->>'product_id', elem->>'productId')::uuid
    ) per_product;

    if v_max_line > c_max_line_quantity then
      raise exception 'MAX_LINE_QUANTITY_EXCEEDED: at most % per product', c_max_line_quantity using errcode = '22023';
    end if;

    if v_total_quantity > c_max_order_quantity then
      raise exception 'MAX_ORDER_QUANTITY_EXCEEDED: at most % items per order', c_max_order_quantity using errcode = '22023';
    end if;

    -- 7. Rate limits for anonymous callers. The attempt rows are written in this
    --    transaction, so a rejected order does not consume the allowance.
    if not v_is_privileged then
      v_phone_key := public.rate_limit_key(p_business_id, p_guest_phone);
      v_business_key := public.rate_limit_key(p_business_id, '');

      -- Per phone first (takes that phone's advisory lock), then the lock-free business ceiling.
      if public.rate_limit_is_exceeded('order_phone', v_phone_key, c_rate_phone_limit, c_rate_window, true) then
        raise exception 'RATE_LIMITED: too many orders, try again later' using errcode = 'P0006';
      end if;

      if public.rate_limit_is_exceeded('order_business', v_business_key, c_rate_business_limit, c_rate_window, false) then
        raise exception 'RATE_LIMITED: too many orders, try again later' using errcode = 'P0006';
      end if;

      perform public.rate_limit_record('order_phone', v_phone_key);
      perform public.rate_limit_record('order_business', v_business_key);
    end if;
  end if;

  -- 8. Count expected distinct products in p_items
  select count(distinct coalesce(elem->>'product_id', elem->>'productId')::uuid)
  into v_expected_product_count
  from jsonb_array_elements(p_items) elem;

  -- 9. Lock products in deterministic id order (FOR UPDATE) and aggregate duplicate lines
  for v_item in
    with agg_items as (
      select
        coalesce(elem->>'product_id', elem->>'productId')::uuid as product_id,
        sum(coalesce(elem->>'quantity', elem->>'qty')::int)::integer as quantity
      from jsonb_array_elements(p_items) elem
      group by coalesce(elem->>'product_id', elem->>'productId')::uuid
    )
    select
      p.id as product_id,
      p.name as product_name,
      p.price as unit_price,
      p.stock as current_stock,
      p.visible as is_visible,
      agg.quantity as requested_quantity,
      (p.price * agg.quantity)::integer as line_total
    from agg_items agg
    join public.products p on p.id = agg.product_id and p.business_id = p_business_id
    order by p.id asc
    for update of p
  loop
    v_actual_product_count := v_actual_product_count + 1;

    if p_channel = 'storefront' and not v_item.is_visible then
      raise exception 'PRODUCT_NOT_AVAILABLE: product % is not visible on storefront', v_item.product_id using errcode = 'P0003';
    end if;

    if v_item.current_stock < v_item.requested_quantity then
      raise exception 'INSUFFICIENT_STOCK: product % has % in stock, requested %', v_item.product_id, v_item.current_stock, v_item.requested_quantity using errcode = 'P0001';
    end if;

    update public.products
    set stock = stock - v_item.requested_quantity
    where id = v_item.product_id;

    v_subtotal := v_subtotal + v_item.line_total;

    v_order_items_to_insert := v_order_items_to_insert || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_item.product_id,
        'product_name', v_item.product_name,
        'quantity', v_item.requested_quantity,
        'unit_price', v_item.unit_price,
        'total_price', v_item.line_total
      )
    );
  end loop;

  if v_actual_product_count <> v_expected_product_count then
    raise exception 'PRODUCT_NOT_FOUND: one or more products not found in business %', p_business_id using errcode = 'P0002';
  end if;

  -- 10. Storefront minimum order amount check on items subtotal (mirrors src/domain/pricing.ts)
  if p_channel = 'storefront' and coalesce(v_settings.min_order_amount, 0) > 0 then
    if v_subtotal < v_settings.min_order_amount then
      raise exception 'MINIMUM_ORDER_AMOUNT_NOT_MET: subtotal % is below minimum order amount %', v_subtotal, v_settings.min_order_amount using errcode = 'P0005';
    end if;
  end if;

  -- 11. Total: items subtotal + delivery fee (standard) or collection point fee, mirrors calculateOrderTotals
  if v_location_id is not null then
    v_point_fee := v_location.fee_cents;
    v_point_name := v_location.name;
    v_point_address := v_location.address || ', ' || v_location.postcode;
  end if;

  v_total_amount := public.order_total_cents(p_business_id, p_service_type, p_delivery_method, v_subtotal, v_point_fee);

  -- 12. Find or create guest (blind resolution)
  v_guest_result := public.find_or_create_guest(
    p_business_id,
    p_guest_name,
    p_guest_phone,
    case when p_delivery_method = 'standard' then p_delivery_address end,
    p_update_guest_name
  );
  v_guest_id := (v_guest_result->>'guestId')::uuid;
  v_name_mismatch := (v_guest_result->>'nameMismatch')::boolean;
  v_submitted_name := case when v_name_mismatch then regexp_replace(trim(p_guest_name), '\s+', ' ', 'g') else null end;

  -- 13. Allocate sequential order number scoped to business via advisory lock
  perform pg_advisory_xact_lock(hashtext('order_number:' || p_business_id::text));
  select coalesce(max(order_number), 0) + 1
  into v_order_number
  from public.orders
  where business_id = p_business_id;

  -- 14. Insert order
  insert into public.orders (
    business_id,
    order_number,
    guest_id,
    submitted_name,
    service_type,
    channel,
    status,
    paid,
    payment_preference,
    requested_date,
    requested_time,
    total_amount,
    notes,
    delivery_address,
    delivery_method,
    idempotency_key,
    idempotency_payload_hash,
    collection_point_id,
    collection_point_name,
    collection_point_address,
    collection_point_fee_cents
  ) values (
    p_business_id,
    v_order_number,
    v_guest_id,
    v_submitted_name,
    p_service_type,
    p_channel,
    'NEW',
    'unpaid',
    p_payment_preference,
    p_requested_date,
    p_requested_time,
    v_total_amount,
    p_notes,
    case when p_delivery_method = 'standard' then p_delivery_address end,
    p_delivery_method,
    p_idempotency_key,
    case when p_idempotency_key is not null then v_payload_hash end,
    v_location_id,
    v_point_name,
    v_point_address,
    v_point_fee
  )
  returning * into v_order;

  -- 15. Insert snapshot order items
  insert into public.order_items (
    order_id,
    business_id,
    product_id,
    product_name,
    quantity,
    unit_price,
    total_price
  )
  select
    v_order.id,
    p_business_id,
    (item->>'product_id')::uuid,
    item->>'product_name',
    (item->>'quantity')::integer,
    (item->>'unit_price')::integer,
    (item->>'total_price')::integer
  from jsonb_array_elements(v_order_items_to_insert) item;

  -- 16. Return sanitized order result without internal guest_id
  return jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'tracking_token', v_order.tracking_token,
    'submitted_name', v_submitted_name,
    'total_amount', v_total_amount,
    'replayed', false
  );
end;
$$;

revoke all on function public.place_order(uuid, text, text, public.order_service_type, public.order_channel, date, jsonb, time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid, public.order_delivery_method) from public;
grant execute on function public.place_order(uuid, text, text, public.order_service_type, public.order_channel, date, jsonb, time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid, public.order_delivery_method) to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 10. Tracking RPC returns where to collect
-- ----------------------------------------------------------------------------
create or replace function public.get_order_by_tracking_token(p_tracking_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order', jsonb_build_object(
      'id', o.id,
      'business_id', o.business_id,
      'order_number', o.order_number,
      'service_type', o.service_type,
      'status', o.status,
      'paid', o.paid,
      'payment_preference', o.payment_preference,
      'cancellation_reason', o.cancellation_reason,
      'requested_date', o.requested_date,
      'requested_time', o.requested_time,
      'total_amount', o.total_amount,
      'tracking_token', o.tracking_token,
      'delivery_method', o.delivery_method,
      'delivery_address', case when o.delivery_method = 'standard' then o.delivery_address else null end,
      'collection_point_name', case when o.delivery_method = 'collection_point' then o.collection_point_name else null end,
      -- Where to collect: the collection point snapshot, or the shop address for a pickup order.
      'collection_point_address', case
        when o.delivery_method = 'collection_point' then nullif(btrim(o.collection_point_address), '')
        when o.service_type = 'pickup' then nullif(btrim(b.address), '')
        else null
      end,
      'created_at', o.created_at,
      'updated_at', o.updated_at
    ),
    'items', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'product_name', oi.product_name,
          'quantity', oi.quantity,
          'unit_price', oi.unit_price,
          'total_price', oi.total_price
        )
        order by oi.created_at, oi.id
      ) filter (where oi.id is not null),
      '[]'::jsonb
    )
  )
  from public.orders o
  join public.businesses b on b.id = o.business_id
  left join public.order_items oi on oi.order_id = o.id
  where o.tracking_token = p_tracking_token
  group by o.id, b.address;
$$;

revoke all on function public.get_order_by_tracking_token(text) from public;
grant execute on function public.get_order_by_tracking_token(text) to anon, authenticated, service_role;

reset lock_timeout;
