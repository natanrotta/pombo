# E2E Test Patterns — Pingo (`apps/web/e2e/`)

Authoritative source for Playwright end-to-end tests in this project. Specialists, agents and hooks defer to this file. Edits here ripple to `.claude/skills/test-e2e/SKILL.md`, `.claude/agents/{code-auditor,e2e-test-writer}.md` and `.claude/hooks/post-edit-e2e.sh`. If this file and `apps/web/e2e` diverge, the code is the fact: fix this file.

> Companion docs: `frontend.md` (component/hook conventions), `BASELINE.md` (the non-negotiables), `code-review-checklist.md` (anti-pattern codes — including the **E-** family below).

---

## Stack snapshot

| Layer | Tool | Where |
|---|---|---|
| Runner | `@playwright/test` 1.61+ | `apps/web/playwright.config.ts` |
| App under test | React 19 + Chakra UI v3 + React Router v6 + TanStack Query v5 | `apps/web/src/` |
| Web dev server | Vite on `:4000` (proxies `/api` → `:4444`) | `apps/web/vite.config.ts` |
| API | Express + Prisma on `:4444` (real backend, no mocks) | `apps/api/src/main.ts` |
| Database | Postgres seeded with the demo user (`demo@example.com` / `Demo1234!` — `e2e/fixtures/constants.ts` mirrors it). The seed is idempotent | `apps/api/prisma/seed.ts` |
| Auth | Session JWT in the httpOnly `pingo_at` cookie + `pingo_csrf` double-submit, seeded through the **API** (`apiClient.getSession()`) then persisted via `storageState` | `apps/web/e2e/global.setup.ts` |
| API client (test) | `fetch`-based, authenticated as the seed user | `apps/web/e2e/fixtures/api-client.ts` |
| Reports | HTML reporter, trace `on-first-retry`, screenshot `only-on-failure`, all under `apps/web/.playwright/` (gitignored) | `playwright.config.ts` |
| Retries | 2 (`E2E_RETRIES=0` while writing a spec, so a flake shows at once) | `playwright.config.ts` |
| CI | the `e2e-web` job runs `yarn test:e2e` on every PR and uploads the HTML report | `.github/workflows/ci.yml` |
| i18n | `pt-BR` (default), `en`, `es` — assertions match both pt-BR **and** en | `apps/web/src/shared/i18n/locales/` |

**Single worker by design** — `playwright.config.ts` sets `workers: 1` and `fullyParallel: false`. Tests share `e2e/.auth/user.json` storage state and the same backend account. Do not flip this on a per-module basis — design tests assuming a serial execution model.

---

## Setup prerequisites (read before running anything)

The E2E suite is **fire-and-forget**: a single command brings up an
ephemeral stack (Postgres + Redis + API), runs the tests, and tears it all
down at the end. The dev stack (`yarn dev`) is never touched — you can
keep developing on `:4000`/`:4444` while the E2E suite runs in parallel on
`:3001`/`:3334`.

```
                    Dev (yarn dev)          E2E (yarn test:e2e)
Postgres            :5432                   :5433  (tmpfs / RAM, destroyed at end)
Redis               :6379                   :6380  (destroyed at end)
API                 :4444                   :3334  (spawned per run)
Web                 :4000                   :3001  (Vite proxies /api → :3334)
```

### One command for the full cycle

From `apps/web/`:

```bash
yarn test:e2e
```

Internally:
1. `docker compose -f docker-compose.e2e.yml down -v` — guarantee a virgin DB.
2. `docker compose up -d --wait` — fresh Postgres (tmpfs) + Redis.
3. `prisma migrate deploy` — apply all migrations.
4. `prisma/seed.ts` — populate the seed user (+ any demo data you add).
5. Spawn API on `:3334` (env merged from `apps/api/.env` (optional) + `apps/api/.env.e2e`, or the committed `.env.e2e.example`).
6. Run `npx playwright test --project=chromium`. Playwright's `webServer`
   brings up Vite on `:3001` with `VITE_API_PROXY_TARGET=http://localhost:3334`.
7. Stop API. `docker compose down -v`. Exit with Playwright's status code.

### Iteration mode (skip the teardown)

When you're iterating on a single spec, paying ~30s for seed every run is
brutal. Use `:keep` variants:

```bash
yarn test:e2e:keep        # full cycle, then leave Docker + API up
yarn test:e2e:ui          # Playwright UI mode; implies :keep
yarn test:e2e:headed      # headed mode; implies :keep
```

Warm runs after `:keep` reuse the existing DB; the orchestrator detects the
seed user via a `psql` probe and skips re-seeding. Manual teardown:

```bash
yarn test:e2e:down        # docker compose down -v
```

