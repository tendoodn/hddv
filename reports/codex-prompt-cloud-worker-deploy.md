# Codex: deploy Cloud storage Worker (catalog production + invoice metadata + 7-day purge)

Read the shared memory first: tendoodn/backup, branch ai-memory-sync, ai-sync/. Write a receipt at the end.

## Already done (Claude, 27/11/2026) — do not redo
- Code on hddv main (see CHECKPOINT 28/11 entry): `cloudflare/xml-sync/worker.mjs` (catalog gate accepts production approval, `POST /v1/meta`, meta in manifest/catalog, `scheduled()` cron), `purge.mjs`, `012-revision-meta.sql`, Pages `functions/api/cloud-xml.js` (production catalog now gated by the Worker; `view=meta` POST), web client `putMeta`.
- Production D1 `autotax-xml-production` (7db035a8-…): column `revisions.issue_day`, index `vault_issue_dates`, table `revision_meta` — applied.
- Supabase staging + production: `autotax_cloud_due_purges_v1`, `autotax_cloud_mark_purged_v1` (service_role only) — applied.
- Tests: `node --experimental-transform-types --test --experimental-test-isolation=none cloudflare/xml-sync/{worker,validator,policy,grant,budget,resource-budget,shared-grants,lifecycle-policy}.test.mjs` → 82/82.

## Your steps
1. Staging first: deploy `autotax-xml-sync-staging` from `cloudflare/xml-sync` with `wrangler.storage.staging.example.json` (fill real D1 id). Apply `012-revision-meta.sql` to staging D1 (010 already there). Set vars `CLOUD_XML_META_ENABLED=staging-approved`, keep `CLOUD_XML_CATALOG_ENABLED=staging-approved`. Check: upload XML → `POST /v1/meta` → manifest shows `taxStatus`/`signedDay`.
2. Purge on staging: `wrangler secret put SUPABASE_SERVICE_ROLE_KEY` (staging key), `CLOUD_PURGE_ENABLED=staging-approved`, cron `17 3 * * *`. Make a staging mst_grace row with `delete_at` in the past for a test MST, run `wrangler dev --test-scheduled` or trigger cron, verify R2 objects + D1 rows + vault gone and `purged_at` set.
3. Production deploy `autotax-xml-sync-production` (`wrangler.storage.production.example.json`, D1 id 7db035a8-c628-4219-b7b5-0602c2ee448a, account a7f32d083f6d79e12e48bad0c74fb66f).
   **IMPORTANT:** the file sets `CLOUD_ENABLED: "disabled"`; the live Worker runs with `production-approved`. Set `CLOUD_ENABLED=production-approved` or Cloud goes down.
   Vars: `CLOUD_XML_CATALOG_ENABLED=production-approved`, `CLOUD_XML_META_ENABLED=production-approved`, `CLOUD_PURGE_ENABLED=disabled` until the owner approves after the staging test.
4. Backfill: the cron fills `issue_day` 20 revisions per run (production has 15). Run the cron once manually and check `SELECT COUNT(*) FROM revisions WHERE issue_day IS NULL` = 0.
5. Verify on tracuuhoadon.top: "Chọn" for a period with Cloud invoices that are not on the device shows placeholder rows; after "Tra cứu", the status/signed day reach Cloud (`revision_meta` rows).
6. Purge in production only after the owner says OK: secret `SUPABASE_SERVICE_ROLE_KEY` (production), `CLOUD_PURGE_ENABLED=production-approved`.
7. Then continue R138 (`reports/codex-prompt-r138.md`, packages 0–9).
8. End of session: CHECKPOINT.md + CHANGELOG.md, tested SHA, remote commit, receipt in ai-sync.
