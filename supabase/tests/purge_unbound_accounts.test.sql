begin;

select plan(74);

-- =========================================================================
-- 1. Extension, cron job registration, function metadata & privileges
-- =========================================================================

select ok(
  exists (
    select 1
    from pg_extension
    where extname = 'pg_cron'
  ),
  'pg_cron extension is installed'
);

select ok(
  exists (
    select 1
    from cron.job
    where jobname = 'purge-unbound-accounts'
      and schedule = '17 * * * *'
      and command = 'select public.purge_unbound_accounts()'
      and active is true
      and username = 'postgres'
  ),
  'purge-unbound-accounts cron job registered hourly at minute 17 as active postgres job'
);

select ok(
  exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'purge_unbound_accounts'
      and p.prosecdef is true
      and p.provolatile = 'v'
      and 'search_path=""' = any(p.proconfig)
  ),
  'purge_unbound_accounts is SECURITY DEFINER, VOLATILE, with empty search_path'
);

select is(
  has_function_privilege('anon', 'public.purge_unbound_accounts(integer)', 'EXECUTE'),
  false,
  'anon cannot execute purge_unbound_accounts'
);

select is(
  has_function_privilege('authenticated', 'public.purge_unbound_accounts(integer)', 'EXECUTE'),
  false,
  'authenticated cannot execute purge_unbound_accounts'
);

select is(
  has_function_privilege('service_role', 'public.purge_unbound_accounts(integer)', 'EXECUTE'),
  false,
  'service_role cannot execute purge_unbound_accounts'
);

set local role anon;
select throws_ok(
  $$select public.purge_unbound_accounts()$$,
  '42501',
  null,
  'anon call to purge_unbound_accounts fails with insufficient_privilege'
);
reset role;

set local role authenticated;
select throws_ok(
  $$select public.purge_unbound_accounts()$$,
  '42501',
  null,
  'authenticated call to purge_unbound_accounts fails with insufficient_privilege'
);
reset role;

set local role service_role;
select throws_ok(
  $$select public.purge_unbound_accounts()$$,
  '42501',
  null,
  'service_role call to purge_unbound_accounts fails with insufficient_privilege'
);
reset role;

select throws_ok(
  $$select public.purge_unbound_accounts(0)$$,
  '22023',
  'PURGE_INVALID: p_batch_limit must be between 1 and 10000',
  'batch limit 0 rejects with 22023'
);

select throws_ok(
  $$select public.purge_unbound_accounts(10001)$$,
  '22023',
  'PURGE_INVALID: p_batch_limit must be between 1 and 10000',
  'batch limit above 10000 rejects with 22023'
);

select throws_ok(
  $$select public.purge_unbound_accounts(null::integer)$$,
  '22023',
  'PURGE_INVALID: p_batch_limit must be between 1 and 10000',
  'null batch limit rejects with 22023'
);

-- =========================================================================
-- 2. Fixtures: kept & deleted users, memberships, invitations, feedback, storage
-- =========================================================================

insert into public.businesses (id, name, slug)
values (
  '51700000-0000-4000-8000-000000000001',
  'Purge Test Kitchen',
  'test-purge-unbound-517'
);

