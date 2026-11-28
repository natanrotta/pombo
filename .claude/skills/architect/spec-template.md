# Architect — Phase 5 specification template

Loaded by `/architect` at Phase 5. Fill every table from the field research and the confirmed decisions; drop a table that does not apply.

This phase produces the full implementation contract. It is a single artifact (no intermediate gate inside) so the reader sees the feature end-to-end.

### 5.1 Backend

```markdown
### Prisma Schema

[Models with conventions: snake_case columns, @@map, @@index([account_id]), soft delete with deleted_at, account_id FK for multi-tenancy]

### Use Cases

| #                                     | Name | Input (DTO) | Output | Errors | Skill |
| ------------------------------------- | ---- | ----------- | ------ | ------ | ----- |
| [Skill = `/backend` or `/ai-backend`] |

### Business Rules (per use case, numbered)

UC-01: UseCaseName

1. [Rule]
2. [Rule]

### REST Endpoints

| Verb | Route | DTO | Auth | Roles | Rate Limit | Status | Response shape |
| ---- | ----- | --- | ---- | ----- | ---------- | ------ | -------------- |

### New Error Codes

| Code | HTTP | Message (pt-BR / en / es) |
| ---- | ---- | ------------------------- |

### Jobs / Queues (if applicable)

| Queue | Job | Trigger | Retry | Skill |
| ----- | --- | ------- | ----- | ----- |

### AI/ML (if applicable)

| Component | Type | Description | Skill |
| --------- | ---- | ----------- | ----- |
```

### 5.2 Frontend

```markdown
### Component reuse (FIRST)

| Shared component | Path | How to use |
| ---------------- | ---- | ---------- |

### New pages / routes

| Route (ROUTE_PATHS key) | Page | Description |
| ----------------------- | ---- | ----------- |

### New components (only if justified)

| Component | Type | Why shared doesn't fit | Description |
| --------- | ---- | ---------------------- | ----------- |

### Hooks

| Hook | Based on shared hook | Description |
| ---- | -------------------- | ----------- |

### UI states (mandatory)

| State   | Component | Behavior                                      |
| ------- | --------- | --------------------------------------------- |
| Loading |           | Skeleton variant                              |
| Empty   |           | EmptyState with action                        |
| Error   |           | Toast via showError + retry CTA if applicable |
| Success |           | setQueryData + visual feedback                |

### i18n

Namespace: `[name]`
Main keys: [list]

### Navigation

| Item | Sidebar? | Icon | Position | Skill |
| ---- | -------- | ---- | -------- | ----- |
```

### 5.3 Tests

```markdown
### Use Case tests (Vitest) → `/test`

| Use Case | Scenario | Type | Assertions |
| -------- | -------- | ---- | ---------- |

### DTO tests → `/test`

| Schema | Scenario |
| ------ | -------- |

### E2E tests (Playwright) → `/test-e2e`

| Flow | Steps | Assertions | Page Object |
| ---- | ----- | ---------- | ----------- |
```

### 5.4 Dependencies

```markdown
### Reuse (already exists in codebase)

| Item | Real path |
| ---- | --------- |

### Create (new)

| Item | Type | Path (backend: `backend-modules.md` §2.5 / §12; web: `frontend-modules.md` §2) |
| ---- | ---- | ------------------------------------------------------------------------------ |

### npm packages (if needed)

| Package | Version | Justification | Risk |
| ------- | ------- | ------------- | ---- |
```

**Structure step (R30, R32).** Every backend path in "Create (new)" is placed with `backend-modules.md` §1 (the 4 questions) and §2.4, in the owning module (§9), with the exact folder and suffix from §2.5; every web path follows `frontend-modules.md` §2 and §3. A new module, a folder outside the closed list (`backend-modules.md` §2.3), or a new external service is an architectural decision: flag it as `[Risk]` in Phase 4. An external SDK is only ever imported in its adapter (`backend-modules.md` §4).

### 5.5 Execution Plan

```markdown
### Implementation order

| #   | Step                                          | Skill                       | Estimated files | Complexity |
| --- | --------------------------------------------- | --------------------------- | --------------- | ---------- |
| 1   | Database — schema.prisma + migration          | `/backend`                  |                 | S/M/L      |
| 2   | Domain — entities + repository interfaces     | `/backend`                  |                 |            |
| 3   | Application — DTOs + use cases                | `/backend` or `/ai-backend` |                 |            |
| 4   | Infrastructure — repos + controllers + routes | `/backend`                  |                 |            |
| 5   | Backend tests                                 | `/test`                     |                 |            |
| 6   | Frontend — domain + infra + presentation      | `/frontend`                 |                 |            |
| 7   | E2E tests                                     | `/test-e2e`                 |                 |            |
| 8   | Final validation                              | `/check`                    |                 |            |

### Parallelization

[Which steps can run simultaneously]

### Implementation risks

| Risk | Probability | Impact | Mitigation |
| ---- | ----------- | ------ | ---------- |
```

---
