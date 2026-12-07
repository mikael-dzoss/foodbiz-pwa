-- ============================================================================
-- Migration: 20260101000052_accept_business_invitation.sql
-- Description: Transactional team invitation acceptance (#521, epic #518):
--
--   Adds `public.accept_business_invitation(p_token text)` (`SECURITY DEFINER`,
--   `set search_path = ''`, `EXECUTE` granted to `authenticated` only).
--
--   Flow (single transaction):
--     1. Require authenticated caller (`auth.uid()` non-null, `42501`) and
--        validate `p_token` shape (`^[0-9a-f]{64}$`, `22023`).
--     2. Read the caller's normalized, confirmed email and `banned_until` from
--        `auth.users` (`deleted_at is null`), reject active bans (`banned_until`
--        is not null and `> clock_timestamp()` -> `INVITATION_INVALID`), and
--        require `email_confirmed_at is not null` (`INVITATION_EMAIL_MISMATCH`).
--     3. Hash `p_token` via `sha256(convert_to(p_token, 'UTF8'))` (matching
--        migration 050) and lock the `public.business_invitations` row `FOR UPDATE`.
--     4. Require pending (`accepted_at is null and revoked_at is null` -> else
--        `INVITATION_INVALID`), unexpired (`expires_at > clock_timestamp()` -> else
--        `INVITATION_EXPIRED`), and exact lowercase email match (`else
--        INVITATION_EMAIL_MISMATCH`).
--     5. Acquire per-user transaction advisory lock
--        (`pg_advisory_xact_lock(hashtextextended('accept_invitation:<uid>', 0))`)
--        and enforce single-business-per-user:
--          - Member of another business -> `INVITATION_ALREADY_MEMBER`
--          - Member of THIS business -> idempotent success without changing
--            their role; marks the invitation accepted only when its role
--            matches the member's current role, otherwise leaves it pending so
--            the owner sees it and can use role change
--          - No existing membership -> inserts `business_members` with the
--            invited role (`manager` | `staff`) and sets `accepted_at` /
--            `accepted_by` atomically.
--
-- Concurrency / lock scope note:
--   Only this RPC takes the per-user `accept_invitation:<uid>` advisory lock
--   (direct writes to `public.business_members` outside this RPC do not).
--   Adding a `unique(user_id)` index on `public.business_members` is a tracked
--   follow-up, not this PR.
--
-- Error codes (keep in sync with `src/domain/invitations.ts`):
--   42501  AUTHENTICATION_REQUIRED: authentication required / user missing
--   22023  INVITATION_INVALID: malformed token
--   P0007  INVITATION_INVALID: unknown, accepted, or revoked invitation, or banned user
--   P0007  INVITATION_EXPIRED: invitation has expired
--   P0007  INVITATION_EMAIL_MISMATCH: caller email missing/unverified/mismatch
--   P0007  INVITATION_ALREADY_MEMBER: user already belongs to another business
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   revoke execute on function public.accept_business_invitation(text) from authenticated;
--   drop function if exists public.accept_business_invitation(text);
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.accept_business_invitation(
  p_token text
)
returns table(
  business_id uuid,
  role public.business_member_role
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_banned_until timestamptz;
  v_token_hash text;
  v_inv public.business_invitations%rowtype;
  v_existing_member record;
  v_now timestamptz := pg_catalog.now();
begin
  if v_uid is null then
    raise exception 'AUTHENTICATION_REQUIRED: authentication required'
      using errcode = '42501';
  end if;

  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'INVITATION_INVALID: invalid invitation token'
      using errcode = '22023';
  end if;

  select
    pg_catalog.lower(pg_catalog.btrim(u.email)),
    u.email_confirmed_at,
    u.banned_until
  into v_user_email, v_email_confirmed_at, v_banned_until
  from auth.users as u
  where u.id = v_uid
    and u.deleted_at is null;

  if not found or v_user_email is null or v_user_email = '' then
    raise exception 'AUTHENTICATION_REQUIRED: authenticated user not found'
      using errcode = '42501';
  end if;

  if v_banned_until is not null and v_banned_until > pg_catalog.clock_timestamp() then
    raise exception 'INVITATION_INVALID: invitation is not valid'
      using errcode = 'P0007';
  end if;

  if v_email_confirmed_at is null then
    raise exception 'INVITATION_EMAIL_MISMATCH: email address is not verified'
      using errcode = 'P0007';
  end if;

  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')),
    'hex'
  );

  select *
  into v_inv
  from public.business_invitations as inv
  where inv.token_hash = v_token_hash
  for update;

  if not found
     or v_inv.accepted_at is not null
     or v_inv.revoked_at is not null then
    raise exception 'INVITATION_INVALID: invitation is not valid'
      using errcode = 'P0007';
  end if;

  if v_inv.expires_at <= pg_catalog.clock_timestamp() then
    raise exception 'INVITATION_EXPIRED: invitation has expired'
      using errcode = 'P0007';
  end if;

  if v_user_email <> pg_catalog.lower(v_inv.email) then
    raise exception 'INVITATION_EMAIL_MISMATCH: authenticated email does not match invitation'
      using errcode = 'P0007';
  end if;

  -- Serialize concurrent acceptances by the same user across businesses (single-business-per-user rule).
  -- Only this RPC takes this lock; a unique(user_id) index is a tracked follow-up, not this PR.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('accept_invitation:' || v_uid::text, 0)
  );

  select bm.business_id, bm.role
  into v_existing_member
  from public.business_members as bm
  where bm.user_id = v_uid
  order by
    (bm.business_id = v_inv.business_id) desc,
    bm.created_at asc,
    bm.id asc
  limit 1;

  if found then
    if v_existing_member.business_id <> v_inv.business_id then
      raise exception 'INVITATION_ALREADY_MEMBER: user already belongs to another business'
        using errcode = 'P0007';
    end if;

    -- Consume the invitation only when its role matches the member's current role;
    -- otherwise leave it pending so the owner sees it and can use role change.
    if v_existing_member.role = v_inv.role then
      update public.business_invitations as inv
      set
        accepted_at = v_now,
        accepted_by = v_uid
      where inv.id = v_inv.id;
    end if;

    return query select v_existing_member.business_id, v_existing_member.role;
    return;
  end if;

  insert into public.business_members (
    business_id,
    user_id,
    role
  ) values (
    v_inv.business_id,
    v_uid,
    v_inv.role
  );

  update public.business_invitations as inv
  set
    accepted_at = v_now,
    accepted_by = v_uid
  where inv.id = v_inv.id;

  return query select v_inv.business_id, v_inv.role;
end;
$$;

revoke all on function public.accept_business_invitation(text)
  from public, anon, service_role;
grant execute on function public.accept_business_invitation(text)
  to authenticated;

reset lock_timeout;
