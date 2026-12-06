-- ============================================================================
-- Test Suite: business_invitations.test.sql
-- Description: pgTAP coverage for business_invitations table, constraints
--              (incl. tightened zod-aligned email CHECK), indexes, RLS,
--              column-level privileges (token_hash withheld; last_sent_by /
--              last_sent_at granted), rate_limit_attempts widening, 50-pending
--              cap, immutable invited_by vs updated last_sent_by/last_sent_at,
--              and SECURITY DEFINER RPCs (create_business_invitation,
--              rotate_business_invitation, rotate_business_invitation_for_email,
--              record_invitation_email_sent, revoke_business_invitation)
--              (#520, epic #518).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(83);

-- Scope rate-limit cleanup strictly to this suite's bucket (reverted on rollback).
delete from public.rate_limit_attempts where bucket = 'invitation_email_business';

-- Seed users and businesses as migration role.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('e1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('e1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'manager-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('e1000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'staff-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('e1000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'owner-b@example.com', '', now(), '{}', '{}', now(), now()),
  ('e1000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'outsider@example.com', '', now(), '{}', '{}', now(), now()),
  ('e1000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'late-joiner@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('b1000000-0000-4000-8000-000000000001', 'Invite Biz A', 'invite-biz-a', 'EUR'),
  ('b1000000-0000-4000-8000-000000000002', 'Invite Biz B', 'invite-biz-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('c1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'owner'),
  ('c1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002', 'manager'),
  ('c1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000003', 'staff'),
  ('c1000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000004', 'owner');

-- Temp table to carry values across role switches inside this transaction.
create temp table _inv_state (
  k text primary key,
  val text not null
);
grant select, insert, update on table _inv_state to authenticated;

-- ----------------------------------------------------------------------------
-- 1-13. RLS, policies, table & column privileges, indexes, function grants
-- ----------------------------------------------------------------------------
select ok(
  (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.business_invitations'::regclass),
  'business_invitations has RLS enabled'
);

select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'business_invitations'),
  1,
  'business_invitations defines only the SELECT policy for authenticated'
);

select table_privs_are('public', 'business_invitations', 'anon', '{}'::name[], 'anon holds zero privileges on business_invitations');
select table_privs_are('public', 'business_invitations', 'authenticated', '{}'::name[], 'authenticated holds zero table-level DML privileges on business_invitations');
select table_privs_are(
  'public', 'business_invitations', 'service_role',
  array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'service_role holds explicit DML privileges on business_invitations'
);

select ok(
  not has_column_privilege('anon', 'public.business_invitations', 'token_hash', 'SELECT')
  and not has_column_privilege('authenticated', 'public.business_invitations', 'token_hash', 'SELECT'),
  'token_hash is not selectable by anon or authenticated'
);

select ok(
  has_column_privilege('authenticated', 'public.business_invitations', 'last_sent_by', 'SELECT')
  and has_column_privilege('authenticated', 'public.business_invitations', 'last_sent_at', 'SELECT'),
  'last_sent_by and last_sent_at are selectable by authenticated'
);

select ok(
  has_function_privilege('authenticated', 'public.create_business_invitation(uuid,text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.create_business_invitation(uuid,text,text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.create_business_invitation(uuid,text,text)', 'EXECUTE'),
  'create_business_invitation is executable by authenticated only'
);

select ok(
  has_function_privilege('authenticated', 'public.rotate_business_invitation(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.rotate_business_invitation(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.rotate_business_invitation(uuid)', 'EXECUTE'),
  'rotate_business_invitation is executable by authenticated only'
);

select ok(
  has_function_privilege('authenticated', 'public.rotate_business_invitation_for_email(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.rotate_business_invitation_for_email(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.rotate_business_invitation_for_email(uuid)', 'EXECUTE'),
  'rotate_business_invitation_for_email is executable by authenticated only'
);

select ok(
  has_function_privilege('authenticated', 'public.record_invitation_email_sent(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.record_invitation_email_sent(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.record_invitation_email_sent(uuid)', 'EXECUTE'),
  'record_invitation_email_sent is executable by authenticated only'
);

select ok(
  has_function_privilege('authenticated', 'public.revoke_business_invitation(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.revoke_business_invitation(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.revoke_business_invitation(uuid)', 'EXECUTE'),
  'revoke_business_invitation is executable by authenticated only'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid in (
      'public.create_business_invitation(uuid,text,text)'::regprocedure,
      'public.rotate_business_invitation(uuid)'::regprocedure,
      'public.rotate_business_invitation_for_email(uuid)'::regprocedure,
      'public.record_invitation_email_sent(uuid)'::regprocedure,
      'public.revoke_business_invitation(uuid)'::regprocedure
    )
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'no invitation RPC is executable by PUBLIC'
);

-- ----------------------------------------------------------------------------
-- 14-24. Table CHECK constraints (incl. email) & rate_limit_attempts buckets
-- ----------------------------------------------------------------------------
select lives_ok(
  $$insert into public.rate_limit_attempts (bucket, key_hash) values ('invitation_email_business', repeat('a', 64))$$,
  'rate_limit_attempts accepts invitation_email_business bucket'
);

select throws_ok(
  $$insert into public.rate_limit_attempts (bucket, key_hash) values ('invitation_unknown', repeat('b', 64))$$,
  '23514', null,
  'rate_limit_attempts rejects unknown bucket names'
);
delete from public.rate_limit_attempts where bucket = 'invitation_email_business';

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'bad@example.com', 'owner', repeat('1', 64))$$,
  '23514', null,
  'table CHECK rejects role = owner'
);

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'Upper@Example.com', 'staff', repeat('2', 64))$$,
  '23514', null,
  'table CHECK rejects non-lowercase email'
);

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'a<b>@example.com', 'staff', repeat('4', 64))$$,
  '23514', null,
  'table CHECK rejects angle brackets in email'
);

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'a"b@example.com', 'staff', repeat('5', 64))$$,
  '23514', null,
  'table CHECK rejects double quote in email'
);

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'a,b@example.com', 'staff', repeat('6', 64))$$,
  '23514', null,
  'table CHECK rejects comma in email'
);

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'a;b@example.com', 'staff', repeat('7', 64))$$,
  '23514', null,
  'table CHECK rejects semicolon in email'
);

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'a b@example.com', 'staff', repeat('8', 64))$$,
  '23514', null,
  'table CHECK rejects internal whitespace in email'
);

