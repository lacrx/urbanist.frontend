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

# Without origin/main only uncommitted files could be seen, and committed work
# would pass unchecked, so compare against the last commit and say so.
if base=$(git merge-base HEAD origin/main 2>/dev/null); then
  note=""
else
  base=HEAD
  note="(design-gate: no origin/main; checking uncommitted files only)"
fi

css=() inline=() tokens=0
while IFS= read -r f; do
  case "$f" in
    src/*.css) css+=("$f") ;;
    src/*.astro) css+=("$f"); inline+=("$f") ;;
    src/*.tsx | src/*.jsx) inline+=("$f") ;;
    sites/*/tokens/*) tokens=1 ;;
  esac
done < <( { git -c core.quotePath=false diff --name-only --diff-filter=ACMR "$base"
            git -c core.quotePath=false ls-files --others --exclude-standard; } | sort -u)

[ -n "$note" ] && echo "$note" >&2
[ ${#css[@]} -eq 0 ] && [ ${#inline[@]} -eq 0 ] && [ $tokens -eq 0 ] && exit 0

out=""
if [ ${#css[@]} -gt 0 ]; then
  r=$(npx --no-install stylelint "${css[@]}" 2>&1)
  [ $? -ne 0 ] && out+=$'\n'"stylelint:"$'\n'"$(grep -v -i 'experimental\|suppressions\|trace-warnings' <<<"$r")"
fi
if [ ${#inline[@]} -gt 0 ]; then
  # The "fewer than the baseline" note counts files this subset did not scan.
  r=$(npx --no-install design-system inline "${inline[@]}" --baseline inline-baseline.json 2>&1)
  [ $? -ne 0 ] && out+=$'\n'"style attributes:"$'\n'"$(grep -v 'Fewer findings' <<<"$r")"
fi
if [ $tokens -eq 1 ]; then
  r=$(npm run -s validate:tokens 2>&1 && npm run -s contrast:tokens 2>&1 && npm run -s check:tokens 2>&1)
  [ $? -ne 0 ] && out+=$'\n'"tokens:"$'\n'"$(grep -E 'FAIL|error|Stale|^  /|problem' <<<"$r")"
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
