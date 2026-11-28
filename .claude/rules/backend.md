---
paths:
  - "apps/api/**"
---

# Backend (`apps/api`)

- Where a file lives and what it may import: `.claude/patterns/backend-modules.md`. How it is written:
  `.claude/patterns/backend.md`. Non-negotiables: `.claude/patterns/BASELINE.md`.
- `src/` has `main.ts`, `modules/`, `core/`, `shared/`, `test/` and `types/` (`generated/` is the Prisma client).
  Every area is a top-level module with the `devices` skeleton. A module reaches another one only through its
  `domain/` or `application/`, with no cycle. An external SDK is imported only in its adapter (`core/provider/`,
  or the owning module's `infrastructure/provider/`).
- Every dependency is injected with `@inject(DI_TOKENS.X)`: tsx emits no decorator metadata, so a parameter
  without it is `undefined` in dev.
- Every request-driven query is scoped by `accountId`, and a miss is a `NotFoundError`.
- Every new or changed `*.use-case.ts`, `*.entity.ts`, `*.dto.ts` or `*.controller.ts` ships with its
  co-located `*.spec.ts`.
- A shape the web also reads, and every error code, lives in `packages/shared-types`. Run `yarn shared:build`
  after changing it.
- A migration already applied, the baseline included, is never edited or regenerated. Every schema change is a
  new one (`yarn db:migrate --name <name>`). Use `--create-only` to write by hand what Prisma cannot express
  (a CHECK, a partial index).
