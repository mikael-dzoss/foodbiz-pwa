-- ============================================================================
-- Test Suite: staff_ops_only.test.sql (#519)
-- Description: Verifies the `staff` business_member_role is ops-only (orders,
--              customers/guests, product stock, self-service profile/onboarding)
--              across RLS policies, the products column guard trigger,
--              reorder_collection_points, and storage bucket helper policies,
--              while `manager` and `owner` keep their rights and non-members
--              are denied.
-- Transactional (safe to run against local or staging); does NOT blanket-grant
-- table privileges on `public`.
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(115);

do $$
begin
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on table storage.objects to anon, authenticated;
  grant select on table storage.buckets to anon, authenticated;
exception when others then
  null;
end $$;

-- Bypass storage.protect_delete() so DELETE statements exercise storage RLS directly.
set local storage.allow_delete_query = 'true';

-- Helper returning affected row count as the invoking role (SECURITY INVOKER).
create function public.__staff_ops_rows(p_sql text) returns integer
language plpgsql as $$
declare
  v_count integer;
begin
  execute p_sql;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
grant execute on function public.__staff_ops_rows(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Seeds (as table owner / migration role)
-- ----------------------------------------------------------------------------
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('51900000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'staff_ops_owner@example.com', '', now(), '{}', '{}', now(), now()),
  ('51900000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'staff_ops_manager@example.com', '', now(), '{}', '{}', now(), now()),
  ('51900000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'staff_ops_staff@example.com', '', now(), '{}', '{}', now(), now()),
  ('51900000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'staff_ops_outsider@example.com', '', now(), '{}', '{}', now(), now()),
  ('51900000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'staff_ops_dual@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('51910000-0000-4000-8000-000000000001', 'Staff Ops Biz A', 'staff-ops-biz-a', 'EUR'),
  ('51910000-0000-4000-8000-000000000002', 'Staff Ops Biz B', 'staff-ops-biz-b', 'EUR');

insert into public.business_settings (business_id, revolut_revtag, delivery_fee, in_app_alerts)
values
  ('51910000-0000-4000-8000-000000000001', '@ops-orig', 200, true),
  ('51910000-0000-4000-8000-000000000002', '', 0, true);

insert into public.business_members (business_id, user_id, role)
values
  ('51910000-0000-4000-8000-000000000001', '51900000-0000-4000-8000-000000000001', 'owner'),
  ('51910000-0000-4000-8000-000000000001', '51900000-0000-4000-8000-000000000002', 'manager'),
  ('51910000-0000-4000-8000-000000000001', '51900000-0000-4000-8000-000000000003', 'staff'),
  -- dual user: manager of Biz A, staff of Biz B
  ('51910000-0000-4000-8000-000000000001', '51900000-0000-4000-8000-000000000005', 'manager'),
  ('51910000-0000-4000-8000-000000000002', '51900000-0000-4000-8000-000000000005', 'staff');

insert into public.product_categories (id, business_id, name, sort_order)
values
  ('51920000-0000-4000-8000-000000000001', '51910000-0000-4000-8000-000000000001', 'Mains', 0),
  ('51920000-0000-4000-8000-000000000002', '51910000-0000-4000-8000-000000000001', 'Drinks', 1),
  ('51920000-0000-4000-8000-000000000003', '51910000-0000-4000-8000-000000000002', 'B Mains', 0);

insert into public.products (id, business_id, category_id, name, description, price, unit_cost, stock, visible, allergens, suggest_add_ons, image_url)
values
  ('51930000-0000-4000-8000-000000000001', '51910000-0000-4000-8000-000000000001', '51920000-0000-4000-8000-000000000001', 'Yassa Chicken', 'Orig desc', 1200, 400, 10, true, array['gluten'], true, null),
  ('51930000-0000-4000-8000-000000000002', '51910000-0000-4000-8000-000000000001', '51920000-0000-4000-8000-000000000002', 'Hidden Juice', 'Secret', 500, 150, 8, false, '{}', false, null);

insert into public.collection_points (id, business_id, name, address, postcode, fee_cents, is_active, sort_order)
values
  ('51940000-0000-4000-8000-000000000001', '51910000-0000-4000-8000-000000000001', 'Point Active', '1 Rue A', '75001', 0, true, 0),
  ('51940000-0000-4000-8000-000000000002', '51910000-0000-4000-8000-000000000001', 'Point Inactive', '2 Rue A', '75002', 100, false, 1);

insert into public.expenses (id, business_id, amount, date, description, tags)
values
  ('51950000-0000-4000-8000-000000000001', '51910000-0000-4000-8000-000000000001', 3500, current_date, 'Seed Flour', array['Ingredients']);

insert into public.guests (id, business_id, name, phone)
values
  ('51960000-0000-4000-8000-000000000001', '51910000-0000-4000-8000-000000000001', 'Nadia Diallo', '+33651900001');

insert into public.orders (id, business_id, order_number, guest_id, service_type, channel, status, paid, requested_date, total_amount)
values
  ('51970000-0000-4000-8000-000000000001', '51910000-0000-4000-8000-000000000001', 1, '51960000-0000-4000-8000-000000000001', 'pickup', 'phone', 'NEW', 'unpaid', current_date, 1200);

insert into public.order_items (order_id, business_id, product_id, product_name, quantity, unit_price, total_price)
values
  ('51970000-0000-4000-8000-000000000001', '51910000-0000-4000-8000-000000000001', '51930000-0000-4000-8000-000000000001', 'Yassa Chicken', 1, 1200, 1200);

insert into storage.objects (id, bucket_id, name, owner)
values
  ('51980000-0000-4000-8000-000000000001', 'product-images', '51910000-0000-4000-8000-000000000001/yassa.webp', '51900000-0000-4000-8000-000000000001'),
  ('51980000-0000-4000-8000-000000000002', 'business-images', '51910000-0000-4000-8000-000000000001/logo.webp', '51900000-0000-4000-8000-000000000001');

-- ----------------------------------------------------------------------------
-- 1. is_business_manager_or_owner helper (9 tests)
-- ----------------------------------------------------------------------------
set local role anon;
select throws_ok(
  $$select public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000001')$$,
  '42501', null, 'anon cannot execute is_business_manager_or_owner'
);

set local role authenticated;
set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000001", "role": "authenticated"}';
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000001'), true, 'owner is manager_or_owner on own business');
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000002'), false, 'owner is not manager_or_owner on other business');

set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000001'), true, 'manager is manager_or_owner on own business');
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000002'), false, 'manager is not manager_or_owner on other business');

set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000003", "role": "authenticated"}';
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000001'), false, 'staff is not manager_or_owner on own business');

set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000004", "role": "authenticated"}';
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000001'), false, 'non-member is not manager_or_owner');

set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000005", "role": "authenticated"}';
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000001'), true, 'dual user is manager_or_owner on Biz A (manager)');
select is(public.is_business_manager_or_owner('51910000-0000-4000-8000-000000000002'), false, 'dual user is not manager_or_owner on Biz B (staff)');

-- ----------------------------------------------------------------------------
-- 2. Staff on Biz A (55 tests)
-- ----------------------------------------------------------------------------
set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000003", "role": "authenticated"}';

-- expenses (4)
select is((select count(*)::int from public.expenses where business_id = '51910000-0000-4000-8000-000000000001'), 0, 'staff cannot select expenses');
select throws_ok(
  $$insert into public.expenses (business_id, amount, date, description) values ('51910000-0000-4000-8000-000000000001', 500, current_date, 'Staff exp')$$,
  '42501', null, 'staff cannot insert expenses'
);
select is(
  public.__staff_ops_rows($$update public.expenses set amount = 1 where id = '51950000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update expenses'
);
select is(
  public.__staff_ops_rows($$delete from public.expenses where id = '51950000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot delete expenses'
);

-- businesses (3)
select is((select count(*)::int from public.businesses where id = '51910000-0000-4000-8000-000000000001'), 1, 'staff can read own business');
select is(
  public.__staff_ops_rows($$update public.businesses set name = 'Hacked' where id = '51910000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update business profile name'
);
select is(
  public.__staff_ops_rows($$update public.businesses set slug = 'hacked-slug' where id = '51910000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update business slug'
);

-- business_settings (4)
select is((select count(*)::int from public.business_settings where business_id = '51910000-0000-4000-8000-000000000001'), 1, 'staff can read own business_settings');
select is(
  public.__staff_ops_rows($$update public.business_settings set delivery_fee = 999 where business_id = '51910000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update ordering settings'
);
select is(
  public.__staff_ops_rows($$update public.business_settings set in_app_alerts = false where business_id = '51910000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update notification settings'
);
select is(
  public.__staff_ops_rows($$update public.business_settings set revolut_revtag = '@evil' where business_id = '51910000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update payment settings'
);

-- collection_points (5)
select is((select count(*)::int from public.collection_points where business_id = '51910000-0000-4000-8000-000000000001'), 2, 'staff can read own business collection_points (active and inactive)');
select throws_ok(
  $$insert into public.collection_points (business_id, name, address, postcode) values ('51910000-0000-4000-8000-000000000001', 'Staff point', '3 Rue A', '75003')$$,
  '42501', null, 'staff cannot insert collection_points'
);
select is(
  public.__staff_ops_rows($$update public.collection_points set name = 'Renamed' where id = '51940000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update collection_points'
);
select is(
  public.__staff_ops_rows($$delete from public.collection_points where id = '51940000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot delete collection_points'
);
select throws_like(
  $$select public.reorder_collection_points('51910000-0000-4000-8000-000000000001', array['51940000-0000-4000-8000-000000000002', '51940000-0000-4000-8000-000000000001']::uuid[])$$,
  'MANAGER_REQUIRED%', 'staff cannot reorder collection_points'
);

-- product_categories (4)
select is((select count(*)::int from public.product_categories where business_id = '51910000-0000-4000-8000-000000000001'), 2, 'staff can read product_categories');
select throws_ok(
  $$insert into public.product_categories (business_id, name) values ('51910000-0000-4000-8000-000000000001', 'Desserts')$$,
  '42501', null, 'staff cannot insert product_categories'
);
select is(
  public.__staff_ops_rows($$update public.product_categories set name = 'Renamed' where id = '51920000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update product_categories'
);
select is(
  public.__staff_ops_rows($$delete from public.product_categories where id = '51920000-0000-4000-8000-000000000002'$$),
  0, 'staff cannot delete product_categories'
);

-- products (15)
select is((select count(*)::int from public.products where business_id = '51910000-0000-4000-8000-000000000001'), 2, 'staff can read all own business products (visible and hidden)');
select throws_ok(
  $$insert into public.products (business_id, category_id, name, price, stock) values ('51910000-0000-4000-8000-000000000001', '51920000-0000-4000-8000-000000000001', 'Staff Item', 900, 5)$$,
  '42501', null, 'staff cannot insert products'
);
select is(
  public.__staff_ops_rows($$update public.products set stock = 15 where id = '51930000-0000-4000-8000-000000000001'$$),
  1, 'staff can update product stock'
);
select is(
  public.__staff_ops_rows($$update public.products set stock = 14, price = price where id = '51930000-0000-4000-8000-000000000001'$$),
  1, 'staff can update stock when non-stock column is written back to its current value'
);
select throws_like(
  $$update public.products set price = 100 where id = '51930000-0000-4000-8000-000000000001'$$,
  'MANAGER_REQUIRED%', 'staff cannot update product price (MANAGER_REQUIRED)'
);
select throws_ok(
  $$update public.products set unit_cost = 10 where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product unit_cost'
);
select throws_ok(
  $$update public.products set name = 'Renamed' where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product name'
);
select throws_ok(
  $$update public.products set description = 'Edited' where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product description'
);
select throws_ok(
  $$update public.products set visible = false where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product visibility'
);
select throws_ok(
  $$update public.products set category_id = '51920000-0000-4000-8000-000000000002' where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product category_id'
);
select throws_ok(
  $$update public.products set image_url = 'https://example.com/x.webp' where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product image_url'
);
select throws_ok(
  $$update public.products set allergens = array['milk'] where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product allergens'
);
select throws_ok(
  $$update public.products set suggest_add_ons = false where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot update product suggest_add_ons'
);
select throws_ok(
  $$update public.products set stock = 20, price = 999 where id = '51930000-0000-4000-8000-000000000001'$$,
  '42501', null, 'staff cannot mix stock with a non-stock product column change'
);
select is(
  public.__staff_ops_rows($$delete from public.products where id = '51930000-0000-4000-8000-000000000002'$$),
  0, 'staff cannot delete products'
);

-- storage buckets product-images and business-images (9)
select is(
  public.can_manage_product_image('51910000-0000-4000-8000-000000000001/yassa.webp'),
  false, 'can_manage_product_image returns false for staff'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'product-images' and name like '51910000-0000-4000-8000-000000000001/%'),
  0, 'staff cannot list product-images objects'
);
select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('51980000-0000-4000-8000-000000000011', 'product-images', '51910000-0000-4000-8000-000000000001/staff.webp')$$,
  '42501', null, 'staff cannot upload to product-images'
);
select is(
  public.__staff_ops_rows($$update storage.objects set metadata = '{"x":1}'::jsonb where id = '51980000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot update product-images object'
);
select is(
  public.__staff_ops_rows($$delete from storage.objects where id = '51980000-0000-4000-8000-000000000001'$$),
  0, 'staff cannot delete product-images object'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'business-images' and name like '51910000-0000-4000-8000-000000000001/%'),
  0, 'staff cannot list business-images objects'
);
select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('51980000-0000-4000-8000-000000000012', 'business-images', '51910000-0000-4000-8000-000000000001/staff-logo.webp')$$,
  '42501', null, 'staff cannot upload to business-images'
);
select is(
  public.__staff_ops_rows($$update storage.objects set metadata = '{"x":1}'::jsonb where id = '51980000-0000-4000-8000-000000000002'$$),
  0, 'staff cannot update business-images object'
);
select is(
  public.__staff_ops_rows($$delete from storage.objects where id = '51980000-0000-4000-8000-000000000002'$$),
  0, 'staff cannot delete business-images object'
);

-- ops still allowed for staff (13)
select is((select count(*)::int from public.guests where business_id = '51910000-0000-4000-8000-000000000001'), 1, 'staff can read guests');
select lives_ok(
  $$insert into public.guests (business_id, name, phone) values ('51910000-0000-4000-8000-000000000001', 'Kofi Mensah', '+33651900002')$$,
  'staff can insert guests'
);
select is(
  public.__staff_ops_rows($$update public.guests set notes = 'No onions' where id = '51960000-0000-4000-8000-000000000001'$$),
  1, 'staff can update guests'
);
select is((select count(*)::int from public.orders where business_id = '51910000-0000-4000-8000-000000000001'), 1, 'staff can read orders');
select lives_ok(
  $$select public.place_order(
    p_business_id := '51910000-0000-4000-8000-000000000001',
    p_guest_name := 'Nadia Diallo',
    p_guest_phone := '+33651900001',
    p_service_type := 'pickup',
    p_channel := 'phone',
    p_requested_date := current_date,
    p_items := '[{"product_id": "51930000-0000-4000-8000-000000000001", "quantity": 1}]'::jsonb
  )$$,
  'staff can place manual order (decrements product stock)'
);
select lives_ok(
  $$select public.transition_order_status('51910000-0000-4000-8000-000000000001', '51970000-0000-4000-8000-000000000001', 'NEW', 'CONFIRMED', 'Accepted by staff')$$,
  'staff can transition order status'
);
select lives_ok(
  $$select public.replace_order_items('51910000-0000-4000-8000-000000000001', '51970000-0000-4000-8000-000000000001', '[{"product_id": "51930000-0000-4000-8000-000000000001", "quantity": 2}]'::jsonb)$$,
  'staff can replace order items (adjusts stock delta)'
);
select lives_ok(
  $$select public.record_order_payment('51910000-0000-4000-8000-000000000001', '51970000-0000-4000-8000-000000000001', 'cash', false)$$,
  'staff can record order payment'
);
select throws_ok(
  $$select public.record_order_refund('51910000-0000-4000-8000-000000000001', '51970000-0000-4000-8000-000000000001', 'nope')$$,
  '42501', null, 'staff still cannot refund orders (owner-only)'
);
select lives_ok(
  $$select public.mark_order_unpaid('51910000-0000-4000-8000-000000000001', '51970000-0000-4000-8000-000000000001')$$,
  'staff can mark order unpaid'
);
select lives_ok(
  $$select public.cancel_order('51910000-0000-4000-8000-000000000001', '51970000-0000-4000-8000-000000000001', 'Customer cancelled')$$,
  'staff can cancel order (restores product stock)'
);
select lives_ok(
  $$select * from public.update_my_profile('51910000-0000-4000-8000-000000000001', true, 'Sam Staff', false, null)$$,
  'staff can update own display_name via update_my_profile'
);
select lives_ok(
  $$select * from public.update_my_onboarding('51910000-0000-4000-8000-000000000001', 'fr', 'completed')$$,
  'staff can update own onboarding preferences'
);

-- ----------------------------------------------------------------------------
-- 3. Dual-role member: manager of Biz A, staff of Biz B (1 test)
-- ----------------------------------------------------------------------------
set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000005", "role": "authenticated"}';
select throws_like(
  $$update public.products set business_id = '51910000-0000-4000-8000-000000000002', category_id = '51920000-0000-4000-8000-000000000003' where id = '51930000-0000-4000-8000-000000000001'$$,
  'MANAGER_REQUIRED%', 'manager of Biz A who is staff of Biz B cannot move a product into Biz B'
);

-- ----------------------------------------------------------------------------
-- 4. Manager on Biz A keeps non-owner rights (21 tests)
-- ----------------------------------------------------------------------------
set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000002", "role": "authenticated"}';

-- expenses (4)
select is((select count(*)::int from public.expenses where business_id = '51910000-0000-4000-8000-000000000001'), 1, 'manager can read expenses');
select lives_ok(
  $$insert into public.expenses (id, business_id, amount, date, description) values ('51950000-0000-4000-8000-000000000002', '51910000-0000-4000-8000-000000000001', 1200, current_date, 'Mgr oil')$$,
  'manager can insert expenses'
);
select is(
  public.__staff_ops_rows($$update public.expenses set amount = 1250 where id = '51950000-0000-4000-8000-000000000002'$$),
  1, 'manager can update expenses'
);
select is(
  public.__staff_ops_rows($$delete from public.expenses where id = '51950000-0000-4000-8000-000000000002'$$),
  0, 'manager still cannot hard-delete expenses (owner-only)'
);

-- businesses (2)
select is(
  public.__staff_ops_rows($$update public.businesses set name = 'Managed Biz A' where id = '51910000-0000-4000-8000-000000000001'$$),
  1, 'manager can update business profile name'
);
select throws_like(
  $$update public.businesses set slug = 'mgr-slug' where id = '51910000-0000-4000-8000-000000000001'$$,
  'OWNER_REQUIRED%', 'manager still cannot update business slug (owner-only)'
);

-- business_settings (2)
select is(
  public.__staff_ops_rows($$update public.business_settings set delivery_fee = 250 where business_id = '51910000-0000-4000-8000-000000000001'$$),
  1, 'manager can update non-payment settings'
);
select throws_like(
  $$update public.business_settings set revolut_revtag = '@mgr' where business_id = '51910000-0000-4000-8000-000000000001'$$,
  'OWNER_REQUIRED%', 'manager still cannot update payment settings (owner-only)'
);

-- collection_points (4)
select lives_ok(
  $$insert into public.collection_points (id, business_id, name, address, postcode, sort_order) values ('51940000-0000-4000-8000-000000000003', '51910000-0000-4000-8000-000000000001', 'Mgr Point', '3 Rue A', '75003', 2)$$,
  'manager can insert collection_points'
);
select is(
  public.__staff_ops_rows($$update public.collection_points set fee_cents = 50 where id = '51940000-0000-4000-8000-000000000003'$$),
  1, 'manager can update collection_points'
);
select lives_ok(
  $$select public.reorder_collection_points('51910000-0000-4000-8000-000000000001', array['51940000-0000-4000-8000-000000000003', '51940000-0000-4000-8000-000000000001', '51940000-0000-4000-8000-000000000002']::uuid[])$$,
  'manager can reorder collection_points'
);
select is(
  public.__staff_ops_rows($$delete from public.collection_points where id = '51940000-0000-4000-8000-000000000003'$$),
  1, 'manager can delete collection_points'
);

-- product_categories (3)
select lives_ok(
  $$insert into public.product_categories (id, business_id, name) values ('51920000-0000-4000-8000-000000000009', '51910000-0000-4000-8000-000000000001', 'Desserts')$$,
  'manager can insert product_categories'
);
select is(
  public.__staff_ops_rows($$update public.product_categories set name = 'Sweets' where id = '51920000-0000-4000-8000-000000000009'$$),
  1, 'manager can update product_categories'
);
select is(
  public.__staff_ops_rows($$delete from public.product_categories where id = '51920000-0000-4000-8000-000000000009'$$),
  1, 'manager can delete empty product_categories'
);

-- products (3)
select lives_ok(
  $$insert into public.products (id, business_id, category_id, name, price, stock) values ('51930000-0000-4000-8000-000000000009', '51910000-0000-4000-8000-000000000001', '51920000-0000-4000-8000-000000000001', 'Mgr Dish', 1500, 4)$$,
  'manager can insert products'
);
select is(
  public.__staff_ops_rows($$update public.products set price = 1350, stock = 12 where id = '51930000-0000-4000-8000-000000000001'$$),
  1, 'manager can update product price and stock'
);
select is(
  public.__staff_ops_rows($$delete from public.products where id = '51930000-0000-4000-8000-000000000009'$$),
  0, 'manager still cannot hard-delete products (owner-only)'
);

-- storage (3)
select is(
  public.can_manage_product_image('51910000-0000-4000-8000-000000000001/yassa.webp'),
  true, 'can_manage_product_image returns true for manager'
);
select lives_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('51980000-0000-4000-8000-000000000021', 'product-images', '51910000-0000-4000-8000-000000000001/mgr.webp')$$,
  'manager can upload to product-images'
);
select lives_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('51980000-0000-4000-8000-000000000022', 'business-images', '51910000-0000-4000-8000-000000000001/mgr-banner.webp')$$,
  'manager can upload to business-images'
);

-- ----------------------------------------------------------------------------
-- 5. Owner on Biz A keeps full rights including owner-only (10 tests)
-- ----------------------------------------------------------------------------
set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is((select count(*)::int from public.expenses where business_id = '51910000-0000-4000-8000-000000000001'), 2, 'owner can read all expenses');
select lives_ok(
  $$insert into public.expenses (id, business_id, amount, date, description) values ('51950000-0000-4000-8000-000000000003', '51910000-0000-4000-8000-000000000001', 900, current_date, 'Owner exp')$$,
  'owner can insert expenses'
);
select is(
  public.__staff_ops_rows($$delete from public.expenses where id = '51950000-0000-4000-8000-000000000003'$$),
  1, 'owner can hard-delete expenses'
);
select lives_ok(
  $$update public.businesses set slug = 'staff-ops-owner-slug' where id = '51910000-0000-4000-8000-000000000001'$$,
  'owner can update business slug'
);
select lives_ok(
  $$update public.business_settings set revolut_revtag = '@owner-tag' where business_id = '51910000-0000-4000-8000-000000000001'$$,
  'owner can update payment settings'
);
select is(
  public.__staff_ops_rows($$update public.products set price = 1400 where id = '51930000-0000-4000-8000-000000000001'$$),
  1, 'owner can update product price'
);
select is(
  public.__staff_ops_rows($$delete from public.products where id = '51930000-0000-4000-8000-000000000009'$$),
  1, 'owner can hard-delete products'
);
select is(
  public.__staff_ops_rows($$update public.collection_points set name = 'Owner Point' where id = '51940000-0000-4000-8000-000000000001'$$),
  1, 'owner can update collection_points'
);
select is(
  public.__staff_ops_rows($$update public.product_categories set name = 'Owner Mains' where id = '51920000-0000-4000-8000-000000000001'$$),
  1, 'owner can update product_categories'
);
select is(
  public.can_manage_product_image('51910000-0000-4000-8000-000000000001/yassa.webp'),
  true, 'can_manage_product_image returns true for owner'
);

-- ----------------------------------------------------------------------------
-- 6. Authenticated non-member denied all (14 tests)
-- ----------------------------------------------------------------------------
set local "request.jwt.claims" = '{"sub": "51900000-0000-4000-8000-000000000004", "role": "authenticated"}';

select is((select count(*)::int from public.expenses where business_id = '51910000-0000-4000-8000-000000000001'), 0, 'non-member cannot select expenses');
select throws_ok(
  $$insert into public.expenses (business_id, amount, date, description) values ('51910000-0000-4000-8000-000000000001', 100, current_date, 'Evil')$$,
  '42501', null, 'non-member cannot insert expenses'
);
select is((select count(*)::int from public.products where business_id = '51910000-0000-4000-8000-000000000001'), 0, 'non-member cannot select products');
select throws_ok(
  $$insert into public.products (business_id, category_id, name, price, stock) values ('51910000-0000-4000-8000-000000000001', '51920000-0000-4000-8000-000000000001', 'Evil', 100, 1)$$,
  '42501', null, 'non-member cannot insert products'
);
select is(
  public.__staff_ops_rows($$update public.products set stock = 0 where id = '51930000-0000-4000-8000-000000000001'$$),
  0, 'non-member cannot update product stock'
);
select throws_ok(
  $$insert into public.product_categories (business_id, name) values ('51910000-0000-4000-8000-000000000001', 'Evil')$$,
  '42501', null, 'non-member cannot insert product_categories'
);
select is(
  public.__staff_ops_rows($$update public.product_categories set name = 'Evil' where id = '51920000-0000-4000-8000-000000000001'$$),
  0, 'non-member cannot update product_categories'
);
select throws_ok(
  $$insert into public.collection_points (business_id, name, address, postcode) values ('51910000-0000-4000-8000-000000000001', 'Evil', '1 Rue X', '75001')$$,
  '42501', null, 'non-member cannot insert collection_points'
);
select is(
  public.__staff_ops_rows($$update public.collection_points set name = 'Evil' where id = '51940000-0000-4000-8000-000000000001'$$),
  0, 'non-member cannot update collection_points'
);
select throws_like(
  $$select public.reorder_collection_points('51910000-0000-4000-8000-000000000001', array['51940000-0000-4000-8000-000000000001']::uuid[])$$,
  'MANAGER_REQUIRED%', 'non-member cannot reorder collection_points'
);
select is((select count(*)::int from public.business_settings where business_id = '51910000-0000-4000-8000-000000000001'), 0, 'non-member cannot select business_settings');
select is(
  public.__staff_ops_rows($$update public.business_settings set delivery_fee = 0 where business_id = '51910000-0000-4000-8000-000000000001'$$),
  0, 'non-member cannot update business_settings'
);
select is(
  public.__staff_ops_rows($$update public.businesses set name = 'Evil' where id = '51910000-0000-4000-8000-000000000001'$$),
  0, 'non-member cannot update businesses'
);
select is(
  public.can_manage_product_image('51910000-0000-4000-8000-000000000001/yassa.webp'),
  false, 'can_manage_product_image returns false for non-member'
);

-- ----------------------------------------------------------------------------
-- 7. Exempt callers (service_role & direct connection) + integrity check (3 tests)
-- ----------------------------------------------------------------------------
set local role service_role;
set local "request.jwt.claims" = '{"role": "service_role"}';
select lives_ok(
  $$update public.products set price = 1450 where id = '51930000-0000-4000-8000-000000000001'$$,
  'service_role can update product price'
);

reset role;
select lives_ok(
  $$update public.products set price = 1500 where id = '51930000-0000-4000-8000-000000000001'$$,
  'direct database connection can update product price'
);
select is(
  (select amount from public.expenses where id = '51950000-0000-4000-8000-000000000001'),
  3500, 'seeded expense row remained untouched after staff write attempts'
);

select * from finish();

rollback;
