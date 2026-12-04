# Backend Architecture — Canonical Lifecycle (Authority)

**This document is the single source of truth for how a backend request flows from HTTP to database and back.**

Every backend skill (`/backend`, `/fullstack`, `/ai-backend`, `/architect`, `/code-review`, `/test`) MUST defer to this document. If a skill contradicts this file, this file wins. If you discover a divergence between this file and the actual code, update this file (PR + reviewer approval) — never let the skills drift.

> **Where a file goes is not in this doc.** Folder structure, file suffixes, module
> list, `core/` and `shared/`, the dependency law and the comment policy live in
> [`backend-modules.md`](./backend-modules.md), which wins on any path. This doc owns
> **how** code is written: the request lifecycle and the patterns of each layer. Paths
> below follow that structure (`modules/<m>/...`).

---

## Stack

- **Runtime:** Node 26 (`.nvmrc`, `engines >=26.13.0`; tsx in dev, tsc + node in prod)
- **HTTP:** Express 4
- **DB:** PostgreSQL + Prisma 7 (`@prisma/adapter-pg`)
- **DI:** tsyringe, always with explicit `DI_TOKENS`
- **Validation:** Zod 3
- **Queue:** BullMQ 5 + its own Redis, over rows in Postgres (§ Queues)
- **WhatsApp:** the Go connector (`apps/connector`, `connector.md`) behind `IWhatsAppGateway`, off unless `WHATSAPP_ENABLED=true`
- **Logger:** Pino through `ILoggerProvider` — never `console.*`
- **Errors:** `AppError` hierarchy; reporting through the error-reporter facade (Bugsnag behind it, see `bugsnag.md`)
- **i18n:** i18next (pt-BR primary, en, es)
- **Wire contract:** `@pingo/shared-types`, shared with the web
- **Tests:** Vitest 3.2 (globals)

---

## Canonical Request Lifecycle

For `POST /devices` (the real flow — `modules/devices`):

1. `modules/devices/infrastructure/route/device.routes.ts` → router matches verb/path (mounted at `/devices` by `core/http/routes/index.ts`, behind the global limiter, CSRF and `userRateLimit`)
2. `authMiddleware()` — verifies the JWT from the `pingo_at` cookie, loads the user, attaches `req.auth = { userId, accountId, language, scope? }`
3. `validateRequest({ body: RegisterDeviceDTOSchema })` — Zod parse; on failure throws `ValidationError`
4. `asyncHandler(controller.register.bind(controller))` — wraps async to forward rejections to error middleware
5. `DeviceController.register(req, res)` — `container.resolve(RegisterDeviceUseCase).execute(req.auth.accountId, req.body)`
6. Use case: validates preconditions (unique name per account) → calls the repository → triggers side effects (domain events, cache eviction) → returns response DTO
7. `CachedDevicesRepository` (decorator) → `PrismaDevicesRepository.create()` → `toEntity()` → returns domain entity
8. Controller responds: `res.status(201).json({ ok: true, data: result })`
9. Any thrown error → `errorHandlerMiddleware` → translates via i18n → `{ ok: false, error: { message, code, details? } }` with the right HTTP status

---

## Patterns by Layer

### Entity (`modules/<m>/domain/entity/<x>.entity.ts`)

```typescript
// Illustrative — mirror `modules/devices/domain/entity/device.entity.ts` for the exact props.
export interface DeviceProps {
  id: string;
  accountId: string;
  name: string;
  identifier: string | null;       // the paired WhatsApp number — null until pairing
  status: DeviceStatus;            // value object: modules/devices/domain/value-object/device-status.ts
  webhookSecret: string | null;    // per-device HMAC secret — returned exactly once, never re-exposed
  webhooks: DeviceWebhooks;        // one URL per event (null = unset)
  lastConnectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export class Device {
  private readonly props: DeviceProps;
  constructor(props: DeviceProps) { this.props = props; }

  get id(): string { return this.props.id; }
  get accountId(): string { return this.props.accountId; }
  get name(): string { return this.props.name; }
  // ... one getter per field

  public toJSON(): DeviceResponseDTO {   // wire DTO from @pingo/shared-types
    return { id: this.id, name: this.name, /* ... */ };  // never the webhookSecret
  }
}
```

**Rules:** immutable props, private; only getters; `toJSON()` controls serialization and is typed with the response DTO from `@pingo/shared-types` (the web consumes the same type; status/type unions and `DeviceWebhooks` are re-exported from the package, and a `*-status.spec.ts` pins each union to its Prisma enum; each request Zod schema is pinned to its DTO with `expectTypeOf<z.input<typeof Schema>>()` in the `*.dto.spec.ts`, see § Wire contract) — and a projection with a DIFFERENT exposure gets its own named method instead of a flag (`ApiToken.toMetadata()` hides the hash; never a `toJSON(includeSecret)`); no business behavior in entities (use cases own logic) — derived read-only getters over own state (`user.isActive`, `device.isConnected`) are fine and preferred over `status === "ACTIVE"` literals in use cases; nested relations as `Xxx[]` of IDs or nested entities.

