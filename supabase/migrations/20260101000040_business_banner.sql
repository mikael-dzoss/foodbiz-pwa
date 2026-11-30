-- ============================================================================
-- Migration: 20260101000040_business_banner.sql
-- Description: Add an optional storefront banner URL to the public business profile.
--   The businesses table is already storefront-readable, so no grant changes are needed.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   alter table public.businesses drop column banner_url;
-- ============================================================================

set lock_timeout = '5s';

alter table public.businesses
  add column if not exists banner_url text;
