-- pgTAP: business-images bucket and storage RLS (#312).
begin;
create extension if not exists pgtap;
select plan(18);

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
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'bi_member@example.com', '', now(), '{}', '{}', now(), now()),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'bi_other@example.com', '', now(), '{}', '{}', now(), now())
on conflict (id) do nothing;

insert into public.businesses (id, name, slug, currency)
values
  ('10000000-0000-0000-0000-000000000001', 'Business A', 'bi-biz-a', 'EUR'),
  ('20000000-0000-0000-0000-000000000002', 'Business B', 'bi-biz-b', 'EUR')
on conflict (id) do nothing;

insert into public.business_members (id, business_id, user_id, role)
values ('ba000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner')
on conflict (business_id, user_id) do nothing;

insert into storage.objects (id, bucket_id, name, owner)
values
  ('ea000000-0000-0000-0000-0000000000a1', 'business-images', '10000000-0000-0000-0000-000000000001/logo-seed.webp', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('eb000000-0000-0000-0000-0000000000b1', 'business-images', '20000000-0000-0000-0000-000000000002/logo-seed.webp', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');

-- Bypass storage.protect_delete() so DELETE statements exercise the RLS policies directly.
set local storage.allow_delete_query = 'true';

select is((select public from storage.buckets where id = 'business-images'), true, 'bucket is public (storefront reads the logo by URL)');
select is((select file_size_limit from storage.buckets where id = 'business-images'), 5242880::bigint, 'bucket limit is 5 MB');
select is(
  (select allowed_mime_types from storage.buckets where id = 'business-images'),
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
  'bucket allows jpeg, png, webp, avif only'
);

-- anon: no listing, no writes
set local role anon;
select is((select count(*)::int from storage.objects where bucket_id = 'business-images'), 0, 'anon cannot list objects');
select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ea000000-0000-0000-0000-0000000000a2', 'business-images', '10000000-0000-0000-0000-000000000001/logo-anon.webp')$$,
  '42501', null, 'anon is denied insert'
);
with d as (
  delete from storage.objects
  where id = 'ea000000-0000-0000-0000-0000000000a1'
  returning id
)
select is((select count(*)::int from d), 0, 'anon is denied delete');

-- member of business A
set local role authenticated;
set local "request.jwt.claim.sub" = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set local "request.jwt.claims" = '{"sub": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "authenticated"}';

select is((select count(*)::int from storage.objects where bucket_id = 'business-images'), 1, 'member sees only own business objects');
select lives_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ea000000-0000-0000-0000-0000000000a3', 'business-images', '10000000-0000-0000-0000-000000000001/logo-new.webp')$$,
  'member can insert under own folder'
);
select lives_ok(
  $$update storage.objects set name = '10000000-0000-0000-0000-000000000001/logo-v2.webp' where id = 'ea000000-0000-0000-0000-0000000000a3'$$,
  'member can update (rename) object in own folder'
);
select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ea000000-0000-0000-0000-0000000000a4', 'business-images', '20000000-0000-0000-0000-000000000002/logo-x.webp')$$,
  '42501', null, 'member is denied insert under another business folder'
);
select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ea000000-0000-0000-0000-0000000000a5', 'business-images', 'logo-root.webp')$$,
  '42501', null, 'member is denied insert at bucket root'
);

with d as (
  delete from storage.objects
  where id = 'ea000000-0000-0000-0000-0000000000a3'
  returning id
)
select is((select count(*)::int from d), 1, 'member can delete own business object');

with d as (
  delete from storage.objects
  where id = 'eb000000-0000-0000-0000-0000000000b1'
  returning id
)
select is((select count(*)::int from d), 0, 'member is denied delete of another business object');

with updated as (
  update storage.objects
  set metadata = '{"tampered":true}'::jsonb
  where id = 'eb000000-0000-0000-0000-0000000000b1'
  returning id
)
select is((select count(*)::int from updated), 0, 'member is denied update of another business object');

-- user without membership
set local "request.jwt.claim.sub" = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
set local "request.jwt.claims" = '{"sub": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "role": "authenticated"}';

select is((select count(*)::int from storage.objects where bucket_id = 'business-images'), 0, 'non-member cannot list objects');
select throws_ok(
  $$insert into storage.objects (id, bucket_id, name) values ('ea000000-0000-0000-0000-0000000000a6', 'business-images', '10000000-0000-0000-0000-000000000001/logo-evil.webp')$$,
  '42501', null, 'non-member is denied insert into business A folder'
);

with d as (
  delete from storage.objects
  where id = 'ea000000-0000-0000-0000-0000000000a1'
  returning id
)
select is((select count(*)::int from d), 0, 'non-member is denied delete of business A object');

reset role;
select is(
  (select count(*)::int from storage.objects where id in ('ea000000-0000-0000-0000-0000000000a1', 'eb000000-0000-0000-0000-0000000000b1')),
  2,
  'denied deletes left both businesses seed objects intact'
);

select * from finish();
rollback;
