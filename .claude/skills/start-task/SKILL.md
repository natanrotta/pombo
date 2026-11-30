---
name: start-task
description: First step of EVERY code task in this repo. Creates a git worktree + branch from develop (or reopens an existing branch for a follow-up, or uses the worktree the session already runs in), then continues the whole task in the SAME session — /triage → specialist → /finish-task, which opens the PR and removes the worktree. Use whenever the user describes a change, a bug or a feature, unless they explicitly ask to stay on the current branch.
---

# Start Task — Pingo Orchestrator

You start a new task in **worktree mode**. Your job is **Phase 0** of the task lifecycle: create an isolated git worktree + branch from `develop`, prepare it for work (env files + deps + Prisma client), and then **continue the entire task in the current Claude Code session** with the worktree as the working directory. Do NOT open a new editor window. Do NOT write a handoff file. There is no handoff — it's the same conversation from `/start-task` all the way to the PR.

**Every code task starts here** (`CLAUDE.md` § 3): the flow is always "worktree from `develop`, PR at the end". Skip it only when the user explicitly opts out ("faz direto na branch atual") or the change is a trivial explicit fix.

Arguments: `$ARGUMENTS` — can be:

- A full task description in natural language (multi-sentence, Portuguese or English) — **preferred, this is the zero-friction path**
- A Jira ID alone (e.g. `DEVEL-1234`)
- A Jira ID + short description (e.g. `DEVEL-1234 fix webhook retry`)
- Empty — ask the user

---

## Steps

### 1. Check where the session runs: main checkout or worktree

Run `git rev-parse --show-toplevel` and `git rev-parse --git-common-dir`.

- The main checkout is the first entry of `git worktree list`.
- If `show-toplevel` is NOT the main checkout, the session already runs in a worktree (one the app opened, or an earlier `/start-task`). Do not abort and do not create another: use it as the task's worktree.
  - On a feature branch (anything but `main` / `develop`): keep the branch, whatever its name.
  - Detached, or on `main` / `develop`: run step 2, pick a name with step 3, then `git switch -c <branch> origin/develop`. If `git log --oneline origin/develop..HEAD` lists commits, branch from them instead (`git switch -c <branch>`), so none is lost.
  - Then jump to step 5.

### 2. Fetch latest develop

```bash
git fetch origin develop --prune
```

Do **not** check out develop — we will branch from `origin/develop` directly, which leaves the user's current branch alone.

### 3. Resolve branch name

Parse `$ARGUMENTS`. Keep the **full original text** as the `TASK_BRIEF` variable — you will keep it in conversation context (no disk persistence needed).

- **If it contains a Jira ID** (regex: `[A-Z]+-\d+`):
  - Extract the Jira ID.
  - Use the rest of the text (if any) as the short description. If empty, derive a 3–6 word English summary from the `TASK_BRIEF` (translate Portuguese to English if needed).
  - Branch name: `feature/<jira-id>-<slug>` where `<slug>` = description lowercased, spaces → hyphens, stripped of non-alphanumerics.

- **If there is no Jira ID in `$ARGUMENTS`**:
  - **Do not ask.** Derive a 3–6 word English slug from the `TASK_BRIEF` and use branch = `<prefix>/<slug>` (no ticket ID). If the user cared about Jira they would have mentioned it.

- **If `$ARGUMENTS` is empty entirely**:
  - Only in this case, ask the user for a one-sentence description of the task, then follow the rules above. Set `TASK_BRIEF` to that description.

