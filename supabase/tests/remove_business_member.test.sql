-- ============================================================================
-- Test Suite: remove_business_member.test.sql
-- Description: pgTAP coverage for `public.remove_business_member(uuid)` and
--              revocation of direct authenticated DELETE on `business_members`
--              (#522, epic #518).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(25);

-- Seed users, businesses, and memberships as migration role.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('d1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'rm-owner-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('d1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'rm-manager-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('d1000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'rm-staff-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('d1000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'rm-owner-b@example.com', '', now(), '{}', '{}', now(), now()),
  ('d1000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'rm-staff-b@example.com', '', now(), '{}', '{}', now(), now()),
  ('d1000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'rm-outsider@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('a1000000-0000-4000-8000-000000000001', 'Remove Biz A', 'remove-biz-a', 'EUR'),
  ('a1000000-0000-4000-8000-000000000002', 'Remove Biz B', 'remove-biz-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'owner'),
  ('b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002', 'manager'),
  ('b1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000003', 'staff'),
  ('b1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000004', 'owner'),
  ('b1000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000005', 'staff');

-- ----------------------------------------------------------------------------
-- 1-4. Privileges, policy removal & function grant checks
-- ----------------------------------------------------------------------------
select table_privs_are(
  'public', 'business_members', 'authenticated',
  array['SELECT', 'INSERT'],
  'authenticated has SELECT and INSERT only on business_members (DELETE revoked)'
);

select table_privs_are(
  'public', 'business_members', 'anon',
  '{}'::name[],
  'anon holds zero privileges on business_members'
);

select ok(
  not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'business_members'
      and policyname = 'business_members_delete_authenticated'
  ),
  'business_members_delete_authenticated policy is dropped'
);

select ok(
  has_function_privilege('authenticated', 'public.remove_business_member(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.remove_business_member(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.remove_business_member(uuid)', 'EXECUTE')
  and not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.remove_business_member(uuid)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'remove_business_member is executable by authenticated only'
);

-- ----------------------------------------------------------------------------
-- 5-7. Authentication & input checks
-- ----------------------------------------------------------------------------
set local role authenticated;
set local "request.jwt.claims" = '{"role": "authenticated"}';

select throws_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000003')$$,
  '42501',
  'AUTHENTICATION_REQUIRED: authentication required',
  'unauthenticated caller cannot invoke remove_business_member'
);

set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000006", "role": "authenticated"}';
select throws_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000003')$$,
  '42501',
  'OWNER_REQUIRED: only the business owner can remove members',
  'outsider non-member is denied'
);

set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$select public.remove_business_member(null)$$,
  '22023',
  'MEMBER_INVALID: member_user_id is required',
  'null target user id is rejected'
);

-- ----------------------------------------------------------------------------
-- 8-10. Manager & staff denied
-- ----------------------------------------------------------------------------
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000003')$$,
  '42501',
  'OWNER_REQUIRED: only the business owner can remove members',
  'manager cannot remove staff'
);

set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000002')$$,
  '42501',
  'OWNER_REQUIRED: only the business owner can remove members',
  'staff cannot remove manager'
);

reset role;
select ok(
  exists (select 1 from public.business_members where id = 'b1000000-0000-4000-8000-000000000003')
  and exists (select 1 from public.business_members where id = 'b1000000-0000-4000-8000-000000000002'),
  'denied manager/staff calls leave target rows untouched'
);

-- ----------------------------------------------------------------------------
-- 11-14. Direct DELETE denied for all API roles
-- ----------------------------------------------------------------------------
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select throws_ok(
  $$delete from public.business_members where id = 'b1000000-0000-4000-8000-000000000003'$$,
  '42501', null,
  'owner cannot directly DELETE from business_members'
);

set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select throws_ok(
  $$delete from public.business_members where id = 'b1000000-0000-4000-8000-000000000003'$$,
  '42501', null,
  'manager cannot directly DELETE from business_members'
);

set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000003", "role": "authenticated"}';
select throws_ok(
  $$delete from public.business_members where id = 'b1000000-0000-4000-8000-000000000003'$$,
  '42501', null,
  'staff cannot directly DELETE from business_members'
);

reset role;
set local role anon;
select throws_ok(
  $$delete from public.business_members where id = 'b1000000-0000-4000-8000-000000000003'$$,
  '42501', null,
  'anon cannot directly DELETE from business_members'
);

-- ----------------------------------------------------------------------------
-- 15-16. Self-removal & last-owner denied
-- ----------------------------------------------------------------------------
reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000001')$$,
  'P0007',
  'MEMBER_SELF_REMOVAL: you cannot remove yourself from the business',
  'owner cannot self-remove via remove_business_member'
);

reset role;
select is(
  (select count(*)::int from public.business_members where business_id = 'a1000000-0000-4000-8000-000000000001' and role = 'owner'),
  1,
  'last owner remains intact after self-removal attempt'
);

-- ----------------------------------------------------------------------------
-- 17-19. Cross-tenant & unknown member denied
-- ----------------------------------------------------------------------------
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000004", "role": "authenticated"}';

select throws_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000003')$$,
  'P0002',
  'MEMBER_NOT_FOUND: team member not found',
  'owner of business B cannot remove staff of business A'
);

select throws_ok(
  $$select public.remove_business_member('99999999-9999-4999-8999-999999999999')$$,
  'P0002',
  'MEMBER_NOT_FOUND: team member not found',
  'unknown user id is rejected with MEMBER_NOT_FOUND'
);

reset role;
select ok(
  exists (select 1 from public.business_members where id = 'b1000000-0000-4000-8000-000000000003'),
  'cross-tenant attempt leaves business A staff row untouched'
);

-- ----------------------------------------------------------------------------
-- 20-25. Role change + owner removes staff and manager in own business
-- ----------------------------------------------------------------------------
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is(
  (
    select role::text
    from public.update_business_member_role(
      'a1000000-0000-4000-8000-000000000001',
      'b1000000-0000-4000-8000-000000000003',
      'manager'
    )
  ),
  'manager',
  'owner promotes staff member to manager via update_business_member_role'
);

select lives_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000003')$$,
  'owner can remove member whose role was changed to manager'
);

select lives_ok(
  $$select public.remove_business_member('d1000000-0000-4000-8000-000000000002')$$,
  'owner can remove original manager member'
);

reset role;
select ok(
  not exists (select 1 from public.business_members where id = 'b1000000-0000-4000-8000-000000000003'),
  'removed promoted member row is deleted'
);

select ok(
  not exists (select 1 from public.business_members where id = 'b1000000-0000-4000-8000-000000000002'),
  'removed original manager row is deleted'
);

select is(
  (select count(*)::int from public.business_members where business_id in ('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002')),
  3,
  'owner A and all business B members remain intact'
);

-- Also note: `uq_business_members_one_owner` guarantees at most one owner per business, so an owner
-- can never remove another owner row while leaving zero owners; the self-removal + last-owner
-- guards in `remove_business_member` enforce both invariants even if the index is ever relaxed.
select * from finish();

rollback;
