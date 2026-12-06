-- ============================================================================
-- Migration: 20260101000050_business_invitations.sql
-- Description: Shareable single-use team invitations foundation (#520, epic #518):
--
--   1. Declares `pgcrypto` dependency in `extensions` (idempotent no-op on
--      Supabase).
--   2. `public.business_invitations`: stores per-business invitations with
--      normalized lower-case `email` (CHECK aligned with zod v4 `z.email()`),
--      `role` (`'manager' | 'staff'` only, never `'owner'`), `token_hash`
--      (SHA-256 hex of a random 32-byte lowercase hex token; the raw token is
--      never persisted), immutable `invited_by` (original creator), mutable
--      `last_sent_by`/`last_sent_at` (updated on refresh/rotate/email-rotate),
--      7-day `expires_at`, and `accepted_at`/`accepted_by`/`revoked_at` audit
--      columns. Unique partial index on `(business_id, lower(email))` where
--      `accepted_at is null and revoked_at is null` prevents duplicate pending
--      invitations; unique constraint on `token_hash` supports O(1) lookup on
--      acceptance (#521).
--   3. RLS enabled with `SELECT` policy for `is_business_manager_or_owner(business_id)`
--      (migration 048). Table-level `SELECT`/`INSERT`/`UPDATE`/`DELETE` are all
--      revoked from `public`, `anon`, and `authenticated`; `authenticated` holds
--      column-level `SELECT` only on non-secret columns (excluding `token_hash`).
--      `service_role` holds explicit DML grants for admin/retention purge (#517).
--   4. Widens `public.rate_limit_attempts` `bucket` CHECK constraint with
--      `'invitation_email_business'` (10 emails per business per 24 hours),
--      preserving `'feedback_user'` from migration 049.
--   5. SECURITY DEFINER RPCs (pinned empty `search_path`, `EXECUTE` granted to
--      `authenticated` only, revoked from `public`, `anon`, and `service_role`):
--        - `create_business_invitation(p_business_id, p_email, p_role)`
--          -> `(invitation_id, token, expires_at)` (max 50 pending per business;
--             refreshing an existing pending invite does not count against cap)
--        - `rotate_business_invitation(p_invitation_id)`
--          -> `(token, expires_at)`
--        - `rotate_business_invitation_for_email(p_invitation_id)`
--          -> `(invitation_id, business_id, email, role, token, expires_at)`
--             (checks 10/business/24h quota before rotating; does NOT record the
--             attempt yet so failed Resend deliveries never burn quota)
--        - `record_invitation_email_sent(p_business_id)`
--          -> `void` (called by the Server Action only after Resend accepts the
--             email; avoids a decrement/refund RPC that could be abused via
--             PostgREST to bypass the daily limit)
--        - `revoke_business_invitation(p_invitation_id)`
--          -> `void`
--      Token format: 32 CSPRNG bytes (`extensions.gen_random_bytes(32)`) encoded
--      as 64 lowercase hex characters (`[0-9a-f]{64}`). Hash formula (reused by
--      acceptance in #521): `encode(sha256(convert_to(token, 'UTF8')), 'hex')`.
--      Role hierarchy: `owner` invites/manages `manager` and `staff` invitations;
--      `manager` invites/manages `staff` invitations only (cannot invite `manager`
--      or overwrite/rotate/email/revoke a pending `manager` invitation); `staff`
--      and non-members are denied (`42501`).
--
-- Concurrency note on `invitation_email_business` quota (record-after-send):
--   Because the attempt is recorded only after the external Resend HTTP call
--   succeeds, two simultaneous sends at 9/10 across separate serverless instances
--   could both pass `rate_limit_is_exceeded` before either records, overshooting
--   10 by at most the number of concurrent in-flight Resend requests (bounded by
--   the per-row `FOR UPDATE` lock, per-user in-memory rate limit, and 8s HTTP
--   timeout — typically +1 on a double-click). Only the server holds
--   `RESEND_API_KEY`, so direct PostgREST callers cannot trigger email delivery.
--
-- Error codes (keep in sync with `src/domain/invitations.ts` and `supabase/adapter.ts`):
--   42501  AUTHENTICATION_REQUIRED: authentication required
--   42501  MANAGER_REQUIRED: only a manager or owner can manage team invitations
--   42501  OWNER_REQUIRED: only an owner can manage manager invitations
--   22023  INVITATION_INVALID: invalid business_id, email, role, or invitation_id
--   P0002  INVITATION_NOT_FOUND: unknown invitation id
--   P0007  INVITATION_MEMBER_EXISTS: email already belongs to a member of this business
--   P0007  INVITATION_NOT_PENDING: invitation already accepted or revoked
--   P0007  INVITATION_LIMIT: maximum 50 pending invitations per business reached
--   P0006  RATE_LIMITED: per-business daily invitation email quota exceeded (10 / 24h)
--
-- Rollback note (development/emergency only; production migrations are forward-only):
--   revoke execute on function public.revoke_business_invitation(uuid) from authenticated;
--   drop function if exists public.revoke_business_invitation(uuid);
--   revoke execute on function public.record_invitation_email_sent(uuid) from authenticated;
--   drop function if exists public.record_invitation_email_sent(uuid);
--   revoke execute on function public.rotate_business_invitation_for_email(uuid) from authenticated;
--   drop function if exists public.rotate_business_invitation_for_email(uuid);
--   revoke execute on function public.rotate_business_invitation(uuid) from authenticated;
--   drop function if exists public.rotate_business_invitation(uuid);
--   revoke execute on function public.create_business_invitation(uuid, text, text) from authenticated;
--   drop function if exists public.create_business_invitation(uuid, text, text);
--   drop policy if exists business_invitations_select_authenticated on public.business_invitations;
--   drop table if exists public.business_invitations;
--   -- Remove invitation email rate-limit rows before narrowing the CHECK constraint:
--   --   delete from public.rate_limit_attempts where bucket = 'invitation_email_business';
--   --   alter table public.rate_limit_attempts drop constraint if exists rate_limit_attempts_bucket_check;
--   --   alter table public.rate_limit_attempts add constraint rate_limit_attempts_bucket_check
--   --     check (bucket in (
--   --       'order_phone', 'order_business', 'lookup_phone', 'lookup_business',
--   --       'feedback_business', 'feedback_global', 'feedback_user'
--   --     ));
-- ============================================================================

set lock_timeout = '5s';

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- 1. business_invitations table, indexes, RLS & column-level privileges
-- ----------------------------------------------------------------------------
create table if not exists public.business_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  -- Mirrors zod v4 `z.email()` (lowercase subset): rejects `<`, `>`, `"`, `,`, `;`, whitespace,
  -- control characters, consecutive/edge dots, trailing apostrophe before `@`, and 1-char TLDs.
  email text not null check (
    email = lower(btrim(email))
    and char_length(email) between 3 and 254
    and email !~ '[\u0001-\u001F\u007F-\u009F]'
    and email ~ '^([a-z0-9_''+-]+\.)*[a-z0-9_''+-]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$'
  ),
  role public.business_member_role not null check (role in ('manager', 'staff')),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid references auth.users(id) on delete set null,
  last_sent_by uuid references auth.users(id) on delete set null,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  constraint business_invitations_token_hash_unique unique (token_hash),
  constraint business_invitations_expiry_after_creation check (expires_at > created_at),
  constraint business_invitations_terminal_exclusive check (
    not (accepted_at is not null and revoked_at is not null)
  ),
  constraint business_invitations_accepted_by_requires_at check (
    accepted_by is null or accepted_at is not null
  ),
  constraint business_invitations_last_sent_by_requires_at check (
    last_sent_by is null or last_sent_at is not null
  )
);

alter table public.business_invitations enable row level security;

-- Revoke all table privileges; grant column-level SELECT without `token_hash` to `authenticated`.
-- Keep this column list in sync with `INVITATION_SAFE_COLUMNS` in
-- `src/lib/repositories/supabase/adapter.ts` and `supabase/tests/table_privileges.test.sql`.
revoke all on table public.business_invitations from public, anon, authenticated, service_role;

grant select (
  id,
  business_id,
  email,
  role,
  invited_by,
  last_sent_by,
  last_sent_at,
  created_at,
  expires_at,
  accepted_at,
  accepted_by,
  revoked_at
) on public.business_invitations to authenticated;

grant select, insert, update, delete on table public.business_invitations to service_role;

create policy business_invitations_select_authenticated
  on public.business_invitations for select to authenticated
  using (public.is_business_manager_or_owner(business_id));

-- One pending (unaccepted, unrevoked) invitation per (business, lower(email)).
create unique index if not exists uq_business_invitations_pending_email
  on public.business_invitations (business_id, lower(email))
  where accepted_at is null and revoked_at is null;

-- Supports listing invitations by recency per business and `business_id` FK cascades.
create index if not exists idx_business_invitations_business_created
  on public.business_invitations (business_id, created_at desc);

-- FK indexes for `auth.users` deletion (`on delete set null`).
create index if not exists idx_business_invitations_invited_by
  on public.business_invitations (invited_by)
  where invited_by is not null;

create index if not exists idx_business_invitations_last_sent_by
  on public.business_invitations (last_sent_by)
  where last_sent_by is not null;

create index if not exists idx_business_invitations_accepted_by
  on public.business_invitations (accepted_by)
  where accepted_by is not null;

-- ----------------------------------------------------------------------------
-- 2. Widen rate_limit_attempts bucket CHECK constraint safely
-- ----------------------------------------------------------------------------
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_catalog.pg_constraint as c
    join pg_catalog.pg_attribute as a
      on a.attrelid = c.conrelid
     and a.attnum = any(c.conkey)
    where c.conrelid = 'public.rate_limit_attempts'::regclass
      and c.contype = 'c'
      and a.attname = 'bucket'
  loop
    execute pg_catalog.format(
      'alter table public.rate_limit_attempts drop constraint %I',
      v_conname
    );
  end loop;
end $$;

alter table public.rate_limit_attempts
  add constraint rate_limit_attempts_bucket_check
  check (
    bucket in (
      'order_phone',
      'order_business',
      'lookup_phone',
      'lookup_business',
      'feedback_business',
      'feedback_global',
      'feedback_user',
      'invitation_email_business'
    )
  );

-- ----------------------------------------------------------------------------
-- 3. SECURITY DEFINER invitation write RPCs (`authenticated` only)
-- ----------------------------------------------------------------------------

-- Creates a pending invitation (up to 50 pending per business) or refreshes an
-- existing pending invitation for `(p_business_id, lower(trim(p_email)))` (not
-- counted against the 50 cap), keeping `invited_by` as the original creator and
-- updating `last_sent_by`/`last_sent_at` on refresh. Returns the raw 32-byte
-- hex token ONCE.
create or replace function public.create_business_invitation(
  p_business_id uuid,
  p_email text,
  p_role text
)
returns table(
  invitation_id uuid,
  token text,
  expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_ttl constant interval := interval '7 days';
  c_max_pending_per_business constant integer := 50;

  v_uid uuid := auth.uid();
  v_caller_role public.business_member_role;
  v_email text;
  v_target_role public.business_member_role;
  v_existing public.business_invitations%rowtype;
  v_pending_count integer;
  v_now timestamptz;
  v_token text;
  v_token_hash text;
  v_expires_at timestamptz;
  v_invitation_id uuid;
begin
  if v_uid is null then
    raise exception 'AUTHENTICATION_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if p_business_id is null then
    raise exception 'INVITATION_INVALID: business_id is required' using errcode = '22023';
  end if;

  select bm.role
  into v_caller_role
  from public.business_members as bm
  where bm.business_id = p_business_id
    and bm.user_id = v_uid;

  if v_caller_role is null or v_caller_role = 'staff' then
    raise exception 'MANAGER_REQUIRED: only a manager or owner can invite team members'
      using errcode = '42501';
  end if;

  if p_role is null or p_role not in ('manager', 'staff') then
    raise exception 'INVITATION_INVALID: role must be manager or staff' using errcode = '22023';
  end if;
  v_target_role := p_role::public.business_member_role;

  if v_target_role = 'manager' and v_caller_role <> 'owner' then
    raise exception 'OWNER_REQUIRED: only an owner can invite a manager' using errcode = '42501';
  end if;

  if p_email is null or p_email ~ '[\u0001-\u001F\u007F-\u009F]' then
    raise exception 'INVITATION_INVALID: invalid email address' using errcode = '22023';
  end if;
  v_email := pg_catalog.lower(pg_catalog.btrim(p_email));
  if pg_catalog.char_length(v_email) < 3
     or pg_catalog.char_length(v_email) > 254
     or v_email !~ '^([a-z0-9_''+-]+\.)*[a-z0-9_''+-]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$' then
    raise exception 'INVITATION_INVALID: invalid email address' using errcode = '22023';
  end if;

  -- Serialize per business so both duplicate-email refresh and the 50-pending cap are atomic.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('invitation:' || p_business_id::text)
  );

  if exists (
    select 1
    from public.business_members as bm
    join auth.users as u on u.id = bm.user_id
    where bm.business_id = p_business_id
      and pg_catalog.lower(u.email) = v_email
      and u.deleted_at is null
  ) then
    raise exception 'INVITATION_MEMBER_EXISTS: this email already belongs to a team member'
      using errcode = 'P0007';
  end if;

  select *
  into v_existing
  from public.business_invitations as inv
  where inv.business_id = p_business_id
    and pg_catalog.lower(inv.email) = v_email
    and inv.accepted_at is null
    and inv.revoked_at is null
  for update;

  if found then
    if v_existing.role = 'manager' and v_caller_role <> 'owner' then
      raise exception 'OWNER_REQUIRED: only an owner can modify a manager invitation'
        using errcode = '42501';
    end if;

    v_now := now();
    v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
    v_token_hash := pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')),
      'hex'
    );
    v_expires_at := v_now + c_ttl;

    -- Refresh preserves `invited_by` (original creator) and records `last_sent_by`/`last_sent_at`.
    update public.business_invitations as inv
    set
      role = v_target_role,
      token_hash = v_token_hash,
      last_sent_by = v_uid,
      last_sent_at = v_now,
      expires_at = v_expires_at
    where inv.id = v_existing.id
    returning inv.id, inv.expires_at
    into v_invitation_id, v_expires_at;
  else
    select count(*)
    into v_pending_count
    from public.business_invitations as inv
    where inv.business_id = p_business_id
      and inv.accepted_at is null
      and inv.revoked_at is null;

    if v_pending_count >= c_max_pending_per_business then
      raise exception 'INVITATION_LIMIT: maximum pending invitations reached for this business'
        using errcode = 'P0007';
    end if;

    v_now := now();
    v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
    v_token_hash := pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')),
      'hex'
    );
    v_expires_at := v_now + c_ttl;

    insert into public.business_invitations (
      business_id,
      email,
      role,
      token_hash,
      invited_by,
      expires_at
    ) values (
      p_business_id,
      v_email,
      v_target_role,
      v_token_hash,
      v_uid,
      v_expires_at
    )
    returning id, public.business_invitations.expires_at
    into v_invitation_id, v_expires_at;
  end if;

  return query select v_invitation_id, v_token, v_expires_at;
end;
$$;

revoke all on function public.create_business_invitation(uuid, text, text)
  from public, anon, service_role;
grant execute on function public.create_business_invitation(uuid, text, text)
  to authenticated;

-- Rotates a pending invitation's token and resets its 7-day expiry (used for re-share).
-- Keeps `invited_by` as the original creator; updates `last_sent_by`/`last_sent_at`.
-- Does not consume email quota. Invalidates the previous token hash immediately.
create or replace function public.rotate_business_invitation(
  p_invitation_id uuid
)
returns table(
  token text,
  expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_ttl constant interval := interval '7 days';

  v_uid uuid := auth.uid();
  v_caller_role public.business_member_role;
  v_inv public.business_invitations%rowtype;
  v_now timestamptz;
  v_token text;
  v_token_hash text;
  v_expires_at timestamptz;
begin
  if v_uid is null then
    raise exception 'AUTHENTICATION_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if p_invitation_id is null then
    raise exception 'INVITATION_INVALID: invitation_id is required' using errcode = '22023';
  end if;

  select *
  into v_inv
  from public.business_invitations as inv
  where inv.id = p_invitation_id
  for update;

  if not found then
    raise exception 'INVITATION_NOT_FOUND: invitation not found' using errcode = 'P0002';
  end if;

  select bm.role
  into v_caller_role
  from public.business_members as bm
  where bm.business_id = v_inv.business_id
    and bm.user_id = v_uid;

  if v_caller_role is null or v_caller_role = 'staff' then
    raise exception 'MANAGER_REQUIRED: only a manager or owner can rotate team invitations'
      using errcode = '42501';
  end if;

  if v_inv.role = 'manager' and v_caller_role <> 'owner' then
    raise exception 'OWNER_REQUIRED: only an owner can rotate a manager invitation'
      using errcode = '42501';
  end if;

  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then
    raise exception 'INVITATION_NOT_PENDING: invitation is no longer pending'
      using errcode = 'P0007';
  end if;

  if exists (
    select 1
    from public.business_members as bm
    join auth.users as u on u.id = bm.user_id
    where bm.business_id = v_inv.business_id
      and pg_catalog.lower(u.email) = v_inv.email
      and u.deleted_at is null
  ) then
    raise exception 'INVITATION_MEMBER_EXISTS: this email already belongs to a team member'
      using errcode = 'P0007';
  end if;

  v_now := now();
  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')),
    'hex'
  );
  v_expires_at := v_now + c_ttl;

  update public.business_invitations as inv
  set
    token_hash = v_token_hash,
    last_sent_by = v_uid,
    last_sent_at = v_now,
    expires_at = v_expires_at
  where inv.id = v_inv.id
  returning inv.expires_at
  into v_expires_at;

  return query select v_token, v_expires_at;
end;
$$;

revoke all on function public.rotate_business_invitation(uuid)
  from public, anon, service_role;
grant execute on function public.rotate_business_invitation(uuid)
  to authenticated;

-- Checks the per-business daily invitation email quota (10 / 24h in
-- `rate_limit_attempts`, advisory-locked), then rotates the pending invitation's
-- token, keeps `invited_by` intact, updates `last_sent_by`/`last_sent_at`, resets
-- its 7-day expiry, and returns metadata + raw token ONCE. If rate-limited or
-- refused, the existing token hash remains untouched. The quota row itself is
-- recorded afterwards via `record_invitation_email_sent` once Resend succeeds,
-- so failed provider deliveries never burn quota (see concurrency note above).
create or replace function public.rotate_business_invitation_for_email(
  p_invitation_id uuid
)
returns table(
  invitation_id uuid,
  business_id uuid,
  email text,
  role public.business_member_role,
  token text,
  expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_ttl constant interval := interval '7 days';
  c_email_limit constant integer := 10;
  c_email_window constant interval := interval '24 hours';

  v_uid uuid := auth.uid();
  v_caller_role public.business_member_role;
  v_inv public.business_invitations%rowtype;
  v_business_key text;
  v_now timestamptz;
  v_token text;
  v_token_hash text;
  v_expires_at timestamptz;
begin
  if v_uid is null then
    raise exception 'AUTHENTICATION_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if p_invitation_id is null then
    raise exception 'INVITATION_INVALID: invitation_id is required' using errcode = '22023';
  end if;

  select *
  into v_inv
  from public.business_invitations as inv
  where inv.id = p_invitation_id
  for update;

  if not found then
    raise exception 'INVITATION_NOT_FOUND: invitation not found' using errcode = 'P0002';
  end if;

  select bm.role
  into v_caller_role
  from public.business_members as bm
  where bm.business_id = v_inv.business_id
    and bm.user_id = v_uid;

  if v_caller_role is null or v_caller_role = 'staff' then
    raise exception 'MANAGER_REQUIRED: only a manager or owner can send invitation emails'
      using errcode = '42501';
  end if;

  if v_inv.role = 'manager' and v_caller_role <> 'owner' then
    raise exception 'OWNER_REQUIRED: only an owner can send a manager invitation email'
      using errcode = '42501';
  end if;

  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then
    raise exception 'INVITATION_NOT_PENDING: invitation is no longer pending'
      using errcode = 'P0007';
  end if;

  if exists (
    select 1
    from public.business_members as bm
    join auth.users as u on u.id = bm.user_id
    where bm.business_id = v_inv.business_id
      and pg_catalog.lower(u.email) = v_inv.email
      and u.deleted_at is null
  ) then
    raise exception 'INVITATION_MEMBER_EXISTS: this email already belongs to a team member'
      using errcode = 'P0007';
  end if;

  v_business_key := public.rate_limit_key(v_inv.business_id, '');
  if public.rate_limit_is_exceeded(
    'invitation_email_business',
    v_business_key,
    c_email_limit,
    c_email_window,
    true
  ) then
    raise exception 'RATE_LIMITED: too many invitation emails sent for this business'
      using errcode = 'P0006';
  end if;

  v_now := now();
  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')),
    'hex'
  );
  v_expires_at := v_now + c_ttl;

  update public.business_invitations as inv
  set
    token_hash = v_token_hash,
    last_sent_by = v_uid,
    last_sent_at = v_now,
    expires_at = v_expires_at
  where inv.id = v_inv.id
  returning inv.expires_at
  into v_expires_at;

  return query
    select v_inv.id, v_inv.business_id, v_inv.email, v_inv.role, v_token, v_expires_at;
end;
$$;

revoke all on function public.rotate_business_invitation_for_email(uuid)
  from public, anon, service_role;
grant execute on function public.rotate_business_invitation_for_email(uuid)
  to authenticated;

-- Records one successful invitation email delivery for `p_business_id` in
-- `rate_limit_attempts` (`bucket = 'invitation_email_business'`). Monotonic
-- (append-only): callers can never decrement/refund their own quota via PostgREST.
create or replace function public.record_invitation_email_sent(
  p_business_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'AUTHENTICATION_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if p_business_id is null then
    raise exception 'INVITATION_INVALID: business_id is required' using errcode = '22023';
  end if;

  if not public.is_business_manager_or_owner(p_business_id) then
    raise exception 'MANAGER_REQUIRED: only a manager or owner can record invitation emails'
      using errcode = '42501';
  end if;

  perform public.rate_limit_record(
    'invitation_email_business',
    public.rate_limit_key(p_business_id, '')
  );
end;
$$;

revoke all on function public.record_invitation_email_sent(uuid)
  from public, anon, service_role;
grant execute on function public.record_invitation_email_sent(uuid)
  to authenticated;

-- Revokes a pending invitation so its token can no longer be accepted.
create or replace function public.revoke_business_invitation(
  p_invitation_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_caller_role public.business_member_role;
  v_inv public.business_invitations%rowtype;
begin
  if v_uid is null then
    raise exception 'AUTHENTICATION_REQUIRED: authentication required' using errcode = '42501';
  end if;

  if p_invitation_id is null then
    raise exception 'INVITATION_INVALID: invitation_id is required' using errcode = '22023';
  end if;

  select *
  into v_inv
  from public.business_invitations as inv
  where inv.id = p_invitation_id
  for update;

  if not found then
    raise exception 'INVITATION_NOT_FOUND: invitation not found' using errcode = 'P0002';
  end if;

  select bm.role
  into v_caller_role
  from public.business_members as bm
  where bm.business_id = v_inv.business_id
    and bm.user_id = v_uid;

  if v_caller_role is null or v_caller_role = 'staff' then
    raise exception 'MANAGER_REQUIRED: only a manager or owner can revoke team invitations'
      using errcode = '42501';
  end if;

  if v_inv.role = 'manager' and v_caller_role <> 'owner' then
    raise exception 'OWNER_REQUIRED: only an owner can revoke a manager invitation'
      using errcode = '42501';
  end if;

  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then
    raise exception 'INVITATION_NOT_PENDING: invitation is no longer pending'
      using errcode = 'P0007';
  end if;

  update public.business_invitations as inv
  set revoked_at = now()
  where inv.id = v_inv.id;
end;
$$;

revoke all on function public.revoke_business_invitation(uuid)
  from public, anon, service_role;
grant execute on function public.revoke_business_invitation(uuid)
  to authenticated;

reset lock_timeout;
