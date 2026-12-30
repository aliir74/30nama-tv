#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
export PATH="$PWD/node_modules/.bin:$PATH"
git ls-files -z "*.ts" "*.tsx" | xargs -0 prettier --check
# Without --deny-warnings oxlint exits 0 on most of its rules.
# Scan raw source so that a directive cannot suppress its own lint rule.
suppressions='(oxlint|eslint)-disable|type-coverage:[[:space:]]*ignore|prettier-ignore|@ts-(ignore|expect-error|nocheck)|(istanbul|v8|c8)[[:space:]]+ignore|node:coverage'
matches=$(git grep --untracked -iE "$suppressions" -- '*.js' '*.mjs' '*.ts' '*.tsx') || {
  status=$?
  if (( status != 1 )); then exit "$status"; fi
}
if [[ -n "$matches" ]]; then
  printf '%s\n' "$matches" >&2
  exit 1
fi
oxlint --deny-warnings .
tsc -b
type-coverage --project tsconfig.test.json --strict --at-least 100
git ls-files -z "*.sh" | xargs -0 -n 1 bash -n
vitest run --coverage
npm run build
