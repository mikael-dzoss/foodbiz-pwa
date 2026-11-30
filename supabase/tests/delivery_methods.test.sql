-- ============================================================================
-- Test Suite: delivery_methods.test.sql (#415)
-- Description: pgTAP tests for the fulfilment model of 20260101000037: the
--              orders consistency checks, place_order per delivery method
--              (fees, errors, service switches), RLS on collection_points and
--              the renamed objects and grants. The conversion of existing data
--              is proven against a pre-037 database, not here.
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(63);

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant temp on database postgres to anon, authenticated, service_role;

create function public.pl_dm_rows(p_sql text) returns integer
language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function public.pl_dm_rows(text) to anon, authenticated, service_role;

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('d0000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated', 'dm_manager@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('d1000000-0000-0000-0000-0000000000b1', 'DM Business', 'dm-biz', 'EUR'),
  ('d1000000-0000-0000-0000-0000000000b2', 'DM Other', 'dm-biz-other', 'EUR'),
  ('d1000000-0000-0000-0000-0000000000b3', 'DM New', 'dm-biz-new', 'EUR');

insert into public.business_members (business_id, user_id, role)
values ('d1000000-0000-0000-0000-0000000000b1', 'd0000000-0000-0000-0000-0000000000a1', 'manager');

insert into public.business_settings (
  business_id, delivery_fee, accepting_orders, service_types, collection_point_fee_override_cents
)
values
  ('d1000000-0000-0000-0000-0000000000b1', 350, true, '{"pickup": true, "standardDelivery": true, "collectionPoint": true, "dineIn": true}'::jsonb, 200),
  ('d1000000-0000-0000-0000-0000000000b2', 0, true, '{"pickup": true, "standardDelivery": true, "collectionPoint": true, "dineIn": true}'::jsonb, 200);
insert into public.business_settings (business_id) values ('d1000000-0000-0000-0000-0000000000b3');

insert into public.collection_points (id, business_id, name, address, postcode, fee_cents, is_active)
values
  ('d3000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-0000000000b1', 'Relay One', '1 Rue A', '75010', 150, true),
  ('d3000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-0000000000b1', 'Relay Off', '2 Rue B', '75011', 0, false),
  ('d3000000-0000-0000-0000-000000000003', 'd1000000-0000-0000-0000-0000000000b2', 'Other Relay', '3 Rue C', '69001', 0, true),
  ('d3000000-0000-0000-0000-000000000004', 'd1000000-0000-0000-0000-0000000000b2', 'Other Off', '4 Rue D', '69002', 0, false);

insert into public.product_categories (id, business_id, name) values ('d4000000-0000-0000-0000-0000000000e1', 'd1000000-0000-0000-0000-0000000000b1', 'Cat');
insert into public.products (id, business_id, category_id, name, price, stock, visible)
values ('d1000000-0000-0000-0000-0000000000f1', 'd1000000-0000-0000-0000-0000000000b1', 'd4000000-0000-0000-0000-0000000000e1', 'Croissant', 500, 100, true);

insert into public.guests (id, business_id, name, phone)
values ('d2000000-0000-0000-0000-0000000000c1', 'd1000000-0000-0000-0000-0000000000b1', 'Direct Guest', '+33612345600');

set local role postgres;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'postgres';
set local "request.jwt.claims" = '{}';

-- ---- fulfilment consistency checks (orders_delivery_method_consistency, orders_fulfilment_consistency)

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 1, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, 'standard', null, null, null, 0)$$,
  '23514', null, 'standard delivery requires an address'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 2, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, 'standard', '1 Rue X', null, 'Relay', 0)$$,
  '23514', null, 'standard delivery cannot carry a collection point snapshot'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 3, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, 'standard', '1 Rue X', null, null, 100)$$,
  '23514', null, 'standard delivery cannot carry a collection point fee'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 4, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, 'collection_point', null, null, null, 0)$$,
  '23514', null, 'collection point delivery requires the name snapshot'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 5, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, null, null, null, null, 0)$$,
  '23514', null, 'a delivery order requires a delivery method'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 6, 'd2000000-0000-0000-0000-0000000000c1', 'pickup', 'phone', current_date, 500, 'standard', '1 Rue X', null, null, 0)$$,
  '23514', null, 'a pickup order cannot have a delivery method'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 7, 'd2000000-0000-0000-0000-0000000000c1', 'dine-in', 'phone', current_date, 500, 'collection_point', null, null, 'Relay', 0)$$,
  '23514', null, 'a dine-in order cannot have a delivery method'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 8, 'd2000000-0000-0000-0000-0000000000c1', 'pickup', 'phone', current_date, 500, null, null, null, 'Relay', 0)$$,
  '23514', null, 'a pickup order cannot carry a collection point name'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 9, 'd2000000-0000-0000-0000-0000000000c1', 'dine-in', 'phone', current_date, 500, null, null, null, null, 100)$$,
  '23514', null, 'a dine-in order cannot carry a collection point fee'
);

