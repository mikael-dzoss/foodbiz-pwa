-- ============================================================================
-- Test Suite: manager_profile.test.sql
-- Description: Per-manager profile columns, update_my_profile RPC scoping &
--              validation, private manager-avatars bucket config, storage RLS
--              policies, and function/table privilege invariants (#369).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(60);

do $$
begin
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on table storage.objects to anon, authenticated;
  grant select on table storage.buckets to anon, authenticated;
exception when others then
  null;
end $$;

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('d1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'profile-manager@example.com', '', now(), '{}', '{}', now(), now()),
  ('d2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'profile-staff@example.com', '', now(), '{}', '{}', now(), now()),
  ('d3000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'profile-other@example.com', '', now(), '{}', '{}', now(), now()),
  ('d4000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'profile-nonmember@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('d0000000-0000-4000-8000-000000000001', 'Profile Biz A', 'profile-biz-a', 'EUR'),
  ('d0000000-0000-4000-8000-000000000002', 'Profile Biz B', 'profile-biz-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('c1000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'manager'),
  ('c2000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000002', 'staff'),
  ('c3000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000002', 'd3000000-0000-4000-8000-000000000003', 'owner');

insert into storage.objects (id, bucket_id, name, owner)
values
  ('ca000000-0000-4000-8000-000000000001', 'manager-avatars', 'd1000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.webp', 'd1000000-0000-4000-8000-000000000001'),
  ('ca000000-0000-4000-8000-000000000002', 'manager-avatars', 'd2000000-0000-4000-8000-000000000002/22222222-2222-4222-8222-222222222222.png', 'd2000000-0000-4000-8000-000000000002'),
  ('ca000000-0000-4000-8000-000000000003', 'manager-avatars', 'd3000000-0000-4000-8000-000000000003/33333333-3333-4333-8333-333333333333.jpg', 'd3000000-0000-4000-8000-000000000003');

-- Bypass storage.protect_delete() so DELETE statements exercise RLS policies directly.
set local storage.allow_delete_query = 'true';

-- 1-2. Defaults.
select is(
  (select display_name from public.business_members where id = 'c1000000-0000-4000-8000-000000000001'),
  null,
  'new memberships start with null display_name'
);

select is(
  (select avatar_path from public.business_members where id = 'c1000000-0000-4000-8000-000000000001'),
  null,
  'new memberships start with null avatar_path'
);

-- 3-13. Table & function privilege matrix.
select table_privs_are(
  'public', 'business_members', 'authenticated',
  array['SELECT', 'INSERT', 'DELETE'],
  'direct UPDATE on business_members remains revoked from authenticated'
);

select table_privs_are(
  'public', 'business_members', 'anon',
  '{}'::name[],
  'anon holds zero privileges on business_members'
);

select ok(
  not has_column_privilege('authenticated', 'public.business_members', 'display_name', 'UPDATE'),
  'authenticated has no direct UPDATE privilege on display_name'
);

select ok(
  not has_column_privilege('authenticated', 'public.business_members', 'avatar_path', 'UPDATE'),
  'authenticated has no direct UPDATE privilege on avatar_path'
);

select ok(
  has_function_privilege('authenticated', 'public.update_my_profile(uuid,text,text)', 'EXECUTE'),
  'authenticated can execute update_my_profile'
);

select ok(
  not has_function_privilege('anon', 'public.update_my_profile(uuid,text,text)', 'EXECUTE'),
  'anon cannot execute update_my_profile'
);

select ok(
  not has_function_privilege('service_role', 'public.update_my_profile(uuid,text,text)', 'EXECUTE'),
  'service_role does not have EXECUTE on update_my_profile (granted to authenticated only)'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.update_my_profile(uuid,text,text)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'update_my_profile is not executable by PUBLIC'
);

select ok(
  has_function_privilege('authenticated', 'public.can_read_manager_avatar(text)', 'EXECUTE'),
  'authenticated can execute can_read_manager_avatar'
);

select ok(
  not has_function_privilege('anon', 'public.can_read_manager_avatar(text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.can_read_manager_avatar(text)', 'EXECUTE'),
  'anon and service_role cannot execute can_read_manager_avatar'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.can_read_manager_avatar(text)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'can_read_manager_avatar is not executable by PUBLIC'
);

-- 14-17. Bucket configuration.
select is(
  (select count(*)::int from storage.buckets where id = 'manager-avatars'),
  1,
  'manager-avatars bucket exists'
);

select is(
  (select public from storage.buckets where id = 'manager-avatars'),
  false,
  'manager-avatars bucket is private'
);

select is(
  (select file_size_limit from storage.buckets where id = 'manager-avatars'),
  1048576::bigint,
  'manager-avatars file size limit is 1 MB'
);

select is(
  (select allowed_mime_types from storage.buckets where id = 'manager-avatars'),
  array['image/jpeg', 'image/png', 'image/webp'],
  'manager-avatars allows jpeg, png and webp only'
);

-- 18-26. Self-service profile RPC happy paths and row isolation.
set local role authenticated;
set local "request.jwt.claim.sub" = 'd1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select is(
  (select display_name from public.update_my_profile(
    'd0000000-0000-4000-8000-000000000001',
    '  Le' || chr(769) || 'a   Martin  ',
    'd1000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.webp'
  )),
  'Léa Martin',
  'update_my_profile trims, collapses whitespace and normalizes NFD input to NFC'
);

select is(
  (select avatar_path from public.business_members where id = 'c1000000-0000-4000-8000-000000000001'),
  'd1000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.webp',
  'update_my_profile persists own avatar_path'
);

select is(
  (select jsonb_build_object('role', role, 'business_id', business_id, 'user_id', user_id)
   from public.business_members where id = 'c1000000-0000-4000-8000-000000000001'),
  jsonb_build_object(
    'role', 'manager',
    'business_id', 'd0000000-0000-4000-8000-000000000001'::uuid,
    'user_id', 'd1000000-0000-4000-8000-000000000001'::uuid
  ),
  'update_my_profile leaves role, business_id and user_id untouched'
);

select is(
  (select display_name from public.business_members where id = 'c2000000-0000-4000-8000-000000000002'),
  null,
  'update_my_profile does not modify another member row in the same business'
);

select is(
  (select char_length(display_name) from public.update_my_profile(
    'd0000000-0000-4000-8000-000000000001',
    repeat('a', 49) || 'e' || chr(769),
    'd1000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.webp'
  )),
  50,
  '50 NFC code points (51 in NFD) is accepted'
);

select is(
  (select avatar_path from public.update_my_profile(
    'd0000000-0000-4000-8000-000000000001',
    'Léa Martin',
    null
  )),
  null,
  'passing null avatar_path clears the photo while preserving display_name'
);

select is(
  (select display_name from public.update_my_profile(
    'd0000000-0000-4000-8000-000000000001',
    null,
    null
  )),
  null,
  'passing null display_name clears display_name'
);

select throws_ok(
  $$update public.business_members set display_name = 'Hacked' where id = 'c1000000-0000-4000-8000-000000000001'$$,
  '42501', null,
  'manager cannot directly update their own display_name'
);

select throws_ok(
  $$update public.business_members set display_name = 'Hacked' where id = 'c2000000-0000-4000-8000-000000000002'$$,
  '42501', null,
  'manager cannot directly update a teammate display_name'
);

-- 27-28. Cross-tenant refusal & other business row untouched.
select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000002', 'Intruder', null)$$,
  'P0002', 'BUSINESS_MEMBERSHIP_NOT_FOUND',
  'manager cannot update profile in another business'
);

reset role;
select is(
  (select display_name from public.business_members where id = 'c3000000-0000-4000-8000-000000000003'),
  null,
  'other business member row remains unchanged after cross-tenant RPC attempt'
);

-- 29-39. RPC input validation.
set local role authenticated;
set local "request.jwt.claim.sub" = 'd1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', '', null)$$,
  '22023', 'INVALID_DISPLAY_NAME',
  'empty display_name is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', '   ', null)$$,
  '22023', 'INVALID_DISPLAY_NAME',
  'whitespace-only display_name is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'a', null)$$,
  '22023', 'INVALID_DISPLAY_NAME',
  '1-character display_name is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'e' || chr(769), null)$$,
  '22023', 'INVALID_DISPLAY_NAME',
  '1 NFC character supplied as 2 NFD code points is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', repeat('x', 51), null)$$,
  '22023', 'INVALID_DISPLAY_NAME',
  '51-character display_name is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Al' || chr(10) || 'ice', null)$$,
  '22023', 'INVALID_DISPLAY_NAME',
  'C0 control character in display_name is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Al' || chr(159) || 'ice', null)$$,
  '22023', 'INVALID_DISPLAY_NAME',
  'C1 control character in display_name is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Alice', 'd2000000-0000-4000-8000-000000000002/22222222-2222-4222-8222-222222222222.png')$$,
  '22023', 'INVALID_AVATAR_PATH',
  'avatar_path in another user folder is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Alice', 'https://evil.example/avatar.png')$$,
  '22023', 'INVALID_AVATAR_PATH',
  'full URL in avatar_path is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Alice', 'd1000000-0000-4000-8000-000000000001/../d2000000-0000-4000-8000-000000000002/22222222-2222-4222-8222-222222222222.png')$$,
  '22023', 'INVALID_AVATAR_PATH',
  'path traversal in avatar_path is rejected'
);

