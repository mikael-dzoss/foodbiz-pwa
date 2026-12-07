-- ============================================================================
-- Test Suite: analytics_events.test.sql
-- Description: pgTAP coverage for analytics_events table RLS, privileges,
--              indexes, CHECK constraints, record_analytics_event SECURITY
--              DEFINER RPC (anon & authenticated, sanitisation, membership
--              checks, per-business and global rate caps), and multi-batch
--              13-month retention purge (#110).
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(69);

-- Clean analytics rate-limit baseline inside rollback transaction.
delete from public.rate_limit_attempts
where bucket in ('analytics_business', 'analytics_global');

-- Seed users and businesses (as migration role).
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'an-member@example.com', '', now(), '{}', '{}', now(), now()),
  ('a2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'an-nonmember@example.com', '', now(), '{}', '{}', now(), now());

insert into public.businesses (id, name, slug, currency)
values
  ('ab000000-0000-4000-8000-000000000001', 'Analytics Biz A', 'analytics-biz-a', 'EUR'),
  ('ab000000-0000-4000-8000-000000000002', 'Analytics Biz B', 'analytics-biz-b', 'EUR');

insert into public.business_members (id, business_id, user_id, role)
values
  ('ac000000-0000-4000-8000-000000000001', 'ab000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'manager');

-- ----------------------------------------------------------------------------
-- 1-11. Table RLS, zero API policies, privileges, indexes, function metadata
-- ----------------------------------------------------------------------------
select ok(
  (select c.relrowsecurity
   from pg_catalog.pg_class c
   where c.oid = 'public.analytics_events'::regclass),
  'analytics_events has RLS enabled'
);

select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'analytics_events'),
  0,
  'analytics_events defines no RLS policies for anon or authenticated (default deny)'
);

select table_privs_are('public', 'analytics_events', 'anon', '{}'::name[], 'anon holds zero privileges on analytics_events');
select table_privs_are('public', 'analytics_events', 'authenticated', '{}'::name[], 'authenticated holds zero privileges on analytics_events');
select table_privs_are(
  'public', 'analytics_events', 'service_role',
  array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'service_role holds DML privileges on analytics_events for owner queries and purge'
);

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'analytics_events'
      and indexname = 'idx_analytics_events_business_kind_occurred'
  ),
  'idx_analytics_events_business_kind_occurred index exists'
);

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'analytics_events'
      and indexname = 'idx_analytics_events_occurred_at'
  ),
  'idx_analytics_events_occurred_at index exists'
);

select ok(
  exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'record_analytics_event'
      and p.prosecdef is true
      and p.provolatile = 'v'
      and 'search_path=""' = any(p.proconfig)
  ),
  'record_analytics_event is SECURITY DEFINER, VOLATILE, with empty search_path'
);

select ok(
  has_function_privilege('anon', 'public.record_analytics_event(text,text,text,uuid,text,text,text,text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.record_analytics_event(text,text,text,uuid,text,text,text,text)', 'EXECUTE'),
  'anon and authenticated can execute record_analytics_event'
);

select ok(
  not has_function_privilege('service_role', 'public.record_analytics_event(text,text,text,uuid,text,text,text,text)', 'EXECUTE'),
  'service_role does not hold EXECUTE on record_analytics_event'
);

select ok(
  not exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.record_analytics_event(text,text,text,uuid,text,text,text,text)'::regprocedure
      and a.privilege_type = 'EXECUTE'
      and a.grantee = 0
  ),
  'record_analytics_event is not executable by PUBLIC'
);

-- ----------------------------------------------------------------------------
-- 12-19. Direct table DML denied for anon and authenticated
-- ----------------------------------------------------------------------------
set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok('select * from public.analytics_events', '42501', null, 'anon cannot select analytics_events');
select throws_ok(
  $$insert into public.analytics_events (kind, surface, path) values ('page_view', 'storefront', '/en')$$,
  '42501', null, 'anon cannot insert into analytics_events directly'
);
select throws_ok($$update public.analytics_events set path = '/fr'$$, '42501', null, 'anon cannot update analytics_events');
select throws_ok('delete from public.analytics_events', '42501', null, 'anon cannot delete from analytics_events');

reset role;
set local role authenticated;
set local "request.jwt.claim.sub" = 'a1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "a1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok('select * from public.analytics_events', '42501', null, 'authenticated cannot select analytics_events');
select throws_ok(
  $$insert into public.analytics_events (kind, surface, path) values ('page_view', 'manager', '/manage')$$,
  '42501', null, 'authenticated cannot insert into analytics_events directly'
);
select throws_ok($$update public.analytics_events set path = '/manage/orders'$$, '42501', null, 'authenticated cannot update analytics_events');
select throws_ok('delete from public.analytics_events', '42501', null, 'authenticated cannot delete from analytics_events');