select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'short-hash@example.com', 'staff', 'deadbeef')$$,
  '23514', null,
  'table CHECK rejects non-sha256 token_hash'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'business_invitations'
      and indexname = 'uq_business_invitations_pending_email'
  )
  and exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'business_invitations'
      and indexname = 'idx_business_invitations_business_created'
  )
  and exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'business_invitations'
      and indexname = 'idx_business_invitations_last_sent_by'
  ),
  'pending email unique partial index, business recency index, and last_sent_by FK index exist'
);

-- ----------------------------------------------------------------------------
-- 25-29. Direct API role access & anon denial
-- ----------------------------------------------------------------------------
set local role anon;
select throws_ok(
  'select id from public.business_invitations',
  '42501', null,
  'anon cannot select business_invitations'
);
select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'x@example.com', 'staff')$$,
  '42501', null,
  'anon cannot call create_business_invitation'
);

-- Authenticated with no JWT sub (auth.uid() is null)
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{}', true);
select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'x@example.com', 'staff')$$,
  '42501', 'AUTHENTICATION_REQUIRED: authentication required',
  'create_business_invitation rejects null auth.uid()'
);

-- Switch to owner of Biz A: direct DML & token_hash SELECT are blocked
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok(
  'select * from public.business_invitations',
  '42501', null,
  'owner cannot SELECT * (includes token_hash) on business_invitations'
);
select throws_ok(
  'select token_hash from public.business_invitations',
  '42501', null,
  'owner cannot SELECT token_hash on business_invitations'
);

