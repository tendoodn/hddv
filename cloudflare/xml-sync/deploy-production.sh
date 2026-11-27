#!/usr/bin/env bash
# One-command production deploy of the Cloud storage Worker (run from repo root or here).
# Needs: Node 20+, a Cloudflare login (`npx wrangler login`) for account cogio34.
set -euo pipefail
cd "$(dirname "$0")"
npx --yes wrangler@4 deploy --config wrangler.storage.production.deploy.json
# Backfill issue_day now instead of waiting for the hourly cron:
npx --yes wrangler@4 d1 execute autotax-xml-production --remote --config wrangler.storage.production.deploy.json \
  --command "SELECT COUNT(*) AS missing_issue_day FROM revisions WHERE issue_day IS NULL"
echo "Deployed. missing_issue_day reaches 0 after the next cron (minute 17 of each hour)."