select throws_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 10, 'd2000000-0000-0000-0000-0000000000c1', 'pickup', 'phone', current_date, 500, null, null, 'd3000000-0000-0000-0000-000000000001', null, 0)$$,
  '23514', null, 'a pickup order cannot reference a collection point'
);

select lives_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 11, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, 'standard', '1 Rue X', null, null, 0)$$,
  'a valid standard delivery order is accepted'
);

select lives_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 12, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, 'collection_point', null, 'd3000000-0000-0000-0000-000000000001', 'Relay', 150)$$,
  'a valid collection point order is accepted'
);

select lives_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 13, 'd2000000-0000-0000-0000-0000000000c1', 'delivery', 'phone', current_date, 500, 'collection_point', null, null, 'Deleted relay', 150)$$,
  'a collection point order keeps its snapshot without a point id'
);

select lives_ok(
  $$insert into public.orders (business_id, order_number, guest_id, service_type, channel, requested_date, total_amount, delivery_method, delivery_address, collection_point_id, collection_point_name, collection_point_fee_cents) values ('d1000000-0000-0000-0000-0000000000b1', 14, 'd2000000-0000-0000-0000-0000000000c1', 'pickup', 'phone', current_date, 500, null, null, null, null, 0)$$,
  'a valid pickup order is accepted'
);

-- ---- place_order per delivery method

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';

create temp table t_dm_0 on commit drop as
select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000201', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := '12 Rue de Rivoli', p_delivery_method := 'standard') as res;
grant select on t_dm_0 to public;

create temp table t_dm_1 on commit drop as
select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000202', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000001') as res;
grant select on t_dm_1 to public;

create temp table t_dm_2 on commit drop as
select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000203', 'pickup'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null) as res;
grant select on t_dm_2 to public;

create temp table t_dm_3 on commit drop as
select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000204', 'dine-in'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null) as res;
grant select on t_dm_3 to public;

set local role postgres;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'postgres';
set local "request.jwt.claims" = '{}';
update public.business_settings
set collection_point_fee_override_enabled = true, collection_point_fee_override_cents = 200
where business_id = 'd1000000-0000-0000-0000-0000000000b1'::uuid;

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
create temp table t_dm_override on commit drop as
select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000205', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000001') as res;
grant select on t_dm_override to public;

set local role postgres;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'postgres';
set local "request.jwt.claims" = '{}';

select is(
  (select (res->>'total_amount')::int from t_dm_0),
  850,
  'standard delivery pays the delivery fee (500 + 350)'
);

select is(
  (select o.delivery_method::text || '|' || o.delivery_address || '|' || o.collection_point_fee_cents from public.orders o where o.id = (select (res->>'order_id')::uuid from t_dm_0)),
  'standard|12 Rue de Rivoli|0',
  'standard delivery stores the method and address and no collection point fee'
);

select is(
  (select (res->>'total_amount')::int from t_dm_1),
  650,
  'collection point delivery pays the collection point fee (500 + 150)'
);

select is(
  (select o.delivery_method::text || '|' || o.collection_point_id || '|' || o.collection_point_name || '|' || o.collection_point_address || '|' || o.collection_point_fee_cents from public.orders o where o.id = (select (res->>'order_id')::uuid from t_dm_1)),
  'collection_point|d3000000-0000-0000-0000-000000000001|Relay One|1 Rue A, 75010|150',
  'collection point delivery snapshots the point and its fee'
);

select is(
  (select o.service_type::text || '|' || coalesce(o.delivery_address, 'none') from public.orders o where o.id = (select (res->>'order_id')::uuid from t_dm_1)),
  'delivery|none',
  'collection point delivery has no delivery address'
);

select is(
  public.order_total_cents('d1000000-0000-0000-0000-0000000000b1'::uuid, 'delivery'::public.order_service_type, 'collection_point'::public.order_delivery_method, 500, 150),
  700,
  'order_total_cents uses the enabled shared collection point fee'
);

select is(
  (select (res->>'total_amount')::int from t_dm_override),
  700,
  'place_order uses the shared collection point fee (500 + 200)'
);

select is(
  (select o.collection_point_fee_cents from public.orders o where o.id = (select (res->>'order_id')::uuid from t_dm_override)),
  200,
  'place_order snapshots the shared collection point fee'
);

select is(
  (select fee_cents from public.collection_points where id = 'd3000000-0000-0000-0000-000000000001'::uuid),
  150,
  'the override leaves the per-point fee unchanged'
);

select is(
  (select (res->>'total_amount')::int from t_dm_2),
  500,
  'shop pickup pays no fee'
);