-- ----------------------------------------------------------------------------
-- 30-41. Owner invites manager & staff; raw token returned once, only hash stored
-- ----------------------------------------------------------------------------
select throws_ok(
  $$insert into public.business_invitations (business_id, email, role, token_hash)
    values ('b1000000-0000-4000-8000-000000000001', 'direct@example.com', 'staff', repeat('3', 64))$$,
  '42501', null,
  'owner cannot directly INSERT into business_invitations'
);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'bad@example.com', 'owner')$$,
  '22023', 'INVITATION_INVALID: role must be manager or staff',
  'owner cannot invite role = owner'
);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'not-an-email', 'staff')$$,
  '22023', 'INVITATION_INVALID: invalid email address',
  'create_business_invitation rejects malformed email'
);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'bad,addr@example.com', 'staff')$$,
  '22023', 'INVITATION_INVALID: invalid email address',
  'create_business_invitation rejects comma/unsafe characters in email'
);

do $$
declare
  r record;
begin
  select * into r
  from public.create_business_invitation(
    'b1000000-0000-4000-8000-000000000001',
    '  Alice.Manager@Example.COM  ',
    'manager'
  );
  insert into _inv_state (k, val) values
    ('mgr_inv_id', r.invitation_id::text),
    ('mgr_inv_token_1', r.token),
    ('mgr_inv_exp_1', r.expires_at::text);

  select * into r
  from public.create_business_invitation(
    'b1000000-0000-4000-8000-000000000001',
    'Bob.Staff@Example.com',
    'staff'
  );
  insert into _inv_state (k, val) values
    ('staff_inv_id', r.invitation_id::text),
    ('staff_inv_token_1', r.token),
    ('staff_inv_exp_1', r.expires_at::text);
end $$;

select ok(
  (select val ~ '^[0-9a-f]{64}$' from _inv_state where k = 'mgr_inv_token_1'),
  'create_business_invitation returns a 64-char hex raw token (32 bytes)'
);

select is(
  (select count(*)::int
   from public.business_invitations
   where business_id = 'b1000000-0000-4000-8000-000000000001'
     and accepted_at is null
     and revoked_at is null),
  2,
  'owner can SELECT safe columns for both pending invitations'
);

select throws_ok(
  $$update public.business_invitations set role = 'staff'$$,
  '42501', null,
  'owner cannot directly UPDATE business_invitations'
);

select throws_ok(
  'delete from public.business_invitations',
  '42501', null,
  'owner cannot directly DELETE business_invitations'
);

-- Inspect stored row as migration role: normalized email, hashed token, 7-day expiry, invited_by set, last_sent_* null
reset role;
select is(
  (select email from public.business_invitations where id = (select val::uuid from _inv_state where k = 'mgr_inv_id')),
  'alice.manager@example.com',
  'email is normalized (trimmed and lower-cased)'
);

select ok(
  (select token_hash = encode(sha256(convert_to((select val from _inv_state where k = 'mgr_inv_token_1'), 'UTF8')), 'hex')
      and token_hash <> (select val from _inv_state where k = 'mgr_inv_token_1')
   from public.business_invitations
   where id = (select val::uuid from _inv_state where k = 'mgr_inv_id')),
  'token_hash equals sha256 hex of raw token and raw token is not stored'
);

select is(
  (select expires_at - created_at from public.business_invitations where id = (select val::uuid from _inv_state where k = 'mgr_inv_id')),
  interval '7 days',
  'expires_at defaults to created_at + 7 days'
);

select ok(
  (select invited_by = 'e1000000-0000-4000-8000-000000000001'::uuid
      and last_sent_by is null
      and last_sent_at is null
   from public.business_invitations
   where id = (select val::uuid from _inv_state where k = 'staff_inv_id')),
  'initial invitation sets invited_by to creator and leaves last_sent_by/last_sent_at null'
);

-- Backdate staff invite so refresh / rotation expiry resets are observable inside the transaction.
update public.business_invitations
set created_at = now() - interval '10 days',
    expires_at = now() - interval '3 days'
where id = (select val::uuid from _inv_state where k = 'staff_inv_id');

