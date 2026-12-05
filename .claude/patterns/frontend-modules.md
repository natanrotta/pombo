# Frontend Structure — Where Every File Goes (Authority)

> The single source of truth for **where** a file lives in `apps/web/src` and what it may
> import. `frontend.md` owns **how** code is written. When the two disagree on a path, this doc
> wins. The rules describe the tree as it is; a place that breaks one is named as an exception
> (§ 3.1), and the list may only shrink.
>
> What checks them: ESLint (`no-restricted-imports` in `apps/web/.eslintrc.cjs`: the layers inside
> a module — it is set to `warn`, and `yarn lint` runs with `--max-warnings 0`, so it blocks), the
> edit-time hook `.claude/hooks/post-edit-frontend.sh` (`F-H25`, `F-H26`, `F-H29`, `F-C1`) and code
> review (`F-H24`–`F-H27`, `F-H29`). There is no structure test.

## 1. Top level

```
apps/web/src/
  main.tsx         boots the app (fonts, i18n, error reporter, stale-chunk listener, text size), nothing else
  app/             what joins modules: App, provider tree, router and guards, theme composition
  components/ui/   the vendored Chakra v3 snippets, not product code
  modules/         what Pingo does: one module per area, all at the same level
  core/            the chassis: http, query, di (composition root), error type
  shared/          what everyone uses: the design system, the app shell, generic hooks, i18n, helpers
  test/            render helper, API factories (`factories.ts`) and Vitest setup
```

Five questions decide where a file lives, in this order:

1. Is it the assembly of a Chakra v3 compound component (Dialog, Menu, Field...)? → `components/ui/`
2. Is it a rule, screen or data of the product? → `modules/<owner>/`
3. Does it join several modules (provider tree, routes, guards)? → `app/`
4. Does it make the app run without knowing the product (HTTP, query client, registry)? → `core/`
5. Is it reused by two or more modules, or part of the shell around them? → `shared/`

The folders of each area (add one only when none of these fits):

| Area | Folders |
|---|---|
| `app/` | `App.tsx`, `providers`, `router` (with `guards/`), `theme` |
| `core/` | `di`, `errors`, `http`, `query` |
| `shared/` | `components`, `constants`, `contexts`, `hooks`, `i18n`, `lib`, `types`, `utils` (plus `appVersion.ts`) |
| `shared/components/` | `ui`, `forms`, `chat`, `layout`, `skeletons`, `animations`, `icons` |

`shared/components/ui` is the design system and `shared/components/forms` holds the fields; both
render in the styleguide page (§ 2.4). `shared/components/chat` is the message bubble of every kind
(`ChatBubble` and its parts, `resolveBubbleKind`, and the actions beside it: `MessageActionBar`,
`ReactionPicker`, `ReplyChip`), drawn from the `ChatMessageDTO` of
`@pingo/shared-types`: the inbox, the sandbox and the template preview all show it, so it is shared
from the start. It imports no module: what only a module knows (a file's URL, the text of an error
reason, a retry) comes in as a prop. `shared/components/layout` is the app shell (`AppShell`,
`ShellFrame`, `AppRail`, `MobileBottomNav`, `AccountMenu`, `navigation.ts`). `shared/components/icons` is the
only icon source for product code. `shared/lib/error-reporter.ts` is the only file that imports the
Bugsnag SDK. The look itself (palettes, semantic tokens, text styles, recipes) lives in
`packages/theme`; `app/theme` only composes it.

Keep code module-local until a second call site appears; then promote it to `shared/`.

## 2. The module

### 2.1 The flow

```
presentation/pages        one file per route: reads params, calls hooks, composes components
presentation/components   draws; receives data by props, or owns the hook of its own section
presentation/context      a provider that shares session or UI state (never server data)
        │
presentation/hooks        the frontend use case: queries, mutations, cache, UI-only state
presentation/utils        pure helpers of the module's screens
        │
core/di/repositories      the registry: the only way to reach a repository
        │
infrastructure/repositories   HTTP, implements the domain contract
        │
domain/entities           types: aliases of the DTOs in @pingo/shared-types
domain/repositories       the repository contract
```

Value imports only point down (an `import type` is erased and may go either way):

- **`domain` is pure**: no React, no Chakra, no Axios, no other layer. It may use
  `@pingo/shared-types`, Zod, and pure helpers of `shared` (`auth/domain/schemas.ts` reads
  `shared/i18n` and `shared/utils`).
- **`infrastructure`** sees `domain` (types only), `core/http`, `core/errors`, `shared/constants`
  and `shared/utils`.
- **`presentation` never imports `infrastructure`** (`F-H26`). Only `presentation/hooks` reads
  `core/di`, and every query or mutation is defined there (`F-H29`). `AuthProvider`
  (`auth/presentation/context`) also reads the registry: it owns the session, which is React
  state and not a TanStack query.
- A page or component never imports `core/http/httpClient` (`F-C1`).

Pingo has no `application/` layer: the hooks in `presentation/hooks` are the use cases. Do not add
the folder for one module.

### 2.2 The skeleton

