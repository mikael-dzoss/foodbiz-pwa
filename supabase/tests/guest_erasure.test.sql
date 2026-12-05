-- ============================================================================
-- Test Suite: guest_erasure.test.sql
-- Description: Owner-only GDPR erasure RPC public.erase_guest_contact_details,
--              privilege boundaries, active-order refusal, constraint-safe
--              scrubbing of guest and order contact fields, accounting record
--              preservation, and idempotency (#314).
-- Deliberately does NOT re-grant table privileges (the migrations' privileges are under test).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(38);

-- ----------------------------------------------------------------------------
-- Seed (as the migration / table owner)
-- ----------------------------------------------------------------------------
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('c1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'erasure-owner-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('c2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'erasure-manager-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('c3000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'erasure-staff-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('c4000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'erasure-owner-b@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('d1000000-0000-4000-8000-000000000001', 'Erasure Biz A', 'erasure-biz-a', 'EUR'),
  ('d2000000-0000-4000-8000-000000000002', 'Erasure Biz B', 'erasure-biz-b', 'EUR');

insert into public.business_members (business_id, user_id, role)
values
  ('d1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'owner'),
  ('d1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000002', 'manager'),
  ('d1000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000003', 'staff'),
  ('d2000000-0000-4000-8000-000000000002', 'c4000000-0000-4000-8000-000000000004', 'owner');

insert into public.product_categories (id, business_id, name)
values ('e1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Meals');

insert into public.products (id, business_id, category_id, name, price, stock)
values ('e2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'Ndole', 1500, 10);

insert into public.guests (id, business_id, name, phone, email, address, notes, created_at)
values
  ('91000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Alice Martin', '+33611111111', 'alice@example.com', '12 Rue de Paris', 'No peanuts', '2022-05-01T10:00:00Z'),
  ('91000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000001', 'Bob Bystander', '+33622222222', 'bob@example.com', '8 Avenue Victor Hugo', 'Regular', '2025-01-01T10:00:00Z'),
  ('91000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000001', 'No Orders Guest', '+33633333333', 'none@example.com', '1 Rue Neuve', 'Walk-in', '2022-01-01T10:00:00Z'),
  ('91000000-0000-4000-8000-000000000004', 'd1000000-0000-4000-8000-000000000001', 'Active New', '+33644444441', null, null, null, '2022-01-01T10:00:00Z'),
  ('91000000-0000-4000-8000-000000000005', 'd1000000-0000-4000-8000-000000000001', 'Active Confirmed', '+33644444442', null, null, null, '2022-01-01T10:00:00Z'),
  ('91000000-0000-4000-8000-000000000006', 'd1000000-0000-4000-8000-000000000001', 'Active Preparing', '+33644444443', null, null, null, '2022-01-01T10:00:00Z'),
  ('91000000-0000-4000-8000-000000000007', 'd1000000-0000-4000-8000-000000000001', 'Active Ready', '+33644444444', null, null, null, '2022-01-01T10:00:00Z'),
  ('92000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000002', 'Claire Other Biz', '+33655555555', 'claire@example.com', '5 Rue Lyon', 'Biz B note', '2022-01-01T10:00:00Z');

-- Pre-erased guest to assert exact idempotent timestamp without relying on clock change inside a tx
insert into public.guests (id, business_id, name, phone, email, address, notes, erased_at, created_at)
values
  ('91000000-0000-4000-8000-000000000008', 'd1000000-0000-4000-8000-000000000001', '***', null, null, null, null, '2025-03-10T09:30:00Z', '2021-01-01T10:00:00Z');

-- Alice's terminal orders: standard delivery (paid completed), pickup (cancelled), collection_point (paid completed)
insert into public.orders (
  id, business_id, order_number, guest_id, submitted_name,
  service_type, delivery_method, channel, status, paid, payment_method, paid_at,
  requested_date, total_amount, notes, delivery_address, delivery_postcode,
  collection_point_name, collection_point_address, collection_point_fee_cents
)
values
  (
    'a1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 1,
    '91000000-0000-4000-8000-000000000001', 'Ali M.',
    'delivery', 'standard', 'storefront', 'COMPLETED', 'paid', 'revolut', '2022-06-01T12:00:00Z',
    '2022-06-01', 3500, 'Ring twice, gate 1234', '12 Rue de Paris, Apt 4', '75011',
    null, null, 0
  ),
  (
    'a1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000001', 2,
    '91000000-0000-4000-8000-000000000001', 'Alice Dupont',
    'pickup', null, 'phone', 'CANCELLED', 'unpaid', null, null,
    '2022-07-01', 1500, 'Call on arrival', null, null,
    null, null, 0
  ),
  (
    'a1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000001', 3,
    '91000000-0000-4000-8000-000000000001', 'A. Martin',
    'delivery', 'collection_point', 'storefront', 'COMPLETED', 'paid', 'cash', '2022-08-01T15:00:00Z',
    '2022-08-01', 1700, 'Extra chili', null, null,
    'Gare RER B', 'Place de la Gare, 93210', 200
  ),
  -- Bob's untouched order
  (
    'a1000000-0000-4000-8000-000000000004', 'd1000000-0000-4000-8000-000000000001', 4,
    '91000000-0000-4000-8000-000000000002', 'Bobby',
    'delivery', 'standard', 'storefront', 'COMPLETED', 'paid', 'cash', '2025-02-01T12:00:00Z',
    '2025-02-01', 2000, 'Bob note', '8 Avenue Victor Hugo', '75016',
    null, null, 0
  ),
  -- Active orders (one per active status)
  (
    'a1000000-0000-4000-8000-000000000005', 'd1000000-0000-4000-8000-000000000001', 5,
    '91000000-0000-4000-8000-000000000004', null,
    'pickup', null, 'storefront', 'NEW', 'unpaid', null, null,
    current_date, 1500, 'Active new note', null, null,
    null, null, 0
  ),
  (
    'a1000000-0000-4000-8000-000000000006', 'd1000000-0000-4000-8000-000000000001', 6,
    '91000000-0000-4000-8000-000000000005', null,
    'pickup', null, 'storefront', 'CONFIRMED', 'unpaid', null, null,
    current_date, 1500, null, null, null,
    null, null, 0
  ),
  (
    'a1000000-0000-4000-8000-000000000007', 'd1000000-0000-4000-8000-000000000001', 7,
    '91000000-0000-4000-8000-000000000006', null,
    'pickup', null, 'storefront', 'PREPARING', 'unpaid', null, null,
    current_date, 1500, null, null, null,
    null, null, 0
  ),
  (
    'a1000000-0000-4000-8000-000000000008', 'd1000000-0000-4000-8000-000000000001', 8,
    '91000000-0000-4000-8000-000000000007', null,
    'pickup', null, 'storefront', 'READY', 'unpaid', null, null,
    current_date, 1500, null, null, null,
    null, null, 0
  );

-- Pre-erased guest's historical order with fixed updated_at to verify no-op does not touch it
insert into public.orders (
  id, business_id, order_number, guest_id, submitted_name,
  service_type, delivery_method, channel, status, paid, payment_method, paid_at,
  requested_date, total_amount, notes, delivery_address, delivery_postcode,
  updated_at
)
values (
  'a1000000-0000-4000-8000-000000000009', 'd1000000-0000-4000-8000-000000000001', 9,
  '91000000-0000-4000-8000-000000000008', null,
  'pickup', null, 'storefront', 'COMPLETED', 'paid', 'cash', '2021-02-01T12:00:00Z',
  '2021-02-01', 1500, null, null, null,
  '2025-03-10T09:30:00Z'
);

insert into public.order_items (order_id, business_id, product_id, product_name, quantity, unit_price, total_price)
values
  ('a1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 'Ndole', 2, 1500, 3000);

-- ----------------------------------------------------------------------------
-- 1. Column default & privilege checks (1-6)
-- ----------------------------------------------------------------------------
select is(
  (select erased_at from public.guests where id = '91000000-0000-4000-8000-000000000001'),
  null,
  'new guests start with erased_at = null'
);

select ok(
  has_function_privilege('authenticated', 'public.erase_guest_contact_details(uuid,uuid)', 'EXECUTE'),
  'authenticated can execute erase_guest_contact_details'
);

select ok(
  not has_function_privilege('anon', 'public.erase_guest_contact_details(uuid,uuid)', 'EXECUTE'),
  'anon cannot execute erase_guest_contact_details'
);

select ok(
  not has_function_privilege('service_role', 'public.erase_guest_contact_details(uuid,uuid)', 'EXECUTE'),
  'service_role is not granted execute on erase_guest_contact_details'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.erase_guest_contact_details(uuid,uuid)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'PUBLIC is not granted execute on erase_guest_contact_details'
);

select ok(
  not has_table_privilege('authenticated', 'public.orders', 'UPDATE'),
  'authenticated still has no direct UPDATE privilege on orders (027 preserved)'
);

-- ----------------------------------------------------------------------------
-- 2. Anon and unauthenticated callers refused (7-8)
-- ----------------------------------------------------------------------------
set local role anon;
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001')$$,
  '42501', null,
  'anon call to erase_guest_contact_details is refused with 42501'
);

set local role authenticated;
set local "request.jwt.claims" = '{"role": "authenticated"}';

select throws_ok(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001')$$,
  '42501', null,
  'authenticated caller without sub claim is refused with 42501'
);

-- ----------------------------------------------------------------------------
-- 3. Non-owner members (manager, staff) and other business owner refused (9-15)
-- ----------------------------------------------------------------------------
set local "request.jwt.claims" = '{"sub": "c2000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001')$$,
  '42501', null,
  'manager receives 42501 when attempting erasure'
);

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001')$$,
  'OWNER_REQUIRED%',
  'manager refusal carries OWNER_REQUIRED prefix'
);

set local "request.jwt.claims" = '{"sub": "c3000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select throws_ok(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001')$$,
  '42501', null,
  'staff receives 42501 when attempting erasure'
);

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001')$$,
  'OWNER_REQUIRED%',
  'staff refusal carries OWNER_REQUIRED prefix'
);

-- Owner of business B targeting business A
set local "request.jwt.claims" = '{"sub": "c4000000-0000-4000-8000-000000000004", "role": "authenticated"}';

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001')$$,
  'OWNER_REQUIRED%',
  'owner of another business cannot call erasure for business A'
);

-- Owner of business A targeting a guest belonging to business B
set local "request.jwt.claims" = '{"sub": "c1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001')$$,
  'P0002', null,
  'owner cannot erase another business''s guest via own business_id'
);

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000099')$$,
  'GUEST_NOT_FOUND%',
  'unknown guest id raises GUEST_NOT_FOUND'
);

