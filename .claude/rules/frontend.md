---
paths:
  - "apps/web/**"
---

# Frontend (`apps/web`)

- Where a file lives and what it may import: `.claude/patterns/frontend-modules.md`. How code is written:
  `.claude/patterns/frontend.md`. Playwright specs (`apps/web/e2e`): `.claude/patterns/e2e.md`. Non-negotiables:
  `.claude/patterns/BASELINE.md`.
- `src/` has `app/`, `components/ui/` (vendored Chakra v3 snippets), `core/`, `modules/<module>/`
  (`domain`, `infrastructure`, `presentation`) and `shared/`. A module is read only through its `index.ts`; queries
  and mutations live in its `presentation/hooks`, never in a component.
- Reuse before creating: the styleguide page (`/dev/styleguide`, dev only) renders the shared components in every
  state; a new or changed one is added there and its visual baseline is updated.
- Chakra v3 only (`colorPalette`, `open`, `loading`), and compound components come from `@/components/ui`. Colors
  from the semantic tokens of `packages/theme` (light and dark together), routes from `ROUTE_PATHS`, icons from
  `@/shared/components/icons`, loading through a skeleton.
- Every user-facing string goes through i18n, in the 3 locales.
- `modules/development` never ships: reach it only through a lazy `import()` behind a build-time flag.
