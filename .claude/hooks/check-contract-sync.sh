#!/usr/bin/env bash
# check-contract-sync.sh
#
# Best-effort BE↔FE contract sync gate. Compares HTTP routes declared by the
# Express API with httpClient.* calls in FE repositories. Flags the two
# recurring drift patterns:
#
#   1. BE accepts a route the FE never calls    → dead-API surface (X-H1)
#   2. FE calls a route the BE doesn't expose   → broken call / removed route
#
# Scope-limited to files touched in the current diff (vs origin/develop) so
# we don't scream about pre-existing drift. Advisory: exit 0 = clean,
# exit 2 = candidates found (printed to stderr).
#
# Known gap (by design): side 3b only inspects changed *Repository.ts files —
# an httpClient call added directly inside a hook/component is not checked
# (that placement is itself an F-C1/F-C7 violation the auditor catches first).
#
# Project conventions assumed (see real files for examples):
#   BE routes index : apps/api/src/core/http/routes/index.ts
#                     router.use("/<base>", <name>Routes)
#                     router.use(<name>Routes)            (mounted at /api)
#                     A router the index does not mount (the public /api/v1,
#                     called by integrators) is out of scope.
#   BE route files  : apps/api/src/modules/*/infrastructure/route/*.routes.ts
#                     <name>Routes.<verb>("<rel>", ...)
#   FE repos        : apps/web/src/**/*Repository.ts
#                     httpClient.<verb><...>("<path>", ...)
#                     httpClient.<verb><...>(`<path>/${var}`, ...)
#                     this.send(`<path>`, ...)  — a private helper whose body
#                     is httpClient.<verb>(path, ...); its verb is read there

set -uo pipefail

# NOTE: -e (not -d) — in a git worktree, .git is a FILE pointing at the common
# dir. A -d test made this hook silently self-skip in every worktree task.
# The current worktree wins: CLAUDE_PROJECT_DIR can point to the main checkout
# while the task lives in a worktree.
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)"
REPO_ROOT="${REPO_ROOT:-${CLAUDE_PROJECT_DIR:-}}"
if [[ -z "${REPO_ROOT}" || ! -e "${REPO_ROOT}/.git" ]]; then
  echo "[contract-sync] not in a git repo — skipping" >&2
  exit 0
fi
cd "${REPO_ROOT}" || exit 0

BASE_REF="${BASE_REF:-origin/develop}"
# The route aggregator lives in the http chassis (core); the per-feature
# *.routes.ts files live in each module's infrastructure/route.
ROUTES_INDEX="apps/api/src/core/http/routes/index.ts"
ROUTES_GLOB="apps/api/src/modules/*/infrastructure/route/*.routes.ts"
FE_DIR="apps/web/src"

if [[ ! -f "${ROUTES_INDEX}" ]]; then
  echo "[contract-sync] routes index not found at ${ROUTES_INDEX} — skipping" >&2
  exit 0
fi

# Capture committed-vs-base, uncommitted AND untracked files so the gate works
# mid-BABYSIT (before /finish-task commits) and post-commit.
CHANGED_COMMITTED="$(git diff --name-only "${BASE_REF}"...HEAD 2>/dev/null || true)"
CHANGED_WORKING="$(git diff --name-only "${BASE_REF}" 2>/dev/null || true)"
CHANGED_UNTRACKED="$(git ls-files --others --exclude-standard 2>/dev/null || true)"
CHANGED_FILES="$(printf '%s\n%s\n%s\n' "${CHANGED_COMMITTED}" "${CHANGED_WORKING}" "${CHANGED_UNTRACKED}" | sort -u | sed '/^$/d')"
if [[ -z "${CHANGED_FILES}" ]]; then
  echo "[contract-sync] no diff vs ${BASE_REF} — skipping" >&2
  exit 0
fi

