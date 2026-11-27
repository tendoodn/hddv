#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
# Owner policy: never dispatch GitHub Actions unless explicitly requested.
for file in deployment.mjs worker.mjs grant.mjs budget.mjs validator.mjs reconcile.mjs resource-budget.mjs catalog.mjs; do
  node --check "$file"
done
# Run in one process so the test reporter records each case even when the
# execution environment does not preserve Node's child-process test reporting.
node --experimental-transform-types --test --test-isolation=none policy.test.mjs grant.test.mjs worker.test.mjs validator.test.mjs budget.test.mjs resource-budget.test.mjs shared-grants.test.mjs lifecycle-policy.test.mjs
python3 schema_test.py
