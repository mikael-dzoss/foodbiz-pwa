-- ============================================================================
-- Test Suite: business_registration_number.test.sql (#97)
-- Description: Public readability, member-only updates, and length validation
--              for businesses.registration_number.
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(7);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a9700000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'member97@example.com', '', now(), '{}', '{}', now(), now()),
  ('b9700000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'outsider97@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency, registration_number)
values (
  '97000000-0000-4000-8000-000000000001',
  'Registration Test Shop',
  'registration-test-shop',
  'EUR',
  'Initial registration'
);

insert into public.business_members (business_id, user_id, role)
values (
  '97000000-0000-4000-8000-000000000001',
  'a9700000-0000-4000-8000-000000000001',
  'manager'
);

select has_column(
  'public',
  'businesses',
  'registration_number',
  'businesses.registration_number exists'
);

set local role anon;
set local "request.jwt.claims" = '{"role": "anon"}';

select is(
  (select registration_number from public.businesses where id = '97000000-0000-4000-8000-000000000001'),
  'Initial registration',
  'anon can read the public registration number'
);

select throws_ok(
  $$update public.businesses
       set registration_number = 'Anon update'
     where id = '97000000-0000-4000-8000-000000000001'$$,
  '42501',
  null,
  'anon cannot update the registration number'
);

set local role authenticated;
set local "request.jwt.claims" = '{"sub": "a9700000-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok(
  $$update public.businesses
       set registration_number = 'Member registration'
     where id = '97000000-0000-4000-8000-000000000001'$$,
  'an authenticated business member can update the registration number'
);

set local "request.jwt.claims" = '{"sub": "b9700000-0000-4000-8000-000000000002", "role": "authenticated"}';

update public.businesses
   set registration_number = 'Outsider registration'
 where id = '97000000-0000-4000-8000-000000000001';

select is(
  (select registration_number from public.businesses where id = '97000000-0000-4000-8000-000000000001'),
  'Member registration',
  'a non-member cannot update another business registration number'
);

reset role;

select throws_ok(
  $$update public.businesses
       set registration_number = repeat('x', 101)
     where id = '97000000-0000-4000-8000-000000000001'$$,
  '23514',
  null,
  'registration numbers longer than 100 trimmed characters are rejected'
);

select lives_ok(
  $$update public.businesses
       set registration_number = null
     where id = '97000000-0000-4000-8000-000000000001'$$,
  'null registration numbers are accepted'
);

select * from finish();
rollback;