### Where the env lives

- **`docker-compose.e2e.yml`** (repo root) — Postgres on `:5433` (tmpfs) + Redis on `:6380`.
- **`apps/api/.env.e2e.example`** — committed, test-only overrides on top of `apps/api/.env` (DB URL, port, origin, JWT secret, `WHATSAPP_ENABLED=false`). A local, gitignored `apps/api/.env.e2e` wins when present; CI and fresh worktrees use the example. Inherits any third-party keys from the dev `.env` so you don't duplicate secrets.
- **The passwordless dev quick login is off in this stack, on both sides.** The runner forces `DEV_QUICK_LOGIN_ENABLED=false` in the API, so `/api/dev/*` is never mounted, and `playwright.config.ts` starts Vite with `VITE_DEV_QUICK_LOGIN=false`, so the sign-in page is the same as in production. Never turn it on to sign a spec in: use the storage state (§ Fixtures).
- The runner always forces `WHATSAPP_ENABLED=false` (the suite never opens real WhatsApp sessions, so `connect` answers `WA_GATEWAY_DISABLED`) and `RESEND_API_KEY=` (e-mail goes to the console provider), and defaults `RATE_LIMIT_AUTH_MAX` to 100 (the auth specs exceed the limiter's default of 10).
- **`apps/web/scripts/e2e-run.ts`** — orchestrator. Reads both env files, merges, spawns API, runs Playwright, tears down.

### Reliability notes

- `prisma/seed.ts` schema drift breaks the cycle at step 4 — fix the seed
  to match the current schema.
- The api-client session cache (`e2e/.auth/api-session.json`) is a credential:
  keep `apps/web/e2e/.auth/` gitignored. Its path is relative to the working
  directory, so run Playwright from `apps/web` (the runner does). The cache
  probes `/auth/me` on load — if the cached JWT references a `userId` that no
  longer exists, the cache is invalidated and a fresh sign-in runs. So
  a stale cache from a previous DB can't break the next run.
- Ports and container names are fixed, not per worktree: two worktrees cannot
  run the suite at the same time, because the second one kills the first
  one's API, Vite and containers.
- If the suite crashes mid-run leaving containers orphaned, the next
  `yarn test:e2e` always starts with `docker compose down -v`, so it
  self-heals.

---

## File layout

```
apps/web/
  playwright.config.ts                    # canonical config — do not duplicate per-project flags
  e2e/
    .auth/                                # gitignored; user.json is written by global.setup and consumed by the `chromium` project
    global.setup.ts                       # runs preflight, logs in once, stores auth state
    fixtures/
      auth.fixture.ts                     # base `test` re-export (extensible; do not duplicate `test`/`expect`)
      preflight.ts                        # fail-fast env check (web up? API up? seed account?)
      api-client.ts                       # authenticated fetch client + per-module domain helpers
      test-data.ts                        # `createUniqueXxx()` factories, `uniqueName()` helper
      constants.ts                        # cookie names + the seed user's credentials
      visual.ts                           # `waitForSettledUi()` — shared by the visual specs
      screenshot.css                      # hides the devtools button in the visual specs
    pages/                                # Page Objects — one class per routable page (or the shell)
      <module>/<Name>.page.ts             # e.g. devices/DevicesList.page.ts, settings/ProfilePage.page.ts
    tests/
      <module>/                           # one folder per module (mirrors apps/web/src/modules/) + shell/
        <flow>.spec.ts                    # one flow per file — see "Naming"
      design-system/                      # visual specs (gallery + app screens)
      __screenshots__/                    # versioned baselines, `<name>-<platform>.png`
```

**Reference today:** one Page Object per screen under `e2e/pages/{auth,shell,devices,conversations,templates,messaging,account,settings,instagram}/`, and specs under `e2e/tests/{auth,shell,devices,conversations,templates,messaging,account,settings,instagram}/` plus the older flat `auth.spec.ts` (UI sign-in). `devices/` is the canonical reference (API-seeded data, best-effort cleanup, a negative path per flow). The index route redirects to `/devices` (there is no `/dashboard`).

**Hard rules:**
- Never create a parallel `e2e/__tests__/`, `apps/web/__e2e__/`, or `cypress/` folder.
- Never co-locate `*.spec.ts` E2E specs inside `apps/web/src/` — those are reserved for Vitest unit tests (`patterns/frontend.md` § Tests).
- Specs run against the real backend by default. A `page.route(...)` mock is allowed only for a state the e2e backend cannot produce — a connected WhatsApp device (the runner forces `WHATSAPP_ENABLED=false`), anything of an official or Instagram device (there is no Meta app), a valid e-mail PIN (stored hashed), a 429 or an outage, a call that would harm the shared account or only sends an e-mail (sign-out, password reset), proof that a client-side check sent nothing, or the fixed data of a visual spec — and the spec says why in a comment. Everything else goes through `api-client.ts`.

---

## Playwright config (reference)

The config defines two projects and one web server. The e2e-test-writer agent must understand which project a new spec belongs to before placing the file.

| Project | testDir | Auth | When to use |
|---|---|---|---|
| `setup` | `./e2e` (matches `global.setup.ts`) | n/a — writes auth | Implicit dependency of `chromium`. Never targeted directly. |
| `chromium` | `./e2e/tests` | `e2e/.auth/user.json` | Default project. Real backend. **All module specs go here.** |

The single `webServer` entry spawns a **dedicated E2E Vite on `:3001`** (`VITE_PORT=3001 VITE_API_PROXY_TARGET=http://localhost:3334 VITE_DEV_QUICK_LOGIN=false yarn dev`, with `reuseExistingServer: false` — `scripts/e2e-run.ts` sweeps the port first). It is fully isolated from the dev pair on `:4000/:4444`, including the dep-optimizer cache: `vite.config.ts` gives the E2E instance its own `cacheDir` (`node_modules/.vite-e2e`) so its optimizer runs never rewrite the dev server's `node_modules/.vite/deps`. Never point a webServer at `:4000`. If you ever need an isolated project for a mock-based flow, add a project + webServer block but justify it in the PR.

---

## The 5 selector rules (Playwright + Chakra)

1. **`getByRole(...)` first.** Use the ARIA role + accessible name. Chakra exposes the right roles for all interactive primitives.
2. **`getByLabel(...)` for form fields.** The `Field` snippet (Chakra v3) links its label to the input. It also matches a bare `aria-label`, such as the read-only token field of `ApiTokenRevealModal`. Anchor the regex when another control contains the same word: `/^(senha|password)$/i`, because "Mostrar senha" also matches. The label text in the regex must match pt-BR **and** en (see "Bilingual assertions").
3. **`getByText(...)` for static content / empty states / toasts.** Prefer over text-on-element + locator chains.
4. **`getByPlaceholder(...)` only when the input has no label** (search bars, inline filters).
5. **`getByTestId(...)` as last resort.** If you reach for this, first try: parent role + `.filter({ hasText: ... })`, or `getByRole(role).getByText(name)`. The test-id attribute in this app is **`data-cy`** (`testIdAttribute: "data-cy"` in `playwright.config.ts`) — never `data-testid`. Shared primitives already carry one where no semantic selector is unique (`app-modal`, `app-modal-primary`, `app-modal-cancel`, `confirm-dialog`, `confirm-dialog-confirm`, `confirm-dialog-cancel`, `entity-card`, `page-header-primary-action`, `filter-bar-search`, `save-button`, `empty-state-action`, `toast`, `language-option-<code>`, `user-menu-trigger`, `user-menu-sign-out`); the screens add `devices-add`, `sandbox-queue`, `sandbox-queue-item`, `api-token`, `review-message`, `chat-message` and `google-signin`, and the gallery `styleguide-<section>`. `post-edit-e2e.sh` warns (`E-M4`) on any id outside this list: a new one joins both. `entity-card` and `toast` repeat once per rendered item — scope them (`getByTestId("entity-card").filter({ hasText: name })`) before acting. Add a new id to the source component only when no semantic option exists and document the reason in the POM.

**Forbidden:**
- CSS class selectors (`.chakra-button`, `.css-xyz`, `[class*="..."]`) → `E-C1` / `F-H17`.
- XPath.
- `nth(0)` / `first()` / `last()` to "fix" ambiguity — fix the locator instead (`.filter({ has: ... })`) → `E-H2`.
- Auto-generated ids (React's `useId` / Chakra's, such as `#dialog:…:content`).

**Chakra-specific cheat sheet:**
| Element | Locator |
|---|---|
| Button | `getByRole("button", { name: /salvar\|save/i })` |
| Input / Textarea via `Field` | `getByRole("textbox", { name: /nome\|name/i })` or `getByLabel(/nome\|name/i)` |
| Select | `getByRole("combobox", { name: /.../ })` |
| Modal | `getByRole("dialog")` |
| Confirm/Alert dialog | `getByRole("alertdialog")` |
| Tab | `getByRole("tab", { name: /.../ })` |
| Toast / success message | `getByTestId("toast").filter({ hasText: /criado\|created/i })` (Chakra toasts have inconsistent roles) |
| Menu item | `getByRole("menuitem", { name: /.../ })` |
| Heading (page title) | `getByRole("heading", { name: /dispositivos\|devices/i, level: 1 })` |
| Main menu (sidebar or bottom bar) | `getByRole("navigation", { name: /navegação principal\|main navigation/i }).filter({ visible: true })` |
| Card row in a list | `page.getByTestId("entity-card").filter({ hasText: name })` |

---

## Page Object Model — Pingo style

POMs are **stateless**: they only expose locators + action methods. No remembered counts, no internal state. The spec orchestrates the flow.

### Skeleton

```ts
// e2e/pages/<module>/<Module>List.page.ts
import { type Page, type Locator, expect } from "@playwright/test";

export class <Module>ListPage {
  readonly page: Page;
  readonly pageTitle: Locator;
  readonly searchInput: Locator;
  readonly emptyState: Locator;
  readonly noResultsState: Locator;
  readonly itemCards: Locator;

  readonly modal: Locator;
  readonly modalSubmitButton: Locator;
  readonly modalCancelButton: Locator;
  readonly confirmDialog: Locator;
  readonly confirmDeleteButton: Locator;
  readonly confirmCancelButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.pageTitle = page.getByRole("heading", { name: /<pt>|<en>/i, level: 1 });
    this.searchInput = page.getByTestId("filter-bar-search");
    this.emptyState = page.getByText(/nenhum item|no items found/i);
    this.noResultsState = page.getByText(/nenhum resultado|no results/i);
    this.itemCards = page.getByTestId("entity-card");

    this.modal = page.getByTestId("app-modal");
    this.modalSubmitButton = this.modal.getByRole("button", { name: /criar|create/i });
    this.modalCancelButton = this.modal.getByRole("button", { name: /cancelar|cancel/i });
    this.confirmDialog = page.getByRole("alertdialog");
    this.confirmDeleteButton = this.confirmDialog.getByRole("button", { name: /excluir|delete/i });
    this.confirmCancelButton = this.confirmDialog.getByRole("button", { name: /cancelar|cancel/i });
  }

  async goto() { await this.page.goto("/<route>"); }                        // do not call waitForLoadState here — see below
  async search(term: string) { /* fill + 500ms debounce wait */ }
  async clickAdd() { /* opens modal */ }
  async fill<X>Form(data: ...) { /* atomic field fills */ }
  async submit<X>Form() { /* clicks submit */ }
  async create<X>(data: ...) { /* convenience: clickAdd → fill → submit → assert modal closed */ }
  async clearSearch() { /* empties the field + debounce wait */ }
  async deleteFromList(name: string) { /* card menu → delete (opens the confirm dialog) */ }
  async confirmDelete() { /* confirms in the dialog */ }
  async expect<X>Visible(name: string) { /* expect getByText().first().toBeVisible() */ }
  async expect<X>NotVisible(name: string) { /* expect not.toBeVisible() */ }
}
```

**Don'ts:**
- No `doFullCrud()` god-methods — keep methods atomic. → `E-H3`
- No `async login()` inside a list POM — that's `global.setup.ts`'s job.
- No raw selector strings stored as fields (`'.chakra-modal'`) — always `Locator` instances built with semantic queries. → `E-C1`
- No imports from `apps/web/src/**` **except** for type-only imports of domain entities in a `fixtures/*.mocks.ts` (none exists today). → `E-H6`

**Not a violation:** `itemCards.filter({ hasText: name }).first()`. The filter already picks the item; `.first()` only satisfies strict mode (`DevicesList.page.ts`). `E-H2` is about an index that stands in for a missing filter.

### Shared chrome

The shell around every signed-in page (menu, user menu, sidebar toggle, 404) has one Page Object, `e2e/pages/shell/AppShell.page.ts`. A widget reused by several pages may get its own under `e2e/pages/components/` (none today), composed by the page POMs as a field.

---

## Fixtures

### Authentication — already wired

There is **one** auth path: `global.setup.ts` runs the preflight, calls `apiClient.getSession()` (API sign-in as `demo@example.com`), seeds the `pingo_at` + `pingo_csrf` cookies and the language key, and writes `e2e/.auth/user.json`. The `chromium` project consumes that file via `storageState`. It goes through the API on purpose — the UI sign-in races the cookie write against navigation and produced flaky signed-out specs. Every spec inherits an authenticated page — **do not** re-login in `beforeEach`. → `E-C2`

If a whole `describe` needs an **unauthenticated** page (sign-in flows, public routes), open it signed out, with the locale pinned (a fresh context has no stored language):

```ts
test.use({ storageState: { cookies: [], origins: [] }, locale: "pt-BR" });
```

For one test, use a fresh context:

```ts
test("public route does not require auth", async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  // ...
  await ctx.close();
});
```

### Test data — `fixtures/test-data.ts`

- `uniqueName(prefix)` — the prefix plus a timestamp and a suffix, for any unique label.
- `createUnique<Entity>()` — returns a full object with a unique name/email and a stable shape (`createUniqueDevice()` today); `createMockDevice()` and `createMockOfficialDevice()` build the device of a mocked answer, and `createMockChat()`, `createMockMessage()`, `createMockMessagesPage()` and `createMockTemplate()` the rest of it.
- `TEST_<ENTITY>` — frozen reference data when uniqueness doesn't matter (none today — prefer unique).

Add new factories here when a new module ships; never inline test data in the spec when more than one test needs it. → `E-M1`

### API client — `fixtures/api-client.ts`

Authenticated REST client over `fetch`. Signs in once with the seed user (`demo@example.com`), caches the session for the suite, sends both halves of the CSRF check on unsafe calls, and exposes `apiClient.{get,post,put,patch,delete}` plus per-module helpers (`deviceApi`, `apiTokenApi`, `messageApi`), plus `publicApi` for a call made with a `pgo_` token, as an agent does. Add a new helper block when a module ships its first spec that needs API-side setup.

**Use it when:**
- A spec needs an existing entity to assert against (search results, list with ≥N items, edit/delete tests) and creating one through the UI would just slow the suite down.
- `afterEach` cleanup needs a hard guarantee (the UI-driven cleanup loop tried but the modal got stuck).
- Setting up cross-module fixtures the UI can't easily build (a state the seed user can't represent).