select is(
  (select o.delivery_method is null and o.collection_point_id is null and o.collection_point_fee_cents = 0 from public.orders o where o.id = (select (res->>'order_id')::uuid from t_dm_2)),
  true,
  'shop pickup stores no delivery method and no collection point'
);

select is(
  (select (res->>'total_amount')::int from t_dm_3),
  500,
  'dine-in pays no fee'
);

select is(
  (select o.delivery_method is null from public.orders o where o.id = (select (res->>'order_id')::uuid from t_dm_3)),
  true,
  'dine-in stores no delivery method'
);

-- ---- place_order errors

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000211', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := '1 Rue X')$$,
  '22023',
  'INVALID_DELIVERY_METHOD: delivery orders need a delivery method',
  'a delivery order without a method is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000212', 'pickup'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := '1 Rue X', p_delivery_method := 'standard')$$,
  '22023',
  'INVALID_DELIVERY_METHOD: only delivery orders have a delivery method',
  'a pickup order with a delivery method is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000213', 'dine-in'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000001')$$,
  '22023',
  'INVALID_DELIVERY_METHOD: only delivery orders have a delivery method',
  'a dine-in order with a delivery method is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000214', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := '1 Rue X', p_delivery_method := 'standard', p_collection_point_id := 'd3000000-0000-0000-0000-000000000001')$$,
  '22023',
  'INVALID_COLLECTION_POINT: standard delivery has no collection point',
  'standard delivery with a collection point is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000215', 'pickup'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_collection_point_id := 'd3000000-0000-0000-0000-000000000001')$$,
  '22023',
  'INVALID_COLLECTION_POINT: only collection point deliveries have a collection point',
  'shop pickup with a collection point is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000216', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point')$$,
  '22023',
  'COLLECTION_POINT_REQUIRED: choose a collection point',
  'a collection point delivery without a point is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000217', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000002')$$,
  '22023',
  'INVALID_COLLECTION_POINT: collection point d3000000-0000-0000-0000-000000000002 is not available',
  'an inactive collection point is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000218', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000003')$$,
  '22023',
  'INVALID_COLLECTION_POINT: collection point d3000000-0000-0000-0000-000000000003 is not available',
  'another business collection point is rejected'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000219', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'standard')$$,
  '22023',
  'INVALID_DELIVERY_ADDRESS: delivery address is required for standard delivery',
  'standard delivery without an address is rejected'
);

-- ---- service type switches

set local role postgres;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'postgres';
set local "request.jwt.claims" = '{}';
update public.business_settings set service_types = '{"pickup": true, "standardDelivery": false, "collectionPoint": true, "dineIn": true}'::jsonb where business_id = 'd1000000-0000-0000-0000-0000000000b1';

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000221', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := '1 Rue X', p_delivery_method := 'standard')$$,
  '22023',
  'SERVICE_TYPE_NOT_AVAILABLE: standard delivery is not available',
  'standardDelivery off rejects standard delivery'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select lives_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000222', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000001')$$,
  'collection points stay available while standard delivery is off'
);

set local role postgres;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'postgres';
set local "request.jwt.claims" = '{}';
update public.business_settings set service_types = '{"pickup": false, "standardDelivery": true, "collectionPoint": false, "dineIn": false}'::jsonb where business_id = 'd1000000-0000-0000-0000-0000000000b1';

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000223', 'delivery'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000001')$$,
  '22023',
  'SERVICE_TYPE_NOT_AVAILABLE: collection points are not available',
  'collectionPoint off rejects collection point delivery'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000224', 'pickup'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null)$$,
  '22023',
  'SERVICE_TYPE_NOT_AVAILABLE: pickup is not available',
  'pickup off rejects shop pickup'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000225', 'dine-in'::public.order_service_type, 'storefront'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null)$$,
  '22023',
  'SERVICE_TYPE_NOT_AVAILABLE: dine-in is not available',
  'dineIn off rejects dine-in'
);

set local role service_role;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'service_role';
set local "request.jwt.claims" = '{"role": "service_role"}';
select lives_ok(
  $$select public.place_order('d1000000-0000-0000-0000-0000000000b1'::uuid, 'Method Guest', '+33600000226', 'delivery'::public.order_service_type, 'phone'::public.order_channel, (now() at time zone 'Europe/Paris')::date, '[{"product_id": "d1000000-0000-0000-0000-0000000000f1", "quantity": 1}]'::jsonb, p_delivery_address := null, p_delivery_method := 'collection_point', p_collection_point_id := 'd3000000-0000-0000-0000-000000000001')$$,
  'the phone channel ignores the storefront service switches'
);

