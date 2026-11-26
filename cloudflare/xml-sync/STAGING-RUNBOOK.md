# AutoTax Cloud XML — staging access and verification
See `CHECKPOINT.md` for the latest verified Cloudflare resources and tests. No API token, private key, invoice or auth token belongs in chat, GitHub or Drive.

1. Use the existing Cloudflare account only after the owner approves the staging resource plan. Prefer an isolated account or scoped staging resources. Run `wrangler login` in the owner's terminal or set account-owned API token via secret environment variables `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`; verify `wrangler whoami`. For creating workers, Cloudflare Workers product Admin is required; after creation restrict to Editor for the specific staging workers. Separate direct R2/D1 creation/query permissions are needed to provision them. Never request Global API Key; restrict scope and expiration. Do not grant zone/DNS access for private staging.
2. Install a reviewed, pinned Wrangler release from the official registry on an authenticated machine. Run the local JavaScript and SQLite checks with `bash verify-local.sh`. Check `CHECKPOINT.md` for recorded local Miniflare results and current remote verification status.
3. Review Cloudflare's pricing and existing free-tier usage before provisioning. R2 Standard private, no r2.dev/custom public domain. Workers and D1 stay on current plan. Set conservative owner-approved global bytes, daily and monthly counters, and provider alerts/rate limits. Defaults are zero, not automatic purchases. Budget alerts alone are not hard spending caps. Use no live invoices.
4. Create a separate staging D1 and R2 bucket with approved names/IDs. Copy the `.example.json` configs into private working copies, replace all placeholder binding names and database IDs; keep `workers_dev:false`, `preview_urls:false`, all enable flags disabled. Apply `001-schema.sql` through `006-resource-budget.sql` in order to a fresh isolated D1 using `wrangler d1 execute <staging-db> --remote --file=<migration> --config=<storage-config>`; do not apply shared-rights.staging.sql to D1. Confirm exact account and database before any remote operation. The dedicated SQL RPC has been installed on Supabase staging only and ACL/no-session denial verified; do not reapply blindly. Review its SECURITY DEFINER warning and test real staging membership before activation. Set `SUPABASE_PUBLISHABLE_KEY` in grant worker secret/vars via the dashboard (not service role). Do not expose any production key.
5. Deploy validator, grants, maintenance and storage workers through Wrangler (`wrangler deploy --config=<config>`), private service bindings only. No GitHub Actions. No public maintenance path. A separate temporary smoke-test Worker protected by Cloudflare Access (not shipped) may call internal bindings; restrict to named testers, use fixture accounts and short-lived staging tokens stored locally, remove smoke route after testing. Verify disabled gates return 503 before enabling only isolated staging.
6. Populate explicit fixture vaults/grants and approved nonzero limits. Test negative paths first, then two accounts with exact shared owner/group/MST, revoked membership/owner capacity, same-hash replay, concurrent updates, failed upload and late conditional PUT, tombstone metadata, D1 transaction rollback, quota counter and identical raw-byte SHA. Test allowed user download and denied unrelated user. Compare R2/D1 telemetry with admission counters. If any test fails, disable gates and fix the current commit. Do not change production Web or Add-on before remote evidence and actual device tests.
7. Digital signature/format acceptance: locally use approved genuine formats (standard/mtt, purchase/sold, branch MST, optional buyer, adjustment/replacement, namespaces). Synthetic signed fixtures validate crypto plumbing; actual signed originals must be preserved byte-for-byte. Review XMLDSig implementation, trusted CA chain and revocation, signed-element identity, anti-wrapping, and separate tax status. Unsupported format should skip Cloud and retain local workflow, not guess. No legal validity assertion from Cloud storage.

Before enabling the grants Worker, confirm the staging Supabase project has the RPC defined in `personal-rights.staging.sql`. Keep `autotax_cloud_private` outside the Data API's exposed schemas. Confirm anonymous execute is denied and the public wrapper is SECURITY INVOKER. With a staging fixture account, verify a valid personal MST succeeds and that the same access token gives a denial immediately after signing out. Also confirm expiry, forced reset, and invoice-only entitlement deny access. This SQL belongs to Supabase staging and is independent of the D1 migrations.

## Web staging pilot

Reuse the initialized D1 database and private R2 bucket named `autotax-xml-staging` when their account, privacy settings and schema match the checkpoint. The D1 database already has migrations 001–007. The four private Workers are deployed with their staging bindings and disabled gates. Recheck the current versions, route settings and zero limits before pilot activation.