CHANGED_BE_ROUTES="$(echo "${CHANGED_FILES}" | grep -E "^apps/api/src/modules/[^/]+/infrastructure/route/[^/]+\.routes\.ts$" || true)"
CHANGED_FE_REPOS="$(echo "${CHANGED_FILES}" | grep -E "^${FE_DIR}/.*[Rr]epository\.ts$" || true)"

if [[ -z "${CHANGED_BE_ROUTES}" && -z "${CHANGED_FE_REPOS}" ]]; then
  exit 0
fi

# ---------------------------------------------------------------------------
# 1. Build the full BE route table: <verb> <full-path-template>
#    Reads the routes index for base-path mounts, then walks each route file.
# ---------------------------------------------------------------------------
TMPDIR_LOCAL="$(mktemp -d)"
trap 'rm -rf "${TMPDIR_LOCAL}"' EXIT
BE_ROUTES_FILE="${TMPDIR_LOCAL}/be-routes.txt"
: > "${BE_ROUTES_FILE}"

# Parse: router.use("/<base>", <name>Routes) and router.use(<name>Routes)
# Map file (routerVar<TAB>basePath; basePath is "/" for a root mount).
# bash-3.2 compatible on purpose: macOS ships bash 3.2 (no associative arrays, no ${var^^}) and this hook must run on the
# default shell. Regexes live in single-quoted variables — escaped quotes or
# backticks inline in [[ =~ ]] are a parse error on 3.2.
BASE_MAP="${TMPDIR_LOCAL}/base-map.txt"
: > "${BASE_MAP}"
mount_re='router\.use\([[:space:]]*"([^"]+)",[[:space:]]*([a-zA-Z0-9_]+)'
root_mount_re='router\.use\([[:space:]]*([a-zA-Z0-9_]+Routes)[[:space:]]*\)'
while IFS= read -r line; do
  if [[ "${line}" =~ ${mount_re} ]]; then
    printf '%s\t%s\n' "${BASH_REMATCH[2]}" "${BASH_REMATCH[1]}" >> "${BASE_MAP}"
  elif [[ "${line}" =~ ${root_mount_re} ]]; then
    printf '%s\t/\n' "${BASH_REMATCH[1]}" >> "${BASE_MAP}"
  fi
