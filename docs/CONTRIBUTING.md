# Contributing to FoodBiz PWA

Code standards live in [`AGENTS.md`](../AGENTS.md#rules) and [`.agents/rules/`](../.agents/rules/); they apply to humans and agents alike. Local setup: [`README.md`](../README.md#quick-start).

### Agent tooling

Primary agents are GitHub Copilot and Claude Code (VS Code). Each asset has one canonical file; edit it there, never in a tool-specific copy.

| Canonical source                                      | GitHub Copilot                         | Claude Code                                            |
| ----------------------------------------------------- | -------------------------------------- | ------------------------------------------------------ |
| `AGENTS.md`                                           | `chat.useAgentsMdFile`                 | `CLAUDE.md` → `@AGENTS.md`                             |
| `.agents/rules/*.instructions.md` (scoped by `paths`) | `.claude/rules/` symlinks              | `.claude/rules/` symlinks                              |
| `.agents/skills/`                                     | native (`.claude/skills` disabled)     | `.claude/skills` symlink                               |
| `.claude/agents/` (subagents)                         | native                                 | native                                                 |
| `.claude/hooks/` via `.claude/settings.json`          | `chat.useClaudeHooks`                  | native                                                 |
| `.mcp.json` (MCP servers)                             | `chat.mcp.workspaceRootConfig.enabled` | native (Antigravity: `node scripts/setup-agy-mcp.mjs`) |
| Command auto-approval                                 | `chat.tools.terminal.autoApprove`      | `.claude/settings.json`                                |

Command auto-approval lists are the only intentional duplicate between Copilot and Claude Code (different schemas); Stitch routes through the shared local stdio bridge (`scripts/stitch-mcp-bridge.mjs`, 180s timeout) via `.mcp.json` for Copilot and Claude Code, and via `~/.gemini/config/mcp_config.json` (`node scripts/setup-agy-mcp.mjs`) for Antigravity. The `graphify` skill sets `disable-model-invocation: true`; re-apply it after `graphify install` updates the skill.

## Branches

| Branch    | Purpose                                                     |
| --------- | ----------------------------------------------------------- |
| `develop` | Integration branch; all work PRs target it. Not deployed.   |
| `staging` | Pre-production (promoted from `develop`); not deployed yet. |
| `main`    | Production (promoted from `staging`); not deployed yet.     |

```mermaid
flowchart LR
  F["feature/ bug/ utils/"] -->|"PR"| D["develop"]
  D -->|"promotion PR"| S["staging"]
  S -->|"promotion PR"| M["main"]
```

Never commit or push directly to `develop`, `staging` or `main`. Branch off `develop`:

| Prefix     | Use                                     | Example                          |
| ---------- | --------------------------------------- | -------------------------------- |
| `feature/` | Story issue                             | `feature/42-order-status-filter` |
| `bug/`     | Bug issue                               | `bug/38-kpi-profit`              |
| `utils/`   | Tooling, docs, config, dependencies, CI | `utils/agentic-setup`            |

## Workflow

1. Pick or create an issue (create only via the `issue-logger` skill).
2. Branch off `develop` (see [Branches](#branches)) and commit small working slices.
3. Pass the [validation gate](#validation-gate) locally, then push once.
4. Open a PR against `develop`; the [PR template](../.github/pull_request_template.md) is the checklist. Bug fixes (`fix(...)` / `bug/`) always carry the `bug` label.
5. When checks pass, merge your own PR into `develop`. Promotion to `staging`/`main` is the owner's: [`DEPLOYMENT.md#releasing`](DEPLOYMENT.md#releasing).

Agents follow the [`ship`](../.agents/skills/ship/SKILL.md) skill for picking work, slicing PRs and stacks, review and merge.

## Commits and PR titles

Format: `<type>(<scope>): <description> (#<issue>)`, e.g. `feat(orders): add order status filter (#42)`. PR titles use the same format (checked by CI).

- Types: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `ci`, `build`, `perf`, `style`
- Scopes: an issue `area:` (`dashboard`, `orders`, `products`, `expenses`, `analytics`, `storefront`, `auth`, `settings`, `customers`, `design-system`, `infra`) or `pwa`, `supabase`, `config`

## Validation gate

One command runs everything your change needs, cheapest first, and stops at the first failure:

```bash
npm run gate         # tiers chosen from the diff vs origin/develop (scripts/ci-scope.mjs)
npm run gate:quick   # format:check, lint, typecheck, unit tests (while iterating)
npm run gate:full    # every tier, whatever changed
```

| Tier          | Runs                                                                                                                                                                                                               | When                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `check`       | `secret-scan`, `format:check`, `lint`, `typecheck`, `db:types:check`, `test:coverage`, `npm audit`, `test:tooling`; each only when relevant                                                                        | Always. Markdown/docs-only changes run `secret-scan` and `format:check` alone                                   |
| `integration` | One local Supabase, then `db:test` (pgTAP) and `test:live`, `build:local` (production build against that stack), `test:lighthouse` (mobile storefront budgets), `test:e2e:supabase` (anonymous storefront journey) | `supabase/`, repositories, Supabase clients, database types, `src/`, `public/`, `package*.json`, Next/TS config |
| `e2e`         | `npm run test:e2e` (mock-mode Chromium journeys + light/dark WCAG AA)                                                                                                                                              | `src/`, `public/`, `package*.json`, Next/TS config, `e2e/`, `playwright.config.ts`                              |

The path rules live in one place, `RULES` in [`scripts/ci-scope.mjs`](../scripts/ci-scope.mjs), and CI calls the same script, so the gate and CI agree on the tiers and run the same commands in the same order (the gate stops at the first failure; CI reports every failure of a tier). `integration` needs a running local Supabase; if it is down the gate prints the start commands and fails. The production build needs the seeded local stack (the storefront prerenders its catalog at build time), so use `npm run build:local`, not `npm run build`. A green gate is what CI will confirm: never push just to find out. Fix failures locally, push once.

`secret-scan` (also the first pre-commit step) scans only added lines for high-signal secret patterns and never prints a match in full. Placeholders (`xxx`, `example`, `demo`, `test`, `ci-placeholder-*`, `$VAR`) are allowed; mark a deliberate false positive with a `secret-scan: ignore` comment on that line.

## CI tiers and cost

The budget below assumes a private repository on GitHub's free plan (it is public at the time of writing; the owner intends to make it private again): **2,000 Linux minutes a month, each job billed rounded up to the whole minute**. CI is therefore a few fat jobs instead of many thin ones, and the expensive tiers run only when the diff and the PR's place in its stack need them. Workflow: [`ci.yml`](../.github/workflows/ci.yml).

```text
check (always; decides the scope) --> integration (if needed) --+
                                  \-> e2e (if needed) ----------+--> Quality Gate - Summary (the required check)
```

| Change                                             | Tiers that run                                       | About (billed min) |
| -------------------------------------------------- | ---------------------------------------------------- | ------------------ |
| Docs / markdown only                               | check (format + secret scan) + summary               | 2                  |
| `scripts/`, other workflows, `.husky/`, hooks      | check (incl. tooling tests, no unit tests) + summary | 4                  |
| `scripts/lighthouse-budget.*`                      | check + integration (build + budgets) + summary      | 5                  |
| `e2e/` specs only                                  | check + e2e + summary                                | 9                  |
| `supabase/` migrations or seed only                | check + integration (no build) + summary             | 9                  |
| `src/`, `public/`, `package*.json`, Next/TS config | check + integration + e2e + summary                  | 14                 |
| `ci.yml` or `scripts/ci-scope.mjs`                 | every tier                                           | 14                 |
| Middle PR of a stack, whatever it changes          | check + summary                                      | 2 to 5             |
| Push to `develop` after a clean merge              | format check + summary                               | 2                  |

Estimates assume warm npm and browser caches. `check` runs the unit tests only when `src/`, package files or Vitest/TS config changed. A failing `check` skips `integration` and `e2e`, so a broken push costs about 4 minutes, not 14.

**Stacks.** A PR whose base is `develop`, `staging` or `main` runs every tier its diff needs. A PR whose base is another feature branch runs `check` alone, except the top PR of a stack (no other remote branch contains its head), which is judged against `develop` so the whole stack's diff gets the expensive tiers once. When the bottom PR merges and GitHub retargets the next one to `develop`, the `edited` event re-runs CI with the expensive tiers: the head SHA does not change, but the new run posts a fresh `Quality Gate - Summary` on it. An atomic `gh stack merge` needs every PR's required check green, and the top PR already carried the expensive tiers for the full stack diff. Add `workflow_dispatch` runs (`gh workflow run ci.yml --ref <branch>`) when you want every tier on a branch regardless.

**After merging.** CI also runs on the push to `develop`. If the merge commit's tree equals its PR head's tree (develop did not move since the PR's last rebase) nothing needs re-proving and the run is a format check. Otherwise (develop moved, squash or rebase merge) it judges the merge diff with the same scope rules, which catches semantic conflicts between PRs merged back to back.

**The required check** is `Quality Gate - Summary`. It always runs and fails when any tier failed, was cancelled, or was required by the scope but did not run. Tiers the scope did not ask for count as passed.

**Rough monthly budget.** Assumptions: about 10 merged PRs a week (3 single `src` PRs, one 4-PR `src` stack with one restack, one database PR, 2 scripts/workflow PRs, 3 docs PRs, 2 Dependabot PRs), 1.5 CI runs per PR on average, and one extra run for about half of the PRs from a title or body edit. That is about 1,300 billed minutes a month, against about 2,600 for the previous design (8 jobs per run each doing `npm ci`, no path filters, a separate title job, no stack awareness, a full re-run on every merge). Both are estimates; real usage is under Settings, Billing, Actions.

To spend fewer minutes: run `npm run gate` before the first push, push each PR once, set the PR title and body in the same `gh pr create` or `gh pr edit` call (every title or body edit re-runs CI), and restack only when a lower PR changed.

### Local Supabase stack

The devcontainer enables `docker-in-docker` and installs the Supabase CLI (`supabase/config.toml` sets ports `54321` for the API and `54323` for Studio):

```bash
npm run db:start   # start local Supabase stack
npm run db:reset   # reset DB, reapply supabase/migrations/, and apply supabase/seed.sql
npm run db:stop    # stop local Supabase containers
npm run db:status  # print local connection URLs and keys
```

To test Google OAuth sign-in locally, copy `supabase/.env.example` to `supabase/.env` (git-ignored) and configure your Google Client ID and Secret.

#### Live repository contract tests

To exercise the live security boundary and concurrency guarantees against local Supabase:

```bash
npm run db:start
npm run test:live
```

`test:live` reads the running stack's URL and keys from `supabase status -o env`, so it no
longer depends on the gate to populate `SUPABASE_TEST_*`. If you export any live-test variable,
you must export all three: `SUPABASE_TEST_URL`, `SUPABASE_TEST_SERVICE_ROLE_KEY`, and
`SUPABASE_TEST_ANON_KEY`. The command never combines partial explicit values with local stack
values.

These contracts are destructive. A non-loopback `SUPABASE_TEST_URL` is refused unless you also
set `SUPABASE_TEST_ALLOW_REMOTE=1`; set that only for an intentionally dedicated remote test
project.

What this suite proves (`src/lib/repositories/tests/supabase-live.contract.test.ts`):

- **Real RLS security boundaries:** anonymous callers cannot list orders/guests/expenses or read private `business_settings` columns (`publicOnly: true` enforcement), while storefront order placement works for visible products and is rejected for hidden products or non-storefront channels.
- **Tenant isolation & CRUD:** authenticated business members have full CRUD on their tenant's resources, cannot view or modify other tenants' rows (cross-tenant denial), and cannot cancel orders from other businesses.
- **True transactional concurrency (H9):** parallel anonymous checkouts for the last unit of stock via `Promise.all` result in exactly one successful placement and one `STOCK_ERROR` rejection, with 0 final stock and no overselling. Order numbers are strictly unique and sequential under concurrent load.
- **Server-side order state:** members cannot write `orders`/`order_items` directly (money and integrity fields); `transition`, `recordPayment`, `markUnpaid`, `recordRefund`, `cancel` and `replaceItems` go through database functions. The suite runs every lifecycle pair against the domain transition table, the stale-status `ORDER_STATE_CONFLICT`, and item replacement (prices from the catalog, total recomputed, stock by delta).
- **Owner-only actions:** a manager and a staff member are refused (`FORBIDDEN`) payment settings, the slug and hard deletes; an owner succeeds; nobody can delete `business_settings`.
- **Tenant-safe references:** composite foreign keys refuse cross-tenant references.

#### Supabase-backed storefront journey

`npm run test:e2e:supabase` runs one anonymous checkout journey (home, add product, checkout, confirmation, tracking) in Chromium against the running local stack with `DATA_SOURCE=supabase`. It reads the stack's URL and keys from `supabase status`, starts its own `next dev` on port 3200, and is not part of `npm run test:e2e`. CI runs it in the `integration` job.

### Browser and accessibility checks

Install Chromium once with `npx playwright install --with-deps chromium`, then `npm run test:e2e` (or `test:e2e:ui`). Playwright starts its own mock-mode dev server at `http://127.0.0.1:3100` (stop other Next.js dev servers first); it never calls Supabase and mock auth is forbidden in production.

After `npm run build:local`, run `npm run test:lighthouse` to start the production build on a dedicated local port (`3107`, or `LIGHTHOUSE_PORT`) and audit the mobile storefront at `/en`. Lighthouse reuses Playwright's installed Chromium and fails below **Performance 90**, **Accessibility 95**, or **SEO 95**. Set the same `LIGHTHOUSE_PORT` on both commands when overriding the default. It reads the running local Supabase stack by default; a separately mock-built app can opt into `LIGHTHOUSE_MODE=mock`.

#### Projects and tags

| Project   | Viewport / device                | Runs                                                                 |
| --------- | -------------------------------- | -------------------------------------------------------------------- |
| `mobile`  | 390x844, Pixel 7 (touch, mobile) | the whole suite except tests tagged `@desktop-only`                  |
| `desktop` | 1280x800, Desktop Chrome         | only tests tagged `@desktop` (also run on mobile) or `@desktop-only` |

Mobile is the default; tag a test only where the layout really differs on a wide screen (sidebar vs bottom nav, action bar fixed vs static, centred storefront column, wide axe pass): `test("...", { tag: "@desktop" }, async ({ page, isMobile }) => ...)`. Use `@desktop-only` when the test cannot hold on a phone. A test that deliberately checks another width (360 px) keeps its own `test.use({ viewport })` or `setViewportSize`; do not set viewports for the two standard sizes.

```bash
npx playwright test --project=mobile            # phone suite
npx playwright test --project=desktop           # wide-screen subset
npx playwright test e2e/checkout.spec.ts --project=mobile
npm run test:e2e:iphone -- e2e/checkout.spec.ts  # opt-in Safari check (WebKit as an iPhone)
npx playwright test -g "action bars" --project=desktop
```

`npm run test:e2e:iphone` runs the phone suite in WebKit with the iPhone 15 profile instead of the two default projects. It is opt-in: neither `npm run gate` nor CI runs it. Use it when a UI change depends on Safari behaviour (sticky positioning, `:has()`, native date and select inputs, backdrop blur). Linux WebKit approximates iOS Safari but is not iOS: it has no safe-area insets, no iOS keyboard and no home-screen mode, so still check those on a device. The devcontainer image installs WebKit and its system libraries.

#### Fixtures, state and waiting

- Import `test`, `expect` and `signIn` from `e2e/fixtures.ts`, never from `@playwright/test` (types only). The auto fixture resets the mock data before every test with `POST /api/test/reset`, so tests start from the seed data and do not depend on order. `signIn(page)` signs in as the demo manager and retries the click until the redirect, since the first click can land before hydration on a cold dev server.
- The hook (`src/app/api/test/reset/route.ts`, guard in `src/lib/test-hooks.ts`) answers only with `E2E_TEST_HOOKS=1` (set by the `webServer` env in `playwright.config.ts` and nowhere else), `DATA_SOURCE=mock`, and neither `NODE_ENV` nor `APP_ENV` equal to `production`; otherwise it is a plain 404. Mock data is already refused in production by `src/config/env.ts`, so the guard is a second lock. Never set `E2E_TEST_HOOKS` in `.env*` or on a deployment.
- One worker, no `fullyParallel`: all tests share one dev server and one in-memory mock state, and the reset is global, so a second worker would wipe the first one's data mid-test. Parallelism needs per-test data (or one server per worker) first; until then, keep `workers: 1`.
- No fixed sleeps (`waitForTimeout`): wait on web-first assertions, `expect.poll` or `toPass`.
- In CI a failed test is retried once (`retries: 1`) and keeps its trace; a test that passes on retry is flaky: the job summary lists it and the report is uploaded. Fix it; never skip it.
- A cold dev server compiles each route on first request, so a spec run on its own can time out where the full suite (which warms routes in file order) does not. Re-run it once before treating it as a regression.

Browser axe checks cover the storefront (EN/FR), manager sign-in, dashboard, products, orders, expenses and customers in light and dark. WCAG 2/2.1/2.2 A/AA violations, including contrast, fail the run; component axe tests in Vitest skip only the contrast rule (JSDOM cannot compute it). Automated checks supplement, but do not replace, keyboard and screen-reader testing. CI uploads `playwright-results` (report, screenshots, traces; seven days) on failure or when a test was flaky; locally use `npx playwright show-report`.

### Coverage policy

- **Production floors** (global, `vitest.config.mts`): statements 87, branches 80, functions 87, lines 89. `test:coverage` fails below them. Raise them by hand when coverage grows durably; never lower them, add coverage excludes or skip tests to pass. If a change cannot meet the floors, stop and ask.
- **Per-layer targets** (not enforced; mention gaps in the PR): Domain 85%, Features 80%, Config 80%, Lib 75%, Components 70%, App 70%.
- **Tooling** (`scripts/`, `.agents/skills/*/scripts/`, `.claude/hooks/`) must have tests; changes update them. Coverage target 60%, informative only.
