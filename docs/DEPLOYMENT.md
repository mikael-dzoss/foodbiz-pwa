# Deployment and environments

Read this first: **staging and preview deployments are live** on Vercel with the `foodbiz-staging` Supabase project, seeded with the demo shop ([#112](https://github.com/mikael-dzoss/foodbiz-pwa/issues/112), [#113](https://github.com/mikael-dzoss/foodbiz-pwa/issues/113)); production does not exist yet. Sections are labelled **Active** (true today) or **Planned** (does not exist yet).

# Active today

## Environments

| Environment | State                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------ |
| Local       | Active: devcontainer, `npm run dev`, local Supabase (`npm run db:start`), mock or Supabase mode              |
| CI          | Active: GitHub Actions, see below                                                                            |
| Staging     | Active: `staging` branch on Vercel, `foodbiz-staging` Supabase project ([setup](#staging-and-preview-setup)) |
| Preview     | Active: protected previews of feature, bug and utils branches; shares the staging Supabase project           |
| Production  | Planned: no Supabase or hosting project ([ADR 0001](decisions/0001-hosting-and-backups.md))                  |

## CI

[`ci.yml`](../.github/workflows/ci.yml) runs on pull requests, on pushes to `develop`, `staging` and `main`, and manually. It has three tiers (`check` always, `integration` and `e2e` only when the change needs them) and one required check, `Quality Gate - Summary`. Which paths trigger which tier, and the cost, are in [`CONTRIBUTING.md`](CONTRIBUTING.md#ci-tiers-and-cost). The `integration` job starts a local Supabase stack seeded by `supabase/seed.sql`, so CI needs no secrets.

| Workflow                                                                | Trigger                                                                         | What it does                                                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`ci.yml`](../.github/workflows/ci.yml)                                 | PR, push to protected branches, manual                                          | The tiered gate above                                                                                   |
| [`promote.yml`](../.github/workflows/promote.yml)                       | Manual                                                                          | Opens a `develop` to `staging` or `staging` to `main` PR                                                |
| [`db-migrate-staging.yml`](../.github/workflows/db-migrate-staging.yml) | Push to `staging` touching `supabase/migrations/**`, or manual (`staging` only) | Dry-runs and pushes `supabase/migrations/` to staging, runs pgTAP tests, and checks for invalid indexes |
| [`db-seed-staging.yml`](../.github/workflows/db-seed-staging.yml)       | Manual (`staging` branch only)                                                  | Seeds `supabase/seed.sql` on staging, shifts order dates to today, and verifies business and products   |
| [`issue-status.yml`](../.github/workflows/issue-status.yml)             | PR merged into `develop`                                                        | Sets `status: completed` on issues the PR closes                                                        |
| [`dependabot.yml`](../.github/dependabot.yml)                           | Weekly                                                                          | Grouped npm and Actions update PRs against `develop`                                                    |

## Branch protection

`develop`, `staging` and `main` exist. One repository ruleset ("Protected Ref") applies to all three: no deletion, no force push, changes only through a pull request (zero approvals required), and the check `Quality Gate - Summary` must pass. `staging` deploys the staging environment on Vercel; `main` has no production environment yet.

Enforcement depends on repository visibility and plan. Rulesets are enforced while the repository is public. On a private repository, enforcement depends on the GitHub plan (not verified here). The owner intends to make the repository private again; in that case the local husky hooks (`.husky/`) and the agent hooks (`.claude/hooks/`) are the only enforcement.

## What merging to develop does

CI runs again on the push (a format check when the merge commit equals the verified PR head, otherwise the same scope rules on the merge diff). `issue-status.yml` marks the closed issues. A Vercel project is now connected; `develop` itself does not deploy (`deploymentEnabled: false`), feature/bug/utils branches get protected preview deployments, `staging` deploys the staging environment, `main` is production; dependabot branches are skipped.

## Environment variables

Parsed in [`src/config/env.ts`](../src/config/env.ts); template in [`.env.example`](../.env.example). The devcontainer copies it to `.env.local` on first start.

| Variable                               | Scope  | Required when                                                                           | What it does                                                                                                                                                                                                                                      |
| -------------------------------------- | ------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | public | Always                                                                                  | Supabase project URL; also allows `next/image` to load that project's `product-images` bucket                                                                                                                                                     |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public | Always                                                                                  | Supabase publishable (anon) key                                                                                                                                                                                                                   |
| `NEXT_PUBLIC_SITE_URL`                 | public | Optional in the schema; required in production and set on the `staging` branch override | Canonical origin for the OAuth `redirectTo`. Unset on Vercel previews (`VERCEL_ENV=preview`) so `resolveAuthBaseUrl` resolves the preview host; outside production, falls back to the request origin or `http://localhost:3000`                   |
| `DATA_SOURCE`                          | server | Optional, default `mock`                                                                | `mock` or `supabase`. `mock` is rejected when `NODE_ENV` or `APP_ENV` is `production`; `npm run build` defaults it to `supabase`                                                                                                                  |
| `STOREFRONT_BUSINESS_ID`               | server | `DATA_SOURCE=supabase`                                                                  | UUID of the business the public storefront serves. The seed uses `11111111-1111-4111-8111-111111111111`; mock mode defaults to the demo business                                                                                                  |
| `APP_ENV`                              | server | Optional                                                                                | `development`, `test`, `staging` or `production`; falls back to `NODE_ENV`. Use `staging` on hosted staging and Vercel previews. Dev/test features require both `NODE_ENV` and `APP_ENV` to resolve to `development` or `test`                    |
| `ALLOWED_MANAGER_EMAILS`               | server | Optional                                                                                | Comma-separated emails auto-provisioned as managers of the demo business; honoured only in development and test                                                                                                                                   |
| `DEV_BUSINESS_SLUG`                    | server | Optional                                                                                | Business slug for that auto-provisioning (default `les-saveurs-du-continent`)                                                                                                                                                                     |
| `SUPABASE_SERVICE_ROLE_KEY`            | server | Dev and test auto-provisioning; the `db:provision-member` script reads it too           | Admin key that bypasses RLS. Never `NEXT_PUBLIC_*`, never in client code, never set on Vercel. The app throws if it is used outside development or test                                                                                           |
| `RESEND_API_KEY`                       | server | Optional (opt-in team invitation emails, #520)                                          | Resend HTTP API key for sending EN/FR team invitation emails from `FoodBiz <foodbiz-no-reply@mail.mg-portal.net>` (rate-limited to 10/business/24h). Never `NEXT_PUBLIC_*`. When unset, shareable links still work and the email option is hidden |
| `ANALYTICS_ENABLED`                    | server | Optional                                                                                | Overrides cookieless product analytics recording (`true`/`1` or `false`/`0`). When unset, disabled in `development`/`test`/E2E hooks and enabled in staging and production                                                                        |
| `VERCEL_ENV`                           | server | Set by Vercel; leave unset locally                                                      | `production`, `preview` or `development`. Only `preview` enables the validated Vercel host fallback in `resolveAuthBaseUrl`                                                                                                                       |
| `VERCEL_URL`                           | server | Set by Vercel; leave unset locally                                                      | Deployment hostname without protocol (e.g. `foodbiz-pwa-abc123-<team>.vercel.app`), used to validate preview OAuth origins                                                                                                                        |
| `VERCEL_BRANCH_URL`                    | server | Set by Vercel; leave unset locally                                                      | Branch hostname without protocol (e.g. `foodbiz-pwa-git-<branch>-<team>.vercel.app`), preferred preview fallback when `origin` does not match                                                                                                     |
| `NEXT_PUBLIC_SENTRY_DSN`               | public | Optional (Sentry error monitoring, #109)                                                | Sentry project DSN (public ingest key + regional host). Unset = monitoring completely off; also stays off in local dev, test, `DATA_SOURCE=mock`, and `E2E_TEST_HOOKS` runs regardless of DSN                                                     |
| `SENTRY_ENVIRONMENT`                   | server | Optional                                                                                | Overrides the Sentry `environment` tag (otherwise derived from `APP_ENV`, then `VERCEL_ENV`, then `NODE_ENV`)                                                                                                                                     |
| `SENTRY_AUTH_TOKEN`                    | build  | Source-map uploads during `next build`                                                  | Build/CI-only Sentry auth token with `project:releases` scope. Never prefix with `NEXT_PUBLIC_`. Uploads hidden source maps and deletes client `.map` files after upload                                                                          |
| `SENTRY_ORG`                           | build  | Source-map uploads during `next build`                                                  | Sentry organization slug for `withSentryConfig` source-map uploads                                                                                                                                                                                |
| `SENTRY_PROJECT`                       | build  | Source-map uploads during `next build`                                                  | Sentry project slug for `withSentryConfig` source-map uploads                                                                                                                                                                                     |

# Planned

## Staged path to launch

| When                                      | What                                                                                                                                                                                                                                                                     | Why                                            | Tracking                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| NOW (foundation work)                     | Tiered CI and local gate                                                                                                                                                                                                                                                 | Cheap, trustworthy checks                      | done                                                                                                  |
| NOW                                       | Database-enforced order limits, idempotency and rate limits                                                                                                                                                                                                              | Public ordering must survive abuse and retries | done                                                                                                  |
| NOW                                       | Migration safety runbook ([Applying migrations](#applying-migrations-to-a-hosted-project-active))                                                                                                                                                                        | Safe first push to a hosted database           | done                                                                                                  |
| NOW                                       | Local secret scan                                                                                                                                                                                                                                                        | No secrets in git                              | done                                                                                                  |
| NOW                                       | `instrumentation.ts` request-error logging                                                                                                                                                                                                                               | See server errors                              | built: JSON lines in Vercel runtime logs ([architecture.md#server-logs](architecture.md#server-logs)) |
| BEFORE v0.9                               | Staging Supabase project and Vercel project with preview deploys. Decided: all preview deployments share the staging Supabase project; production builds keep refusing `DATA_SOURCE=mock`                                                                                | Somewhere to test on real infrastructure       | done (#112)                                                                                           |
| BEFORE v0.9                               | Security headers and CSP                                                                                                                                                                                                                                                 | Browser hardening                              | #108                                                                                                  |
| BEFORE v0.9                               | Error tracking provider                                                                                                                                                                                                                                                  | See production failures                        | #109                                                                                                  |
| BEFORE v0.9                               | Service worker and offline page                                                                                                                                                                                                                                          | Offline fallback                               | #101                                                                                                  |
| BEFORE v0.9                               | PNG and maskable icons, install experience                                                                                                                                                                                                                               | Installable app                                | #99, #100                                                                                             |
| BEFORE v0.9                               | Legal pages (mentions legales, privacy, terms) and a privacy notice at checkout                                                                                                                                                                                          | Legal requirement for taking customer data     | #97                                                                                                   |
| BEFORE v0.9                               | Sitemap, robots, metadata, Open Graph                                                                                                                                                                                                                                    | Search and sharing                             | #95, #96                                                                                              |
| BEFORE v0.9                               | Demo seed for staging                                                                                                                                                                                                                                                    | Realistic test data                            | done (#113)                                                                                           |
| BEFORE v0.9                               | Acceptance checklist and bug bash                                                                                                                                                                                                                                        | Release confidence                             | #114                                                                                                  |
| BEFORE v0.9                               | CI for promotion PRs ([below](#planned-ci-for-promotion-prs))                                                                                                                                                                                                            | Promotion PRs get checks of their own          | none                                                                                                  |
| BEFORE v1                                 | Production environment and custom domain                                                                                                                                                                                                                                 | Launch                                         | none                                                                                                  |
| BEFORE v1                                 | Database backups with a tested restore                                                                                                                                                                                                                                   | Recover from data loss                         | #330, #331                                                                                            |
| BEFORE v1                                 | Uptime monitoring                                                                                                                                                                                                                                                        | Know when it is down                           | #332                                                                                                  |
| BEFORE v1                                 | Privacy-friendly product analytics                                                                                                                                                                                                                                       | Usage insight                                  | done (#110)                                                                                           |
| BEFORE v1                                 | GDPR: data export and erasure for guests, retention period and purge job, record of processing                                                                                                                                                                           | Legal requirement                              | none                                                                                                  |
| BEFORE v1                                 | Phone verification or CAPTCHA, and edge rate limiting                                                                                                                                                                                                                    | Stop fake orders the database limits cannot    | none                                                                                                  |
| BEFORE v1                                 | Pagination                                                                                                                                                                                                                                                               | Lists hit the 1,000-row cap                    | none                                                                                                  |
| BEFORE v1                                 | Lighthouse budgets                                                                                                                                                                                                                                                       | Keep performance                               | #107                                                                                                  |
| BEFORE v1                                 | Staff accounts and roles                                                                                                                                                                                                                                                 | More than one person in the dashboard          | #135                                                                                                  |
| BEFORE MAKING THE REPOSITORY PUBLIC AGAIN | Decide on rewriting git history to remove the personal email from commit metadata. The owner chose to rewrite, deferred until then. Limits: pull-request refs cannot be rewritten without GitHub Support, existing clones keep the old history, all commit hashes change | Privacy of the owner                           | none                                                                                                  |
| BEFORE MAKING THE REPOSITORY PUBLIC AGAIN | Confirm the licence statement                                                                                                                                                                                                                                            | The README says all rights reserved            | none                                                                                                  |
| BEFORE MAKING THE REPOSITORY PUBLIC AGAIN | Re-enable secret scanning, push protection, Dependabot alerts and CodeQL (free only on public repositories)                                                                                                                                                              | Security scanning                              | none                                                                                                  |
| BEFORE MAKING THE REPOSITORY PUBLIC AGAIN | Delete stale remote branches                                                                                                                                                                                                                                             | Tidy                                           | none                                                                                                  |
| BEFORE MAKING THE REPOSITORY PUBLIC AGAIN | Re-check the Actions allow-list and the ruleset                                                                                                                                                                                                                          | No surprises on visibility change              | none                                                                                                  |

## Staging and preview setup

One Supabase project (`foodbiz-staging`) serves both the `staging` branch and all Vercel preview deployments on a Vercel Hobby project (Production Branch: `main`). There is no mock-data exception for previews: production builds (`next build` runs with `NODE_ENV=production`) refuse `DATA_SOURCE=mock`.

| Variable                               | Preview (all branches)   | Preview (`staging` branch override)                                                 | Production                                                                                                                    |
| -------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Staging Supabase URL     | Inherits Preview (same staging URL)                                                 | Not set until a production project exists ([ADR 0001](decisions/0001-hosting-and-backups.md): Netlify, subject to spike #327) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Staging publishable key  | Inherits Preview (same staging key)                                                 | Not set                                                                                                                       |
| `DATA_SOURCE`                          | `supabase`               | Inherits Preview (`supabase`)                                                       | Not set                                                                                                                       |
| `STOREFRONT_BUSINESS_ID`               | `<demo business uuid>`   | Inherits Preview (`<demo business uuid>`)                                           | Not set                                                                                                                       |
| `APP_ENV`                              | `staging`                | Inherits Preview (`staging`)                                                        | Not set                                                                                                                       |
| `NEXT_PUBLIC_SITE_URL`                 | **Unset**                | `https://foodbiz-pwa-git-staging-<team-slug>.vercel.app` (or custom staging domain) | Not set                                                                                                                       |
| `SUPABASE_SERVICE_ROLE_KEY`            | **Never set on Vercel**  | **Never set on Vercel**                                                             | **Never set on Vercel**                                                                                                       |
| `RESEND_API_KEY`                       | Optional (Secret)        | Optional (Secret, enables opt-in invitation emails)                                 | Optional (Secret)                                                                                                             |
| `NEXT_PUBLIC_SENTRY_DSN`               | Optional (Config)        | Sentry DSN (Config, enables staging error monitoring)                               | Sentry DSN (Config)                                                                                                           |
| `SENTRY_ENVIRONMENT`                   | `preview` (optional)     | `staging` (inherits `APP_ENV=staging` if unset)                                     | `production` (optional; derived if unset)                                                                                     |
| `SENTRY_AUTH_TOKEN`                    | Optional (Secret, Build) | Optional (Secret, Build, hidden source-map upload)                                  | Optional (Secret, Build)                                                                                                      |
| `SENTRY_ORG`                           | Optional (Config, Build) | Optional (Config, Build)                                                            | Optional (Config, Build)                                                                                                      |
| `SENTRY_PROJECT`                       | Optional (Config, Build) | Optional (Config, Build)                                                            | Optional (Config, Build)                                                                                                      |

- **Build-time requirement:** the same variables must be available at **build time** (enabled for Build & Runtime in Vercel). The storefront prerenders its catalog against Supabase during `next build`, and an unreachable database fails the build instead of shipping placeholder data.
- **Environment variable types:** create the variables as type "Config" (plain), not "Secret"/sensitive, for the `NEXT_PUBLIC_*` values and the ones listed in the table; the service-role key is never set on Vercel.
- **Function region:** set Functions region to `cdg1` (Paris) to match the Supabase region.
- **No service-role key on Vercel:** the runtime app throws if `createAdminClient()` is invoked outside `development` or `test`. Only the provisioning CLI (`npm run db:provision-member`) uses `SUPABASE_SERVICE_ROLE_KEY`, supplied out-of-band by the maintainer.
- **Vercel Deployment Protection:** on by default for previews on Hobby, so the staging URL and every preview need a Vercel login. Keep it on: previews of unmerged branches share the staging database and nothing asks search engines to skip them yet (#96). Automated smoke checks get past it with a **Protection Bypass for Automation** secret sent as the `x-vercel-protection-bypass` header; testers without a Vercel account get a per-deployment shareable link.

## Planned: CI for promotion PRs

`promote.yml` creates its PR with `GITHUB_TOKEN`, and PRs created that way do not trigger `pull_request` workflows, so promotion PRs get no CI of their own. Nothing is needed yet: it stays harmless while the promotion PR's head is the tip of `develop` (or `staging`): the required check `Quality Gate - Summary` is evaluated on the head SHA, and that SHA already has it from the `push` run of `ci.yml`. When environments exist and that no longer holds, apply one of: (a) after creating the PR, have `promote.yml` run `gh workflow run ci.yml --ref <source branch>` (`workflow_dispatch` is exempt from the `GITHUB_TOKEN` rule; needs `actions: write`), or (b) create the PR with a fine-grained token or GitHub App token so `pull_request` fires normally.

## Google sign-in (Supabase Auth): Active

### Flow architecture

```mermaid
sequenceDiagram
  autonumber
  actor User as Manager
  participant Browser as Browser
  participant App as Next.js App
  participant Google as Google Identity
  participant Supabase as Supabase Auth (GoTrue)

  User->>Browser: Click "Continue with Google"
  Browser->>App: POST signInWithGoogleAction (/manage/login)
  App->>Supabase: signInWithOAuth({ provider: 'google', redirectTo: '<app>/auth/callback' })
  Supabase-->>App: Google OAuth URL (with Supabase callback as redirect_uri)
  App-->>Browser: Redirect to Google Accounts
  Browser->>Google: Consent screen
  Google-->>Browser: 302 Redirect to Supabase Auth callback
  Browser->>Supabase: GET /auth/v1/callback?code=<google-code>
  Note over Supabase: Exchanges Google code for profile,<br/>issues Supabase auth code
  Supabase-->>Browser: 302 Redirect to app redirectTo (?code=<supabase-code>)
  Browser->>App: GET /auth/callback?code=<supabase-code>&next=/manage
  App->>Supabase: exchangeCodeForSession(<supabase-code>) (PKCE)
  App->>App: Verify manager membership (getManagerSession)
  App-->>Browser: Set session cookie & redirect to /manage (or /manage/login?error=no_access)
```

The app initiates OAuth with Supabase (`signInWithOAuth`), which directs Google to redirect back to **Supabase Auth (`/auth/v1/callback`)**, NOT the application callback. Supabase exchanges the Google credentials, establishes the user identity, and then redirects the browser to the application's `redirectTo` endpoint (`/auth/callback?code=...`) to complete the PKCE token exchange.

### Google Cloud console configuration

In the Google Cloud Console (APIs & Services > Credentials > OAuth 2.0 Client IDs > Web application):

1. **Authorised redirect URIs**:
   The redirect URI configured in Google Cloud must point to **Supabase Auth**, not the Next.js app callback:

   | Environment                    | Authorised redirect URI                              |
   | ------------------------------ | ---------------------------------------------------- |
   | Local (devcontainer CLI stack) | `http://127.0.0.1:54321/auth/v1/callback`            |
   | Staging                        | `https://<staging-ref>.supabase.co/auth/v1/callback` |
   | Production (Planned)           | `https://<prod-ref>.supabase.co/auth/v1/callback`    |

2. **Test users (while in Testing)**:
   Under **APIs & Services > OAuth consent screen > Audience / Test users**, add each manager's Gmail address while the publishing status is **Testing** (up to 100 users).

3. **Authorised JavaScript origins**:
   Not required for server redirect OAuth flow (only needed for Google Identity Services / One Tap). Leaving `http://localhost:3000` or the staging domain is harmless.

### Where secrets live

- **Hosted Supabase Project (Staging & Production):**
  - Google Client ID and Client Secret are stored **ONLY** in the Supabase Dashboard: **Authentication > Providers > Google**.
  - Toggle **Enable Sign in with Google** to ON.
  - Paste the Client ID and Client Secret into the respective fields.
  - **Never** add Google OAuth credentials to the git repository, `.env` files, or Vercel environment variables.
- **Local Development (CLI Stack):**
  - The local Supabase CLI reads credentials via `env()` references in `supabase/config.toml`:
    - `client_id = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"`
    - `secret = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)"`
  - Real values live in `supabase/.env` (which is git-ignored by `.env*`):
    ```bash
    cp supabase/.env.example supabase/.env
    # Add real SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID and SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET
    ```
  - `NEXT_PUBLIC_SITE_URL` in `.env.local` sets the canonical origin (e.g. `http://localhost:3000`).

### Supabase URL Configuration (Dashboard)

In the staging Supabase project, navigate to **Authentication > URL Configuration**:

- **Site URL**:
  - Staging: `https://foodbiz-pwa-git-staging-<team-slug>.vercel.app` (or a custom staging domain if added)
  - Local: `http://localhost:3000`
- **Redirect URLs (Allow-list)**:
  Add these exact entries on the staging project:
  - `https://foodbiz-pwa-git-staging-<team-slug>.vercel.app/auth/callback**`
  - `http://localhost:3000/auth/callback**`

  Decision (2026-11): Google sign-in only works on staging and localhost; preview deployments have no OAuth redirect entry.

### Preview origin resolution

When `NEXT_PUBLIC_SITE_URL` is set (such as on the `staging` branch override or in production), `resolveAuthBaseUrl` ([`src/config/site-url.ts`](../src/config/site-url.ts)) always uses it. On Vercel previews (`VERCEL_ENV=preview`) where `NEXT_PUBLIC_SITE_URL` is left unset, it accepts the request `origin` header only if it exactly equals `https://${VERCEL_URL}` or `https://${VERCEL_BRANCH_URL}` (falling back to `VERCEL_BRANCH_URL`, then `VERCEL_URL`), keeping the PKCE verifier cookie on the preview host without ever trusting `host`/`x-forwarded-host` or applying the preview fallback when `VERCEL_ENV=production`.

### Google OAuth consent screen

- **User type**: External.
- **Publishing status**:
  - During development/testing: set status to **Testing** and add authorized test users (e.g. manager Gmail addresses, up to 100 users).
  - For production: publish the consent screen to **In production**. Because the app requests only standard non-sensitive scopes (`openid`, `email`, `profile`), Google App Verification is **not** required.
- **Scopes**: `.../auth/userinfo.email`, `.../auth/userinfo.profile`, `openid`.

### Troubleshooting

| Issue / Error                                              | Root cause                                                                                                                                                                                                                                                                                                                              | Fix                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redirect lands on `/?code=...` instead of `/auth/callback` | The `redirectTo` parameter sent by the app does not match any entry in Supabase's redirect allow-list. Supabase falls back to `site_url`.                                                                                                                                                                                               | In Supabase Dashboard (or `supabase/config.toml` for local), add `https://<domain>/auth/callback**` (or `http://localhost:3000/auth/callback**`) to **Redirect URLs**.                                                                                                                                      |
| `redirect_uri_mismatch` on Google consent screen           | The redirect URI registered in Google Cloud Console is pointing to the Next.js app (e.g. `http://localhost:3000/api/auth/callback/google` or `/auth/callback`) instead of Supabase Auth.                                                                                                                                                | In Google Cloud Console > Credentials, change Authorised redirect URI to `http://127.0.0.1:54321/auth/v1/callback` (local) or `https://<project-ref>.supabase.co/auth/v1/callback` (hosted).                                                                                                                |
| Redirect to `/manage/login?error=no_access`                | The Google user authenticated successfully with Supabase, but their account email has no active membership in `business_members` table (or allow-list in dev).                                                                                                                                                                          | A business owner or admin must provision membership for that email using `npm run db:provision-member -- --business-slug <slug> --email <email>` or add them to the business. The user can click "Sign out" on the error banner to try another Google account.                                              |
| `/manage/login?error=auth_failed` in production or preview | `resolveAuthBaseUrl` could not resolve a trusted origin: in production (`VERCEL_ENV=production` or non-Vercel production), `NEXT_PUBLIC_SITE_URL` is unset; on a Vercel preview (`VERCEL_ENV=preview`), `NEXT_PUBLIC_SITE_URL` is unset and both `VERCEL_BRANCH_URL` and `VERCEL_URL` are missing. Forwarded headers are never trusted. | In production (and the `staging` branch override), set `NEXT_PUBLIC_SITE_URL=https://<canonical-origin>`. On other Vercel preview branches, leave `NEXT_PUBLIC_SITE_URL` unset and ensure Vercel System Environment Variables (`VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`) are exposed to deployments. |
| `42501 permission denied for table`                        | A migration is missing an explicit `grant` for `anon`, `authenticated` or `service_role`: Supabase stopped auto-granting new `public` tables on 2026-05-30 (and local default privileges match).                                                                                                                                        | Add explicit `grant` statements for the required roles and operations in a migration and update `supabase/tests/table_privileges.test.sql`.                                                                                                                                                                 |

## Email + password sign-in and invited signup: Active

Managers can sign in with email and password alongside Google OAuth, set or reset their password using a 6-digit email recovery code (no clickable link, so mail scanners cannot consume the token and the flow works cleanly inside an installed standalone PWA), and invited team members can create an email + password account directly from their `/manage/invite/<token>` link (#523). Self-serve email signups for uninvited users are blocked at Supabase Auth: `[auth.email] enable_signup = true` is paired with the `Before User Created` Postgres Auth hook (`public.hook_before_user_created`, migration `20260101000053`), which rejects email sign-ups with HTTP `403` unless a pending, unexpired `public.business_invitations` row matches `lower(btrim(email))`, while Google OAuth sign-ups pass through unchanged. (`supabase.auth.admin.createUser` via the service-role key does **not** trigger `before_user_created` in GoTrue `adminUserCreate`, so admin scripts and live contract tests continue working without weakening the hook.)

> **Critical order on hosted projects:** Never enable **Allow new users to sign up** (`enable_signup = true`) until migration `20260101000053` is applied **and** `public.hook_before_user_created` is registered under **Authentication → Hooks → Before User Created** (available on Supabase Free and Pro plans). Without the active hook, `enable_signup = true` would open email sign-ups to anyone.

### Sending domain and DNS (Resend + Cloudflare)

Transactional auth emails share the verified Resend sending domain **`mail.mg-portal.net`**. The following DNS records live in Cloudflare zone **`mg-portal.net`** (values come from the Resend dashboard; keep Resend API keys out of git and `.env*` files):

| Record name              | Type  | Purpose                                            |
| ------------------------ | ----- | -------------------------------------------------- |
| `send.mail`              | `MX`  | Bounce / return-path routing for Resend            |
| `send.mail`              | `TXT` | SPF authorization for `send.mail.mg-portal.net`    |
| `resend._domainkey.mail` | `TXT` | DKIM signing key for `mail.mg-portal.net`          |
| `_dmarc`                 | `TXT` | DMARC policy (`p=none`; tighten before production) |

### Supabase custom SMTP (Dashboard)

Configure under **Authentication → Emails → SMTP Settings** on the hosted Supabase project (no secrets stored in this repository or Vercel):

| Field        | Value                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Sender email | `foodbiz-no-reply@mail.mg-portal.net` (must be on the Resend-verified `mail.mg-portal.net`; `@foodbiz.mg-portal.net` is not verified and fails) |
| Sender name  | `FoodBiz` (displays as `FoodBiz <foodbiz-no-reply@mail.mg-portal.net>`)                                                                         |
| Host         | `smtp.resend.com`                                                                                                                               |
| Port number  | `465` (SMTPS / implicit TLS; `587` STARTTLS also works)                                                                                         |
| Username     | `resend`                                                                                                                                        |
| Password     | Scoped Resend API key (stored **only** in Supabase Dashboard)                                                                                   |

Locally, Supabase CLI routes auth emails to **Mailpit** (`[local_smtp]`, web UI and API at `http://127.0.0.1:54324`).

### Password policy and OTP settings

Mirrored in [`supabase/config.toml`](../supabase/config.toml) and enforced on both the server actions (`src/domain/auth-password.ts`) and Supabase Auth:

- **Email provider & invite-gated signup:** enabled (`[auth.email] enable_signup = true`, `enable_confirmations = true`) strictly guarded by `[auth.hook.before_user_created]` (`enabled = true`, `uri = "pg-functions://postgres/public/hook_before_user_created"`).
- **Minimum password length:** `12` characters (max `72` enforced in app schema).
- **Required character classes:** `lower_upper_letters_digits_symbols` (ASCII lowercase, uppercase, digit, and printable ASCII symbol).
- **Email OTP length (confirmation & recovery):** `6` digits (`otp_length = 6`). Set the same value in the dashboard (Authentication → Sign In / Providers → Email → Email OTP Length): new hosted projects default to 8, and the app accepts exactly 6.
- **Email OTP expiry:** `900` seconds / 15 minutes (`otp_expiry = 900`). Set the same value in the dashboard (Authentication → Sign In / Providers → Email → Email OTP Expiration). Anyone can spend an address's 5 code checks per 15 minutes with wrong codes; the manager then waits 15 minutes or asks for a new code.
- **Require current password when updating:** enabled on the hosted project and mirrored locally via `[auth.email] require_current_password = true` (introduced in Supabase CLI v3.1.0; maps to `GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_CURRENT_PASSWORD=true`; distinct from `secure_password_change`, which maps to reauthentication).
  - **Verified behavior (Step 0 live test, GoTrue `v2.197.0` / CLI `3.2.0`):** regular password-authenticated `updateUser({ password })` without `current_password` is rejected with `400 current_password_required`, while the recovery flow `resetPasswordForEmail` → 6-digit Mailpit OTP → `verifyOtp({ email, token, type: "recovery" })` → `updateUser({ password })` **succeeds without `current_password`** for both **(a)** a user with an existing password and **(b)** a Google-only user with no password. Regression guard: [`src/features/auth/tests/password-recovery-live.contract.test.ts`](../src/features/auth/tests/password-recovery-live.contract.test.ts).
- **HIBP leaked-password protection (Have I Been Pwned):** requires the **Supabase Pro plan**. Not available on the Free-tier staging project; **required before production launch** (enable under **Authentication → Sign In / Providers → Email / Password Security** when provisioning production).

### Hosted Dashboard steps (hook, email sign-up, and OTP templates)

Local Supabase loads [`supabase/templates/confirmation.html`](../supabase/templates/confirmation.html), [`supabase/templates/recovery.html`](../supabase/templates/recovery.html), and `[auth.hook.before_user_created]` automatically from [`supabase/config.toml`](../supabase/config.toml). On each hosted Supabase project (Free or Pro), apply in this exact order:

1. **Apply migration `20260101000053_before_user_created_hook.sql`** (`db-migrate-staging.yml` or `supabase migration up`) so `public.hook_before_user_created(event jsonb)` exists with `EXECUTE` granted solely to `supabase_auth_admin`.
2. **Register the Auth Hook before opening email sign-ups:**
   - Open **Authentication → Hooks → Add hook → Before User Created**.
   - Select **Postgres Function**, schema `public`, function `hook_before_user_created`, and click **Create hook** / **Enable**.
3. **Configure Email provider settings (Authentication → Sign In / Providers → Email):**
   - Enable **Allow new users to sign up** (`enable_signup = true`) **only after Step 2 is saved**.
   - Enable **Confirm email** (`enable_confirmations = true`).
   - Verify **Minimum password length = `12`**, **Lower/Upper/Digits/Symbols** required, **Email OTP Length = `6`**, **Email OTP Expiration = `900`**.
4. **Configure Auth Rate Limits (Authentication → Rate Limits):**
   - Set conservative limits matching your project tier on **Rate limit for sending emails** (emails sent per hour), **Sign-ups and sign-ins**, and **Token verifications** (OTP checks), alongside the app-layer fixed-window limits in `password-actions.ts`.
5. **Confirm signup email template (Authentication → Emails → Templates → Confirm signup):**
   - Subject heading:
     ```text
     FoodBiz – Votre code / Your code
     ```
   - Paste the full contents of [`supabase/templates/confirmation.html`](../supabase/templates/confirmation.html) into the **Message (HTML)** editor (bilingual FR then EN, large `{{ .Token }}` code, inline styles only, no images, and **no `{{ .ConfirmationURL }}` or links**). Click **Save**.
6. **Reset password email template (Authentication → Emails → Templates → Reset Password):**
   - Subject heading:
     ```text
     FoodBiz – Votre code / Your code
     ```
   - Paste the full contents of [`supabase/templates/recovery.html`](../supabase/templates/recovery.html) into the **Message (HTML)** editor. Click **Save**.
7. **Verify end-to-end:** verify an uninvited `signUp` call fails with `403` and generic message (`Sign-up is not permitted.`), and an invited user can create a password from `/manage/invite/<token>` using the 6-digit `Confirm signup` code.

#### Accepted residual risk: direct GoTrue `signUp` email oracle

Calling Supabase GoTrue `signUp` directly with the public `anon` key produces a different HTTP response for pending invited addresses (passes `before_user_created` and either triggers a confirmation email or hits existing-account behavior) than for uninvited addresses (`403` with the generic message `"Sign-up is not permitted."`). This risk is explicitly accepted: the oracle only reveals whether an address currently has a pending invitation; accepting an invitation still requires both the 256-bit raw cookie token (`accept_business_invitation`) and email ownership verification via the 6-digit OTP. Hosted deployments **must** keep `enable_confirmations = true` and the GoTrue dashboard Rate Limits in Step 4 active to bound email enumeration and inbox flooding.

### Rate limits and anti-abuse

In-memory per-instance fixed-window limits ([`src/features/auth/password-actions.ts`](../src/features/auth/password-actions.ts) and [`src/app/manage/invite/[token]/route.ts`](../src/app/manage/invite/%5Btoken%5D/route.ts)) sit in front of Supabase Auth's own rate limits; rejections are logged via `logAntiAbuseRejection` with salted HMAC-SHA256 hashes (zero raw IP, email, or password in logs):

| Action                    | Window | Per-IP limit | Per-email / token limit | Over-limit response                                            |
| ------------------------- | ------ | ------------ | ----------------------- | -------------------------------------------------------------- |
| Email + password sign-in  | 15 min | 5            | 5 (email)               | `{ status: "error", error: "rate_limited" }`                   |
| Recovery code request     | 15 min | 3            | 3 (email)               | Neutral `{ status: "code_sent", email }` (Supabase not called) |
| Recovery code verify      | 15 min | —            | 5 (email)               | `{ status: "error", error: "rate_limited" }`                   |
| Invite token lookup       | 15 min | 20 (known)   | —                       | `307 /manage/login?error=rate_limited`                         |
| Invite password sign-up   | 15 min | 10 (known)   | 5 (hashed token)        | `{ status: "error", error: "rate_limited" }`                   |
| Invite signup code resend | 15 min | 5 (known)    | 3 (hashed token)        | `{ status: "error", error: "rate_limited" }`                   |
| Invite signup OTP verify  | 15 min | 10 (known)   | 5 (hashed token)        | `{ status: "error", error: "rate_limited" }`                   |

Client IPs for app-level rate limits are resolved by [`src/lib/request/client-ip.ts`](../src/lib/request/client-ip.ts), which trusts Vercel's platform-set `x-real-ip` header (falling back to the first `x-forwarded-for` entry). The invite routes and invite password actions skip the per-IP bucket when the client IP is unknown (`null`) so unrelated visitors never share a single `unknown` bucket, while per-token limits still apply; sign-in/recovery actions still fall back to an `unknown` key when `null`. Moving off Vercel (such as to Netlify per [ADR 0001](decisions/0001-hosting-and-backups.md)) requires revisiting which request header is trusted so callers cannot spoof it.

## Development allow-list and auto-provisioning: Active

In local development and test environments (`APP_ENV=development` or `APP_ENV=test`), sign-in for developers and testers is streamlined via the manager email allow-list (`ALLOWED_MANAGER_EMAILS`).

### Behavior

1. **Auto-Provisioning in Dev/Test**:
   When a signed-in Google user has no existing row in the `business_members` table, the server automatically provisions a membership row with role `manager` attached to the seeded demo business (`DEV_BUSINESS_SLUG`, default: `les-saveurs-du-continent`). This ensures that Postgres RLS policies grant immediate access to real database records.
2. **Strict Security Invariants**:
   - **Environment restricted**: Auto-provisioning and the server-side admin client (`createAdminClient()`) throw and fail closed if invoked outside `development` or `test` (e.g. in `production` or `staging`).
   - **Google provider only**: The user's account must originate from the Google OAuth provider (`user.app_metadata.provider === 'google'`).
   - **Verified email**: The user's email must be verified (`user.email_confirmed_at` is set).
   - **Explicit allow-list**: The verified email must match an entry in `ALLOWED_MANAGER_EMAILS`.
3. **Production Isolation**:
   In production and staging environments, `ALLOWED_MANAGER_EMAILS` is unconditionally ignored and auto-provisioning never runs. Manager access strictly requires an existing `business_members` row created via admin invitation or provisioning CLI (`npm run db:provision-member`).

### Local quickstart

1. Start and seed the local Supabase stack:
   ```bash
   npm run db:start
   ```
2. In `.env.local`, set your verified Google email in `ALLOWED_MANAGER_EMAILS`:
   ```bash
   ALLOWED_MANAGER_EMAILS=dev@example.com
   ```
3. Sign in via Google OAuth on `/manage/login`.
4. Upon successful sign-in, the server creates the `business_members` row and redirects to `/manage`. Real orders and products are immediately accessible through RLS.

## Provisioning a manager: Active

Manager access is strictly restricted to authenticated users provisioned in `public.business_members` (enforced via Supabase RLS).

### Prerequisites & Design Constraints

1. **User Must Sign In First**: The target manager or staff member must have signed in with Google once via `/manage/login` so their auth user account exists in Supabase Auth. By design, the provisioning script resolves existing auth records and does not create or invite users out-of-band, preventing phantom or unverified pre-created accounts.
2. **Translated 'No Access' Handling**: If a signed-in user lacks a `business_members` record (and is not auto-provisioned via dev/test `ALLOWED_MANAGER_EMAILS`), the app redirects them to `/manage/login?error=no_access`. A translated alert ("Accès restreint / Access Restricted") is displayed, allowing them to sign out and switch Google accounts.
3. **Single-Business-Per-User Model**: FoodBiz currently models exactly one active business per manager. When resolving active sessions (`findMembershipForUser`), deterministic ordering (`order by created_at asc, id asc limit 1`) selects the user's earliest created membership.

### Provisioning Commands

#### Local CLI stack

```bash
npm run db:provision-member -- --business-slug les-saveurs-du-continent --email manager@example.com --role manager
```

#### Hosted / Production Supabase project

Hosted provisioning requires an explicit `--yes` flag and requires the maintainer to supply the real service-role key out-of-band outside the repo:

```bash
SUPABASE_URL="https://your-project.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="your-service-role-key" \
npm run db:provision-member -- --business-slug <slug> --email <email> --role manager --yes
```

### CLI Options & Safety Flags

- `--business-slug <slug>` or `--business-id <uuid>` (exactly one is required)
- `--email <email>` or `--user-id <uuid>` (exactly one is required)
- `--role <owner|manager|staff>`: the first member of a business defaults to `owner` ([`scripts/provision-member.mjs`](../scripts/provision-member.mjs)); `--role` only matters for later members (which default to `manager`)
- `--yes`: Required for any non-local target host (anything other than `localhost`, `127.0.0.1`, `::1`, `host.docker.internal`). Prevents unintended writes to production databases.
- `--force`: Required if changing an existing member's role (e.g. promoting from `staff` to `manager` or downgrading). Re-running with the identical role is idempotent and safe without `--force`.

> **Security Note:** `SUPABASE_SERVICE_ROLE_KEY` is an administrative server-only secret that bypasses RLS. It must NEVER be prefixed with `NEXT_PUBLIC_`, never exposed to client code, never committed to git, and must be provided strictly out-of-band by the maintainer when executing administrative CLI scripts.

## Applying migrations to a hosted project: Active

Migrations to staging run exclusively through [`.github/workflows/db-migrate-staging.yml`](../.github/workflows/db-migrate-staging.yml). It runs automatically on every push to `staging` that changes `supabase/migrations/**` (a merged promotion PR), and can be run manually (**Actions → Migrate staging database → Run workflow** with branch `staging`). A promotion merged by a bot with `GITHUB_TOKEN` triggers no push workflow: run it manually then. It shares the `staging-db` concurrency group with the seed workflow and writes the commit and pending migration names to the run summary. Because a push to `staging` applies migrations with `--yes` and no human gate, keep write access to `staging` limited to maintainers (branch protection is only enforced while the repository is public); add a required-reviewer environment once the plan allows it. The workflow refuses any branch other than `refs/heads/staging`, uses repository secrets (`STAGING_SUPABASE_PROJECT_REF`, `STAGING_SUPABASE_ACCESS_TOKEN`, `STAGING_SUPABASE_DB_PASSWORD`), runs a dry-run push, pushes pending `supabase/migrations/` (never `--include-seed`), runs the pgTAP suite (`supabase test db --remote --yes`), and fails if any invalid index exists in `pg_index`.

- **Concurrent indexes:** migrations `20260101000008` to `20260101000010` and `20260101000013` (as well as `20260101000016` to `20260101000019` and `20260101000021`) use `create index concurrently` in single-statement files so they run outside a transaction block. The first run of `db-migrate-staging` verifies that Supabase CLI v3 executes them outside a transaction against the hosted project (the statement fails inside one).
- **Invalid index check and recovery:** the workflow runs `select indexrelid::regclass from pg_index where not indisvalid;` after every push and fails if any row is returned. If a failed concurrent build leaves an invalid index, run `drop index concurrently <name>;` and re-run the migration (`create index concurrently if not exists` silently skips an existing invalid index, so drop it first).
- **Lock timeouts:** migrations `20260101000006`, `20260101000007` and `20260101000012` set `lock_timeout = '5s'` so they fail fast instead of queueing behind long transactions; re-run when traffic is low if one times out.
- **Deploy order:** apply migrations **before** the app code that requires them. Because `db-migrate-staging` reads migrations from `refs/heads/staging`, it must run **after** the promotion PR is merged into `staging`; it does so automatically (never run it before the merge: on 2026-11-26 a run on the old tip reported "up to date" and left 032–036 unapplied). Redeploy `staging` in Vercel if its automatic build started before the migration finished (the build reads the staging database in `generateStaticParams`). For breaking schema or RPC changes (for example migration `20260101000014`, which replaced the 12-argument `place_order` signature with the `p_idempotency_key` signature), land and apply the migration before deploying app code that calls the new signature.

## Scheduled retention purge (`pg_cron`): Active

Migration `20260101000054_purge_unbound_accounts.sql` installs `pg_cron` (guarded on `pg_available_extensions` so environments without it apply cleanly) and, when `pg_extension` contains `pg_cron`, schedules an hourly job named `purge-unbound-accounts` (`17 * * * *`, executing `select public.purge_unbound_accounts()`) to purge unbound accounts (> 72 h), expired/revoked/accepted invitations (> 90 d), old beta feedback (> 180 d), and enqueue stale storage objects in `public.storage_purge_queue`. `EXECUTE` on `public.purge_unbound_accounts(integer)` and `public.is_unbound_account_purgeable(uuid, timestamptz)` is revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`.

- **Hosted project prerequisite (owner to confirm on staging & production):** enable `pg_cron` in the Supabase Dashboard (`Database -> Extensions`) before running migration `054` (hosted Supabase preloads `pg_cron` with `cron.database_name = 'postgres'`; if `create extension if not exists pg_cron` has already been run by the Dashboard, the migration skips it idempotently). If a hosted project runs migration `054` before `pg_cron` is enabled, enable the extension and schedule `purge-unbound-accounts` (or re-run the `do $cron_job$` schedule block).
- **Inspecting schedule and run history:** run the following queries as `postgres` in the Supabase SQL Editor (or via read-only inspection on staging):

  ```sql
  select jobid, jobname, schedule, command, nodename, username, active
  from cron.job
  where jobname = 'purge-unbound-accounts';

  select runid, jobid, status, return_message, start_time, end_time
  from cron.job_run_details
  where jobid = (
    select jobid from cron.job where jobname = 'purge-unbound-accounts'
  )
  order by start_time desc
  limit 20;
  ```

- **Storage cleanup queue (sweeper follow-up pending):** `purge_unbound_accounts()` never deletes rows directly from `storage.objects` (which would orphan physical backing blobs). Instead, avatar objects of purged users (`manager-avatars/<uid>/...`), screenshots of retention-deleted feedback, and orphan `feedback-screenshots` (> 1 d) are queued in `public.storage_purge_queue` (`service_role` has DML grants; `anon`/`authenticated` have zero privileges and no RLS policies). Files remain in object storage until the asynchronous Storage API sweeper follow-up ships:

  ```sql
  select bucket_id, reason, count(*) as queued_count
  from public.storage_purge_queue
  group by bucket_id, reason
  order by bucket_id, reason;
  ```

## Seeding the staging database

Run the "Seed staging database" workflow ([`.github/workflows/db-seed-staging.yml`](../.github/workflows/db-seed-staging.yml), manual, `staging` ref only) after "Migrate staging database". It refuses to seed while `supabase db push --dry-run` reports pending migrations, and waits for a running migration (shared `staging-db` concurrency group). The seed is `supabase/seed.sql`, generated from the mock fixtures by `npm run db:seed:gen` (never edit by hand).

- **Re-runs replace the demo data:** each run deletes and re-inserts the demo business's categories, products, guests, orders, order items and expenses, and upserts the business and its settings. `business_members` rows (from `db:provision-member`) are kept. Re-running therefore wipes any orders placed on staging since the last seed.
- **Date shifting:** demo order dates are shifted so the newest order lands on the seed day.
- **Verification:** the job logs `current_user` and fails if the business or its products are missing.
- **Target restriction:** never run it against production.

## Owner checklist for staging (#112): done

Run these steps in order to bring up the hosted staging environment:

1. **Create the Supabase staging project** in the Supabase dashboard: EU region, Free organisation, project name `foodbiz-staging`. Save the database password in your password manager. Note the 20-character project ref (`https://supabase.com/dashboard/project/<staging-ref>`) and copy the Project URL and Publishable key from **Project Settings → API**.
2. **Create a Supabase personal access token** at **Account → Access Tokens** (used by the migration workflow). It needs database read and write access to the staging project.
3. **Add three GitHub repository secrets** in **Settings → Secrets and variables → Actions → Repository secrets** (repository secrets, not GitHub Environments, so they work once the repo is private on the Free plan):
   - `STAGING_SUPABASE_PROJECT_REF` = `<staging-ref>`
   - `STAGING_SUPABASE_ACCESS_TOKEN` = `<access-token>`
   - `STAGING_SUPABASE_DB_PASSWORD` = `<db-password>`
4. **Sync `staging` with `develop`** if `staging` is behind: run **Actions → Promote → `staging`** and merge the resulting PR with a **merge commit**.
5. **Run the migration workflow**: go to **Actions → Migrate staging database → Run workflow**, select branch **`staging`**, and run it. Confirm that the dry-run, migration push (including concurrent indexes), pgTAP suite, and invalid-index check all pass.
6. **Enable Google OAuth in staging Supabase**: go to **Authentication → Providers → Google**, toggle **Enable Sign in with Google** ON, and paste your Google OAuth Client ID and Client Secret (never store them in git, `.env`, or Vercel).
7. **Update Google Cloud Console** (**APIs & Services → Credentials → OAuth 2.0 Client ID**):
   - Add Authorised redirect URI: `https://<staging-ref>.supabase.co/auth/v1/callback`
   - Under **OAuth consent screen → Test users** (while in **Testing**), add the manager Gmail addresses that will test staging.
8. **Configure staging Supabase URLs** (**Authentication → URL Configuration**):
   - **Site URL**: `https://foodbiz-pwa-git-staging-<team-slug>.vercel.app`
   - **Redirect URLs**:
     - `https://foodbiz-pwa-git-staging-<team-slug>.vercel.app/auth/callback**`
     - `http://localhost:3000/auth/callback**`
   - Decision (2026-11): Google sign-in only works on staging and localhost; preview deployments have no OAuth redirect entry.
9. **Import the repo in Vercel** (Hobby plan, **Production Branch:** `main`):
   - **Production-branch trap:** the repository default branch is `develop`, so right after importing the project set **Settings → Git → Production Branch** to `main`, and do not click Deploy on the import screen.
   - In **Settings → Environment Variables**, configure the Preview (all branches) and `staging` branch override variables from the [Staging and preview setup](#staging-and-preview-setup) table (leave Production empty; create the variables as type "Config" (plain), not "Secret"/sensitive, for the `NEXT_PUBLIC_*` values and the ones listed in the table; the service-role key is never set on Vercel; ensure Build & Runtime are both enabled).
   - In **Settings → Functions**, set the Function Region to `cdg1` (Paris) to match the Supabase region.
   - In **Settings → General → Node.js Version**, verify **26.x** is selected if not auto-detected from `package.json`.
   - In **Settings → Deployment Protection**, keep protection on and create a **Protection Bypass for Automation** secret. Put it in the devcontainer's env-file secrets as `VERCEL_AUTOMATION_BYPASS_SECRET` (never in git, `.env.local` or chat) so Claude can smoke-test staging. Rotate it there if it leaks.

   Before step 10, run the "Seed staging database" workflow ([`.github/workflows/db-seed-staging.yml`](../.github/workflows/db-seed-staging.yml), branch **`staging`**) after migrations succeed: the build prerenders the catalog of `STOREFRONT_BUSINESS_ID`, and provisioning needs the demo business to exist.

10. **Trigger a `staging` deployment** in Vercel (Deployments → Redeploy `staging`, or push/promote to `staging`) and confirm the build succeeds and loads at `https://foodbiz-pwa-git-staging-<team-slug>.vercel.app`.
11. **Provision yourself as manager/owner**: sign in once at `<staging-url>/manage/login` (this creates your Supabase Auth user and lands on `no_access`), then run locally with the staging service-role key supplied out-of-band:
    ```bash
    SUPABASE_URL="https://<staging-ref>.supabase.co" \
    SUPABASE_SERVICE_ROLE_KEY="<staging-service-role-key>" \
    npm run db:provision-member -- --business-slug les-saveurs-du-continent --email <your-email> --yes
    ```
    _(Omitting `--role` assigns `owner` to the first member of a business so owner-only settings are unlocked; pass `--role manager` for additional managers.)_

**Then tell Claude: "staging is up".** Claude runs a smoke check against the staging URL (storefront, `/manage/login`, no runtime errors). Completed on 2026-11-23; keep this checklist for rebuilding staging.

## Releasing

**Active for staging; Planned for production**, which does not exist yet. (The heading carries no label because `promote.yml` links to `#releasing`.)

Promotions are PRs (never direct pushes) opened and merged by maintainers; hotfixes follow the same path unless maintainers decide otherwise.

1. Run **Actions → Promote → staging**, merge the PR with a **merge commit** (not squash) once CI is green, check that "Migrate staging database" ran (automatic when migrations changed) and that the Vercel `staging` build succeeded (redeploy it otherwise), re-run "Seed staging database" if the seed changed, and qualify on staging.
2. Run **Actions → Promote → main**, merge, and tag the release (`git tag -a vX.Y.Z`, semantic versioning).

### Upgrade notes

- **Split PWA manifests (#349):** Storefront home-screen icons installed before this fix carry the manager manifest `id` (`/manage`) and will keep opening `/manage`; remove the old icon and re-add the storefront from the browser. Existing manager installs keep `id: "/manage"` and update in place.

## Error monitoring setup (Sentry, #109)

Error monitoring is wired in code (`src/instrumentation.ts`, `src/instrumentation-client.ts`, error boundaries, `defineAction`, `next.config.ts`) and remains completely inactive until `NEXT_PUBLIC_SENTRY_DSN` is set.

1. **Create the Sentry project (free Developer tier):**
   - Sign in to Sentry, select the **EU** data residency region if desired (`ingest.de.sentry.io`), and create a **Next.js** project (e.g. `foodbiz-pwa`).
   - Copy the **Client Key (DSN)** from **Project Settings → Client Keys (DSN)** (`https://<key>@<org>.ingest.de.sentry.io/<project-id>`).
2. **Configure Vercel environment variables (Project Settings → Environment Variables):**
   - Add `NEXT_PUBLIC_SENTRY_DSN` (type **Config**, **Build & Runtime**) on **Preview** (staging + previews) and **Production** (once production exists). Remember `NEXT_PUBLIC_SENTRY_DSN` must be available at **build time** so `next.config.ts` derives the exact ingest origin in `Content-Security-Policy` and initializes browser monitoring.
   - Optionally set `SENTRY_ENVIRONMENT=preview` on Preview (all branches) and `SENTRY_ENVIRONMENT=staging` on the `staging` branch override (otherwise both inherit `APP_ENV=staging`).
   - For readable stack traces via hidden source maps, create a Sentry **Organization Auth Token** (**Settings → Auth Tokens**, `project:releases` + `org:read` or `org:ci`) and add on Vercel (**Build** environment, `SENTRY_AUTH_TOKEN` as **Secret**, never `NEXT_PUBLIC_*`):
     - `SENTRY_AUTH_TOKEN`
     - `SENTRY_ORG`
     - `SENTRY_PROJECT`
   - If source maps are also uploaded from GitHub Actions builds in the future, add `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and `SENTRY_PROJECT` under **GitHub Repository Settings → Secrets and variables → Actions** (keeping `SENTRY_AUTH_TOKEN` as a Secret).
3. **Verify after redeploy:** trigger an intentional test error in staging and confirm the event appears in Sentry with `release` (`VERCEL_GIT_COMMIT_SHA`), `environment` (`staging`/`preview`/`production`), parameterized route (`/[locale]/...` or `/manage/...`), symbolicated frames, and zero PII/cookies/headers/request bodies.
