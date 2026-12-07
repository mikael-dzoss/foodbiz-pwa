# Database Schema Specification

This document defines the canonical relational database schema for FoodBiz PWA on Supabase (PostgreSQL), derived from the domain models in [`src/domain/`](../../src/domain/) and functional requirements in [`FUNCTIONAL_SPECIFICATION.md`](../FUNCTIONAL_SPECIFICATION.md).

> **Contract Notice:** This reviewed schema serves as the single source of truth for database migrations (#119), Row Level Security (RLS) policies (#120), atomic order transactions (#121), and Supabase repository adapters (#122).

---

## 1. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
  BUSINESSES ||--o{ BUSINESS_MEMBERS : "has members"
  BUSINESSES ||--|| BUSINESS_SETTINGS : "configures"
  BUSINESSES ||--o{ PRODUCT_CATEGORIES : "organizes"
  BUSINESSES ||--o{ PRODUCTS : "owns"
  BUSINESSES ||--o{ GUESTS : "records"
  BUSINESSES ||--o{ ORDERS : "receives"
  BUSINESSES ||--o{ ORDER_ITEMS : "scopes"
  BUSINESSES ||--o{ EXPENSES : "tracks"
  BUSINESSES ||--o{ BETA_FEEDBACK : "collects"
  BUSINESSES ||--o{ ANALYTICS_EVENTS : "measures"

  PRODUCT_CATEGORIES ||--o{ PRODUCTS : "categorizes"
  GUESTS ||--o{ ORDERS : "places"
  ORDERS ||--|{ ORDER_ITEMS : "contains"
  PRODUCTS ||--o{ ORDER_ITEMS : "sold as snapshot"

  BUSINESSES {
    uuid id PK
    text name
    text slug UK
    text currency
    timestamptz created_at
    timestamptz updated_at
  }

  BUSINESS_MEMBERS {
    uuid id PK
    uuid business_id FK
    uuid user_id FK
    business_member_role role
    text preferred_locale "nullable ('en' | 'fr')"
    text tour_status "pending | completed | dismissed"
    text display_name "nullable; NFC trimmed 2-50 chars (#369)"
    text avatar_path "nullable; <user_id>/<uuid>.<ext> in manager-avatars (#369)"
    timestamptz created_at
  }

  BUSINESS_SETTINGS {
    uuid id PK
    uuid business_id FK "1:1 UK"
    text currency
    date_format date_format
    integer low_stock_threshold
    numeric tax_percentage
    boolean notifications
    timestamptz updated_at
  }

  PRODUCT_CATEGORIES {
    uuid id PK
    uuid business_id FK
    text name
    integer sort_order
    timestamptz created_at
  }

  PRODUCTS {
    uuid id PK
    uuid business_id FK
    uuid category_id FK
    text name
    text description
    integer price "cents >= 0"
    integer unit_cost "cents >= 0"
    integer stock ">= 0"
    boolean visible
    text image_url
    timestamptz created_at
    timestamptz updated_at
  }

  GUESTS {
    uuid id PK
    uuid business_id FK
    text name
    text phone "E.164 (UK with business_id)"
    text email
    text address
    text notes
    timestamptz erased_at "nullable; set on GDPR erasure (#314)"
    timestamptz created_at
  }

  ORDERS {
    uuid id PK
    uuid business_id FK
    integer order_number "scoped UK"
    uuid guest_id FK "nullable"
    text guest_name
    order_service_type service_type
    order_channel channel
    order_status status
    order_paid_status paid
    order_payment_preference payment_preference
    order_payment_method payment_method "nullable"
    timestamptz paid_at "nullable"
    date requested_date
    time requested_time "nullable"
    integer total_amount "cents >= 0"
    text tracking_token UK
    uuid idempotency_key "nullable; unique per business when set"
    text cancellation_reason "nullable"
    text notes "nullable"
    timestamptz created_at
    timestamptz updated_at
  }

  ORDER_ITEMS {
    uuid id PK
    uuid order_id FK
    uuid business_id FK
    uuid product_id FK "nullable snapshot"
    text product_name
    integer quantity ">= 1"
    integer unit_price "cents >= 0"
    integer total_price "cents >= 0"
    timestamptz created_at
  }

  EXPENSES {
    uuid id PK
    uuid business_id FK
    integer amount "cents >= 0"
    date date
    text description
    text[] tags
    timestamptz created_at
  }

  BETA_FEEDBACK {
    uuid id PK
    timestamptz created_at
    text surface "storefront | manager"
    text path "1-512 chars"
    text locale "en | fr"
    text theme "nullable; light | dark | system"
    text viewport "nullable; <= 32 chars"
    text user_agent "nullable; <= 512 chars"
    text release "nullable; <= 64 chars"
    uuid business_id FK "on delete cascade"
    uuid member_user_id FK "nullable; auth.users on delete set null"
    text message "10-4000 trimmed chars"
    text[] attachment_paths "cardinality <= 3; <id>/<n>.webp"
    text status "new | triaged | done"
    text triage_note "nullable"
  }

  ANALYTICS_EVENTS {
    uuid id PK
    timestamptz occurred_at
    text kind "page_view | feature_interest"
    text surface "storefront | manager"
    uuid business_id FK "nullable; on delete cascade"
    text path "1-512 chars; token-stripped"
    text feature_key "nullable; required for feature_interest"
    text locale "nullable; en | fr"
    text referrer_host "nullable; host only"
    text device_class "nullable; mobile | desktop"
  }
```

---

## 2. Design Principles & Architecture Standards

1. **Strict Multi-Tenancy Scoping:** Every business entity stores `business_id uuid not null references businesses(id) on delete cascade`. Even child tables such as `order_items` explicitly carry `business_id` to allow direct RLS evaluation without costly joins.
2. **Deterministic Primary Keys:** Primary keys use `uuid default gen_random_uuid()`.
3. **Integer Minor Units for Currency:** In alignment with `moneySchema` (`src/domain/common.ts`) and backend guidelines, currency amounts are stored as integer cents (`integer check (amount >= 0)`), preventing floating-point rounding errors.
4. **Native PostgreSQL Enums:** Categorical domains are modeled as explicit PostgreSQL `ENUM` types, matching TypeScript Zod enums in `src/domain/`.
5. **Business Rules Enforcement:**
   - **Negative inventory prevention:** `stock integer not null check (stock >= 0)`.
   - **Soft deletion / catalog visibility:** `visible boolean not null default true`.
   - **Guest phone deduplication:** `UNIQUE (business_id, phone) WHERE phone IS NOT NULL`.
   - **Order tracking dual access:**
     - **Direct Link (Capability Token):** Cryptographically random `tracking_token text not null unique` allowing 1-click guest tracking (`/[locale]/order/[token]`) without sign-in.
     - **Ticket N° + Phone Lookup:** Customers who lose their direct link or hold a physical counter ticket can look up their live order using `order_number` (ticket #) and their validated E.164 phone number via the `storefront_order_tracking_token` RPC (rate limited, see 5.5).
   - **Order number scoping:** Sequential `order_number` per business enforced via `UNIQUE (business_id, order_number)`.
   - **Payment integrity:** Orders with `paid = 'paid'` require both `payment_method` and `paid_at`.
   - **Tenant-safe references:** the foreign keys are composite on `(business_id, id)`, so a row can only reference a row of its own business: `products (business_id, category_id)` → `product_categories` (restrict), `orders (business_id, guest_id)` → `guests` (restrict), `order_items (business_id, order_id)` → `orders` (cascade), `order_items (business_id, product_id)` → `products` (`on delete set null (product_id)`, the column-list form keeps `business_id`). Migrations 16-23 add them without locking writes: concurrent unique indexes, constraints promoted from the indexes, composite keys added `NOT VALID` after a pre-check that lists any offending ids, validated in a later file, then the single-column keys are dropped.
   - **Case-insensitive category names:** unique index on `(business_id, lower(btrim(name)))`, added after a pre-check that lists duplicates (migrations 20-21).

---

## 3. SQL DDL Specification

```sql
-- ============================================================================
-- FoodBiz PWA — Core Schema DDL
-- ============================================================================

-- Extensions
create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- Custom ENUM Types
-- ----------------------------------------------------------------------------
create type category_role as enum ('regular', 'drinks', 'snacks');
create type business_member_role as enum ('owner', 'manager', 'staff');
create type date_format as enum ('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD');

create type order_status as enum (
  'NEW',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'COMPLETED',
  'CANCELLED'
);

create type order_paid_status as enum ('paid', 'unpaid');
create type order_service_type as enum ('pickup', 'delivery', 'dine-in');
create type order_delivery_method as enum ('standard', 'collection_point'); -- 20260101000037
create type order_channel as enum ('storefront', 'phone', 'whatsapp', 'in-person');
create type order_payment_preference as enum ('revolut', 'wero', 'on_handover');
create type order_payment_method as enum ('cash', 'revolut', 'wero', 'card');

-- ----------------------------------------------------------------------------
-- 1. Businesses & Tenancy
-- ----------------------------------------------------------------------------
create table businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) >= 1),
  instagram_url text check (instagram_url = '' or instagram_url ~ '^https://'),
  facebook_url text check (facebook_url = '' or facebook_url ~ '^https://'),
  tiktok_url text check (tiktok_url = '' or tiktok_url ~ '^https://'),
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  currency text not null default 'EUR' check (currency = 'EUR'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint businesses_slug_unique unique (slug)
);

create table business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role business_member_role not null default 'staff',
  preferred_locale text check (preferred_locale is null or preferred_locale in ('en', 'fr')),
  tour_status text not null default 'pending'
    check (tour_status in ('pending', 'completed', 'dismissed')),
  display_name text, -- NFC-normalized, trimmed, collapsed whitespace, no C0/C1 control chars, 2–50 code points (20260101000047)
  avatar_path text, -- private storage object path `<user_id>/<uuid>.(jpg|jpeg|png|webp)` in `manager-avatars` (20260101000047)
  created_at timestamptz not null default now(),
  constraint business_members_business_user_unique unique (business_id, user_id)
);

create index idx_business_members_business_id on business_members(business_id);
create index idx_business_members_user_id on business_members(user_id);

create table business_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  email text not null check (
    email = lower(btrim(email))
    and char_length(email) between 3 and 254
    and email !~ '[\u0001-\u001F\u007F-\u009F]'
    and email ~ '^([a-z0-9_''+-]+\.)*[a-z0-9_''+-]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$'
  ),
  role business_member_role not null check (role in ('manager', 'staff')),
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

create unique index uq_business_invitations_pending_email
  on business_invitations (business_id, lower(email))
  where accepted_at is null and revoked_at is null;
create index idx_business_invitations_business_created
  on business_invitations (business_id, created_at desc);
create index idx_business_invitations_invited_by
  on business_invitations (invited_by) where invited_by is not null;
create index idx_business_invitations_last_sent_by
  on business_invitations (last_sent_by) where last_sent_by is not null;
create index idx_business_invitations_accepted_by
  on business_invitations (accepted_by) where accepted_by is not null;

create table business_settings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  currency text not null default 'EUR' check (currency = 'EUR'),
  date_format date_format not null default 'DD/MM/YYYY',
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  tax_percentage numeric(5, 2) not null default 0 check (tax_percentage >= 0 and tax_percentage <= 100),
  notifications boolean not null default true,
  -- Display-only preparation lead time (#225); '~' is added on display
  lead_time_value integer not null default 1 check (lead_time_value between 1 and 999),
  lead_time_unit text not null default 'business_days'
    check (lead_time_unit in ('minutes', 'hours', 'business_days')),
  -- Business operating time zone (#168): IANA name, validated by trigger (see 5.2.3)
  timezone text not null default 'Europe/Paris',
  -- Enabled payment options (#377 adds "card": false by default)
  payment_methods jsonb not null default '{"cash": true, "card": false, "revolut": true, "wero": true}'::jsonb,
  -- Structured weekly opening hours (#372): nullable jsonb validated by valid_weekly_hours (see 5.2.4)
  -- Structured weekly opening hours (#372) and exceptions (#375) (see 5.2.4)
  weekly_hours jsonb null constraint business_settings_weekly_hours_valid check (weekly_hours is null or public.valid_weekly_hours(weekly_hours)),
  hours_exceptions jsonb not null default '[]'::jsonb constraint business_settings_hours_exceptions_valid check (public.valid_hours_exceptions(hours_exceptions)),
  -- service_types keys: pickup, standardDelivery, collectionPoint, dineIn (20260101000037; shop_pickup_enabled was folded into `pickup` and dropped)
  updated_at timestamptz not null default now(),
  constraint business_settings_business_id_unique unique (business_id)
);

-- Collection points, formerly pickup_locations (#385, renamed by 20260101000037; see 5.2.5)
create table collection_points (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  description text null check (char_length(description) <= 200),
  address text not null check (char_length(address) between 1 and 200),
  postcode text not null check (postcode ~ '^[0-9]{5}$'),
  fee_cents integer not null default 0 check (fee_cents between 0 and 10000), -- 0 = free
  weekly_hours jsonb null check (weekly_hours is null or public.valid_weekly_hours(weekly_hours)),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint collection_points_business_id_id_key unique (business_id, id)
);

create index idx_collection_points_business_sort on collection_points(business_id, sort_order);

-- ----------------------------------------------------------------------------
-- 2. Product Catalog & Inventory
-- ----------------------------------------------------------------------------
create table product_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 50),
  sort_order integer not null default 0 check (sort_order >= 0),
  role category_role not null default 'regular',
  created_at timestamptz not null default now(),
  constraint product_categories_business_name_unique unique (business_id, name)
);

create index idx_product_categories_business_sort on product_categories(business_id, sort_order);

create table products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  category_id uuid not null references product_categories(id) on delete restrict,
  name text not null check (char_length(trim(name)) >= 1),
  description text check (description is null or char_length(description) <= 1000),
  price integer not null check (price >= 0), -- integer cents
  unit_cost integer not null default 0 check (unit_cost >= 0), -- integer cents
  stock integer not null default 0 check (stock >= 0), -- negative inventory prevention
  visible boolean not null default true, -- soft deletion / catalog visibility
  allergens text[] not null default '{}',
  suggest_add_ons boolean not null default true,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_products_business_category on products(business_id, category_id);
create index idx_products_business_visible on products(business_id, visible);
create index idx_products_business_name on products(business_id, name);
create index idx_products_category_id on products(category_id); -- FK check on category delete (20260101000008)

-- ----------------------------------------------------------------------------
-- 3. Guests (Storefront Customers)
-- ----------------------------------------------------------------------------
-- Note on right-to-erasure (#314): guests are scrubbed in place via the owner-only
-- SECURITY DEFINER RPC `erase_guest_contact_details` (name = '***', phone/email/address/notes = null,
-- erased_at = now()) rather than deleted so historical orders keep a valid guest_id and 10-year accounting records.
create table guests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 50),
  phone text check (phone is null or phone ~ '^\+[1-9]\d{6,14}$'), -- E.164 canonical
  email text check (email is null or email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
  address text,
  notes text,
  erased_at timestamptz, -- nullable; populated by erase_guest_contact_details (migration 20260101000046)
  created_at timestamptz not null default now()
);

-- Unique phone per business when phone is provided (AC requirement)
create unique index idx_guests_business_phone_unique on guests(business_id, phone) where phone is not null;
create index idx_guests_business_created on guests(business_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 4. Orders & Order Items
-- ----------------------------------------------------------------------------
create table orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  order_number integer not null check (order_number > 0),
  guest_id uuid not null references guests(id) on delete restrict,
  submitted_name text check (submitted_name is null or char_length(trim(submitted_name)) between 2 and 50), -- audit only on name mismatch
  service_type order_service_type not null,
  channel order_channel not null,
  status order_status not null default 'NEW',
  paid order_paid_status not null default 'unpaid',
  payment_preference order_payment_preference not null default 'on_handover',
  payment_method order_payment_method,
  paid_at timestamptz,
  requested_date date not null,
  requested_time time,
  total_amount integer not null check (total_amount >= 0), -- integer cents
  tracking_token text not null default encode(gen_random_bytes(16), 'hex'), -- public order tracking token
  idempotency_key uuid, -- added by 20260101000012; client-generated retry key (see 5.5)
  idempotency_payload_hash text, -- added by 20260101000012; SHA-256 of the placed payload, NULL on legacy rows
  cancellation_reason text,
  notes text,
  collection_point_id uuid, -- relay collection point; composite FK (business_id, collection_point_id) -> collection_points, on delete set null (the snapshot below survives); renamed from pickup_location_id by 20260101000037
  delivery_method order_delivery_method, -- 20260101000037: 'standard' | 'collection_point'; not null exactly when service_type = 'delivery'
  collection_point_name text, -- snapshot at placement (required for delivery_method = 'collection_point')
  collection_point_address text, -- 20260101000036: snapshot at placement, "<address>, <postcode>"
  collection_point_fee_cents integer not null default 0 check (collection_point_fee_cents >= 0), -- collection point fee stored on the order (already in total_amount); renamed from pickup_fee_cents
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_business_number_unique unique (business_id, order_number),
  constraint orders_tracking_token_unique unique (tracking_token),
  constraint orders_paid_consistency check (
    paid = 'unpaid' or (payment_method is not null and paid_at is not null)
  ),
  constraint orders_delivery_method_consistency check ((service_type = 'delivery') = (delivery_method is not null)),
  constraint orders_fulfilment_consistency check (
    case
      when delivery_method = 'standard' then
        delivery_address is not null and collection_point_id is null and collection_point_name is null
        and collection_point_address is null and collection_point_fee_cents = 0
      when delivery_method = 'collection_point' then collection_point_name is not null
      else collection_point_id is null and collection_point_name is null
        and collection_point_address is null and collection_point_fee_cents = 0
    end
  )
);

create index idx_orders_business_status on orders(business_id, status);
create index idx_orders_business_requested_date on orders(business_id, requested_date);
create index idx_orders_business_guest on orders(business_id, guest_id);
create index idx_orders_business_created on orders(business_id, created_at desc);
-- idx_orders_tracking_token duplicated orders_tracking_token_unique and was dropped (20260101000007)
create index idx_orders_guest_id on orders(guest_id); -- FK check on guest delete (20260101000009)
create unique index idx_orders_business_idempotency_key
  on orders(business_id, idempotency_key) where idempotency_key is not null; -- 20260101000013 (created concurrently)
create index idx_orders_collection_point_id
  on orders(collection_point_id) where collection_point_id is not null; -- FK check on collection point delete

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  product_id uuid references products(id) on delete set null, -- snapshot retains line if product is deleted
  product_name text not null check (char_length(trim(product_name)) >= 1),
  quantity integer not null check (quantity >= 1),
  unit_price integer not null check (unit_price >= 0), -- integer cents at time of order
  total_price integer not null check (total_price >= 0), -- integer cents
  created_at timestamptz not null default now()
);

create index idx_order_items_order_id on order_items(order_id);
create index idx_order_items_business_product on order_items(business_id, product_id);
create index idx_order_items_product_id on order_items(product_id); -- FK action on product delete (20260101000010)

-- ----------------------------------------------------------------------------
-- 5. Expenses
-- ----------------------------------------------------------------------------
create table expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  amount integer not null check (amount >= 0), -- integer cents
  date date not null,
  description text not null check (char_length(trim(description)) >= 1),
  tags text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index idx_expenses_business_date on expenses(business_id, date desc);
create index idx_expenses_tags_gin on expenses using gin (tags);

-- ----------------------------------------------------------------------------
-- 6. Updated_at Trigger Automation
-- ----------------------------------------------------------------------------
create or replace function set_updated_at()
returns trigger
language plpgsql
set search_path = '' -- pinned by 20260101000007 (now() lives in pg_catalog)
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trigger_businesses_updated_at
  before update on businesses
  for each row execute function set_updated_at();

create trigger trigger_business_settings_updated_at
  before update on business_settings
  for each row execute function set_updated_at();

create trigger trigger_products_updated_at
  before update on products
  for each row execute function set_updated_at();

create trigger trigger_orders_updated_at
  before update on orders
  for each row execute function set_updated_at();

-- Storage purge queue populated by purge_unbound_accounts() (#517);
-- swept asynchronously by the future Storage API job via service_role.
create table storage_purge_queue (
  id bigint generated always as identity primary key,
  bucket_id text not null,
  object_name text not null,
  reason text not null check (
    reason in ('unbound_user_avatar', 'feedback_retention', 'orphan_feedback_screenshot')
  ),
  enqueued_at timestamptz not null default now(),
  unique (bucket_id, object_name)
);

create index idx_storage_purge_queue_enqueued_at
  on storage_purge_queue (enqueued_at, id);

-- Cookieless product analytics (#110; write-only for API roles via record_analytics_event RPC)
create table analytics_events (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  kind text not null check (kind in ('page_view', 'feature_interest')),
  surface text not null check (surface in ('storefront', 'manager')),
  business_id uuid references businesses(id) on delete cascade,
  path text not null check (
    char_length(path) between 1 and 512
    and path ~ '^/[^\s]*$'
    and path !~ '//'
    and path !~ '[?#]'
    and path !~ '[\u0001-\u001F\u007F-\u009F]'
    and (
      path !~* '^(/[a-z]{2})?/order/'
      or path ~ '^(/[a-z]{2})?/order/\[token\](/.*)?$'
    )
    and (
      path !~* '^/manage/invite/'
      or path ~ '^/manage/invite/(\[token\]|accept)(/.*)?$'
    )
  ),
  feature_key text check (
    feature_key is null
    or feature_key ~ '^[a-z0-9_.-]{1,128}$'
  ),
  locale text check (locale is null or locale in ('en', 'fr')),
  referrer_host text check (
    referrer_host is null
    or referrer_host ~ '^[a-z0-9.-]{1,253}$'
  ),
  device_class text check (device_class is null or device_class in ('mobile', 'desktop')),
  constraint analytics_events_feature_key_consistency check (
    (kind = 'feature_interest' and feature_key is not null)
    or (kind = 'page_view' and feature_key is null)
  )
);

create index idx_analytics_events_business_kind_occurred
  on analytics_events (business_id, kind, occurred_at desc);
create index idx_analytics_events_occurred_at
  on analytics_events (occurred_at, id);
```

---

## 4. Indexing Strategy Summary

| Table                  | Index Name                                     | Columns / Expressions                   | Type                    | Rationale                                                             |
| :--------------------- | :--------------------------------------------- | :-------------------------------------- | :---------------------- | :-------------------------------------------------------------------- |
| `businesses`           | `businesses_slug_unique`                       | `(slug)`                                | B-tree (Unique)         | Fast domain & storefront slug resolution                              |
| `business_members`     | `idx_business_members_business_id`             | `(business_id)`                         | B-tree                  | Member listing and tenant filtering                                   |
| `business_members`     | `idx_business_members_user_id`                 | `(user_id)`                             | B-tree                  | RLS helper function query on `auth.uid()`                             |
| `business_settings`    | `business_settings_business_id_unique`         | `(business_id)`                         | B-tree (Unique)         | 1:1 business settings lookup                                          |
| `product_categories`   | `idx_product_categories_business_sort`         | `(business_id, sort_order)`             | B-tree                  | Ordered category display in manager & storefront                      |
| `products`             | `idx_products_business_category`               | `(business_id, category_id)`            | B-tree                  | Filter products by category                                           |
| `products`             | `idx_products_business_visible`                | `(business_id, visible)`                | B-tree                  | Storefront catalog listing (active items only)                        |
| `products`             | `idx_products_business_name`                   | `(business_id, name)`                   | B-tree                  | Manager product search and sorting                                    |
| `products`             | `idx_products_category_id`                     | `(category_id)`                         | B-tree                  | FK check when a category is deleted                                   |
| `product_categories`   | `uq_product_categories_business_name_ci`       | `(business_id, lower(btrim(name)))`     | B-tree (Unique)         | Category names unique per business ignoring case (as the app does)    |
| `product_categories`   | `product_categories_business_id_id_unique`     | `(business_id, id)`                     | B-tree (Unique)         | Parent side of the tenant-safe composite foreign key                  |
| `products`             | `products_business_id_id_unique`               | `(business_id, id)`                     | B-tree (Unique)         | Parent side of `order_items_business_product_fkey`                    |
| `guests`               | `guests_business_id_id_unique`                 | `(business_id, id)`                     | B-tree (Unique)         | Parent side of `orders_business_guest_fkey`                           |
| `orders`               | `orders_business_id_id_unique`                 | `(business_id, id)`                     | B-tree (Unique)         | Parent side of `order_items_business_order_fkey`                      |
| `guests`               | `idx_guests_business_phone_unique`             | `(business_id, phone)`                  | B-tree (Unique Partial) | Prevents duplicate guest records with the same phone                  |
| `guests`               | `idx_guests_business_created`                  | `(business_id, created_at desc)`        | B-tree                  | Recent customer lookups                                               |
| `orders`               | `idx_orders_business_status`                   | `(business_id, status)`                 | B-tree                  | Order board filtering (`NEW`, `PREPARING`, etc.)                      |
| `orders`               | `idx_orders_business_requested_date`           | `(business_id, requested_date)`         | B-tree                  | Kitchen dispatch by day                                               |
| `orders`               | `idx_orders_business_guest`                    | `(business_id, guest_id)`               | B-tree                  | Order history per customer                                            |
| `orders`               | `orders_tracking_token_unique`                 | `(tracking_token)`                      | B-tree (Unique)         | Public order tracking lookup (`/[locale]/order/[token]`)              |
| `orders`               | `idx_orders_guest_id`                          | `(guest_id)`                            | B-tree                  | FK check when a guest is deleted                                      |
| `orders`               | `idx_orders_business_idempotency_key`          | `(business_id, idempotency_key)`        | B-tree (Unique Partial) | Idempotent `place_order` replay (`idempotency_key` set)               |
| `order_items`          | `idx_order_items_order_id`                     | `(order_id)`                            | B-tree                  | Order details retrieval                                               |
| `order_items`          | `idx_order_items_business_product`             | `(business_id, product_id)`             | B-tree                  | Sales per product reporting                                           |
| `order_items`          | `idx_order_items_product_id`                   | `(product_id)`                          | B-tree                  | FK action when a product is deleted                                   |
| `rate_limit_attempts`  | `idx_rate_limit_attempts_bucket_key_created`   | `(bucket, key_hash, created_at)`        | B-tree                  | Window counts and opportunistic pruning (see 5.5)                     |
| `expenses`             | `idx_expenses_business_date`                   | `(business_id, date desc)`              | B-tree                  | Monthly KPI and analytics time ranges                                 |
| `expenses`             | `idx_expenses_tags_gin`                        | `(tags)`                                | GIN                     | Fast tag filtering (`tags @> array['Ingredients']`)                   |
| `beta_feedback`        | `idx_beta_feedback_business_created`           | `(business_id, created_at desc)`        | B-tree                  | Owner feedback triage ordered by recency per business (#514)          |
| `beta_feedback`        | `idx_beta_feedback_member_user_id`             | `(member_user_id)`                      | B-tree (Partial)        | FK `on delete set null` check when deleting an `auth.users` row       |
| `beta_feedback`        | `idx_beta_feedback_created_at`                 | `(created_at)`                          | B-tree                  | Batch retention sweep for feedback older than 180 days (#517, #514)   |
| `beta_feedback`        | `idx_beta_feedback_attachment_paths_gin`       | `(attachment_paths)`                    | GIN                     | Fast orphan check against `beta_feedback.attachment_paths` (#517)     |
| `business_invitations` | `business_invitations_token_hash_unique`       | `(token_hash)`                          | B-tree (Unique)         | O(1) lookup by hashed single-use token on acceptance (#520, #521)     |
| `business_invitations` | `uq_business_invitations_pending_email`        | `(business_id, lower(email))`           | B-tree (Unique Partial) | At most one pending invitation per email per business (#520)          |
| `business_invitations` | `idx_business_invitations_business_created`    | `(business_id, created_at desc)`        | B-tree                  | Pending invitation listing by recency and `business_id` FK cascade    |
| `business_invitations` | `idx_business_invitations_invited_by`          | `(invited_by)`                          | B-tree (Partial)        | FK `on delete set null` check when deleting an `auth.users` row       |
| `business_invitations` | `idx_business_invitations_last_sent_by`        | `(last_sent_by)`                        | B-tree (Partial)        | FK `on delete set null` check when deleting an `auth.users` row       |
| `business_invitations` | `idx_business_invitations_accepted_by`         | `(accepted_by)`                         | B-tree (Partial)        | FK `on delete set null` check when deleting an `auth.users` row       |
| `business_invitations` | `idx_business_invitations_pending_btrim_email` | `(lower(btrim(email)), expires_at)`     | B-tree (Partial)        | Pending unexpired invitation lookup during account purge (#517)       |
| `business_invitations` | `idx_business_invitations_retention_accepted`  | `(accepted_at)`                         | B-tree (Partial)        | Batch retention sweep for accepted invitations > 90 days (#517)       |
| `business_invitations` | `idx_business_invitations_retention_revoked`   | `(revoked_at)`                          | B-tree (Partial)        | Batch retention sweep for revoked invitations > 90 days (#517)        |
| `business_invitations` | `idx_business_invitations_retention_expired`   | `(expires_at)`                          | B-tree (Partial)        | Batch retention sweep for expired invitations > 90 days (#517)        |
| `storage_purge_queue`  | `idx_storage_purge_queue_enqueued_at`          | `(enqueued_at, id)`                     | B-tree                  | Batch consumption ordering for the Storage API sweeper (#517)         |
| `analytics_events`     | `idx_analytics_events_business_kind_occurred`  | `(business_id, kind, occurred_at desc)` | B-tree                  | Dashboard queries per business, event kind, and date range (#110)     |
| `analytics_events`     | `idx_analytics_events_occurred_at`             | `(occurred_at, id)`                     | B-tree                  | Multi-batch retention sweep for analytics older than 13 months (#110) |

---

## 5. Security & Row Level Security (RLS) Strategy

All tables will have RLS enabled (`alter table <name> enable row level security;`).

### 5.1 Membership Role Helpers

```sql
-- True for any role ('owner', 'manager', 'staff') in the business (20260101000001)
create or replace function public.is_business_member(target_business_id uuid)
returns boolean security definer set search_path = public as $$
  select exists (
    select 1 from public.business_members
    where business_id = target_business_id
      and user_id = (select auth.uid())
  );
$$ language sql stable;

-- True for 'owner' or 'manager' only (20260101000048; execute granted to authenticated, service_role)
create or replace function public.is_business_manager_or_owner(target_business_id uuid)
returns boolean security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_members
    where business_id = target_business_id
      and user_id = (select auth.uid())
      and role in ('owner', 'manager')
  );
$$ language sql stable;

-- True for 'owner' only (20260101000001)
create or replace function public.is_business_owner(target_business_id uuid)
returns boolean security definer set search_path = public as $$
  select exists (
    select 1 from public.business_members
    where business_id = target_business_id
      and user_id = (select auth.uid())
      and role = 'owner'
  );
$$ language sql stable;
```

### 5.2 Access Control Matrix

| Table / Bucket         | `anon` (Storefront Customer)                                                                                                                                                                 | `authenticated` — `staff` (Ops-only, #519)                                                                                                    | `authenticated` — `manager` / `owner`                                                                                                                                                  |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `businesses`           | `SELECT` public profile by `slug`                                                                                                                                                            | `SELECT` only (no `UPDATE`/`DELETE`)                                                                                                          | `SELECT`; `UPDATE` via `is_business_manager_or_owner(id)` (changing `slug` needs `owner` trigger); `DELETE` for `owner` only                                                           |
| `business_members`     | Deny                                                                                                                                                                                         | `SELECT` own business; self-service `update_my_onboarding` & `update_my_profile` RPCs only                                                    | Same `SELECT` & self-service RPCs; no direct `UPDATE`/`DELETE`; `INSERT`, `update_business_member_role`, and `remove_business_member` RPCs for `owner` only                            |
| `business_invitations` | Deny all                                                                                                                                                                                     | **Deny all** (RLS hidden; RPCs raise `MANAGER_REQUIRED` `42501`)                                                                              | Column-level `SELECT` via `is_business_manager_or_owner(business_id)` **excluding `token_hash`**; no direct writes — RPCs only (`owner`: `manager` & `staff`; `manager`: `staff` only) |
| `business_settings`    | `SELECT` on the storefront column list only (`business_settings_select_anon` + column grants, #120)                                                                                          | `SELECT` own business (`is_business_member`); no writes                                                                                       | `SELECT`; `UPDATE` via `is_business_manager_or_owner(business_id)` (payment columns need `owner` trigger); `INSERT` for `owner`; no `DELETE` for anyone                                |
| `product_categories`   | `SELECT` for active businesses                                                                                                                                                               | `SELECT` only (no `INSERT`/`UPDATE`/`DELETE`)                                                                                                 | `SELECT`; `INSERT`/`UPDATE`/`DELETE` via `is_business_manager_or_owner(business_id)`                                                                                                   |
| `products`             | `SELECT` where `visible = true`, **public columns only** (no `unit_cost`, see 5.5)                                                                                                           | `SELECT` own business; `UPDATE` **`stock` only** (trigger raises `MANAGER_REQUIRED` on any other column change)                               | `SELECT`; `INSERT`/`UPDATE` (all columns) via `is_business_manager_or_owner(business_id)`; `DELETE` for `owner` only                                                                   |
| `guests`               | Direct read denied; inserted via atomic checkout function (#121)                                                                                                                             | `SELECT`/`INSERT`/`UPDATE` via `is_business_member(business_id)`; no `DELETE` or GDPR erasure                                                 | `SELECT`/`INSERT`/`UPDATE` via `is_business_member(business_id)`; `DELETE` and `erase_guest_contact_details` RPC for `owner` only                                                      |
| `orders`               | No direct access: RPC only (`place_order`, `get_order_by_tracking_token`, `storefront_order_tracking_token`)                                                                                 | `SELECT` via `is_business_member(business_id)`; ops RPCs only (no direct writes, no refunds, no `DELETE`)                                     | `SELECT` via `is_business_member(business_id)`; ops RPCs; `record_order_refund` RPC, `erase_guest_contact_details` scrub and `DELETE` for `owner` only                                 |
| `order_items`          | No direct access: item snapshots only inside the `get_order_by_tracking_token` RPC payload                                                                                                   | `SELECT` via `is_business_member(business_id)`; no direct write (`place_order`, `replace_order_items`)                                        | `SELECT` via `is_business_member(business_id)`; no direct write (`place_order`, `replace_order_items`)                                                                                 |
| `collection_points`    | `SELECT` where `is_active` (storefront; explicit `SELECT`-only grant)                                                                                                                        | `SELECT` active rows or any row of own business; no writes (`reorder_collection_points` raises `MANAGER_REQUIRED`)                            | `SELECT`; `INSERT`/`UPDATE`/`DELETE` and `reorder_collection_points` via `is_business_manager_or_owner(business_id)` (max 20 per business)                                             |
| `rate_limit_attempts`  | No access (RLS, no policies, privileges revoked); written by `SECURITY DEFINER` functions only                                                                                               | No access                                                                                                                                     | No access                                                                                                                                                                              |
| `expenses`             | Deny all                                                                                                                                                                                     | **Deny all** (`SELECT`/`INSERT`/`UPDATE`/`DELETE`)                                                                                            | `SELECT`/`INSERT`/`UPDATE` via `is_business_manager_or_owner(business_id)`; `DELETE` for `owner` only                                                                                  |
| `product-images`       | Public bucket URL read only (no `storage.objects` access)                                                                                                                                    | Public bucket URL read only; **no** `storage.objects` `SELECT`/`INSERT`/`UPDATE`/`DELETE`                                                     | `SELECT`/`INSERT`/`UPDATE`/`DELETE` under `<business_id>/*` via `can_manage_product_image` (`is_business_manager_or_owner`)                                                            |
| `business-images`      | Public bucket URL read only (no `storage.objects` access)                                                                                                                                    | Public bucket URL read only; **no** `storage.objects` `SELECT`/`INSERT`/`UPDATE`/`DELETE`                                                     | `SELECT`/`INSERT`/`UPDATE`/`DELETE` under `<business_id>/*` via `can_manage_product_image` (`is_business_manager_or_owner`)                                                            |
| `manager-avatars`      | Deny all (private bucket)                                                                                                                                                                    | `SELECT` shared-business avatars; `INSERT`/`UPDATE`/`DELETE` own `<auth.uid()>/*` folder                                                      | Same as `staff` (per-member self-service)                                                                                                                                              |
| `beta_feedback`        | No direct access (RLS enabled, zero policies, privileges revoked); `storefront` insert only via `submit_beta_feedback` (`member_user_id = null`)                                             | No direct access; insert via `submit_beta_feedback` (`member_user_id = auth.uid()` for own business, `null` on another business's storefront) | No direct access; insert via `submit_beta_feedback` (owner reads/triages via Supabase dashboard / `service_role`)                                                                      |
| `feedback-screenshots` | `INSERT` only to a pre-recorded `<feedback_id>/<n>.webp` path of a row < 15 min old (private; no read/update/delete)                                                                         | Same as `anon` (write-once upload via `can_upload_feedback_attachment`, no listing/upsert/delete)                                             | Same as `anon` (owner reads/purges via Supabase dashboard / `service_role`)                                                                                                            |
| `storage_purge_queue`  | No access (RLS enabled, no policies, privileges revoked)                                                                                                                                     | No access                                                                                                                                     | No access (`postgres` inserts via `purge_unbound_accounts()`; `service_role` reads/deletes for future sweeper)                                                                         |
| `analytics_events`     | No direct access (RLS enabled, zero policies, privileges revoked); `storefront` and unauthenticated `manager` login insert only via `record_analytics_event` (`business_id = null` on login) | No direct access; insert via `record_analytics_event`                                                                                         | No direct access; insert via `record_analytics_event` (owner reads via Supabase dashboard / `service_role`)                                                                            |

### 5.2.1 Roles: `staff` ops-only & owner-only actions

`business_members.role` is `owner`, `manager` or `staff`:

- **Staff ops-only restrictions (`is_business_manager_or_owner`; migration `20260101000048_staff_ops_only.sql`, #519):**
  - RLS policies on `expenses` (`SELECT`/`INSERT`/`UPDATE`), `businesses` (`UPDATE`), `business_settings` (`UPDATE`), `collection_points` (`INSERT`/`UPDATE`/`DELETE`), `product_categories` (`INSERT`/`UPDATE`/`DELETE`) and `products` (`INSERT`) require `public.is_business_manager_or_owner(...)` instead of `is_business_member(...)`.
  - `products.UPDATE` stays guarded by `is_business_member(business_id)` so staff can adjust `stock` (and order RPCs decrement/restore `stock`), while the `BEFORE UPDATE` trigger `products_staff_stock_only` (calling `public.enforce_owner_only_columns()`) checks `(pg_catalog.to_jsonb(new) operator(pg_catalog.-) array['stock', 'updated_at']) is distinct from (pg_catalog.to_jsonb(old) operator(pg_catalog.-) array['stock', 'updated_at'])` and raises `MANAGER_REQUIRED` (SQLSTATE `42501`) unless the caller satisfies `is_business_manager_or_owner` on both `old.business_id` and `new.business_id`. Comparing `to_jsonb` minus `stock`/`updated_at` fails closed on any future column added to `products`. Writing an unchanged column back to its current value is not a change, and `auth.uid() is null` (`service_role`, direct DB connections) remains exempt.
  - `reorder_collection_points(uuid, uuid[])` (`SECURITY INVOKER`) checks `is_business_manager_or_owner(p_business_id)` when `auth.uid() is not null`, raising `MANAGER_REQUIRED` (`42501`) rather than silently updating 0 rows for staff.
  - `public.can_manage_product_image(text)` (`SECURITY DEFINER`, `set search_path = ''`) delegates to `is_business_manager_or_owner`, blocking `staff` on both `product-images` and `business-images` `storage.objects` policies. Both buckets remain public for image display by URL.
- **Owner-only actions (`is_business_owner`; migration `20260101000028_owner_only_actions.sql`):**

- `business_settings.revolut_revtag`, `wero_identifier`, `payment_methods`, `payment_instructions_en`, `payment_instructions_fr` (there is no bank-details column; payment instructions is where bank details would be typed) and `businesses.slug`: a `BEFORE UPDATE` trigger (`enforce_owner_only_columns`) raises `OWNER_REQUIRED` (SQLSTATE `42501`) when one of them changes and the caller is a non-owner member. RLS cannot compare old and new values, and a trigger needs no change to the write path. Callers with no user identity (`auth.uid()` is null: `service_role`, direct database connections) are exempt. Writing a protected column back to its current value is not a change.
- `DELETE` on `orders`, `expenses`, `guests` and `products` (policies use `is_business_owner`). `product_categories` stay deletable by a `manager` or `owner` (the products foreign key refuses a non-empty category).
- `business_settings`: `INSERT` is owner-only and nobody can `DELETE` (policy dropped, privilege revoked); deleting a business cascades.
- `business_members.UPDATE` and `business_members.DELETE` are revoked from `authenticated` (and `anon`), and both direct-write policies (`update` and `business_members_delete_authenticated`) are dropped (`service_role` retains direct DML). `update_my_onboarding(business_id, locale, tour_status)` permits only the signed-in member to update `preferred_locale` and `tour_status`; `update_my_profile(business_id, set_display_name, display_name, set_avatar, avatar_path)` (#369, migration `20260101000047_manager_profile.sql`, `EXECUTE` granted to `authenticated` only) locks the caller's row (`user_id = auth.uid()`) `FOR UPDATE`, updates only the flagged fields (`PROFILE_UPDATE_REQUIRED`, `22023` when both flags are false; `null` clears a flagged column) — normalising `display_name` to trimmed, collapsed-whitespace Unicode NFC, 2–50 code points, no C0/C1 control chars (`INVALID_DISPLAY_NAME`, `22023`) and validating `avatar_path` as `<auth.uid()>/<uuid>.(jpg|jpeg|png|webp)` (`INVALID_AVATAR_PATH`, `22023`; unknown/cross-tenant raises `BUSINESS_MEMBERSHIP_NOT_FOUND`, `P0002`) — and returns `previous_avatar_path` so the app can delete replaced storage objects best-effort; `update_business_member_role(business, member, role)` permits owners (and `service_role`) to change non-owner roles, but an owner row is immutable and promotion to `owner` is refused; `remove_business_member(p_member_user_id)` (#522, migration `20260101000051_remove_business_member.sql`, `EXECUTE` granted to `authenticated` only, revoked from `public`, `anon`, and `service_role`) serializes per business with `pg_advisory_xact_lock`, requires the caller to be an `owner` of their active business (`OWNER_REQUIRED`, `42501`), rejects self-removal (`MEMBER_SELF_REMOVAL`, `P0007`), verifies the member exists in the caller's business (`MEMBER_NOT_FOUND`, `P0002`), preserves the last owner invariant (`MEMBER_LAST_OWNER`, `P0007`), and deletes the target row. All four functions use `SECURITY DEFINER`, an empty `search_path`, fixed validation, and no `PUBLIC`/`anon` EXECUTE grant.
- **Private `manager-avatars` storage bucket (#369, migration `20260101000047_manager_profile.sql`):** `public = false`, `file_size_limit = 1048576` (1 MB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`. Objects live at `<auth.uid()>/<uuid>.<ext>` and are served through the authenticated same-origin Route Handler `GET /manage/avatars/[...path]` (`Cache-Control: private, max-age=3600`, user-scoped `download()` enforced by storage RLS) instead of per-request URL signing. Storage RLS (`storage.objects`): `anon` has no access; `SELECT` (`manager_avatars_select_shared_business`) delegates to `public.can_read_manager_avatar(object_name)` (`SECURITY DEFINER`, `set search_path = ''`, `EXECUTE` granted to `authenticated` only), permitting reads of single-depth lowercase UUID folders when the folder is `auth.uid()` or belongs to a user sharing at least one `business_members.business_id` with `auth.uid()`; `INSERT` and `UPDATE` (`WITH CHECK`) require both ownership of the single-depth `(storage.foldername(name))[1] = (select auth.uid())::text` folder and active membership in at least one business via `public.is_any_business_member()` (`SECURITY DEFINER`, `set search_path = ''`, `EXECUTE` granted to `authenticated` only); `DELETE` stays open on the caller's own folder so a former member can still clean up their avatar.
- **Guest contact erasure (#314, migration `20260101000046_guest_erasure.sql`):**
  - `guests_guard_erasure` (`BEFORE INSERT OR UPDATE` trigger on `public.guests`, calling `public.guard_guest_erasure()`, `set search_path = ''`, revoked from `PUBLIC`, `anon`, and `authenticated`, with no `auth.uid() is null` exemption): raises `GUEST_ERASED` (SQLSTATE `P0007`) on `INSERT` with `erased_at` non-null; on `UPDATE` setting `erased_at` from `null` to non-null unless the transaction-local flag `app.guest_erasure = 'on'` was set by `erase_guest_contact_details` and all contact columns are scrubbed; and on `UPDATE` of an already-erased guest whenever `erased_at` changes or any contact column differs from the erased state (`name = '***'`, `phone`/`email`/`address`/`notes` null). Normal updates of non-erased guests are unaffected.
  - `public.erase_guest_contact_details(p_business_id uuid, p_guest_id uuid) returns timestamptz` (`SECURITY DEFINER`, `set search_path = ''`; `EXECUTE` granted to `authenticated` only, revoked from `PUBLIC`, `anon`, and `service_role`). Checks `auth.uid()` and `public.is_business_owner(p_business_id)` (raising `OWNER_REQUIRED`, SQLSTATE `42501`), reads the guest's `phone` and acquires the same advisory transaction lock as `find_or_create_guest` (`pg_advisory_xact_lock(hashtext('guest:' || p_business_id::text || ':' || coalesce(v_phone, '')))`) to serialize with concurrent `place_order` calls, locks the tenant-scoped guest row (`GUEST_NOT_FOUND`, `P0002`) and its orders in deterministic `id` order, refuses (`GUEST_HAS_ACTIVE_ORDERS`, `P0007`) when first erasing while any order is in `NEW`, `CONFIRMED`, `PREPARING`, or `READY`, sets `app.guest_erasure = 'on'` (resetting to `'off'` right after) to update `guests` (`name = '***'`, `phone`/`email`/`address`/`notes` → `null`, `erased_at = now()`), and scrubs only the guest's `orders` rows that still hold unscrubbed fields (`submitted_name`, `notes`, `delivery_postcode` → `null`; non-null `delivery_address` → `'***'` to preserve `orders_fulfilment_consistency`; every object element's `'note'` key in `status_history` → `null` while preserving statuses and timestamps) so `updated_at` of already-scrubbed rows is untouched. Re-running on an already-erased guest idempotently scrubs any residual contact field and returns the original `erased_at`. Direct `UPDATE` on `public.orders` stays revoked from `authenticated`.

The Server Actions repeat both checks (`defineAction` auth tiers `"public" | "member" | "manager" | "owner"`, defaulting to `"manager"` via `requireManagerOrOwnerAction`, and `requireOwnerAction`, returning typed `FORBIDDEN` results, with `reason: "MANAGER_REQUIRED"` for manager-tier refusals) and the repositories raise `OwnerRequiredError` or `ManagerRequiredError` for the corresponding database refusals.

### 5.2.2 Order writes: functions only (5.6)

See [5.6](#56-order-state-functions).

### 5.2.3 Business time zone

`business_settings.timezone` (`text not null default 'Europe/Paris'`, migration `20260101000029_business_timezone.sql`) is the IANA zone every date is computed and rendered in: KPI day boundaries, "today", opening hours, order timestamps. The default fits the euro-only currency and makes the migration safe on existing rows. A `CHECK` cannot look a name up (`pg_timezone_names` is a view, so an `IMMUTABLE` wrapper would be a lie), so the `BEFORE INSERT OR UPDATE` trigger `business_settings_validate_timezone` raises `INVALID_TIMEZONE` (SQLSTATE `22023`) for a name missing from `pg_timezone_names`; it only runs when the value changes. Manager-editable (not owner-only) and readable by `anon` (column grant) because the storefront formats pickup and order times in the shop's zone. The zod schema (`timeZoneSchema`, `src/domain/timezone.ts`) mirrors the check.

### 5.2.4 Structured weekly opening hours & exceptions

`business_settings.weekly_hours` (`jsonb null`, #372) and `business_settings.hours_exceptions` (`jsonb not null default '[]'::jsonb`, #375) — added in `20260101000033_weekly_opening_hours.sql` and extended for overnight shifts in `20260101000038_overnight_hours.sql` (#420) — store structured per-weekday opening ranges (`mon`..`sun`) and exceptional day/holiday overrides (`[{from, to, ranges, note?}]`). `weekly_hours` stays nullable so existing shops keep their legacy free-text `opening_hours` until a manager configures structured hours, while exceptions always override weekly hours for the dates they cover (even when `weekly_hours` is `null`). Both columns are manager-editable (not owner-only) and readable by `anon` (storefront column-level `SELECT` grant). Eight SQL helpers mirror [`src/domain/opening-hours.ts`](../../src/domain/opening-hours.ts) (`set search_path = ''`, execute revoked from `PUBLIC` and `anon`; validators granted to `authenticated` and `service_role`, evaluators and migration helper to `service_role`):

- `public.valid_day_ranges(p jsonb) returns boolean` (`IMMUTABLE`, no `::time` casts): validates a day's array of at most **3** `{open, close}` objects where `open` matches `00:00`–`23:59`, `close` matches `00:00`–`23:59` or `24:00`, ranges are strictly sorted and non-touching (`prev.close < next.open` via `COLLATE "C"`), and `close < open` (overnight) is allowed only on the **last** range with `00:00 < close <= 06:00` (`close = open` is rejected).
- `public.valid_weekly_hours(p jsonb) returns boolean` (`IMMUTABLE`): validates the exact 7 keys `mon`..`sun` via `valid_day_ranges`, plus the cross-day rule that an overnight last range's `close` must be strictly before the next day's first range `open` (`sun` wraps to `mon`). Used by `business_settings_weekly_hours_valid` and `collection_points_weekly_hours_valid`.
- `public.valid_hours_exceptions(p jsonb) returns boolean` (`IMMUTABLE`, no `::time`/`::date` casts — uses regex, calendar validation and `IMMUTABLE` `pg_catalog.make_date`): validates an array of at most 100 non-overlapping `{from, to, ranges, note?}` objects with valid `YYYY-MM-DD` dates, `to >= from`, inclusive span ≤ 60 days, optional `note` ≤ 50 characters, `ranges` via `valid_day_ranges`, and for multi-day exceptions (`to > from`), any overnight last range's `close` strictly before `ranges[0].open`. Used by `business_settings_hours_exceptions_valid`.
- `public.raw_day_ranges(p_hours jsonb, p_exceptions jsonb, p_date date) returns jsonb` (`STABLE`): returns the date's own stored ranges (covering exception first, else weekday from `p_hours`, or `NULL` when unconstrained).
- `public.effective_day_ranges(p_hours jsonb, p_exceptions jsonb, p_date date) returns jsonb` (`STABLE`): returns same-day ranges for `p_date` — own ranges with any overnight last range clipped at `24:00` plus the previous day's overnight spill (`00:00`–`close`), merged when overlapping/touching. Because the spill belongs to the day the range starts, a closure exception on `D+1` does not cut `D`'s spill.
- `public.merge_overnight_weekly(p jsonb) returns jsonb` (`IMMUTABLE`, `service_role` only): data-migration helper that merges legacy split pairs (`D ...–24:00` + `D+1 00:00–x` with `x <= 06:00`, `open <> 00:00`, and `x < open`) into one overnight range on `D`.
- `public.is_open_at(p_hours jsonb, p_exceptions jsonb, p_tz text, p_at timestamptz) returns boolean` (`STABLE`): resolves `effective_day_ranges` for the local date in `p_tz`; returns `true` when `NULL`, otherwise evaluates half-open `[open, close)` membership in `p_tz` (DST-safe, includes the previous day's overnight spill).
- `public.slot_error(p_hours jsonb, p_exceptions jsonb, p_tz text, p_now timestamptz, p_date date, p_time time, p_is_asap boolean, p_horizon_days integer default 30) returns text` (`STABLE`): returns `null` when valid, or one of `'date_out_of_window'`, `'closed_now'`, `'closed_day'`, `'time_outside_hours'`, `'time_in_past'` in the same order and semantics as `validateSlot` (resolved through `effective_day_ranges` so overnight spills are bookable; booking window `[today, today + p_horizon_days]` always checked in `p_tz`; exceptions override weekly hours even when `p_hours` is `null`; dates with neither skip opening-hour checks; time-optional checks remaining 15-minute stepped slots with lead 0). Enforced by `place_order` for the storefront channel (migration 034).

### 5.2.5 Collection points (#385, #415)

`collection_points` (created as `pickup_locations` by migration `20260101000035`, renamed by `20260101000037_collection_points.sql`) stores the collection points (for example relay shops or RER station kiosks) a business offers as a delivery method: name, description, address, 5-digit French postcode, fee in integer cents (`0` = free), optional `weekly_hours` (same shape and `valid_weekly_hours` check as `business_settings.weekly_hours`), `is_active` and `sort_order`. Points have no exceptions of their own: the business `hours_exceptions` (closing days, holidays) override every point's hours. A `BEFORE INSERT` trigger (`enforce_collection_points_limit`, serialised per business with an advisory transaction lock) rejects a 21st point with SQLSTATE `23514`. `reorder_collection_points(business, ids)` (formerly `reorder_pickup_locations`) rewrites `sort_order`.

RLS: `anon` and `authenticated` read active rows (storefront); members of the business read all their rows and insert, update and delete their own (`is_business_member`). Grants are explicit: `anon` `SELECT`; `authenticated` and `service_role` `SELECT`/`INSERT`/`UPDATE`/`DELETE`.

**Service model.** `business_settings.service_types` has the keys `pickup` (store pickup), `standardDelivery`, `collectionPoint` and `dineIn`. Pickup always means the shop; standard delivery and collection point are the two delivery methods (`orders.delivery_method`). `shop_pickup_enabled` and the `enforce_pickup_option_available` triggers were dropped: a collection point is only offered while `service_types.collectionPoint` is on **and** at least one active point exists (the manager sees a warning otherwise), so no dead mode needs a SQL guard. The Server Actions in `src/features/settings/collection-point-actions.ts` use the pure helpers in [`src/domain/collection-point.ts`](../../src/domain/collection-point.ts).

### 5.2.6 Beta feedback storage (#514)

Migration `20260101000049_beta_feedback.sql` provides the write-only storage foundation for in-app beta feedback across both the storefront and manager surfaces:

- **`public.beta_feedback`:** stores `id` (`uuid` PK), `created_at` (`timestamptz not null default now()`), `surface` (`'storefront' | 'manager'`), `path` (1–512 chars), `locale` (`'en' | 'fr'`), nullable `theme` (`'light' | 'dark' | 'system'`), nullable `viewport` (≤ 32 chars), nullable `user_agent` (≤ 512 chars), nullable `release` (≤ 64 chars), `business_id` (`uuid not null references public.businesses(id) on delete cascade`), `member_user_id` (`uuid null references auth.users(id) on delete set null`, populated only when the caller is a member of `business_id`, else `null`), `message` (10–4000 trimmed code points using the explicit ECMAScript `WhiteSpace | LineTerminator` class so NBSP `U+00A0`, figure space `U+2007`, narrow NBSP `U+202F`, and BOM `U+FEFF` match `trimFeedbackText` in `src/domain/feedback.ts` regardless of Postgres `LC_CTYPE`), `attachment_paths` (`text[] not null default '{}'`, cardinality ≤ 3), `status` (`'new' | 'triaged' | 'done'`, default `'new'`), and nullable `triage_note`. RLS is enabled with **no** policies and all privileges are revoked from `PUBLIC`, `anon`, and `authenticated`. `service_role` holds explicit `SELECT`/`INSERT`/`UPDATE`/`DELETE` grants for owner triage and retention purge (#517). Indexed on `(business_id, created_at desc)` (`idx_beta_feedback_business_created`) and partially on `(member_user_id) where member_user_id is not null` (`idx_beta_feedback_member_user_id`).
- **`public.submit_beta_feedback(p_business_id, p_surface, p_path, p_locale, p_theme default null, p_viewport default null, p_user_agent default null, p_release default null, p_message default null, p_attachment_count default 0)`** (`returns table(feedback_id uuid, attachment_paths text[])`, `VOLATILE`, `SECURITY DEFINER`, `set search_path = ''`; `EXECUTE` granted to `anon` and `authenticated`, revoked from `PUBLIC` and `service_role`). Validates every input (rejecting C0/C1 control characters in single-line metadata, trimming `path`, normalizing blank optional metadata to `null`, trimming leading/trailing ECMAScript whitespace on `message` while preserving internal newlines; raises `FEEDBACK_INVALID`, SQLSTATE `22023`). **Surface & identity trust:** rejects `p_surface = 'manager'` unless `auth.uid()` is non-null **and** `public.is_business_member(p_business_id)` is true (`FEEDBACK_FORBIDDEN`, SQLSTATE `42501`); keeps `p_surface = 'storefront'` open to `anon` and signed-in users, recording `member_user_id = auth.uid()` only when the caller is a member of `p_business_id` (else `null`). Verifies `p_business_id` exists in `public.businesses` (`FEEDBACK_BUSINESS_NOT_FOUND`, `P0002`). **Abuse caps:** enforces database-side rate limits via `rate_limit_attempts` — **30/hour per business** (advisory-locked in `feedback_business`) and **60/hour global** (lock-free soft flood brake in `feedback_global`, sized conservatively because the RPC is callable directly via PostgREST by `anon`) and, for signed-in callers, **20/hour per person** across businesses (`feedback_user`, keyed on `auth.uid()`). All limits raise the exact same `RATE_LIMITED: too many feedback submissions, try again later` (`P0006`) error so callers cannot discern which bucket tripped. Per-IP rate limiting for anonymous testers (20/hour per IP, matching the per-person cap) lives in the application layer inside the feedback Server Action (`src/lib/request/client-ip.ts`, #515), since the database cannot trust client IP headers. Pre-records `<feedback_id>/<n>.webp` for `n` in `0..p_attachment_count - 1`, inserts the row, and returns `(feedback_id, attachment_paths)`.
- **Private `feedback-screenshots` storage bucket:** `public = false`, `file_size_limit = 2097152` (2 MB), `allowed_mime_types = ['image/webp']` (the client downscales uploads to WebP in #515 so stored `.webp` paths always match content). Storage RLS (`storage.objects`) grants **only** `INSERT` via two per-role policies (`feedback_screenshots_insert_anon`, `feedback_screenshots_insert_authenticated`) checking `public.can_upload_feedback_attachment(name)` (`STABLE`, `SECURITY DEFINER`, `set search_path = ''`; `EXECUTE` granted to `anon` and `authenticated`, revoked from `PUBLIC` and `service_role`). The helper extracts the leading canonical lowercase UUID for an O(1) primary-key lookup on `public.beta_feedback` and returns `true` only when `name` matches an element of `attachment_paths` verbatim and `created_at > now() - interval '15 minutes'`. No `SELECT`, `UPDATE`, or `DELETE` policies exist, so API callers cannot list, download, overwrite/upsert, or delete screenshots (a second `INSERT` to the same path fails on `storage.objects`'s unique index `23505`, and upsert fails with `42501`). **Expired rows & orphan attachments** (`beta_feedback` rows > 180 d are deleted and their screenshot objects, plus orphan `feedback-screenshots` objects > 1 d not referenced by `attachment_paths`, are queued in `public.storage_purge_queue` by #517 until the Storage API sweeper ships; see [5.2.8](#528-automated-retention--unbound-account-purge-517-523-514)). Mirrors [`src/domain/feedback.ts`](../../src/domain/feedback.ts) (`FEEDBACK` constants).

### 5.2.7 Team invitations (#520)

Migration `20260101000050_business_invitations.sql` declares `create extension if not exists pgcrypto with schema extensions;` and adds shareable, single-use team invitations (acceptance on sign-in is #521; Settings > Team UI is #522):

- **`public.business_invitations`:** stores `id`, `business_id` (`on delete cascade`), normalized lowercase `email` (`lower(btrim(email))`, 3–254 chars, no C0/C1 control chars, regex aligned with zod v4 `z.email()` rejecting `<`, `>`, `"`, `,`, `;`, whitespace, consecutive/edge dots, trailing apostrophe before `@`, and 1-char TLDs so every DB-accepted email parses in `invitationEmailSchema`), `role` (`public.business_member_role`, checked `in ('manager', 'staff')` — never `'owner'`), `token_hash` (unique 64-char lowercase hex SHA-256 of the raw 32-byte lowercase hex token: `encode(sha256(convert_to(token, 'UTF8')), 'hex')`; the raw token is never persisted), immutable `invited_by` (original creator, `auth.users`, `on delete set null`), `last_sent_by` (`auth.users`, `on delete set null`) and `last_sent_at` (`timestamptz`, updated on refresh/rotate/email-rotate; `business_invitations_last_sent_by_requires_at` ensures `last_sent_by is null or last_sent_at is not null`), `created_at`, `expires_at` (`created_at + 7 days`), `accepted_at`, `accepted_by` (`auth.users`, `on delete set null`), and `revoked_at`. A unique partial index (`uq_business_invitations_pending_email`) on `(business_id, lower(email)) where accepted_at is null and revoked_at is null` guarantees at most one pending invitation per email per business.
- **RLS & column privileges:** RLS is enabled with a single `SELECT` policy (`business_invitations_select_authenticated`) using `public.is_business_manager_or_owner(business_id)`. All table-level privileges are revoked from `PUBLIC`, `anon`, and `authenticated`; `authenticated` holds column-level `SELECT` only on the 12 non-secret columns (excluding `token_hash`, matching `INVITATION_SAFE_COLUMNS` in `src/lib/repositories/supabase/adapter.ts` and `supabase/tests/table_privileges.test.sql`). `service_role` holds explicit DML grants for admin/retention purge (#517).
- **`SECURITY DEFINER` write RPCs** (`VOLATILE`, `set search_path = ''`; `EXECUTE` granted to `authenticated` only, revoked from `PUBLIC`, `anon`, and `service_role`):
  - `public.create_business_invitation(p_business_id uuid, p_email text, p_role text)` → `table(invitation_id uuid, token text, expires_at timestamptz)`: verifies caller is `owner` or `manager` (`MANAGER_REQUIRED`, `42501`; `owner` required for `p_role = 'manager'` or modifying an existing pending `manager` invite, `OWNER_REQUIRED`, `42501`), validates role & zod-aligned email (`INVITATION_INVALID`, `22023`), acquires a per-business transaction advisory lock (`invitation:<business_id>`), rejects existing members of `p_business_id` (`INVITATION_MEMBER_EXISTS`, `P0007`; never leaks cross-business membership), refreshes an existing pending row in place (preserving original `invited_by`, setting `last_sent_by`/`last_sent_at`, updating role/token hash/`expires_at = now() + 7 days`, **without** counting against the pending cap), or enforces a cap of **50 pending invitations per business** (`INVITATION_LIMIT`, `P0007`) before inserting a new row (`invited_by = auth.uid()`, `last_sent_by`/`last_sent_at` `null`), returning the raw token once.
  - `public.rotate_business_invitation(p_invitation_id uuid)` → `table(token text, expires_at timestamptz)`: locks the invitation `FOR UPDATE`, checks caller role (`OWNER_REQUIRED` for `manager` invites), verifies pending state (`INVITATION_NOT_PENDING`, `P0007`) and non-membership (`INVITATION_MEMBER_EXISTS`, `P0007`), replaces `token_hash` (invalidating the prior link), preserves original `invited_by`, updates `last_sent_by`/`last_sent_at`, and resets `expires_at = now() + 7 days`. Does not consume email quota (used for re-share).
  - `public.rotate_business_invitation_for_email(p_invitation_id uuid)` → `table(invitation_id uuid, business_id uuid, email text, role business_member_role, token text, expires_at timestamptz)`: same guards and `last_sent_by`/`last_sent_at` updates as `rotate_business_invitation`, plus checks **10 invitation emails per business per 24 hours** (advisory-locked in `rate_limit_attempts` bucket `'invitation_email_business'`; raises `RATE_LIMITED`, `P0006`) **before** rotating `token_hash`, so a rate-limited attempt leaves the existing link valid. Does **not** insert the quota row yet so failed Resend deliveries never burn quota.
  - `public.record_invitation_email_sent(p_business_id uuid)` → `void`: verifies `is_business_manager_or_owner(p_business_id)` (`MANAGER_REQUIRED`, `42501`) and appends one `'invitation_email_business'` attempt to `rate_limit_attempts`. Called by `sendInvitationEmailAction` only after Resend accepts delivery (monotonic design — avoids exposing any decrement/refund RPC via PostgREST). Concurrent sends at 9/10 across separate serverless instances can overshoot 10 by at most the simultaneously in-flight Resend HTTP calls (bounded by the row `FOR UPDATE` lock, the per-user in-memory rate limit, and the 8 s HTTP timeout).
  - `public.revoke_business_invitation(p_invitation_id uuid)` → `void`: same guards (`INVITATION_NOT_FOUND` `P0002`, `MANAGER_REQUIRED`/`OWNER_REQUIRED` `42501`, `INVITATION_NOT_PENDING` `P0007`) and sets `revoked_at = now()`.
  - `public.accept_business_invitation(p_token text)` (#521, migration `20260101000052`) → `table(business_id uuid, role business_member_role)`: authenticated-only. Validates the token shape (`22023`), rejects actively banned callers (`auth.users.banned_until > clock_timestamp()`, `INVITATION_INVALID`), hashes the token, locks the row `FOR UPDATE` and requires a pending (`INVITATION_INVALID`), unexpired (`expires_at > clock_timestamp()`, `INVITATION_EXPIRED`) invitation addressed to the caller's verified `auth.users` email (`INVITATION_EMAIL_MISMATCH`, all `P0007`). Under a per-user `hashtextextended` advisory lock (taken only by this RPC; a table-level `unique(user_id)` index is a tracked follow-up) it refuses users who belong to another business (`INVITATION_ALREADY_MEMBER`), treats an existing membership of the same business as an idempotent success without changing their role (consuming the invitation only when the invited role matches, otherwise leaving it pending for the owner), and otherwise inserts `business_members` with the invited role and sets `accepted_at`/`accepted_by` in one transaction.
  - `public.preview_business_invitation(p_token text)` (#523, migration `20260101000053`) → `table(email text, role business_member_role, business_name text, expires_at timestamptz)`: `VOLATILE`, `SECURITY DEFINER`, `set search_path = ''`; `EXECUTE` granted to `anon` and `authenticated`, revoked from `PUBLIC` and `service_role`. Validates the 64-char lowercase hex token shape, hashes with SHA-256, and returns safe onboarding metadata (never returning `token_hash`) only when the invitation is pending (`accepted_at is null`, `revoked_at is null`) and unexpired (`expires_at > clock_timestamp()`); returns zero rows for malformed, unknown, expired, revoked, or accepted tokens.
  - `public.hook_before_user_created(event jsonb)` (#523, migration `20260101000053`) → `jsonb`: `VOLATILE`, `SECURITY DEFINER`, `set search_path = ''`; `EXECUTE` granted exclusively to `supabase_auth_admin` (`PUBLIC`, `anon`, `authenticated`, and `service_role` revoked) with `USAGE` on schema `public` granted to `supabase_auth_admin`, backed by partial pending-email index `idx_business_invitations_pending_email_lookup` on `(lower(email)) where accepted_at is null and revoked_at is null`. Inspects `event->'user'->'app_metadata'->>'provider'` and `event->'user'->>'email'` (never trusting client-controlled `user_metadata`), allows only `'google'` unconditionally, permits `'email'` (or a missing provider with non-empty email) only when a pending, unexpired row exists in `public.business_invitations` matching `lower(btrim(email))`, and rejects all other providers (`phone`, `anonymous`, unknown) or uninvited emails with `{"error":{"http_code":403,"message":"Sign-up is not permitted."}}`. Note: Supabase Auth service-role `admin.createUser` does not invoke `before_user_created`. See [`docs/DEPLOYMENT.md`](../DEPLOYMENT.md) for the accepted direct-`signUp` email-oracle trade-off and required confirmation/rate-limit settings.

### 5.2.8 Automated retention & unbound account purge (#517, #523, #514)

- **`pg_cron` extension & schedule:** Migration `20260101000054_purge_unbound_accounts.sql` installs `pg_cron` (`pg_catalog` schema) only when present in `pg_available_extensions` and guards scheduling on `pg_extension`, so environments without `pg_cron` apply cleanly without granting blanket `cron` schema permissions. When `pg_cron` is installed (hosted Supabase projects must also enable `pg_cron` in Dashboard -> Database -> Extensions), it idempotently unschedules any prior job named `purge-unbound-accounts` and schedules `'17 * * * *'` executing `select public.purge_unbound_accounts()`.
- **`public.storage_purge_queue`:** Queue table (`id bigint generated always as identity primary key`, `bucket_id text not null`, `object_name text not null`, `reason text not null check in ('unbound_user_avatar', 'feedback_retention', 'orphan_feedback_screenshot')`, `enqueued_at timestamptz not null default now()`, `unique (bucket_id, object_name)`). RLS is enabled with **no** policies and all privileges are revoked from `PUBLIC`, `anon`, and `authenticated`; `service_role` holds explicit DML grants (`SELECT`/`INSERT`/`UPDATE`/`DELETE`) for the future Storage API sweeper. Files are **only queued** here until that sweeper follow-up ships — SQL never deletes rows directly from `storage.objects` (which would leave physical blobs untraceable).
- **`public.is_unbound_account_purgeable(p_user_id uuid, p_now timestamptz)`** (`STABLE`, `SECURITY DEFINER`, `set search_path = ''`; `EXECUTE` revoked from `PUBLIC`, `anon`, `authenticated`, `service_role`): Single canonical eligibility predicate verifying `deleted_at is null`, `coalesce(is_anonymous, false) = false`, `created_at < p_now - interval '72 hours'`, `last_sign_in_at is null or last_sign_in_at < p_now - interval '72 hours'`, `raw_app_meta_data->>'provider' in ('google', 'email')`, every element of `raw_app_meta_data->'providers'` (when present and non-null) in `('google', 'email')`, every `auth.identities` row (if any) in `('google', 'email')`, no `public.business_members` row, and no pending unexpired (`accepted_at is null and revoked_at is null and expires_at > p_now`) `public.business_invitations` row matching `lower(btrim(bi.email)) = lower(btrim(u.email))`.
- **`public.purge_unbound_accounts(p_batch_limit integer default 500)`** (`VOLATILE`, `SECURITY DEFINER`, `set search_path = ''`, returns `jsonb` summary counts):
  - **Privilege model:** `EXECUTE` is revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`; only `postgres` / `pg_cron` can invoke it. `p_batch_limit` must be between `1` and `10000` (`PURGE_INVALID`, SQLSTATE `22023`).
  - **Race-safe unbound account delete (> 72 hours):** Locks up to `p_batch_limit` candidate `auth.users` rows (`FOR UPDATE OF u SKIP LOCKED`), then runs `DELETE FROM auth.users u WHERE u.id = any(v_user_ids) AND public.is_unbound_account_purgeable(u.id, v_now) RETURNING u.id` in a fresh `READ COMMITTED` statement so any sign-in, new invitation, or membership acceptance committing mid-run spares the user. Deletes cascade `auth.identities` / `auth.sessions`; `public.business_invitations` and `public.beta_feedback` user FKs are `on delete set null`. Only for actually deleted user IDs does it read `storage.objects` (`SELECT` only) and enqueue `manager-avatars/<uid>/...` rows (`reason = 'unbound_user_avatar'`, `on conflict (bucket_id, object_name) do nothing`).
  - **Feedback & screenshot retention:** Deletes up to `p_batch_limit` `public.beta_feedback` rows older than 180 days (`FOR UPDATE SKIP LOCKED`, `RETURNING attachment_paths`) and enqueues their `feedback-screenshots` objects (`reason = 'feedback_retention'`), then enqueues up to `p_batch_limit` orphan `feedback-screenshots` objects (`created_at < now() - interval '1 day'`, not already in `storage_purge_queue`, and not referenced by any remaining `beta_feedback.attachment_paths`, `reason = 'orphan_feedback_screenshot'`).
  - **Invitation retention:** Deletes up to `p_batch_limit` `public.business_invitations` rows accepted, revoked, or expired (without acceptance or revocation) for more than 90 days (`FOR UPDATE SKIP LOCKED`).
  - **Analytics retention (#110):** Deletes `public.analytics_events` rows older than 13 months (`occurred_at < now() - interval '13 months'`) in a bounded loop of up to 20 × 5,000-row batches (`FOR UPDATE SKIP LOCKED`, exiting early when a batch deletes `< 5,000` rows) so hourly runs purge up to 2,400,000 rows/day against a 576,000 rows/day max insert cap.
  - **Summary keys:** Returns `unbound_users_deleted`, `avatars_queued`, `beta_feedback_deleted`, `feedback_screenshots_queued`, `orphan_screenshots_queued`, `invitations_deleted`, `analytics_events_deleted`, `batch_limit`, and `executed_at`.

### 5.2.9 Cookieless product analytics (#110)

Migration `20260101000055_analytics_events.sql` adds cookieless product analytics and `feature_interest` tracking across both the storefront and manager surfaces without cookies, user IDs, IP addresses, or raw user agents:

- **`public.analytics_events`:** stores `id` (`uuid` PK), `occurred_at` (`timestamptz not null default now()`), `kind` (`'page_view' | 'feature_interest'`), `surface` (`'storefront' | 'manager'`), nullable `business_id` (`uuid null references public.businesses(id) on delete cascade`; populated on storefront and authenticated manager pages, `null` on unauthenticated `/manage/login` or `/manage/invite/*` pages), `path` (1–512 chars, leading `/`, no whitespace/query/hash, with `/order/<token>` and `/manage/invite/<token>` normalized to `[token]`), `feature_key` (non-null 1–128 chars iff `kind = 'feature_interest'`), nullable `locale` (`'en' | 'fr'`), nullable `referrer_host` (lowercased external host only, ≤ 253 chars), and nullable coarse `device_class` (`'mobile' | 'desktop'`). RLS is enabled with **no** policies and all privileges are revoked from `PUBLIC`, `anon`, and `authenticated`; `service_role` holds explicit DML grants for owner SQL queries and retention.
- **`public.record_analytics_event(p_kind, p_surface, p_path, p_business_id default null, p_feature_key default null, p_locale default null, p_referrer_host default null, p_device_class default null)`** (`returns uuid`, `VOLATILE`, `SECURITY DEFINER`, `set search_path = ''`; `EXECUTE` granted to `anon` and `authenticated`, revoked from `PUBLIC` and `service_role`). Validates enums, lengths, and `feature_key` consistency (`ANALYTICS_INVALID`, `22023`), enforces server-side sanitisation (rejecting control chars, `?`, `#`, `//`, raw `/order/` or `/<locale>/order/` tokens other than `[token]`, raw `/manage/invite/` tokens other than `[token]` or `accept`, `feature_key` outside `^[a-z0-9_.-]{1,128}$`, and `referrer_host` outside `^[a-z0-9.-]{1,253}$`), verifies any non-null `p_business_id` exists (`ANALYTICS_BUSINESS_NOT_FOUND`, `P0002`), requires `auth.uid() is not null and public.is_business_member(p_business_id)` when `p_surface = 'manager'` and `p_business_id` is non-null (`ANALYTICS_FORBIDDEN`, `42501`; `storefront` events are intentionally not membership-checked because there is no API read path and impact is metrics-only), and enforces lock-free per-business (**2,000 / 10 min** in `analytics_business`) and global (**4,000 / 10 min** in `analytics_global`) DB flood brakes (`RATE_LIMITED`, `P0006`). Mirrors [`src/domain/product-analytics.ts`](../../src/domain/product-analytics.ts).

**Owner dashboard queries (Supabase SQL Editor / `service_role`):**

```sql
-- 1. Page views per day and normalized path (last 30 days)
select
  date_trunc('day', occurred_at)::date as day,
  surface,
  path,
  count(*) as views,
  count(*) filter (where device_class = 'mobile') as mobile_views,
  count(*) filter (where device_class = 'desktop') as desktop_views
from public.analytics_events
where kind = 'page_view'
  and occurred_at >= now() - interval '30 days'
group by 1, 2, 3
order by day desc, views desc;

-- 2. Top requested "coming soon" features (feature_interest)
select
  feature_key,
  surface,
  count(*) as clicks,
  count(*) filter (where occurred_at >= now() - interval '7 days') as last_7_days,
  max(occurred_at) as last_requested_at
from public.analytics_events
where kind = 'feature_interest'
group by 1, 2
order by clicks desc, last_requested_at desc;

-- 3. External referrer hosts (last 30 days)
select
  referrer_host,
  surface,
  count(*) as visits
from public.analytics_events
where kind = 'page_view'
  and referrer_host is not null
  and occurred_at >= now() - interval '30 days'
group by 1, 2
order by visits desc;
```

### 5.3 Public Guest Tracking & Verification

To allow storefront customers to track orders securely without authenticating, two complementary mechanisms are supported:

1. **Direct Token Route (`/[locale]/order/[token]`):**
   - The query matches directly on `orders.tracking_token = :token`.
   - Returns order status and item snapshots without any input prompt.

2. **Ticket N° + Phone Verification (`/track` or modal lookup):**
   - Enables walk-in or lost-link customers with a physical receipt or ticket number to locate their order by providing their ticket number and validated phone number.
   - Executed via the `security definer` RPC `storefront_order_tracking_token(business_id, order_number, phone_e164)`, which returns **only the tracking token** (`text`, `NULL` when nothing matches); the page then loads the guest-PII-free projection through `get_order_by_tracking_token` (never joining `guests.name`; items are an explicit `{product_name, quantity, unit_price, total_price}` list).
   - Enumeration is prevented by three layers: callers must supply both the scoped ticket number and the exact matching E.164 phone; failed lookups are counted per hashed `(business, phone)` (5 per 10 minutes, then `RATE_LIMITED`) and per business (300 per 10 minutes) inside the function, so direct PostgREST callers are limited too; the app adds a per-IP limit (see 5.5).

---

### 5.4 Public Featured Products (#204; Supabase follow-up #116)

The storefront uses `OrderRepository.sumQuantitiesByProduct` on the server, never
`orders.list` or guest records. Rank up to six visible, in-stock products by quantity
ordered in the inclusive trailing **7 days** ending at an injected `now`; use **30 days**
only if the seven-day ranking has no eligible products. Use `orders.created_at`, not
requested fulfilment dates. Exclude `CANCELLED` (the only rejected-equivalent status
in the current model) and `paid = 'refunded'`, including completed refunds. Other
statuses and unpaid orders count. Ties use latest order, then product name and ID.

`getStorefrontCatalog` computes the clock inside its `use cache` scope with
`cacheLife("hours")` and existing catalog tags. The list refreshes with that cache,
not on every render. Mock fixture creation shifts four existing orders relative to
its clock (injectable for tests); historical exported fixtures and counts stay intact.

In #116, implement a `security definer` RPC
`storefront_featured_products(business_id, from, to)` returning **only aggregate
product IDs and quantities**, not order IDs, guest data, tokens, or item snapshots.
Grant execution to `anon`; keep direct order/guest reads denied. Because the definer
bypasses RLS, explicitly reproduce the public catalog's tenant and visibility policy,
validate bounded trailing windows to prevent arbitrary time-range probing, qualify
all relations and lock the search path. Illustrative SQL (not a migration):

```sql
create function public.storefront_featured_products(
  p_business_id uuid, p_from timestamptz, p_to timestamptz
)
returns table (product_id uuid, quantity bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, sum(oi.quantity)::bigint
  from public.orders o
  join public.order_items oi on oi.order_id = o.id and oi.business_id = o.business_id
  join public.products p on p.id = oi.product_id and p.business_id = o.business_id
  where o.business_id = p_business_id
    and p.visible = true and p.stock > 0
    and o.status <> 'CANCELLED' and o.paid::text <> 'refunded'
    and o.created_at between p_from and p_to
    and p_to <= now() and p_to >= now() - interval '2 hours'
    and p_to - p_from in (interval '7 days', interval '30 days')
  group by p.id;
$$;
revoke all on function public.storefront_featured_products(uuid, timestamptz, timestamptz) from public;
grant execute on function public.storefront_featured_products(uuid, timestamptz, timestamptz) to anon, authenticated;
```

The adapter's aggregate contract also needs `lastOrderedAt` for deterministic ties.
The production RPC may add `max(o.created_at)` as `last_ordered_at` (still aggregate-only)
to support that contract; never resolve it through a public full-order query. Apply the
active-business/public-storefront eligibility check alongside `p.visible` once that
policy is available. Add RPC permission/tenant/privacy tests in #116.

### Public order lookup (#230)

`/[locale]/track` resolves a tracking token from a ticket number and the guest's phone
through `OrderRepository.findTrackingTokenByTicketAndPhone`, which returns **only the
token** (never order or guest data). The Server Action validates with zod, rate-limits
per IP (10 per 10 minutes, in memory), rejects honeypot submissions and answers unknown
orders and phone mismatches with the same generic error. The RPC
`storefront_order_tracking_token(business_id, order_number, phone_e164)` returns a single
`text` column, is granted to `anon`, has a locked search path and enforces the per-phone
limit itself (5 failed lookups per 10 minutes, see 5.5), so direct RPC callers cannot
enumerate order numbers either.

### 5.5 Public surface hardening (`anon` through PostgREST)

The storefront runs with the public key, so everything `anon` can reach directly must be
safe without the app: honeypots, in-memory limiters and Server Action checks are bypassed
by calling PostgREST. Migrations `20260101000006` to `20260101000015`:

**Column privacy.** `anon` has no table-level `SELECT` on `products`; it is granted exactly
`id, business_id, category_id, name, description, price, stock, visible, suggest_add_ons,
allergens, image_url`, the same list as `PUBLIC_PRODUCT_COLUMNS` in
`src/lib/repositories/supabase/adapter.ts` (each side carries a comment pointing at the
other; `supabase/tests/public_surface.test.sql` asserts the grant). `unit_cost`,
`created_at` and `updated_at` are withheld (`select unit_cost` and `select *` fail with
`42501`). `products_select_authenticated` is now members-only: the former
`or visible = true` branch let any logged-in user read other tenants' rows, `unit_cost`
included (column grants cannot separate rows). `businesses` (profile, contact and social
fields, address, coordinates, logo) and `product_categories` (menu structure) have
`using (true)` for `anon`; every column of both is public storefront data, so no column
grants are needed (note: anon can list all businesses).

**`place_order(..., p_idempotency_key uuid default null, p_is_asap boolean default false, p_collection_point_id uuid default null, p_delivery_method order_delivery_method default null)`** is the
only overload (earlier ones are dropped by migrations 034, 036 and 037); executable by `anon`, `authenticated`, `service_role`.

| Rule (storefront channel unless noted)                    | Limit                                                                                                                                                               | Error prefix (SQLSTATE)                                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Quantity per product (duplicate lines merged)             | 50 (`MAX_QUANTITY_PER_LINE`)                                                                                                                                        | `MAX_LINE_QUANTITY_EXCEEDED` (22023)                                                                                              |
| Total quantity per order                                  | 100 (`MAX_QUANTITY_PER_ORDER`)                                                                                                                                      | `MAX_ORDER_QUANTITY_EXCEEDED` (22023)                                                                                             |
| Lines in `p_items`                                        | 50 (`MAX_LINES_PER_ORDER`)                                                                                                                                          | `MAX_LINES_EXCEEDED` (22023)                                                                                                      |
| Delivery address / notes (all channels)                   | 300 / 500 characters                                                                                                                                                | `INVALID_DELIVERY_ADDRESS` / `INVALID_NOTES`                                                                                      |
| Guest name (all channels)                                 | 2 to 50 characters                                                                                                                                                  | `INVALID_GUEST_NAME`                                                                                                              |
| Guest phone (all channels)                                | E.164                                                                                                                                                               | `INVALID_GUEST_PHONE`                                                                                                             |
| Requested date and slot (`slot_error`, business timezone) | today to today + 30 days; ASAP only while open; scheduled slot on an open day, time within hours and in the future; no structured hours = window only               | `SLOT_INVALID: <reason>` (22023), reason `date_out_of_window`, `closed_now`, `closed_day`, `time_outside_hours` or `time_in_past` |
| Delivery method (all channels)                            | `p_delivery_method` is required for delivery orders and forbidden otherwise; `standard` takes no collection point; `collection_point` needs `p_collection_point_id` | `INVALID_DELIVERY_METHOD` / `INVALID_COLLECTION_POINT` / `COLLECTION_POINT_REQUIRED` (22023)                                      |
| Collection point (all channels)                           | the point must exist, belong to the business and be active; its name, address and fee are snapshotted on the order                                                  | `INVALID_COLLECTION_POINT` (22023)                                                                                                |
| Delivery method enabled (storefront)                      | `standard` needs `service_types.standardDelivery`, `collection_point` needs `service_types.collectionPoint`                                                         | `SERVICE_TYPE_NOT_AVAILABLE`                                                                                                      |
| Requested time                                            | whole minutes                                                                                                                                                       | `INVALID_REQUESTED_TIME`                                                                                                          |
| Payment preference                                        | an enabled method (`on_handover` = `cash` or `card`)                                                                                                                | `INVALID_PAYMENT_PREFERENCE`                                                                                                      |
| Service type, store open, minimum order (every mode)      | as before                                                                                                                                                           | `SERVICE_TYPE_NOT_AVAILABLE`, `ORDERS_NOT_ACCEPTED`, `MINIMUM_ORDER_AMOUNT_NOT_MET`                                               |
| Orders per phone (anonymous callers)                      | 3 per 10 minutes (`RATE_LIMIT_PHONE_MAX_REQUESTS`)                                                                                                                  | `RATE_LIMITED` (P0006)                                                                                                            |
| Orders per business (anonymous callers, flood brake)      | 120 per 10 minutes (`RATE_LIMIT_BUSINESS_MAX_ORDERS`)                                                                                                               | `RATE_LIMITED` (P0006)                                                                                                            |

The limits mirror `src/domain/anti-abuse.ts` (both sides document the pairing; the shared
contract suite `order-placement.contract.ts`, run against the mock, the fake client and
the live database, fails when they diverge). The app maps `MAX_*` and `RATE_LIMITED` to
`ANTI_ABUSE_REJECTION` (localized `orderErrorAntiAbuse`) and every `INVALID_*` prefix to
`INVALID_INPUT`. `SLOT_INVALID: <reason>` becomes a typed `SLOT_*` error code (`SLOT_CLOSED_NOW`,
`SLOT_CLOSED_DAY`, `SLOT_DATE_OUT_OF_WINDOW`, `SLOT_TIME_OUTSIDE_HOURS`, `SLOT_TIME_IN_PAST`), each with a
localized checkout message. Manager (non-storefront) orders skip the slot rules. `p_is_asap` is part of
the idempotency payload hash, and so are `p_collection_point_id` and `p_delivery_method` when given (an idempotency key
must be retried with the same input, otherwise `INVALID_IDEMPOTENCY_KEY`, by design).

**Delivery methods and fees (#386, #415).** A collection point order is `service_type = 'delivery'`,
`delivery_method = 'collection_point'`; it stores `collection_point_id`, a name/address snapshot and
`collection_point_fee_cents`. A standard delivery order stores the delivery address and pays
`business_settings.delivery_fee`. Pickup and dine-in pay no fee. `total_amount` is computed by
`order_total_cents(business, service_type, delivery_method, subtotal, collection_point_fee default 0)`;
`replace_order_items` passes the order's stored `collection_point_fee_cents`, so editing items keeps the fee.
The minimum order applies to every mode. The postcode allowlist and address suggestions are client/Server
Action concerns of standard delivery only. Slots for a collection point are checked with
`collection_point_schedule_hours(business_weekly, business_exceptions, point_weekly)` (service_role only,
`IMMUTABLE`): a point without hours uses the business schedule unchanged; otherwise its weekly hours
with every weekday the business has closed emptied, and only the business closed exceptions (empty
`ranges`), never its special-hours ones. Mirrored by `collectionPointScheduleFor` in
[`src/domain/collection-point.ts`](../../src/domain/collection-point.ts). Pickup and standard delivery use the
business schedule. Migration 037 turned former relay pickup orders into `delivery` / `collection_point`.

**Idempotency.** `orders.idempotency_key` (nullable `uuid`) with a unique partial index on
`(business_id, idempotency_key)`. A repeated call with the same key returns the original
`{order_id, order_number, tracking_token, submitted_name, total_amount}` plus
`replayed: true` (`false` otherwise), without creating an order, touching stock or
consuming rate-limit allowance. Calls are serialized per key with an advisory lock; a key
reused with a different guest phone, or with a different payload (merged items and
quantities, service type, requested date and time, payment preference, phone: compared by a
SHA-256 stored in `orders.idempotency_payload_hash`; legacy rows without a hash skip the
payload check), raises `INVALID_IDEMPOTENCY_KEY`, so a caller is never told "success" for a
cart that was not placed. The Server Action passes the client's key (now validated as a
uuid). The columns (`20260101000012`) and the unique index (`20260101000013`, concurrent) ship
before the function (`20260101000014`).

**Rate limiting table.** `rate_limit_attempts(id, bucket, key_hash, created_at)`; `bucket`
is `order_phone`, `order_business`, `lookup_phone`, `lookup_business`, `feedback_business`,
`feedback_global`, `feedback_user` (widened by migration `20260101000049_beta_feedback.sql`, #514),
`invitation_email_business` (widened by migration `20260101000050_business_invitations.sql`, #520),
or `analytics_business`, `analytics_global` (widened by migration `20260101000055_analytics_events.sql`, #110);
`key_hash` is the
SHA-256 hex of `<business_id>:<phone or empty>` (the raw phone is never stored). RLS is
enabled with no policies and all table privileges are revoked from `anon`, `authenticated`
and `service_role`: only the `SECURITY DEFINER` functions `rate_limit_key`,
`rate_limit_is_exceeded` and `rate_limit_record` (revoked from every API role) touch it.
Rows are NOT deleted on a timer: expired rows of a bucket are pruned opportunistically
(at most 500 per call, using the `(bucket, created_at)` index) the next time that same
bucket is checked, so a hashed phone can persist in an idle bucket until then. There is no
cron. Order attempts are written in the order's own transaction, so only successful
placements count (a rejected order rolls its attempt back); members and `service_role` are
exempt. Locking: the per-phone buckets take a transaction-scoped advisory lock on their key
so two concurrent callers of one phone cannot both pass; the per-business buckets (orders
120 and failed lookups 300 per 10 minutes) are soft flood brakes counted without any lock
(off by a few under concurrency), so a flood never queues real customers behind a
business-wide lock. Callers that vary the phone number are bounded by those per-business
ceilings and by the app's per-IP limiter (the database cannot trust client IP headers).

**Order lookup.** `storefront_order_tracking_token` records failed lookups per hashed
`(business, phone)` and, after 5 in 10 minutes (`LOOKUP_RATE_LIMIT_PHONE_MAX_REQUESTS`),
raises `RATE_LIMITED` instead of returning `NULL`; a second lock-free counter caps failed
lookups per business at 300 per 10 minutes (`LOOKUP_RATE_LIMIT_BUSINESS_MAX_REQUESTS`) with
the same error. The checks run before the lookup, so the response is identical whether or
not the order exists (no oracle), and a legitimate customer is told to wait instead of
seeing a false "not found". The function is `VOLATILE`.

**Tracking payload.** `get_order_by_tracking_token` returns `items` as explicit objects
`{product_name, quantity, unit_price, total_price}` (what the tracking and confirmation UI
read), not `to_jsonb(order_items)`. The `order` object also carries `delivery_method`,
`delivery_address` (standard only), `collection_point_name` (collection point only) and
`collection_point_address` (the snapshot, or the shop address for pickup orders).

**Hygiene.** `set_updated_at()` pins `search_path`; `auth.role()` (deprecated) is replaced
by `coalesce(auth.jwt() ->> 'role', '')` in `place_order`, `find_or_create_guest`,
`cancel_order` and `replace_order_items`, which together with `get_order_by_tracking_token`,
`storefront_order_tracking_token` and the `rate_limit_*` helpers now run with an empty
`search_path` (all relations schema-qualified); the duplicate `idx_orders_tracking_token` is
dropped; FK-leading indexes were added for `products.category_id`, `orders.guest_id` and
`order_items.product_id` (the existing `(business_id, ...)` composites cannot serve those
FK checks). No table `CHECK` was added for the new text limits: historical rows may exceed
them and a `CHECK` would also block updating those rows.

### 5.6 Order state functions

Direct `INSERT`/`UPDATE` on `orders` and `INSERT`/`UPDATE`/`DELETE` on `order_items` are revoked from `anon` and `authenticated` (migration `20260101000027_orders_write_privileges.sql`): a member could rewrite `total_amount`, `tracking_token`, `order_number`, `guest_id`, `business_id`, `status_history` or `idempotency_key`. Order state changes go through `SECURITY DEFINER` functions (`set search_path = ''`, member check inside, `revoke ... from public, anon`, granted to `authenticated` and `service_role`):

| Function                                                          | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                               | Errors (prefix / SQLSTATE)                                                                                                                       |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `place_order`                                                     | Creates an order (storefront or non-storefront channel); total from `order_total_cents`; `orders_init_status_history` trigger writes the first history entry                                                                                                                                                                                                                                                                          | see 5.5                                                                                                                                          |
| `transition_order_status(business, order, expected, new, reason)` | The lifecycle of `src/domain/order-lifecycle.ts` (`NEW`→`CONFIRMED`/`CANCELLED`, `CONFIRMED`→`PREPARING`/`CANCELLED`, `PREPARING`→`READY`/`CANCELLED`, `READY`→`COMPLETED`/`CANCELLED`), reason required for `NEW`→`CANCELLED`, `COMPLETED` only when paid, stock restored on cancellation, history appended in the same statement                                                                                                    | `ORDER_STATE_CONFLICT` `P0007` (current status is not `expected`), `INVALID_STATUS_TRANSITION` `22023`, `ORDER_NOT_FOUND` `P0002`, `42501`       |
| `cancel_order(business, order, reason)`                           | Same core, no expected status and no reason requirement (unchanged contract), writes its history entry                                                                                                                                                                                                                                                                                                                                | as above                                                                                                                                         |
| `record_order_payment(business, order, method, and_complete)`     | Records payment on any non-cancelled, non-refunded order; `and_complete` (mark paid and complete) needs `READY` and completes in the same step                                                                                                                                                                                                                                                                                        | `INVALID_PAYMENT_STATE` `22023`, `ORDER_STATE_CONFLICT` `P0007`                                                                                  |
| `mark_order_unpaid(business, order)`                              | Undo a payment (not on `COMPLETED`, refunded or unpaid orders)                                                                                                                                                                                                                                                                                                                                                                        | `INVALID_PAYMENT_STATE` `22023`                                                                                                                  |
| `record_order_refund(business, order, reason)`                    | Refund a paid order (any status)                                                                                                                                                                                                                                                                                                                                                                                                      | `INVALID_PAYMENT_STATE` `22023`                                                                                                                  |
| `replace_order_items(business, order, items)`                     | Items are `[{product_id, quantity}]` only. Names and prices come from `products` of the same business (lines already on the order keep their snapshot name and unit price), duplicates are summed, quantity 1 to 9999, 1 to 100 lines. Stock moves by the per-product delta under row locks in id order; `orders.total_amount` is recomputed with `order_total_cents`. Refused once the order is `COMPLETED`, `CANCELLED` or refunded | `ORDER_STATE_CONFLICT` `P0007`, `INSUFFICIENT_STOCK` `P0001`, `PRODUCT_NOT_FOUND` `P0002`, `INVALID_ORDER_ITEMS`/`INVALID_ITEM_QUANTITY` `22023` |

Internal helpers, executable by no API role: `apply_order_transition` (core of every status change), `order_total_cents(business, service_type, delivery_method, subtotal, collection_point_fee default 0)` (items subtotal plus the delivery fee for standard delivery or the collection point fee for collection point delivery; pickup and dine-in pay none; tax is not part of the total), `collection_point_schedule_hours(business_weekly, business_exceptions, location_weekly)` (collection point schedule helper), `order_history_entry`.

---

## 6. Domain Model Mapping

| PostgreSQL Table       | TypeScript Domain Model (`src/domain/`)                                                                                                                      | Repository Interface (`src/domain/repositories/types.ts`)                                     |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| `businesses`           | [`Business`](../../src/domain/business.ts) (`businessSchema`)                                                                                                | `BusinessRepository`                                                                          |
| `business_members`     | [`BusinessMember`](../../src/domain/business.ts) (`businessMemberSchema`); [`ManagerOnboarding`](../../src/domain/onboarding.ts) (`managerOnboardingSchema`) | `MemberRepository` plus `BusinessRepository.getManagerOnboarding` / `updateManagerOnboarding` |
| `business_invitations` | [`BusinessInvitation`](../../src/domain/invitations.ts) (`businessInvitationSchema`, `createInvitationInputSchema`)                                          | `InvitationRepository` (safe-column reads + `SECURITY DEFINER` RPC writes)                    |
| `business_settings`    | [`BusinessSettings`](../../src/domain/business.ts) (`businessSettingsSchema`)                                                                                | `BusinessRepository.getSettings`                                                              |
| `product_categories`   | [`ProductCategory`](../../src/domain/product.ts) (`productCategorySchema`)                                                                                   | `CategoryRepository`                                                                          |
| `products`             | [`Product`](../../src/domain/product.ts) (`productSchema`)                                                                                                   | `ProductRepository`                                                                           |
| `guests`               | [`Guest`](../../src/domain/guest.ts) (`guestSchema`)                                                                                                         | `GuestRepository`                                                                             |
| `orders`               | [`Order`](../../src/domain/order.ts) (`orderSchema`)                                                                                                         | `OrderRepository`                                                                             |
| `order_items`          | [`OrderItem`](../../src/domain/order.ts) (`orderItemSchema`)                                                                                                 | Nested within `OrderRepository`                                                               |
| `expenses`             | [`Expense`](../../src/domain/expense.ts) (`expenseSchema`)                                                                                                   | `ExpenseRepository`                                                                           |
| `collection_points`    | [`CollectionPoint`](../../src/domain/collection-point.ts) (`collectionPointSchema`)                                                                          | `CollectionPointRepository`                                                                   |
| `beta_feedback`        | [`BetaFeedback`](../../src/domain/feedback.ts) (`betaFeedbackSchema`, `submitFeedbackInputSchema`)                                                           | `FeedbackRepository` (write-only `submit`; read via dashboard / `service_role`)               |
| `analytics_events`     | [`AnalyticsEventRecord`](../../src/domain/product-analytics.ts) (`analyticsEventRecordSchema`, `recordAnalyticsEventInputSchema`)                            | `AnalyticsRepository` (write-only `recordEvent`; read via dashboard / `service_role`)         |
