#!/usr/bin/env bash
# PostToolUse hook for Edit/Write on backend files.
# Reads the tool input from stdin (JSON), greps the touched file for
# obvious anti-patterns, and writes warnings to stderr (non-blocking).
#
# Wire-up: see .claude/settings.json → hooks.PostToolUse.
# Spec: https://docs.anthropic.com/en/docs/claude-code/hooks

set -uo pipefail

# Read the entire stdin payload
payload="$(cat || true)"
[ -z "$payload" ] && exit 0

# Extract file path. Try jq first; fall back to a simple grep.
file=""
if command -v jq >/dev/null 2>&1; then
  file="$(printf '%s' "$payload" | jq -r '.tool_input.file_path // empty' 2>/dev/null || true)"
fi
if [ -z "$file" ]; then
  file="$(printf '%s' "$payload" | sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
fi

# Only run on backend source files
case "$file" in
  *apps/api/src/*.ts) ;;
  *) exit 0 ;;
esac

# Skip test files (different rules apply) and the generated Prisma client
case "$file" in
  *.spec.ts|*.test.ts|*__tests__*|*apps/api/src/generated/*) exit 0 ;;
esac

[ -f "$file" ] || exit 0

# --------------------------------------------------------------------
# Lightweight anti-pattern checks. Keep these fast — pure bash + grep.
# All warnings go to stderr; we never exit non-zero (advisory only).
# --------------------------------------------------------------------

warn() {
  printf '⚠️  [backend-hook] %s\n' "$1" >&2
}

# B-C4: throw new Error(...) outside infrastructure
case "$file" in
  */modules/*/domain/*|*/modules/*/application/*)
    if grep -nE 'throw[[:space:]]+new[[:space:]]+Error\(' "$file" >/dev/null; then
      lines="$(grep -nE 'throw[[:space:]]+new[[:space:]]+Error\(' "$file" | head -3)"
      warn "B-C4: 'throw new Error(...)' detected — use AppError subclasses with ErrorCodes (see patterns/backend.md § Error handling). Lines: $lines"
    fi
    ;;
esac

# B-H12: console.* in API source. Lines under an explicit no-console disable
# (the env check runs before the logger exists) are intentional.
if ! grep -qE '^/\*[[:space:]]*eslint-disable[[:space:]]+no-console' "$file"; then
  lines="$(awk '/eslint-disable-next-line[[:space:]]+no-console/{skip=1; next} /(^|[^A-Za-z0-9_.])console\.(log|error|warn|info|debug)([^A-Za-z0-9_]|$)/{ if (!skip) print FNR": "$0 } {skip=0}' "$file" | head -3)"
  if [ -n "$lines" ]; then
    warn "B-H12: console.* detected — use ILoggerProvider (Pino) instead. Lines: $lines"
  fi
fi

# B-C13: model call outside the ILlmProvider port (R23). The SDK is allowed
# only in its adapter.
case "$file" in
  */core/provider/llm/*) ;;
  *)
    if grep -nE "(api\.openai\.com|api\.anthropic\.com|fetch\(.*openai|fetch\(.*anthropic|from[[:space:]]+['\"](openai|@anthropic-ai/[^'\"]+|@langchain/[^'\"]+|langchain[^'\"]*|@ai-sdk/[^'\"]+)['\"])" "$file" >/dev/null; then
      warn "B-C13: direct LLM API/SDK usage detected — go through the ILlmProvider port (its adapter lives in core/provider/llm/; see .claude/skills/ai-backend/SKILL.md)."
    fi
    ;;
esac

# B-C7: raw SQL built by interpolating a runtime value into an *Unsafe call
# (placeholders passed as params, or a CONSTANT interpolated, are fine). The
# SQL often starts on the next line, so a few lines after the call count too.
if awk '/\$(query|execute)RawUnsafe/{flag=8} flag>0 {print; flag--}' "$file" | grep -qE '\$\{[a-z]'; then
  warn "B-C7: \$queryRawUnsafe/\$executeRawUnsafe with an interpolated value — pass values as \$N params or use \$queryRaw\`...\`."
fi

# B-H3: Prisma catch block likely missing mapPrismaError
# Heuristic: file uses prisma.<model>.<verb>( and has a catch block but no mapPrismaError reference.
if grep -nE '\bprisma\.[a-zA-Z_]+\.(find|create|update|delete|upsert|count|aggregate|groupBy)[A-Za-z]*\(' "$file" >/dev/null; then
  if grep -nE '\}[[:space:]]*catch[[:space:]]*\(' "$file" >/dev/null; then
    if ! grep -q 'mapPrismaError' "$file"; then
      warn "B-H3: Prisma operation with a catch block but no mapPrismaError(...) — wrap rethrow with mapPrismaError (see patterns/backend.md § Prisma Repository)."
    fi
  fi
fi

# B-C9: Use case method receiving Request/Response
case "$file" in
  *.use-case.ts)
    if grep -nE '\b(req|request|res|response)[[:space:]]*:[[:space:]]*(Request|Response)\b' "$file" >/dev/null; then
      warn "B-C9: use case appears to take Express Request/Response — use cases must receive DTOs and return DTOs."
    fi
    ;;
esac

# B-C10: domain/application importing infrastructure
case "$file" in
  */modules/*/domain/*|*/modules/*/application/*)
    if grep -nE 'from[[:space:]]+["'\''](\.\./)*infrastructure/|from[[:space:]]+["'\'']@core/(provider|database|service|http|config)["/'\'']|from[[:space:]]+["'\'']@modules/[^"'\'']*/infrastructure/' "$file" >/dev/null; then
      warn "B-C10: domain/application file imports an infrastructure impl (own infrastructure/, @core/{provider,database,service,http,config}, or another module's infrastructure/) — invert the dependency (port in domain/ or shared/provider, impl injected by token; config through DI_TOKENS.AppConfig)."
    fi
    ;;