-- ----------------------------------------------------------------------------
-- 4. Active orders refused for all four non-terminal statuses (16-20)
-- ----------------------------------------------------------------------------
select throws_ok(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000004')$$,
  'P0007', null,
  'erasure is refused when guest has a NEW order (SQLSTATE P0007)'
);

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-000000000004')$$,
  'OWNER_REQUIRED%',
  'wrong business id is checked before guest lookup'
);

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000005')$$,
  'GUEST_HAS_ACTIVE_ORDERS%',
  'erasure is refused when guest has a CONFIRMED order'
);

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000006')$$,
  'GUEST_HAS_ACTIVE_ORDERS%',
  'erasure is refused when guest has a PREPARING order'
);

select throws_like(
  $$select public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000007')$$,
  'GUEST_HAS_ACTIVE_ORDERS%',
  'erasure is refused when guest has a READY order'
);

-- ----------------------------------------------------------------------------
-- 5. Active-order guest remains completely untouched (21)
-- ----------------------------------------------------------------------------
select is(
  (select row(name, phone, erased_at)::text from public.guests where id = '91000000-0000-4000-8000-000000000004'),
  row('Active New'::text, '+33644444441'::text, null::timestamptz)::text,
  'refused erasure leaves active guest untouched'
);

-- ----------------------------------------------------------------------------
-- 6. Owner succeeds on Alice (COMPLETED + CANCELLED orders across all modes) (22-33)
-- ----------------------------------------------------------------------------
select isnt(
  public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001'),
  null,
  'owner erasure returns a non-null erased_at timestamp'
);

