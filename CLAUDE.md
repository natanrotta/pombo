# Pingo — how work happens in this repo

Loaded into every Claude Code session. It applies to direct requests and to every specialist skill
(`/backend`, `/frontend`, `/fullstack`, `/ai-backend`).

## 1. The code is the documentation

- What the code does is read from the code; how the code must be written lives in `.claude/patterns/`
  and is enforced by tests and hooks. READMEs, `DEPLOY.md` and `infra/` only explain how to run and
  operate the project. `docs/web-rebuild/` is a finished roadmap, kept as history: never an authority.
- If a pattern doc and the code disagree, the code is the fact and the pattern doc gets fixed in the
  same change.
- Task contracts (`.claude/specs/`) and roadmaps (`roadmaps/`) are **local and gitignored**: written
  when useful, never committed, never linked from code or a PR.
- Backend unit tests are mandatory. Playwright runs when `apps/web/**` changes (CI has its own e2e job).

## 2. Repo map

```
apps/api        Express + Prisma. REST, MCP, webhooks. src/{main.ts, modules, core, shared, test}
apps/connector  Go + whatsmeow. Owns the WhatsApp sessions and the sending. {cmd, internal}
apps/web        React 19 + Chakra v3 dashboard. src/{app, components, core, modules, shared, test}
packages/       shared-types (BE↔FE contracts), theme (Chakra v3 design system)
infra/ scripts/ Production deploy, version tags, backups
```

Node 26 (`.nvmrc`; Yarn refuses to run scripts on an older one: `nvm use`). `yarn dev` starts Postgres and
Redis, applies the migrations, restores the test user (`demo@example.com` / `Demo1234!`) and starts the API
(`:4444`), the connector (`:4455`, when Go is installed) and the web (`:4000`). With `DEV_QUICK_LOGIN_ENABLED=true`, the sign-in page has a one-click
**DEV** login. It exists only with `NODE_ENV=local` and never in a production build.

Authority per area:

| Question | Authority |
|---|---|
| Non-negotiables (rule IDs `R*`) | `.claude/patterns/BASELINE.md` |
| Where a backend file lives, what it may import | `.claude/patterns/backend-modules.md` (wins on paths) |
| How backend code is written | `.claude/patterns/backend.md` |
| How the WhatsApp connector works (Go) | `.claude/patterns/connector.md` |
| Where a web file lives, what it may import | `.claude/patterns/frontend-modules.md` (wins on paths) |
| How frontend code is written | `.claude/patterns/frontend.md` |
| Which component to use (and its variants) | the Style guide (`/dev/styleguide`, dev only) |
| E2E tests (`E-*`) | `.claude/patterns/e2e.md` |
| Security (`SEC-*`), error reporting (`BS-*`) | `.claude/patterns/security.md`, `.claude/patterns/bugsnag.md` |
| Anti-pattern codes (`B-*`, `F-*`, `X-*`, `SC-*`) | `.claude/patterns/code-review-checklist.md` |
| Task Spec template and compliance | `.claude/patterns/spec.md` |
| Production architecture, runbook, backlog | `.claude/skills/devops/reference.md` |

## 3. Every task runs the same flow

