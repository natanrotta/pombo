---
name: cleanup-task
description: Sweeps leftover git worktrees so no finished task keeps using disk. Removes every worktree (or the one named) that is clean, fully pushed and not in use, and its local branch; never touches unpushed work and never archives Claude sessions. /finish-task already removes its own worktree — use this for leftovers, a crash before Phase 8, or "libera espaço / fecha os worktrees".
---

# Cleanup Task — Pombo Orchestrator

No finished task leaves a worktree behind (`CLAUDE.md` § 3). `/finish-task` Phase 8 removes the task's
worktree after the PR opens; this skill sweeps whatever is still on disk.

Arguments: `$ARGUMENTS` — optional branch name or worktree path. Empty = sweep all.

## Hard rules

- Never remove a worktree with uncommitted changes or commits that are not on its remote branch — report it and skip.
- Never remove a worktree something still runs from (a dev server, a container, another Claude session) — report it and skip.
- Never `git worktree remove --force`, never `git reset`/`clean` to make one removable.
- Never touch the main checkout (`/Users/natanrotta/Documents/repositories/pombo`), `main` or `develop`.
- Remove only the directory and the local branch. Never archive, close or delete a Claude session.

## Steps

1. **List:** `git -C /Users/natanrotta/Documents/repositories/pombo fetch origin` (no `--prune` yet), then
   `git -C /Users/natanrotta/Documents/repositories/pombo worktree list --porcelain`. Candidates are every
   worktree except the main checkout — the `/start-task` ones under `~/Documents/repositories/pombo-worktrees/` and the
   ones the app opened under `.claude/worktrees/`. With `$ARGUMENTS`, keep only the matching one.
2. **Classify each candidate** with `git -C <path>`:
   - `status --porcelain` not empty → **keep** (uncommitted work).
   - On `main` or `develop` → **keep** (never touched).
   - Detached HEAD: removable only if `HEAD` is already on a remote branch (`git branch -r --contains HEAD` not empty)
     or equals `origin/develop`; otherwise **keep**.
   - On a branch: removable only if `HEAD` equals `origin/<branch>` or is contained in it; otherwise **keep** (unpushed commits).
   - On a branch whose `origin/<branch>` no longer exists (deleted after the merge): removable only if its PR was merged
     with exactly these commits — `gh pr list --head <branch> --state merged --json number,headRefOid,url` returns a PR
     whose `headRefOid` equals `HEAD`; otherwise **keep**.
   - `ls-files --others --ignored --exclude-standard -- roadmaps .claude/specs` (gitignored work that `status` does
     not show) lists anything but the branch's own spec, missing or different in the main checkout → **keep** and report it.
   - Something runs from it → **keep**. Use the check in `/finish-task` Phase 8 step 2 (processes + containers); here
     stop nothing, only report, except what this session itself started.
   - A worktree in use by the current session: remove it last, from the main checkout (`git -C <main> …`).
3. **Show the plan once** — removable vs kept, with the reason — and ask for one confirmation covering all the
   removable ones (`AskUserQuestion`). Nothing removable → skip the question and report.
4. **Remove:** `git -C <main> worktree remove <path>`; then, only if that succeeded and for a branch step 2 proved
   pushed or merged, `git -C <main> branch -D <branch>` (the commits live on the remote, so nothing is lost).
5. **Prune:** `git -C <main> worktree prune` and `git -C <main> fetch --prune`.
6. **Report:** removed (path, branch, PR URL when there is one), kept (path, reason), and the space freed
   (`du -sh` before removal).

## Error handling

- A removal that fails (locked worktree, path gone): run `git worktree prune` and report it; never force.
- Any other git command that fails: stop on that worktree, report the exact error, and go on to the next one. No
  destructive fallback.
- If the app's own tool for cleaning worktrees is available, it is fine to mention it, but it only handles sessions idle for 30+ days.

$ARGUMENTS
