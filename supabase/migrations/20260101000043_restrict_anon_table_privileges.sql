-- ============================================================================
-- Migration: 20260101000043_restrict_anon_table_privileges.sql
-- Description: Keep anonymous API access to the storefront's direct-read tables
--              and remove every direct anon write privilege (#338).
--
--   Anonymous order placement and lookup remain available through SECURITY
--   DEFINER RPCs. Product and settings reads remain limited to the existing
--   column-level storefront allowlists.
--
-- Rollback note: production rollback is forward-only. Restoring any privilege
-- must be justified by a new anon read path or RPC requirement and tested with
-- table_privileges.test.sql.
-- ============================================================================

set lock_timeout = '5s';

-- Defense in depth: no anonymous DML on any current public base table. RLS is
-- still enforced, but table privileges now fail closed before policy evaluation.
revoke insert, update, delete on table
  public.businesses,
  public.business_members,
  public.business_settings,
  public.collection_points,
  public.expenses,
  public.guests,
  public.order_items,
  public.orders,
  public.product_categories,
  public.products,
  public.rate_limit_attempts
from anon;

-- The storefront directly reads businesses, product_categories and collection_points.
-- products and business_settings keep their existing column-level SELECT grants.
-- All other tables are reached, when needed, only through SECURITY DEFINER RPCs.
revoke select on table
  public.business_members,
  public.expenses,
  public.guests,
  public.order_items,
  public.orders,
  public.rate_limit_attempts
from anon;

reset lock_timeout;