-- Kept users
insert into auth.users (
  id, aud, role, email, encrypted_password,
  email_confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, is_anonymous
)
values
  -- 101: business member (google, old) -> KEPT
  (
    '51700000-0000-4000-8000-000000000101', 'authenticated', 'authenticated',
    'keep.member.google@example.test', '',
    now() - interval '10 days', now() - interval '10 days',
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 102: business member (email unconfirmed, old) -> KEPT
  (
    '51700000-0000-4000-8000-000000000102', 'authenticated', 'authenticated',
    'keep.member.email@example.test', '',
    null, null,
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 103: unbound recent signup (<72h) -> KEPT
  (
    '51700000-0000-4000-8000-000000000103', 'authenticated', 'authenticated',
    'keep.recent.signup@example.test', '',
    now() - interval '71 hours 59 minutes', null,
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '71 hours 59 minutes', now() - interval '71 hours 59 minutes', false
  ),
  -- 104: unbound exact 72h boundary signup -> KEPT
  (
    '51700000-0000-4000-8000-000000000104', 'authenticated', 'authenticated',
    'keep.exact.72h.signup@example.test', '',
    now() - interval '72 hours', null,
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '72 hours', now() - interval '72 hours', false
  ),
  -- 105: unbound old signup with recent sign-in (<72h) -> KEPT
  (
    '51700000-0000-4000-8000-000000000105', 'authenticated', 'authenticated',
    'keep.recent.signin@example.test', '',
    now() - interval '10 days', now() - interval '71 hours 59 minutes',
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 106: unbound old signup with exact 72h sign-in boundary -> KEPT
  (
    '51700000-0000-4000-8000-000000000106', 'authenticated', 'authenticated',
    'keep.exact.72h.signin@example.test', '',
    now() - interval '10 days', now() - interval '72 hours',
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 107: unbound old google with pending unexpired invitation (mixed case + spaces) -> KEPT
  (
    '51700000-0000-4000-8000-000000000107', 'authenticated', 'authenticated',
    '  Pending.Google@Example.Test  ', '',
    now() - interval '10 days', now() - interval '10 days',
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 108: unbound old unconfirmed email with pending unexpired invitation -> KEPT
  (
    '51700000-0000-4000-8000-000000000108', 'authenticated', 'authenticated',
    'pending.email@example.test', '',
    null, null,
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 109: other provider (apple) -> KEPT
  (
    '51700000-0000-4000-8000-000000000109', 'authenticated', 'authenticated',
    'keep.other.provider@example.test', '',
    now() - interval '10 days', null,
    '{"provider":"apple","providers":["apple"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 110: hybrid provider array containing github -> KEPT
  (
    '51700000-0000-4000-8000-000000000110', 'authenticated', 'authenticated',
    'keep.hybrid.provider@example.test', '',
    now() - interval '10 days', null,
    '{"provider":"google","providers":["google","github"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 111: google metadata but auth.identities has apple row -> KEPT
  (
    '51700000-0000-4000-8000-000000000111', 'authenticated', 'authenticated',
    'keep.identity.other@example.test', '',
    now() - interval '10 days', null,
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 112: empty provider metadata -> KEPT
  (
    '51700000-0000-4000-8000-000000000112', 'authenticated', 'authenticated',
    'keep.empty.meta@example.test', '',
    now() - interval '10 days', null,
    '{}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 113: anonymous user flag (even if metadata mentions email) -> KEPT
  (
    '51700000-0000-4000-8000-000000000113', 'authenticated', 'authenticated',
    null, '',
    null, null,
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', true
  ),
  -- 114: anonymous provider in metadata -> KEPT
  (
    '51700000-0000-4000-8000-000000000114', 'authenticated', 'authenticated',
    null, '',
    null, null,
    '{"provider":"anonymous","providers":["anonymous"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 201: deleted unbound google > 72h (with identities, sessions, avatar, product image, fk refs) -> DELETED
  (
    '51700000-0000-4000-8000-000000000201', 'authenticated', 'authenticated',
    'del.google.old@example.test', '',
    now() - interval '72 hours 1 second', null,
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '72 hours 1 second', now() - interval '72 hours 1 second', false
  ),
  -- 202: deleted unbound google (providers array only, last_sign_in > 72h) -> DELETED
  (
    '51700000-0000-4000-8000-000000000202', 'authenticated', 'authenticated',
    'del.google.providers.only@example.test', '',
    now() - interval '10 days', now() - interval '72 hours 1 minute',
    '{"providers":["google"]}'::jsonb, '{}'::jsonb,
    now() - interval '10 days', now() - interval '10 days', false
  ),
  -- 203: deleted unbound unconfirmed email > 72h -> DELETED
  (
    '51700000-0000-4000-8000-000000000203', 'authenticated', 'authenticated',
    'del.email.unconfirmed@example.test', '',
    null, null,
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now() - interval '5 days', now() - interval '5 days', false
  ),
  -- 204: deleted unbound confirmed email with expired invitation -> DELETED
  (
    '51700000-0000-4000-8000-000000000204', 'authenticated', 'authenticated',
    'del.email.expired.invite@example.test', '',
    now() - interval '5 days', now() - interval '5 days',
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now() - interval '5 days', now() - interval '5 days', false
  ),
  -- 205: deleted unbound email with revoked (even future expires_at) invitation -> DELETED
  (
    '51700000-0000-4000-8000-000000000205', 'authenticated', 'authenticated',
    'del.email.revoked.invite@example.test', '',
    now() - interval '5 days', now() - interval '5 days',
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now() - interval '5 days', now() - interval '5 days', false
  ),
  -- 206: deleted unbound email whose invitation was already accepted (subsequently removed) -> DELETED
  (
    '51700000-0000-4000-8000-000000000206', 'authenticated', 'authenticated',
    'del.email.accepted.invite@example.test', '',
    now() - interval '5 days', now() - interval '4 days',
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    now() - interval '5 days', now() - interval '5 days', false
  );

insert into public.business_members (business_id, user_id, role)
values
  ('51700000-0000-4000-8000-000000000001', '51700000-0000-4000-8000-000000000101', 'owner'),
  ('51700000-0000-4000-8000-000000000001', '51700000-0000-4000-8000-000000000102', 'staff');

insert into auth.identities (provider_id, user_id, identity_data, provider)
values
  ('apple-517-111', '51700000-0000-4000-8000-000000000111', '{}'::jsonb, 'apple'),
  ('google-517-201', '51700000-0000-4000-8000-000000000201', '{}'::jsonb, 'google');

insert into auth.sessions (id, user_id)
values
  ('51700000-0000-4000-8000-000000000901', '51700000-0000-4000-8000-000000000201');

-- Invitations covering unbound-user protection, ON DELETE SET NULL, and 90-day retention
insert into public.business_invitations (
  id, business_id, email, role, token_hash,
  invited_by, last_sent_by, last_sent_at, accepted_by, accepted_at, revoked_at,
  created_at, expires_at
)
values
  -- 401: pending unexpired google invite -> KEPT (protects user 107)
  (
    '51700000-0000-4000-8000-000000000401', '51700000-0000-4000-8000-000000000001',
    'pending.google@example.test', 'manager', repeat('a', 64),
    '51700000-0000-4000-8000-000000000101', null, null, null, null, null,
    now() - interval '1 day', now() + interval '6 days'
  ),
  -- 402: pending unexpired email invite -> KEPT (protects user 108)
  (
    '51700000-0000-4000-8000-000000000402', '51700000-0000-4000-8000-000000000001',
    'pending.email@example.test', 'staff', repeat('b', 64),
    '51700000-0000-4000-8000-000000000101', null, null, null, null, null,
    now() - interval '1 day', now() + interval '6 days'
  ),
  -- 403: recently expired (1 min ago) -> KEPT (<90d), does NOT protect user 204
  (
    '51700000-0000-4000-8000-000000000403', '51700000-0000-4000-8000-000000000001',
    'del.email.expired.invite@example.test', 'staff', repeat('c', 64),
    '51700000-0000-4000-8000-000000000101', null, null, null, null, null,
    now() - interval '8 days', now() - interval '1 minute'
  ),
  -- 404: recently revoked (1 hour ago, expiry future) -> KEPT (<90d), does NOT protect user 205
  (
    '51700000-0000-4000-8000-000000000404', '51700000-0000-4000-8000-000000000001',
    'del.email.revoked.invite@example.test', 'staff', repeat('d', 64),
    '51700000-0000-4000-8000-000000000101', null, null, null, null, now() - interval '1 hour',
    now() - interval '2 days', now() + interval '5 days'
  ),
  -- 405: recently accepted (4 days ago) -> KEPT (<90d), does NOT protect user 206
  (
    '51700000-0000-4000-8000-000000000405', '51700000-0000-4000-8000-000000000001',
    'del.email.accepted.invite@example.test', 'staff', repeat('e', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    '51700000-0000-4000-8000-000000000206', now() - interval '4 days', null,
    now() - interval '5 days', now() + interval '2 days'
  ),
  -- 406: recent accepted invitation referencing doomed user 201 on all 3 FK columns -> KEPT with FKs set NULL
  (
    '51700000-0000-4000-8000-000000000406', '51700000-0000-4000-8000-000000000001',
    'fk.check.517@example.test', 'manager', repeat('f', 64),
    '51700000-0000-4000-8000-000000000201',
    '51700000-0000-4000-8000-000000000201', now() - interval '1 day',
    '51700000-0000-4000-8000-000000000201', now() - interval '1 day', null,
    now() - interval '2 days', now() + interval '5 days'
  ),
  -- 407: accepted > 90 days ago -> DELETED
  (
    '51700000-0000-4000-8000-000000000407', '51700000-0000-4000-8000-000000000001',
    'ret.accepted.old@example.test', 'staff', repeat('1', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    '51700000-0000-4000-8000-000000000101', now() - interval '90 days 1 minute', null,
    now() - interval '100 days', now() - interval '89 days'
  ),
  -- 408: revoked > 90 days ago -> DELETED
  (
    '51700000-0000-4000-8000-000000000408', '51700000-0000-4000-8000-000000000001',
    'ret.revoked.old@example.test', 'staff', repeat('2', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    null, null, now() - interval '90 days 1 minute',
    now() - interval '100 days', now() - interval '89 days'
  ),
  -- 409: expired > 90 days ago -> DELETED
  (
    '51700000-0000-4000-8000-000000000409', '51700000-0000-4000-8000-000000000001',
    'ret.expired.old@example.test', 'staff', repeat('3', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    null, null, null,
    now() - interval '100 days', now() - interval '90 days 1 minute'
  ),
  -- 410: accepted exactly 90 days ago -> KEPT
  (
    '51700000-0000-4000-8000-000000000410', '51700000-0000-4000-8000-000000000001',
    'ret.accepted.90d@example.test', 'staff', repeat('4', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    '51700000-0000-4000-8000-000000000101', now() - interval '90 days', null,
    now() - interval '95 days', now() - interval '88 days'
  ),
  -- 411: revoked exactly 90 days ago -> KEPT
  (
    '51700000-0000-4000-8000-000000000411', '51700000-0000-4000-8000-000000000001',
    'ret.revoked.90d@example.test', 'staff', repeat('5', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    null, null, now() - interval '90 days',
    now() - interval '95 days', now() - interval '88 days'
  ),
  -- 412: expired exactly 90 days ago -> KEPT
  (
    '51700000-0000-4000-8000-000000000412', '51700000-0000-4000-8000-000000000001',
    'ret.expired.90d@example.test', 'staff', repeat('6', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    null, null, null,
    now() - interval '97 days', now() - interval '90 days'
  ),
  -- 413: expired 95 days ago but revoked 10 days ago -> KEPT
  (
    '51700000-0000-4000-8000-000000000413', '51700000-0000-4000-8000-000000000001',
    'ret.revoked.recent.expired@example.test', 'staff', repeat('7', 64),
    '51700000-0000-4000-8000-000000000101', null, null,
    null, null, now() - interval '10 days',
    now() - interval '102 days', now() - interval '95 days'
  );

-- Beta feedback fixtures
insert into public.beta_feedback (
  id, created_at, surface, path, locale, business_id, member_user_id, message, attachment_paths
)
values
  -- 301: > 180 days old with 2 listed screenshots -> DELETED along with screenshots
  (
    '51700000-0000-4000-8000-000000000301',
    now() - interval '180 days 1 minute',
    'manager', '/manage', 'en',
    '51700000-0000-4000-8000-000000000001',
    null,
    'Old feedback past 180 days retention window',
    array[
      '51700000-0000-4000-8000-000000000301/shot1.png',
      '51700000-0000-4000-8000-000000000301/shot2.png'
    ]
  ),
  -- 302: exact 180 days boundary -> KEPT with listed screenshot
  (
    '51700000-0000-4000-8000-000000000302',
    now() - interval '180 days',
    'manager', '/manage', 'en',
    '51700000-0000-4000-8000-000000000001',
    null,
    'Exact 180 day boundary feedback kept intact',
    array['51700000-0000-4000-8000-000000000302/kept.png']
  ),
  -- 303: recent feedback referencing doomed user 201 -> KEPT with member_user_id set NULL
  (
    '51700000-0000-4000-8000-000000000303',
    now() - interval '1 day',
    'manager', '/manage', 'en',
    '51700000-0000-4000-8000-000000000001',
    '51700000-0000-4000-8000-000000000201',
    'Recent feedback checking member_user_id set null',
    '{}'::text[]
  );

-- Storage objects: avatars, product image owned by doomed user, feedback screenshots & orphans
insert into storage.objects (bucket_id, name, owner, created_at)
values
  -- Avatars
  (
    'manager-avatars',
    '51700000-0000-4000-8000-000000000201/avatar.webp',
    '51700000-0000-4000-8000-000000000201',
    now() - interval '72 hours'
  ),
  (
    'manager-avatars',
    '51700000-0000-4000-8000-000000000101/avatar.webp',
    '51700000-0000-4000-8000-000000000101',
    now() - interval '10 days'
  ),
  -- Product image owned by doomed user -> MUST NEVER be deleted
  (
    'product-images',
    '51700000-0000-4000-8000-000000000001/product-517.webp',
    '51700000-0000-4000-8000-000000000201',
    now() - interval '10 days'
  ),
  -- Feedback 301 (>180d) screenshots (including an extra object under its folder) -> DELETED
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000301/shot1.png',
    null,
    now() - interval '180 days'
  ),
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000301/shot2.png',
    null,
    now() - interval '180 days'
  ),
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000301/extra.png',
    null,
    now() - interval '2 hours'
  ),
  -- Feedback 302 (boundary) screenshots: listed kept vs unlisted old orphan vs unlisted recent
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000302/kept.png',
    null,
    now() - interval '180 days'
  ),
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000302/unlisted_old.png',
    null,
    now() - interval '1 day 1 minute'
  ),
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000302/unlisted_recent.png',
    null,
    now() - interval '12 hours'
  ),
  -- Orphan screenshots without live feedback row / malformed path
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000399/missing_old.png',
    null,
    now() - interval '1 day 1 minute'
  ),
  (
    'feedback-screenshots',
    'not-a-uuid/malformed_old.png',
    null,
    now() - interval '1 day 1 minute'
  ),
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000399/missing_exact_1d.png',
    null,
    now() - interval '1 day'
  ),
  (
    'feedback-screenshots',
    '51700000-0000-4000-8000-000000000399/missing_recent.png',
    null,
    now() - interval '23 hours'
  );

create temporary table purge_test_results (
  step text primary key,
  payload jsonb not null
) on commit drop;

insert into purge_test_results (step, payload)
values ('main', public.purge_unbound_accounts());

-- =========================================================================
-- 3. Summary & GUC restoration assertions
-- =========================================================================

select ok(
  (
    select jsonb_typeof(payload) = 'object'
      and payload ?& array[
        'unbound_users_deleted',
        'avatar_objects_deleted',
        'beta_feedback_deleted',
        'feedback_screenshots_deleted',
        'orphan_screenshots_deleted',
        'invitations_deleted',
        'batch_limit',
        'executed_at'
      ]
    from purge_test_results where step = 'main'
  ),
  'purge_unbound_accounts returns expected summary keys'
);

select ok(
  (
    select (payload->>'unbound_users_deleted')::int >= 6
      and (payload->>'avatar_objects_deleted')::int >= 1
      and (payload->>'beta_feedback_deleted')::int >= 1
      and (payload->>'feedback_screenshots_deleted')::int >= 3
      and (payload->>'orphan_screenshots_deleted')::int >= 3
      and (payload->>'invitations_deleted')::int >= 3
    from purge_test_results where step = 'main'
  ),
  'summary reports at least the expected deleted counts across every category'
);

select is(
  (select (payload->>'batch_limit')::int from purge_test_results where step = 'main'),
  500,
  'default batch limit is 500'
);

select is(
  coalesce(nullif(current_setting('storage.allow_delete_query', true), ''), 'false'),
  'false',
  'storage.allow_delete_query is restored after purge'
);

-- =========================================================================
-- 4. Kept user assertions (14 cases)
-- =========================================================================

select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000101'), true, 'kept: member google user');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000102'), true, 'kept: member email user even when unconfirmed');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000103'), true, 'kept: unbound recent signup (<72h)');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000104'), true, 'kept: unbound exact 72h signup boundary');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000105'), true, 'kept: unbound old signup with recent sign-in (<72h)');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000106'), true, 'kept: unbound old signup with exact 72h sign-in boundary');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000107'), true, 'kept: unbound google with pending unexpired invite (lower/btrim match)');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000108'), true, 'kept: unbound unconfirmed email with pending unexpired invite');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000109'), true, 'kept: other provider (apple)');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000110'), true, 'kept: hybrid providers array containing github');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000111'), true, 'kept: google metadata with non-google/email auth.identities row');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000112'), true, 'kept: empty provider metadata');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000113'), true, 'kept: is_anonymous=true even with email metadata');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000114'), true, 'kept: provider=anonymous metadata');

