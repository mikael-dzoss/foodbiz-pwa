-- ============================================================================
-- Migration: 20260101000053_before_user_created_hook.sql
-- Description: Restrict email sign-ups to invited addresses and expose token-gated
--              invitation preview metadata (#523, epic #518):
--
--   1. Index `idx_business_invitations_pending_email_lookup`
--      Partial index on `(lower(email)) where accepted_at is null and revoked_at is null`
--      so `hook_before_user_created` resolves pending invitations by email without a
--      leading `business_id` predicate or sequential scan.
--
--   2. `public.hook_before_user_created(event jsonb) returns jsonb`
--      (`VOLATILE`, `SECURITY DEFINER`, `set search_path = ''`):
--      Registered as Supabase Auth's `before_user_created` Postgres hook.
--      - Explicit provider allowlist: ONLY `google` passes through unchanged (`'{}'::jsonb`).
--      - Email sign-ups (`app_metadata.provider = 'email'`, or missing provider with a
--        non-empty email) are allowed ONLY when a pending (`accepted_at is null`,
--        `revoked_at is null`), unexpired (`expires_at > clock_timestamp()`) invitation
--        exists for `lower(btrim(email))`.
--      - All other providers (`phone`, `anonymous`, unknown) and rejected email sign-ups
--        return a generic 403 error JSON (`{"error":{"http_code":403,"message":"Sign-up is not permitted."}}`)
--        without mentioning invitations.
--      - Never reads or trusts client-controlled `user_metadata`.
--      - Executable by `supabase_auth_admin` only; revoked from `public`, `anon`,
--        `authenticated`, and `service_role`.
--
--      Accepted residual risk (signUp email oracle):
--        Calling GoTrue `signUp` directly with the public anon key answers differently
--        for invited vs uninvited emails (invited addresses pass the hook; others receive 403).
--        The oracle only reveals whether a pending invitation exists for that email;
--        accepting the invitation still requires the 256-bit raw cookie token and proof
--        of email ownership via the 6-digit confirmation OTP. Hosted projects MUST keep
--        `enable_confirmations = true` and configure conservative GoTrue email / sign-up /
--        OTP rate limits (Authentication -> Rate Limits).
--
--   3. `public.preview_business_invitation(p_token text)`
--      (`VOLATILE`, `SECURITY DEFINER`, `set search_path = ''`):
--      Returns `(email, role, business_name, expires_at)` for a valid, pending,
--      unexpired invitation identified by the 64-hex raw token (SHA-256 matched
--      against `token_hash`), and returns 0 rows for null/malformed/unknown/
--      expired/revoked/accepted tokens. Marked `VOLATILE` because it compares against
--      `clock_timestamp()`. Never exposes `token_hash` or internal IDs.
--      Executable by `anon` and `authenticated`; revoked from `public` and
--      `service_role`.
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   -- Disable the Before User Created auth hook in Dashboard / config.toml first, then:
--   revoke execute on function public.preview_business_invitation(text) from anon, authenticated;
--   drop function if exists public.preview_business_invitation(text);
--   revoke execute on function public.hook_before_user_created(jsonb) from supabase_auth_admin;
--   drop function if exists public.hook_before_user_created(jsonb);
--   drop index if exists public.idx_business_invitations_pending_email_lookup;
-- ============================================================================

set lock_timeout = '5s';

create index if not exists idx_business_invitations_pending_email_lookup
  on public.business_invitations (lower(email))
  where accepted_at is null and revoked_at is null;

create or replace function public.hook_before_user_created(
  event jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user jsonb;
  v_app_meta jsonb;
  v_provider text;
  v_email text;
begin
  if event is null
     or pg_catalog.jsonb_typeof(event) <> 'object'
     or pg_catalog.jsonb_typeof(event->'user') <> 'object' then
    return pg_catalog.jsonb_build_object(
      'error',
      pg_catalog.jsonb_build_object(
        'http_code', 403,
        'message', 'Sign-up is not permitted.'
      )
    );
  end if;

  v_user := event->'user';
  v_app_meta := case
    when pg_catalog.jsonb_typeof(v_user->'app_metadata') = 'object' then v_user->'app_metadata'
    else '{}'::jsonb
  end;

  v_provider := nullif(pg_catalog.lower(pg_catalog.btrim(v_app_meta->>'provider')), '');
  v_email := nullif(pg_catalog.lower(pg_catalog.btrim(v_user->>'email')), '');

  -- Provider allowlist: only Google OAuth passes through unconditionally.
  if v_provider = 'google' then
    return '{}'::jsonb;
  end if;

  -- Email sign-up (explicit provider='email' or missing provider) requires an active pending
  -- invitation. Phone, anonymous, and any unknown provider are rejected below.
  -- Client-controlled user_metadata is never consulted.
  if (v_provider is null or v_provider = 'email')
     and v_email is not null
     and exists (
       select 1
       from public.business_invitations as inv
       where pg_catalog.lower(inv.email) = v_email
         and inv.accepted_at is null
         and inv.revoked_at is null
         and inv.expires_at > pg_catalog.clock_timestamp()
     ) then
    return '{}'::jsonb;
  end if;

  return pg_catalog.jsonb_build_object(
    'error',
    pg_catalog.jsonb_build_object(
      'http_code', 403,
      'message', 'Sign-up is not permitted.'
    )
  );
end;
$$;

grant usage on schema public to supabase_auth_admin;

revoke all on function public.hook_before_user_created(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.hook_before_user_created(jsonb)
  to supabase_auth_admin;

create or replace function public.preview_business_invitation(
  p_token text
)
returns table(
  email text,
  role public.business_member_role,
  business_name text,
  expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token_hash text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')),
    'hex'
  );

  return query
  select
    inv.email,
    inv.role,
    b.name as business_name,
    inv.expires_at
  from public.business_invitations as inv
  join public.businesses as b on b.id = inv.business_id
  where inv.token_hash = v_token_hash
    and inv.accepted_at is null
    and inv.revoked_at is null
    and inv.expires_at > pg_catalog.clock_timestamp()
  limit 1;
end;
$$;

revoke all on function public.preview_business_invitation(text)
  from public, service_role;
grant execute on function public.preview_business_invitation(text)
  to anon, authenticated;

reset lock_timeout;
