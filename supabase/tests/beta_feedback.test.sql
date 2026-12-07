-- ============================================================================
-- Test Suite: beta_feedback.test.sql
-- Description: pgTAP coverage for beta_feedback table RLS and privileges,
--              submit_beta_feedback SECURITY DEFINER RPC (anon & authenticated,
--              validation, attachment path generation, per-business and global
--              rate limits), private feedback-screenshots bucket config, and
--              time-bounded write-once storage INSERT policies (#514).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(85);

-- Start from a known feedback rate-limit baseline without touching other buckets;
-- rollback preserves any existing rows.
delete from public.rate_limit_attempts
where bucket in ('feedback_business', 'feedback_global', 'feedback_user');

do $$
begin
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on table storage.objects to anon, authenticated;
  grant select on table storage.buckets to anon, authenticated;
exception when others then
  null;
end $$;

-- Bypass storage.protect_delete() so DELETE tests exercise RLS policies directly.
set local storage.allow_delete_query = 'true';

-- Seed users and businesses (as migration role).
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('f1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'fb-member@example.com', '', now(), '{}', '{}', now(), now()),
  ('f2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'fb-ephemeral@example.com', '', now(), '{}', '{}', now(), now()),
  ('f3000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'fb-nonmember@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('fb000000-0000-4000-8000-000000000001', 'Feedback Biz A', 'feedback-biz-a', 'EUR'),
  ('fb000000-0000-4000-8000-000000000002', 'Feedback Biz B', 'feedback-biz-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('fc000000-0000-4000-8000-000000000001', 'fb000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'manager'),
  ('fc000000-0000-4000-8000-000000000002', 'fb000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000002', 'staff');

-- ----------------------------------------------------------------------------
-- 1-11. Table RLS, zero API policies, table privileges, function privileges
-- ----------------------------------------------------------------------------
select ok(
  (select c.relrowsecurity
   from pg_catalog.pg_class c
   where c.oid = 'public.beta_feedback'::regclass),
  'beta_feedback has RLS enabled'
);

select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'beta_feedback'),
  0,
  'beta_feedback defines no RLS policies for anon or authenticated (default deny)'
);

select table_privs_are('public', 'beta_feedback', 'anon', '{}'::name[], 'anon holds zero privileges on beta_feedback');
select table_privs_are('public', 'beta_feedback', 'authenticated', '{}'::name[], 'authenticated holds zero privileges on beta_feedback');
select table_privs_are(
  'public', 'beta_feedback', 'service_role',
  array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'service_role holds DML privileges on beta_feedback for owner triage and purge'
);

select ok(
  has_function_privilege('anon', 'public.submit_beta_feedback(uuid,text,text,text,text,text,text,text,text,integer)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.submit_beta_feedback(uuid,text,text,text,text,text,text,text,text,integer)', 'EXECUTE'),
  'anon and authenticated can execute submit_beta_feedback'
);

select ok(
  not has_function_privilege('service_role', 'public.submit_beta_feedback(uuid,text,text,text,text,text,text,text,text,integer)', 'EXECUTE'),
  'service_role does not hold EXECUTE on submit_beta_feedback'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.submit_beta_feedback(uuid,text,text,text,text,text,text,text,text,integer)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'submit_beta_feedback is not executable by PUBLIC'
);

select ok(
  has_function_privilege('anon', 'public.can_upload_feedback_attachment(text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.can_upload_feedback_attachment(text)', 'EXECUTE'),
  'anon and authenticated can execute can_upload_feedback_attachment'
);

select ok(
  not has_function_privilege('service_role', 'public.can_upload_feedback_attachment(text)', 'EXECUTE'),
  'service_role does not hold EXECUTE on can_upload_feedback_attachment'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.can_upload_feedback_attachment(text)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'can_upload_feedback_attachment is not executable by PUBLIC'
);

-- ----------------------------------------------------------------------------
-- 12-16. Private bucket configuration & storage policy inventory
-- ----------------------------------------------------------------------------
select is(
  (select count(*)::int from storage.buckets where id = 'feedback-screenshots'),
  1,
  'feedback-screenshots bucket exists'
);

select is(
  (select public from storage.buckets where id = 'feedback-screenshots'),
  false,
  'feedback-screenshots bucket is private'
);

select is(
  (select file_size_limit from storage.buckets where id = 'feedback-screenshots'),
  2097152::bigint,
  'feedback-screenshots file_size_limit is 2 MB'
);

select is(
  (select allowed_mime_types from storage.buckets where id = 'feedback-screenshots'),
  array['image/webp'],
  'feedback-screenshots allows image/webp only'
);

select set_eq(
  $$
    select cmd::text || ':' || policyname::text
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname like 'feedback_screenshots_%'
  $$,
  array[
    'INSERT:feedback_screenshots_insert_anon',
    'INSERT:feedback_screenshots_insert_authenticated'
  ]::text[],
  'feedback-screenshots has INSERT-only storage policies for anon and authenticated'
);

-- ----------------------------------------------------------------------------
-- 17-19. rate_limit_attempts bucket CHECK accepts feedback buckets & rejects unknown
-- ----------------------------------------------------------------------------
select lives_ok(
  $$insert into public.rate_limit_attempts (bucket, key_hash) values ('feedback_business', repeat('a', 64)), ('feedback_global', repeat('b', 64))$$,
  'rate_limit_attempts accepts feedback_business and feedback_global buckets'
);

select throws_ok(
  $$insert into public.rate_limit_attempts (bucket, key_hash) values ('feedback_unknown', repeat('c', 64))$$,
  '23514',
  null,
  'rate_limit_attempts still rejects unknown bucket names'
);

delete from public.rate_limit_attempts
where bucket in ('feedback_business', 'feedback_global', 'feedback_user');

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'beta_feedback'
      and indexname = 'idx_beta_feedback_business_created'
  ),
  'idx_beta_feedback_business_created index exists'
);