-- =========================================================================
-- 5. Deleted users, cascades, set-null FKs & avatars (13 assertions)
-- =========================================================================

select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000201'), false, 'deleted: old unbound google user');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000202'), false, 'deleted: old unbound google (providers array only)');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000203'), false, 'deleted: old unbound unconfirmed email user');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000204'), false, 'deleted: old unbound email whose invitation expired');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000205'), false, 'deleted: old unbound email whose invitation was revoked');
select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000206'), false, 'deleted: old unbound email whose invitation was accepted before removal');

select is(exists (select 1 from auth.identities where user_id = '51700000-0000-4000-8000-000000000201'), false, 'cascaded auth.identities delete for purged user');
select is(exists (select 1 from auth.sessions where user_id = '51700000-0000-4000-8000-000000000201'), false, 'cascaded auth.sessions delete for purged user');

select ok(
  exists (
    select 1
    from public.business_invitations
    where id = '51700000-0000-4000-8000-000000000406'
      and invited_by is null
      and last_sent_by is null
      and accepted_by is null
  ),
  'recent invitation preserved with invited_by/last_sent_by/accepted_by set null after user purge'
);

select ok(
  exists (
    select 1
    from public.beta_feedback
    where id = '51700000-0000-4000-8000-000000000303'
      and member_user_id is null
  ),
  'recent beta_feedback preserved with member_user_id set null after user purge'
);