**Don't use it when:**
- The UI flow IS the thing under test. The "Device Create" tests of `device-crud.spec.ts` exercise the modal — never replace their UI steps with `deviceApi.create()`, you'd be testing the wrong contract.

```ts
import { deviceApi } from "../../fixtures/api-client";

// Seed: 5 rows so the search test has results to filter.
const seeded = await Promise.all(
  Array.from({ length: 5 }, () => deviceApi.create(createUniqueDevice().name))
);
test.afterEach(async () => {
  for (const d of seeded) await deviceApi.delete(d.id).catch(() => {});
});
```

Mocks (`page.route(...)`) follow the rule in § File layout: only for a state the e2e backend cannot produce, with the reason in a comment.

---

## Test structure

### Naming

```
e2e/tests/<module>/<entity>-<flow>.spec.ts
```

- `<module>`: matches `apps/web/src/modules/<module>/` (`auth`, `devices`, `conversations`, `templates`, `messaging`, `account`, `settings`). For a module with multiple entities, still split by entity.
- `<entity>`: singular (`device`, `sandbox`, `api-token`, `profile`, ...). Drop it when the module has only one (`shell/navigation.spec.ts`).
- `<flow>`: one of `create`, `list`, `search`, `edit`, `delete`, `detail`, etc. **One flow per file** — never bundle `create + edit + delete` into one spec. → `E-H4`