-- ----------------------------------------------------------------------------
-- 20-27. Direct table DML denied for anon and authenticated
-- ----------------------------------------------------------------------------
set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok('select * from public.beta_feedback', '42501', null, 'anon cannot select beta_feedback');
select throws_ok(
  $$insert into public.beta_feedback (business_id, surface, path, locale, message) values ('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', 'direct insert blocked')$$,
  '42501', null, 'anon cannot insert into beta_feedback directly'
);
select throws_ok($$update public.beta_feedback set status = 'done'$$, '42501', null, 'anon cannot update beta_feedback');
select throws_ok('delete from public.beta_feedback', '42501', null, 'anon cannot delete from beta_feedback');

reset role;
set local role authenticated;
set local "request.jwt.claim.sub" = 'f1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok('select * from public.beta_feedback', '42501', null, 'authenticated cannot select beta_feedback');
select throws_ok(
  $$insert into public.beta_feedback (business_id, surface, path, locale, message) values ('fb000000-0000-4000-8000-000000000001', 'manager', '/manage', 'en', 'direct insert blocked')$$,
  '42501', null, 'authenticated cannot insert into beta_feedback directly'
);
select throws_ok($$update public.beta_feedback set status = 'done'$$, '42501', null, 'authenticated cannot update beta_feedback');
select throws_ok('delete from public.beta_feedback', '42501', null, 'authenticated cannot delete from beta_feedback');

-- ----------------------------------------------------------------------------
-- 28-31. submit_beta_feedback RPC as anon: insert, defaults, trimming, paths
-- ----------------------------------------------------------------------------
reset role;
create temp table t_fb_refs (label text primary key, feedback_id uuid not null, paths text[] not null) on commit drop;
grant select, insert on t_fb_refs to anon, authenticated;

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000001',
    'storefront',
    '  /en/menu  ',
    'en',
    'light',
    '390x844',
    'Mozilla/5.0 Test',
    '   ',
    E'\n  Line one\nLine two ok  \n',
    2
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'anon_two', feedback_id, attachment_paths from r;

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000001',
    'storefront',
    '/fr/cart',
    'fr',
    null,
    null,
    null,
    'abc1234',
    'Zero attachment message here',
    0
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'anon_zero', feedback_id, attachment_paths from r;

reset role;

select is(
  (select member_user_id from public.beta_feedback where id = (select feedback_id from t_fb_refs where label = 'anon_two')),
  null,
  'RPC as anon sets member_user_id to null'
);

select is(
  (select jsonb_build_object(
    'surface', surface,
    'path', path,
    'locale', locale,
    'theme', theme,
    'viewport', viewport,
    'user_agent', user_agent,
    'release', release,
    'message', message,
    'status', status,
    'triage_note', triage_note
  )
   from public.beta_feedback
   where id = (select feedback_id from t_fb_refs where label = 'anon_two')),
  jsonb_build_object(
    'surface', 'storefront',
    'path', '/en/menu',
    'locale', 'en',
    'theme', 'light',
    'viewport', '390x844',
    'user_agent', 'Mozilla/5.0 Test',
    'release', null,
    'message', E'Line one\nLine two ok',
    'status', 'new',
    'triage_note', null
  ),
  'RPC trims path/message, preserves internal newlines, normalizes blank optional metadata to null, sets status new'
);