### Repository Interface (`modules/<m>/domain/repository/<x>-repository.interface.ts`)

```typescript
export interface CreateDeviceData { accountId: string; name: string; webhookSecret: string; }
export type UpdateDeviceWebhooksData = Partial<DeviceWebhooks>;   // null clears a URL, absent leaves it

export interface IDevicesRepository {
  // ── Tenant-scoped (request-driven, R1) — accountId FIRST ──────────────
  findById(accountId: string, id: string): Promise<Device | null>;
  findByName(accountId: string, name: string): Promise<Device | null>;
  list(accountId: string): Promise<Device[]>;
  create(data: CreateDeviceData): Promise<Device>;
  updateWebhooks(accountId: string, id: string, webhooks: UpdateDeviceWebhooksData): Promise<Device>;
  delete(accountId: string, id: string): Promise<void>;

  // ── System-triggered (no tenant scope; keyed by PK) — documented, never reachable from a user request
  findByIdInternal(id: string): Promise<Device | null>;
  countInternal(): Promise<{ total: number; connected: number }>;
}
```

**Rules:** every **request-driven** method takes `accountId` first (multi-tenancy — R1) and returns `null` on a miss (the use case turns it into `NotFoundError`, R3); **system-triggered** methods (socket events, the `/health` aggregate, cron) are suffixed `*Internal`, documented in the interface, and never reachable from a user request; `Create*` has required fields; `Update*` is all-optional with `| null` for clearable fields; a paginated list returns `{ data, total }`.

### Prisma Repository (`modules/<m>/infrastructure/repository/prisma-<x>.repository.ts`)

```typescript
@injectable()
export class PrismaDevicesRepository implements IDevicesRepository {
  private toEntity(row: DeviceRow): Device {
    return new Device({
      id: row.id,
      accountId: row.account_id,
      name: row.name,
      status: row.status,
      identifier: row.identifier,
      webhookSecret: row.webhook_secret,
      webhooks: { /* one column per event → one field */ },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  async findById(accountId: string, id: string): Promise<Device | null> {
    try {
      const row = await prisma.device.findFirst({
        where: { id, account_id: accountId },   // + `deleted_at: null` on soft-deletable tables (user, account)
      });
      return row ? this.toEntity(row) : null;
    } catch (error) { throw mapPrismaError(error); }
  }
}
```

**Rules:** `@injectable()`; private `toEntity()` (snake_case → camelCase); a private `includeRelations` getter for a reusable join shape (with soft-delete on relations) when the entity has any; **every** Prisma catch → `mapPrismaError(error)`; soft-delete = `update({ deleted_at: new Date() })`, never physical, on user-facing records (`user`, `account`, …) — the documented exception is `device`: a deleted pairing is physically removed together with its Signal keys (`auth_key` cascades), because a stale session must not linger; `account_id` (+ `deleted_at: null` where the column exists) on every request-driven read; `prisma.$transaction` for multi-table writes; `Promise.all([findMany, count])` for paginated reads. A cache-aside decorator (`CachedDevicesRepository`, `CachedUserRepository`) wraps the Prisma repo when reads are hot:

- **Evict after the write**, on every method that changes the row. A concurrent reader can still put the old row back, so a stale value lives for at most one TTL. Keep the TTL short on anything that revokes access or changes a webhook URL. A create needs no eviction, because its id was never read; give a create that starts updating an existing row one.
- **Cache only what the inner read may return.** The wrapped read must filter `deleted_at: null`, otherwise a deleted row is cached and served as live.
- **The codec round-trips every field**, secrets included (`webhookSecret`, the password hash). Dropping one makes a cache hit behave differently from a miss. This trusts Redis as an internal store, so never log a cached value and never share that Redis with another app.
- **An entry keyed by id alone is checked against the caller's `accountId` after the read** (`CachedDevicesRepository.findRef`). That check is the tenant scope on a hit, so never remove it.
- **Never cache a shape another process writes.** The device's status is written by the connector, so `CachedDevicesRepository` caches only `DeviceRef` (id, account, type), which changes only when the device is deleted; every deletion path evicts it, including the official and Instagram ones in their own modules (`deviceRefCacheKey`).
- **A signed link is cached by its storage key** (`shared/util/cached-inline-url.ts`), for less than it lives: a new file is a new key, so nothing is evicted, and the key is reached only through a read scoped by account.

