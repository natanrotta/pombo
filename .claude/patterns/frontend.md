# Frontend Architecture — Canonical Lifecycle (Authority)

**This document is the single source of truth for how data flows from a user action → API → render in the frontend.**

Every frontend skill (`/frontend`, `/fullstack`, `/ui-design`, `/code-review`, `/test-e2e`) MUST defer to this document. **Where a file lives and what it may import is owned by `frontend-modules.md`**; Playwright tests are owned by `e2e.md`; this file owns how code is written. The code is the final word: if this file and `apps/web/src` diverge, verify in the code and fix this file.

---

## Stack

- **Bundler:** Vite 5
- **Framework:** React 19 (functional + hooks, no class components; the two error boundaries are the exception)
- **Router:** React Router v6 (`<Routes>` tree, pages via `lazyWithRetry` + Suspense)
- **UI:** Chakra UI **v3** with a custom system + semantic tokens; no Chakra v2 API. The design system (palettes, semantic tokens, text styles, recipes, `fieldBase`) lives in the source-only package `packages/theme` (`@pingo/theme`); `app/theme/index.ts` only composes it — `createSystem(defaultConfig, pingoThemeConfig, config)`, where `config` holds the app's `globalCss` and `keyframes`. The **snippets** in `src/components/ui/*` (the upstream `chakra snippet` shape) are the ONLY place a v3 compound component (Dialog, Menu, Popover, Field, Drawer, NativeSelect, NumberInput, PinInput, Tooltip, Avatar, Toaster) is assembled — product code consumes the snippet, never `Dialog.Root` directly. Their look comes from the recipes and slot recipes of `packages/theme`, not from style props on the snippet.
- **Color mode:** `next-themes` (class strategy) behind `components/ui/color-mode`. `useColorMode()` / `useColorModeValue()` come from there, never from `@chakra-ui/react`. Storage key: `pingo-color-mode`; `defaultTheme="system"`. `useColorMode()` also gives the user's `preference` (`light`, `dark` or `system`) and `setPreference`: the Configurações screen and the account menu share that one state.
- **Text size:** a browser preference (`sm` 90%, `md`, `lg` 110% of the root font size), kept under `STORAGE_KEYS.textSize` and applied by `shared/utils/textSize.ts`, in `main.tsx` before the first paint and when the user changes it. Every rem of the theme follows it; the shell is sized by the viewport, so the page still never scrolls.
- **State (server):** TanStack Query v5
- **State (global UI):** React Context only — the session in `modules/auth/presentation/context` — **no Redux, no Zustand**. If a feature needs its own navigation/UI state (never server data — that lives in TanStack Query), use a small feature-scoped Context under `presentation/context/` and document why.
- **Forms (validated):** react-hook-form + Zod (lazy schema builders for i18n)
- **Forms (simple modals):** `useFormState` hook
- **HTTP:** Axios with interceptors (session cookie ride-along, refresh, CSRF, language, envelope unwrap). The live stream (`GET /api/events/live`, Server-Sent Events) is the one other transport: `core/http/eventStream.ts` opens a native `EventSource` with the session cookie (`withCredentials`; a GET needs no CSRF header) and owns every retry, with backoff and jitter, because the browser does not retry after an HTTP error. A 401 is not refreshed there: a drop asks for the inbox summary through Axios, whose interceptor renews the session, and the next try gets in. `shared/contexts/LiveEventsProvider` keeps ONE stream per session (mounted in the protected layout, so signing out closes it) and hands its events to `useLiveEvents(listener)`. An event carries ids only; a `ready` after a drop (the first one included, when the first try failed), and `resync`, mean events may have been missed (`onResync`). A stream can die and still look open (a proxy, a sleeping laptop): the server sends a named `event: ping` every `LIVE_HEARTBEAT_MS` (25 s, `@pingo/shared-types`), and `eventStream` takes 2× that of silence (`staleAfterMs`) for a drop and opens another. `onDown` is heard once per outage, however many tries fail. While the stream stays down, the provider runs the one explicit poll of the dashboard: every `LIVE_FALLBACK_MS` (30 s) it calls `onResync`, so the summary and the first page of every list on screen are read again, and it stops at the first sign of life (any event, `ready` or `ping`). Separately, `usePageReturn` (`shared/hooks`) calls back when the window gets the focus or the tab becomes visible (coalesced to one call), for screens that must catch up on return.
- **Animations:** framer-motion 12 (`motion.create(Box)` — `motion(Component)` is deprecated) for entrances, Chakra `keyframes` for the few loops. See "Animations" below.
- **Icons:** lucide, only through the hand-maintained barrel `@/shared/components/icons`, which gives every icon a `1em` box so it scales with its text. Pass the glyph as a child: `<Icon><FiPlus /></Icon>`. An icon received as a lowercase prop is bound to a capitalized local first (`const ActionIcon = action.icon`): JSX reads `<icon />` as an HTML tag.
- **Error reporting:** Bugsnag behind the vendor-neutral `shared/lib/error-reporter.ts` — see `patterns/bugsnag.md`
- **i18n:** react-i18next (3 locales: pt-BR default, en, es). Only **pt-BR** (the fallback) is bundled in the entry chunk; en/es load on demand as one lazy chunk each (see `shared/i18n/index.ts` + `locales/{en,es}/index.ts`).
- **Tests:** Vitest (co-located `*.spec.ts(x)` unit/component tests, `jsdom`; helpers in `src/test/`) + Playwright (e2e in `apps/web/e2e/`, see `e2e.md`)
- **TypeScript:** strict, no `any` (use `unknown` and narrow)

---

## Layer Structure (`apps/web/src/`)

The authority is `frontend-modules.md`. In one screen:

```
app/            App, providers/ (AppProviders), router/ (AppRouter, RoutePaths, lazyWithRetry, guards/),
                theme/ (the Chakra system + tokenContract.spec.ts)
components/ui/  Chakra v3 snippets: provider, color-mode, toaster, dialog, drawer, menu, popover, field,
                native-select, number-input, pin-input, checkbox, tooltip, avatar, close-button
core/           di/ (repository registry — the composition root), errors/ (AppError),
                http/ (httpClient, apiUrl, eventStream), query/ (client, queryKeys, staleTimes, useErrorHandler)
modules/<module>/
                index.ts, domain/{entities,repositories}, infrastructure/repositories,
                presentation/{pages,components,hooks,context,utils}
shared/         components/{ui,forms,layout,skeletons,animations,icons}, contexts/ (LiveEvents), hooks/,
                i18n/, lib/, utils/, constants/, types/
test/           render helper and Vitest setup
```

**Dependency rule:** `presentation → core/di → infrastructure → domain`, and `domain` is seen by all. A component never imports `infrastructure`, `httpClient` or the registry: it goes through a hook in `presentation/hooks`. Another module is reached only through its `index.ts`. The exact rules and the named exceptions are in `frontend-modules.md` § 2–3.

---

## Canonical Data-Fetching → Render Lifecycle

For "user opens device detail" (illustrative — mirrors `modules/devices`):

1. `<Route path="/devices/:id" element={<DeviceDetailPage />} />` matches
2. `<DeviceDetailPage />` mounts; `useParams()` reads `id`
3. `useDeviceDetail(id)` is called — the module's canonical detail hook (`modules/devices/presentation/hooks/useDevices.ts`); it owns the `useQuery` for `queryKeys.devices.detail(id)` and the mutations that write it
4. TanStack Query checks cache for `queryKeys.devices.detail(id)`; if stale or missing → `queryFn` runs
5. `queryFn` → `repositories.devices.getById(id, signal)` → `HttpDeviceRepository.getById` → `` httpClient.get(`/devices/${id}`, { signal }) ``
6. Axios request interceptor: the session rides the httpOnly `pingo_at` cookie automatically (`withCredentials: true`) — JS never holds the JWT; the interceptor attaches `X-CSRF-Token` (from the `pingo_csrf` cookie) and `Accept-Language` (from localStorage). The only Bearer header still built by hand is the short-lived scoped `email:verify` token on `/auth/email-verification/*` routes.
7. API responds `{ ok: true, data: { id, name, ... } }`
8. Axios response interceptor unwraps: returns `data` directly (or throws `AppError` on `{ ok: false }` / network error)
9. TanStack Query caches under `queryKeys.devices.detail(id)`; the component re-renders with `data` populated
10. `<DetailPageGuard isLoading={isLoading} error={error} entity={entity}>` decides: skeleton / error / not-found / children
11. On success → `PageHeader`, `SectionCard` and `InfoRow` render the content
12. On user edit (the webhook URLs) → `useFormState` keeps the draft and validates each field (https only), `isDirty` enables the panel's one Salvar → `useUpdateDeviceWebhooks(id).mutate()` sends every URL of the device's type at once → `PATCH /devices/:id/webhooks` → on success: `setQueryData(detail(id), device)` + `invalidateQueries(list())`, `reset(saved)` makes the saved values the new baseline, and a success toast. A Testar per event (`useTestWebhook`) posts to `/devices/:id/webhooks/test`, only while the field holds the saved URL

---

## Patterns by Layer

### Entity (Domain)

```typescript
// modules/devices/domain/entities/Device.ts
import type {
  DeviceResponseDTO,
  RegisterDeviceRequestDTO,
  UpdateDeviceWebhooksRequestDTO,
} from "@pingo/shared-types";

export type { DeviceStatus, DeviceWebhooks } from "@pingo/shared-types";

export type Device = DeviceResponseDTO;               // dates are ISO strings; convert only at render
export type CreateDeviceInput = RegisterDeviceRequestDTO;
export type UpdateDeviceWebhooksInput = UpdateDeviceWebhooksRequestDTO;
```

**Rules:** the wire contract (request/response DTOs, status/type unions, the `ErrorCodes` catalog, the `{ ok, data }` / `{ ok: false, error }` envelope) is declared **once** in `packages/shared-types` and the API types its projections with it. A module entity file only **aliases** those DTOs into the module's vocabulary — never redeclare a wire field. Types that exist only in the UI (`SandboxSendType`, `AuthUser`) are declared in the entity file. A new endpoint adds its DTOs to the package first. The web reads the package from its TypeScript source (alias in `apps/web/aliases.ts` + `tsconfig` paths) — never add it back to `optimizeDeps`.

### Repository Interface (Domain)

