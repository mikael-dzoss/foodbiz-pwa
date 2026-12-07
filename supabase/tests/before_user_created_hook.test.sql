-- ============================================================================
-- Test Suite: before_user_created_hook.test.sql
-- Description: pgTAP coverage for #523 (epic #518):
--   1. public.hook_before_user_created(event jsonb):
--      - SECURITY DEFINER, search_path = '', EXECUTE to supabase_auth_admin only
--        (revoked from PUBLIC, anon, authenticated, service_role)
--      - email provider (and missing provider with non-empty email) allowed only
--        when a pending (accepted_at is null, revoked_at is null), unexpired
--        invitation exists for lower(btrim(email))
--      - rejects uninvited, expired, revoked, accepted, empty-email, and
--        user_metadata bypass payloads with {"error":{"http_code":403,"message":...}}
--      - passes through non-email providers (google, etc.) unchanged
--   2. public.preview_business_invitation(p_token text):
--      - SECURITY DEFINER, search_path = '', EXECUTE to anon + authenticated only
--        (revoked from PUBLIC, service_role)
--      - returns (email, role, business_name, expires_at) for valid pending token
--        without exposing token_hash
--      - returns 0 rows for null/malformed/unknown/expired/revoked/accepted tokens
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(32);

-- Seed users, businesses, and invitations as migration role.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('d1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hook-owner@example.com', '', now(), '{}', '{}', now(), now()),
  ('d1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'accepted-member@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('b1000000-0000-4000-8000-000000000053', 'Hook Bakery', 'hook-bakery', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('c1000000-0000-4000-8000-000000000053', 'b1000000-0000-4000-8000-000000000053', 'd1000000-0000-4000-8000-000000000001', 'owner');

create temp table _hook_state (
  k text primary key,
  val text not null
);
grant select, insert, update on table _hook_state to authenticated, anon, supabase_auth_admin;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
declare
  r record;
begin
  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000053', 'invited-staff@example.com', 'staff');
  insert into _hook_state (k, val) values ('pending_id', r.invitation_id::text), ('pending_token', r.token);

  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000053', 'expired-staff@example.com', 'staff');
  insert into _hook_state (k, val) values ('expired_id', r.invitation_id::text), ('expired_token', r.token);

  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000053', 'revoked-staff@example.com', 'staff');
  insert into _hook_state (k, val) values ('revoked_id', r.invitation_id::text), ('revoked_token', r.token);
  perform public.revoke_business_invitation(r.invitation_id);

  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000053', 'accepted-member@example.com', 'manager');
  insert into _hook_state (k, val) values ('accepted_id', r.invitation_id::text), ('accepted_token', r.token);
end $$;

-- Mark accepted and expired invitations via migration role / accept RPC.
select set_config('request.jwt.claims', '{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select * from public.accept_business_invitation((select val from _hook_state where k = 'accepted_token'));

reset role;
update public.business_invitations
set created_at = now() - interval '8 days',
    expires_at = now() - interval '1 minute'
where id = (select val::uuid from _hook_state where k = 'expired_id');

-- ----------------------------------------------------------------------------
-- 1-6. Function metadata, search_path & privileges for hook_before_user_created
-- ----------------------------------------------------------------------------
select ok(
  (select p.prosecdef
   from pg_catalog.pg_proc p
   where p.oid = 'public.hook_before_user_created(jsonb)'::regprocedure),
  'hook_before_user_created is SECURITY DEFINER'
);

select ok(
  exists (
    select 1
    from pg_catalog.pg_proc p, unnest(p.proconfig) c
    where p.oid = 'public.hook_before_user_created(jsonb)'::regprocedure
      and c = 'search_path=""'
  ),
  'hook_before_user_created pins search_path = '''''
);

select ok(
  has_function_privilege('supabase_auth_admin', 'public.hook_before_user_created(jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.hook_before_user_created(jsonb)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.hook_before_user_created(jsonb)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.hook_before_user_created(jsonb)', 'EXECUTE'),
  'hook_before_user_created is executable by supabase_auth_admin only'
);

select ok(
  not exists (
    select 1
    from pg_catalog.pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.hook_before_user_created(jsonb)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'hook_before_user_created is not executable by PUBLIC'
);

select ok(
  has_schema_privilege('supabase_auth_admin', 'public', 'USAGE'),
  'supabase_auth_admin has USAGE privilege on schema public'
);

set local role anon;
select throws_ok(
  $$select public.hook_before_user_created('{}'::jsonb)$$,
  '42501', null,
  'anon cannot call hook_before_user_created'
);
reset role;

set local role authenticated;
select throws_ok(
  $$select public.hook_before_user_created('{}'::jsonb)$$,
  '42501', null,
  'authenticated cannot call hook_before_user_created'
);
reset role;

set local role service_role;
select throws_ok(
  $$select public.hook_before_user_created('{}'::jsonb)$$,
  '42501', null,
  'service_role cannot call hook_before_user_created'
);
reset role;

-- ----------------------------------------------------------------------------
-- 8-20. hook_before_user_created decision matrix
-- ----------------------------------------------------------------------------

select is(
  public.hook_before_user_created(
    '{"user":{"email":"invited-staff@example.com","app_metadata":{"provider":"email","providers":["email"]}}}'::jsonb
  ),
  '{}'::jsonb,
  'allows email signup with pending unexpired invitation'
);

select is(
  public.hook_before_user_created(
    '{"user":{"email":"  INVITED-STAFF@Example.COM  ","app_metadata":{"provider":"email"}}}'::jsonb
  ),
  '{}'::jsonb,
  'email matching is case- and whitespace-insensitive'
);

select is(
  public.hook_before_user_created(
    '{"user":{"email":"invited-staff@example.com","app_metadata":{}}}'::jsonb
  ),
  '{}'::jsonb,
  'missing provider with invited non-empty email is treated as email and allowed'
);

select is(
  (public.hook_before_user_created(
    '{"user":{"email":"stranger@example.com","app_metadata":{}}}'::jsonb
  )->'error'->>'http_code')::int,
  403,
  'missing provider with uninvited non-empty email is treated as email and rejected (403)'
);

select is(
  (public.hook_before_user_created(
    '{"user":{"email":"","app_metadata":{}}}'::jsonb
  )->'error'->>'http_code')::int,
  403,
  'missing provider with empty email is rejected (403)'
);

select is(
  (public.hook_before_user_created(
    '{"user":{"email":"not-invited@example.com","app_metadata":{"provider":"email","providers":["email"]}}}'::jsonb
  )->'error'->>'http_code')::int,
  403,
  'rejects email signup without an invitation (403)'
);

select ok(
  coalesce(
    nullif(
      btrim(
        public.hook_before_user_created(
          '{"user":{"email":"not-invited@example.com","app_metadata":{"provider":"email"}}}'::jsonb
        )->'error'->>'message'
      ),
      ''
    ),
    ''
  ) <> '',
  'rejected email signup returns a non-empty error message'
);

select is(
  (public.hook_before_user_created(
    '{"user":{"email":"expired-staff@example.com","app_metadata":{"provider":"email"}}}'::jsonb
  )->'error'->>'http_code')::int,
  403,
  'rejects email signup for expired invitation (403)'
);

select is(
  (public.hook_before_user_created(
    '{"user":{"email":"revoked-staff@example.com","app_metadata":{"provider":"email"}}}'::jsonb
  )->'error'->>'http_code')::int,
  403,
  'rejects email signup for revoked invitation (403)'
);

select is(
  (public.hook_before_user_created(
    '{"user":{"email":"accepted-member@example.com","app_metadata":{"provider":"email"}}}'::jsonb
  )->'error'->>'http_code')::int,
  403,
  'rejects email signup for already-accepted invitation (403)'
);

select is(
  (public.hook_before_user_created(
    '{"user":{"email":"attacker@example.com","app_metadata":{"provider":"email"},"user_metadata":{"provider":"google","invited":true,"bypass":true}}}'::jsonb
  )->'error'->>'http_code')::int,
  403,
  'ignores client-controlled user_metadata for bypass attempts (403)'
);

select is(
  public.hook_before_user_created(
    '{"user":{"email":"google-user@gmail.com","app_metadata":{"provider":"google","providers":["google"]}}}'::jsonb
  ),
  '{}'::jsonb,
  'google provider passes through unchanged even without an invitation'
);

select is(
  public.hook_before_user_created(
    '{"user":{"email":"apple-user@icloud.com","app_metadata":{"provider":"apple","providers":["apple"]}}}'::jsonb
  ),
  '{}'::jsonb,
  'other non-email providers pass through unchanged'
);

reset role;

-- ----------------------------------------------------------------------------
-- 19-29. preview_business_invitation metadata, privileges & behavior
-- ----------------------------------------------------------------------------
select ok(
  (select p.prosecdef
   from pg_catalog.pg_proc p
   where p.oid = 'public.preview_business_invitation(text)'::regprocedure),
  'preview_business_invitation is SECURITY DEFINER'
);

select ok(
  exists (
    select 1
    from pg_catalog.pg_proc p, unnest(p.proconfig) c
    where p.oid = 'public.preview_business_invitation(text)'::regprocedure
      and c = 'search_path=""'
  ),
  'preview_business_invitation pins search_path = '''''
);

select ok(
  has_function_privilege('anon', 'public.preview_business_invitation(text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.preview_business_invitation(text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.preview_business_invitation(text)', 'EXECUTE'),
  'preview_business_invitation is executable by anon and authenticated only'
);

select ok(
  not exists (
    select 1
    from pg_catalog.pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.preview_business_invitation(text)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'preview_business_invitation is not executable by PUBLIC'
);

select ok(
  pg_catalog.pg_get_function_result('public.preview_business_invitation(text)'::regprocedure) not ilike '%token_hash%',
  'preview_business_invitation never exposes token_hash'
);

set local role anon;

select results_eq(
  $$select email, role::text, business_name from public.preview_business_invitation((select val from _hook_state where k = 'pending_token'))$$,
  $$values ('invited-staff@example.com'::text, 'staff'::text, 'Hook Bakery'::text)$$,
  'anon can preview pending unexpired invitation by token'
);

select is_empty(
  $$select * from public.preview_business_invitation(repeat('f', 64))$$,
  'preview returns nothing for unknown token'
);

select is_empty(
  $$select * from public.preview_business_invitation('not-a-valid-token')$$,
  'preview returns nothing for malformed token'
);

select is_empty(
  $$select * from public.preview_business_invitation((select val from _hook_state where k = 'expired_token'))$$,
  'preview returns nothing for expired invitation'
);

select is_empty(
  $$select * from public.preview_business_invitation((select val from _hook_state where k = 'revoked_token'))$$,
  'preview returns nothing for revoked invitation'
);

reset role;

set local role authenticated;
select is_empty(
  $$select * from public.preview_business_invitation((select val from _hook_state where k = 'accepted_token'))$$,
  'preview returns nothing for accepted invitation even as authenticated'
);
reset role;

select * from finish();

rollback;