select is(
  (select name from public.guests where id = '91000000-0000-4000-8000-000000000001'),
  '***',
  'guest name is scrubbed to language-neutral *** placeholder'
);

select ok(
  (select phone is null and email is null and address is null and notes is null and erased_at is not null
     from public.guests where id = '91000000-0000-4000-8000-000000000001'),
  'guest phone, email, address and notes are nulled and erased_at is populated'
);

select is(
  (select created_at from public.guests where id = '91000000-0000-4000-8000-000000000001'),
  '2022-05-01T10:00:00Z'::timestamptz,
  'guest created_at is preserved'
);

select is(
  (select count(*)::int from public.orders where guest_id = '91000000-0000-4000-8000-000000000001'),
  3,
  'all order rows for the erased guest remain in place'
);

select ok(
  (select submitted_name is null and notes is null and delivery_address = '***' and delivery_postcode is null
     from public.orders where id = 'a1000000-0000-4000-8000-000000000001'),
  'standard delivery order scrubs submitted_name, notes, delivery_postcode to null and delivery_address to ***'
);

select ok(
  (select total_amount = 3500 and status = 'COMPLETED' and paid = 'paid' and payment_method = 'revolut'
      and paid_at = '2022-06-01T12:00:00Z'::timestamptz
     from public.orders where id = 'a1000000-0000-4000-8000-000000000001'),
  'standard delivery order total, status and payment fields stay untouched'
);