```typescript
// modules/devices/domain/repositories/DeviceRepository.ts
export interface DeviceRepository {
  /** Reads take the query's `signal`, so a cancelled query aborts the request. */
  list(signal?: AbortSignal): Promise<Device[]>;
  getById(id: string, signal?: AbortSignal): Promise<Device>;
  create(input: CreateDeviceInput): Promise<CreatedDevice>;
  updateWebhooks(id: string, input: UpdateDeviceWebhooksInput): Promise<Device>;
  connect(id: string): Promise<ConnectDeviceResult>;
  disconnect(id: string): Promise<DisconnectDeviceResult>;
  getQr(id: string, signal?: AbortSignal): Promise<DeviceQr>;
  listGroups(id: string, signal?: AbortSignal): Promise<DeviceGroup[]>;
  delete(device: DeviceRef): Promise<void>; // each type has its own route
}
```

**Rules:** the interface states exactly what the domain needs — no generic CRUD base class. Pingo's domains are not uniform CRUD (`create` returns a one-time secret, `update` is webhook-only, pairing has `connect`/`getQr`), and a shared base would have to be widened until it said nothing. Name the methods after the domain action, not after the HTTP verb. A read takes an optional `signal`.

### HTTP Repository (Infrastructure)

```typescript
// modules/devices/infrastructure/repositories/HttpDeviceRepository.ts
export class HttpDeviceRepository implements DeviceRepository {
  getById(id: string, signal?: AbortSignal): Promise<Device> {
    return httpClient.get<never, Device>(`/devices/${id}`, { signal });
  }

  create(input: CreateDeviceInput): Promise<CreatedDevice> {
    return httpClient.post<CreateDeviceInput, CreatedDevice>("/devices", input);
  }

  updateWebhooks(id: string, input: UpdateDeviceWebhooksInput): Promise<Device> {
    return httpClient.patch<UpdateDeviceWebhooksInput, Device>(`/devices/${id}/webhooks`, input);
  }

  delete({ id, type }: DeviceRef): Promise<void> {
    return httpClient.delete<never, void>(
      type === "WHATSAPP_OFFICIAL" ? `/official/devices/${id}` : `/devices/${id}`,
    );
  }
  // ...
}
```

**Rules:** every method has an explicit return type; the **second** type argument (`httpClient.get<never, Device>`) is what the call resolves to, because the response interceptor already unwrapped the envelope; forward `signal` on every read; no error handling here (the interceptor rejects with `AppError`).

### DI Registration (`core/di/repositories.ts`)

```typescript
import { HttpDeviceRepository } from "@/modules/devices/infrastructure/repositories/HttpDeviceRepository";
import type { DeviceRepository } from "@/modules/devices/domain/repositories/DeviceRepository";

export const repositories = {
  devices: new HttpDeviceRepository() as DeviceRepository,
  // auth, account, official, templates, conversations, messaging
} as const;
```

**Rules:** singletons via the const object; type-cast to interface so consumers depend on the contract, not the impl; never `new HttpXxxRepository()` inside a hook or component — always go through `repositories`. Only `modules/development` has its own registry (`di.ts`): this file ships to production and that module may not.

### Query Keys (`core/query/queryKeys.ts`)

```typescript
devices: {
  all: ["devices"] as const,
  list: () => [...queryKeys.devices.all, "list"] as const,
  detail: (id: string) => [...queryKeys.devices.all, "detail", id] as const,
  qr: (id: string) => [...queryKeys.devices.all, "qr", id] as const,
  groups: (id: string) => [...queryKeys.devices.all, "groups", id] as const,
},
// the other namespaces: account (apiTokens()) · messaging (sentMessage(deviceId, messageId), recipients(deviceId)) · templates (list(deviceId)) · conversations (inbox(filter), chat(id) under chatsById(), summary(), messages(chatId); `allChats()` is the root of the lists: each inbox query carries its filter in `meta.inboxFilter`, so a live event patches every list on screen in place — `refreshInboxChats` — and a reconnection reads only each list's first page again — `refreshInboxHeads`). A chat is known by its `id` everywhere (keys, selection, React keys); its `jid` is `null` in an official chat and only goes to unofficial sends
```

**Rules:** factory pattern (functions for parameterized keys); hierarchical (`all` is the root, narrow keys nest under it); **never** invalidate a broader key than necessary; **never** `queryClient.invalidateQueries()` without a `queryKey`.

### Hooks — Decision Tree (Reuse First)

| Need | Hook | Source |
|------|------|--------|
| List / detail / mutations for a domain | the module's own hook (`modules/<m>/presentation/hooks/use<X>.ts`) | e.g. `useDevicesList`, `useDeviceDetail` |
| An editable panel or a modal form: values, dirty, validation, an explicit `SaveButton` | `useFormState` (+ `useUnsavedChangesGuard(isDirty)`) | `shared/hooks/useFormState.ts` (e.g. `WaitingChatsPanel`) |
| Validated form (login, register, complex) | `useForm` (RHF) + `zodResolver(buildXSchema())` | direct |
| Toast | `useNotify` (`showSuccess`, `showError`, `showInfo`, `showWarning`) | `shared/hooks/useNotify.ts` |
| Confirm dialog state | `useConfirm` (ours: returns `isOpen`, do not rename it to match Chakra) | `shared/hooks/useConfirm.ts` |
| Unsaved-changes nav guard | `useUnsavedChangesGuard(isDirty)` | `shared/hooks/useUnsavedChangesGuard.ts` |
| Debounce a value | `useDebounce(value, 300)` | `shared/hooks/useDebounce.ts` |
| Open/close state for a modal or drawer | `useDisclosure()` from `@chakra-ui/react` — **v3 returns `open`, not `isOpen`** | direct |
| Centralized error handling | `useErrorHandler()` → `handleError(error, fallback)` | `core/query/useErrorHandler.ts` |

There is deliberately **no** generic `useEntityList` / `useEntityDetail` / `useListPageController` layer (nor a `CrudRepository` or a `ListPageLayout`): one shipped with the template, no screen ever used it, and it was deleted. A shared CRUD controller only pays for itself once several modules genuinely share the same shape. Build the module hook directly on TanStack Query (see `useDevices.ts`); extract a shared hook the day a second module needs the same one.

```typescript
// modules/devices/presentation/hooks/useDevices.ts (canonical): useDevicesList, useDeviceDetail, useCreateDevice,
// usePrefetchDevice, useRefreshDevice, useDeleteDevice, useConnectDevice, useDisconnectDevice, useDeviceQr,
// useDeviceGroups, useUpdateDeviceWebhooks
export function useDeviceDetail(id: string) {
  return useQuery({
    queryKey: queryKeys.devices.detail(id),
    // Forward the query's `signal` whenever the repository method takes one:
    // cancelling the query (unmount, key change) then aborts the request
    // instead of leaving it running.
    queryFn: ({ signal }) => repositories.devices.getById(id, signal),
    enabled: Boolean(id),
  });
}
```

### Page Component (Composition)

Pages own queries, controllers, modal state, and orchestration. Sub-components are dumb and receive `value`, `onChange`, `onClick`.

```typescript
export function DevicesListPage() {
  const { t } = useTranslation("devices");
  const { data: devices = [], isLoading } = useDevicesList();
  const deleteDevice = useDeleteDevice();
  const createModal = useDisclosure();
  const deleteDialog = useDisclosure();

  return (
    <>
      <PageHeader icon={FiSmartphone} title={t("list.title")} actions={<>{/* FilterBar size="sm", FilterMenu…, add */}</>} />
      {!isLoading && devices.length === 0 ? (
        <EmptyState ... />
      ) : (
        <Panel title={t("list.panelTitle")} actions={<SegmentedControl ... />} flexGrow={1} flexBasis="0px">
          {isLoading ? <TableSkeleton /> : <DevicesTable devices={filtered} ... />}
        </Panel>
      )}
      <CreateDeviceModal isOpen={createModal.open} onClose={createModal.onClose} />
      <ConfirmDialog isOpen={deleteDialog.open} ... />
    </>
  );
}
```

The page header stays mounted while the data loads; only the data region swaps.

### UI Component (Dumb)

```typescript
interface EntityRowProps { title: string; onAction?: () => void; }

export const EntityRow = memo(function EntityRow({ title, onAction }: EntityRowProps) {
  return (
    <Box bg="bg.surface" p={4} borderWidth="1px" borderColor="border.subtle" borderRadius="lg">
      <Text color="text.primary">{title}</Text>
    </Box>
  );
});
```

**Rules:** `memo()` on anything rendered inside `.map()`; explicit Props interface (no inline types for repeated components); no queries here — receive data via props.

---

## Cross-Cutting Concerns

### Routing (`app/router/AppRouter.tsx`, `RoutePaths.ts`)

- Every page is a `lazyWithRetry()` chunk (a stale chunk after a deploy reloads once instead of crashing)
- Guards (`app/router/guards/`): `ProtectedRoute` (requires auth), `PublicOnlyRoute` (redirects authenticated)
- All paths in `RoutePaths.ts` — never hardcode `"/devices/:id"` in a component; use `ROUTE_PATHS.deviceDetail.replace(":id", id)`
- Two layout routes in `AppRouter.tsx`: `ProtectedLayout` (`ProtectedRoute` → `AppShell` → `RouteErrorBoundary` → `Suspense` → `PageTransition`) holds every authenticated page, so the shell stays mounted and only the page swaps; `PublicLayout` (`RouteErrorBoundary`) holds the auth pages. A new page is a `<Route>` under the right layout. `/verify-email` and `/reset-password` sit in `PublicLayout` without a guard: their user holds a scoped token or link, not a session
- A dev-only page or component is a lazy `import()` behind a build-time flag (`frontend-modules.md` § 2.4)

### HTTP Client (`core/http/httpClient.ts`)

- baseURL: `import.meta.env.VITE_API_URL || "/api"`, timeout 30s, `withCredentials: true` (httpOnly `pingo_at` session + refresh cookies)
- Request interceptor: the session cookie is sent automatically — no `Authorization` header for normal calls. Attaches CSRF header + `Accept-Language`; deletes `Content-Type` for `FormData` (browser sets boundary). The scoped `email:verify` Bearer is the sole exception (email-verification routes only).
- Response interceptor:
  - Success: unwraps `{ ok: true, data }` → returns `data`
  - 401 whose code says the **app session** ended (`AUTH_TOKEN_EXPIRED`, `AUTH_TOKEN_INVALID`, `AUTH_TOKEN_REVOKED`, `AUTH_NO_TOKEN`, or no code at all): queues the request, calls `/auth/refresh`, retries on success; on refresh failure clears auth + redirects to sign-in. For a request to `/auth/*` it skips the refresh and goes straight to that cleanup. Any other 401 (e.g. `INVALID_CREDENTIALS` on a sensitive action) is a domain error: the user stays signed in and the caller shows it
  - `skipSessionExpiredRedirect: true` on a request turns that machinery off. Use it for a silent probe where a 401 only means "not signed in" (the `/auth/me` boot call), so a visitor on a public page is not sent to sign-in
  - 429: `AppError` with `details.retryAfter` (seconds), which `useNotify().showError` turns into "try again in …"
  - Network failure: `AppError("…", "NETWORK_ERROR", 0)`. An aborted request (a cancelled query) is rejected as is, never as a network error
  - Other failures: throws `AppError(message, code, statusCode, details)`