esac

# B-C14: auth/scope middleware FACTORY passed without being invoked
# (`router.use(authMiddleware)` instead of `router.use(authMiddleware())`).
# Express calls the factory as if it were the handler: it returns a function
# and never calls next() → every request on that router hangs AND the guard is
# not applied. Single-line form only (the vitest guard route-mount.spec.ts
# parses the multi-line form).
case "$file" in
  */route/*|*/routes/*|*/http/app.ts)
    if grep -nE '\.(use|get|post|put|patch|delete|all)\([^)]*\b(authMiddleware|emailVerificationAuthMiddleware|apiTokenAuthMiddleware|rejectScopedTokens|requireScope|bearerFromQueryToken)\b[[:space:]]*[,)]' "$file" >/dev/null; then
      lines="$(grep -nE '\.(use|get|post|put|patch|delete|all)\([^)]*\b(authMiddleware|emailVerificationAuthMiddleware|apiTokenAuthMiddleware|rejectScopedTokens|requireScope|bearerFromQueryToken)\b[[:space:]]*[,)]' "$file" | head -3)"
      warn "B-C14: middleware factory passed without being CALLED — write authMiddleware() (with parentheses); as written every request on this router hangs. Lines: $lines"
    fi
    ;;
esac

# B-H5: dependency injected by a bare string
if grep -nE '@inject\([[:space:]]*["'\'']' "$file" >/dev/null; then
  lines="$(grep -nE '@inject\([[:space:]]*["'\'']' "$file" | head -3)"
  warn "B-H5: @inject with a string literal — use @inject(DI_TOKENS.X) (core/container/tokens.ts). Lines: $lines"
fi

# B-H8: a paginated list (the repository speaks of pages) whose findMany never
# takes skip/take. Bounded reads (per account, by ids) are not lists.
case "$file" in
  */prisma-*repository.ts)
    if grep -qE '\.findMany\(' "$file" && grep -qE 'Paginat|\bpage\b' "$file"; then
      if ! awk '/\.findMany\(/{flag=8} flag>0 {print; flag--}' "$file" | grep -qE '\b(skip|take)\b'; then
        warn "B-H8: paginated list with a findMany without skip/take — list endpoints must paginate."
      fi
    fi
    ;;
esac

# --------------------------------------------------------------------
# R30: structure (.claude/patterns/backend-modules.md). Early, per-edit
# hints — no test checks them.
# --------------------------------------------------------------------
rel="${file#*apps/api/src/}"
base="$(basename "$rel")"

case "$rel" in
  modules/*/*)
    inner="${rel#modules/*/}"
    inner_dir="$(dirname "$inner")"
    expect=""
    case "$inner_dir" in
      .) case "$base" in *.module.ts) ;; *) warn "R30: loose file in the module root — only <module>.module.ts lives there (backend-modules.md §2.5)." ;; esac ;;
      # Named exception (backend-modules.md §11): payload types, not an entity.
      domain/entity) [ "$base" = "webhook-event.ts" ] || expect='\.entity\.ts$' ;;
      domain/repository) expect='-repository\.interface\.ts$' ;;
      domain/provider) expect='\.interface\.ts$' ;;
      domain/value-object|constant|util) expect='^[a-z0-9-]+\.ts$' ;;
      application/use-case) warn "R30: '$base' is loose in application/use-case — group it by feature: application/use-case/<feature>/ (backend-modules.md §2.2)." ;;
      application/use-case/*/*) warn "R30: '$inner_dir' is nested too deep — use-case/ has one level, the feature (backend-modules.md §2.2)." ;;
      application/use-case/*) ;;
      application/dto) expect='\.dto\.ts$' ;;
      application/service) expect='\.(service|builder|generator|template)\.ts$' ;;
      application/listener) expect='^register-[a-z0-9-]+-listeners\.ts$' ;;
      infrastructure/route) expect='\.routes\.ts$' ;;
      infrastructure/controller) expect='\.controller\.ts$' ;;
      infrastructure/repository) expect='^(prisma|cached)-[a-z0-9-]+[.-]repository\.ts$|\.transaction\.ts$' ;;
      infrastructure/middleware) expect='\.middleware\.ts$' ;;
      infrastructure/job) expect='\.job\.ts$' ;;
      infrastructure/health) expect='-health\.ts$' ;;
      infrastructure/provider|test|test/*) ;;
      *) warn "R30: '$inner_dir' is outside the module skeleton (backend-modules.md §2.2–§2.3 closed list)." ;;
    esac
    if [ -n "$expect" ] && ! printf '%s' "$base" | grep -qE -- "$expect"; then
      warn "R30: '$base' does not carry the suffix of '$inner_dir' (backend-modules.md §2.5)."
    fi
    ;;
  shared/*)
    if grep -nE 'from[[:space:]]+["'\'']@(modules|core)/' "$file" >/dev/null; then
      warn "R30: shared/ imports a module or core/ — shared/ imports nobody (backend-modules.md §7)."
    fi
    ;;
esac

exit 0