-- ----------------------------------------------------------------------------
-- 42-48. Existing member rejection, cross-business allowed & refresh audit fields
-- ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'STAFF-A@example.com', 'staff')$$,
  'P0007', 'INVITATION_MEMBER_EXISTS: this email already belongs to a team member',
  'inviting an existing staff member (mixed case) raises INVITATION_MEMBER_EXISTS'
);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'owner-a@example.com', 'manager')$$,
  'P0007', 'INVITATION_MEMBER_EXISTS: this email already belongs to a team member',
  'inviting the existing owner raises INVITATION_MEMBER_EXISTS'
);

-- Anti-enumeration: inviting a member of Biz B into Biz A succeeds at invite time (#521 enforces on accept)
select lives_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'owner-b@example.com', 'staff')$$,
  'inviting an email belonging to another business is allowed at invite time (no cross-tenant leak)'
);

-- Manager refreshes Bob's staff invite (originally created by Owner): invited_by stays Owner, last_sent_by becomes Manager
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
declare
  r record;
begin
  select * into r
  from public.create_business_invitation(
    'b1000000-0000-4000-8000-000000000001',
    'BOB.STAFF@EXAMPLE.COM',
    'staff'
  );
  insert into _inv_state (k, val) values
    ('staff_inv_id_refreshed', r.invitation_id::text),
    ('staff_inv_token_2', r.token);
end $$;

select is(
  (select val from _inv_state where k = 'staff_inv_id_refreshed'),
  (select val from _inv_state where k = 'staff_inv_id'),
  're-inviting a pending email refreshes the existing row id instead of duplicating'
);

select ok(
  (select (select val from _inv_state where k = 'staff_inv_token_2')
       <> (select val from _inv_state where k = 'staff_inv_token_1')),
  'refreshing a pending invite issues a new raw token'
);

reset role;
select ok(
  (select invited_by = 'e1000000-0000-4000-8000-000000000001'::uuid
      and last_sent_by = 'e1000000-0000-4000-8000-000000000002'::uuid
      and last_sent_at = now()
      and expires_at = now() + interval '7 days'
      and token_hash = encode(sha256(convert_to((select val from _inv_state where k = 'staff_inv_token_2'), 'UTF8')), 'hex')
   from public.business_invitations
   where id = (select val::uuid from _inv_state where k = 'staff_inv_id')),
  'refresh keeps invited_by as original creator, updates last_sent_by/last_sent_at/token_hash and resets expiry'
);

-- Owner promotes Bob's pending invite to manager
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'bob.staff@example.com', 'manager')$$,
  'owner can upgrade role on refresh of an existing pending invitation'
);

-- ----------------------------------------------------------------------------
-- 49-56. Manager permissions: staff-only invite/manage; manager invites denied
-- ----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is(
  (select count(*)::int from public.business_invitations where business_id = 'b1000000-0000-4000-8000-000000000001'),
  3,
  'manager can SELECT pending invitations of own business (without token_hash)'
);

select throws_ok(
  'select token_hash from public.business_invitations',
  '42501', null,
  'manager cannot SELECT token_hash'
);

do $$
declare
  r record;
begin
  select * into r
  from public.create_business_invitation(
    'b1000000-0000-4000-8000-000000000001',
    'carol.staff@example.com',
    'staff'
  );
  insert into _inv_state (k, val) values
    ('carol_inv_id', r.invitation_id::text),
    ('carol_inv_token_1', r.token);
end $$;

select ok(
  (select val ~ '^[0-9a-f]{64}$' from _inv_state where k = 'carol_inv_token_1'),
  'manager can invite staff'
);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'dave@example.com', 'manager')$$,
  '42501', 'OWNER_REQUIRED: only an owner can invite a manager',
  'manager cannot invite a manager'
);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'alice.manager@example.com', 'staff')$$,
  '42501', 'OWNER_REQUIRED: only an owner can modify a manager invitation',
  'manager cannot overwrite an owner pending manager invitation'
);