select is(
  exists (
    select 1 from storage.objects
    where bucket_id = 'manager-avatars' and name = '51700000-0000-4000-8000-000000000201/avatar.webp'
  ),
  false,
  'purged user avatar object deleted from manager-avatars'
);

select is(
  exists (
    select 1 from storage.objects
    where bucket_id = 'manager-avatars' and name = '51700000-0000-4000-8000-000000000101/avatar.webp'
  ),
  true,
  'kept member avatar object preserved in manager-avatars'
);

select is(
  exists (
    select 1 from storage.objects
    where bucket_id = 'product-images' and name = '51700000-0000-4000-8000-000000000001/product-517.webp'
  ),
  true,
  'product-images object owned by purged user is untouched'
);

-- =========================================================================
-- 6. Beta feedback & screenshot retention / orphan cleanup (10 assertions)
-- =========================================================================

select is(exists (select 1 from public.beta_feedback where id = '51700000-0000-4000-8000-000000000301'), false, 'deleted: beta_feedback > 180 days');
select is(
  (
    select count(*)::int from storage.objects
    where bucket_id = 'feedback-screenshots' and name like '51700000-0000-4000-8000-000000000301/%'
  ),
  0,
  'deleted: all feedback-screenshots objects for purged >180d feedback'
);
select is(exists (select 1 from public.beta_feedback where id = '51700000-0000-4000-8000-000000000302'), true, 'kept: beta_feedback at exact 180d boundary');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000302/kept.png'), true, 'kept: listed screenshot on kept 180d boundary feedback');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000302/unlisted_old.png'), false, 'deleted: unlisted feedback screenshot older than 1 day');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000302/unlisted_recent.png'), true, 'kept: unlisted feedback screenshot within 1 day grace period');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000399/missing_old.png'), false, 'deleted: orphan screenshot with missing feedback row > 1 day');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = 'not-a-uuid/malformed_old.png'), false, 'deleted: malformed orphan screenshot path > 1 day without uuid cast error');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000399/missing_exact_1d.png'), true, 'kept: orphan screenshot at exact 1 day boundary');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000399/missing_recent.png'), true, 'kept: orphan screenshot within 1 day grace period');