**Prefix inference (decide, don't ask):**

- If the `TASK_BRIEF` mentions "bug", "fix", "regressão", "quebrado", "não funciona", "erro", use `fix/`.
- If it mentions "refactor", "limpar", "simplificar", use `refactor/`.
- If it mentions "chore", "upgrade", "dependência", "configurar", use `chore/`.
- Otherwise default to `feature/`.
- **Never ask the user to disambiguate the prefix.** Pick one and move on — renaming a branch is trivial.

### 4. Create the worktree

Worktree path convention (fixed): a `pingo-worktrees` folder beside the main checkout, whatever the checkout's own folder is called:

```
<parent of the main checkout>/pingo-worktrees/<branch-name-sanitized>
```

Where `<branch-name-sanitized>` replaces `/` with `+` (e.g. `feature/DEVEL-1234-foo` → `feature+DEVEL-1234-foo`).

Create the parent directory if it doesn't exist. Shell variables don't survive between commands, so set these two again in each block below:

```bash
MAIN="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
WORKTREES="$(dirname "$MAIN")/pingo-worktrees"
mkdir -p "$WORKTREES"
```

Create the worktree with a **new branch** based on `origin/develop`:

```bash
git worktree add "$WORKTREES/<sanitized>" -b <branch> origin/develop
```

**Follow-up on an existing PR** (the user names the PR or branch, or the brief is a change to work already pushed): the branch exists on the remote and its worktree was removed by `/finish-task`. Reopen it without asking:

```bash
git fetch origin <branch>
git worktree add "$WORKTREES/<sanitized>" -B <branch> origin/<branch>
```

`/finish-task` then pushes to the same PR and removes the worktree again.

`-B` resets a local branch of that name. If one exists and `git log --oneline origin/<branch>..<branch>` lists commits, they were never pushed: reuse the branch as it is (`git worktree add <path> <branch>`).

If `-b` fails because the branch already exists, it is either a follow-up (the branch has an open PR → reopen it as above) or a name clash (pick another slug). Never reset or delete an existing branch to free its name.

### 5. Copy environment files

The worktree starts with a fresh working tree but `.env` files are not tracked. Copy them from the main checkout; when the main checkout has no `apps/api/.env` or `apps/web/.env`, start from the matching `.env.example` in the worktree's own tree. A file the worktree already has is never overwritten (a worktree the app opened may have its own):

```bash
MAIN="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
WT=<worktree-path>
for f in .env apps/api/.env apps/web/.env apps/api/.env.local apps/web/.env.local apps/api/.env.e2e; do
  if [ ! -f "$WT/$f" ] && [ -f "$MAIN/$f" ]; then cp "$MAIN/$f" "$WT/$f"; fi
done
for app in api web; do
  f="apps/$app/.env"
  if [ ! -f "$WT/$f" ] && [ -f "$WT/$f.example" ]; then cp "$WT/$f.example" "$WT/$f"; fi
done
```

Skip silently any file that doesn't exist. Never print the content of a `.env`.

### 6. Install dependencies and generate the Prisma client

Worktrees share `.git` but NOT `node_modules` or the generated Prisma client (`apps/api/src/generated`, gitignored). Install on the Node version pinned in `.nvmrc` (`engines` refuses an older one), then generate the client: the API specs and the type-check that import `@generated` fail without it, and an up-to-date `yarn install` skips the API's `postinstall`:

```bash
cd <worktree-path> || exit 1
. "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
nvm use || nvm install
yarn install --frozen-lockfile && yarn prisma:generate
```

This can take a minute. Run in foreground so the user sees progress. If it fails, report the error and let the user decide whether to continue.

Shell state does not persist between `Bash` calls: load nvm and run `nvm use` from the worktree in every later call that runs `yarn`, `npx` or `node` (check with `node -v`).

### 7. Announce the handoff — to YOURSELF, in the same session

Print a short summary:

```
Worktree ready:
  Branch:    <branch-name>
  Path:      <worktree-path>
  Based on:  origin/develop @ <short-sha>

Continuing in this session. All subsequent file reads, edits, and commands
will target the worktree path above. /finish-task opens the PR and removes
this worktree at the end.
```

### 8. Proceed with the task IN THIS SESSION

**Critical:** Do NOT stop. Do NOT open a new editor window (`code`, `cursor`, etc. are forbidden). Do NOT write a `.claude/active-task.local.md` handoff file — there is no handoff.

Instead, immediately continue with the task lifecycle in the current conversation (the worktree-mode protocol in `CLAUDE.md`):

1. **Invoke `/triage`** via the `Skill` tool with the `TASK_BRIEF` — it runs the three perspectives in parallel, batches questions into ONE `AskUserQuestion`, writes the **Task Spec** locally to `.claude/specs/<slug>.md` (gitignored), and hands off to the recommended specialist itself. Skip `/triage` only for trivial fixes; go straight to `/architect` for L-sized / High-risk features (it writes the spec at Gate 2).
2. **Invoke the specialist yourself only if `/triage` returned without invoking one** (it escalated to `/architect`, or the user overrode the recommendation), passing the spec path + content as `$ARGUMENTS`.
3. **All tool calls from this point on must target the worktree path**, not the main checkout:
   - Absolute paths rooted at the worktree (preferred for `Read`, `Edit`, `Write`, `Glob`, `Grep`).
   - `cd <worktree-path> && …` for `Bash` commands that must run with the worktree as cwd (tests, yarn scripts, git commands).
   - Never edit the main checkout's files — that would corrupt it. The one subfolder you may edit there is the task's own worktree, when the app opened it under `.claude/worktrees/`.
4. After implementation, invoke `/finish-task` from the worktree directory. It opens the PR and removes the worktree (Phase 8).

---

## Notes

- This command focuses purely on the worktree + local branch creation. The PR is opened at the end by `/finish-task` Phase 7.
- One worktree per task, removed by `/finish-task` once the PR is open; `/cleanup-task` sweeps any leftover.
- Every worktree shares the same local Postgres and Redis (`docker-compose.local.yml`, `:5442` / `:6389`) and the same dev ports (`:4444` / `:4000`): only one worktree can run the dev servers at a time, and `yarn dev` kills whatever listens on those ports.
- **Forbidden commands in this skill:** `code <path>`, `cursor <path>`, any editor-launch command. The user rejected the "new window per task" workflow.

$ARGUMENTS