-- ---- RLS on collection_points
set local role postgres;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'postgres';
set local "request.jwt.claims" = '{}';
update public.business_settings set service_types = '{"pickup": true, "standardDelivery": true, "collectionPoint": true, "dineIn": true}'::jsonb where business_id = 'd1000000-0000-0000-0000-0000000000b1';

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';

select is(
  (select count(*)::int from public.collection_points where business_id in ('d1000000-0000-0000-0000-0000000000b1', 'd1000000-0000-0000-0000-0000000000b2')),
  2,
  'anon reads active collection points only (one inactive hidden)'
);

set local role authenticated;
set local "request.jwt.claim.sub" = 'd0000000-0000-0000-0000-0000000000a1';
set local "request.jwt.claim.role" = 'authenticated';
set local "request.jwt.claims" = '{"sub": "d0000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';

select is(
  (select count(*)::int from public.collection_points where business_id = 'd1000000-0000-0000-0000-0000000000b1'),
  2,
  'a manager reads every collection point of their business'
);

select is(
  (select count(*)::int from public.collection_points where id = 'd3000000-0000-0000-0000-000000000004'),
  0,
  'a manager cannot read an inactive collection point of another business'
);

select throws_ok(
  $$insert into public.collection_points (business_id, name, address, postcode) values ('d1000000-0000-0000-0000-0000000000b2', 'Intruder', 'x', '75001')$$,
  '42501', null, 'a manager cannot create a collection point in another business'
);

select lives_ok(
  $$insert into public.collection_points (business_id, name, address, postcode) values ('d1000000-0000-0000-0000-0000000000b1', 'Mine', 'x', '75001')$$,
  'a manager can create a collection point in their business'
);

select is(
  public.pl_dm_rows($q$update public.collection_points set name = 'Hacked' where id = 'd3000000-0000-0000-0000-000000000003'$q$),
  0,
  'a manager cannot update another business collection point'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'anon';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$insert into public.collection_points (business_id, name, address, postcode) values ('d1000000-0000-0000-0000-0000000000b1', 'Anon', 'x', '75001')$$,
  '42501', null, 'anon cannot create a collection point'
);

-- ---- structure and grants
set local role postgres;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claim.role" = 'postgres';
set local "request.jwt.claims" = '{}';

select hasnt_table('public', 'pickup_locations', 'pickup_locations no longer exists');

select has_table('public', 'collection_points', 'collection_points exists');

select hasnt_column('public', 'business_settings', 'shop_pickup_enabled', 'shop_pickup_enabled is dropped');

select hasnt_column('public', 'orders', 'pickup_location_id', 'orders.pickup_location_id is renamed');

select has_column('public', 'orders', 'delivery_method', 'orders.delivery_method exists');

select enum_has_labels('public', 'order_delivery_method', array['standard', 'collection_point'], 'order_delivery_method has the two methods');

select hasnt_function('public', 'enforce_pickup_option_available', 'the last pickup option guard is dropped');

select hasnt_function('public', 'reorder_pickup_locations', 'reorder_pickup_locations is renamed');

select hasnt_function('public', 'pickup_schedule_hours', 'pickup_schedule_hours is renamed');

select ok(
  has_function_privilege('authenticated', 'public.reorder_collection_points(uuid, uuid[])', 'execute')
  and has_function_privilege('service_role', 'public.reorder_collection_points(uuid, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.reorder_collection_points(uuid, uuid[])', 'execute'),
  'reorder_collection_points is executable by authenticated and service_role, not anon'
);

select ok(
  to_regproc('public.enforce_collection_points_limit') is not null
  and to_regproc('public.forbid_collection_point_business_change') is not null
  and to_regproc('public.enforce_pickup_locations_limit') is null
  and to_regproc('public.forbid_pickup_location_business_change') is null,
  'the collection point trigger functions exist under their new names only'
);

select ok(
  not has_function_privilege('anon', 'public.enforce_collection_points_limit()', 'execute')
  and not has_function_privilege('authenticated', 'public.enforce_collection_points_limit()', 'execute')
  and not has_function_privilege('anon', 'public.forbid_collection_point_business_change()', 'execute')
  and not has_function_privilege('authenticated', 'public.forbid_collection_point_business_change()', 'execute'),
  'the collection point trigger functions are not executable by anon or authenticated'
);

select ok(
  has_function_privilege('anon', 'public.place_order(uuid, text, text, public.order_service_type, public.order_channel, date, jsonb, time, public.order_payment_preference, text, text, boolean, uuid, boolean, uuid, public.order_delivery_method)', 'execute'),
  'anon can execute place_order with the delivery method parameter'
);

select is(
  (select service_types from public.business_settings where business_id = (select id from public.businesses where slug = 'dm-biz-new')),
  '{"pickup": true, "standardDelivery": true, "collectionPoint": false, "dineIn": true}'::jsonb,
  'new businesses default to the four service keys with collection points off'
);

select * from finish();

rollback;