select throws_ok(
  format('select * from public.rotate_business_invitation(%L::uuid)', (select val from _inv_state where k = 'mgr_inv_id')),
  '42501', 'OWNER_REQUIRED: only an owner can rotate a manager invitation',
  'manager cannot rotate a pending manager invitation'
);

select throws_ok(
  format('select * from public.rotate_business_invitation_for_email(%L::uuid)', (select val from _inv_state where k = 'mgr_inv_id')),
  '42501', 'OWNER_REQUIRED: only an owner can send a manager invitation email',
  'manager cannot email-rotate a pending manager invitation'
);

select throws_ok(
  format('select public.revoke_business_invitation(%L::uuid)', (select val from _inv_state where k = 'mgr_inv_id')),
  '42501', 'OWNER_REQUIRED: only an owner can revoke a manager invitation',
  'manager cannot revoke a pending manager invitation'
);

-- ----------------------------------------------------------------------------
-- 57-62. Staff denied; non-member & cross-tenant owner denied
-- ----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

select is(
  (select count(*)::int from public.business_invitations where business_id = 'b1000000-0000-4000-8000-000000000001'),
  0,
  'staff sees zero business_invitations rows via RLS'
);

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'eve@example.com', 'staff')$$,
  '42501', 'MANAGER_REQUIRED: only a manager or owner can invite team members',
  'staff cannot create invitations'
);

select throws_ok(
  format('select * from public.rotate_business_invitation(%L::uuid)', (select val from _inv_state where k = 'carol_inv_id')),
  '42501', 'MANAGER_REQUIRED: only a manager or owner can rotate team invitations',
  'staff cannot rotate invitations'
);

select throws_ok(
  $$select public.record_invitation_email_sent('b1000000-0000-4000-8000-000000000001')$$,
  '42501', 'MANAGER_REQUIRED: only a manager or owner can record invitation emails',
  'staff cannot call record_invitation_email_sent'
);

-- Outsider (no membership at all)
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'eve@example.com', 'staff')$$,
  '42501', 'MANAGER_REQUIRED: only a manager or owner can invite team members',
  'non-member cannot create invitations'
);

-- Cross-tenant owner (owner of Biz B targeting Biz A)
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select ok(
  (select count(*)::int from public.business_invitations where business_id = 'b1000000-0000-4000-8000-000000000001') = 0,
  'cross-tenant owner sees zero invitations of Biz A'
);

-- ----------------------------------------------------------------------------
-- 63-67. Cross-tenant RPC refusal, rotate keeps invited_by & updates last_sent_*
-- ----------------------------------------------------------------------------
select throws_ok(
  format('select public.revoke_business_invitation(%L::uuid)', (select val from _inv_state where k = 'carol_inv_id')),
  '42501', 'MANAGER_REQUIRED: only a manager or owner can revoke team invitations',
  'cross-tenant owner cannot revoke Biz A invitation'
);

select throws_ok(
  $$select public.record_invitation_email_sent('b1000000-0000-4000-8000-000000000001')$$,
  '42501', 'MANAGER_REQUIRED: only a manager or owner can record invitation emails',
  'cross-tenant owner cannot record email sent for Biz A'
);

-- Backdate Carol's staff invite (originally created by Manager A) and rotate as Owner A
reset role;
update public.business_invitations
set created_at = now() - interval '9 days',
    expires_at = now() - interval '2 days'
where id = (select val::uuid from _inv_state where k = 'carol_inv_id');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$
declare
  r record;
begin
  select * into r
  from public.rotate_business_invitation((select val::uuid from _inv_state where k = 'carol_inv_id'));
  insert into _inv_state (k, val) values ('carol_inv_token_2', r.token);
end $$;

select ok(
  (select (select val from _inv_state where k = 'carol_inv_token_2')
       <> (select val from _inv_state where k = 'carol_inv_token_1')),
  'rotating a staff invitation returns a fresh token'
);