-- =========================================================================
-- 7. Business invitations 90-day retention (12 assertions)
-- =========================================================================

select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000401'), true, 'kept: pending google invitation');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000402'), true, 'kept: pending email invitation');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000403'), true, 'kept: recently expired invitation (<90d)');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000404'), true, 'kept: recently revoked invitation (<90d)');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000405'), true, 'kept: recently accepted invitation (<90d)');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000407'), false, 'deleted: accepted invitation > 90 days');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000408'), false, 'deleted: revoked invitation > 90 days');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000409'), false, 'deleted: expired invitation > 90 days');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000410'), true, 'kept: accepted exact 90d boundary');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000411'), true, 'kept: revoked exact 90d boundary');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000412'), true, 'kept: expired exact 90d boundary');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000413'), true, 'kept: expired 95d ago but revoked only 10d ago');

-- =========================================================================
-- 8. Batch limit determinism with 1990-01-01..1990-01-03 fixtures (9 assertions)
-- =========================================================================

insert into auth.users (
  id, aud, role, email, encrypted_password,
  email_confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, is_anonymous
)
values
  (
    '51700000-0000-4000-8000-000000000501', 'authenticated', 'authenticated',
    'batch1.517@example.test', '',
    '1990-01-01 00:00:00+00', null,
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    '1990-01-01 00:00:00+00', '1990-01-01 00:00:00+00', false
  ),
  (
    '51700000-0000-4000-8000-000000000502', 'authenticated', 'authenticated',
    'batch2.517@example.test', '',
    '1990-01-02 00:00:00+00', null,
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    '1990-01-02 00:00:00+00', '1990-01-02 00:00:00+00', false
  ),
  (
    '51700000-0000-4000-8000-000000000503', 'authenticated', 'authenticated',
    'batch3.517@example.test', '',
    '1990-01-03 00:00:00+00', null,
    '{"provider":"google","providers":["google"]}'::jsonb, '{}'::jsonb,
    '1990-01-03 00:00:00+00', '1990-01-03 00:00:00+00', false
  );

