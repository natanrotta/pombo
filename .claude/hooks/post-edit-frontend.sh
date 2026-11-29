#!/usr/bin/env bash
# PostToolUse hook for Edit/Write on frontend files.
# Greps for project-specific anti-patterns: yellow/orange tones, hardcoded hex,
# Chakra v2 props, raw inputs, hardcoded routes, color-mode conditionals and
# the web structure rules (frontend-modules.md).
# All warnings go to stderr; advisory only (never blocking).

set -uo pipefail

payload="$(cat || true)"
[ -z "$payload" ] && exit 0

file=""
if command -v jq >/dev/null 2>&1; then
  file="$(printf '%s' "$payload" | jq -r '.tool_input.file_path // empty' 2>/dev/null || true)"
fi
if [ -z "$file" ]; then
  file="$(printf '%s' "$payload" | sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
fi

# Only frontend source files
case "$file" in
  *apps/web/src/*.ts|*apps/web/src/*.tsx) ;;
  *) exit 0 ;;
esac

# Skip what is allowed to break these rules: the theme (raw rgba texture), the
# vendored Chakra v3 snippets (`color-mode.tsx` *defines* useColorMode) and
# test code.
case "$file" in
  *apps/web/src/app/theme/*|*apps/web/src/components/ui/*) exit 0 ;;
  *apps/web/src/test/*|*.spec.ts|*.spec.tsx) exit 0 ;;
esac

[ -f "$file" ] || exit 0

warn() {
  printf '⚠️  [frontend-hook] %s\n' "$1" >&2
}

# F-C3: yellow / orange / amber tones — hard project rule
if grep -nEi '\b(yellow|orange|amber|gold)\.[0-9]{2,3}|#(ff[a-f0-9]{2}00|ffd700|ffa500|ff8c00)\b' "$file" >/dev/null; then
  lines="$(grep -nEi '\b(yellow|orange|amber|gold)\.[0-9]{2,3}|#(ff[a-f0-9]{2}00|ffd700|ffa500|ff8c00)\b' "$file" | head -3)"
  warn "F-C3: yellow/orange/amber/gold detected — project rule forbids these. Use status.warning (purple), status.error (red) or status.success (green). Lines: $lines"
fi

# F-C21: Chakra v2 props that SILENTLY survive into v3.
# `colorScheme` is the dangerous one: v3's generated types repurpose it as the
# native CSS `color-scheme` property (typed as a free string), so a leftover
# `colorScheme="brand"` type-checks and lints clean while the component quietly
# loses its palette. tsc cannot catch this class — only a grep can.
if grep -nE '\bcolorScheme=' "$file" >/dev/null; then
  lines="$(grep -nE '\bcolorScheme=' "$file" | head -3)"
  warn "F-C21: \`colorScheme\` is a Chakra v2 prop — v3 renamed it to \`colorPalette\`. It still type-checks (v3 maps it to the CSS \`color-scheme\` property), so the component silently loses its palette. Lines: $lines"
fi
# Same family: the v2 gradient string is still a valid CSS-prop string in v3.
if grep -nE 'bgGradient=\{?["'\''](linear|radial)\(' "$file" >/dev/null; then
  lines="$(grep -nE 'bgGradient=\{?["'\''](linear|radial)\(' "$file" | head -3)"
  warn "F-C21: v2 \`bgGradient\` string — it type-checks and renders nothing in v3. Use bgGradient=\"to-br\" + gradientFrom/gradientTo, or backgroundImage. Lines: $lines"
fi

# F-C2: hardcoded hex outside theme — components only (.tsx). Plain .ts files
# with hex are data, not styling.
case "$file" in
  *.tsx)
    if grep -nE '#[0-9a-fA-F]{3,8}\b' "$file" | grep -vE '(//|/\*|\*)' >/dev/null; then
      lines="$(grep -nE '#[0-9a-fA-F]{3,8}\b' "$file" | grep -vE '(//|/\*|\*)' | head -3)"
      warn "F-C2: hardcoded hex color detected — use semantic tokens (bg.*, text.*, border.*, status.*). Lines: $lines"
    fi
    ;;
esac

# F-H25: deep import into another module (only its index.ts is public).
# The router (lazy pages), the provider tree and the composition root are the
# readers of module internals (frontend-modules.md § How modules meet).
case "$file" in
  *apps/web/src/app/*|*apps/web/src/core/di/repositories.ts) ;;
  *)
    own_module="$(printf '%s' "$file" | sed -n 's#.*apps/web/src/modules/\([^/]*\)/.*#\1#p')"
    deep="$(grep -nE "from ['\"]@/modules/[a-z-]+/" "$file" | grep -vE "@/modules/${own_module:-__none__}/" | head -3)"
    [ -n "$deep" ] && warn "F-H25: deep import into another module — import from its index.ts (@/modules/<name>). Lines: $deep"
    ;;
esac

case "$file" in
  *apps/web/src/modules/*/presentation/*)
    # F-H26: presentation importing infrastructure
    if grep -nE "from ['\"][^'\"]*/infrastructure/" "$file" >/dev/null; then
      lines="$(grep -nE "from ['\"][^'\"]*/infrastructure/" "$file" | head -3)"
      warn "F-H26: presentation importing infrastructure — resolve the repository through core/di and consume it in a presentation/hooks hook. Lines: $lines"
    fi
    ;;
