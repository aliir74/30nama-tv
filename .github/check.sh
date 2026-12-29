#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
export PATH="$PWD/node_modules/.bin:$PATH"
git ls-files -z "*.ts" "*.tsx" | xargs -0 prettier --check
oxlint .
tsc -b
type-coverage --project tsconfig.app.json --strict --at-least 100
vitest run --passWithNoTests=false --coverage --coverage.include="src/**/*.{ts,tsx}" --coverage.thresholds.100=true
npm run build