### Use Case (`modules/<m>/application/use-case/<feature>/<action>-<x>.use-case.ts`)

```typescript
@injectable()
export class GetDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository) private readonly devicesRepo: IDevicesRepository,
  ) {}

  async execute(accountId: string, id: string): Promise<DeviceResponseDTO> {
    // 1. Scoped read — a device of another account resolves to null (R1)
    const device = await this.devicesRepo.findById(accountId, id);
    // 2. Miss → NotFoundError, never ForbiddenError (R3)
    if (!device) throw new NotFoundError("Device not found", undefined, ErrorCodes.DEVICE_NOT_FOUND);
    // 3. Side effects (queue, domain event, cache eviction) — after a successful mutation, when any
    // 4. Return response DTO (never raw entity)
    return device.toJSON();
  }
}
```

**Rules:** one operation per use case, in this order: preconditions (typed errors with `ErrorCodes`) → mutation through the repository → side effects (event, queue, cache eviction, file cleanup) → response DTO, never the raw entity; `@injectable()` + `@inject(DI_TOKENS.X)` for **all** deps — including concrete classes (the dev runtime `tsx` does not emit `design:paramtypes`, see `backend-modules.md` §5); receives validated DTOs, returns response DTOs; **never** touches `Request`/`Response`; throws `AppError` subclass with `ErrorCodes`; queues background jobs **after** successful mutations — except a job the mutation must never lose: queue it first with a deterministic `jobId`, abort the mutation if the queue is down, and make the job retry until the mutation it depends on is visible; evicts caches immediately after writes; the write-before-send contract for anything that leaves the process (persist the outbox row, **then** call the gateway/webhook — the id in the 202 must already be committed); use CAS for state transitions with concurrent access; use `safeS3Delete()` for file cleanup (idempotent).

- **Mutually exclusive inputs are a discriminated union**, with `?: never` on the side that must be absent. Two optional fields plus a `!` let a caller pass neither.
- **Many variants of one flow share one use case.** Every surface (dashboard, REST, MCP) sends through `SendMessageUseCase`, so a rule written there holds for all of them. A variant is one more member of `OutgoingMessage`; `toContent` maps it to the fields the connector reads.
- **A rule checked by concurrent requests is enforced by the database.** A read followed by a write lets two requests pass together. The first-contact limit counts and inserts under a lock on the device; a status change is a compare-and-set that returns whether it won.
- **A replay is compared by a hash of what was asked** (`request_hash`), never of what was resolved from it: the same request stays the same even if WhatsApp now answers differently.

### DTO — Zod (`modules/<m>/application/dto/<x>.dto.ts`)

```typescript
export const RegisterDeviceDTOSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

const webhookUrlField = z.string().trim().url()
  .refine((v) => /^https:\/\//i.test(v), { message: "Webhook URL must use https" })
  .nullable().optional();                         // null = clear, omit = unchanged

export const UpdateDeviceWebhooksDTOSchema = z.object({
  onMessageStatus: webhookUrlField,
  // ... one key per event
}).strict();

export type RegisterDeviceDTO = z.infer<typeof RegisterDeviceDTOSchema>;
export type UpdateDeviceWebhooksDTO = z.infer<typeof UpdateDeviceWebhooksDTOSchema>;
// The response type (DeviceResponseDTO) comes from @pingo/shared-types.
```

**Reuse first:** `UuidParamSchema` from `shared/dto/common.dto.ts` for every `/:id` route param. **No custom messages on Zod checks** (`.uuid("…")`, `.min(1, "…")`): a schema-level message overrides the per-request error map that localizes validation errors (`validate-request.middleware.ts`) — the plain check is what makes `validation:string.uuid` apply. Always `.trim()` strings; use `z.coerce.date()` for date strings, `z.coerce.number()` for query numerics; nullable+optional means `null` clears and omit means unchanged. A validator for a value the client picked from a list must accept **everything** that list returns. Check its shape, not an assumed narrow id format (the group JID is `/^[^@\s]+@g\.us$/`).

### Controller (`modules/<m>/infrastructure/controller/<x>.controller.ts`)

```typescript
export class DeviceController {
  async register(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(RegisterDeviceUseCase);
    const result = await useCase.execute(req.auth.accountId, req.body);
    return res.status(201).json({ ok: true, data: result });
  }
}
```

**Rules:** thin (resolve + delegate + envelope); auth via `req.auth.{userId,accountId,language,scope?}` (session) or `req.apiAuth.{accountId,tokenId}` (public token API); **never** put business logic here; **never** catch errors (let them bubble to error middleware).

### Route (`modules/<m>/infrastructure/route/<x>.routes.ts`)