select is(
  (select paths from t_fb_refs where label = 'anon_two'),
  (select array[feedback_id::text || '/0.webp', feedback_id::text || '/1.webp'] from t_fb_refs where label = 'anon_two'),
  'RPC generates exact <feedback_id>/<n>.webp paths for attachment_count = 2'
);

select is(
  (select paths from t_fb_refs where label = 'anon_zero'),
  '{}'::text[],
  'RPC returns empty attachment_paths for attachment_count = 0'
);

-- ----------------------------------------------------------------------------
-- 32-41. Surface trust, membership scoping & ON DELETE SET NULL
-- ----------------------------------------------------------------------------
set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'manager', '/manage', 'en', null, null, null, null, 'anon pretending to be manager', 0)$$,
  '42501', 'FEEDBACK_FORBIDDEN: manager feedback requires business membership',
  'anon cannot submit manager-surface feedback'
);

reset role;
set local role authenticated;
set local "request.jwt.claim.sub" = 'f3000000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub": "f3000000-0000-4000-8000-000000000003", "role": "authenticated"}';

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'manager', '/manage', 'en', null, null, null, null, 'non-member pretending to be manager', 0)$$,
  '42501', 'FEEDBACK_FORBIDDEN: manager feedback requires business membership',
  'signed-in non-member cannot submit manager-surface feedback'
);

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000001',
    'storefront',
    '/en/menu',
    'en',
    null,
    null,
    null,
    null,
    'Signed-in non-member storefront note',
    0
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'nonmember_storefront', feedback_id, attachment_paths from r;

set local "request.jwt.claim.sub" = 'f1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000002', 'manager', '/manage', 'en', null, null, null, null, 'cross-tenant manager attempt', 0)$$,
  '42501', 'FEEDBACK_FORBIDDEN: manager feedback requires business membership',
  'member of Biz A cannot submit manager-surface feedback for Biz B'
);

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000002',
    'storefront',
    '/en',
    'en',
    null,
    null,
    null,
    null,
    'Member of Biz A visiting Biz B storefront',
    0
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'cross_tenant_storefront', feedback_id, attachment_paths from r;

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000001',
    'manager',
    '/manage/orders',
    'fr',
    'dark',
    '1280x800',
    'Chrome Test',
    'deadbeef',
    'Manager feedback with one screenshot',
    1
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'member_one', feedback_id, attachment_paths from r;

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000001',
    'storefront',
    '/en/info',
    'en',
    null,
    null,
    null,
    null,
    'Member viewing own storefront note',
    0
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'member_storefront', feedback_id, attachment_paths from r;

set local "request.jwt.claim.sub" = 'f2000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub": "f2000000-0000-4000-8000-000000000002", "role": "authenticated"}';

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000001',
    'storefront',
    '/en',
    'en',
    'system',
    null,
    null,
    null,
    'Ephemeral member feedback row',
    3
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'ephemeral_three', feedback_id, attachment_paths from r;

reset role;

select is(
  (select member_user_id from public.beta_feedback where id = (select feedback_id from t_fb_refs where label = 'nonmember_storefront')),
  null,
  'storefront submission by signed-in non-member sets member_user_id to null'
);

select is(
  (select member_user_id from public.beta_feedback where id = (select feedback_id from t_fb_refs where label = 'cross_tenant_storefront')),
  null,
  'storefront submission by member of another business sets member_user_id to null'
);

select is(
  (select member_user_id from public.beta_feedback where id = (select feedback_id from t_fb_refs where label = 'member_one')),
  'f1000000-0000-4000-8000-000000000001'::uuid,
  'manager submission by business member sets member_user_id to auth.uid()'
);

select is(
  (select member_user_id from public.beta_feedback where id = (select feedback_id from t_fb_refs where label = 'member_storefront')),
  'f1000000-0000-4000-8000-000000000001'::uuid,
  'storefront submission by member of target business sets member_user_id to auth.uid()'
);

