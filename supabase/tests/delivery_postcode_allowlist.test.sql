-- ============================================================================
-- Test Suite: delivery_postcode_allowlist.test.sql
-- Description: Schema, allowlist validation and database-side order enforcement (#378).
-- ============================================================================

begin;

create extension if not exists pgtap;
select plan(12);

insert into public.businesses (id, name, slug, currency)
values ('b3780000-0000-0000-0000-000000000001'::uuid, 'Postcode Shop', 'postcode-shop', 'EUR');

insert into public.business_settings (business_id, delivery_postcode_allowlist)
values (
  'b3780000-0000-0000-0000-000000000001'::uuid,
  array['75*', '94500']
);

insert into public.product_categories (id, business_id, name)
values (
  'c3780000-0000-0000-0000-000000000001'::uuid,
  'b3780000-0000-0000-0000-000000000001'::uuid,
  'Postcode test'
);

insert into public.products (id, business_id, category_id, name, price, unit_cost, stock, visible)
values (
  'd3780000-0000-0000-0000-000000000001'::uuid,
  'b3780000-0000-0000-0000-000000000001'::uuid,
  'c3780000-0000-0000-0000-000000000001'::uuid,
  'Delivery item',
  1000,
  100,
  10,
  true
);

select has_column(
  'public', 'business_settings', 'delivery_postcode_allowlist',
  'business settings store the allowlist'
);
select has_column(
  'public', 'orders', 'delivery_postcode',
  'orders store the structured delivery postcode'
);
select ok(
  public.delivery_postcode_allowed('94500', array['75*', '94500']),
  'an exact postcode matches'
);
select ok(
  public.delivery_postcode_allowed('75001', array['75*', '94500']),
  'a wildcard prefix matches'
);
select throws_ok(
  $$update public.business_settings
   set delivery_postcode_allowlist = array['7*']
    where business_id = 'b3780000-0000-0000-0000-000000000001'::uuid$$,
  '23514',
  null,
  'invalid allowlist entries are rejected by the database'
);

select throws_ok(
  $$select public.place_order(
    'b3780000-0000-0000-0000-000000000001'::uuid,
    'Camille Claudel',
    '+33699887766',
    'delivery',
    'storefront',
    current_date,
    '[{"productId":"d3780000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
    p_delivery_address => '12 Rue Test, Paris',
    p_delivery_method => 'standard'
  )$$,
  '22023',
  'DELIVERY_POSTCODE_REQUIRED: postcode is required for standard delivery',
  'the legacy RPC cannot bypass a configured allowlist'
);

select throws_ok(
  $$select public.place_order_with_postcode(
    'b3780000-0000-0000-0000-000000000001'::uuid,
    'Camille Claudel',
    '+33699887766',
    'delivery',
    'storefront',
    current_date,
    '[{"productId":"d3780000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
    p_delivery_address => '12 Rue Test, Lyon',
    p_delivery_method => 'standard',
    p_delivery_postcode => '69001'
  )$$,
  '22023',
  'DELIVERY_POSTCODE_NOT_ALLOWED: postcode is outside the delivery area',
  'an outside postcode is rejected before order placement'
);

select throws_ok(
  $$select public.place_order_with_postcode(
    'b3780000-0000-0000-0000-000000000001'::uuid,
    'Camille Claudel',
    '+33699887766',
    'pickup',
    'storefront',
    current_date,
    '[{"productId":"d3780000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
    p_delivery_postcode => '75001'
  )$$,
  '22023',
  'INVALID_DELIVERY_POSTCODE: only standard delivery has a postcode',
  'a postcode cannot be attached to another fulfilment method'
);

select is(
  (select stock from public.products where id = 'd3780000-0000-0000-0000-000000000001'::uuid),
  10,
  'rejected postcode orders do not change stock'
);

create temporary table postcode_placed as
select public.place_order_with_postcode(
  'b3780000-0000-0000-0000-000000000001'::uuid,
  'Camille Claudel',
  '+33699887766',
  'delivery',
  'storefront',
  current_date,
  '[{"productId":"d3780000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  p_delivery_address => '12 Rue Test, Paris',
  p_delivery_method => 'standard',
  p_delivery_postcode => '75001',
  p_idempotency_key => 'a3780000-0000-4000-8000-000000000001'::uuid
) as result;

select is(
  (
    select o.delivery_postcode
    from public.orders o
    where o.id = ((select result->>'order_id' from postcode_placed))::uuid
  ),
  '75001',
  'an allowed order snapshots its structured postcode'
);

update public.business_settings
set delivery_postcode_allowlist = array['94*']
where business_id = 'b3780000-0000-0000-0000-000000000001'::uuid;

create temporary table postcode_replayed as
select public.place_order_with_postcode(
  'b3780000-0000-0000-0000-000000000001'::uuid,
  'Camille Claudel',
  '+33699887766',
  'delivery',
  'storefront',
  current_date,
  '[{"productId":"d3780000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  p_delivery_address => '12 Rue Test, Paris',
  p_delivery_method => 'standard',
  p_delivery_postcode => '75001',
  p_idempotency_key => 'a3780000-0000-4000-8000-000000000001'::uuid
) as result;

select is(
  (select result->>'order_id' from postcode_replayed),
  (select result->>'order_id' from postcode_placed),
  'a retry replays before a later allowlist change is evaluated'
);
select is(
  (select stock from public.products where id = 'd3780000-0000-0000-0000-000000000001'::uuid),
  9,
  'an allowlist-crossing retry does not decrement stock twice'
);

select * from finish();
rollback;
