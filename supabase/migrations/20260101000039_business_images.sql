-- ============================================================================
-- Migration: 20260101000039_business_images.sql
-- Description: Shared business image storage (#312): logo now, banners later
--              (#389, #367). Objects live at `<business_id>/<kind>-<id>.<ext>`.
--              Public read through the public bucket URL; only members of the
--              business write under their own folder (reuses
--              can_manage_product_image, which checks the folder's business).
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   drop policy if exists business_images_delete_member on storage.objects;
--   drop policy if exists business_images_update_member on storage.objects;
--   drop policy if exists business_images_insert_member on storage.objects;
--   drop policy if exists business_images_select_member on storage.objects;
--   delete from storage.buckets where id = 'business-images';
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'business-images',
  'business-images',
  true,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

set lock_timeout = '5s';

create policy business_images_select_member
  on storage.objects for select to authenticated
  using (bucket_id = 'business-images' and public.can_manage_product_image(name));

create policy business_images_insert_member
  on storage.objects for insert to authenticated
  with check (bucket_id = 'business-images' and public.can_manage_product_image(name));

create policy business_images_update_member
  on storage.objects for update to authenticated
  using (bucket_id = 'business-images' and public.can_manage_product_image(name))
  with check (bucket_id = 'business-images' and public.can_manage_product_image(name));

create policy business_images_delete_member
  on storage.objects for delete to authenticated
  using (bucket_id = 'business-images' and public.can_manage_product_image(name));

reset lock_timeout;