-- ----------------------------------------------------------------------------
-- 20-29. Valid RPC calls & table CHECK mirrors
-- ----------------------------------------------------------------------------
reset role;
create temp table t_an_refs (label text primary key, id uuid);
grant select, insert on table t_an_refs to anon, authenticated;

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

insert into t_an_refs (label, id)
values (
  'anon_sf_pv',
  public.record_analytics_event(
    'page_view',
    'storefront',
    '  /en/order/[token]  ',
    'ab000000-0000-4000-8000-000000000001',
    null,
    'en',
    'Google.COM',
    'mobile'
  )
);

insert into t_an_refs (label, id)
values (
  'anon_login_pv',
  public.record_analytics_event(
    'page_view',
    'manager',
    '/manage/invite/accept',
    null,
    null,
    'fr',
    '   ',
    'desktop'
  )
);

select lives_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/order/[token]')$$,
  'allows unlocalized /order/[token] template'
);

select lives_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/fr/order/[token]/confirmed')$$,
  'allows localized /fr/order/[token]/confirmed template'
);

select lives_ok(
  $$select public.record_analytics_event('page_view', 'manager', '/manage/invite/[token]')$$,
  'allows /manage/invite/[token] template'
);

select throws_ok(
  $$select public.record_analytics_event('page_view', 'manager', '/manage', 'ab000000-0000-4000-8000-000000000001')$$,
  '42501', 'ANALYTICS_FORBIDDEN: manager analytics requires business membership',
  'anon cannot record manager event with a business_id'
);

reset role;
select is(
  (
    select kind || '|' || surface || '|' || path || '|' || coalesce(locale, '') || '|' || coalesce(referrer_host, '') || '|' || coalesce(device_class, '')
    from public.analytics_events
    where id = (select id from t_an_refs where label = 'anon_sf_pv')
  ),
  'page_view|storefront|/en/order/[token]|en|google.com|mobile',
  'anon storefront page_view stores trimmed path, lowercased referrer_host, and device_class'
);

select is(
  (
    select coalesce(business_id::text, 'NULL') || '|' || coalesce(referrer_host, 'NULL')
    from public.analytics_events
    where id = (select id from t_an_refs where label = 'anon_login_pv')
  ),
  'NULL|NULL',
  'anon manager invite/accept page_view stores null business_id and normalizes blank referrer_host to null'
);

-- Table CHECK mirrors reject direct unsafe inserts even by privileged roles.
select throws_ok(
  $$insert into public.analytics_events (kind, surface, path) values ('page_view', 'storefront', '/en/order/rawtoken')$$,
  '23514', null,
  'table CHECK rejects raw order token path'
);

select throws_ok(
  $$insert into public.analytics_events (kind, surface, path, feature_key) values ('feature_interest', 'manager', '/manage', 'BadKey!')$$,
  '23514', null,
  'table CHECK rejects invalid feature_key characters'
);

select throws_ok(
  $$insert into public.analytics_events (kind, surface, path, referrer_host) values ('page_view', 'storefront', '/en', 'user@example.com')$$,
  '23514', null,
  'table CHECK rejects referrer_host with @'
);

set local role authenticated;
set local "request.jwt.claim.sub" = 'a1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "a1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

insert into t_an_refs (label, id)
values (
  'member_fi',
  public.record_analytics_event(
    'feature_interest',
    'manager',
    '/manage/orders',
    'ab000000-0000-4000-8000-000000000001',
    'orders.export',
    'en',
    null,
    'desktop'
  )
);

set local "request.jwt.claim.sub" = 'a2000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub": "a2000000-0000-4000-8000-000000000002", "role": "authenticated"}';

select throws_ok(
  $$select public.record_analytics_event('feature_interest', 'manager', '/manage/orders', 'ab000000-0000-4000-8000-000000000001', 'orders.export')$$,
  '42501', 'ANALYTICS_FORBIDDEN: manager analytics requires business membership',
  'non-member authenticated user cannot record manager event for a business'
);

select lives_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', 'ab000000-0000-4000-8000-000000000001')$$,
  'non-member authenticated user can record storefront event'
);

