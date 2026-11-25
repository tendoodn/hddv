# AutoTax Cloud XML Sync checkpoint

## 2026-11-26 01:00 · Asia/Ho_Chi_Minh

- Latest tested code commit on `tendoodn/hddv:feature/cloud-xml-sync` is `a1fd60cc7348306bc8dc35b44e7f267ecbca7543`. The personal Cloud grant now uses a dedicated boolean RPC that checks the caller's current Auth session, account status, and existing personal MST entitlement. An unavailable RPC fails closed. The existing AutoTax MST RPC and shared grant path were preserved.
- `bash cloudflare/xml-sync/verify-local.sh` passed 62 JavaScript tests and 9 Python SQLite tests. A separate local PGlite 0.6.0 fixture run passed 18 checks covering valid sessions, missing/malformed/mismatched/revoked/expired sessions, wrong or nonpersonal MST rights, forced password reset, unconfirmed email and anonymous ACL. The fixture used the checked-in MST wrapper with synthetic downstream rights and no live customer rows.
- Applied `autotax_cloud_personal_allowed_v1_staging` to Supabase staging project `vzunqerkttcctnxzmfot` only. Catalog readback confirmed an invoker wrapper, a private definer helper, no anonymous access, authenticated wrapper access, no authenticated SELECT on `auth.sessions`, and denial without a session. The staging security advisor did not list these new functions. A real sign-out replay with a fixture access token remains unverified.
- GitHub returned zero PR workflow runs for the code SHA. No branch-push workflow applies. Vercel APK preview for the same SHA was blocked by project collaboration settings. [Vercel preview status](https://vercel.com/hddv/autotax-apk-build/6GzQSqAktfNN4ThM7KS15NzpcjZY)
- `tendoodn/tax` remote `main` still points to `4543f77ed81d09cd550ba498618d6d26bde7228f`, with candidate manifest `1.3.0.3.a`. The development branch is absent and the Add-on base for Cloud XML has not been verified.

## 2026-11-26 00:00 catch-up · Asia/Ho_Chi_Minh

- Development branch: `tendoodn/hddv:feature/cloud-xml-sync`. Baseline `96f4a169742a4b41b649f18b890e2c29df891ac8`. Verified code commit `9d8eafe01e3aec84f450618f2f369cde1512178a` fixes the local test runner to report each individual case in Codex Cloud.
- `bash cloudflare/xml-sync/verify-local.sh` on Node 24.22.3 passed 62 JavaScript tests and 9 Python SQLite tests. `git diff --check` passed.
- A separate local smoke check with Miniflare 4.20260730.0 and workerd 2026-07-30 applied migrations 001–006 to an ephemeral D1 binding, ran two concurrent requests against the maintenance Worker and verified a single abandonment and byte refund. It checked the zero-byte R2 marker and its reservation metadata and confirmed a conditional late write could not overwrite it. The local binary required compatibility date 2026-08-06, earlier than the staging example. Remote Cloudflare validation remains pending.
- GitHub returned zero PR workflow runs for the code SHA. The branch has no applicable push workflow under `.github/workflows`. Vercel reported the separate APK preview as `BLOCKED` with a project collaboration/account configuration link and no build events for the code SHA. Track Cloud XML staging separately. [Vercel preview status](https://vercel.com/hddv/autotax-apk-build/Ggrc3CGiE5Ta8Mun6rUGQTkMLjoK)
- The `tendoodn/tax` checkout showed `main` at `4543f77ed81d09cd550ba498618d6d26bde7228f`. The remote did not have `feature/cloud-xml-sync`. Confirm the Add-on source version and base commit before creating the branch or editing that repository.

## Next session

Read the current HEAD, `PHASE2C.md`, `STAGING-RUNBOOK.md`, and the actual Worker and Add-on source. Stay in Phase 2C until the staging gates are evidenced. The Codex Cloud instance showed neither Cloudflare credentials nor a configured identity. Verify the staging account, existing resources, scoped permissions, and approved budget before remote Cloudflare operations. Verify the staging RPC with a real fixture sign-out and confirm the private schema is outside the Data API exposure list. Run the staging cases for D1 rollback and concurrent reservations, R2 conditional writes and metadata, and live rights/revocation with synthetic invoices and test accounts. Continue locally with signed-fixture acceptance described in `PHASE2C.md` when staging is blocked.

Use private R2 for XML, Workers for authorization and synchronization, D1 for metadata, and IndexedDB for the client cache. Preserve the current PDF flow. Do not store XML in Supabase or call the Tax API again for XML already in Cloud. Use the development branch, protect credentials and customer data, and keep spending within the approved scope.