Examples:
```
e2e/tests/auth/sign-in-negative.spec.ts
e2e/tests/devices/device-connect.spec.ts
e2e/tests/account/api-token.spec.ts
```

**Named exceptions to one flow per file:** `devices/device-crud.spec.ts`, `messaging/sandbox-send.spec.ts`, `account/api-token.spec.ts` and `settings/profile.spec.ts` hold several flows of one screen. In `device-crud.spec.ts` each flow is its own `describe`, with its own setup and cleanup. Do not copy that layout in a new file, and split these when you next add a flow to them.

### Spec skeleton

```ts
import { test, expect } from "../../fixtures/auth.fixture";
import { <Module>ListPage } from "../../pages/<module>/<Module>List.page";
import { createUnique<Entity> } from "../../fixtures/test-data";

test.describe("<Entity> <Flow>", () => {
  let listPage: <Module>ListPage;
  let createdNames: string[] = [];

  test.beforeEach(async ({ page }) => {
    listPage = new <Module>ListPage(page);
    await listPage.goto();
  });

  test.afterEach(async ({ page }) => {
    try {
      const cleanup = new <Module>ListPage(page);
      await cleanup.goto();
      for (const name of createdNames) {
        await cleanup.search(name);
        const card = cleanup.itemCards.filter({ hasText: name }).first();
        if (await card.isVisible({ timeout: 2000 }).catch(() => false)) {
          await cleanup.deleteFromList(name);
          await cleanup.confirmDelete();
          await expect(card).not.toBeVisible({ timeout: 10000 });
        }
        await cleanup.clearSearch();
      }
      createdNames = [];
    } catch {
      // Best-effort cleanup — never let cleanup fail the test
    }
  });

  test("happy path — minimum required fields", async () => { /* ... */ });
  test("happy path — all fields", async () => { /* ... */ });
  test("shows success toast on create", async ({ page }) => { /* ... */ });
  test("closes modal without saving on cancel", async () => { /* ... */ });

  // ── Negative path ──────────────────────────────────────────
  test("rejects empty name", async ({ page }) => { /* ... */ });
  test("rejects whitespace-only name", async ({ page }) => { /* ... */ });
  test("resets form after previous submission", async () => { /* ... */ });
});
```