reset role;
select is(
  (
    select kind || '|' || surface || '|' || feature_key || '|' || business_id::text
    from public.analytics_events
    where id = (select id from t_an_refs where label = 'member_fi')
  ),
  'feature_interest|manager|orders.export|ab000000-0000-4000-8000-000000000001',
  'authenticated member records feature_interest event with feature_key and business_id'
);

select ok(
  (select id is not null and occurred_at is not null from public.analytics_events where id = (select id from t_an_refs where label = 'member_fi')),
  'analytics_events populates id and occurred_at defaults'
);

-- ----------------------------------------------------------------------------
-- 35-59. RPC sanitisation, validation, and unknown business rejections
-- ----------------------------------------------------------------------------
set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select public.record_analytics_event('click', 'storefront', '/en')$$,
  '22023', 'ANALYTICS_INVALID: invalid kind',
  'rejects invalid kind'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'admin', '/en')$$,
  '22023', 'ANALYTICS_INVALID: invalid surface',
  'rejects invalid surface'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', null)$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects null path'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', 'en/cart')$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects path without leading slash'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '//evil.example/en')$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects protocol-relative or double-slash path'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en/cart?foo=1')$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects path containing query string'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en/cart#sec')$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects path containing hash fragment'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en/with space')$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects path containing whitespace'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/' || repeat('a', 512))$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects path longer than 512 chars'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en' || chr(10))$$,
  '22023', 'ANALYTICS_INVALID: invalid path',
  'rejects path containing control characters'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/order/secret123')$$,
  '22023', 'ANALYTICS_INVALID: raw token paths are not permitted',
  'rejects raw unlocalized /order/<token> path'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en/order/secret123')$$,
  '22023', 'ANALYTICS_INVALID: raw token paths are not permitted',
  'rejects raw localized /en/order/<token> path'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/fr/order/secret123/confirmed')$$,
  '22023', 'ANALYTICS_INVALID: raw token paths are not permitted',
  'rejects raw /fr/order/<token>/confirmed path'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'manager', '/manage/invite/0123456789abcdef')$$,
  '22023', 'ANALYTICS_INVALID: raw token paths are not permitted',
  'rejects raw /manage/invite/<token> path'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'manager', '/manage/invite/ACCEPT')$$,
  '22023', 'ANALYTICS_INVALID: raw token paths are not permitted',
  'rejects non-canonical /manage/invite/ACCEPT path'
);
select throws_ok(
  $$select public.record_analytics_event('feature_interest', 'storefront', '/en', null, null)$$,
  '22023', 'ANALYTICS_INVALID: feature_key is required for feature_interest',
  'rejects feature_interest without feature_key'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', null, 'orders.export')$$,
  '22023', 'ANALYTICS_INVALID: feature_key must be null for page_view',
  'rejects page_view with non-null feature_key'
);
select throws_ok(
  $$select public.record_analytics_event('feature_interest', 'storefront', '/en', null, 'Orders.Export')$$,
  '22023', 'ANALYTICS_INVALID: invalid feature_key',
  'rejects feature_key with uppercase letters'
);
select throws_ok(
  $$select public.record_analytics_event('feature_interest', 'storefront', '/en', null, 'orders/export')$$,
  '22023', 'ANALYTICS_INVALID: invalid feature_key',
  'rejects feature_key with disallowed characters'
);
select throws_ok(
  $$select public.record_analytics_event('feature_interest', 'storefront', '/en', null, repeat('k', 129))$$,
  '22023', 'ANALYTICS_INVALID: invalid feature_key',
  'rejects feature_key longer than 128 chars'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', null, null, 'de')$$,
  '22023', 'ANALYTICS_INVALID: invalid locale',
  'rejects unsupported locale'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', null, null, 'en', 'user@example.com')$$,
  '22023', 'ANALYTICS_INVALID: invalid referrer_host',
  'rejects referrer_host containing @'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', null, null, 'en', 'example.com:8080')$$,
  '22023', 'ANALYTICS_INVALID: invalid referrer_host',
  'rejects referrer_host containing port'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', null, null, 'en', 'example.com/path')$$,
  '22023', 'ANALYTICS_INVALID: invalid referrer_host',
  'rejects referrer_host containing path'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', null, null, 'en', repeat('a', 254))$$,
  '22023', 'ANALYTICS_INVALID: invalid referrer_host',
  'rejects referrer_host longer than 253 chars'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', null, null, 'en', 'google.com', 'tablet')$$,
  '22023', 'ANALYTICS_INVALID: invalid device_class',
  'rejects invalid device_class'
);
select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', 'ab000000-0000-4000-8000-999999999999')$$,
  'P0002', 'ANALYTICS_BUSINESS_NOT_FOUND: unknown business',
  'rejects unknown business_id'
);

