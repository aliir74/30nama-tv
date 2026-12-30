#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
export PATH="$PWD/node_modules/.bin:$PATH"
git ls-files -z "*.ts" "*.tsx" | xargs -0 prettier --check
# Without --deny-warnings oxlint exits 0 on most of its rules.
# Scan raw source so that a directive cannot suppress its own lint rule.
git ls-files -z --cached --others --exclude-standard -- '*.ts' '*.tsx' '*.js' '*.mjs' | node --input-type=module -e '
import { readFileSync } from "node:fs";
const blocked = /(?:oxlint|eslint)-(?:disable|enable)|type-coverage:\s*ignore|prettier-ignore|@ts-(?:ignore|expect-error|nocheck)|(?:istanbul|v8|c8)\s+(?:ignore|disable)|node:coverage|pragma[:\s]*no\s*(?:cover|branch)|#\s*(?:noqa|type:\s*ignore|ty:\s*ignore|mypy:|ruff:|fmt:)/i;
const files = readFileSync(0,"utf8").split("\0").filter(Boolean);
if (!files.length) throw new Error("No sources found");
for (const path of files) {
  const source = readFileSync(path,"utf8");
  if (blocked.test(source)) {
    console.error(path + ": suppression directives are forbidden");
    process.exitCode = 1;
  }
}'
oxlint --deny-warnings .
tsc -b
type-coverage --project tsconfig.test.json --strict --at-least 100
git ls-files -z "*.sh" | xargs -0 -n 1 bash -n
vitest run --coverage
npm run build