Use the dedicated Git-connected Pages project `autotax-xml-staging` and its protected branch alias `https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev`. Manual preview deployments record the branch and exact commit in Cloudflare. Automatic deployments and the production deployment slot stay disabled. Access covers the project hostname and its deployment subdomains. Verify unauthenticated redirects on both the branch alias and deployment URL before turning on any application gate. For a temporary automated smoke, use a short-lived Access service token on this app alone and remove the policy and token when finished.

Use an Access-protected Pages preview for `feature/cloud-xml-sync`. On that preview, set the service binding `CLOUD_XML_STORAGE` to the private staging storage Worker and set `CLOUD_XML_WEB_ORIGIN` to the exact HTTPS preview origin. Enable the route with `CLOUD_XML_WEB_ENABLED=staging-approved` only after verifying those bindings and the staging Auth project.

For the build, set `AUTOTAX_CLOUD_XML_STAGING=1` and `AUTOTAX_CLOUD_XML_STAGING_PUBLISHABLE_KEY` to the publishable key for `vzunqerkttcctnxzmfot`. Use `node cloudflare/pages/build-by-branch.mjs` with `CF_PAGES_BRANCH=feature/cloud-xml-sync`. An explicit local pilot build can use `node cloudflare/pages/build.mjs --mode=staging --cloud-xml-staging`. The pilot configures the built Web assets for the staging Supabase project. The production build rejects the pilot flag.

Seed the fixture invoice via the storage Worker or upload it on an authorized Cloud miss. Verify a cold IndexedDB restores the exact bytes on a Cloud hit with no Tax XML request. Simulate a known Cloud miss, verify the existing authorized Tax flow and the create-only Cloud upload. Exercise authorization revocation, missing R2 objects, ambiguous identities, account changes during restore and PDF source regressions. A manual sync can retry a failed upload using the original already in IndexedDB. Run the local browser-flow regression checks with `node --test --test-isolation=none cloudflare/pages/cloud-xml-web.test.mjs`.

For two-device acceptance, start a bounded pilot with a seeded synthetic invoice, an active paid MST on a staging fixture account and the explicit staging Cloud grant. Use the same staging identity in two actual browsers with empty app IndexedDB. Let the selected personal MST complete profile setup and verify the original and cursor appear before opening an invoice or starting a Tax session. Check that reloading only requests the delta manifest and opening the cached invoice shows the exact XML. Verify only the assigned MST succeeds, then revoke the fixture paid lot and verify that Cloud returns 403 with a still-valid Auth session. Restore zero limits and remove only the pilot data and temporary Access credentials when finished.

Use a dedicated private staging bucket for AutoTax. If the existing `/tp` workload uses the same Cloudflare account, read combined Standard storage and operations usage before setting any nonzero AutoTax limits. The account's 10 GB-month and free operation allowance are shared by its buckets. Size the pilot for the verified remaining allocation and the approved budget.

## Local storage round trip

Run from the repository root with Node 22.16 or later and Python 3 with SQLite. The test runs the storage and grants Workers with disposable D1 and R2 bindings and the structural validator. Miniflare intercepts the Auth and rights requests and returns synthetic Supabase responses. The pinned workerd build runs with compatibility date 2026-08-06.

```bash
npm install --prefix /tmp/autotax-xml-runtime --no-audit --no-fund --save-exact miniflare@4.20260730.0
NODE_PATH=/tmp/autotax-xml-runtime/node_modules node --experimental-transform-types --test --test-isolation=none cloudflare/xml-sync/storage-runtime.test.mjs
```

## Local signed fixtures

Run from the repository root with Python 3.12 and Node 22.16 or later. The suite creates fixture keys in memory and removes its temporary public certificates when it exits.

```bash
python3 -m venv /tmp/autotax-xml-signatures
/tmp/autotax-xml-signatures/bin/python -m pip install -r cloudflare/xml-sync/signature-fixture-requirements.txt
/tmp/autotax-xml-signatures/bin/python cloudflare/xml-sync/signature_fixture_test.py
```

Official reference: https://developers.cloudflare.com/workers/authorization/ ; https://developers.cloudflare.com/r2/reference/consistency/ ; https://developers.cloudflare.com/r2/pricing/ ; https://developers.cloudflare.com/d1/platform/pricing/ ; https://developers.cloudflare.com/billing/understand/usage-based-billing/ ; https://developers.cloudflare.com/r2/local-development/ .