When the API can delete the entity, clean up through it (`deviceApi.delete(id)` in `try/catch`, as `device-crud.spec.ts` does): it is faster and does not depend on the screen under test. The UI loop above is for an entity with no delete helper.

**Mandatory pieces:**
- `test.describe` per file, named after the flow (`"Device Registration"`, `"Profile Edit"`).
- Best-effort cleanup in `afterEach` wrapped in `try/catch` — never fail a test on cleanup. → `E-H5`
- A `// ── Negative path ──` divider comment when negative tests follow positive ones (mirrors existing specs).
- Bilingual regex on every user-facing assertion (`/criado|created/i`).

### Coverage rubric — what counts as "module covered"

When the user says "cover the X module" or "/test-e2e cobre o módulo X", the agent must produce at least these flows (skip a flow only if the UI does not support it, and explain why in the agent report — today, for example, no list is paginated and a device's name cannot be edited):

| Flow file | What it covers (minimum) |
|---|---|
| `<entity>-list.spec.ts` | Page renders title, empty state when no data, paginated state when many, pagination next/prev. |
| `<entity>-create.spec.ts` | Happy path (min fields), happy path (all fields), success toast, cancel doesn't persist, empty name rejected, whitespace-only rejected, modal reopens empty after success. |
| `<entity>-search.spec.ts` | Search filters results, clearSearch restores, no-results state, search persists across pagination if applicable. |
| `<entity>-edit.spec.ts` (if entity supports edit) | Happy path, validation on empty required, cancel doesn't persist, auto-save (if `useDetailPageController`) — verify dirty → wait debounce → toast. |
| `<entity>-delete.spec.ts` | Confirm dialog appears, confirm deletes, cancel keeps item, item disappears from list. |
| `<entity>-detail.spec.ts` (if entity has a detail route) | Loads from list, displays fields, breadcrumb back navigates correctly. |

Each flow file must also include at least **one negative test** (rejection / validation / error toast). Specs without a negative test are flagged `E-M2`.

---

## Database CRUD — the test interaction model

E2E specs touch Postgres **only through the running API**. There is no direct Prisma access from specs and no "test database" reset between specs. The model is:

1. **UI-first.** When the user-visible flow is what's being verified, drive it through the page object. Need an entity to exist for an edit test? Prefer the UI action method when creation is what's under test.
2. **API helpers for non-assertion setup.** When the spec needs an entity to exist but its creation is not under test, call `apiClient` (see Fixtures § API client). Faster, deterministic, and contractually identical to the UI path (both go through the same controller → use case).
3. **Cleanup is best-effort, never blocking.** Delete what the spec created through the API helper, or through the UI loop when there is none; failures are swallowed either way (`E-H5`).
4. **State leaks across specs.** Because workers=1 and there's no DB reset, an entity created in one spec will exist when the next spec runs unless cleanup succeeded. Always use `createUnique<Entity>()` factories so collisions don't bite, and treat the seed as the only stable baseline. A spec that edits the seed user restores it in `afterAll` (`settings/profile.spec.ts`), and never really signs it out: sign-out revokes the session every other spec uses, so `shell/navigation.spec.ts` mocks that call.
5. **The seed is your reference data.** `apps/api/prisma/seed.ts` provisions the demo account + user (`demo@example.com`) plus any demo data you add. Treat existing seeded rows as fixtures you can read but should not modify or delete from a test.

**When you need a fresh account** (a state the seed user can't represent): drive the real sign-up, as `auth/register-verify.spec.ts` does, with a unique e-mail, and say why in the spec. Sign-up returns no session (the e-mail PIN comes first, and the real PIN cannot be read), so the spec has no signed-in session to delete that account with. Let it go: the database is thrown away at the end of the run. Never call the account-delete route as the seed user. Most flows work with the seed user.

---

## Webhooks — signed synthetic events

If you add an inbound webhook (payments, etc.), it should verify an HMAC signature against a secret before parsing the body — so a naive `fetch` from a test fails with `400 Invalid signature`. The pattern for testing it: a small fixture that builds and signs a synthetic event and POSTs it to the webhook route, letting you assert the side-effect afterwards (via the UI or `apiClient`).

Keep the synthetic `data.object` payload minimal — only the fields the receiving use-case reads. Over-specifying makes the test brittle to upstream schema changes the receiver doesn't care about. Prefer this over driving a vendor CLI (`... listen --forward-to`) from inside the test or calling internal use-cases directly.

---

## Waits — what's allowed, what's not

Playwright auto-waits on locator assertions. The most reliable pattern is:

```ts
await expect(modal).not.toBeVisible({ timeout: 10000 });
```

**Allowed waits:**
1. `expect(locator).toBeVisible({ timeout })` / `not.toBeVisible({ timeout })` — primary tool.
2. `expect(page).toHaveURL(/\/devices$/, { timeout: 15000 })` or `page.waitForURL("**/devices")` — after navigation.
3. `page.waitForLoadState("networkidle")` — no spec uses it today. Prefer `expect(itemCards.first()).toBeVisible()`; add `networkidle` only when you see a real race, with a comment that names it. → `E-M3`
4. `page.waitForTimeout(<n>)` — **only** for two project-tolerated cases:
   - **`500`** — search debounce: `waitForTimeout(500)` after `search()`. It is an upper bound, not the debounce itself: each screen passes its own delay to `useDebounce` (`apps/web/src/shared/hooks/useDebounce.ts`), and the device list uses 300ms. Never quote 500 as the app's value. → `E-C3` if any other value appears in a fresh search-debounce context.
   - **`300`** — popover/animation settle after a Chakra popover/modal closes. Must come with a one-line comment explaining the race (the hook does not enforce that, the reviewer does). → `E-M3` if introduced without the comment.

   Any other value (`200`, `1000`, `1700`, `2000`...) is forbidden in new code. → `E-C3`

For an autosave (1500ms debounce), wait for the saved toast, never for the time.

**Forbidden:**
- Hard sleeps anywhere except documented debounce/throttle delays.
- `await page.waitFor(...)` (deprecated API surface).
- Manual polling loops (`for (let i = 0; i < 10; i++) { await page.wait... }`).
- Waiting on console messages / network responses to "know when the API finished" instead of asserting on visible UI state.

---

## Bilingual assertions (i18n)

This project ships in `pt-BR` (default), `en`, and `es`. Every assertion on user-visible text must accept at least pt-BR and en:

```ts
await expect(page.getByText(/criado com sucesso|created successfully/i)).toBeVisible();
await expect(page.getByRole("button", { name: /salvar|save/i })).toBeEnabled();
```

`es` is not asserted because `global.setup.ts` pins pt-BR. A test that switches the language on purpose (`shell/navigation.spec.ts`) asserts the language it picked. The visual specs (`design-system/`) are the other exception: they compare pixels in pt-BR.

**Hard rule:** never assert against a single language — even when the storage state is fixed, marketing/legal can flip the default. → `E-H1`

---

## Pingo UI behaviors that trip a spec

- **The main menu exists twice.** `SidebarNavItems` and `MobileBottomNav` both render `<nav aria-label="Navegação principal">`, and CSS hides one of them. `.filter({ visible: true })` picks the one on screen, so the same locator serves the desktop and the mobile specs (`AppShell.page.ts`).
- **The connected states cannot be reached.** With `WHATSAPP_ENABLED=false` no device becomes `CONNECTED`, so the Sandbox composer, its queue and the group picker need `page.route` mocks. `messaging/sandbox-send.spec.ts` is the reference: small mock helpers at the top of the file, registered before `goto()`.
- **Only the connector writes conversations**, and the e2e stack runs without it, so the inbox needs mocks (`conversations/inbox-reply.spec.ts`). The approvals do not: a send made with a token waits for a person in the real backend (`messaging/approval-review.spec.ts`).
- **Chakra draws its own checkbox over the native one.** Assert on `getByRole("checkbox")`, and change it with the keyboard (focus + Space): a click on the hidden input is intercepted (`ApiTokenPage.page.ts`).
- **A modal can change its content in place.** `CreateDeviceModal` swaps the form for the one-time secret inside the same `AppModal`, so one `app-modal` locator covers both steps.
- **Two buttons of one modal can share a name.** When the primary action is "Fechar"/"Close", so is the header's X. Use `app-modal-primary`.
- **A select's loading, error or offline text is a hidden placeholder `<option>`.** `expect(select).toContainText(...)` still reads it (the group picker).
- **Browser back with unsaved changes** (`useUnsavedChangesGuard`): the guard pushes a copy of the current entry into the history. One `goBack()` with the dialog dismissed proves the block: the URL does not change. Leaving for real needs a second `goBack()` and is flaky headless, so `settings/profile.spec.ts` covers only the cancel path.
- **An upload behind a styled button:** the hidden file input has no name. Wait for the chooser while you click the visible button: `Promise.all([page.waitForEvent("filechooser"), button.click()])`, then `chooser.setFiles(...)` (`ProfilePage.page.ts`).
- **The color mode is stored inside the click** (`next-themes` writes to `localStorage` synchronously): read it right after `.click()`, with no wait.

---

## Anti-pattern codes (the **E-** family)

These codes live in `code-review-checklist.md` and are surfaced by `code-auditor` and `post-edit-e2e.sh`.

| Code | Severity | What |
|---|---|---|
| `E-C1` | Critical | CSS class / XPath / generated-id selector (also `F-H17`). |
| `E-C2` | Critical | Manual login inside a spec (must rely on `global.setup.ts` storage state). |
| `E-C3` | Critical | `page.waitForTimeout(...)` outside the 500ms-debounce convention. |
| `E-C4` | Critical | Hardcoded production credentials, secrets, real PII in fixtures. |
| `E-H1` | High | Assertion in a single language (no `pt|en` alternation). |
| `E-H2` | High | `nth(...)`, `first()`, `last()` used to disambiguate a brittle locator instead of `.filter({ has: ... })`. |
| `E-H3` | High | Page Object god-method (a single method that drives multiple unrelated flows). |
| `E-H4` | High | Multiple unrelated flows (`create + delete + edit`) bundled in one spec file. |
| `E-H5` | High | Cleanup not wrapped in `try/catch` — cleanup failures fail the test. |
| `E-H6` | High | POM importing concrete code from `apps/web/src/**` (allowed: type-only imports in `fixtures/*.mocks.ts`). |
| `E-H7` | High | Spec re-implements the same locator already declared on the POM (duplication that drifts when the UI changes). |
| `E-M1` | Medium | Inline test data when ≥2 tests need it (should be in `fixtures/test-data.ts`). |
| `E-M2` | Medium | Flow file with no negative-path test. |
| `E-M3` | Medium | New `waitForLoadState("networkidle")` without a comment explaining the specific race. |
| `E-M4` | Medium | Test id (`data-cy`) selector added without first trying role/label/text. |
| `E-M5` | Medium | New selector pattern the greps don't know about — add it to `code-auditor.md` / `post-edit-e2e.sh`. |
| `E-L1` | Low | `describe` title doesn't match the flow file name. |
| `E-L2` | Low | Bilingual regex missing `i` flag. |
| `E-L3` | Low | Unused imports from `@playwright/test`. |
| `E-L4` | Low | POM method named `clickXButton` where `clickX` reads better. |

---

## Running tests

```bash
# Inside apps/web/
yarn test:e2e                          # all chromium specs (default project)
yarn test:e2e:ui                       # UI mode — fastest for authoring
yarn test:e2e:headed                   # see the browser
yarn test:e2e:report                   # open last HTML report
yarn test:e2e:keep e2e/tests/devices   # narrow by folder (the stack stays up for the next run)
yarn test:e2e:keep device-crud         # narrow by filename
yarn test:e2e:keep -g "rejects"        # narrow by test title
```

The runner passes every other argument on to Playwright. A bare `npx playwright test` needs the stack already up (`yarn test:e2e:keep` first).

When iterating, prefer `yarn test:e2e:ui` — it gives you the locator picker, time-travel, and a watch loop.

### Visual regression (design system)

`e2e/tests/design-system/styleguide-visual.spec.ts` screenshots every section of the DEV-only `/dev/styleguide` gallery (plus the modal, the confirmation dialog and the four toasts) in light and dark, against baselines versioned in `e2e/tests/__screenshots__/…/<name>-<platform>.png`. The config pins `animations: "disabled"`, a tight `threshold: 0.02` / `maxDiffPixelRatio: 0.002` (the 0.2 default lets a subtle token change pass) and a `stylePath` that hides the TanStack devtools button. Wait for finite animations with `document.getAnimations()` — never a sleep.

`e2e/tests/design-system/screens-visual.spec.ts` does the same for the app screens (sign-in, the device list inside the shell on desktop and mobile, the device detail, the sandbox, the API token page and the profile). The seeded account is shared with specs that rename it and create devices, so it answers `/auth/me`, `/devices`, `/messages/queue` and the API token call with fixed data and pins the clock (`page.clock.setFixedTime`).

- A design change is **expected** to fail these specs: review the diff in the HTML report, then `yarn test:e2e --update-snapshots`, and commit the new PNGs with the change. Playwright only rewrites a baseline that differs by more than `maxDiffPixelRatio`: after a small change that shows on every screen (the logo, a token prefix), delete the PNGs first, or they keep the old picture.
- Baselines are per platform: the `darwin` files come from a Mac. Until a `linux` set exists (generated in the Playwright Docker image), `ignoreSnapshots` is on outside macOS, so CI drives these specs without comparing pixels.
