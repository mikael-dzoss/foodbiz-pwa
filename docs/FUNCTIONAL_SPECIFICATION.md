# FoodBiz PWA — Functional Specification

Carried over from the legacy FoodBiz Manager mobile app and extended with the customer storefront. Legacy status columns below are for reference only.

**Implementation status** (checked against `src/app` and `src/features`; business rules below are unchanged):

| Module                                              | Status      | Notes                                                                                                                                                                                                            |
| --------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth (Google & email/password sign-in, route guard) | Built       | Membership in `business_members` is required; managers can also sign in with email + password and set or reset their password via an emailed 6-digit code (#360)                                                 |
| Dashboard                                           | Built       | KPI cards with period picker, recent activity, operational widgets                                                                                                                                               |
| Products and categories                             | Built       | CRUD, stock adjustment, images, soft delete                                                                                                                                                                      |
| Orders                                              | Built       | List, manual order, detail, status changes, realtime new-order alerts                                                                                                                                            |
| Expenses                                            | Built       | List and create                                                                                                                                                                                                  |
| Customers                                           | Built       | List, detail, metrics (not in the module table below)                                                                                                                                                            |
| Settings                                            | Built       | Hub with business, ordering, payment, inventory and finance, notifications, team, app preferences, account, about pages                                                                                          |
| Account                                             | Built       | Profile display and self-service editing (display name and private profile photo on `business_members`, served by the authenticated route `/manage/avatars/[...path]`, #369), language setting, and sign-out     |
| Analytics                                           | Not started | No route; only a "soon" placeholder entry in the feature registry                                                                                                                                                |
| Storefront                                          | Built       | Catalog, product, cart, checkout (guest, no accounts), confirmation, tracking, order lookup, shop info; EN and FR                                                                                                |
| Offline support                                     | Built       | Localized offline fallback; manager/auth/API data is never service-worker cached                                                                                                                                 |
| Beta mode & feedback                                | Built       | Server-only `BETA_MODE` flag enables the storefront demo banner/checkout notice (#513) and the floating draggable feedback launcher + 75 dvh persistent-draft overlay across storefront and manager (#515, #516) |

## 1. Product vision

A web app for small, part-time food business owners (home bakers, meal prep, food trucks) to replace scattered spreadsheets and notebooks, plus an online storefront where their customers browse products and order.

**Design philosophy:** radical accessibility through minimal friction.

- **Mobile-first:** single-hand workflows, 44px+ touch targets, clean layouts.
- **One screen away:** the dashboard surfaces key metrics.
- **Zero jargon:** "Revenue", "Costs", "Net Profit" — plain terms only.

**Target manager:** solo operator, 10–50 products, 5–30 orders/day, needs quick data entry between cooking and serving.

## 2. Roles

| Role         | Surface                                         | Capabilities                                                         |
| ------------ | ----------------------------------------------- | -------------------------------------------------------------------- |
| **Manager**  | Dashboard (installable PWA)                     | Manage products, orders, expenses; view dashboard and analytics      |
| **Customer** | Storefront (SSR, SEO-friendly, installable PWA) | Browse visible products, place orders without app-store installation |

Data segregation between roles is enforced with Supabase Row Level Security (see [`architecture.md`](architecture.md)). The exact customer sign-in/checkout flow is not yet defined.

**Member roles.** A business member is an `owner`, a `manager` or `staff` (`business_members.role`; the first member of a business is its owner).

- **`staff` (ops-only, #519):** can run day-to-day order fulfilment and counter operations — orders (read, create manual orders, progress status, record/undo payments, replace items, cancel), customers/guests (read, create, edit name/notes), reading products/categories/collection points/settings needed for ordering, adjusting `products.stock`, and managing their own profile and app preferences (display name, avatar, language, guided tour, per-device default order period). Staff **cannot** read or write `expenses`, `business_invitations` (creating, viewing, rotating, emailing or revoking team invitations), write `business_settings`, business profile (`businesses`), `collection_points`, `product_categories`, product or business images (`product-images`, `business-images`), or create/delete/edit `products` other than `stock` (no price, unit cost, name, description, visibility, category or image edits). In the UI, financial KPIs (revenue, costs, profit, average order value), analytics, expenses, categories and business settings pages are hidden (direct navigation redirects to `/manage`), notifications settings are shown read-only, the dashboard skips the expenses fetch, and quick-add shows only **New order**.
- **`manager`:** keeps everything `staff` can do plus catalog CRUD (products, categories, product images), reading/creating/updating `expenses`, viewing financial KPIs and `/manage/analytics`, editing the business profile (except `slug`) and banner/logo images, editing non-payment `business_settings` and `collection_points`, and viewing/creating/rotating/emailing/revoking **`staff`-only** team invitations (#520; managers cannot invite a `manager` or modify/rotate/email/revoke a pending `manager` invitation).
- **`owner` (owner-only):** keeps everything `manager` can do, and **only** an `owner` can:

1. change payment identifiers and payment-method settings (Revolut tag, Wero identifier, enabled payment methods, payment instructions);
2. change the business slug (the public storefront address);
3. hard-delete rows (orders, expenses, guests, products); empty catalog categories can be deleted by a `manager` or `owner`;
4. record refunds (`record_order_refund`) and erase guest contact details (GDPR retention / right-to-erasure via `erase_guest_contact_details`);
5. invite or manage pending `manager` invitations (`business_invitations`; `owner` can never be invited), and directly add members, change non-owner roles (`update_business_member_role`), or remove non-owner members (`remove_business_member`, direct `DELETE` on `business_members` revoked) in `business_members`;

Team invitations (#520) generate a single-use shareable link (`/manage/invite/<token>`, valid for 7 days, capped at 50 pending invitations per business; only the SHA-256 hash of the 32-byte token is stored, never selectable by API roles). Sending an EN/FR invitation email via Resend is an explicit opt-in action rate-limited to 10 successful emails per business per 24 hours (recorded only after Resend accepts delivery, plus an in-memory per-user guard); when `RESEND_API_KEY` is absent, email sending is disabled/hidden while link sharing continues to work, and when Resend fails after rotation, the fresh link and share payload are returned for manual sharing. Re-sharing or re-sending an email rotates the token, preserves `invited_by`, updates `last_sent_by`/`last_sent_at`, and resets the 7-day expiry, invalidating prior links. Re-inviting an email with a pending invitation refreshes that row in place (without counting against the 50-pending cap); inviting an existing member of the same business is refused with `INVITATION_MEMBER_EXISTS`.

Joining via invitation (#521, #524): on `/manage/login`, **Sign-in** offers Google and email/password (plus the password set/reset flow), while **Sign-up** offers Google only with a notice that an invitation received within the last 7 days is required (no email/password sign-up form exists outside the invitation link; a Google sign-up without an invitation ends on the `no_access` message). Opening `/manage/invite/<token>` validates the token shape, stores it in a 30-minute httpOnly, SameSite=Lax cookie (never in the URL or `next`) and starts sign-in (rate-limited per known IP; skipped when the client IP is unknown). After Google sign-in (`/auth/callback`), password sign-in, or password set/reset, and before the no-access check, the `accept_business_invitation(p_token)` RPC joins the user to the business with the invited role when the caller is not banned and the invitation is pending, unexpired and addressed to the signed-in verified email; a user belonging to another business is refused (`INVITATION_ALREADY_MEMBER`), and accepting for a business the user already belongs to is an idempotent success without changing their role (leaving differing-role invitations pending so the owner sees them and can use role change). The cookie is cleared on every path, an email mismatch or invalid/expired invitation signs out non-members, and the login page shows EN/FR errors for each case. Because `/manage/invite/<token>` paths carry a bearer-ish token, they should be excluded from HTTP access logs and log drains.
Joining via invitation (#521, #523): opening `/manage/invite/<token>` validates the token shape and confirms a pending, unexpired invitation via `preview_business_invitation(p_token)` (per-IP rate-limited; unknown/expired/revoked/accepted links redirect to `/manage/login?error=invitation_invalid` without setting a cookie), stores the token in a 30-minute httpOnly, SameSite=Lax cookie (never in the URL or `next`), and renders `/manage/invite/accept` with the invited business name, role, email, and choice between **Continue with Google** and **Create a password**. After Google sign-in (`/auth/callback`), password sign-in, password set/reset, or invite password account creation + 6-digit email OTP confirmation (`signUp` → `verifyOtp(type: 'signup')`, where the server re-derives the email strictly from the invite cookie, blocks uninvited email sign-ups at GoTrue via `public.hook_before_user_created`, and guides already-registered addresses to sign in with Google or password instead), and before the no-access check, `accept_business_invitation(p_token)` joins the user to the business with the invited role when the caller is not banned and the invitation is pending, unexpired and addressed to the signed-in verified email; a user belonging to another business is refused (`INVITATION_ALREADY_MEMBER`), and accepting for a business the user already belongs to is an idempotent success without changing their role (leaving differing-role invitations pending so the owner sees them and can use role change). The cookie is cleared on every path, an email mismatch or invalid/expired invitation signs out non-members, and the login page shows EN/FR errors for each case. Because `/manage/invite/<token>` paths carry a bearer-ish token, they should be excluded from HTTP access logs and log drains.

and nobody, owner included, can delete a business's settings row through the application. Both tiers are enforced by the database (RLS policies using `is_business_owner` / `is_business_manager_or_owner` / `is_business_member`, the `enforce_owner_only_columns` trigger raising `OWNER_REQUIRED` or `MANAGER_REQUIRED` with SQLSTATE `42501`, and `SECURITY DEFINER` RPCs) and again by the Server Actions (`defineAction` auth tiers `"public" | "member" | "manager" | "owner"`, defaulting fail-closed to `"manager"`), which answer with the typed `FORBIDDEN` code (plus `reason: "MANAGER_REQUIRED"` for manager-tier refusals). Details: [`database/schema.md`](database/schema.md#52-access-control-matrix).

## 3. Manager modules

| Module        | Key functionality                                                            | Legacy status                             |
| ------------- | ---------------------------------------------------------------------------- | ----------------------------------------- |
| **Auth**      | Manager sign-in; guard for manager routes                                    | Complete (Google OAuth, email + password) |
| **Dashboard** | KPI cards (revenue, costs, profit), recent activity                          | 60%                                       |
| **Products**  | CRUD, search, filters, categories, stock indicators, auto-decrement of stock | 80%                                       |
| **Orders**    | List, status filters, order creation, status progression                     | 70%                                       |
| **Expenses**  | CRUD, category tags, feeds dashboard KPIs                                    | Complete                                  |
| **Analytics** | Charts, date-range filters over revenue, costs and profit                    | 20% (skeleton)                            |
| **Settings**  | Currency, low-stock threshold, tax, notifications, theme                     | Complete                                  |
| **Account**   | Profile display and editing                                                  | 50%                                       |

Not carried over: native-only features (bottom-tab FAB, drawer, gesture scrubbing). Navigation structure for the PWA is not yet designed.

## 4. Customer storefront (new)

- Public catalog of **visible** products with price, image and category, rendered server-side for SEO.
- Product availability reflects stock.
- Customers can place an order from a URL; the order is linked to a `Customer` record and appears in the manager's orders list.
- Installation is optional; the storefront must work in a plain browser.

Open questions (undecided): customer accounts vs guest checkout, payment handling, order notifications.

## 5. Core business rules

1. **Negative inventory prevention:** checkout decrements stock; stock cannot go below zero. Orders exceeding stock must be blocked or flagged, not silently truncated.
2. **Soft deletion:** products are hidden (`visible = false`), never hard-deleted through the app, to protect historical order references. Categories can be permanently deleted by a `manager` or `owner` only when empty (`products.category_id` is `ON DELETE RESTRICT`, so assigned products must be reassigned first). Expenses can be permanently deleted by the business `owner` only.
3. **Order lifecycle:** statuses are `NEW`, `CONFIRMED`, `PREPARING`, `READY`, `COMPLETED`, and `CANCELLED` (there is no `DELIVERED` status). Allowed transitions (`ALLOWED_ORDER_TRANSITIONS` and `transition_order_status`) are: `NEW → CONFIRMED | CANCELLED` (rejecting a `NEW` order requires a reason), `CONFIRMED → PREPARING | CANCELLED`, `PREPARING → READY | CANCELLED`, `READY → COMPLETED | CANCELLED`; `COMPLETED` and `CANCELLED` are terminal. Transitioning to `COMPLETED` requires `paid = "paid"` (blocked for `unpaid` or `refunded` orders). Transitioning to `CANCELLED` atomically restores item quantities to product stock. Manual orders transition `NEW → CONFIRMED` on creation, and `READY` orders can be marked paid and `COMPLETED` in one step.
4. **Cash-basis profit:** `Profit = Σ(paid order totals) − Σ(expenses)` over the selected time window in the business timezone (`business_settings.timezone`). Orders carry a `paid` status of `unpaid`, `paid`, or `refunded`: only non-cancelled `paid` orders count toward revenue and profit, attributed to their `paidAt` date in the business timezone (falling back to `updatedAt`, `requestedDate`, or `createdAt`). `unpaid` non-cancelled orders count as pending revenue; `refunded` orders count as neither. Recording a refund (`paid = "refunded"`, setting `refundedAt`) is owner-only, and item contents of `paid`, `refunded`, `COMPLETED`, or `CANCELLED` orders cannot be edited.
5. **Immutable state:** UI state updates use spread/map patterns.
6. **Guest identity & name validation:**
   - **Single canonical name:** Guest names use a single field (`Name` / `Full name`), never split into first/last.
   - **Validation & normalisation (`normalizeGuestName`):**
     - Trim leading/trailing whitespace, collapse internal runs of whitespace (`/\s+/g` → `" "`), and normalise to Unicode NFC.
     - Accept all printable Unicode characters (digits, accented letters, hyphens, apostrophes, periods, and non-Latin scripts). Do not enforce character-class regexes, case rules, word-boundary rules, or auto title-casing (which mangles names like `McDonald` or `van der Berg`).
     - Reject control characters (`U+0000–U+001F`, `U+007F–U+009F`) and lone surrogates (`U+D800–U+DFFF`).
     - Enforce **2 to 50 characters** (measured in Unicode code points after trimming/collapsing whitespace) on the server; client-side checks are UX-only.
   - **Blind find-or-create & anti-enumeration:**
     - Anonymous visitors can _create_ guests and _link_ orders to them by normalised E.164 phone (unique per business), but they can never _read_ or _overwrite_ a canonical guest name (`guests.name`).
     - Only an authenticated manager can overwrite `guests.name`, and only with explicit intent (`updateGuestName: true` after unlocking the prefilled name field). When an unprivileged or unlocked submission supplies a differing name for an existing phone, the canonical `guests.name` is preserved and the differing name is recorded in `orders.submitted_name` for audit.
   - **Single source of truth on orders:** `Order` stores `guestId` (required) and never duplicates `guestName`; UI read-models resolve the guest's current name by joining on `guestId`.
7. **Storefront order limits (`place_order`):**
   - **Requested date & time:** `requestedTime` (when provided) must be at whole minutes. The slot rules below use the business timezone and are enforced by `place_order` and, first, by the Server Action (`validateSlot`); manager (manual) orders are exempt.
     - **Closed shop = scheduled only:** an ASAP order is accepted only while the shop is open; while it is closed, only a scheduled order is possible (`closed_now`). With accepting orders switched off, no order is accepted at all.
     - **Window:** `requestedDate` must fall within `[today, today + 30 days]` (`date_out_of_window`).
     - **Opening hours:** a scheduled date must be an opening day (`closed_day`); a given time must lie inside that day's opening ranges (`time_outside_hours`) and in the future (`time_in_past`). Exceptions (closures or special hours) override the weekly hours for their dates, but an exception on day `D+1` does not cut an overnight shift that started on day `D`.
     - **No structured hours = no hours check:** when no weekly hours are configured (and no exception covers the date) only the window applies.
   - **Item & quantity caps:** at most 50 lines per order, 50 units per product, and 100 total units per order (after merging duplicate lines).
   - **Rate limits (anonymous callers):** at most 3 orders per 10 minutes per hashed phone number and 120 orders per 10 minutes per business.
   - **Text & availability checks:** delivery address ≤ 300 characters (required for `delivery`), notes ≤ 500 characters, guest name 2–50 characters; business must have `accepting_orders = true` and the chosen service type, payment preference, and minimum order amount satisfied.
8. **Fulfilment model (#414, #415):** the storefront offers two services, **Pickup** and **Delivery**.
   - **Pickup** is store pickup only: the customer collects at the shop, no fee, no location choice.
   - **Delivery** has two delivery methods (`deliveryMethod`): **standard delivery** to the customer's address (fee = `delivery_fee`) or a **collection point** the business defines (fee = the point's own fee, snapshotted on the order together with its name and address). A collection point is offered only when the manager enabled it and at least one active point exists; collection point cards show hours and fee but no open/closed chip.
   - The **minimum order** applies to every mode. The **postcode allowlist** and **address suggestions** apply to standard delivery only. A collection point order needs no address.
   - Stored invariants (DB checks): `delivery_method` is set exactly when `service_type = 'delivery'`; `standard` requires a delivery address and carries no collection point fields; `collection_point` requires the collection point name snapshot; pickup and dine-in carry none of them.
9. **Guest data retention & erasure (#314):** guest contact details are retained for up to 3 calendar years after the guest's last order (or the guest's creation date if the guest has never ordered). A non-erased guest is flagged as due for retention review when their last activity day is strictly more than 3 calendar years before `getBusinessToday` in the business timezone (`isDueForRetentionReview`; leap-day anniversaries on 29 February clamp to 28 February in non-leap years). Order and accounting records are kept for 10 years, so erasure is an **owner-only** in-place scrub (`erase_guest_contact_details`) rather than a delete:
   - **Active-order guard:** refused (`GUEST_HAS_ACTIVE_ORDERS`, mapped to `CONFLICT`) while the guest has any order in status `NEW`, `CONFIRMED`, `PREPARING`, or `READY`.
   - **Scrubbed fields:** on `guests`, `name` becomes the language-neutral placeholder `***`, `phone`/`email`/`address`/`notes` become `null`, and `erased_at` is set to the current timestamp; on that guest's `orders`, `submitted_name`, `notes`, and `delivery_postcode` become `null`, and any non-null `delivery_address` becomes `***` (preserving `orders_fulfilment_consistency` for standard deliveries). Order IDs, items, totals, payment fields, collection-point snapshots, and statuses stay untouched.
   - **Idempotency:** calling erasure again on an already-erased guest is a no-op that returns the original `erased_at`.
10. **Unbound account, invitation, feedback & screenshot retention (#517, #514, #523):** an hourly `pg_cron` job (when `pg_cron` is installed) runs `public.purge_unbound_accounts()` (`SECURITY DEFINER`) in bounded batches (500 rows per category per run by default) to clean up stray accounts and expired operational records:
    - **Unbound accounts (72 hours):** `auth.users` accounts with no `business_members` row, created more than 72 hours ago, with `last_sign_in_at` either `null` or more than 72 hours ago, no pending (`accepted_at is null and revoked_at is null`), unexpired `business_invitations` row matching `lower(btrim(email))` on both sides, `is_anonymous = false`, `raw_app_meta_data->>'provider'` explicitly in `('google', 'email')`, all elements of `providers` (when present) in `('google', 'email')`, and all `auth.identities` rows (if any) in `('google', 'email')` (covering unbound Google sign-ins, unconfirmed email sign-ups from #523, and confirmed email accounts whose invitation lapsed) are deleted and their `manager-avatars/<uid>/` objects are enqueued in `public.storage_purge_queue`. Users with a membership, anonymous users, missing/null `provider` metadata, and accounts with any other provider are never deleted.
    - **Beta feedback (180 days) & orphan screenshots (1 day):** `beta_feedback` rows older than 180 days are deleted and their `feedback-screenshots` objects are enqueued in `public.storage_purge_queue`; orphan `feedback-screenshots` objects older than 1 day not referenced by any `beta_feedback.attachment_paths` are also enqueued in `public.storage_purge_queue`. Storage files are **only queued** in Postgres until the Storage API sweeper follow-up ships (SQL does not delete `storage.objects` rows directly).
    - **Team invitations (90 days):** `business_invitations` rows that have been accepted (`accepted_at`), revoked (`revoked_at`), or expired (`expires_at` when neither accepted nor revoked) for more than 90 days are deleted.
    - **Product analytics (13 months, #110):** cookieless `analytics_events` rows older than 13 months are deleted.

Rules 1–3 were found not fully enforced in the legacy code (hard delete, no `CANCELLED` status, silent stock truncation, `customerId` not persisted). The PWA must implement them as specified.

## 6. Domain model

Carried over from the legacy app; the PWA database schema is defined in [`docs/database/schema.md`](database/schema.md).

| Entity              | Fields                                                                                                                                                                                                                                                                | Notes                                                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Product**         | id, name, price, unitCost, stock, visible, image, categoryId, creationDate, lastUpdateDate                                                                                                                                                                            | `unitCost` defaults to 0 in v1; used for margins in v2                                                                                                                                                                                                 |
| **ProductCategory** | id, name                                                                                                                                                                                                                                                              | Juice, Yogurt, Bakery (extensible)                                                                                                                                                                                                                     |
| **Customer**        | id, name, phone?, email?, address?, notes?, erasedAt?, creationDate                                                                                                                                                                                                   | Enables repeat-customer recognition and delivery contact; scrubbed in place on GDPR erasure                                                                                                                                                            |
| **Order**           | id, guestId, submittedName?, serviceType, deliveryMethod?, collectionPoint? (id?, name, address, feeCents), channel, status, paid, paymentPreference, paymentMethod?, paidAt?, refundedAt?, requestedDate, requestedTime?, items[], totalAmount, createdAt, updatedAt | Name resolved via `guestId`; statuses: `NEW`, `CONFIRMED`, `PREPARING`, `READY`, `COMPLETED`, `CANCELLED`; `paid`: `paid`, `unpaid`, `refunded`; `paymentMethod`: `cash`, `revolut`, `wero`; `channel`: `storefront`, `phone`, `whatsapp`, `in-person` |
| **OrderItem**       | productId, productName, quantity, unitPrice                                                                                                                                                                                                                           | Embedded in Order                                                                                                                                                                                                                                      |
| **Expense**         | id, amount, date, description, tags[]                                                                                                                                                                                                                                 | Tags: Ingredients, Transport, Equipment, Supplies, Utilities                                                                                                                                                                                           |
| **AppSettings**     | theme, currency, dateFormat, lowStockThreshold, taxPercentage, notifications                                                                                                                                                                                          | Storage location in the PWA undecided                                                                                                                                                                                                                  |

Service types: `pickup` and `delivery`; a delivery order has a delivery method, `standard` or `collection_point` (see rule 8). Settings toggle four services via `business_settings.service_types`: `pickup`, `standardDelivery`, `collectionPoint` and `dineIn` (`dine-in` exists only as a stored legacy value in `storedServiceTypeSchema` and the `business_settings.service_types.dineIn` flag).

## 7. Non-functional requirements

- **Performance:** fast first load; storefront pages server-rendered.
- **Accessibility:** WCAG AA, 44px touch targets, high contrast.
- **Platform:** modern mobile and desktop browsers; both the customer storefront and the manager dashboard are installable as separate PWAs with distinct manifests (localized offline fallback; authenticated data is never cached).
- **Security:** authorisation enforced by RLS; no secrets in `NEXT_PUBLIC_*`.

## 8. Known gaps and planned improvements

| Gap                               | Impact                                                      | Plan                                                         |
| --------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| Per-product margins (v2)          | Cash-basis profit hides per-product profitability           | See FinOps strategy below                                    |
| Hardcoded reference date (legacy) | KPI engine used a fixed "now" for mock data                 | Use the real current date with real data                     |
| Offline behaviour                 | Legacy was local-first; PWA previously had no offline scope | Static fallback only; no stale manager or transactional data |

### FinOps strategy for v2 per-product margins

1. **Tier 1 (static benchmark):** the owner enters an estimated unit cost. Margin = `Price − unitCost`.
2. **Tier 2 (batch allocation):** when logging bulk purchases, the owner optionally tags the batch output (e.g. "$45 flour/butter → 30 sourdough"); `Actual Unit Cost = 45 / 30` updates the product baseline.
3. **Tier 3 (category absorption):** periodic reconciliation: `Total ingredient expenses in category / Total units sold`.

## 9. Roadmap

Delivery is tracked in GitHub: milestone `v0.9 MVP` (staging release), epics and stories ordered by `wave`.

Functional features deferred beyond `v0.9` in the legacy roadmap: per-product margins, batch expense remapping, push notifications, receipt printing.