select is(
  (select member_user_id from public.beta_feedback where id = (select feedback_id from t_fb_refs where label = 'ephemeral_three')),
  'f2000000-0000-4000-8000-000000000002'::uuid,
  'ephemeral member row records member_user_id prior to user deletion'
);

select is(
  (select paths from t_fb_refs where label = 'ephemeral_three'),
  (select array[
    feedback_id::text || '/0.webp',
    feedback_id::text || '/1.webp',
    feedback_id::text || '/2.webp'
  ] from t_fb_refs where label = 'ephemeral_three'),
  'RPC supports max 3 attachment paths (0..2)'
);

delete from auth.users where id = 'f2000000-0000-4000-8000-000000000002';

select is(
  (select member_user_id from public.beta_feedback where id = (select feedback_id from t_fb_refs where label = 'ephemeral_three')),
  null,
  'deleting auth.users sets member_user_id to null while keeping feedback row'
);

-- ----------------------------------------------------------------------------
-- 35-52. Validation errors on submit_beta_feedback
-- ----------------------------------------------------------------------------
set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select * from public.submit_beta_feedback(null, 'storefront', '/en', 'en', null, null, null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: business_id is required',
  'rejects null business_id'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-999999999999', 'storefront', '/en', 'en', null, null, null, null, 'valid message body', 0)$$,
  'P0002', 'FEEDBACK_BUSINESS_NOT_FOUND: unknown business',
  'rejects unknown business_id'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, '123456789', 0)$$,
  '22023', 'FEEDBACK_INVALID: message must be between 10 and 4000 characters',
  'rejects message shorter than 10 chars'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, E'   short \n\t ', 0)$$,
  '22023', 'FEEDBACK_INVALID: message must be between 10 and 4000 characters',
  'rejects message whose trimmed length is shorter than 10 chars'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, repeat(chr(160), 5) || 'short' || chr(8239) || chr(8199) || chr(65279), 0)$$,
  '22023', 'FEEDBACK_INVALID: message must be between 10 and 4000 characters',
  'rejects short message padded only with NBSP/NNBSP/figure space/BOM (matches JS trim)'
);

with r as (
  select * from public.submit_beta_feedback(
    'fb000000-0000-4000-8000-000000000001',
    'storefront',
    chr(160) || '/en/nbsp' || chr(8239),
    'en',
    null,
    null,
    null,
    null,
    chr(160) || chr(8239) || chr(65279) || 'Hello' || chr(160) || 'world!' || chr(8199) || chr(160),
    0
  )
)
insert into t_fb_refs (label, feedback_id, paths)
select 'anon_nbsp', feedback_id, attachment_paths from r;

reset role;
select is(
  (select jsonb_build_object('path', path, 'message', message)
   from public.beta_feedback
   where id = (select feedback_id from t_fb_refs where label = 'anon_nbsp')),
  jsonb_build_object('path', '/en/nbsp', 'message', 'Hello' || chr(160) || 'world!'),
  'RPC trims leading/trailing NBSP, NNBSP, figure space and BOM while preserving internal NBSP'
);

select throws_ok(
  $$insert into public.beta_feedback (business_id, surface, path, locale, message) values ('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', repeat(chr(160), 5) || 'short' || repeat(chr(160), 5))$$,
  '23514', null,
  'beta_feedback message CHECK rejects NBSP-padded messages under 10 trimmed chars'
);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, repeat('x', 4001), 0)$$,
  '22023', 'FEEDBACK_INVALID: message must be between 10 and 4000 characters',
  'rejects message longer than 4000 chars'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, null, 0)$$,
  '22023', 'FEEDBACK_INVALID: message must be between 10 and 4000 characters',
  'rejects null message'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, 'valid message body', 4)$$,
  '22023', 'FEEDBACK_INVALID: attachment_count must be between 0 and 3',
  'rejects more than 3 attachments'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, 'valid message body', -1)$$,
  '22023', 'FEEDBACK_INVALID: attachment_count must be between 0 and 3',
  'rejects negative attachment_count'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, 'valid message body', null)$$,
  '22023', 'FEEDBACK_INVALID: attachment_count must be between 0 and 3',
  'rejects null attachment_count'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'admin', '/en', 'en', null, null, null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid surface',
  'rejects invalid surface'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'de', null, null, null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid locale',
  'rejects invalid locale'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', 'neon', null, null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid theme',
  'rejects invalid theme'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '   ', 'en', null, null, null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid path',
  'rejects blank path'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/' || repeat('p', 512), 'en', null, null, null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid path',
  'rejects path longer than 512 chars'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en' || chr(10) || 'bad', 'en', null, null, null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid path',
  'rejects control characters in path'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, repeat('v', 33), null, null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid viewport',
  'rejects viewport longer than 32 chars'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, repeat('u', 513), null, 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid user_agent',
  'rejects user_agent longer than 512 chars'
);

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, repeat('r', 65), 'valid message body', 0)$$,
  '22023', 'FEEDBACK_INVALID: invalid release',
  'rejects release longer than 64 chars'
);