select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Alice', 'd1000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.svg')$$,
  '22023', 'INVALID_AVATAR_PATH',
  'disallowed extension in avatar_path is rejected'
);

-- 40-41. Staff updates own row; authenticated without JWT sub refused.
set local "request.jwt.claim.sub" = 'd2000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub": "d2000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select is(
  (select display_name from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Sam Staff', null)),
  'Sam Staff',
  'staff member can update their own display_name'
);

set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "authenticated"}';
select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Ghost', null)$$,
  '42501', 'Authentication required',
  'authenticated call without auth.uid() is rejected'
);

-- 42-43. anon & service_role execution refused.
set local role anon;
set local "request.jwt.claims" = '{"role": "anon"}';
select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Anon', null)$$,
  '42501', null,
  'anon cannot execute update_my_profile'
);

set local role service_role;
set local "request.jwt.claims" = '{"role": "service_role"}';
select throws_ok(
  $$select * from public.update_my_profile('d0000000-0000-4000-8000-000000000001', 'Service', null)$$,
  '42501', null,
  'service_role cannot execute update_my_profile'
);

-- 44-47. Defense-in-depth table CHECK constraints.
reset role;
select throws_ok(
  $$update public.business_members set display_name = '  Alice  ' where id = 'c1000000-0000-4000-8000-000000000001'$$,
  '23514', null,
  'CHECK rejects untrimmed display_name'
);