**A code task always runs as: create a worktree from `develop`, run the spec-driven flow, open a PR at
the end** — the user does not need to ask for it. Only the user can opt out ("faz direto na branch
atual", "sem PR").

| Situation | Action |
|---|---|
| A. A code task in the main checkout | `/start-task "<message verbatim>"`, then keep going in the same session: `/triage` → specialist → `/finish-task`. |
| B. Already in a worktree (a `/start-task` one or one the app opened) | Use it; same lifecycle through `/finish-task`. Never a second worktree for the same task. |
| C. **Inline mode** — the user opted out of the worktree | Edit the current branch; the spec and BABYSIT still run (`/triage` optional); no commit, push or PR unless asked. |
| D. Question, research, meta-work (CLAUDE.md, skills, hooks, settings) | Answer or edit directly; no specialist, no `/finish-task`. |
| E. Trivial explicit fix (typo, one line) | Just do it on the current branch. |

Task vs question: prescriptive verbs ("adiciona", "cria", "corrige", "refatora", a bug with repro, a
Jira ID) are a task; "como", "por que", "onde", "o que", explain/investigate are a question.

In a worktree, every file operation targets the worktree (absolute paths, or `cd <worktree> && …`).
Never edit the main checkout (the first entry of `git worktree list`) from a worktree task.

**No finished task leaves a worktree behind.** `/finish-task` removes the task's worktree once the PR is
open and the branch is pushed (the branch lives on in the remote; a follow-up on the PR reopens it with
`/start-task`). `/cleanup-task` sweeps any leftover worktree. Removal is plain `git worktree remove` on a
clean, pushed worktree — never `--force` — and Claude sessions are never archived or closed for it.

## 4. Lifecycle

| Phase | Owner | Interrupts the user? |
|---|---|---|
| Start (worktree + branch from `origin/develop`) | `/start-task` | No — infer branch and prefix |
| Triage → Task Spec (architect + engineer + product in parallel) | `/triage` (`/architect` for L or High-risk) | Once, batched (≤5 questions) |
| Plan + implement against the spec's acceptance criteria | Specialist | No |
| BABYSIT self-audit: `code-auditor` → fix → `code-reviewer` → fix (`/duck-debug` for M/L; `security-auditor` / `migration-safety` when relevant) | Specialist | Only after the last red iteration |
| Gates, in order: coverage → spec compliance → contract sync → `/code-review` → `yarn type-check && yarn lint && yarn test` (+ e2e when `apps/web/**` changed; 3 auto-fix retries) → commit + push + PR to `develop` → remove the worktree | `/finish-task` | Only on a judgment call or 3 failed retries |
| Sweep leftover worktrees | `/cleanup-task` | Confirms before removing |

Hard rules: only `/finish-task` runs `git commit`, `git push` and `gh pr create` in a worktree task; never
weaken or skip a test to go green; never leave a task with modified files and no PR.

## 5. The `.claude/` folder

```
.claude/
  skills/<name>/SKILL.md  orchestration: start-task triage finish-task cleanup-task
                          specialists:   backend frontend fullstack ai-backend test test-e2e
                          design:        architect brainstorm ui-design copywriting
                          review:        code-review normalize duck-debug security check
                          domain:        devops bugsnag
  agents/*.md             read-only subagents: review (code-auditor, code-reviewer, security-auditor,
                          migration-safety, bugsnag-analyst), triage (triage-architect/-engineer/-product),
                          rubber duck (duck-explainer, duck-challenger); plus e2e-test-writer, the only
                          one that writes (Playwright specs)
  patterns/*.md           the standards (authority table above)
  rules/*.md              path-scoped pointers loaded when a file of that area is opened
  hooks/*.sh              edit-time warnings and the finish-time gates
  scripts/                CLIs the skills use (Bugsnag)
  settings.json           hooks and allowed commands
  launch.json             dev servers for the app's preview (Node from `.nvmrc`)
```

Skills orchestrate and implement; agents only read and report (except `e2e-test-writer`); patterns hold
the rules both cite. A skill never restates a pattern — it links the section.

## 6. Autonomy — the IA drives, the user watches

- Front-load understanding: read the code, form the plan, then act.
- Batch every real ambiguity into **one** `AskUserQuestion` at the start; ask again only for a new hard blocker.
- With 2–3 reasonable options, pick the one that fits the existing code and say "Using X because Y".
- Default to the existing convention.
- No approval ceremony for normal tasks: state the plan in 3–6 bullets and go. Formal plan approval only
  for large (>10 files), risky (migrations, auth, payments, deletions) or architectural work.
- Never ask for a Jira ID, branch name or prefix you can infer; never ask permission to read, test, lint
  or type-check; never end with "let me know if…".

## 7. Specialist routing

Classify the task yourself and announce the choice in one sentence before handing off. An explicit
`/backend`, `/frontend`, `/fullstack` or `/ai-backend` from the user wins.

1. AI / LLM / RAG / embeddings / prompts / assistant / tool-calling → `/ai-backend` (Pingo has no AI
   infrastructure yet; this skill also builds the foundation)
2. Only `apps/api/**` or `apps/connector/**` (endpoint, Prisma, migration, worker, queue, webhook, WhatsApp gateway, outbox, DI,
   DTO) → `/backend`
3. Only `apps/web/**` (component, page, hook, form, modal, i18n, route) → `/frontend`
4. Both layers in one task → `/fullstack`
5. Scope or design without implementation → `/brainstorm` or `/architect`
6. Read-only audit ("what's wrong with this code") → `/normalize`
7. Incident, log or stack trace to diagnose → `/bugsnag`; threat model or hardening → `/security`;
   deploy, infra or production operations → `/devops`
8. Only Playwright coverage → `/test-e2e`; only backend unit tests → `/test`

Ask only when two specialists have genuinely equal signal ("melhorar a performance da listagem").

## 8. Enforcement

- **Pattern docs** (`.claude/patterns/`) are the authority; specialists activate the BASELINE rule IDs
  in scope at task start and re-check them in the BABYSIT loop.
- **Live hooks** (`.claude/settings.json` → `PostToolUse`): `.claude/hooks/post-edit-backend.sh`
  (`apps/api/src/**`), `.claude/hooks/post-edit-frontend.sh` (`apps/web/src/**`) and
  `.claude/hooks/post-edit-e2e.sh` (`apps/web/e2e/**`) grep the edited file for the common anti-patterns
  and warn on stderr. Non-blocking; a hook that fires on legitimate code gets its heuristic fixed, never
  silenced.
- **Coverage gate**: `.claude/hooks/check-test-coverage.sh` refuses a new or changed `*.use-case.ts`,
  `*.entity.ts`, `*.dto.ts` or `*.controller.ts` without its co-located `*.spec.ts`. Skipping needs the
  user's explicit approval and a reason in the PR.
- **Contract sync**: `.claude/hooks/check-contract-sync.sh` lists backend routes with no frontend caller
  and frontend calls with no route (advisory).
- **Build gate**: `apps/web/vite.config.ts` fails the production build if `modules/development` (Style
  guide, quick login) reaches a chunk.
- **Read-only reviewers** in isolated context: `code-auditor` (mechanical, grep-able codes),
  `code-reviewer` (semantic), `security-auditor`, `migration-safety`, `bugsnag-analyst`, and the
  `duck-explainer` / `duck-challenger` pair. They report; specialists fix.

## 9. Applicability

This contract applies when the user asks to change code. It does not apply to Q&A, reading code,
debugging without edits, or configuring Claude Code itself (skills, hooks, settings).