insert into public.beta_feedback (
  id, created_at, surface, path, locale, business_id, message
)
values
  ('51700000-0000-4000-8000-000000000601', '1990-01-01 00:00:00+00', 'manager', '/manage', 'en', '51700000-0000-4000-8000-000000000001', 'Batch feedback 01 retention test'),
  ('51700000-0000-4000-8000-000000000602', '1990-01-02 00:00:00+00', 'manager', '/manage', 'en', '51700000-0000-4000-8000-000000000001', 'Batch feedback 02 retention test'),
  ('51700000-0000-4000-8000-000000000603', '1990-01-03 00:00:00+00', 'manager', '/manage', 'en', '51700000-0000-4000-8000-000000000001', 'Batch feedback 03 retention test');

insert into storage.objects (bucket_id, name, owner, created_at)
values
  ('feedback-screenshots', '51700000-0000-4000-8000-000000000699/batch_01.png', null, '1990-01-01 00:00:00+00'),
  ('feedback-screenshots', '51700000-0000-4000-8000-000000000699/batch_02.png', null, '1990-01-02 00:00:00+00'),
  ('feedback-screenshots', '51700000-0000-4000-8000-000000000699/batch_03.png', null, '1990-01-03 00:00:00+00');

insert into public.business_invitations (
  id, business_id, email, role, token_hash,
  invited_by, accepted_by, accepted_at, created_at, expires_at
)
values
  ('51700000-0000-4000-8000-000000000701', '51700000-0000-4000-8000-000000000001', 'batch1.inv@example.test', 'staff', repeat('a', 63) || '1', '51700000-0000-4000-8000-000000000101', '51700000-0000-4000-8000-000000000101', '1990-01-01 00:00:00+00', '1989-12-30 00:00:00+00', '1990-01-06 00:00:00+00'),
  ('51700000-0000-4000-8000-000000000702', '51700000-0000-4000-8000-000000000001', 'batch2.inv@example.test', 'staff', repeat('a', 63) || '2', '51700000-0000-4000-8000-000000000101', '51700000-0000-4000-8000-000000000101', '1990-01-02 00:00:00+00', '1989-12-31 00:00:00+00', '1990-01-07 00:00:00+00'),
  ('51700000-0000-4000-8000-000000000703', '51700000-0000-4000-8000-000000000001', 'batch3.inv@example.test', 'staff', repeat('a', 63) || '3', '51700000-0000-4000-8000-000000000101', '51700000-0000-4000-8000-000000000101', '1990-01-03 00:00:00+00', '1990-01-01 00:00:00+00', '1990-01-08 00:00:00+00');