```
modules/<module>/
  index.ts                       the public API: named exports only, never `export *` (F-H24)
  domain/entities/
  domain/repositories/
  infrastructure/repositories/
  presentation/pages/
  presentation/components/
  presentation/hooks/
```

Optional, each only when its trigger happens:

| Path | Exists only when... | Today |
|---|---|---|
| `domain/schemas.ts` | the module validates a form with Zod | `auth` |
| `presentation/context/` | a provider shares session or UI state; the definition and the provider live together (`F-H27`) | `auth`, `conversations` (the inbox's pending sends) |
| `presentation/utils/` | a pure helper has a business name | `account`, `auth`, `contacts`, `conversations`, `devices`, `instagram`, `messaging`, `official`, `templates` |

A module may have **only `presentation/`** when it owns no data and has no repository: `settings`
(the Configurações screen, over the session that `auth` owns). If it starts to own data, it gets `domain/`
and `infrastructure/` first.

Folders are plural, as above. No module `routes.tsx` (routes live in `app/router/AppRouter.tsx`), no
`__tests__/`, no loose files in `presentation/`. A spec sits next to the file it tests; Playwright
specs live in `apps/web/e2e/` (`e2e.md`).

### 2.3 Names

A module takes the name of the API module when it is the same area: `auth`, `account`, `devices`,
`conversations`, `messaging`, `instagram`, `contacts` (its contacts and their tags). `official`, `templates`, `settings` and `development` exist only in the web. The URL does not follow the module
name (`/templates` is `templates`, `/inbox` is `conversations`, `/api` is `account`, `/settings` is `settings`); `ROUTE_PATHS` is the
authority.

### 2.4 `modules/development` (never ships)

It holds what exists only in local development: the styleguide page (`/dev/styleguide`) and the dev
quick login of the sign-in page. Three rules keep it out of production:

- It is reached **only** through a lazy `import()` behind a build-time flag: `import.meta.env.DEV`
  for the styleguide route in `AppRouter.tsx` (e2e needs it), and `import.meta.env.MODE ===
  "development"` for the quick login in `SignInPage.tsx` (with `VITE_DEV_QUICK_LOGIN=false` as the
  off switch the e2e server uses).
- It has its own composition point, `modules/development/di.ts`, and its own query keys: nothing of
  it goes into `core/di` or `core/query/queryKeys.ts`, because those ship.
- The Vite plugin `pingo:dev-only-modules-excluded` fails a production build that bundles any of its
  files. CI runs that build on every PR.

## 3. How modules meet

- **Only through `index.ts`** (`F-H25`). Export only what another module or `app/` reads. Inside a
  module, never import its own `index.ts`: use the full path (`@/modules/<name>/...`).
- **`app/` reads pages directly**: `AppRouter.tsx` loads each page file with `lazyWithRetry()`, so
  the route chunk holds one page and not the whole barrel. `AppProviders.tsx` mounts `AuthProvider`.
- **`core/di/repositories.ts` is the composition root**: the one file outside a module that imports
  its `domain/repositories` and `infrastructure/repositories`. Nothing else in `core` imports a
  module or `app`.
- **`domain` and `infrastructure` never import another module.** Only `presentation` does.
- **From `app/`, a module imports only the router helpers**: `RoutePaths` (and `lazyWithRetry`, in
  `SignInPage`).
- **`shared` imports no module and no `app/` file**, except the list below. `core` and `shared` may
  use each other for generic pieces (`AppError`, `useErrorHandler`, `useNotify`, i18n, storage
  keys, the live stream: `shared/contexts/LiveEventsProvider` opens `core/http/eventStream`);
  keep those imports acyclic, file by file.
- **`components/ui` is a leaf**: it imports only `app/theme` (in `provider.tsx`) and the shared
  icons (in `toaster.tsx` and `menu.tsx`).
- **No cycle between modules.** When A must show something of B and B already depends on A,
  pass it as a prop or compose both in `app/`: the device's Sandbox tab is `messaging`'s
  `DeviceSandbox`, which `AppRouter` hands to `DeviceDetailPage` as `renderSandbox`. A hook may read
  another module's repository from `core/di` when it is the only owner of that query key (`templates`
  reads `repositories.official`; the Sandbox sends a template through `repositories.official`).
- **The modules of the devices go one way**: `official` ← `devices` ← `instagram` ← `templates` ← `messaging` ←
  `conversations` (each one may use any of the ones before it), and `account` → `devices`.

### 3.1 Named exceptions

They exist today. Do not copy them, and do not add to the list:

| Where | What it breaks |
|---|---|
| `shared/components/layout/AccountMenu.tsx`, `shared/components/ui/LanguageSelector.tsx` | `shared` reads `useAuth` and `useChangeLanguage` from `@/modules/auth` (the shell shows the signed-in user; the language is saved on the profile) |
| `shared/components/layout/{navigation.ts,AccountMenu.tsx}` | `shared` reads `ROUTE_PATHS` from `app/router` |
| `auth/presentation/pages/SignInPage.tsx` | reaches into `modules/development` past its barrel: the lazy `import()` of § 2.4 |