-- ----------------------------------------------------------------------------
-- DB rate limits: per-business (30/hr) and global (60/hr), identical error
-- ----------------------------------------------------------------------------
reset role;
delete from public.rate_limit_attempts
where bucket in ('feedback_business', 'feedback_global', 'feedback_user');

-- Seed 30 recent attempts for Business A.
insert into public.rate_limit_attempts (bucket, key_hash, created_at)
select
  'feedback_business',
  public.rate_limit_key('fb000000-0000-4000-8000-000000000001', ''),
  now() - interval '5 minutes'
from generate_series(1, 30);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, 'blocked by biz limit', 0)$$,
  'P0006', 'RATE_LIMITED: too many feedback submissions, try again later',
  '31st submission within 1 hour for the same business hits per-business rate limit with generic RATE_LIMITED error'
);

select lives_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000002', 'storefront', '/en', 'en', null, null, null, null, 'other business still allowed', 0)$$,
  'per-business rate limit on Business A does not block Business B'
);

reset role;
-- Expire Business A attempts past the 1-hour window.
update public.rate_limit_attempts
set created_at = now() - interval '61 minutes'
where bucket = 'feedback_business';

set local role anon;
select lives_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'storefront', '/en', 'en', null, null, null, null, 'allowed after window expires', 0)$$,
  'expired per-business attempts are pruned and do not block new submissions'
);

reset role;
delete from public.rate_limit_attempts
where bucket in ('feedback_business', 'feedback_global', 'feedback_user');

-- Seed 60 recent global attempts (per-business bucket is empty for Biz A).
insert into public.rate_limit_attempts (bucket, key_hash, created_at)
select
  'feedback_global',
  public.rate_limit_key('00000000-0000-0000-0000-000000000000', 'global'),
  now() - interval '2 minutes'
from generate_series(1, 60);

set local role authenticated;
set local "request.jwt.claim.sub" = 'f1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000001', 'manager', '/manage', 'en', null, null, null, null, 'blocked by global limit', 0)$$,
  'P0006', 'RATE_LIMITED: too many feedback submissions, try again later',
  '61st submission within 1 hour hits global rate limit (including authenticated members) with same RATE_LIMITED error'
);

-- Per person (20/hr) for signed-in callers, across businesses.
reset role;
delete from public.rate_limit_attempts
where bucket in ('feedback_business', 'feedback_global', 'feedback_user');

insert into public.rate_limit_attempts (bucket, key_hash, created_at)
select
  'feedback_user',
  public.rate_limit_key('00000000-0000-0000-0000-000000000000', 'user:f1000000-0000-4000-8000-000000000001'),
  now() - interval '2 minutes'
from generate_series(1, 20);

set local role authenticated;
set local "request.jwt.claim.sub" = 'f1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000002', 'storefront', '/en', 'en', null, null, null, null, 'blocked by per-person limit', 0)$$,
  'P0006', 'RATE_LIMITED: too many feedback submissions, try again later',
  '21st submission within 1 hour by the same signed-in person hits the per-person limit, even for another business'
);

reset role;
set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select lives_ok(
  $$select * from public.submit_beta_feedback('fb000000-0000-4000-8000-000000000002', 'storefront', '/en', 'en', null, null, null, null, 'anon not bound by user bucket', 0)$$,
  'per-person bucket of one user does not block anonymous submissions'
);

reset role;
select is(
  (select count(*)::int from public.rate_limit_attempts where bucket = 'feedback_user'),
  20,
  'anonymous submissions do not record a feedback_user attempt'
);

-- ----------------------------------------------------------------------------
-- 57-72. Storage RLS on feedback-screenshots (write-once, 15-min window, private) & service_role read
-- ----------------------------------------------------------------------------
reset role;