esac

# F-C1: a page or component that reads the HTTP client or the repository registry
case "$file" in
  *apps/web/src/modules/*/presentation/pages/*|*apps/web/src/modules/*/presentation/components/*|*apps/web/src/shared/components/*)
    if grep -nE "from ['\"]@/core/(http/httpClient|di/repositories)['\"]" "$file" >/dev/null; then
      warn "F-C1: httpClient or the repository registry read in a component — move the request into the module's presentation/hooks hook."
    fi
    ;;
esac

# F-H29: a query or mutation defined outside a hook
case "$file" in
  */presentation/hooks/*|*apps/web/src/shared/hooks/*|*apps/web/src/core/*) ;;
  *)
    if grep -nE '(^|[^A-Za-z0-9_.])(useQuery|useMutation|useInfiniteQuery)[[:space:]]*[<(]' "$file" >/dev/null; then
      lines="$(grep -nE '(^|[^A-Za-z0-9_.])(useQuery|useMutation|useInfiniteQuery)[[:space:]]*[<(]' "$file" | head -3)"
      warn "F-H29: query/mutation defined outside a hook — move it to the module's presentation/hooks (or shared/hooks when it is cross-module). Lines: $lines"
    fi
    ;;
esac

# F-C7: hardcoded API path
if grep -nE 'fetch\(["'\''][^"'\'']*\/api\/|axios\.(get|post|put|delete|patch)\(["'\''][^"'\'']*\/api\/' "$file" >/dev/null; then
  warn "F-C7: hardcoded API path / direct fetch — go through repositories.<name>.<method>() (see patterns/frontend.md § HTTP Client)."
fi

# F-C9: hardcoded route literals (heuristic: navigate("/..."))
if grep -nE 'navigate\(["'\'']/[a-zA-Z]' "$file" >/dev/null; then
  lines="$(grep -nE 'navigate\(["'\'']/[a-zA-Z]' "$file" | head -3)"
  warn "F-C9: hardcoded route in navigate(...) — use ROUTE_PATHS.<key>.replace(':id', id). Lines: $lines"
fi

# F-H8: a spinner as the loading state. `size="xs"` / `"sm"` is an inline busy
# mark (inside a button, a row or an avatar), which is fine.
if grep -nE '<Spinner([[:space:]/>]|$)' "$file" | grep -vE 'size="(xs|sm)"' >/dev/null; then
  lines="$(grep -nE '<Spinner([[:space:]/>]|$)' "$file" | grep -vE 'size="(xs|sm)"' | head -3)"
  warn "F-H8: Spinner as a loading state — use a skeleton shaped like the content (shared/components/skeletons). Lines: $lines"
fi

# F-H16: useColorMode() conditional — the mode switchers (setColorMode /
# toggleColorMode) are the legitimate readers of the current mode, plus the
# Google button, whose third-party widget takes its theme as a string prop.
case "$file" in
  */GoogleSignInButton.tsx) ;;
  *)
    if grep -nE 'useColorMode\(' "$file" >/dev/null && ! grep -qE '(setColorMode|toggleColorMode)' "$file"; then
      warn "F-H16: useColorMode() detected — prefer semantic tokens with _dark variants instead of color-mode conditionals."
    fi
    ;;
esac