-- ----------------------------------------------------------------------------
-- 60-64. DB rate caps: per-business (2000/10m) and global (4000/10m)
-- ----------------------------------------------------------------------------
reset role;
delete from public.rate_limit_attempts
where bucket in ('analytics_business', 'analytics_global');

insert into public.rate_limit_attempts (bucket, key_hash, created_at)
select
  'analytics_business',
  public.rate_limit_key('ab000000-0000-4000-8000-000000000001', ''),
  now() - interval '2 minutes'
from generate_series(1, 2000);

set local role anon;
set local "request.jwt.claim.sub" = '';
set local "request.jwt.claims" = '{"role": "anon"}';

select throws_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', 'ab000000-0000-4000-8000-000000000001')$$,
  'P0006', 'RATE_LIMITED: too many analytics events, try again later',
  '2001st event in 10 minutes for same business hits per-business rate limit'
);

select lives_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', 'ab000000-0000-4000-8000-000000000002')$$,
  'per-business rate limit on Business A does not block Business B'
);

reset role;
update public.rate_limit_attempts
set created_at = now() - interval '11 minutes'
where bucket = 'analytics_business';

set local role anon;
select lives_ok(
  $$select public.record_analytics_event('page_view', 'storefront', '/en', 'ab000000-0000-4000-8000-000000000001')$$,
  'expired per-business analytics attempts are pruned and allow new events'
);

reset role;
delete from public.rate_limit_attempts
where bucket in ('analytics_business', 'analytics_global');

insert into public.rate_limit_attempts (bucket, key_hash, created_at)
select
  'analytics_global',
  public.rate_limit_key('00000000-0000-0000-0000-000000000000', 'global'),
  now() - interval '2 minutes'
from generate_series(1, 4000);

set local role authenticated;
set local "request.jwt.claim.sub" = 'a1000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub": "a1000000-0000-4000-8000-000000000001", "role": "authenticated"}';

select throws_ok(
  $$select public.record_analytics_event('page_view', 'manager', '/manage', 'ab000000-0000-4000-8000-000000000001')$$,
  'P0006', 'RATE_LIMITED: too many analytics events, try again later',
  '4001st event in 10 minutes hits global rate limit with identical RATE_LIMITED error'
);

reset role;
delete from public.rate_limit_attempts
where bucket in ('analytics_business', 'analytics_global');

set local role anon;
select lives_ok(
  $$select public.record_analytics_event('page_view', 'manager', '/manage/login')$$,
  'anonymous manager login event succeeds when global rate limit is clear'
);

-- ----------------------------------------------------------------------------
-- 65-69. Multi-batch 13-month retention purge via purge_unbound_accounts()
-- ----------------------------------------------------------------------------
reset role;
delete from public.analytics_events;

-- Seed 5,005 expired rows (> 13 months old, requiring 2 batches of 5,000) + 1 recent row.
insert into public.analytics_events (occurred_at, kind, surface, business_id, path)
select
  now() - interval '13 months 1 day' - (n || ' seconds')::interval,
  'page_view',
  'storefront',
  'ab000000-0000-4000-8000-000000000001',
  '/en'
from generate_series(1, 5005) as n;

insert into public.analytics_events (id, occurred_at, kind, surface, business_id, path)
values (
  'ae000000-0000-4000-8000-000000000099',
  now() - interval '12 months',
  'page_view',
  'storefront',
  'ab000000-0000-4000-8000-000000000001',
  '/fr'
);

create temp table t_purge_out as
select public.purge_unbound_accounts(500) as payload;

select ok(
  (select payload ? 'analytics_events_deleted' from t_purge_out),
  'purge_unbound_accounts summary includes analytics_events_deleted'
);

select is(
  (select (payload->>'analytics_events_deleted')::int from t_purge_out),
  5005,
  'purge_unbound_accounts clears multiple 5,000-row batches in one call (5,005 expired rows)'
);

select is(
  (select count(*)::int from public.analytics_events where occurred_at < now() - interval '13 months'),
  0,
  'zero expired analytics_events rows remain after multi-batch purge'
);

select is(
  exists (select 1 from public.analytics_events where id = 'ae000000-0000-4000-8000-000000000099'),
  true,
  'recent analytics_events row (< 13 months) is retained'
);

select is(
  (select (public.purge_unbound_accounts(500)->>'analytics_events_deleted')::int),
  0,
  're-running purge_unbound_accounts reports 0 analytics_events_deleted'
);

select * from finish();

rollback;
