-- ============================================================================
-- Test Suite: manager_onboarding.test.sql
-- Description: Per-manager onboarding defaults, RPC scoping, input validation,
--              and protection against manager privilege escalation (#361).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(41);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('f1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'onboarding-manager@example.com', '', now(), '{}', '{}', now(), now()),
  ('f2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'onboarding-staff@example.com', '', now(), '{}', '{}', now(), now()),
  ('f3000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'onboarding-other@example.com', '', now(), '{}', '{}', now(), now()),
  ('f4000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'onboarding-owner@example.com', '', now(), '{}', '{}', now(), now()),
  ('f5000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'onboarding-defaults@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('f0000000-0000-4000-8000-000000000001', 'Onboarding A', 'onboarding-a', 'EUR'),
  ('f0000000-0000-4000-8000-000000000002', 'Onboarding B', 'onboarding-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role, preferred_locale, tour_status)
values
  ('e1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'manager', null, 'pending'),
  ('e2000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000002', 'staff', null, 'pending'),
  ('e3000000-0000-4000-8000-000000000003', 'f0000000-0000-4000-8000-000000000002', 'f3000000-0000-4000-8000-000000000003', 'owner', 'fr', 'dismissed'),
  ('e4000000-0000-4000-8000-000000000004', 'f0000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000004', 'owner', null, 'pending');

-- 1-2. Defaults (insert a fresh membership to exercise column defaults).
insert into public.business_members (id, business_id, user_id, role)
values ('e5000000-0000-4000-8000-000000000005', 'f0000000-0000-4000-8000-000000000002', 'f5000000-0000-4000-8000-000000000005', 'staff');

select is(
  (select preferred_locale from public.business_members where id = 'e5000000-0000-4000-8000-000000000005'),
  null,
  'new memberships start without a preferred locale'
);

select is(
  (select tour_status from public.business_members where id = 'e5000000-0000-4000-8000-000000000005'),
  'pending',
  'new memberships start with the tour pending'
);

-- 3-5. Privileges.
select ok(
  has_table_privilege('authenticated', 'public.business_members', 'SELECT'),
  'authenticated retains SELECT privilege on business_members'
);

select ok(
  not has_column_privilege('authenticated', 'public.business_members', 'role', 'UPDATE'),
  'authenticated has no direct UPDATE privilege on business_members.role'
);

select ok(
  has_function_privilege('authenticated', 'public.update_my_onboarding(uuid,text,text)', 'EXECUTE'),
  'authenticated can execute the onboarding RPC'
);

-- 6-14. Self-service onboarding behavior and immutable identity.
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is(
  (select preferred_locale from public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', 'fr', null)),
  'fr',
  'a manager can save their own preferred locale'
);

select is(
  (select tour_status from public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', null, 'completed')),
  'completed',
  'a manager can save their own tour status'
);

select is(
  (select preferred_locale from public.business_members where user_id = auth.uid() and business_id = 'f0000000-0000-4000-8000-000000000001'),
  'fr',
  'a tour-only update preserves the existing preferred locale'
);

select is(
  (select jsonb_build_object('role', role, 'business_id', business_id, 'user_id', user_id) from public.business_members where user_id = auth.uid() and business_id = 'f0000000-0000-4000-8000-000000000001'),
  jsonb_build_object(
    'role', 'manager',
    'business_id', 'f0000000-0000-4000-8000-000000000001'::uuid,
    'user_id', 'f1000000-0000-4000-8000-000000000001'::uuid
  ),
  'the onboarding RPC leaves role, business_id and user_id untouched'
);

select throws_ok(
  $$update public.business_members set preferred_locale = 'fr' where user_id = 'f2000000-0000-4000-8000-000000000002'$$,
  '42501', null,
  'a manager cannot directly update another member onboarding row'
);

select throws_ok(
  $$update public.business_members set role = 'owner' where user_id = auth.uid()$$,
  '42501', null,
  'a manager cannot directly escalate their own role'
);

select throws_ok(
  $$update public.business_members set user_id = 'f2000000-0000-4000-8000-000000000002' where user_id = auth.uid()$$,
  '42501', null,
  'a manager cannot change their membership user_id'
);

select throws_ok(
  $$update public.business_members set business_id = 'f0000000-0000-4000-8000-000000000002' where user_id = auth.uid()$$,
  '42501', null,
  'a manager cannot change their membership business_id'
);

select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002', 'manager')$$,
  '42501', 'OWNER_REQUIRED',
  'the role RPC refuses a manager'
);

-- 15-17. Cross-tenant onboarding is refused and never changes the other row.
select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000002', 'en', 'completed')$$,
  'P0002', 'BUSINESS_MEMBERSHIP_NOT_FOUND',
  'a manager cannot update onboarding in another business'
);

reset role;
select is(
  (select preferred_locale from public.business_members where id = 'e3000000-0000-4000-8000-000000000003'),
  'fr',
  'the other business preferred locale remains unchanged after the cross-tenant attempt'
);

select is(
  (select tour_status from public.business_members where id = 'e3000000-0000-4000-8000-000000000003'),
  'dismissed',
  'the other business tour status remains unchanged after the cross-tenant attempt'
);

-- 18. Staff can update only their own onboarding.
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(
  (select preferred_locale from public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', 'en', 'completed')),
  'en',
  'staff can update their own onboarding through the RPC'
);

-- 19-21. RPC validation.
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', 'de', null)$$,
  '22023', 'INVALID_PREFERRED_LOCALE',
  'invalid preferred locales are rejected by the RPC'
);

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', null, 'skipped')$$,
  '22023', 'INVALID_TOUR_STATUS',
  'invalid tour statuses are rejected by the RPC'
);

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001')$$,
  '22023', 'ONBOARDING_UPDATE_REQUIRED',
  'an empty onboarding update is rejected'
);

-- 22-23. Defense in depth at the table constraints.
reset role;
select throws_ok(
  $$update public.business_members set preferred_locale = 'de' where id = 'e5000000-0000-4000-8000-000000000005'$$,
  '23514', null,
  'the preferred locale CHECK rejects unsupported locales'
);

select throws_ok(
  $$update public.business_members set tour_status = 'skipped' where id = 'e5000000-0000-4000-8000-000000000005'$$,
  '23514', null,
  'the tour status CHECK rejects unsupported statuses'
);

-- 24-31. Role RPC tenant and owner invariants.
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002', 'manager')$$,
  '42501', 'OWNER_REQUIRED',
  'an owner of business B cannot manage roles in business A'
);

set local "request.jwt.claims" = '{"sub": "f4000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000003', 'staff')$$,
  'P0002', 'BUSINESS_MEMBER_NOT_FOUND',
  'an owner cannot update a member id from another business'
);

select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000099', 'staff')$$,
  'P0002', 'BUSINESS_MEMBER_NOT_FOUND',
  'an unknown member id is rejected'
);

set local "request.jwt.claims" = '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'staff')$$,
  '42501', 'OWNER_REQUIRED',
  'staff cannot call the role-management RPC'
);