-- Seed an expired row (> 15 min old) and a boundary row (= 15 min old).
insert into public.beta_feedback (id, created_at, surface, path, locale, business_id, message, attachment_paths)
values
  (
    'fe000000-0000-4000-8000-000000000001',
    now() - interval '15 minutes 1 second',
    'storefront', '/en', 'en',
    'fb000000-0000-4000-8000-000000000001',
    'Expired feedback row for storage test',
    array['fe000000-0000-4000-8000-000000000001/0.webp']
  ),
  (
    'fe000000-0000-4000-8000-000000000002',
    now() - interval '15 minutes',
    'storefront', '/en', 'en',
    'fb000000-0000-4000-8000-000000000001',
    'Boundary feedback row at exact 15m',
    array['fe000000-0000-4000-8000-000000000002/0.webp']
  );

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', (select feedback_id::text || '/0.webp' from t_fb_refs where label = 'anon_two'))$$,
  'anon can upload to a pre-recorded path of a fresh feedback row'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', (select feedback_id::text || '/0.webp' from t_fb_refs where label = 'anon_two'))$$,
  '23505', null,
  'second insert to the same feedback attachment path is rejected'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', (select feedback_id::text || '/0.webp' from t_fb_refs where label = 'anon_two')) on conflict (bucket_id, name) where archived_at is null do update set updated_at = now()$$,
  '42501', null,
  'upsert/overwrite on an existing feedback attachment path is denied by RLS'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', 'ff000000-0000-4000-8000-999999999999/0.webp')$$,
  '42501', null,
  'anon cannot upload to an unknown feedback id path'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', (select feedback_id::text || '/2.webp' from t_fb_refs where label = 'anon_two'))$$,
  '42501', null,
  'anon cannot upload to an extra index beyond pre-recorded attachment_paths'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', (select feedback_id::text || '/1.webp' from t_fb_refs where label = 'member_one'))$$,
  '42501', null,
  'anon cannot upload to another row extra unrecorded index'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', 'fe000000-0000-4000-8000-000000000001/0.webp')$$,
  '42501', null,
  'upload denied for a feedback row older than 15 minutes'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', 'fe000000-0000-4000-8000-000000000002/0.webp')$$,
  '42501', null,
  'upload denied for a feedback row at the exact 15 minute boundary'
);

select is(
  public.can_upload_feedback_attachment('not-a-uuid/0.webp')
  or public.can_upload_feedback_attachment('root.webp')
  or public.can_upload_feedback_attachment('fe000000-0000-4000-8000-000000000001/nested/0.webp')
  or public.can_upload_feedback_attachment('/fe000000-0000-4000-8000-000000000001/0.webp')
  or public.can_upload_feedback_attachment(null),
  false,
  'can_upload_feedback_attachment safely returns false on malformed or null paths'
);

select is(
  (select count(*)::int from storage.objects where bucket_id = 'feedback-screenshots'),
  0,
  'anon cannot select or list feedback-screenshots objects'
);

with u as (
  update storage.objects set metadata = '{"tampered":true}'::jsonb
  where bucket_id = 'feedback-screenshots'
  returning id
),
d as (
  delete from storage.objects
  where bucket_id = 'feedback-screenshots'
  returning id
)
select is(
  (select count(*)::int from u) + (select count(*)::int from d),
  0,
  'anon cannot update or delete feedback-screenshots objects'
);

reset role;
set local role authenticated;
set local "request.jwt.claim.sub" = 'f1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "f1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', (select feedback_id::text || '/0.webp' from t_fb_refs where label = 'member_one'))$$,
  'authenticated member can upload to a pre-recorded path of a fresh feedback row'
);

select is(
  (select count(*)::int from storage.objects where bucket_id = 'feedback-screenshots'),
  0,
  'authenticated cannot select or list feedback-screenshots objects'
);

with u as (
  update storage.objects set metadata = '{"tampered":true}'::jsonb
  where bucket_id = 'feedback-screenshots'
  returning id
),
d as (
  delete from storage.objects
  where bucket_id = 'feedback-screenshots'
  returning id
)
select is(
  (select count(*)::int from u) + (select count(*)::int from d),
  0,
  'authenticated cannot update or delete feedback-screenshots objects'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('feedback-screenshots', (select feedback_id::text || '/0.webp' from t_fb_refs where label = 'member_one'))$$,
  '23505', null,
  'authenticated cannot insert a second object to the same pre-recorded path'
);

reset role;
set local role service_role;

select ok(
  (select count(*)::int from public.beta_feedback) >= 4,
  'service_role can read beta_feedback rows for owner triage'
);

select * from finish();

rollback;
