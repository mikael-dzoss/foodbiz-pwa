-- ============================================================================
-- Migration: 20260101000047_manager_profile.sql
-- Description: Per-manager profile editing: display name and private profile
--              photo stored on `business_members` (#369). Photos live in the
--              private `manager-avatars` bucket under `<auth.uid()>/<uuid>.<ext>`
--              and are rendered through short-lived signed URLs.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   drop policy if exists manager_avatars_delete_own on storage.objects;
--   drop policy if exists manager_avatars_update_own on storage.objects;
--   drop policy if exists manager_avatars_insert_own on storage.objects;
--   drop policy if exists manager_avatars_select_shared_business on storage.objects;
--   delete from storage.buckets where id = 'manager-avatars';
--   revoke execute on function public.can_read_manager_avatar(text) from authenticated;
--   drop function if exists public.can_read_manager_avatar(text);
--   revoke execute on function public.update_my_profile(uuid, text, text) from authenticated;
--   drop function if exists public.update_my_profile(uuid, text, text);
--   alter table public.business_members
--     drop constraint if exists business_members_avatar_path_check,
--     drop constraint if exists business_members_display_name_check;
--   alter table public.business_members drop column if exists avatar_path;
--   alter table public.business_members drop column if exists display_name;
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'manager-avatars',
  'manager-avatars',
  false,
  1048576, -- 1 MB (1 * 1024 * 1024)
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

set lock_timeout = '5s';

-- Separate ALTER TABLE statements so `scripts/db-types.mjs` parses every new column.
alter table public.business_members
  add column display_name text;

alter table public.business_members
  add column avatar_path text;

-- Mirrors `guestNameSchema` / `normalizeGuestName` (src/domain/guest.ts):
-- no C0/C1 control characters, trimmed, internal whitespace collapsed, Unicode NFC, 2–50 code points.
-- `avatar_path` stores only a private object path `<user_id>/<uuid>.<ext>` (never a URL).
alter table public.business_members
  add constraint business_members_display_name_check
    check (
      display_name is null
      or (
        display_name !~ '[\u0001-\u001F\u007F-\u009F]'
        and display_name = normalize(
          regexp_replace(regexp_replace(display_name, '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g'),
          NFC
        )
        and char_length(display_name) between 2 and 50
      )
    ),
  add constraint business_members_avatar_path_check
    check (
      avatar_path is null
      or (
        char_length(avatar_path) <= 255
        and left(avatar_path, 37) = user_id::text || '/'
        and substr(avatar_path, 38) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
      )
    );

-- Direct authenticated UPDATE on public.business_members stays revoked (migration 045).
-- Self-service profile writes go through this narrow SECURITY DEFINER RPC.
-- Passing NULL for p_display_name or p_avatar_path clears that column; empty strings or malformed
-- values raise SQLSTATE 22023.
create or replace function public.update_my_profile(
  p_business_id uuid,
  p_display_name text default null,
  p_avatar_path text default null
)
returns table(
  id uuid,
  business_id uuid,
  user_id uuid,
  role public.business_member_role,
  display_name text,
  avatar_path text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_display_name text := null;
begin
  if v_uid is null then
    raise insufficient_privilege using message = 'Authentication required';
  end if;

  if p_display_name is not null then
    if p_display_name ~ '[\u0001-\u001F\u007F-\u009F]' then
      raise exception using errcode = '22023', message = 'INVALID_DISPLAY_NAME';
    end if;

    v_display_name := normalize(
      pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(p_display_name, '^\s+|\s+$', '', 'g'),
        '\s+',
        ' ',
        'g'
      ),
      NFC
    );

    if pg_catalog.char_length(v_display_name) < 2
      or pg_catalog.char_length(v_display_name) > 50 then
      raise exception using errcode = '22023', message = 'INVALID_DISPLAY_NAME';
    end if;
  end if;

  if p_avatar_path is not null then
    if pg_catalog.char_length(p_avatar_path) > 255
      or pg_catalog.left(p_avatar_path, 37) <> v_uid::text || '/'
      or pg_catalog.substr(p_avatar_path, 38) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$' then
      raise exception using errcode = '22023', message = 'INVALID_AVATAR_PATH';
    end if;
  end if;

  return query
    update public.business_members as member
    set
      display_name = v_display_name,
      avatar_path = p_avatar_path
    where member.business_id = p_business_id
      and member.user_id = v_uid
    returning
      member.id,
      member.business_id,
      member.user_id,
      member.role,
      member.display_name,
      member.avatar_path,
      member.created_at;

  if not found then
    raise exception using errcode = 'P0002', message = 'BUSINESS_MEMBERSHIP_NOT_FOUND';
  end if;
end;
$$;

revoke all on function public.update_my_profile(uuid, text, text) from public, anon, service_role;
grant execute on function public.update_my_profile(uuid, text, text) to authenticated;

-- Storage read policy choice (#369):
--   Because avatars are stored under `<user_id>/<uuid>.<ext>` (one folder per user across
--   businesses), SELECT is granted to an authenticated user when the object sits directly inside a
--   canonical lowercase UUID folder AND either:
--     1. the folder belongs to the caller (`auth.uid()`), so users can always read/sign or replace
--        their own objects, or
--     2. the caller shares at least one `business_members.business_id` with the folder owner, so
--        teammates in the same business can resolve signed avatar URLs without exposing avatars to
--        other tenants or signed-in non-members.
--   INSERT, UPDATE and DELETE are restricted solely to the caller's own `<auth.uid()>/` folder.
--   Because `business_members_select_authenticated` already exposes teammate `user_id`s within a
--   shared business, this helper leaks no membership information beyond existing RLS.
create or replace function public.can_read_manager_avatar(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then false
    when pg_catalog.array_length(storage.foldername(object_name), 1) = 1
      and (storage.foldername(object_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (
      (storage.foldername(object_name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from public.business_members as viewer
        join public.business_members as owner
          on owner.business_id = viewer.business_id
        where viewer.user_id = (select auth.uid())
          and owner.user_id = ((storage.foldername(object_name))[1])::uuid
      )
    )
    else false
  end;
$$;

revoke all on function public.can_read_manager_avatar(text) from public, anon, service_role;
grant execute on function public.can_read_manager_avatar(text) to authenticated;

create policy manager_avatars_select_shared_business
  on storage.objects for select to authenticated
  using (
    bucket_id = 'manager-avatars'
    and public.can_read_manager_avatar(name)
  );

create policy manager_avatars_insert_own
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'manager-avatars'
    and pg_catalog.array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy manager_avatars_update_own
  on storage.objects for update to authenticated
  using (
    bucket_id = 'manager-avatars'
    and pg_catalog.array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'manager-avatars'
    and pg_catalog.array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy manager_avatars_delete_own
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'manager-avatars'
    and pg_catalog.array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

reset lock_timeout;