### 3.2 The three types of device

A device is `WHATSAPP` (unofficial), `WHATSAPP_OFFICIAL` (Meta's Cloud API) or `INSTAGRAM` (an
Instagram professional account, through Meta's Graph API):

- **What each type can do is in one map**, `DEVICE_CAPABILITIES`
  (`devices/presentation/utils/deviceCapabilities.ts`), with `devicePhase()` and `canSendNow()`. Ask
  it instead of comparing `type`. Only two things compare it: code that needs the fields of one
  type, which narrows the union once at its root (`DeviceDetailPage`, `ChatConversation`, the create
  flow's form, `deviceDisplay`, `deviceAlerts`); a repository that picks
  the route (`HttpDeviceRepository`, `HttpConversationRepository`). A behaviour
  that is not a field of the type (can it send, does it upload, which webhooks) goes in the map.
- **`devices`** owns every type: registration, credentials, webhooks and deletion. The setup
  checklist and the credentials panel are shared (`SetupChecklist`, `DeviceCredentialsPanel`): a
  token is only ever renewed by a new login with Facebook, with the login of the device's channel.
- **`official`** is a leaf. It owns the template send of the inbox (`POST /official/devices/:id/messages`),
  the upload of files to Meta, what a send's outcome means (`withOneRetry`, `hadNoAnswer`, `provesNotSent`,
  `isMessageGone`) and the texts of Meta's errors (`messageErrorText`, `accountErrorText`; namespace
  `official`). The status of a send is followed by `messaging` (`useSentMessages`).
- **`instagram`** owns the Instagram calls (`HttpInstagramRepository`: the state of comments and
  mentions, the pictures of posts; its sends go through the dashboard's single send) and the reply and hide mutations (`useReplyInteraction`,
  `useHideInteraction`; namespace `instagram`). There is no comments page: a comment, a mention or a
  share is a message, and the inbox's conversation (`conversations`: `MessageRow`, `InteractionActions`,
  `ConversationComposer`) draws it as a card and answers it from the composer, in public or in the Direct.
- **`templates`** owns the page, the import and `TemplatePicker`, which the inbox and the Sandbox tab use.
- **`shared/components/ui/DeviceTypeIcon`** is the only icon of a type. It always has a name, and its
  seal means "official API", never Meta's verification of the business.

## 4. Requests, loading and effects

| Need | Where | Rule |
|---|---|---|
| Query, mutation, cache | `presentation/hooks` (or `shared/hooks` when truly cross-module) | `F-H29`: never inline in a page, component or context |
| Live updates | `useLiveEvents` (`shared/hooks`) inside a `presentation/hooks` hook | one stream per session (`LiveEventsProvider`); never a second `EventSource`, never `refetchInterval` for what the stream already says (the only poll is the provider's fallback while the stream is down, through `onResync`); `usePageReturn` (`shared/hooks`) to catch up when the user comes back to the page |
| Query keys | `core/query/queryKeys.ts` | no literal key arrays (`F-H2`, `F-H21`); `development` is the one exception (§ 2.4) |
| Loading | `shared/components/skeletons` | no page-level `<Spinner>` (`F-H8`); a `size="xs"`/`"sm"` spinner may mark one busy item |
| Entrance animation | `shared/components` (`PageTransition`, `PageHeader`, `SectionCard`, `EmptyState`) | a module gets it by using these; `AuthCard` is the one module file that imports framer-motion |
| Ambient animation | `keyframes` in `app/theme/index.ts` | a loop means a live or pending state (`livePulse`, `statusBlink`) |
| Web storage | `STORAGE_KEYS` in `shared/constants/storageKeys.ts` | no literal key in a module; a preference that survives sign-out is listed in `DEVICE_PREFERENCE_KEYS` |
| Asset shared by the app | `apps/web/assets/`, through the `@assets` alias | Vite fingerprints it. `apps/web/public/` is only for a URL that must not change (see `frontend.md` § Styling System) |

## 5. A `.tsx` file

- One exported component per file, named like the file. A private subcomponent only when it is
  small and used only there (`Step` in `OfficialSetupChecklist.tsx`). The exceptions are the
  snippets in `components/ui`, the brand icons, and the dev-only `DevQuickLoginPanel.tsx` (it also
  exports `DevBadge`).
- Usual order: imports → `<Name>Props` → component → pure helpers. **Named exports only**; a lazy page
  maps its name (`import(...).then((m) => ({ default: m.DevicesListPage }))`).
- No request and no business rule in the component body: they go to a hook.
- Styles come from tokens: semantic colors, `textStyle`, recipe `variant`/`size`. No hex.
- Every reusable piece is one `shared/components` component with variants, shown in the styleguide
  page; a module never copies it (`F-H33`).
- When a file grows past about 300 lines, split it by responsibility (a hook for state and effects,
  a component per visual block) the next time you change it. `StyleguidePage.tsx` is above that
  today.

## 6. Comments

The code speaks for itself. A new comment explains what the code cannot show (a business rule, a
workaround for a library or browser, a security constraint), in English and as short as possible.
No roadmap, step or PR history.