reset role;
select ok(
  (select invited_by = 'e1000000-0000-4000-8000-000000000002'::uuid
      and last_sent_by = 'e1000000-0000-4000-8000-000000000001'::uuid
      and last_sent_at = now()
      and token_hash = encode(sha256(convert_to((select val from _inv_state where k = 'carol_inv_token_2'), 'UTF8')), 'hex')
      and token_hash <> encode(sha256(convert_to((select val from _inv_state where k = 'carol_inv_token_1'), 'UTF8')), 'hex')
      and expires_at = now() + interval '7 days'
   from public.business_invitations
   where id = (select val::uuid from _inv_state where k = 'carol_inv_id')),
  'rotate replaces token_hash, resets expiry, preserves original invited_by, and updates last_sent_by/last_sent_at'
);

-- Rotate does not consume invitation_email_business rate-limit quota
select is(
  (select count(*)::int from public.rate_limit_attempts where bucket = 'invitation_email_business'),
  0,
  'rotate_business_invitation (re-share) does not consume email rate-limit quota'
);

-- ----------------------------------------------------------------------------
-- 68-72. Email rate limit (record-after-send: 10 / business / 24h)
-- ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

-- Calling rotate_business_invitation_for_email alone does NOT burn quota (simulates failed Resend call)
do $$
declare
  r record;
begin
  select * into r
  from public.rotate_business_invitation_for_email(
    (select val::uuid from _inv_state where k = 'carol_inv_id')
  );
  insert into _inv_state (k, val) values ('carol_inv_token_unsent', r.token);
end $$;

reset role;
select is(
  (select count(*)::int from public.rate_limit_attempts where bucket = 'invitation_email_business'),
  0,
  'rotate_business_invitation_for_email does not record quota until record_invitation_email_sent is called'
);

select ok(
  (select invited_by = 'e1000000-0000-4000-8000-000000000002'::uuid
      and last_sent_by = 'e1000000-0000-4000-8000-000000000002'::uuid
      and last_sent_at = now()
   from public.business_invitations
   where id = (select val::uuid from _inv_state where k = 'carol_inv_id')),
  'rotate_business_invitation_for_email preserves invited_by and updates last_sent_by/last_sent_at'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

do $$
declare
  i integer;
  r record;
begin
  for i in 1..10 loop
    select * into r
    from public.rotate_business_invitation_for_email(
      (select val::uuid from _inv_state where k = 'carol_inv_id')
    );
    perform public.record_invitation_email_sent('b1000000-0000-4000-8000-000000000001');
  end loop;
  insert into _inv_state (k, val) values ('carol_inv_token_10', r.token);
end $$;

select throws_ok(
  format('select * from public.rotate_business_invitation_for_email(%L::uuid)', (select val from _inv_state where k = 'carol_inv_id')),
  'P0006', 'RATE_LIMITED: too many invitation emails sent for this business',
  '11th invitation email within 24h for the same business fails with RATE_LIMITED (P0006)'
);

reset role;
select is(
  (select token_hash from public.business_invitations where id = (select val::uuid from _inv_state where k = 'carol_inv_id')),
  encode(sha256(convert_to((select val from _inv_state where k = 'carol_inv_token_10'), 'UTF8')), 'hex'),
  'rate-limited email call does not overwrite the previous token_hash'
);

-- Another business (Biz B) is unaffected by Biz A's email quota
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select lives_ok(
  $$
    with created as (
      select invitation_id from public.create_business_invitation(
        'b1000000-0000-4000-8000-000000000002', 'b-staff@example.com', 'staff'
      )
    )
    select * from public.rotate_business_invitation_for_email((select invitation_id from created));
  $$,
  'email rate limit is isolated per business'
);

-- Rotate rejects if invitee joined the business after the invite was created
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
declare
  r record;
begin
  select * into r
  from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'late-joiner@example.com', 'staff');
  insert into _inv_state (k, val) values ('late_inv_id', r.invitation_id::text);
end $$;
reset role;
insert into public.business_members (business_id, user_id, role)
values ('b1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000006', 'staff');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok(
  format('select * from public.rotate_business_invitation(%L::uuid)', (select val from _inv_state where k = 'late_inv_id')),
  'P0007', 'INVITATION_MEMBER_EXISTS: this email already belongs to a team member',
  'rotate_business_invitation rejects if invitee has since joined the business'
);

