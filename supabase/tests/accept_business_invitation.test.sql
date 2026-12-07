-- ============================================================================
-- Test Suite: accept_business_invitation.test.sql
-- Description: pgTAP coverage for public.accept_business_invitation(p_token)
--              (#521, epic #518):
--                - SECURITY DEFINER, search_path='', authenticated-only EXECUTE
--                - anon & null auth.uid() denied
--                - malformed & unknown token handling
--                - happy paths for staff and manager invitations
--                - expired, revoked, already-accepted rejections
--                - email mismatch & unconfirmed email rejections (invitation stays pending)
--                - existing member of another business rejected
--                - existing member of same business treated idempotently without role change;
--                  leaves differing-role invitations pending and consumes same-role ones
--                - banned users (`banned_until > clock_timestamp()`) rejected with INVITATION_INVALID
--                - cross-business token isolation (cannot be reused for another business)
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(47);

-- Seed users and businesses as migration role.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('a1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'owner-b@example.com', '', now(), '{}', '{}', now(), now()),
  ('a1000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'staff-invitee@example.com', '', now(), '{}', '{}', now(), now()),
  ('a1000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'Manager-Invitee@Example.COM', '', now(), '{}', '{}', now(), now()),
  ('a1000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'other-person@example.com', '', now(), '{}', '{}', now(), now()),
  ('a1000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'unconfirmed@example.com', '', null, '{}', '{}', now(), now()),
  ('a1000000-0000-4000-8000-000000000007', 'authenticated', 'authenticated', 'biz-b-invitee@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('b1000000-0000-4000-8000-000000000011', 'Accept Biz A', 'accept-biz-a', 'EUR'),
  ('b1000000-0000-4000-8000-000000000012', 'Accept Biz B', 'accept-biz-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('c1000000-0000-4000-8000-000000000011', 'b1000000-0000-4000-8000-000000000011', 'a1000000-0000-4000-8000-000000000001', 'owner'),
  ('c1000000-0000-4000-8000-000000000012', 'b1000000-0000-4000-8000-000000000012', 'a1000000-0000-4000-8000-000000000002', 'owner');

create temp table _accept_state (
  k text primary key,
  val text not null
);
grant select, insert, update on table _accept_state to authenticated;

-- ----------------------------------------------------------------------------
-- 1-5. Security definition, search_path & function privileges
-- ----------------------------------------------------------------------------
select ok(
  (select p.prosecdef
   from pg_catalog.pg_proc p
   where p.oid = 'public.accept_business_invitation(text)'::regprocedure),
  'accept_business_invitation is SECURITY DEFINER'
);

select ok(
  exists (
    select 1
    from pg_catalog.pg_proc p, unnest(p.proconfig) c
    where p.oid = 'public.accept_business_invitation(text)'::regprocedure
      and c = 'search_path=""'
  ),
  'accept_business_invitation pins search_path = '''''
);

select ok(
  has_function_privilege('authenticated', 'public.accept_business_invitation(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.accept_business_invitation(text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.accept_business_invitation(text)', 'EXECUTE'),
  'accept_business_invitation is executable by authenticated only'
);

select ok(
  not exists (
    select 1
    from pg_catalog.pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.accept_business_invitation(text)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'accept_business_invitation is not executable by PUBLIC'
);

set local role anon;
select throws_ok(
  $$select * from public.accept_business_invitation(repeat('a', 64))$$,
  '42501', null,
  'anon cannot call accept_business_invitation'
);
reset role;

-- ----------------------------------------------------------------------------
-- 6-10. Null auth.uid(), malformed tokens, and unknown token
-- ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{}', true);

select throws_ok(
  $$select * from public.accept_business_invitation(repeat('a', 64))$$,
  '42501', 'AUTHENTICATION_REQUIRED: authentication required',
  'rejects null auth.uid()'
);

select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

select throws_ok(
  $$select * from public.accept_business_invitation(null)$$,
  '22023', 'INVITATION_INVALID: invalid invitation token',
  'rejects null token'
);

select throws_ok(
  $$select * from public.accept_business_invitation('short-token')$$,
  '22023', 'INVITATION_INVALID: invalid invitation token',
  'rejects malformed short token'
);

select throws_ok(
  $$select * from public.accept_business_invitation(repeat('A', 64))$$,
  '22023', 'INVITATION_INVALID: invalid invitation token',
  'rejects uppercase hex token'
);

select throws_ok(
  $$select * from public.accept_business_invitation(repeat('f', 64))$$,
  'P0007', 'INVITATION_INVALID: invitation is not valid',
  'rejects unknown 64-hex token with INVITATION_INVALID'
);

-- ----------------------------------------------------------------------------
-- Seed invitations via Owner A and Owner B
-- ----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
declare
  r record;
begin
  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000011', 'staff-invitee@example.com', 'staff');
  insert into _accept_state (k, val) values ('staff_id', r.invitation_id::text), ('staff_token', r.token);

  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000011', 'manager-invitee@example.com', 'manager');
  insert into _accept_state (k, val) values ('mgr_id', r.invitation_id::text), ('mgr_token', r.token);

  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000011', 'expired-invitee@example.com', 'staff');
  insert into _accept_state (k, val) values ('exp_id', r.invitation_id::text), ('exp_token', r.token);

  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000011', 'revoked-invitee@example.com', 'staff');
  insert into _accept_state (k, val) values ('rev_id', r.invitation_id::text), ('rev_token', r.token);
  perform public.revoke_business_invitation(r.invitation_id);

  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000011', 'unconfirmed@example.com', 'staff');
  insert into _accept_state (k, val) values ('unconf_id', r.invitation_id::text), ('unconf_token', r.token);
end $$;

select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
declare
  r record;
begin
  -- Biz B invites staff-invitee@example.com (to test INVITATION_ALREADY_MEMBER once staff-invitee joins Biz A)
  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000012', 'staff-invitee@example.com', 'staff');
  insert into _accept_state (k, val) values ('bizb_cross_id', r.invitation_id::text), ('bizb_cross_token', r.token);

  -- Biz B invites biz-b-invitee@example.com (to test token isolation / cannot be reused)
  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000012', 'biz-b-invitee@example.com', 'manager');
  insert into _accept_state (k, val) values ('bizb_only_id', r.invitation_id::text), ('bizb_only_token', r.token);
end $$;

-- Backdate expired invitation as migration role.
reset role;
update public.business_invitations
set created_at = now() - interval '8 days',
    expires_at = now() - interval '1 minute'
where id = (select val::uuid from _accept_state where k = 'exp_id');

-- ----------------------------------------------------------------------------
-- 11-15. Email mismatch & unconfirmed email leave invitation pending
-- ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);

select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'staff_token'))$$,
  'P0007', 'INVITATION_EMAIL_MISMATCH: authenticated email does not match invitation',
  'rejects caller whose email does not match invitation'
);

reset role;
select ok(
  not exists (
    select 1 from public.business_members
    where user_id = 'a1000000-0000-4000-8000-000000000005'
  ),
  'email mismatch does not insert a business_members row'
);
select ok(
  (select accepted_at is null and accepted_by is null
   from public.business_invitations
   where id = (select val::uuid from _accept_state where k = 'staff_id')),
  'email mismatch leaves invitation pending for the real invitee'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'unconf_token'))$$,
  'P0007', 'INVITATION_EMAIL_MISMATCH: email address is not verified',
  'rejects unconfirmed email account'
);

reset role;
select ok(
  not exists (
    select 1 from public.business_members
    where user_id = 'a1000000-0000-4000-8000-000000000006'
  ),
  'unconfirmed user does not join business_members'
);

-- ----------------------------------------------------------------------------
-- 16-22. Happy path: staff & manager (case-insensitive email match)
-- ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

select results_eq(
  $$select business_id, role::text from public.accept_business_invitation((select val from _accept_state where k = 'staff_token'))$$,
  $$values ('b1000000-0000-4000-8000-000000000011'::uuid, 'staff'::text)$$,
  'happy path: staff invitee joins Biz A with role staff'
);

select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select results_eq(
  $$select business_id, role::text from public.accept_business_invitation((select val from _accept_state where k = 'mgr_token'))$$,
  $$values ('b1000000-0000-4000-8000-000000000011'::uuid, 'manager'::text)$$,
  'happy path: manager invitee joins Biz A with role manager (case-insensitive email match)'
);

reset role;
select is(
  (select role::text from public.business_members
   where business_id = 'b1000000-0000-4000-8000-000000000011'
     and user_id = 'a1000000-0000-4000-8000-000000000003'),
  'staff',
  'staff membership persisted in business_members'
);

select is(
  (select role::text from public.business_members
   where business_id = 'b1000000-0000-4000-8000-000000000011'
     and user_id = 'a1000000-0000-4000-8000-000000000004'),
  'manager',
  'manager membership persisted in business_members'
);

select ok(
  (select accepted_at is not null and accepted_by = 'a1000000-0000-4000-8000-000000000003'::uuid
   from public.business_invitations
   where id = (select val::uuid from _accept_state where k = 'staff_id')),
  'accepted_at and accepted_by recorded on invitation'
);

-- Already-accepted token cannot be replayed (by same user or after removal)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'staff_token'))$$,
  'P0007', 'INVITATION_INVALID: invitation is not valid',
  'already-accepted token cannot be replayed by same user'
);

-- Even if removed from business, the already-accepted single-use token stays invalid
reset role;
delete from public.business_members
where business_id = 'b1000000-0000-4000-8000-000000000011'
  and user_id = 'a1000000-0000-4000-8000-000000000004';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'mgr_token'))$$,
  'P0007', 'INVITATION_INVALID: invitation is not valid',
  'already-accepted token stays invalid even after member removal'
);

-- ----------------------------------------------------------------------------
-- 23-26. Expired & revoked invitations
-- ----------------------------------------------------------------------------
reset role;
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a1000000-0000-4000-8000-000000000008', 'authenticated', 'authenticated', 'expired-invitee@example.com', '', now(), '{}', '{}', now(), now()),
  ('a1000000-0000-4000-8000-000000000009', 'authenticated', 'authenticated', 'revoked-invitee@example.com', '', now(), '{}', '{}', now(), now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'exp_token'))$$,
  'P0007', 'INVITATION_EXPIRED: invitation has expired',
  'rejects expired invitation with INVITATION_EXPIRED'
);

select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000009","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'rev_token'))$$,
  'P0007', 'INVITATION_INVALID: invitation is not valid',
  'rejects revoked invitation with INVITATION_INVALID'
);

reset role;
select ok(
  not exists (
    select 1 from public.business_members
    where user_id in ('a1000000-0000-4000-8000-000000000008', 'a1000000-0000-4000-8000-000000000009')
  ),
  'expired and revoked invitations do not insert business_members'
);
select ok(
  (select accepted_at is null from public.business_invitations where id = (select val::uuid from _accept_state where k = 'exp_id'))
  and (select accepted_at is null from public.business_invitations where id = (select val::uuid from _accept_state where k = 'rev_id')),
  'expired and revoked invitations keep accepted_at null'
);

-- ----------------------------------------------------------------------------
-- 27-30. Member of another business rejected; Biz B token stays isolated
-- ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'bizb_cross_token'))$$,
  'P0007', 'INVITATION_ALREADY_MEMBER: user already belongs to another business',
  'rejects user who already belongs to another business with INVITATION_ALREADY_MEMBER'
);

reset role;
select is(
  (select count(*)::int from public.business_members where user_id = 'a1000000-0000-4000-8000-000000000003'),
  1,
  'member of Biz A does not gain a second membership in Biz B'
);

select ok(
  (select accepted_at is null from public.business_invitations where id = (select val::uuid from _accept_state where k = 'bizb_cross_id')),
  'rejected cross-business invitation remains unaccepted'
);

-- Token for Biz B joins Biz B only, and cannot be reused afterwards
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
select results_eq(
  $$select business_id, role::text from public.accept_business_invitation((select val from _accept_state where k = 'bizb_only_token'))$$,
  $$values ('b1000000-0000-4000-8000-000000000012'::uuid, 'manager'::text)$$,
  'Biz B token joins Biz B only'
);

reset role;
select ok(
  not exists (
    select 1 from public.business_members
    where user_id = 'a1000000-0000-4000-8000-000000000007'
      and business_id = 'b1000000-0000-4000-8000-000000000011'
  ),
  'Biz B token grants zero access to Biz A'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'bizb_only_token'))$$,
  'P0007', 'INVITATION_INVALID: invitation is not valid',
  'Biz B token cannot be reused after acceptance'
);

-- ----------------------------------------------------------------------------
-- 33-43. Same-business idempotency (differing role stays pending; matching role consumed)
-- ----------------------------------------------------------------------------
reset role;
-- Insert a pending staff invitation for owner-a@example.com on Biz A (e.g. created prior to provisioning)
do $$
declare
  v_tok text := repeat('e', 64);
  v_hash text := encode(sha256(convert_to(repeat('e', 64), 'UTF8')), 'hex');
  v_id uuid;
begin
  insert into public.business_invitations (business_id, email, role, token_hash, invited_by)
  values (
    'b1000000-0000-4000-8000-000000000011',
    'owner-a@example.com',
    'staff',
    v_hash,
    'a1000000-0000-4000-8000-000000000001'
  )
  returning id into v_id;

  insert into _accept_state (k, val) values ('same_biz_owner_inv_id', v_id::text), ('same_biz_owner_token', v_tok);
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select results_eq(
  $$select business_id, role::text from public.accept_business_invitation((select val from _accept_state where k = 'same_biz_owner_token'))$$,
  $$values ('b1000000-0000-4000-8000-000000000011'::uuid, 'owner'::text)$$,
  'same-business pending invitation succeeds idempotently and preserves existing owner role'
);

reset role;
select is(
  (select role::text from public.business_members
   where business_id = 'b1000000-0000-4000-8000-000000000011'
     and user_id = 'a1000000-0000-4000-8000-000000000001'),
  'owner',
  'owner role is never downgraded by same-business invitation acceptance'
);

select is(
  (select count(*)::int from public.business_members
   where business_id = 'b1000000-0000-4000-8000-000000000011'
     and user_id = 'a1000000-0000-4000-8000-000000000001'),
  1,
  'same-business idempotent acceptance does not duplicate membership rows'
);

select ok(
  (select accepted_at is null and accepted_by is null
   from public.business_invitations
   where id = (select val::uuid from _accept_state where k = 'same_biz_owner_inv_id')),
  'same-business differing role (owner vs staff invite) leaves invitation pending'
);

-- Staff accepting a manager invitation for the same business stays staff and invitation stays pending.
do $$
declare
  v_tok text := repeat('d', 64);
  v_hash text := encode(sha256(convert_to(repeat('d', 64), 'UTF8')), 'hex');
  v_id uuid;
begin
  insert into public.business_invitations (business_id, email, role, token_hash, invited_by)
  values (
    'b1000000-0000-4000-8000-000000000011',
    'staff-invitee@example.com',
    'manager',
    v_hash,
    'a1000000-0000-4000-8000-000000000001'
  )
  returning id into v_id;

  insert into _accept_state (k, val) values ('same_biz_staff_mgr_id', v_id::text), ('same_biz_staff_mgr_token', v_tok);
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

select results_eq(
  $$select business_id, role::text from public.accept_business_invitation((select val from _accept_state where k = 'same_biz_staff_mgr_token'))$$,
  $$values ('b1000000-0000-4000-8000-000000000011'::uuid, 'staff'::text)$$,
  'staff accepting a manager invitation for same business returns current staff role'
);

reset role;
select is(
  (select role::text from public.business_members
   where business_id = 'b1000000-0000-4000-8000-000000000011'
     and user_id = 'a1000000-0000-4000-8000-000000000003'),
  'staff',
  'staff accepting a manager invitation stays staff without role escalation'
);

select ok(
  (select accepted_at is null and accepted_by is null
   from public.business_invitations
   where id = (select val::uuid from _accept_state where k = 'same_biz_staff_mgr_id')),
  'staff accepting a manager invitation leaves invitation pending for owner review'
);

-- Same-business matching role consumes the pending invitation and blocks replay.
do $$
declare
  v_tok text := repeat('c', 64);
  v_hash text := encode(sha256(convert_to(repeat('c', 64), 'UTF8')), 'hex');
  v_id uuid;
begin
  insert into public.business_invitations (business_id, email, role, token_hash, invited_by)
  values (
    'b1000000-0000-4000-8000-000000000012',
    'biz-b-invitee@example.com',
    'manager',
    v_hash,
    'a1000000-0000-4000-8000-000000000002'
  )
  returning id into v_id;

  insert into _accept_state (k, val) values ('same_biz_mgr_match_id', v_id::text), ('same_biz_mgr_match_token', v_tok);
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000007","role":"authenticated"}', true);

select results_eq(
  $$select business_id, role::text from public.accept_business_invitation((select val from _accept_state where k = 'same_biz_mgr_match_token'))$$,
  $$values ('b1000000-0000-4000-8000-000000000012'::uuid, 'manager'::text)$$,
  'same-business matching-role invitation succeeds and returns existing role'
);

reset role;
select is(
  (select count(*)::int from public.business_members
   where business_id = 'b1000000-0000-4000-8000-000000000012'
     and user_id = 'a1000000-0000-4000-8000-000000000007'),
  1,
  'same-business matching-role acceptance does not duplicate membership rows'
);

select ok(
  (select accepted_at is not null and accepted_by = 'a1000000-0000-4000-8000-000000000007'::uuid
   from public.business_invitations
   where id = (select val::uuid from _accept_state where k = 'same_biz_mgr_match_id')),
  'same-business matching-role acceptance marks invitation accepted'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'same_biz_mgr_match_token'))$$,
  'P0007', 'INVITATION_INVALID: invitation is not valid',
  'same-business matching-role invitation token cannot be replayed once consumed'
);

-- ----------------------------------------------------------------------------
-- 44-47. Banned users rejected with INVITATION_INVALID; expired bans allowed
-- ----------------------------------------------------------------------------
reset role;
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, banned_until, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a1000000-0000-4000-8000-000000000010', 'authenticated', 'authenticated', 'banned-invitee@example.com', '', now(), now() + interval '1 day', '{}', '{}', now(), now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
declare
  r record;
begin
  select * into r from public.create_business_invitation('b1000000-0000-4000-8000-000000000011', 'banned-invitee@example.com', 'staff');
  insert into _accept_state (k, val) values ('banned_id', r.invitation_id::text), ('banned_token', r.token);
end $$;

select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000010","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.accept_business_invitation((select val from _accept_state where k = 'banned_token'))$$,
  'P0007', 'INVITATION_INVALID: invitation is not valid',
  'rejects actively banned user with INVITATION_INVALID'
);

reset role;
select ok(
  not exists (
    select 1 from public.business_members
    where user_id = 'a1000000-0000-4000-8000-000000000010'
  ),
  'banned user does not join business_members'
);

select ok(
  (select accepted_at is null and accepted_by is null
   from public.business_invitations
   where id = (select val::uuid from _accept_state where k = 'banned_id')),
  'banned user rejection leaves invitation pending'
);

update auth.users
set banned_until = now() - interval '1 minute'
where id = 'a1000000-0000-4000-8000-000000000010';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000010","role":"authenticated"}', true);
select results_eq(
  $$select business_id, role::text from public.accept_business_invitation((select val from _accept_state where k = 'banned_token'))$$,
  $$values ('b1000000-0000-4000-8000-000000000011'::uuid, 'staff'::text)$$,
  'user whose ban has expired can accept invitation'
);

reset role;
select * from finish();

rollback;