- All consumers (repositories) get the inner data already typed — never deal with `{ ok, data }` directly

### Forms

**Validated forms (auth, complex):** RHF + Zod with **lazy schema builders**:

```typescript
// modules/auth/domain/schemas.ts
export function buildRegisterSchema() {
  return z.object({
    name: z.string().trim().min(1, tAuth("register.nameRequired")),
    email: z.string().trim().min(1, tAuth("register.emailRequired")).email(tAuth("register.emailRequired")),
    password: z
      .string()
      .min(1, tAuth("register.passwordRequired"))
      .refine(isPasswordStrong, { message: tAuth("register.passwordWeak") }),
  });
}
export type RegisterFormValues = z.infer<ReturnType<typeof buildRegisterSchema>>;

// In the page
const { register, handleSubmit, control, formState: { errors } } = useForm<RegisterFormValues>({
  resolver: zodResolver(buildRegisterSchema()),
  defaultValues: { name: "", email: "", password: "" },
  mode: "onSubmit",
});
```

**Why lazy builders:** `t()` runs when the component renders, not when the module loads, so the messages follow the user's language instead of the one active at import time.

**Simple modals:** `useFormState` with manual validation:

```typescript
// CreateDeviceModal: the validator returns a code (or an i18n key) and the field renders its translation
const form = useFormState<{ name: string }>(
  { name: "" },
  { name: (value) => (value.trim() === "" ? "required" : null) }
);
// form.formData · form.setField("name", value) · form.errors.name · form.validate() · form.reset()
```

**Form primitives (`shared/components/forms/`):** Always reuse `FormField`, `SelectField`, `TextAreaField`, `NumberField`, `CheckboxField`, `PasswordField` (with `PasswordStrengthIndicator`) — **do not** wrap raw Chakra `<Input>` in feature code. Each one composes the `Field` snippet (`components/ui/field`), so label/error/invalid wiring is identical everywhere. The sanctioned exception is an input the controlled fields cannot host, which composes `<Field>` + `<Input>` directly with an `F-H6 exception` comment: an RHF `register()` input (it needs the ref-spread: `SignInPage`, `RegisterPage`) and an input that anchors a popover (`RecipientNumberField`). A password inside RHF uses `Controller` + `PasswordField`.

### Modals