select is(
  (select row(product_name, quantity, unit_price, total_price)::text
     from public.order_items where order_id = 'a1000000-0000-4000-8000-000000000001'),
  row('Ndole'::text, 2, 1500, 3000)::text,
  'order_items stay untouched after guest erasure'
);

select ok(
  (select submitted_name is null and notes is null and delivery_address is null and delivery_postcode is null and total_amount = 1500 and status = 'CANCELLED'
     from public.orders where id = 'a1000000-0000-4000-8000-000000000002'),
  'cancelled pickup order keeps null delivery_address, clears notes/submitted_name, preserves total and status'
);

select ok(
  (select submitted_name is null and notes is null and delivery_address is null
      and collection_point_name = 'Gare RER B'
      and collection_point_address = 'Place de la Gare, 93210'
      and collection_point_fee_cents = 200
      and total_amount = 1700
     from public.orders where id = 'a1000000-0000-4000-8000-000000000003'),
  'collection point order preserves business collection-point snapshot and clears guest notes/submitted_name'
);

select ok(
  (select g.name = 'Bob Bystander' and g.phone = '+33622222222' and g.erased_at is null
      and o.submitted_name = 'Bobby' and o.notes = 'Bob note'
      and o.delivery_address = '8 Avenue Victor Hugo' and o.delivery_postcode = '75016'
     from public.guests g
     join public.orders o on o.guest_id = g.id
    where g.id = '91000000-0000-4000-8000-000000000002'),
  'other guests and orders in the same business are untouched'
);

select isnt(
  public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000003'),
  null,
  'owner can erase a second guest (with no orders and null phone without unique conflict)'
);

-- ----------------------------------------------------------------------------
-- 7. Idempotent second call returns existing erased_at and is a no-op (34-36)
-- ----------------------------------------------------------------------------
select is(
  public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001'),
  (select erased_at from public.guests where id = '91000000-0000-4000-8000-000000000001'),
  'calling erase_guest_contact_details a second time returns the existing erased_at'
);

select is(
  public.erase_guest_contact_details('d1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000008'),
  '2025-03-10T09:30:00Z'::timestamptz,
  'calling erase_guest_contact_details on a previously erased guest preserves the historical erased_at'
);

select is(
  (select updated_at from public.orders where id = 'a1000000-0000-4000-8000-000000000009'),
  '2025-03-10T09:30:00Z'::timestamptz,
  'idempotent re-call does not update historical orders'
);

-- ----------------------------------------------------------------------------
-- 8. Business B's guest remained untouched after cross-tenant attempts (37-38)
-- ----------------------------------------------------------------------------
reset role;

select is(
  (select name from public.guests where id = '92000000-0000-4000-8000-000000000001'),
  'Claire Other Biz',
  'other business''s guest name stays untouched after cross-tenant attempt'
);

select is(
  (select erased_at from public.guests where id = '92000000-0000-4000-8000-000000000001'),
  null,
  'other business''s guest erased_at stays null after cross-tenant attempt'
);

select * from finish();

rollback;