```typescript
const deviceRoutes = Router();
const ctrl = container.resolve(DeviceController);

deviceRoutes.use(authMiddleware());                            // every device route is session-guarded

deviceRoutes.post("/",
  validateRequest({ body: RegisterDeviceDTOSchema }),
  asyncHandler(ctrl.register.bind(ctrl)));

deviceRoutes.get("/",
  asyncHandler(ctrl.list.bind(ctrl)));

deviceRoutes.get("/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(ctrl.getById.bind(ctrl)));

deviceRoutes.patch("/:id/webhooks",
  validateRequest({ params: UuidParamSchema, body: UpdateDeviceWebhooksDTOSchema }),
  asyncHandler(ctrl.updateWebhooks.bind(ctrl)));

export { deviceRoutes };
```

Register in `core/http/routes/index.ts`: `router.use("/devices", deviceRoutes)`. Declare `/bulk`-style literal routes **before** `/:id` to avoid conflicts (`B-M3`).

**Middleware order:** `authMiddleware()` (or `apiTokenAuthMiddleware()` on `/api/v1/*`, or a scoped variant such as `emailVerificationAuthMiddleware()`) → `validateRequest({ params?, query?, body? })` → upload (when handling files) → `asyncHandler(handler)`. Rate limiters: the global one in `app.ts`, `userRateLimit` in the aggregator after `/auth`, `authRateLimit` on each credential route of `auth.routes.ts`, and the per-token one inside the `/api/v1` router (`publicRateLimit` exists for the first unauthenticated public route, but no route uses it yet). Call every middleware factory (`authMiddleware()`, not `authMiddleware`). Mounting the factory itself hangs every request and never applies the guard (`B-C14`).

### Dependency Injection (`modules/<m>/<m>.module.ts`)

```typescript
export function registerAccountModule(container: DependencyContainer): void {
  container.registerSingleton<IApiTokenRepository>(
    DI_TOKENS.ApiTokenRepository,
    PrismaApiTokenRepository,
  );
}
```

**Rules:** every token lives in `core/container/tokens.ts`; every class of a module is registered in that module's `<m>.module.ts`; `core/container/index.ts` calls the `register<Module>Module` functions, then registers the generic providers, the WhatsApp gateway (Baileys or the disabled no-op, by `WHATSAPP_ENABLED`) and the config values; singletons only; use cases are not registered — controllers resolve them per request with `container.resolve(UseCase)` — unless they hold state, like `DrainOutboxUseCase`. Application code reads config through `DI_TOKENS.AppConfig`, never by importing `@core/config`. Never `@inject("String")` or `resolve("String")`. A new middleware factory captures its singletons once, when it is created. Both current auth guards still resolve them on every request; don't copy that. See `backend-modules.md` §5 for why the explicit token matters.

---

## Cross-Cutting Concerns

### Auth context

`authMiddleware()` populates `req.auth = { userId, accountId, language, scope? }` (session JWT in the `pingo_at` cookie). `apiTokenAuthMiddleware()` populates `req.apiAuth = { accountId, tokenId }` on the public `/api/v1/*` surface (`pgo_` Bearer token, SHA-256 matched against the stored hash). Treat them as guaranteed inside any route after the middleware runs. Never trust a client-supplied `accountId` — always read the tenant from `req.auth.accountId` / `req.apiAuth.accountId`.

### Multi-tenancy