-- ----------------------------------------------------------------------------
-- 73-77. Revoke sets revoked_at, blocks re-rotate/re-revoke, allows fresh invite
-- ----------------------------------------------------------------------------
select lives_ok(
  format('select public.revoke_business_invitation(%L::uuid)', (select val from _inv_state where k = 'carol_inv_id')),
  'owner can revoke a pending invitation'
);

select throws_ok(
  format('select public.revoke_business_invitation(%L::uuid)', (select val from _inv_state where k = 'carol_inv_id')),
  'P0007', 'INVITATION_NOT_PENDING: invitation is no longer pending',
  'revoking an already-revoked invitation raises INVITATION_NOT_PENDING'
);

select throws_ok(
  format('select * from public.rotate_business_invitation(%L::uuid)', (select val from _inv_state where k = 'carol_inv_id')),
  'P0007', 'INVITATION_NOT_PENDING: invitation is no longer pending',
  'rotating a revoked invitation raises INVITATION_NOT_PENDING'
);

select throws_ok(
  $$select public.revoke_business_invitation('99999999-9999-4999-8999-999999999999'::uuid)$$,
  'P0002', 'INVITATION_NOT_FOUND: invitation not found',
  'revoking an unknown invitation raises INVITATION_NOT_FOUND'
);

do $$
declare
  r record;
begin
  select * into r
  from public.create_business_invitation(
    'b1000000-0000-4000-8000-000000000001',
    'carol.staff@example.com',
    'staff'
  );
  insert into _inv_state (k, val) values ('carol_inv_id_new', r.invitation_id::text);
end $$;

select ok(
  (select (select val from _inv_state where k = 'carol_inv_id_new')
       <> (select val from _inv_state where k = 'carol_inv_id')),
  'revoked email can be re-invited with a new invitation row (partial unique index)'
);

-- ----------------------------------------------------------------------------
-- 78-79. Accepted invitation rejects rotate & revoke
-- ----------------------------------------------------------------------------
reset role;
update public.business_invitations
set accepted_at = now(),
    accepted_by = 'e1000000-0000-4000-8000-000000000005'
where id = (select val::uuid from _inv_state where k = 'mgr_inv_id');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select throws_ok(
  format('select * from public.rotate_business_invitation(%L::uuid)', (select val from _inv_state where k = 'mgr_inv_id')),
  'P0007', 'INVITATION_NOT_PENDING: invitation is no longer pending',
  'rotating an accepted invitation raises INVITATION_NOT_PENDING'
);

select throws_ok(
  format('select public.revoke_business_invitation(%L::uuid)', (select val from _inv_state where k = 'mgr_inv_id')),
  'P0007', 'INVITATION_NOT_PENDING: invitation is no longer pending',
  'revoking an accepted invitation raises INVITATION_NOT_PENDING'
);

-- ----------------------------------------------------------------------------
-- 80-82. Pending invitation cap (50 per business; refresh does not count)
-- ----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);

-- Biz B currently has 1 pending invitation (`b-staff@example.com`); add 49 more to reach 50.
do $$
declare
  i integer;
begin
  for i in 1..49 loop
    perform * from public.create_business_invitation(
      'b1000000-0000-4000-8000-000000000002',
      'cap-' || i::text || '@example.com',
      'staff'
    );
  end loop;
end $$;

select throws_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000002', 'cap-51@example.com', 'staff')$$,
  'P0007', 'INVITATION_LIMIT: maximum pending invitations reached for this business',
  '51st pending invitation for the same business fails with INVITATION_LIMIT (P0007)'
);

select lives_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000002', 'b-staff@example.com', 'manager')$$,
  'refreshing an existing pending invitation succeeds even when at the 50-pending cap'
);

-- Biz A is unaffected by Biz B hitting the 50-pending cap
select set_config('request.jwt.claims', '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$select * from public.create_business_invitation('b1000000-0000-4000-8000-000000000001', 'biz-a-ok@example.com', 'staff')$$,
  'pending invitation cap is isolated per business'
);

select * from finish();

rollback;
