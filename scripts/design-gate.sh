#!/usr/bin/env bash
# Design-token gate for coding agents, run when an agent tries to finish.
#
# Lints only the UI files changed since origin/main (committed, staged,
# unstaged and untracked), against the same baselines CI uses, so existing
# debt never blocks and a new hardcoded value always does. Prints the
# findings and exits 2, which a Claude Code Stop hook treats as "keep going"
# and feeds back to the model. The pi extension .pi/extensions/design-gate.ts
# reads the same exit code. Exits 0 with no output when clean or when nothing
# relevant changed.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 0

base=$(git merge-base HEAD origin/main 2>/dev/null || echo HEAD)
changed=$( { git diff --name-only --diff-filter=ACMR "$base"; git ls-files --others --exclude-standard; } | sort -u)

css=$(grep -E '^src/.*\.(css|astro)$' <<<"$changed" || true)
inline=$(grep -E '^src/.*\.(tsx|jsx|astro)$' <<<"$changed" || true)
tokens=$(grep -E '^sites/[^/]+/tokens/' <<<"$changed" || true)
[ -z "$css$inline$tokens" ] && exit 0

out=""
if [ -n "$css" ]; then
  # shellcheck disable=SC2086
  r=$(npx --no-install stylelint $css 2>&1 | grep -v -i 'experimental\|suppressions\|trace-warnings') \
    || out+=$'\n'"stylelint:"$'\n'"$r"
fi
if [ -n "$inline" ]; then
  # shellcheck disable=SC2086
  # The "fewer than the baseline" note counts files this subset did not scan.
  r=$(npx --no-install design-system inline $inline --baseline inline-baseline.json 2>&1) \
    || out+=$'\n'"style attributes:"$'\n'"$(grep -v 'Fewer findings' <<<"$r")"
fi
if [ -n "$tokens" ]; then
  r=$(npm run -s validate:tokens 2>&1 && npm run -s contrast:tokens 2>&1 && npm run -s check:tokens 2>&1) \
    || out+=$'\n'"tokens:"$'\n'"$(grep -E 'FAIL|error|Stale|^  /|problem' <<<"$r")"
fi

[ -z "$out" ] && exit 0
{
  echo "Design-token gate failed on files you changed. Fix these before finishing:"
  echo "$out"
  echo
  echo "Use a variable from sites/<site>/TOKENS.md. If none fits, add a semantic token"
  echo "rather than a raw value. After a token edit, run npm run build:tokens."
} >&2
exit 2