Every request-driven read **and** write filters by `account_id`. In this repo the scoping lives in the **repository signature** — `findById(accountId, id)`, `updateWebhooks(accountId, id, …)`, `delete(accountId, id)` — so a use case cannot forget it: a row of another tenant resolves to `null` and the use case throws `NotFoundError` (never `ForbiddenError` — don't reveal that the resource exists in another tenant). Never write `if (!entity || entity.accountId !== callerAccountId)` after an unscoped read (`B-H11`); if a genuinely post-read check is ever needed, add a `shared/util/ensure-same-account.ts` helper rather than an inline `if`.

`chat`, `message` (which is also the send queue), `device_event` and `webhook_delivery` have no `account_id`: their tenant is the device. A request path either loads the device with `findById(accountId, deviceId)` first, or uses a method whose query joins the device by account (`IOutboxRepository.findById(accountId, id)`). A miss is the resource's own not-found error.

**System-triggered paths** (the background jobs, the `/health` aggregate) have no requesting account: their repository methods are suffixed `*Internal`, keyed by the primary key, documented in the interface, and never reachable from a user request. A `Device` returned by such a path carries its real `accountId`, but that value was **not** validated against a caller — never forward it into a tenant-scoped method as a stand-in for `req.auth.accountId` (confused deputy). See `IDevicesRepository` for the canonical wording.

**One dev-only exception:** `IDevUserRepository` lists users across accounts for the local quick login. It is a separate port because `IUserRepository` has no list method on purpose, and only the routes in `dev.routes.ts`, behind `localOnlyMiddleware`, may use it (`security.md` §2).

### Soft delete

Default. `delete()` = `update({ deleted_at: new Date() })`. Every read includes `deleted_at: null` in the `where` clause. Joins to soft-deletable relations include `where: { related: { deleted_at: null } }` in the include shape. Only `account` and `user` have the column today. A delete that must really remove data (a `device` with its Signal keys, expired outbox rows) is a documented exception, never the default.

### Error handling

```typescript
throw new NotFoundError("Device not found", undefined, ErrorCodes.DEVICE_NOT_FOUND);
throw new ConflictError("Email already in use", undefined, ErrorCodes.AUTH_EMAIL_ALREADY_EXISTS);
throw new BadRequestError("Invalid image file type", undefined, ErrorCodes.FILE_INVALID_TYPE);
throw new InternalError("S3 upload failed", originalError, ErrorCodes.FILE_UPLOAD_FAILED);
```

| Error | HTTP | Use when |
|-------|------|----------|
| `BadRequestError` | 400 | Invalid request shape / wrong state transition |
| `UnauthorizedError` | 401 | Missing/expired/invalid token |
| `ForbiddenError` | 403 | Authenticated but lacks permission for this action |
| `NotFoundError` | 404 | Resource missing OR cross-tenant access |
| `ConflictError` | 409 | Duplicate / already-linked |
| `ValidationError` | 422 | Schema validation failure |
| `TooManyRequestsError` | 429 | Rate limited |
| `InternalError` | 500 | Unexpected error |
| `ServiceUnavailableError` | 503 | External service down |

`PaymentRequiredError` (402) and `GoneError` (410) also exist.

When adding a new `ErrorCode`: (1) add it to `packages/shared-types/src/error-codes.ts` (`shared/error/error-codes.ts` only re-exports it) and run `yarn shared:build`, (2) add its translation to all 3 locale files (`shared/i18n/locales/{pt-BR,en,es}/errors.json`; `error-codes.spec.ts` fails on a missing one).

### Response envelope

```typescript
// Success
{ ok: true, data: T }

// Paginated
{ ok: true, data: { data: T[], meta: { page, limit, total, totalPages } } }

// Error
{ ok: false, error: { message: string, code: string, details?: unknown } }

// 202 Accepted (async / queued)
{ ok: true }

// 204 No Content (sync delete)
// (no body)
```

`message` is i18n-translated server-side based on `Accept-Language`.

### HTTP status mapping

| Operation | Status | Body |
|-----------|--------|------|
| GET success | 200 | envelope |
| POST create | 201 | envelope |
| PUT/PATCH update | 200 | envelope |
| DELETE sync | 204 | (none) |
| DELETE async (queued) | 202 | `{ ok: true }` |

### Pagination

Every list is bounded: the device list is per-account and small, and the rest have a `limit` with a maximum. A list that grows while it is read uses a **cursor**, not an offset: an opaque position for messages (`nextBefore`, the time plus the id, because messages share a timestamp) and the `seq` of the event log. The first list that needs page numbers creates `PaginationQuerySchema` (`page`, `limit`, `search`, `sortBy`, `sortOrder`) in `shared/dto/common.dto.ts` and `buildPaginationMeta(total, limit, page)` in `shared/util/pagination.ts`, with `limit=20` by default and 100 at most.

**A read that takes a phone, a chat id or a search is a `POST`** with the filter in the body: URLs end up in logs, proxies and browser history.

### Queues / Jobs (BullMQ)

**Postgres keeps the work, and BullMQ only wakes a worker.** A job carries ids. The work is a row that was committed before, so losing the whole Redis loses nothing. It is tested: see `modules/whatsapp-official/infrastructure/job/official.e2e.redis.spec.ts`.

Every queue has three parts, registered together in the owner's `infrastructure/job/` and listed in `core/service/background/queues.ts`:

1. **A `QueueDefinition`** (`domain/value-object/`): name, Zod schema of the data, key, concurrency, attempts and backoff. The `mode` decides what a repeated call means:
   - `once`: one job per key, for a row that is processed once. Never use it for "there is something new": a call made while the job runs would be dropped.
   - `wake`: "look at this key". Calls close together become one job, and one made during a job runs after it. So do the calls for the same later second. The sweep uses `addMissing`, which has at most one job per key: a plain `add`, repeated while the queue is behind, would fill the Redis. Two jobs of a key can overlap, so the work claims its rows (CAS or a lease). It keeps the order of a chat or of a URL, and a slow one does not hold the others: work in a time slice, and then announce the key again.
2. **A handler**, which can be repeated at any point and changes nothing the second time. Throw `PermanentError` when trying again is useless.
3. **A `WorkSource`** over its rows: which ones nobody was told about (`claimPending`), how one fails, how it is reopened, and its state.

Rules:

- **Commit first, then `announce`** (never `add`) from a request: it never rejects, and the sweep covers a Redis that is down.
- **A purge runs in batches** (`deleteInBatches`): a long delete holds back who writes.
- **Everything ends done or in `queue_dead_letter`.** A last failure, a job that stalled too often and a row that waited longer than `stuckAfterMs` all go there. `fail` calls `recordDeadLetter(tx, …)` and marks its row in the same transaction, only when it returns true and `failure.work` is not null (the data of the job did not fit the queue: there is no row to point to, and Prisma ignores an `undefined` filter, so it would mark **every** row). Never build the `where` of an `updateMany` or a `deleteMany` from data that was not parsed. A failed job leaves Redis once that is saved. `MaintainQueuesUseCase` reconciles the rest, sweeps, redrives and closes what is over.
- **A business failure is not a dead letter.** A message that Meta refused is `FAILED` with its reason, and a customer's URL that is down is `DEAD`. Both have their own screen.
- **Work that must never be skipped** (an event log, a URL in order) has no failed state: `fail` only records it, the sweep keeps trying, and the dead letter closes by itself.
- **An error is stored without its message**, unless it is an `AppError`: a library's message can quote its input (`describeError`).
- Never rely on `jobId` to avoid doing something twice: it only works while the job exists. The database does, with a constraint or a claim.

`PROCESS_ROLE` says what a process does: `web` answers requests, `worker` runs the queues and the timers, and `all` (the default) does both. Every role registers the queues and looks for problems, because a worker that is gone cannot tell. `QUEUE_CONCURRENCY` changes the concurrency of some queues. The sweep and the rest of the periodic work use `startRepeating`, which never overlaps two runs. A process that answers requests also writes the API request counts it keeps in memory (`api-usage`), and once more when it stops.

A spec that needs the real thing is named `*.db.spec.ts` (`API_TEST_DATABASE_URL`) or `*.redis.spec.ts` (and `API_TEST_REDIS=host:port`). Both must be **disposable**.

### Process lifecycle

`core/service/lifecycle/` owns SIGTERM, SIGINT, `uncaughtException` and `unhandledRejection`. It runs the teardown in stages: stop accepting HTTP requests, stop the timers and the event listener, wait for the jobs in progress (and for their failures to be saved), then close the remaining Redis clients. Then it exits. `SHUTDOWN_TIMEOUT_MS` bounds the whole teardown. The plan resolves providers at shutdown time, so building it at boot opens no connection. The signal only arrives because `apps/api/docker-entrypoint.sh` ends with `exec node`: a shell as PID 1 swallows SIGTERM.

### When to queue vs sync (decision)

| Scenario | Queue? | Why |
|----------|--------|-----|
| Sending email/SMS/notification | **Yes** | External, can fail, retry |
| Bulk delete (>10) | **Yes** | Risk of timeout; needs retry per item |
| Heavy file ops (S3 cleanup, media processing) | **Yes** | Slow, user shouldn't wait |
| Webhook delivery to the customer's URL | **Yes** — `webhook-delivery`, one job per URL | External, slow, can fail; each URL keeps its order |
| A webhook of a provider | **Yes** — save the raw body, answer, then process | The provider must not wait, and repeats what is not answered |
| LLM call / embedding generation | **Yes** | Expensive, slow, must retry |
| Simple CRUD (create/get/update/list) | **No** | Fast; user expects immediate feedback |

### When to use a transaction

| Scenario | Tx? | Why |
|----------|-----|-----|
| Create entity + relation rows | **Yes** | Partial state = orphan rows |
| Multi-table signup (Account + User — `user-signup.transaction.ts`) | **Yes** | Atomic |
| Cascading delete with relations | **Yes** | All-or-nothing |
| Single-table CRUD | **No** | Prisma op already atomic |
| Update + S3 cleanup | **No** | Cleanup is idempotent (use `safeS3Delete`) |

### Logging

Use `ILoggerProvider` (Pino) — never `console.log`. Structured fields: `accountId`, `userId`, `deviceId`, `entityId`, `latencyMs`, `outcome`. **Never** log PII or secrets: no phone numbers or JIDs in plaintext where avoidable, no message text, no contact/group names, no webhook URLs carrying secrets, no WhatsApp session keys (`auth_key`), no tokens, no full prompts or embeddings. The pino `redact` list (`core/http/logger.ts`) is defense in depth, not a license.

### i18n

3 locales: pt-BR (default), en, es. `localeMiddleware` reads `Accept-Language` and sets `req.locale`. Error messages auto-translated by `errorHandlerMiddleware`. Add new ErrorCodes to **all 3** locale files.

### Wire contract (`@pingo/shared-types`)

Everything the web reads or sends is declared once in `packages/shared-types`: DTOs, status unions, `ErrorCodes`, upload limits. Only shapes the web never sees (the `/api/v1` DTOs) stay in the API.

- **Unions are `as const` arrays** (`DEVICE_STATUSES` → `DeviceStatus`). The `*-status.spec.ts` next to the value object compares each array with the Prisma enum, at runtime and with `expectTypeOf`.
- **Request schemas are pinned to their DTO** with `expectTypeOf<z.input<typeof Schema>>().toEqualTypeOf<RequestDTO>()`. Use `z.input`, not `z.infer`, because the client sends the input side. `yarn type-check` includes the specs, so a drift fails there.
- **A response DTO describes the controller body, not the use-case output.** A use-case result may carry more (the refresh token that only goes to a cookie): keep it an API-internal type, and end the controller body with `satisfies ApiSuccessResponse<Dto>`.
- **The API reads the built `dist`** (CommonJS), so run `yarn shared:build` after a change. The web reads the TypeScript source through `apps/web/aliases.ts`: a linked package that goes through Vite's pre-bundle goes stale and leaves the app blank. A package that only the web uses points `main`, `types` and `exports` at its source instead, as `@pingo/theme` does.

---

## Reuse-First Tables

Before creating anything new, check this table.

### Existing Providers (`DI_TOKENS` → interface → implementation)

| Token | Interface | Implementation | Purpose |
|-------|-----------|----------------|---------|
| `JwtProvider` | `IJwtProvider` | `core/provider/jwt` | Sign/verify tokens, refresh pairs, scoped tokens |
| `HashProvider` | `IHashProvider` | `core/provider/hash` (bcrypt) | Password hashing — never import `bcrypt` directly |
| `CacheProvider` | `ICacheProvider` | `core/provider/cache` (Redis) | Generic caching |
| `StorageProvider` | `IStorageProvider` | `core/provider/storage` (S3) | Upload / delete / signed URL |
| `QueueProvider` | `IQueueProvider` | `core/provider/queue` (BullMQ) | Jobs over rows in Postgres (§ Queues) |
| `DeadLettersRepository` | port in `modules/queues/domain/repository` | Prisma | What ran out of attempts |
| `DeviceEventsListener` | port in `modules/events/domain/provider` | `PgDeviceEventsListener` | `LISTEN`: a device has new events, whoever wrote them |
| `MetaCloudApi` | port in `modules/whatsapp-official/domain/provider` | `GraphMetaCloudApi` | Meta's Cloud API. Call it through `OfficialMetaService.call`, which saves what an error says about the device |
| `CredentialsCipher` | `IContentCipher` | `core/provider/cipher` | Seals Meta's tokens, with a key that only the API has |
| `LoggerProvider` | `ILoggerProvider` | `core/provider/logger` (Pino) | Structured logging; every line is also a Bugsnag breadcrumb |
| `MailProvider` | `IMailProvider` | `core/provider/mail` (Resend, or the console without `RESEND_API_KEY`) | Transactional e-mail |
| `EventBus` | `IEventBus` | `core/provider/event-bus` (Redis pub/sub) | Cross-process events (nothing publishes yet) |
| `SecretCipher` | `IContentCipher` | `core/provider/cipher` (AES-256-GCM) | Seals the receivers' webhook secrets, each bound to its device and hook, and fingerprints the sends (`request_hash`). Message content is **not** encrypted |
| `DatabaseStatusProvider` / `NodeExporterMetricsProvider` / `CiProvider` | `I*Provider` | Postgres probe / node_exporter / GitHub Actions | Status data (registered, no route serves them yet) |
| `WhatsAppGateway` | `IWhatsAppGateway` (`modules/devices/domain/provider`) | `ConnectorWhatsAppGateway` or `DisabledWhatsAppGateway` (by `WHATSAPP_ENABLED`) | What needs the live connection |
| `WebhookSender` | port in `modules/webhooks/domain/provider` | `HttpWebhookSender` | One signed attempt (HMAC-SHA256). Retries belong to the queue in Postgres |
| `AppConfig` | `AppConfig` (`shared/provider/app-config.interface.ts`) | the parsed env | Config for application code |

> Where a new port and its adapter go: `backend-modules.md` §4.

### Existing Services

| Token | Class | Purpose |
|-------|-------|---------|
| `AuthProfileBuilder` | `modules/auth/application/service/auth-profile.builder.ts` (registered in `auth.module.ts`) | Builds the `/auth/me` profile |
| — (called from `main.ts`) | `core/service/error-reporter/` · `core/service/scheduler/cron.service.ts` (no job registered yet) · `core/service/background/{background-jobs,start-repeating,maintenance}.ts` (the nightly cleanup is the `maintenance` queue) · `core/service/lifecycle/` (SIGTERM/SIGINT + uncaught error → staged teardown → exit) | Bugsnag facade · node-cron · the timers of the modules |

### Shared Utilities

| Utility | Location | Purpose |
|---------|----------|---------|
| `safeS3Delete()` | `shared/util/safe-s3-delete.ts` | Delete S3 object without throwing |
| `extractS3Key()` | `shared/util/extract-s3-key.ts` | Extract object key from S3 URL |
| `withCache()`, `invalidateCache()` | `shared/util/with-cache.ts` | Read-aside cache over `ICacheProvider`, fail-open |
| `assertSafeOutboundUrl()` | `shared/util/ssrf-guard.ts` | Required before any fetch to a URL a customer typed (`SEC-C6`) |
| `parseExpiresIn()` | `shared/util/parse-expires-in.ts` | `15m` / `30d` → milliseconds |
| `UuidParamSchema` | `shared/dto/common.dto.ts` | The `/:id` route param |
| `mapPrismaError()` | `core/database/prisma/prisma-error-mapper.ts` | Translate Prisma errors → AppError |

---

## Naming Conventions

File names, suffixes and folders: `backend-modules.md` §2.5 and §3.

**Database (Prisma):** `snake_case` table + column names with `@@map`. UUID PKs. `created_at`/`updated_at` timestamps. `deleted_at DateTime?` for soft delete. `@@index([account_id])` on every multi-tenant table. Cascades: `Cascade` for owned deps, `SetNull` for optional refs. A new model goes in its owning module's block, and every schema change ships as a new migration (`backend-modules.md` §9).

---

## Tests

- **Location:** `*.spec.ts` next to source (`register-device.use-case.spec.ts` next to `register-device.use-case.ts`)
- **Factories:** `modules/<owner>/test/<x>.factory.ts` (sequential ids, fixed `new Date("2025-01-01")`)
- **Mocks:** `src/test/mocks/repositories.mock.ts`, `providers.mock.ts` (`MockOf<T>` with `vi.fn()`). When a spec needs real state, use the owner's `in-memory-<x>.repository.ts` or `fake-<x>.ts`, and `InMemoryCacheProvider` for real cache hits and misses. Its `increment` ignores the TTL, so it proves nothing about a counter that expires.
- **Config:** `setup-env.ts` loads `.env`, then `.env.example` for what is missing. Test the real `envSchema` (`core/config/schema/`), never a copy of it.
- **SUT name:** `sut` (System Under Test)
- **Vitest globals:** do NOT import `describe`/`it`/`expect`
- **Required scenarios per use case:** happy path, NotFoundError + code, ConflictError, ForbiddenError, edge cases (empty, null, pagination limits), side effects (queue called, cache invalidated, etc.)
- **Required scenarios per DTO:** required fields valid + missing, optional present + absent, coercion (date/number), enums, UUID, limits
- **A behavior worth documenting is a spec, not a comment** (`backend-modules.md` §10).

See `/test` skill for the full template.

---

## Adding a New Feature — Order of Operations

1. **Place it** — decide the owning module with `backend-modules.md` §1 and §2.6 (existing aggregate or new module).
2. **DB schema** — add the model in the owning module's block of `prisma/schema.prisma`; `yarn db:migrate --name <name>` (always a new migration: an applied one, the baseline included, is never edited or regenerated); `yarn db:generate`
3. **Contract** — types the web reads go in `packages/shared-types`, then `yarn shared:build`
4. **Domain** — entity → repository interface (and a provider interface if an external service is involved)
5. **Application** — DTOs (Zod) → use case(s)
6. **Infrastructure** — Prisma repository → controller → routes → mount in `core/http/routes/index.ts`; external adapter per `backend-modules.md` §4
7. **Wiring** — tokens in `core/container/tokens.ts`; registrations in `<m>.module.ts`; ErrorCodes + 3 locales; new env vars in the schema and both templates
8. **Background jobs** (if needed) — job + start call + shutdown step
9. **Tests** — factory + mock (if new entity/repo) → use case spec → DTO spec → entity spec → controller spec
10. **Quality gate** — `yarn type-check && yarn lint && yarn test`

**Cross-reference:** see `.claude/patterns/code-review-checklist.md` for what gets flagged in review.