done < <(awk '
  # Join a mount that Prettier broke over several lines.
  buf != "" { line=$0; sub(/^[[:space:]]+/, "", line); buf=buf line; if ($0 ~ /\)/ || ++n >= 5) { print buf; buf="" } next }
  /router\.use\([[:space:]]*$/ { buf=$0; n=0; next }
  { print }
' "${ROUTES_INDEX}")

# Walk each *.routes.ts and extract <name>Routes.<verb>("<rel>",
# Prettier formats most declarations multi-line (`deviceRoutes.get(` ends the
# line, the "/path" lands on the next one) — every route in this repo today. The
# awk pass joins those two lines so the single-line regex sees the full call.
route_re='([a-zA-Z0-9_]+)Routes\.(get|post|put|patch|delete)\([[:space:]]*"([^"]*)"'
for rf in ${ROUTES_GLOB}; do
  [[ -f "${rf}" ]] || continue
  # Find variable name(s) exported / used in this file (one or more)
  while IFS= read -r match; do
    # match like: deviceRoutes.get("/:id"
    if [[ "${match}" =~ ${route_re} ]]; then
      raw_var="${BASH_REMATCH[1]}Routes"
      verb="${BASH_REMATCH[2]}"
      rel="${BASH_REMATCH[3]}"
      base="$(awk -F'\t' -v v="${raw_var}" '$1==v {print $2; exit}' "${BASE_MAP}")"
      if [[ -z "${base}" ]]; then
        continue
      fi
      # Normalize: strip trailing slash from base, leading slash from rel
      base="${base%/}"
      [[ "${rel}" != "/" && "${rel}" != "" ]] && rel="${rel#/}"
      [[ "${rel}" == "/" ]] && rel=""
      full="/api${base}/${rel}"
      full="${full%/}"
      [[ -z "${full}" ]] && full="/api"
      # Normalize :id-style params to a single token shape for compare
      norm="$(echo "${full}" | sed -E 's#:[a-zA-Z_]+#:param#g')"
      echo "${verb} ${norm} ${rf}" >> "${BE_ROUTES_FILE}"
    fi
  done < <(awk '
    joined { print prev $0; joined=0; prev=""; next }
    /Routes\.(get|post|put|patch|delete)\([[:space:]]*$/ { prev=$0; joined=1; next }
    { print }
  ' "${rf}" | grep -E "Routes\.(get|post|put|patch|delete)\(")
done

# ---------------------------------------------------------------------------
# 2. Build the FE call table: <verb> <path-template>
# ---------------------------------------------------------------------------
FE_CALLS_FILE="${TMPDIR_LOCAL}/fe-calls.txt"
: > "${FE_CALLS_FILE}"

# Two FE call conventions coexist in this repo:
#   (a) httpClient.<verb><T>("/path")            — e.g. HttpDeviceRepository
#   (b) destructured helpers get/post/put/patch/del<T>("/path") — none today
# Both are often multi-line (path on a later line) — the awk pass joins them.
# For (b), requiring the first arg to start with "/" kills generic false hits.
fe_call_re='httpClient\.(get|post|put|patch|delete)[^(]*\([[:space:]]*[`"]([^`"]+)[`"]'
fe_helper_re='(^|[^a-zA-Z0-9_.])(get|post|put|patch|del|typedGet|typedPost|typedPut|typedPatch|typedDelete)(<[^(]*>)?\([[:space:]]*[`"](/[^`"]*)[`"]'
while IFS= read -r line; do
  # The file path is line-prefixed
  file="${line%%:*}"
  match="${line#*:}"
  verb=""
  path=""
  if [[ "${match}" =~ ${fe_call_re} ]]; then
    verb="${BASH_REMATCH[1]}"
    path="${BASH_REMATCH[2]}"
  elif [[ "${match}" =~ ${fe_helper_re} ]]; then
    verb="${BASH_REMATCH[2]}"
    path="${BASH_REMATCH[4]}"
    case "${verb}" in
      typedGet) verb="get";;
      typedPost) verb="post";;
      typedPut) verb="put";;
      typedPatch) verb="patch";;
      typedDelete|del) verb="delete";;
    esac
  fi
  if [[ -n "${verb}" ]]; then
    # Drop trailing query strings
    path="${path%%\?*}"
    # ${var} glued to a segment (`/x${query(p)}`) is a query/suffix builder →
    # drop it; any other ${var} → :param
    norm="$(echo "${path}" | sed -E 's#([^/])\$\{([^{}]|\{[^{}]*\})*\}#\1#g; s#\$\{([^{}]|\{[^{}]*\})*\}#:param#g; s#:[a-zA-Z_]+#:param#g')"
    # Prefix /api if not present (FE uses /api prefix via httpClient baseURL but
    # the literal path may or may not include it depending on the project)
    case "${norm}" in
      /api/*) full="${norm}";;
      /api)   full="${norm}";;
      /*)     full="/api${norm}";;
      *)      full="/api/${norm}";;
    esac
    full="${full%/}"
    echo "${verb} ${full} ${file}" >> "${FE_CALLS_FILE}"
  fi
done < <(
  grep -rlE "(httpClient\.(get|post|put|patch|delete)|from ['\"]@/core/http/)" "${FE_DIR}" --include="*.ts" --include="*.tsx" 2>/dev/null |
  while IFS= read -r f; do
    # The file is read twice: the first pass finds the private helpers that
    # only forward a path (`send(path, input) { return httpClient.post(path`),
    # the second one reads `this.send(...)` as `httpClient.post(...)`.
    awk -v FILE="${f}" '
      NR == FNR {
        if ($0 ~ /^  (private |protected )?(async )?[A-Za-z_][A-Za-z0-9_]*(<[^(]*>)?\(/) {
          m=$0; sub(/^  (private |protected )?(async )?/, "", m); sub(/[<(].*/, "", m)
        }
        if (match($0, /httpClient\.(get|post|put|patch|delete)[^(]*\([[:space:]]*path[^A-Za-z0-9_]/)) {
          v=substr($0, RSTART + 11); sub(/[^a-z].*/, "", v); if (m != "") helper[m]=v
        }
        next
      }
      { for (h in helper) gsub("this\\." h "[(]", "httpClient." helper[h] "(") }
      # Local path builders — `function basePath(id) { return `/x/${id}`; }` —
      # are inlined into the calls that use them (`${basePath(id)}/y` or a bare
      # `basePath(id)` argument), so those calls are compared like literals.
      function emit(s,   k) {
        for (k in tpl) {
          gsub("\\$\\{" k "\\([^)]*\\)\\}", tpl[k], s)
          gsub("[(][[:space:]]*" k "\\([^)]*\\)", "(`" tpl[k] "`", s)
        }
        print FILE ":" s
      }
      /^(export )?function [A-Za-z_][A-Za-z0-9_]*\(/ {
        fn=$0; sub(/^(export )?function /, "", fn); sub(/\(.*/, "", fn); fnl=NR
      }
      fn != "" && NR - fnl <= 2 && match($0, /return `[^`]*`/) {
        tpl[fn]=substr($0, RSTART + 8, RLENGTH - 9); fn=""
      }
      function ticks(s) { return gsub(/`/, "`", s) }
      # A call whose path literal is not complete on the opening line
      # (multi-line generic, argument list or template literal) is buffered
      # until the literal closes, the call closes, or 10 lines pass.
      buf != "" {
        line=$0; sub(/^[[:space:]]+/, "", line); buf=buf " " line; n++
        if (buf ~ /\([[:space:]]*(`[^`]*`|"[^"]*")/ || ($0 ~ /\)[;,]?[[:space:]]*$/ && ticks(buf) % 2 == 0) || n >= 10) { emit(buf); buf="" }
        next
      }
      /httpClient\.(get|post|put|patch|delete)[^(]*\([[:space:]]*(`[^`]*`|"[^"]*")/ { emit($0); next }
      /httpClient\.(get|post|put|patch|delete)/ {
        if ($0 ~ /\)[;,]?[[:space:]]*$/ && ticks($0) % 2 == 0) emit($0); else { buf=$0; n=0 }
        next
      }
      /(^|[^a-zA-Z0-9_.])(get|post|put|patch|del|typedGet|typedPost|typedPut|typedPatch|typedDelete)(<[^(]*>)?\([[:space:]]*(`\/[^`]*`|"\/[^"]*")/ { emit($0); next }
      /(^|[^a-zA-Z0-9_.])(get|post|put|patch|del|typedGet|typedPost|typedPut|typedPatch|typedDelete)(<[^(]*)?([(<][[:space:]]*$|\([[:space:]]*`\/)/ { buf=$0; n=0; next }
      END { if (buf != "") emit(buf) }
    ' "${f}" "${f}"
  done
)

# ---------------------------------------------------------------------------
# 3. Compare diffs: only flag routes/calls touched in this PR
# ---------------------------------------------------------------------------
DEAD_API_FILE="${TMPDIR_LOCAL}/dead-api.txt"
BROKEN_FE_FILE="${TMPDIR_LOCAL}/broken-fe.txt"
: > "${DEAD_API_FILE}"
: > "${BROKEN_FE_FILE}"

# 3a. For each route in a CHANGED BE file, check if ANY FE call matches.
while IFS= read -r rline; do
  [[ -z "${rline}" ]] && continue
  verb="$(echo "${rline}" | awk '{print $1}')"
  path="$(echo "${rline}" | awk '{print $2}')"
  src="$(echo "${rline}" | awk '{print $3}')"
  # Only consider routes from files we actually changed
  if ! echo "${CHANGED_BE_ROUTES}" | grep -Fxq "${src}"; then
    continue
  fi
  # Exclude well-known public surfaces (heuristic: skip health/dev)
  case "${path}" in
    */health|*/dev/*) continue;;
  esac
  # Look for FE match
  if ! awk -v v="${verb}" -v p="${path}" '$1==v && $2==p {found=1} END{exit !found}' "${FE_CALLS_FILE}"; then
    verb_uc="$(printf '%s' "${verb}" | tr '[:lower:]' '[:upper:]')"
    echo "  ${verb_uc} ${path}  (from ${src})" >> "${DEAD_API_FILE}"
  fi
done < "${BE_ROUTES_FILE}"

# 3b. For each call in a CHANGED FE repo file, check if ANY BE route matches.
while IFS= read -r cline; do
  [[ -z "${cline}" ]] && continue
  verb="$(echo "${cline}" | awk '{print $1}')"
  path="$(echo "${cline}" | awk '{print $2}')"
  # Field 3 is the bare file path (no :line suffix — see FE_CALLS_FILE writer).
  src="$(echo "${cline}" | awk '{print $3}')"
  # Only consider calls from files we actually changed
  if ! echo "${CHANGED_FE_REPOS}" | grep -Fxq "${src}"; then
    continue
  fi
  if ! awk -v v="${verb}" -v p="${path}" '$1==v && $2==p {found=1} END{exit !found}' "${BE_ROUTES_FILE}"; then
    verb_uc="$(printf '%s' "${verb}" | tr '[:lower:]' '[:upper:]')"
    echo "  ${verb_uc} ${path}  (from ${src})" >> "${BROKEN_FE_FILE}"
  fi
done < "${FE_CALLS_FILE}"

# ---------------------------------------------------------------------------
# 4. Emit report
# ---------------------------------------------------------------------------
DEAD_COUNT="$(wc -l < "${DEAD_API_FILE}" | tr -d ' ')"
BROKEN_COUNT="$(wc -l < "${BROKEN_FE_FILE}" | tr -d ' ')"

if [[ "${DEAD_COUNT}" -eq 0 && "${BROKEN_COUNT}" -eq 0 ]]; then
  echo "[contract-sync] OK — BE↔FE contract aligned for the changed surface." >&2
  exit 0
fi

{
  echo ""
  echo "============================================================"
  echo "[contract-sync] candidate BE↔FE drift — advisory"
  echo "============================================================"
  if [[ "${DEAD_COUNT}" -gt 0 ]]; then
    echo ""
    echo "Routes BE expõe mas nenhum repositório FE chama (X-H1 candidato):"
    cat "${DEAD_API_FILE}"
    echo ""
    echo "  → Ou adicione a chamada no FE no mesmo PR, ou remova a rota do BE,"
    echo "    ou documente no corpo do PR por que ela é pública / interna."
  fi
  if [[ "${BROKEN_COUNT}" -gt 0 ]]; then
    echo ""
    echo "Chamadas FE sem rota BE correspondente (potencialmente quebradas):"
    cat "${BROKEN_FE_FILE}"
    echo ""
    echo "  → Ou a rota foi renomeada/removida e a chamada FE está stale,"
    echo "    ou o matcher de path desta heurística não encontrou (template"
    echo "    literal exótico, prefix /api duplicado, etc). Verifique."
  fi
  echo ""
  echo "Notas:"
  echo "  - heurística best-effort: health e dev são ignorados no lado do BE."
  echo "  - paths com :id/:param são normalizados antes do compare."
  echo "  - false-positives possíveis em chamadas com URL construída dinamicamente."
  echo "============================================================"
} >&2

exit 2