select throws_ok(
  $$update public.business_members set display_name = 'Le' || chr(769) || 'a' where id = 'c1000000-0000-4000-8000-000000000001'$$,
  '23514', null,
  'CHECK rejects non-NFC display_name'
);

select throws_ok(
  $$update public.business_members set avatar_path = 'https://evil.example/a.png' where id = 'c1000000-0000-4000-8000-000000000001'$$,
  '23514', null,
  'CHECK rejects URL in avatar_path'
);

select throws_ok(
  $$update public.business_members set avatar_path = 'd2000000-0000-4000-8000-000000000002/22222222-2222-4222-8222-222222222222.png' where id = 'c1000000-0000-4000-8000-000000000001'$$,
  '23514', null,
  'CHECK rejects avatar_path outside the member user_id folder'
);

-- 48-50. Storage RLS: anon cannot read, insert, or delete.
set local role anon;
set local "request.jwt.claims" = '{"role": "anon"}';
select is(
  (select count(*)::int from storage.objects where bucket_id = 'manager-avatars'),
  0,
  'anon cannot read objects in manager-avatars'
);

select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ca000000-0000-4000-8000-000000000010', 'manager-avatars', 'd1000000-0000-4000-8000-000000000001/44444444-4444-4444-8444-444444444444.png')$$,
  '42501', null,
  'anon is denied insert into manager-avatars'
);

with d as (
  delete from storage.objects
  where id = 'ca000000-0000-4000-8000-000000000001'
  returning id
)
select is((select count(*)::int from d), 0, 'anon is denied delete in manager-avatars');

-- 51-58. Storage RLS: authenticated folder owner & shared-business teammate rules.
set local role authenticated;
set local "request.jwt.claim.sub" = 'd1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "d1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select set_eq(
  $$select id from storage.objects where bucket_id = 'manager-avatars'$$,
  array[
    'ca000000-0000-4000-8000-000000000001'::uuid,
    'ca000000-0000-4000-8000-000000000002'::uuid
  ],
  'member reads own avatar and teammate avatar, never another business avatar'
);

select lives_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ca000000-0000-4000-8000-000000000011', 'manager-avatars', 'd1000000-0000-4000-8000-000000000001/55555555-5555-4555-8555-555555555555.webp')$$,
  'owner of folder can insert into own folder'
);

select throws_ok(
  $$update storage.objects set name = 'd2000000-0000-4000-8000-000000000002/55555555-5555-4555-8555-555555555555.webp' where id = 'ca000000-0000-4000-8000-000000000011'$$,
  '42501', null,
  'owner cannot move object into another user folder'
);

select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ca000000-0000-4000-8000-000000000012', 'manager-avatars', 'd2000000-0000-4000-8000-000000000002/66666666-6666-4666-8666-666666666666.webp')$$,
  '42501', null,
  'user cannot insert into teammate folder'
);

select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ca000000-0000-4000-8000-000000000013', 'manager-avatars', 'root-avatar.webp')$$,
  '42501', null,
  'user cannot insert at bucket root'
);

select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ca000000-0000-4000-8000-000000000014', 'manager-avatars', 'd1000000-0000-4000-8000-000000000001/nested/66666666-6666-4666-8666-666666666666.webp')$$,
  '42501', null,
  'user cannot insert into nested subfolder'
);

with d as (
  delete from storage.objects
  where id = 'ca000000-0000-4000-8000-000000000011'
  returning id
)
select is((select count(*)::int from d), 1, 'owner of folder can delete own object');

with d as (
  delete from storage.objects
  where id = 'ca000000-0000-4000-8000-000000000002'
  returning id
)
select is((select count(*)::int from d), 0, 'user cannot delete teammate object');

-- 59-60. Storage RLS: signed-in non-member sees nothing and cannot delete.
set local "request.jwt.claim.sub" = 'd4000000-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub": "d4000000-0000-4000-8000-000000000004", "role": "authenticated"}';

select is(
  (select count(*)::int from storage.objects where bucket_id = 'manager-avatars'),
  0,
  'signed-in non-member cannot read any manager avatars'
);

reset role;
select is(
  (select count(*)::int from storage.objects where id in (
    'ca000000-0000-4000-8000-000000000001',
    'ca000000-0000-4000-8000-000000000002',
    'ca000000-0000-4000-8000-000000000003'
  )),
  3,
  'denied deletes left all seeded avatar objects intact'
);

select * from finish();

rollback;