# F-H6: raw Chakra Input/Textarea/Select in feature folders (allowed in
# shared/components/forms/). A file that composes the `Field` snippet itself is
# the sanctioned exception (RHF `register()`, an input inside a popover anchor).
case "$file" in
  *apps/web/src/shared/components/forms/*) ;;
  *)
    if grep -nE '<(Input|Textarea|Select)([[:space:]>]|$)' "$file" >/dev/null && ! grep -qE "from ['\"]@/components/ui/field['\"]" "$file"; then
      lines="$(grep -nE '<(Input|Textarea|Select)([[:space:]>]|$)' "$file" | head -3)"
      warn "F-H6: raw Chakra <Input>/<Textarea>/<Select> outside shared/components/forms — use FormField / TextAreaField / SelectField (see patterns/frontend.md § Forms). Lines: $lines"
    fi
    ;;
esac

# F-C8: hardcoded user-visible strings (very crude — only flag obvious cases of button text)
# We skip aria-label and a few common attributes that are sometimes okay literal.
if grep -nE '<Button[^>]*>[A-Za-zÀ-ÿ]{3,}' "$file" >/dev/null; then
  if ! grep -q 'useTranslation' "$file" && ! grep -q '\bt(' "$file"; then
    warn "F-C8: literal text in JSX without useTranslation — every user-visible string must go through i18n (3 locales)."
  fi
fi

# F-C20: kitchen-sink hook detection — ONE hook with >2 useQuery calls.
# Counted per hook declaration (a file may export several focused hooks).
# Heuristic: only flag hooks under modules/*/presentation/hooks (not shared/).
case "$file" in
  *apps/web/src/modules/*/presentation/hooks/*.ts|*apps/web/src/modules/*/presentation/hooks/*.tsx)
    worst="$(awk '
      /^(export )?(function|const) use[A-Za-z0-9]*/ { name = $0; sub(/^(export )?(function|const) /, "", name); sub(/[^A-Za-z0-9].*/, "", name); count[name] = 0; cur = name }
      /(^|[^A-Za-z0-9_])useQuery[[:space:]]*[<(]/ { if (cur != "") count[cur]++ }
      END { max = 0; who = ""; for (k in count) if (count[k] > max) { max = count[k]; who = k }; if (max > 2) print max " " who }
    ' "$file" 2>/dev/null)"
    if [ -n "$worst" ]; then
      warn "F-C20: ${worst%% *} useQuery calls in ${worst#* } — likely kitchen-sink. Split into focused hooks (one principal query + mutations). See patterns/frontend.md § Data-fetching scope."
    fi
    ;;
esac

# F-H20: staleTime literal numérico (ex: `staleTime: 60_000` ou `5 * 60_000`).
# `staleTime: 0` é intencional (polling) — escape.
case "$file" in
  *apps/web/src/core/query/queryClient.ts|*apps/web/src/core/query/staleTimes.ts) ;;
  *)
    if grep -nE 'staleTime:[[:space:]]+[1-9]' "$file" >/dev/null; then
      lines="$(grep -nE 'staleTime:[[:space:]]+[1-9]' "$file" | head -3)"
      warn "F-H20: staleTime literal detectado — importar STALE_TIMES (default|reference|volatile|subscription) de core/query/staleTimes.ts. Lines: $lines"
    fi
    ;;
esac

# F-H21: queryKey montado via spread inline `[...queryKeys.X.Y(), ...]`.
# Sintoma: factory que não aceita params, callsite estende manualmente.
case "$file" in
  *apps/web/src/core/query/queryKeys.ts) ;;
  *)
    if grep -nE '\[\.\.\.queryKeys\.[a-zA-Z]+\.[a-zA-Z]+\(\),' "$file" >/dev/null; then
      lines="$(grep -nE '\[\.\.\.queryKeys\.[a-zA-Z]+\.[a-zA-Z]+\(\),' "$file" | head -3)"
      warn "F-H21: queryKey via spread inline — params devem ir na assinatura do factory (ver devices.qr(id)). Lines: $lines"
    fi
    ;;
esac

# F-C6 (reinforce): `queryKeys.X.all` em invalidateQueries — invalidação ampla
# (refetch de TODOS os shards). Use sub-keys (.list(), .detail(id), .groups(id)).
if grep -nE 'invalidateQueries\s*\(\s*\{\s*queryKey:\s*queryKeys\.[a-zA-Z]+\.all' "$file" >/dev/null; then
  lines="$(grep -nE 'invalidateQueries\s*\(\s*\{\s*queryKey:\s*queryKeys\.[a-zA-Z]+\.all' "$file" | head -3)"
  warn "F-C6: invalidateQueries(queryKeys.X.all) — invalidação ampla. Preferir sub-key cirúrgico (.list(), .detail(id), .groups(id)). Lines: $lines"
fi

exit 0