set local "request.jwt.claims" = '{"sub": "f4000000-0000-4000-8000-000000000004", "role": "authenticated"}';
select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000004', 'manager')$$,
  '22023', 'OWNER_ROLE_IMMUTABLE',
  'an owner cannot demote their own membership'
);

select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002', 'owner')$$,
  '22023', 'OWNER_ROLE_IMMUTABLE',
  'the role RPC refuses promotion to owner'
);

select is(
  (select role from public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000002', 'manager')),
  'manager',
  'an owner can persist a staff-to-manager role change'
);

select is(
  (select role from public.business_members where id = 'e2000000-0000-4000-8000-000000000002'),
  'manager',
  'the role change remains persisted'
);

-- 32. Service-role branch.
set local role service_role;
set local "request.jwt.claims" = '{"role": "service_role"}';
select is(
  (select role from public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'staff')),
  'staff',
  'service_role can use the role RPC for provisioning and support'
);

-- 33-38. Anonymous access remains denied.
set local role anon;
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select count(*) from public.business_members$$,
  '42501', null,
  'anon cannot read business_members'
);

select throws_ok(
  $$select public.update_my_onboarding('f0000000-0000-4000-8000-000000000001', 'en', null)$$,
  '42501', null,
  'anon cannot execute update_my_onboarding'
);

select throws_ok(
  $$select public.update_business_member_role('f0000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'manager')$$,
  '42501', null,
  'anon cannot execute update_business_member_role'
);

select ok(
  not has_table_privilege('anon', 'public.business_members', 'SELECT'),
  'anon has zero SELECT privilege on business_members'
);

select ok(
  not has_function_privilege('anon', 'public.update_my_onboarding(uuid,text,text)', 'EXECUTE'),
  'anon has no EXECUTE privilege on update_my_onboarding'
);

select ok(
  not has_function_privilege('anon', 'public.update_business_member_role(uuid,uuid,public.business_member_role)', 'EXECUTE'),
  'anon has no EXECUTE privilege on update_business_member_role'
);

-- 39-41. Neither SECURITY DEFINER function is executable by PUBLIC; proacl is audited directly.
reset role;
select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.update_my_onboarding(uuid,text,text)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'update_my_onboarding is not executable by PUBLIC'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.update_business_member_role(uuid,uuid,public.business_member_role)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'update_business_member_role is not executable by PUBLIC'
);

select ok(
  has_function_privilege('authenticated', 'public.update_business_member_role(uuid,uuid,public.business_member_role)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.update_business_member_role(uuid,uuid,public.business_member_role)', 'EXECUTE'),
  'role management EXECUTE is granted only to authenticated and service_role API roles'
);

select * from finish();

rollback;