- Controlled by parent state via `useDisclosure()` from Chakra — **v3 returns `open`**: pass `isOpen={modal.open}`, or destructure `{ open: isOpen, onOpen, onClose }`
- Wrap in `<AppModal isOpen onClose title primaryActionLabel onPrimaryAction isPrimaryLoading>` — gives the standard footer (cancel + primary); built on the `components/ui/dialog` snippet
- `onCancelAction` + `cancelActionLabel` when cancelling means more than closing; `footerLeft` for a secondary action
- **No** global modal store; **no** URL sync for modals (modals are ephemeral, not bookmarkable)
- `isLocked` while a request whose answer cannot be had again runs (a device's one-time secret): nothing closes the modal
- Long bodies: `scrollBehavior="inside"`, so the header and the footer stay in view. `size` takes the v3 sizes only (`xs`–`xl`, `cover`, `full`)
- A one-time secret (the device's webhook secret, the API token) is shown once, in a second step of the same modal flow; it is never refetched or stored

### Loading / Error / Empty States

| Surface | Use |
|---------|-----|
| Detail page | `<DetailPageGuard isLoading error entity skeletonVariant="profile" notFoundMessage>{children}</DetailPageGuard>` |
| List page | `<TableSkeleton />` (or the page's own skeleton) while loading, then the rows; `<EmptyState>` with its CTA when the list is empty, and a smaller one (`size="sm"`) when the filter matches nothing |
| Section / card | `<SectionCardSkeleton />`, `<EntityCardSkeleton />` |
| Session check / route chunk | handled by the shell: `ProtectedRoute` renders `<AppShellSkeleton />`, the route `Suspense` renders `<RouteContentSkeleton />` — pages never add their own |
| Manual empty | `<EmptyState icon title description actionLabel onAction />` |
| Manual error | `useNotify().showError(error, fallback)` toast |
| Render error | `<RouteErrorBoundary>` (in both layout routes of `AppRouter.tsx`); `<GlobalErrorBoundary>` (root) |

**Never** use a bare `<Spinner />` for primary content — always a skeleton matching the target layout. A `size="xs"`/`"sm"` spinner may mark one busy item inside content that is already there (an avatar upload, a queued message being polled). **Never** show a blank area when there's no data — always `<EmptyState>` with helpful CTA.

**No flash on fast loads.** A placeholder that is usually replaced at once (a route chunk, the session check) is revealed by a CSS delay, with no timer or state: `animationName="fade-in" animationDuration="moderate" animationDelay="300ms" animationFillMode="backwards"` (see `RouteContentSkeleton`; the keyframes and the duration are Chakra defaults). A list that refetches keeps its cards and dims them (`isFetching` → `opacity`); it never goes back to the skeleton.

### Mutations + Cache Invalidation

| Mutation | Cache update | Invalidate |
|----------|--------------|-----------|
| **create** (`useCreateDevice`) | — (the response is the one-time secret, not the entity) | `list()` |
| **update** (`useUpdateDeviceWebhooks`) | `setQueryData(detail(id), updated)` | `list()` |
| **state change** (`useDisconnectDevice`) | — | `detail(id)` + `list()` |
| **delete** (`useDeleteDevice`) | optimistic remove from `list()`, put back on error; `removeQueries` (inactive only) for `detail`/`qr`/`groups` | `list()` once the last overlapping delete settles |
| **secret in or out** (`useCreateApiToken`, `useSignupOfficialDevice`, `useUpdateOfficialToken`) | — (`gcTime: 0`, so the secret leaves the mutation cache; the caller also calls `reset()`) | `apiTokens()` |
| **fire and report** (`useChannelSend`) | — | — |

**Rules:**
- **Never** invalidate `all` — clears the whole entity tree, refetches everything, kills perf
- When the response is the updated entity, use `setQueryData` for its detail (instant UI) and `invalidateQueries` for the list (background refetch)
- After a delete, remove only **inactive** queries of that entity: an observer still mounted (the detail page navigating away) would refetch a removed query and get a 404
- On delete from detail → `navigate(list, { replace: true })`, so "back" does not land on the deleted entity

### Error Handling

- API errors arrive as `AppError(message, code, statusCode, details)` (interceptor wraps everything)
- In a mutation: `onError: (error) => handleError(error, fallback)` from `useErrorHandler()`
- `useNotify().showError(error)` extracts the message: for `ErrorCodes.VALIDATION_ERROR` it joins the messages of `details` (Zod's `flatten()` output), for a 429 it adds the wait. The same error on screen is not toasted twice
- With `mutateAsync`, the caller still needs a `try/catch` (the toast already came from `onError`; the catch only stops the success path)
- **Every mutation has an `onError`** — silent failures are bugs. It sits in the hook, except when the caller says the failure in place instead of a toast: then the hook has none and the caller owns it (`useStartChat`, under the phone field of `NewChatModal`; the list and signup mutations of a login with Facebook, in the problem step of `useMetaSignup`)

### Optimistic Updates

The module hook owns the optimistic path; the canonical shape is:

```typescript
onMutate: async (deletedId) => {
  await queryClient.cancelQueries({ queryKey: keys.list() });
  const previous = queryClient.getQueryData<T[]>(keys.list());
  queryClient.setQueryData<T[]>(keys.list(), (prev) => prev?.filter((x) => x.id !== deletedId) ?? []);
  return { previous };
},
onError: (_err, deletedId, ctx) => {
  // Restore ONLY the failed item into the current cache — resetting the whole
  // snapshot resurrects items a concurrent optimistic delete already removed.
  if (ctx?.previous) queryClient.setQueryData<T[]>(keys.list(), (current) => restoreItem(current, ctx.previous, deletedId));
},
onSettled: () => queryClient.invalidateQueries({ queryKey: keys.list() }),
```

`restoreItem` re-inserts the item at its old position relative to the items still listed (see `restoreDevice` in `modules/devices/presentation/hooks/useDevices.ts`). A `useConfirm` dialog closes before its mutation resolves, so two deletes can overlap.

Use this pattern only when the operation is fast and rollback is cheap; otherwise prefer `invalidate-then-refetch` for correctness.

**An optimistic item whose id only comes with the answer** (`useChatSends` over `ChatSendsProvider`): a message written in the conversation shows at once, keyed by its idempotency key. The rows live in a context above the open conversation (`conversations/presentation/context`, mounted by `InboxPage`), so a send on its way or one that failed is still there, with its retry, when the user comes back to its chat; the row is the only place that says why it failed (no toast). Each chat sends one at a time. The API may store a message before it answers the send, so the chat's newest page is held while a request runs (`holdChatHead` / `releaseChatHead` in `chatHeadReads.ts`, plain functions of the query client, so a hold outlives the screen: a read that started before the hold is not written, and the release reads the newest page). A hold lasts 4 s at most, the next send waits for the release's read, and a request with no answer in 15 s is `unknown` and the queue goes on (a late answer still settles it). After the answer, the pending row becomes the stored message in the same render in which the chat has its id, and keeps its key (`keyOf`), so it is never missing, never twice, and never mounts again. Matching by text would break with two equal messages. A try with no answer (`hadNoAnswer`) is repeated with the same key; a refused one is offered again with the same key, never as "not sent" unless the answer proves it (`provesNotSent`); one refused because the 24 h window closed (`WINDOW_CLOSED`) offers no retry, only the hint of a model. A QR code send the API took and WhatsApp did not deliver is followed (`useSentMessages`) until it fails, and its retry is a new message with a new key. A send that Meta refused, or did not answer, was answered by the API: `422 META_REQUEST_FAILED` / `503 META_UNAVAILABLE` whose `details` name the message it stored as FAILED (`failedSendOf` in `official/presentation/utils/sendOutcome.ts`; never `hadNoAnswer`, never repeated with the same key). The pending row then becomes that stored message, which says why it failed. A stored FAILED message of ours offers "send again" (`useMessageResend`, `MessageRow` `onResend`): `POST …/messages/:messageId/resend` makes a **new** message under a new key and leaves the failed one as it is, so nothing is drawn optimistically; the chat's newest page is held while it is asked and read once it is answered.

**Acting on a stored message** (`messageActionsOf`, `useMessageReactions`, `useMessageDelete` over `useQueuedOverlays`): only what the API takes for the message is offered (reactions, quote, copy, delete for me on any message (D9) and for everyone on ours by QR code within 60 h (D4), by channel: `messageActionsOf` in `conversations/presentation/utils/messageActions.ts`), so nothing offered is refused; a refusal still comes as a toast worded by its code (`actionErrorKey`). A reaction is an overlay above the conversation, never a patch of its cache: what was chosen takes the place of ours in the bubble (`withOurReaction`), so it is counted once whatever is read meanwhile, until the conversation (re-read on the live `message.reaction`) says the same, the API refuses it, the channel does not deliver it (`useSentMessages`), or two minutes pass. While an earlier choice for the same message is still unanswered or queued, the conversation is not taken as the truth, nor is the read that was there then: it would show that earlier one next (a reaction taken back before it went out would flash back); a read after it settles it. Each overlay carries the key of its intent, and only that intent settles it, so a refusal or a failure of an earlier intent never undoes a newer one (`useQueuedOverlays`). The overlay is drawn for `SETTLE_MS` (two minutes) at most, but what was queued is followed until it leaves the queue, for `FOLLOW_MS` (six hours; the queue's `OUTBOX_TTL_HOURS` is not told to the web) while the conversation is open: a failure that comes late is still said in a toast. A delete for me (`204`) holds the chat's newest page while it is asked (`holdChatHead`, as a send does), so a read of it already on its way never brings back what the message said; then it patches the cache with the deleted message, and the release reads the newest page again. Its live `message.updated` (the `message` trigger, on `deleted_at`) tells the other tabs. A delete for everyone (`202`, queued) marks the bubble as being deleted until the live `message.updated` shows it deleted, or the channel says it failed. Once the question is answered the focus goes back to the "Mais ações" button, else to the message's line (its bar is gone while it is deleted), else to the composer, never to the page. One idempotency key per intent: a try with no answer is repeated with it (`withOneRetry`), and so is the next ask for the same message; a refusal or an answer frees it.

**A quote rides on the first send** (`ConversationComposer` `quote`): "Responder" puts a `ReplyChip` above the field and focuses it; Esc in the field or the chip's button drops it, and it belongs to the open chat (the conversation is mounted per chat, like the draft) until it is sent, dropped, or the message can no longer be quoted. The first message of the send carries `replyToMessageId`, and its pending row carries `quotedWaMessageId`, so it shows the quote before the API answers. On Instagram an answer to a comment quotes nothing.

**A draft never changes where it goes** (`ConversationComposer`): the composer stays mounted, so the draft and its file outlive the bar of a closed window (disabled under it, announced as a `status`). On Instagram, where an answer goes (the Direct, or a comment in public or in private) is chosen while the draft is empty (the card's choice, else a default) and never changes under a draft: if it becomes impossible, sending waits for an explicit choice. A successful answer clears the choice. Its idempotency key belongs to the exact answer (comment, kind and text).

**A mutation that writes the cache of an entity the screen can change** takes the id as a variable, not from the hook's closure (`useSyncAccountTemplates`): a running mutation gets the callbacks of the newest render, which can be about another entity. Its busy state compares `variables`.

**A long list kept live** (the inbox, `useInboxChats`): an infinite query that is never polled. Live events are batched (300 ms) and the chats they name are read again by id under each list's own filter (`findInboxChats`); the answer moves, adds or removes their lines in the cached pages (`patchInbox`), so nothing past the first page is fetched again. A reconnection merges a fresh first page (`mergeInboxHead`), and so do a return to the page (`usePageReturn`), the 30 s fallback while the stream is down, and a `device.updated` (batched for 1 s; it also reads the device list again, for the names on the lines). When the stream drops, every list is marked stale (no refetch): nothing is patched while it is down. A read by id that fails is tried once more after 1 s; if it fails again, the lists read their first page again (`refreshInboxHeads`), so a change is never lost in silence. Lines are ordered by `lastMessageAt` compared as ISO strings (a chat with none last), then by id. A list that leaves the screen keeps only its first page, marked stale (`trimInbox`). The reads of one list are applied in the order they were asked (one queue per query), and each waits until no page load is in flight, which would write over it; a chat marked as read loses its count at once (`clearInboxUnread`). A new filter gives the list a new key once its own chats arrive, so it starts at the top; while the old list shows (dimmed) it asks for no page. The lines are virtualized (`react-virtuoso`, measured rows, the next page near the end); a unit test with `VirtuosoMockContext` checks that 10,000 chats leave only a window of lines in the page. The list is one `listbox` of options only: each line has `aria-posinset` and `aria-setsize` (`-1` while more pages exist), `aria-activedescendant` names the keyboard's line only while it is drawn (tracked with `rangeChanged`; an id must point at an element), the loading footer is `aria-hidden`, and the "try again" of a failed next page sits outside the listbox.

**A conversation kept live** (`useChatMessages`): an infinite query from the newest page, never polled; `loadOlder` adds one older page at a time. Live events are batched (300 ms): a new message or a change in the newest page reads the newest page again and merges it (`mergeHead`); a change below it reads only that message. A read that fails is tried once more after 1 s, and if it fails again (or waited 30 s for a page load) the conversation is loaded again, so a change is never lost in silence. A reconnection, a resync (also the 30 s fallback while the stream is down) and a return to the page (`usePageReturn`) read the newest page again; a conversation that leaves the screen keeps only its newest page, marked stale. The timeline is virtualized (`MessageTimeline`, `react-virtuoso`): `firstItemIndex` keeps the scroll still when older messages are added on top, the view follows new messages only while it is at the bottom (otherwise a "new messages" pill counts them, said once through a polite `role="status"`; the `log` itself is `aria-live="off"`), and a unit test with `VirtuosoMockContext` checks that thousands of messages leave only a window of rows. A quote finds the message it answers among the loaded lines by WhatsApp's id (`buildTimeline`, `quotedWaMessageId` → `waMessageId`); when it is there the quote is a button, and `MessageTimeline`'s handle (`scrollToKey`, an instant jump that Virtuoso corrects until the line is measured) brings that line to the middle, where it takes the focus once per jump (the rows are `tabIndex={-1}`; a line the list draws again while tinted does not take it back, the same quote taken again does) and is tinted for 2 s from when it is drawn (`onReached`); one that is not loaded says so and goes nowhere. The chat is marked read once its newest messages have been on screen for 800 ms while the tab is visible and the user is not reading older ones (`useAutoMarkRead`, `usePageVisible`, the timeline's at-bottom state), at most every 3 s while messages keep coming; a mark that fails is tried again on the next change.

**An open item that the API does not have any more** (`isGone` in `useChatMessages`) says so and stops reading it. Only the error code of the API counts, not any 404, and not being in a filtered list says nothing.

**Time from the server** (`useMessagingWindow`): a deadline is compared with `Date.now() + clockOffset`, where the offset is `serverTime - dataUpdatedAt` of the same answer. The hook only schedules the next render; every render reads the clock.

### Data-fetching scope, lazy mount, and prefetch

**Princípio:** o usuário só paga por dados que está prestes a ver.

1. **Lazy mount por boundary.** Um painel/seção que só aparece depois de uma interação (aba, accordion, drawer) deve montar de forma preguiçosa — na v3 isso é `lazyMount` (+ `unmountOnExit` quando o estado não deve sobreviver ao fechamento). Componentes dentro desse boundary SÓ disparam queries quando o usuário chega lá. Opt-out só com motivo documentado. Os dois painéis de hoje (`DevQuickLogin` e as sugestões do `RecipientNumberField`) usam os dois. **O app não tem nenhuma `Tabs`**: a primeira nasce com `lazyMount`.

2. **Section-scoped fetch (não kitchen-sink).** Cada section/aba é responsável pelo próprio fetch. NÃO chamar hooks de relação no parent e passar dados por prop — quebra o lazy boundary. Padrão correto: `<QrConnectModal deviceId={id} />` e `<GroupRecipientField deviceId={id} />` chamam internamente o hook de que precisam (`useDeviceQr` enquanto o modal está aberto, `useDeviceGroups` quando o tipo "grupo" é escolhido). Modais auxiliares também devem viver dentro da section que os usa.

3. **Hooks focados (não kitchen-sink).** Hook de feature deve encapsular UMA query principal + suas mutations relacionadas. Se um hook tem >2 `useQuery` distintos, está virando kitchen-sink — quebrar em hooks menores. Uma query que nem sempre é necessária aceita `enabled` (precedentes: `useDeviceQr(id, enabled)`, `useDeviceGroups(id, enabled)`, `useMessageStatus(messageId, enabled)`).

4. **Prefetch on hover.** Uma entidade que abre a partir de uma lista pode aquecer o próprio detalhe: o `DataTable` expõe `onRowHover` (mouse e foco), e `usePrefetchDevice()` chama `prefetchQuery` com a mesma `queryKey`/`queryFn` de `useDeviceDetail`. Só para o item sob o cursor; nunca aba, página vizinha ou lista inteira. O prefetch usa o mesmo `staleTime` do hook que vai ler o cache — com outro valor o request sai duas vezes (`F-H30`).

5. **Stale tiers (`STALE_TIMES` em `core/query/staleTimes.ts`):**
   - `default: 60_000` — entidades transacionais (device, api token). Match com o `queryClient` default; passar é opcional.
   - `reference: 5*60_000` — reference data (lookups, enums, settings). Mudam raramente, evita refetch agressivo.
   - `volatile: 15_000` — dados muito dinâmicos: o contador da fila e os grupos do device, que dependem do socket ao vivo (`retry: false` + estado de erro próprio).
   - `subscription: 30_000` — checagem periódica de status (entre default e volatile; sem uso hoje). O poll de status de mensagem e o do QR usam `refetchInterval` próprio: o de mensagem para (`return false`) em status terminal ou erro; o oficial só para no terminal ou em `MESSAGE_NOT_FOUND`, e um envio sem resposta guarda a chave e o conteúdo para repetir o mesmo pedido; o do QR, quando o modal fecha.
   O hook do módulo escolhe o tier explicitamente via `staleTime`.

6. **`gcTime` ≥ 3× `staleTime`:** o `queryClient` default define `gcTime: 15min` enquanto o maior `staleTime` (`reference`) é `5min`. Por que importa: `gcTime` controla quando uma query INATIVA sai da memória. Se igualar ao `staleTime`, o cache é evictado no instante que vira stale — navegação away-and-back sempre refetcha. Um hook que sobrescreva ambos mantém a mesma regra. Anti-pattern `F-H23`.

7. **`useInfiniteQuery` com filtros: `placeholderData: keepPreviousData`.** Hooks que constroem `useInfiniteQuery` DEVEM declarar `placeholderData: keepPreviousData` quando o `queryKey` inclui filtros/search — caso contrário o grid colapsa pra skeleton em cada keystroke. Todo hook que monta `useInfiniteQuery` precisa declarar isso explicitamente. Anti-pattern `F-H22`.

8. **Hooks de ações focados (mutations-only) para callers que não precisam da query.** Precedentes: `useCreateDevice`, `useDeleteDevice`, `useCreateApiToken`. Quando um caller só precisa de mutations (delete em ListPage, create em modal), exporte um `useXActions()` / `useCreateX()` do próprio módulo em vez de chamar `useX({ enabled: false })`. **Elimina observers fantasmas** (`entity.list` Fresh sem fetch, `entity.detail,null`) que poluíam o devtools com o pattern transicional `{ enabled: false }`. Não existe backbone compartilhado em `shared/hooks/` para isso — cada módulo escreve o seu (ver § Hooks — Decision Tree). `F-M15`.

9. **`queryKey` factory com params na assinatura.** Quando uma query depende de filtros/paginação, os params DEVEM fazer parte da assinatura do factory em `queryKeys.ts` (ver `messaging.sentMessage(deviceId, messageId)`, `devices.qr(id)`). NUNCA estender o key inline via spread `[...queryKeys.X.Y(), params]` — quebra contrato. Anti-pattern `F-H21`.

10. **Query/mutation definida SEMPRE em hook — nunca inline no componente.** Todo `useQuery`/`useInfiniteQuery`/`useMutation` vive em `modules/<m>/presentation/hooks/` (ou `shared/hooks/` quando genuinamente cross-módulo) — componentes, páginas e contexts CONSOMEM hooks. Coreografia de UI acoplada ao ciclo da mutation (overlay de processamento, redirect, parar um poll) entra por callbacks/opções do hook (`useMessageStatus` em `messaging/presentation/hooks/` é o precedente: o `refetchInterval` para em erro terminal dentro do hook, não na página). Por quê: definição inline esconde a superfície de server-state do módulo, deixa opções (staleTime/enabled/invalidations) divergirem por call site e não é testável isoladamente. Anti-pattern `F-H29`.

11. **Um hook canônico por resource key.** Cada query key tem UM dono — o hook que define `queryFn`/`enabled`/`staleTime` (ex.: `useDevicesList` para `devices.list`, `useDeviceDetail(id)` para `devices.detail`, `useMessageStatus(id)` para `messaging.messageStatus`). Consumidores com necessidades diferentes derivam do dono (via `useMemo`/`select`) ou passam opções sancionadas (`{ enabled }`, tier override). Segunda definição do mesmo key com opções divergentes = drift silencioso de cache (o TanStack deduplica a request, mas cada observer aplica o próprio staleTime/refetch). Exceção documentada: um segundo observer com `refetchInterval` próprio sobre um key de polling compartilhado — comentar o porquê no hook. Anti-pattern `F-H30`.

**Anti-pattern (não fazer):**
- Hook que retorna `device + groups + qr + messages` (kitchen sink) — quebrar em hooks focados.
- Parent page que chama várias queries de relação no mount junto com o `useDetail` — mover para dentro das sections/sub-componentes que efetivamente consomem.
- Painel/aba montando eagerly (sem `lazyMount`) sem justificativa.
- `DataTable` de list page sem `onRowHover` para prefetch (perde-se ganho gratuito de UX).
- Mutation que invalida `queryKeys.X.all` quando dá pra ser cirúrgica (`.detail(id)`, `.list()`, `.groups(id)`) — `F-C6`.
- Polling que não para sozinho: o intervalo depende de `enabled` e do status terminal (o QR para em conectado, parado ou erro; a mensagem no seu status final; a lista volta ao ritmo lento dois minutos depois de um pareamento começar), e o `queryClient` não re-busca por foco de janela (`refetchOnWindowFocus: false`).

**Anchor codes:** `F-C6` (broad invalidation — Critical), `F-C20` (kitchen-sink hook — Critical), `F-H18` (painel lazy montado eagerly — High), `F-H19` (hook sem `enabled` opcional — High), `F-H20` (staleTime literal — High), `F-H21` (factory key extension — High), `F-H22` (placeholderData ausente em useInfiniteQuery — High), `F-H23` (gcTime ≤ staleTime — High), `F-H29` (query/mutation inline em componente — High), `F-H30` (resource key com N definições de query — High), `F-M13` (eager section fetch sem `enabled` — Medium), `F-M15` (ListPage duplica list+search — Medium).

### Auth

- `AuthContext` (`modules/auth/presentation/context/`) provides `{ user, isAuthenticated, isLoading, isSubmitting, signIn, signUp, verifyEmailPin, signInWithGoogle, signOut, refreshUser, updateProfile, ... }` — the full contract is `authContextValue.ts`
- `useAuth()` to read (from `@/modules/auth`). Sign-up creates **no** session: the user confirms the e-mail PIN at `/verify-email` with a scoped token kept in `sessionStorage`, and `verifyEmailPin` opens the session. The session JWT lives in the httpOnly `pingo_at` cookie — JS never sees or stores it (closes XSS→session theft). `AuthSession` carries only `{ user }`.
- After login, `i18n.changeLanguage(user.language)` is called automatically
- Token refresh handled transparently by `httpClient` interceptor (cookie-only)
- **Dev quick login:** in `vite dev` the sign-in page shows a floating DEV button that lists the users of the local database and signs in with one click (`modules/development`). The API serves it only with `NODE_ENV=local` and `DEV_QUICK_LOGIN_ENABLED=true`; `VITE_DEV_QUICK_LOGIN=false` hides the button, and no production bundle has the code (`frontend-modules.md` § 2.4)
- **Session-termination hygiene:** every sign-out path — explicit `signOut()` AND the token-expiry handler (`setAuthExpiredHandler`) — must both `queryClient.clear()` and wipe any browser-persisted, session-scoped data (localStorage/sessionStorage keys under the `@pingo-web:` prefix, except the device preferences in `DEVICE_PREFERENCE_KEYS` — language, the device list layout and the text size). The storage half is `clearSessionScopedStorage()` (`shared/utils/sessionStorageCleanup.ts`), called by `HttpAuthRepository.signOut` and by the interceptor's expiry path. A shared device must never leak one account's data to the next.
- **Renaming a persisted storage key silently resets a user's preference** (tests always start from empty storage, so nothing fails). Read the old key as a `??` fallback (not `||`, so a stored `"false"` survives) and remove it on the next write

### i18n

- Namespaces: `common`, `auth`, `settings`, `devices`, `conversations`, `sandbox`, `official`, `templates`, `instagram`, `contacts` (`NAMESPACES` in `shared/i18n/index.ts`). A new one is registered there (with its pt-BR resource) **and** in `locales/{en,es}/index.ts`
- File per namespace per language: `shared/i18n/locales/{pt-BR,en,es}/{namespace}.json`
- Keys use **dot notation**: `"list.title"`, `"actions.save"`, `"register.nameRequired"`
- Interpolation: `t("security.linkSent", { email: user.email })`
- `common` holds what every screen shares: `actions.*`, `status.*`, `nav.*`, `errors.*`, `notify.*`, `confirmDialog.*`, `filter.*`, `forms.*`, `layout.*`, `theme.*`. Read it before adding a key: a label that already exists there is reused
- `useTranslation("{namespace}")` at component level; use separate consts (`t` and `tc`) when a component needs its namespace and `common`

**Rule:** every user-visible string is i18n. Adding any string requires entries in all **3** locale files.

---

## Styling System

**Absolute rule:** Chakra UI inline props only. **Never** CSS modules, styled-components, or external `.css` files (the font files behind `@pingo/theme/fonts` are the only CSS imports).

### Semantic Tokens (mandatory — never hardcode hex)

The values live in `packages/theme/src/foundations/semantic-tokens.ts` — read them there; this table lists the families, not the colors (they change when a design is applied).

| Family | Tokens | Use |
|--------|--------|-----|
| Background | `bg.canvas` · `bg.surface` · `bg.elevated` · `bg.sunken` · `bg.muted` · `bg.hover` · `bg.active` · `bg.overlay` · `bg.scrim` · `bg.ink` | the page under the panel, cards, popovers, insets and header bands, hover/active fills, the modal backdrop, the lighter drawer scrim, the ink chip (tooltip, toast) |
| Shell | `bg.backdrop` · `bg.backdrop-glow` · `bg.rail` · `bg.rail-hover` · `bg.shell` · `text.rail` · `text.rail-hover` · `border.rail` · `border.rail-strong` · `border.rail-active` | the dark backdrop behind the app (and its glow), the rail capsule and its items, the content panel (also the active tab and the page header), the rail's icons, the rings on the backdrop. The backdrop family is dark in both modes (`SAME_IN_BOTH_MODES`) |
| Primary fills | `bg.brand.{subtle,subtle-hover,emphasis,solid,solid-hover,solid-active}` | the primary action: ink in light mode, paper in dark |
| Text | `text.primary` · `text.secondary` · `text.muted` · `text.placeholder` · `text.disabled` · `text.inverse` · `text.link` · `text.brand` · `text.onBrand` · `text.onInk` | `text.onBrand` flips with `bg.brand.solid`, so on a red fill use `white` |
| Border | `border.subtle` · `border.default` · `border.strong` · `border.brand` · `border.focus` | `border.brand` (ink) marks what is selected; a live device uses `status.success.border` |
| Status | `status.{success,warning,error,info,neutral}.{fg,bg,border}` · `status.{success,warning,error,info}.{solid,onInk}` · `status.error.solid-hover` | pills, notices; `solid` is a filled mark (and the danger button's fill, which keeps white text at AA); `onInk` is the tone on the ink chip, the same in both modes (the toast's icon) |
| Conversation | `chat.{bg,in,in-border,out,out-border,text,meta,tick,wash,media,quote-me,quote-them,story-from,story-to,heart,overlay,on-overlay,on-tick}` · `chat.author.{1..4}` | only the message bubbles (`shared/components/chat`): the wall, the two bubbles, time and ticks, the read-tick blue, a tint over a bubble, the quote bars, the story ring, the heart, the veil over a picture, an author's name in a group |
| Tag | `tag.{blue,sky,teal,green,purple,pink,red,gray}` | only the dot of a contact tag (the keys of `TAG_COLORS`); the chip itself stays gray |

Dark mode is automatic via the `_dark` half of each token's value — **never** write color-mode conditionals (`useColorMode().colorMode === "dark" ? ... : ...`) in components. Only the mode switchers (`ColorModeToggle`, the user menu, the theme cards of Configurações) read the mode, plus `GoogleSignInButton`, because Google's widget takes its theme as a string prop.

Tokens are authored in the v3 shape (`defineSemanticTokens`, nested, `{ value: { _light, _dark } }`):

```ts
bg: { canvas: { value: { _light: "{colors.neutral.50}", _dark: "#0f0e0d" } } },
text: { link: { value: { _light: "{colors.neutral.900}", _dark: "{colors.neutral.50}" } } },
```

**Traps that type-check and still render wrong:**
- A semantic token with `base` instead of `_light`. Chakra ships its own `bg.*`, `fg.*`, `border.*` and `shadows.xs…2xl` with `_light`; the merge keeps both keys and Chakra's `_light` wins in light mode, so ours is silently ignored there.
- `bgGradient="linear(...)"` (the v2 string) renders nothing. v3 wants `bgGradient="to-br"` + `gradientFrom`/`gradientTo`; a radial wash has no shorthand, so write `backgroundImage="radial-gradient(...)"` (`F-C21`).
- `{colors.x.y}` resolves inside any raw CSS value and follows the color mode, even in a portal: `backgroundImage="radial-gradient(circle, {colors.bg.backdrop-glow}, transparent)"`. To paint one semantic color as a layer over `bg`, use a one-color gradient: `linear-gradient({colors.t}, {colors.t})`.
- Chakra's default `input`/`textarea` recipe has its own grey focus ring. A recipe that overrides only `base` loses to it: `fieldBase` is repeated inside `variants.variant.outline` with `focusVisibleRing: "none"`. Keep both. The same goes for the button `size` variants, declared only so the default stays `sm` (Chakra's is `md`).
- Chakra v3's `_groupHover` / `_groupFocusWithin` match the `group` **class**, not `role="group"`.
- `MenuItem` needs a unique `value`; without it, it can render and never fire `onClick`.
- `PinInput` takes an array with exactly `count` strings: `Array.from({ length: N }, (_, i) => pin[i] ?? "")`, read back through `valueAsString` (see `EmailVerificationPage`). A short array leaves `undefined` in the last boxes.

**The token contract:** `app/theme/tokenContract.spec.ts` checks that every semantic token has a light and a dark value that Chakra's defaults do not override; that no value or used palette is yellow/orange/amber; that color appears only in `status.*`, `chat.*`, `tag.*`, the live-device shadows and `input-error`; that a token has the same value in both modes only when it is listed in `SAME_IN_BOTH_MODES` (the `onInk` tones, the picture veil, the backdrop and rail family); that the main text and surface pairs (both primary buttons included) reach WCAG AA in both modes, and the rail icons and the unread dot 3:1 over the backdrop and the rail capsule, and every tag dot 3:1 on the surface and inside the gray chip; that every token named in `apps/web/src` and `packages/theme/src` exists; and that no app source outside `app/theme` writes a color literal (hex, `rgb()`, `hsl()`): a color is always a token. Write token names as literal strings (in a config map if needed), never as template strings, so the spec can see them. Prove a new assertion with a throwaway failing case first: this spec has passed while looking at the wrong files.

**The typography contract:** `app/theme/typographyContract.spec.ts` checks the two families (Inter for body and headings, Geist Mono only through `textStyle="mono"`), the loaded weights, that no call site sets `fontFamily`, and that no `fontSize` is a loose px/rem value (`16px` is the one exception).

**Static assets:** a file used by the app goes in `apps/web/assets/` and is imported through `@assets/...` (Vite fingerprints it; `index.html` uses the relative `./assets/...`). `apps/web/public/` is only for a URL that must not change: the API puts `${FRONTEND_URL}/pingo-icon.svg` in its e-mails. Before you move or rename a public file, search `apps/api` too, or the e-mails ship a broken image.

### Color Palettes

| Palette | Usage |
|---------|-------|
| `brand` | Not a ramp: only the `colorPalette` slots of the primary action (ink in light, paper in dark) |
| `neutral` | Text, borders, backgrounds: a pure gray (the prototype's `#0A0A0A` ink to `#FAFAFA` paper). `gray` is an alias, so stock Chakra parts match |
| `status.*` (own values) | Success green, error red, info blue and attention **violet** (`status.warning.*`), written as values in `semantic-tokens.ts`, not read from Chakra's ramps |

**Color means something.** The interface is black and gray; color marks a state or draws a conversation, never decoration. `status.success` is the only green. `status.info` is the only blue: live work, such as a device pairing or a message being sent, which in green would read as connected.

**Hard rule (user preference):** **NEVER use yellow, orange or amber tones.** Use `status.warning.*` (violet) for warnings, `status.error.*` (red) for errors, `status.success.*` (green) for success. This applies to backgrounds, borders, text, badges, icons, gradients — everywhere.

### Shadows

Surfaces are separated by a 1px border (`border.subtle`) and almost no shadow; elevation is for what floats. Each level of the scale is a hairline ring, a tight contact shadow and a soft ambient one. In dark mode the ring becomes a rim of light.

- **Scale:** `xs` to `2xl` (Chakra's own recipes read these too).
- **Surfaces:** `shadow.card` / `shadow.cardHover` (the `Panel`), `shadow.panel`, `shadow.lg`, `shadow.inner`, `shadow.control` (outline buttons and icon tiles), `shadow.solid` (the solid button's inner highlight), `shadow.segment` (the active chip of a segmented control).
- **Floating:** `shadow.drawer` (the drawer's open edge), `shadow.toast` (the ink chip at the bottom).
- **Pingo only:** `shadow.liveLow` / `shadow.liveHigh` (the two ends of the live-device glow).
- **Focus:** `outline`, `input-focus`, `input-error`.

Menus, popovers, dialogs, drawers, tooltips and selects get their surface, radius, elevation and motion from `packages/theme/src/foundations/slot-recipes.ts`: do not restyle them in a snippet or at a call site. An unknown shadow name renders nothing; `tokenContract.spec.ts` fails on it.

### Spacing

Chakra scale: `1` (4px), `2` (8px), `3` (12px), `4` (16px — standard gap), `6` (24px — section padding), `8` (32px — section margin).

### Responsive

Always responsive object syntax:

```tsx
<SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} gap={4}>
<Stack direction={{ base: "column", md: "row" }}>
<Text fontSize={{ base: "sm", md: "md" }}>
<Box display={{ base: "none", lg: "block" }}>
```

### Typography

Two families, self-hosted by `@pingo/theme/fonts`: **Inter** (variable, with optical sizing, for everything) and **Geist Mono** (400, 500) for machine text: IDs, tokens, URLs, secrets, code. Mono is reached only through `textStyle="mono"` (or `code`/`kbd`, which the global CSS sets), so never set `fontFamily`. The body tracks at `-0.011em` with Inter's `cv11`/`ss01`/`ss03` features. Hierarchy comes from size, weight and color; there is no italic (a deleted message is upright too). Pick a `textStyle` first; otherwise use a step of the rem scale (`fontSize="2xs"` 11px to `"4xl"` 28px), never px.

| `textStyle` | Use |
|---|---|
| `display` | The auth card title |
| `title` | Card, modal and section title |
| `sectionTitle` | The title in a `Panel`'s header band |
| `subtitle` | The supporting line under a title |
| `tab` / `tag` | A `PageTabs` label / a `Tag` chip |
| `body` / `label` | Reading text / emphasized text |
| `caption` | Secondary description |
| `overline` | Uppercase label: stat tile, column header |
| `numeric` | Numbers, phones, tokens, times (tabular digits). It sets no size: pair it with a `fontSize` |
| `numericLg` | The big number of a stat tile |
| `mono` | Geist Mono: IDs, tokens, URLs, secrets (`CopyField`, `SecretField`) |
| `bubble` / `bubbleMeta` | A message bubble's text / its time and ticks |

A form label takes its style from the app theme's `field` recipe, through the `Field` snippet.

Field text is `16px` on phones (`fieldBase`): below that, iOS Safari zooms the page when a field gets focus. Do not shrink it.

### Animations (`shared/constants/animation.ts`)

Hover, focus and state changes are short transitions on background, border, text color, shadow or opacity. On hover a card raises its elevation (`shadow.card` → `shadow.cardHover`) and stays where it is; a pressed button settles to 98%. (`SectionCard` still has an `isInteractive` lift; no screen uses it, so do not start.)

- **Entrances:** framer-motion, with `EASE_ORGANIC = [0.22, 1, 0.36, 1]`, `TRANSITION_SLOW` (300ms) and `TRANSITION_PAGE_SWAP` (400ms, auth cards). A route swap (`PageTransition`) leaves in 80ms and enters in 160ms, so a screen switch stays under 200ms. `EASE_ORGANIC` is typed as a 4-tuple because framer-motion 12 refuses a plain `number[]`. The shared components already animate in, so a screen rarely needs its own.
- **Floating layers, modals and drawers:** `pingo-pop-*`, `pingo-dialog-*`, `pingo-drawer-*` and `pingo-fade-*`, in `packages/theme/src/foundations/animations.ts`, through the slot recipes, on the `easings` tokens (`standard`, `exit`, `spring`, `glide`). The tab underline (`pingo-tab-in`) and a reaction (`pingo-reaction-pop`) use the same file.
- **Reduced motion:** `motionGlobalCss` (in the theme's global CSS) shortens every animation and transition to nothing under `prefers-reduced-motion: reduce`, and `AppProviders` wraps the app in `<MotionConfig reducedMotion="user">` for framer-motion. A looping GIF does not autoplay then: a GIF (video or image) and a moving sticker wait behind a still and a "play" button. Nothing needs its own switch, except a loop, which has no end to rest on: it states its still look under `_motionReduce` with `animation: "none"` (the live dot of `StatusBadge` keeps a soft steady ring; a typing dot sits at full opacity).
- **Sidebar:** the rail is fixed, so nothing in it resizes; `SlidingHighlight` moves the active tile and respects `prefers-reduced-motion`.
- **Route change:** `<PageTransition>`, a short cross-fade keyed by pathname.
- **Loops:** only for a live or pending state: `livePulse` (a connected device) and `statusBlink` (pairing, sending), declared as `keyframes` in `app/theme/index.ts`. The only other motion is the mascot's; do not add a decorative loop.
- **New transitions name their properties** (`transition="border-color 150ms ease"`), never `all`.
- MotionBox pattern: `const MotionBox = motion.create(Box)`. When the component also takes Chakra style props, re-type it — framer's `transition`/`style` and Chakra's collide — and narrow the component's own props the same way, or a `...rest` spread widens them again (see `SectionCard`):
  ```ts
  type MotionBoxProps = PropsWithChildren<
    Omit<BoxProps, keyof MotionProps> &
      Pick<MotionProps, "initial" | "animate" | "exit" | "transition" | "style">
  >;
  const MotionBox = motion.create(Box) as unknown as ComponentType<MotionBoxProps>;
  ```
- Quick actions reveal: the card carries `className="group"`, and the actions `opacity={{ base: 1, md: 0 }} _groupHover={{ opacity: 1 }} _focusWithin={{ opacity: 1 }} transition="opacity 0.15s ease"` — always visible on touch, and reachable by keyboard
- Refetching list: `<Box opacity={isFetching ? 0.6 : 1} transition="opacity 150ms ease">`

---

## Reuse-First Catalog

### Layout & Page-Level UI (`shared/components/ui/`)

| Component | Purpose |
|-----------|---------|
| `PageHeader` | The ONE page header: a 56px band with an `icon` tile (required), an optional `parent={{ label, to }}` breadcrumb, `title`, `description`, `count`/`countLabel` pill, `actions` and `primaryAction` — use it on every list/detail page; never hand-roll a title row |
| `SectionCard` | Content section (variants: `default` / `sunken`) |
| `InlineSelect` | Borderless select that sits inside another control's chrome (it relies on that chrome's `_focusWithin` for its focus ring). `variant="menu"` when the options have icons. No screen uses it today (only the Style guide) |
| `DeviceTypeIcon` | Which API a device uses: the WhatsApp glyph, with a seal for the official API. Neutral color, always named (`showLabel` shows the name) |
| `ProgressBar` | How much of a known amount of work is done (an upload) |
| `StatusBadge` | The pill (`.pl`): a tone dot and a label. `isLive` rings the dot (a connected device), `isPending` blinks it, `hideDot` drops it |
| `Tag` | The small gray chip (`.tag`), with an optional icon and an optional × (`onRemove`, an active filter) |
| `ChatAvatar` | Who a conversation is with (`.av`): the photo (lazy), else the initials, a group glyph, or a person glyph with no name; `lg` (52px, the details drawer), `md` (36px, a list line) or `sm` (28px, a header); an optional channel seal at the corner (`channelLabel` names it: "WhatsApp · Vendas"). The picture itself is hidden from screen readers: the name is always written beside it |
| `EmojiPicker` | An icon button that opens a grid of common emojis (a `group`; arrows, Home and End move, Enter or a click picks): the composer inserts the choice at the cursor |
| `CountBadge` | A count: `solid` (ink, unread) or `subtle` (gray, beside a tab); caps at `max` (`99+`); draws nothing at zero |
| `SegmentedControl` | The segmented control (`.seg`) as a `radiogroup`: arrows, Home and End move the choice; icon-only options keep their label as the name. `variant="grid"` lays tiles three a row (`.tyg`); `variant="card"` draws option cards (`.ocard`) with a `description` or a `preview` and a radio dot (the theme and the text size in Configurações) |
| `PageTabs` | The underlined tabs of a page (Chakra `Tabs`, automatic activation): icon, gray count, a red alert dot; optional panel children |
| `Panel` | The panel (`.panel`): surface, hairline, 14px radius, `shadow.card`, and an optional header band (icon, `sectionTitle`, description, actions) |
| `DataTable` | The table with a fixed header (`role="table"`): grid columns, a selected row with an ink bar (said in words to a screen reader: `aria-selected` belongs to a `grid`, not a `table`), a row that opens on click/Enter/Space (`onRowHover` warms what it opens), actions revealed on hover and focus, `groups` (labelled `rowgroup`s with a count), an `empty` slot, a `footer` after the last row inside the scroll (the load-more sentinel of a long list), a `minWidth` below which it scrolls sideways |
| `AppDrawer` | The side panel on the right (Chakra `Drawer`): title, close, body, footer split by a hairline |
| `CopyField` | A read-only value with a copy button (`.cf`, `md`; `.tcopy`, `sm`): the button turns into a check and a live region says it was copied; a refused clipboard is said in a short line under it |
| `InfoRow` | Label/value row inside a section |
| `Notice` | Tinted box for something the user must know where they are (`warning` / `error` / `info`, optional title) |
| `EmptyState` | Plain empty state: icon, title, description, CTA |
| `segmented.ts` | `segmentedTrack` and `segmentedItem(isActive)`: the look of every segmented control (`SegmentedControl`, `ColorModeToggle`, `LanguageSelector`) |
| `ActionMenu` | Dropdown 3-dot menu. `triggerLabel` names it ("Ações de Vendas"); in a table row, `placement={rowMenuPlacement(index, count)}` (`shared/utils/menuPlacement.ts`) opens the last two rows of a run upward, by position and never by measurement |
| `ConfirmDialog` | Confirmation before a destructive action (`role="alertdialog"`). `finalFocusEl` names where the focus goes back when the trigger is gone (a menu item): the button that opened the menu |
| `AppModal` | Standard modal wrapper (header + body + cancel/primary footer). `titleIcon` puts a logo before the title; `hideFooter` drops the footer when the body itself is the way forward (a list of options) |
| `SaveButton` | Save with isDirty/isSaving |
| `CopyButton` | Copy-to-clipboard with a success toast |
| `FilterBar` | The list filter row: search icon, query, clear affordance and an optional `trailing` control. `size="sm"` (32px) sits in a `PageHeader`; `searchLabel` names the input when the placeholder is only a hint |
| `FilterMenu` | A page-header filter (`.fbtn`): an outline button with a radio menu; while a choice other than "all" is on, the button names it and carries an ink edge |
| `DayRangeCalendar` | A range of days on a month (Chakra `DatePicker`, inline) to sit inside a filter menu: first click starts, second closes, nothing after today. Days are `YYYY-MM-DD`; `shared/utils/dayRange.ts` turns them into the instants an API filters by (the browser's own midnights) |
| `DetailPageGuard` | Loading/error/not-found wrapper for detail pages |
| `ColorModeToggle` | Dark/light segmented control (`shape="pill"` on the auth screens) |
| `toaster` (`components/ui/toaster.tsx`) | The bottom notice: an ink chip whose tone is only its icon color (`status.*.onInk`); reached through `useNotify` |
| `LanguageSelector` | Locale switch (pt-BR / en / es) |
| `GlobalErrorBoundary` / `RouteErrorBoundary` | Root and per-route render-error boundaries |

Fields (`shared/components/forms/`) add `SecretField` (a token or a webhook secret behind dots in mono, with an eye; never autofilled) and `NumberField` (the numeric stepper, two stacked arrows); skeletons add `TableSkeleton` (the `DataTable` rhythm) and `ChatListSkeleton` (the inbox lines). The `menu` snippet has `MenuCheckboxItem` for a multiple choice inside a menu (the inbox's devices).

### Message bubbles (`shared/components/chat/`)

`ChatBubble` draws one `ChatMessageDTO` of any kind; `resolveBubbleKind` decides how (a GIF is a looping video or image, a voice note an audio, a person's choice an `interactive` with a `reply`, a story reply a text with a context, Instagram's heart a text that is only "❤️"). The caller passes the chat's device type as `channel` (`ChatDTO.type`): only on Instagram is that text a heart. A message that cannot be read (`content: null`) or of a type the build does not know is drawn as unsupported (or as its text, when it has one). Its parts (`BubbleBody`, `BubbleMeta`, `BubbleQuote`, `BubbleMedia`, `BubbleSticker`, `BubbleAudio`, `BubbleDocument`, `BubbleLocation`, `BubbleContacts`, `BubbleActions`, `BubbleReactions`, `BubbleFailure`, `BubbleMediaState`, `MediaViewer`, `InstagramContextCard`) and `ChatDaySeparator` are used through it. What only a module knows comes in as props: the file's URL (`mediaSrc`) and where the API has it (`mediaStatus`, `MessageMediaDTO.status`), the post picture (`previewSrc`), the quoted message (with `onOpen` when the conversation can go to it), the wording of an error (`errorText`) and the retry. `toolbar` puts a node beside the bubble (the row becomes a hover `group`, the node on the side away from the edge); `BubbleQuote` takes a `label` in place of the author's name.

The actions of a message are `MessageActionBar` (`.mact`, the `toolbar` of a stored bubble): react, reply, and a menu with reply, react, copy and one delete per scope passed, each only when passed; the stop of Tab stays on a button that is still there when fewer are offered. It is one stop of Tab (`role="toolbar"`, roving `tabIndex`; arrows, Home and End), shows on hover and on `:focus-within`, always under `(hover: none)` (touch), and stays while its picker or menu is open; Esc closes a layer and the focus goes back to its button. `ReactionPicker` is a `toolbar` of `aria-pressed` buttons (arrows move, never pick; ours is pressed and takes the focus when it opens); `sameEmoji` compares two emojis without the variation selector WhatsApp drops. `ReplyChip` is the "Respondendo a…" above the composer: the quote as the bubble will show it, and a button that drops it.

A picture's box (photo, video, GIF) takes its shape from the `width`/`height` the channel told (`mediaAspectRatio`: 232px wide, between 120 and 320px tall), else the prototype's 150px tile; a sticker is a 128px square; so a line is measured once and never jumps when its file arrives. Only the QR code connector captures those sizes; Meta (official, Instagram) sends none, so those pictures use the tile. A file is read at `GET /media/:id` whatever its status but `unavailable` (one still being copied, or whose copy gave up, is read live from the channel); `useMediaLoad` turns the element's `error` and the status into a state: `preparing` (it failed while `pending`: the `media.updated` that ends the copy tries it again, and a retry is offered in case that news never comes), `failed` (a retry) or `unavailable` (said, nothing to try), drawn by `BubbleMediaState` in the box the picture would take; `MediaStateAnnouncer` (a polite live region) says only how a `preparing` ended (ready, or did not load). A photo, a GIF, a video or a sticker opens on click or Enter in `MediaViewer` (an `AppModal`: Esc closes it and the focus goes back to the picture; a video plays there with its controls; a download link), which Chakra's dialog mounts only while open, so a file that failed there is tried again on the next opening; the bubble keeps it at one place of its tree, so it stays open when the thumbnail changes state. The audio player plays one audio at a time on the page (one that leaves the list's window stops), fills its waveform as it plays, and the waveform is a native range slider (arrows, Home, End) once the length is known (from the channel or from the file's metadata). A list message's button shows its sections and options, read-only, below it (`aria-expanded`). A document or an audio the channel no longer has says so. WhatsApp's `*bold*`, `~strike~` and code are read into plain data (`whatsAppText.ts`) and drawn as elements around text nodes (never markup), except on Instagram; `_italic_` is drawn as emphasis without a slant. Only an `http(s)` link in a message is ever opened (`safeHref`), in a new tab; a file's address reaches a `src` or an `href` only as an app path, an `http(s)` URL or a `blob:` (`safeMediaSrc`). A contact card without `phones` shows the first `TEL` of its vCard.

**Rule:** check this catalog **before** creating any new shared UI. Duplication is a defect.

**Styleguide:** the pieces above, the fields and every bubble kind (light and dark side by side, through Chakra's `<Theme appearance>`) render in their main states (all but `DetailPageGuard`, the native `InlineSelect` and the two error boundaries) on the DEV-only route `/dev/styleguide` (`modules/development`, mounted only when `import.meta.env.DEV`; a production build that bundles it fails — `frontend-modules.md` § 2.4). A new or changed shared primitive gets a spot there, and the visual baselines in `e2e/tests/design-system/` get updated in the same change. A look that resembles an existing piece becomes a variant of it, not a copy (`F-H33`). Interactive primitives without a unique semantic selector carry a `data-cy` (the app's test-id attribute; the list is in `e2e.md`).

**Custom button variants:** the recipe's `danger`, `dangerOutline` and `quiet` (the bare icon tool, `.ib`) variants are not in Chakra's generated types, and every recipe variant paints explicit tokens regardless of `colorPalette` — on a `Button` it has no effect (`colorPalette="red"` renders black), so never use it to signal danger. A destructive primary action uses `variant={"danger" as "solid"}` (see `ConfirmDialog`, pinned by `AppModal.spec.tsx`); a destructive secondary action uses `variant={"dangerOutline" as "outline"}` (see `DeviceDetailPage`). The cast only bridges the missing typegen.

### Mascot (`@pingo/theme/mascot`)

`PingoMascot` draws the product's character everywhere: an animated SVG whose eyes follow the cursor, with states (`idle`, `thinking`, `speaking`, `happy`) and random quirks while idle. Below about 40px use `crop="face"`; use `animated={false}` where it repeats in a list. It stays still under `prefers-reduced-motion`. It is decorative (`aria-hidden`), so the text or link around it carries the name. Its orange beak, feet and eyes are part of the illustration, the one exception to the color rules: never reuse those colors in the interface. The favicon and the e-mail icon are generated from it by `pingoIcon.spec.tsx` (`yarn vitest run pingoIcon -u`).

### Skeletons (`shared/components/skeletons/`)

`TableSkeleton`, `ChatListSkeleton`, `DetailPageSkeleton` (`profile` / `two-column` / `single`), `EntityCardSkeleton`, `FilterBarSkeleton`, `SectionCardSkeleton`. Shell-level: `AppShellSkeleton` (the `ProtectedRoute` state while the session resolves — the same `ShellFrame` and rail) and `RouteContentSkeleton` (the route `Suspense` fallback; it fades in after a CSS delay, so fast loads never flash it).

### App shell (`shared/components/layout/`)

`AppShell` is exactly the screen (`100dvh`, `overflow: hidden`) on every width: `ShellFrame` paints the dark backdrop (`bg.backdrop` and a glow) and puts the rounded content panel (`bg.shell`) on it. The page never scrolls; `main` (`data-app-scroll`) is the only scroll root, so use it, not `window`, for scroll logic. `PageTransition` brings it back to the top once the old page has faded out. `main`, the shell's content and the transition are flex columns that grow, so a page that must fill the panel (the inbox) takes `flexGrow={1}` with `flexBasis="0px"` and a `minH`, never a `calc(100dvh - …)`. `ShellFrame` marks itself `data-app-shell` and `data-layout="wide" | "narrow"`, and `app/theme` reads that to place the toasts over the panel, above the bottom bar on a phone. `AppShellSkeleton` uses the same frame.

From 900px (`WIDE_SHELL_QUERY`, `RAIL_WIDTH` in `shared/constants/layout.ts`) `AppRail` sits on the backdrop beside the panel: the logo, the items in a capsule, and `AccountMenu` at the bottom. The active item is a tab of the panel's color that slides to it (inverted corners, no motion under `prefers-reduced-motion`). Names show in a tooltip on hover and on keyboard focus, and stay in the accessibility tree. Below 900px the rail goes away and `MobileBottomNav` takes the same items under the panel, with `AccountMenu` at its end. Both navs carry `aria-current="page"` on the item of the route and move with the arrow keys (`useArrowKeyFocus`, with Home and End). `UnreadDot` marks Conversas while a chat is unread: the shell takes `hasUnread`, and `app/router` feeds it from `useInboxSummary` (the conversations module): `GET /chats/summary`, read again when the live stream says a message came or a chat changed, when it drops, when it comes back, every 30 s while it stays down (the provider's fallback, its only poll), and on window focus.

`AccountMenu` is the avatar menu: who is signed in, Configurações, the theme, the language (a radio group, `useChangeLanguage`), Sair and the build version.

`PageHeader` is the band at the top of every page: it bleeds to the panel's edges and sticks to the top of `main` while the page scrolls under it.

Navigation lives in one file, `navigation.ts` (`navigationItems` and `activeNavigationIndex`). The route animation is `shared/components/animations/PageTransition`.

---

## Naming Conventions

| Type | Pattern | Example |
|------|---------|---------|
| Component | `PascalCase.tsx` | `DevicesTable.tsx` |
| Props | `{Component}Props` | `DevicesTableProps` |
| Hook | `use{Name}.ts` | `useDevices.ts`, `useChannelSend.ts` |
| Entity | `{Entity}.ts` | `Device.ts` |
| Repo interface | `{Entity}Repository.ts` | `DeviceRepository.ts` |
| Repo impl | `Http{Entity}Repository.ts` | `HttpDeviceRepository.ts` |
| Page | `{Feature}{Action}Page.tsx`, or `{Feature}Page.tsx` when there is only one | `DevicesListPage.tsx`, `DeviceDetailPage.tsx`, `TemplatesPage.tsx` |
| i18n namespace | `{feature}.json` | `devices.json` |
| Constants | `UPPER_SNAKE_CASE` | `TRANSITION_SLOW` |

**Prefixes:** `use` (hooks), `on` (callback props: `onSubmit`, `onChange`), `handle` (internal handlers: `handleSubmit`), `is`/`has` (booleans: `isLoading`, `isDirty`, `hasErrors`).

**TypeScript:** interfaces for objects + props; types for unions/intersections/aliases; **no `any`** (use `unknown` and narrow); strict mode (no implicit any).

---

## Tests

- **Unit / component (Vitest + jsdom):** co-located `*.spec.ts(x)` next to the source (`yarn workspace @pingo/web test`). Render through `renderWithProviders` (`src/test/render.tsx`), with the interface in pt-BR (`src/test/setup.ts`). Cover pure utils, hooks, and component logic; mock at the repository boundary. Stub `httpClient` itself only to test code below that boundary (`HttpAuthRepository.spec.ts`) or the dev module, which has no registry in `core/di`. A red `yarn test` blocks the PR.
- No `__tests__/` folders — colocation is the convention.
- **E2E (Playwright):** in `apps/web/e2e/`. `/finish-task` runs it only when `apps/web/**` changed; CI runs it on every PR. Everything about it is in `e2e.md`.

Vitest traps:
- **A browser API that jsdom lacks is stubbed in `src/test/setup.ts`.** `PointerEvent` is one: without it every assertion passes and the run still exits with an error, thrown from a blur handler. `window.matchMedia` is a plain function there, not a `vi.fn()`, so `vi.clearAllMocks()` cannot empty it.
- **Node's own `localStorage` hides jsdom's**, so `vitest.config.ts` runs the workers with `--no-experimental-webstorage`. Keep that flag.
- **A v3 dialog opens one tick later:** `await screen.findByText(...)`, not `getByText`.
- **`PinInput` renders one extra hidden input:** select the visible boxes with `input[data-part="input"]`.
- **jsdom computes no colors.** To pin a Chakra style, read the rules emotion injected for the element's `css-*` class (`injectedCssFor` in `AppModal.spec.tsx`). Recipe styles sit in `@layer recipes` and any style prop beats them, so switch the `variant` instead of spreading color props.
- **To look at a screen in a browser,** sign in with the dev quick login or with the Playwright storage state instead of typing a password, and check light/dark on desktop and phone.

---

## Adding a New CRUD Module — Order of Operations

1. **Wire contract, then entity type** — add the DTOs to `packages/shared-types`, then alias them in `modules/{feature}/domain/entities/{Entity}.ts`
2. **Repository interface** — `modules/{feature}/domain/repositories/{Entity}Repository.ts` (name the methods after the domain action)
3. **HTTP repository** — `modules/{feature}/infrastructure/repositories/Http{Entity}Repository.ts`
4. **DI registration** — add to `core/di/repositories.ts`
5. **Query keys** — add namespace to `core/query/queryKeys.ts`
6. **Module hooks** — `modules/{feature}/presentation/hooks/use{Entities}.ts`: one `useQuery` per resource key plus its mutations. Every `useQuery`/`useMutation` lives here, never inline in a page (`F-H29`)
7. **List page** — `presentation/pages/{Feature}ListPage.tsx` (`PageHeader` with `FilterBar`/`FilterMenu` + a `Panel` holding a `DataTable` + `TableSkeleton` + `EmptyState`)
8. **Create modal** — `presentation/components/Create{Entity}Modal.tsx` (`AppModal` + `useFormState` or RHF)
9. **Detail page** — `presentation/pages/{Feature}DetailPage.tsx` (`DetailPageGuard` + `SectionCard`/`Panel`; each editable panel owns a `useFormState` and a `SaveButton`)
10. **Route paths** — add to `app/router/RoutePaths.ts`
11. **Router** — a `<Route>` under `ProtectedLayout` in `AppRouter.tsx`, with the page as a `lazyWithRetry()` chunk
12. **i18n** — create `shared/i18n/locales/{pt-BR,en,es}/{feature}.json`; register the namespace in `shared/i18n/index.ts` and in `locales/{en,es}/index.ts`
13. **Sidebar** — add the nav item to `shared/components/layout/navigation.ts` (the label key lives in `common`, `nav.*`)
14. **Barrel** — `modules/{feature}/index.ts` (MANDATORY): named exports of what another module or `app/` reads
15. **E2E** — the module's flows per the coverage rubric in `e2e.md`

**Canonical reference:** `modules/devices/` is the most complete module (list + detail + modals + action hooks) — copy its shape.

**Cross-reference:** see `.claude/patterns/code-review-checklist.md` for what gets flagged in review.
