-- ============================================================================
-- Test Suite: manager_onboarding.test.sql
-- Description: Per-manager onboarding defaults, RPC scoping, input validation,
--              and protection against manager privilege escalation (#361).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(23);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('f1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'onboarding-manager@example.com', '', now(), '{}', '{}', now(), now()),
  ('f2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'onboarding-staff@example.com', '', now(), '{}', '{}', now(), now()),
  ('f3000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'onboarding-other@example.com', '', now(), '{}', '{}', now(), now()),
  ('f4000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'onboarding-owner@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('f0000000-0000-4000-8000-000000000001', 'Onboarding A', 'onboarding-a', 'EUR'),
  ('f0000000-0000-4000-8000-000000000002', 'Onboarding B', 'onboarding-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('e1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'manager'),
  ('e2000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000002', 'staff'),
  ('e3000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000002', 'f3000000-0000-4000-8000-000000000003', 'owner'),
  ('e4000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000004', 'owner');

select is(
  (select preferred_locale from public.business_members where id = 'e1000000-0000-4000-8000-000000000001'),
  null,
  'new memberships start without a preferred locale'
);

select is(
  (select tour_status from public.business_members where id = 'e1000000-0000-4000-8000-000000000001'),
  'pending',
  'new memberships start with the tour pending'
);

select ok(
  has_table_privilege('authenticated', 'public.business_members', 'SELECT'),
  'authenticated retains SELECT privilege on business_members'
);

select ok(
  not has_column_privilege('authenticated', 'public.business_members', 'role', 'UPDATE'),
  'authenticated has no direct UPDATE privilege on business_members.role'
);

set local role authenticated;
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select ok(
  has_function_privilege('authenticated', 'public.update_my_onboarding(uuid,text,text)', 'EXECUTE'),
  'authenticated can execute the onboarding RPC'
);

select is(
  (
    select preferred_locale
    from public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', 'fr', null)
  ),
  'fr',
  'a member can save their own preferred locale through the RPC'
);

select is(
  (
    select tour_status
    from public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', null, 'completed')
  ),
  'completed',
  'a member can save their own tour status through the RPC'
);

select is(
  (select tour_status from public.business_members where user_id = auth.uid()),
  'completed',
  'the authenticated member can read their updated row'
);

select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002', 'manager')$$,
  '42501',
  'OWNER_REQUIRED',
  'the role RPC refuses a manager'
);

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000002', 'fr', 'completed')$$,
  'P0002',
  'BUSINESS_MEMBERSHIP_NOT_FOUND',
  'the RPC refuses a business where the caller is not a member'
);

select is(
  (select tour_status from public.business_members where user_id = 'f3000000-0000-4000-8000-000000000003'),
  null,
  'the other business membership remains hidden from the caller'
);

select throws_ok(
  $$update public.business_members set preferred_locale = 'fr' where user_id = 'f2000000-0000-4000-8000-000000000002'$$,
  '42501',
  null,
  'a manager cannot directly update another member onboarding row'
);

select throws_ok(
  $$update public.business_members set role = 'owner' where user_id = auth.uid()$$,
  '42501',
  null,
  'a manager cannot escalate their own role'
);

select throws_ok(
  $$update public.business_members set user_id = 'f2000000-0000-4000-8000-000000000002' where user_id = auth.uid()$$,
  '42501',
  null,
  'a manager cannot change their membership user_id'
);

select throws_ok(
  $$update public.business_members set business_id = 'f0000000-0000-4000-8000-000000000002' where user_id = auth.uid()$$,
  '42501',
  null,
  'a manager cannot change their membership business_id'
);

set local "request.jwt.claims" = '{"sub": "f4000000-0000-4000-8000-000000000004", "role": "authenticated"}';

select is(
  (
    select role
    from public.update_business_member_role(
      'f0000000-0000-4000-8000-000000000001',
      'e2000000-0000-4000-8000-000000000002',
      'manager'
    )
  ),
  'manager',
  'an owner can manage roles through the narrow role RPC'
);

set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', 'de', null)$$,
  '22023',
  'INVALID_PREFERRED_LOCALE',
  'invalid preferred locales are rejected'
);

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', null, 'skipped')$$,
  '22023',
  'INVALID_TOUR_STATUS',
  'invalid tour statuses are rejected'
);

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001')$$,
  '22023',
  'ONBOARDING_UPDATE_REQUIRED',
  'an empty onboarding update is rejected'
);

set local role anon;
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select count(*) from public.business_members$$,
  '42501',
  null,
  'anon cannot read business_members'
);

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', 'en', null)$$,
  '42501',
  null,
  'anon cannot execute update_my_onboarding'
);

select ok(
  not has_table_privilege('anon', 'public.business_members', 'SELECT'),
  'anon has zero SELECT privilege on business_members'
);

select ok(
  not has_function_privilege('anon', 'public.update_my_onboarding(uuid,text,text)', 'EXECUTE'),
  'anon has no EXECUTE privilege on update_my_onboarding'
);

select * from finish();

rollback;