insert into purge_test_results (step, payload)
values ('batch1', public.purge_unbound_accounts(2));

select ok(
  (
    select (payload->>'unbound_users_deleted')::int = 2
      and (payload->>'beta_feedback_deleted')::int = 2
      and (payload->>'orphan_screenshots_deleted')::int = 2
      and (payload->>'invitations_deleted')::int = 2
      and (payload->>'batch_limit')::int = 2
    from purge_test_results where step = 'batch1'
  ),
  'batch limit 2 caps each category delete at 2 rows per run'
);

select ok(
  not exists (select 1 from auth.users where id in ('51700000-0000-4000-8000-000000000501', '51700000-0000-4000-8000-000000000502'))
  and exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000503'),
  'batch 1 deletes oldest 2 unbound users and leaves 3rd'
);

select ok(
  not exists (select 1 from public.beta_feedback where id in ('51700000-0000-4000-8000-000000000601', '51700000-0000-4000-8000-000000000602'))
  and exists (select 1 from public.beta_feedback where id = '51700000-0000-4000-8000-000000000603'),
  'batch 1 deletes oldest 2 beta_feedback rows and leaves 3rd'
);

select ok(
  not exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name in ('51700000-0000-4000-8000-000000000699/batch_01.png', '51700000-0000-4000-8000-000000000699/batch_02.png'))
  and exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000699/batch_03.png'),
  'batch 1 deletes oldest 2 orphan screenshots and leaves 3rd'
);

select ok(
  not exists (select 1 from public.business_invitations where id in ('51700000-0000-4000-8000-000000000701', '51700000-0000-4000-8000-000000000702'))
  and exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000703'),
  'batch 1 deletes oldest 2 expired/terminal invitations and leaves 3rd'
);

insert into purge_test_results (step, payload)
values ('batch2', public.purge_unbound_accounts(2));

select is(exists (select 1 from auth.users where id = '51700000-0000-4000-8000-000000000503'), false, 'batch 2 deletes remaining unbound user');
select is(exists (select 1 from public.beta_feedback where id = '51700000-0000-4000-8000-000000000603'), false, 'batch 2 deletes remaining beta_feedback');
select is(exists (select 1 from storage.objects where bucket_id = 'feedback-screenshots' and name = '51700000-0000-4000-8000-000000000699/batch_03.png'), false, 'batch 2 deletes remaining orphan screenshot');
select is(exists (select 1 from public.business_invitations where id = '51700000-0000-4000-8000-000000000703'), false, 'batch 2 deletes remaining terminal invitation');

select * from finish();

rollback;
