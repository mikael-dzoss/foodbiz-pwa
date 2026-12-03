-- ============================================================================
-- Migration: 20260101000044_business_registration_number.sql
-- Description: Add the optional public business registration number used by
--              storefront legal pages.
--
--   public.businesses already has table-level SELECT for anon, so the new
--   column is available to the cookie-less storefront without a new grant.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   alter table public.businesses drop column registration_number;
-- ============================================================================

set lock_timeout = '5s';

alter table public.businesses
  add column if not exists registration_number text;

alter table public.businesses
  drop constraint if exists businesses_registration_number_length;

alter table public.businesses
  add constraint businesses_registration_number_length
    check (registration_number is null or char_length(btrim(registration_number)) <= 100);

reset lock_timeout;
