-- ============================================================================
-- Migration: 20260101000048_staff_ops_only.sql
-- Description: Makes the `staff` member role ops-only (orders, order items,
--              customers/guests, product stock, and own profile/onboarding).
--              `owner` and `manager` retain all existing rights (#519).
--
--   1. Adds `public.is_business_manager_or_owner(uuid)` (SECURITY DEFINER,
--      stable, pinned empty search_path, granted to authenticated/service_role).
--   2. Tightens RLS from `is_business_member` to `is_business_manager_or_owner`:
--        - `expenses`: SELECT, INSERT, UPDATE (DELETE stays owner-only)
--        - `businesses`: UPDATE (SELECT stays open; DELETE stays owner-only)
--        - `business_settings`: UPDATE (SELECT stays member; INSERT owner-only; no DELETE)
--        - `collection_points`: INSERT, UPDATE, DELETE (SELECT stays active or member)
--        - `product_categories`: INSERT, UPDATE, DELETE (SELECT stays open)
--        - `products`: INSERT (SELECT & UPDATE stay member; DELETE stays owner-only)
--   3. Adds an explicit `MANAGER_REQUIRED` (42501) check to `reorder_collection_points`
--      so direct RPC calls by `staff` fail clearly instead of silently updating 0 rows.
--   4. Extends `public.enforce_owner_only_columns()` with a `products` BEFORE UPDATE
--      trigger (`products_staff_stock_only`): a `staff` UPDATE on `products` may only
--      change `stock` (and `updated_at`); any other column change raises
--      `MANAGER_REQUIRED` (SQLSTATE `42501`). Using `to_jsonb` minus `stock`/`updated_at`
--      ensures any future column added to `products` is protected by default (fail-closed).
--      Service-role and direct DB connections (`auth.uid() is null`) remain exempt.
--   5. Updates `public.can_manage_product_image(text)` to delegate to
--      `is_business_manager_or_owner`, blocking `staff` on both `product-images`
--      and `business-images` buckets (`manager-avatars` stays member self-service).
--
-- Note on v0.9 READ scope:
--   `staff` SELECT access on `products` (including `unit_cost`) and `business_settings`
--   remains open at the database level on purpose for v0.9 (needed for ordering and ops;
--   the app layer strips `unit_cost` for `staff`). Masking `unit_cost` at the database
--   level (e.g. via a view or column restriction) is deferred as a follow-up.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   drop trigger if exists products_staff_stock_only on public.products;
--   -- Restore `public.enforce_owner_only_columns()` from 20260101000028_owner_only_actions.sql.
--   -- Restore `public.can_manage_product_image(text)` from 20260101000003_product_images_storage.sql.
--   -- Restore `public.reorder_collection_points(uuid, uuid[])` from 20260101000037_collection_points.sql.
--   -- Recreate policies with `public.is_business_member(...)`:
--   --   expenses_select_authenticated, expenses_insert_authenticated, expenses_update_authenticated,
--   --   businesses_update_authenticated, business_settings_update_authenticated,
--   --   collection_points_insert_authenticated, collection_points_update_authenticated,
--   --   collection_points_delete_authenticated, product_categories_insert_authenticated,
--   --   product_categories_update_authenticated, product_categories_delete_authenticated,
--   --   products_insert_authenticated.
--   revoke execute on function public.is_business_manager_or_owner(uuid) from authenticated, service_role;
--   drop function if exists public.is_business_manager_or_owner(uuid);
-- ============================================================================

set lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. Manager-or-owner membership helper
-- ----------------------------------------------------------------------------
create or replace function public.is_business_manager_or_owner(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_members
    where business_id = target_business_id
      and user_id = (select auth.uid())
      and role in ('owner', 'manager')
  );
$$;

revoke all on function public.is_business_manager_or_owner(uuid) from public, anon;
grant execute on function public.is_business_manager_or_owner(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Column-level role guard trigger (owner-only + staff stock-only on products)
-- ----------------------------------------------------------------------------
create or replace function public.enforce_owner_only_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_business_id uuid;
  v_protected_changed boolean := false;
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_table_name = 'businesses' then
    v_business_id := new.id;
    v_protected_changed := new.slug is distinct from old.slug;
  elsif tg_table_name = 'business_settings' then
    v_business_id := new.business_id;
    v_protected_changed :=
      new.revolut_revtag is distinct from old.revolut_revtag
      or new.wero_identifier is distinct from old.wero_identifier
      or new.payment_methods is distinct from old.payment_methods
      or new.payment_instructions_en is distinct from old.payment_instructions_en
      or new.payment_instructions_fr is distinct from old.payment_instructions_fr;
  elsif tg_table_name = 'products' then
    -- Staff may update only `stock` (and `updated_at`); any other column change requires
    -- manager or owner on both old and new business_id (prevents cross-business moves by
    -- a user who is manager in one business and staff in another).
    if (pg_catalog.to_jsonb(new) operator(pg_catalog.-) array['stock', 'updated_at'])
       is distinct from
       (pg_catalog.to_jsonb(old) operator(pg_catalog.-) array['stock', 'updated_at'])
    then
      if not public.is_business_manager_or_owner(old.business_id)
         or not public.is_business_manager_or_owner(new.business_id)
      then
        raise exception 'MANAGER_REQUIRED: only a manager or owner can edit product details'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if v_protected_changed and not public.is_business_owner(v_business_id) then
    raise exception 'OWNER_REQUIRED: only an owner can change this setting' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_owner_only_columns() from public, anon, authenticated;

drop trigger if exists products_staff_stock_only on public.products;
create trigger products_staff_stock_only
  before update on public.products
  for each row execute function public.enforce_owner_only_columns();

-- ----------------------------------------------------------------------------
-- 3. Tighten RLS policies to manager-or-owner
-- ----------------------------------------------------------------------------

-- Expenses: staff cannot select, insert, or update (delete stays owner-only)
drop policy if exists expenses_select_authenticated on public.expenses;
create policy expenses_select_authenticated
  on public.expenses for select to authenticated
  using (public.is_business_manager_or_owner(business_id));

drop policy if exists expenses_insert_authenticated on public.expenses;
create policy expenses_insert_authenticated
  on public.expenses for insert to authenticated
  with check (public.is_business_manager_or_owner(business_id));

drop policy if exists expenses_update_authenticated on public.expenses;
create policy expenses_update_authenticated
  on public.expenses for update to authenticated
  using (public.is_business_manager_or_owner(business_id))
  with check (public.is_business_manager_or_owner(business_id));

-- Businesses: staff cannot update profile (select stays open; delete stays owner-only)
drop policy if exists businesses_update_authenticated on public.businesses;
create policy businesses_update_authenticated
  on public.businesses for update to authenticated
  using (public.is_business_manager_or_owner(id))
  with check (public.is_business_manager_or_owner(id));

-- Business settings: staff cannot update (select stays member; insert owner-only; no delete)
drop policy if exists business_settings_update_authenticated on public.business_settings;
create policy business_settings_update_authenticated
  on public.business_settings for update to authenticated
  using (public.is_business_manager_or_owner(business_id))
  with check (public.is_business_manager_or_owner(business_id));

-- Collection points (formerly pickup_locations): staff cannot write (select stays active or member)
drop policy if exists collection_points_insert_authenticated on public.collection_points;
create policy collection_points_insert_authenticated
  on public.collection_points for insert to authenticated
  with check (public.is_business_manager_or_owner(business_id));

drop policy if exists collection_points_update_authenticated on public.collection_points;
create policy collection_points_update_authenticated
  on public.collection_points for update to authenticated
  using (public.is_business_manager_or_owner(business_id))
  with check (public.is_business_manager_or_owner(business_id));

drop policy if exists collection_points_delete_authenticated on public.collection_points;
create policy collection_points_delete_authenticated
  on public.collection_points for delete to authenticated
  using (public.is_business_manager_or_owner(business_id));

create or replace function public.reorder_collection_points(p_business_id uuid, p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_business_manager_or_owner(p_business_id) then
    raise exception 'MANAGER_REQUIRED: only a manager or owner can reorder collection points'
      using errcode = '42501';
  end if;

  if p_ids is null
     or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or (select count(*) from public.collection_points where business_id = p_business_id)
          <> cardinality(p_ids)
     or exists (
       select 1 from unnest(p_ids) x
        where not exists (
          select 1 from public.collection_points cp
           where cp.id = x and cp.business_id = p_business_id
        )
     )
  then
    raise exception 'COLLECTION_POINT_REORDER_MISMATCH: ids must be exactly the business collection points'
      using errcode = '22023';
  end if;

  update public.collection_points cp
     set sort_order = o.position - 1
    from unnest(p_ids) with ordinality as o(id, position)
   where cp.id = o.id and cp.business_id = p_business_id;
end;
$$;

revoke all on function public.reorder_collection_points(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_collection_points(uuid, uuid[]) to authenticated, service_role;

-- Product categories: staff cannot write (select stays open)
drop policy if exists product_categories_insert_authenticated on public.product_categories;
create policy product_categories_insert_authenticated
  on public.product_categories for insert to authenticated
  with check (public.is_business_manager_or_owner(business_id));

drop policy if exists product_categories_update_authenticated on public.product_categories;
create policy product_categories_update_authenticated
  on public.product_categories for update to authenticated
  using (public.is_business_manager_or_owner(business_id))
  with check (public.is_business_manager_or_owner(business_id));

drop policy if exists product_categories_delete_authenticated on public.product_categories;
create policy product_categories_delete_authenticated
  on public.product_categories for delete to authenticated
  using (public.is_business_manager_or_owner(business_id));

-- Products: staff cannot insert (select & update stay member; trigger limits staff update to stock;
-- delete stays owner-only)
drop policy if exists products_insert_authenticated on public.products;
create policy products_insert_authenticated
  on public.products for insert to authenticated
  with check (public.is_business_manager_or_owner(business_id));

-- ----------------------------------------------------------------------------
-- 4. Storage buckets (`product-images` and `business-images`)
-- ----------------------------------------------------------------------------
-- Both buckets are public (readable by direct URL) and reuse `can_manage_product_image`
-- for authenticated `storage.objects` select/insert/update/delete policies (migrations 003 & 039).
create or replace function public.can_manage_product_image(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when pg_catalog.split_part(object_name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then public.is_business_manager_or_owner((pg_catalog.split_part(object_name, '/', 1))::uuid)
    else false
  end;
$$;

revoke all on function public.can_manage_product_image(text) from public, anon;
grant execute on function public.can_manage_product_image(text) to authenticated, service_role;

reset lock_timeout;
