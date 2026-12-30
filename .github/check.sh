#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
export PATH="$PWD/node_modules/.bin:$PATH"
git ls-files -z "*.ts" "*.tsx" | xargs -0 prettier --check
# Without --deny-warnings oxlint exits 0 on most of its rules.
oxlint --deny-warnings .
tsc -b
type-coverage --project tsconfig.test.json --strict --at-least 100
git ls-files -z "*.sh" | xargs -0 -n 1 bash -n
vitest run --coverage
npm run build
