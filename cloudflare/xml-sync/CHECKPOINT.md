# AutoTax Cloud XML Sync checkpoint

## 2026-11-26 06:00 · Web pilot follow-up · Asia/Ho_Chi_Minh

- Latest tested Web commit on `tendoodn/hddv:feature/cloud-xml-sync` is `c2ce94de905f04a39f009ef0699cc7d8219cf5df`. Concurrent background XML sync and detail reads now share one in-flight operation per account, MST, search epoch and canonical invoice identity. The reproduced sequence of two Cloud reads, two Tax downloads and two Cloud writes became one of each on a confirmed miss. A shared failed Cloud check is released for a later retry without calling Tax.
- Verified 86 Web build, browser-flow and sold-XML results, 67 Worker JavaScript results and 9 SQLite tests. The local staging build and the Chromium Pages/IndexedDB restoration check passed. The separate PDF-source regression had the same 7 failures as the recorded baseline. GitHub reported zero PR workflow runs and no Web/Cloud XML deployment status for this SHA.
- No Cloudflare staging credentials or identity were available. The user confirmed an existing R2 bucket for `/tp`. Before setting a nonzero AutoTax budget, verify remaining storage and operation allowance for the shared Cloudflare account and use a dedicated private bucket. No remote resources or billing were changed.

## Web pilot integration · 2026-11-26 · Asia/Ho_Chi_Minh

- Latest tested code commit on `tendoodn/hddv:feature/cloud-xml-sync` is `5ed74e53f2bbdc3e3d8f9781f8e240c237fcc2a9`. The default-disabled Web pilot connects `primeInvoiceXml` and `loadDetails` to the same-origin Pages bridge and private Cloud XML Worker. Local IndexedDB originals retain precedence during normal reads. A Cloud hit is byte- and identity-verified and restored using the Web XML parser. Only an authorized, exact Cloud miss permits the existing Tax XML download. The bridge admits create-only uploads and manual sync can reuse a local original after a confirmed miss.
- The Worker lookup now handles a Tax list's unpadded invoice number and omitted buyer MST for sold invoices. Ambiguous candidates return 409 and a known revision with a missing R2 object returns 503. Neither status permits Web to fall back to Tax.
- Local verification passed 84 Web build, browser-flow and sold-XML regression results, 67 JavaScript Worker results, 9 SQLite tests and the Miniflare D1/R2 round trip. Chromium restored an exact original through the Pages handler with a simulated storage response, then read it through the real parser and scoped IndexedDB without a Tax request. Both local build modes passed; the production build rejects the pilot flag. The separate PDF-source regression still has the same 7 failures as the pre-change Web baseline. GitHub returned zero PR workflow runs and no status from a Web or Cloud XML deployment.
- Codex Cloud still has no Cloudflare staging credentials or configured identity. No remote Cloudflare configuration, production deployment, or Supabase data writes were made in this session. The staging build and binding requirements are in `STAGING-RUNBOOK.md`.

## Web priority confirmed 2026-11-26 · Asia/Ho_Chi_Minh

- The owner paused APK work and prioritized finishing Web. The Automation now targets `tendoodn/hddv:feature/cloud-xml-sync` for Web and its Cloud services. APK, Android/Lite and Add-on integration are deferred. Track CI/CD relevant to Web and Cloud XML.
- Latest tested code commit is `a183a6b4706004c47a66647c142b1a6bb6c332eb`. The storage Worker supports an exact invoice identity lookup scoped to the caller's current vault and MST. It returns the latest original XML and SHA, rechecks authorization before returning a 404, and returns 503 when a published object is missing. Existing SHA-based downloads remain available.
- Local verification passed 67 JavaScript results, 9 SQLite tests and the Workerd storage/grants round trip. Workerd tested latest revision, isolated vaults, wrong MST, revocation before a miss and a missing R2 object. GitHub returned zero PR workflow runs and no combined status specific to Web.
- The same 7 cases failed in the Web PDF/XML regression command both before and after this change, with 11 passing. The baseline was `4e0b2c77d9039b01a211712b7e54479839e00691`. Command: `node --test --test-isolation=none cloudflare/pages/pdf-source.test.mjs cloudflare/pages/sold-xml-hkd-regression.test.mjs`. No browser or PDF source files changed here. The remote Web `main` head observed was `31e1a2b1d1778803486acb096885b2082bf96e75`; no branch merge was made.

## 2026-11-26 06:00 · Asia/Ho_Chi_Minh

- Latest tested commit on `tendoodn/hddv:feature/cloud-xml-sync` is `4c0fae983c28f4b28cc7bab16095820d9c4ad4df`. The Miniflare round trip now uses the actual storage-to-grants Worker binding and a shared local D1 database. Outbound Supabase Auth and RPC requests are intercepted locally with synthetic responses.
- The Workerd test passed with personal grants, separate vaults, a shared reader, denial of shared write at its default gate, disabled membership and personal rights revoked between checks. It also confirmed the expected RPC names, methods and scope, and no follow-up request after an Auth redirect. The standard suite reported 67 JavaScript results, 9 SQLite tests and 7 XMLDSig tests passing. `git diff --check` passed.
- GitHub returned zero PR workflow runs for this SHA. No branch-push workflow applies. Vercel APK preview was blocked by project collaboration settings. [Vercel preview status](https://vercel.com/hddv/autotax-apk-build/HfmbH13qCU1VAyMSuiMG5aJ3ugW5)
- Cloudflare staging credentials and identities remain absent. This run made no Supabase staging writes. `tendoodn/tax:main` remains `4543f77ed81d09cd550ba498618d6d26bde7228f`; the development branch is absent.

## 2026-11-26 05:00 · Asia/Ho_Chi_Minh

- Latest tested code commit on `tendoodn/hddv:feature/cloud-xml-sync` is `ba741863ead0f4e05f2eedf62d42bdcb73afe220`. A forced interleaving reproduced a false 409 when an identical upload published between the other request's latest-revision lookup and reservation insert. On contention the Worker now recognizes the winning hash and exact next revision and rechecks the caller's grant before returning `unchanged`. Different XML still conflicts; revoked grants are denied.
- `bash cloudflare/xml-sync/verify-local.sh` reported 67 JavaScript results and 9 SQLite tests passing. The XMLDSig suite passed 7 tests. The Miniflare D1/R2 round trip passed with two parallel uploads, one published revision, one R2 object, unchanged byte quota on replay and exact download bytes. `git diff --check` passed.
- GitHub returned zero PR workflow runs for the code SHA. No branch-push workflow applies. Vercel APK preview was blocked by project collaboration settings. [Vercel preview status](https://vercel.com/hddv/autotax-apk-build/5YYb9xQ7JGPLTk2UywBWSPDAF8Xb)
- Codex Cloud still has no Cloudflare staging credentials or configured identity. `tendoodn/tax:main` matches `4543f77ed81d09cd550ba498618d6d26bde7228f` and the development branch is absent. Supabase staging was unchanged in this session.

## 2026-11-26 04:00 · Asia/Ho_Chi_Minh

- Latest tested code commit on `tendoodn/hddv:feature/cloud-xml-sync` is `fcda038a3fec9e06ed89d33475cb78a846e80933`. Local workerd reproduced a 503 before the first grant service request because Workers rejects `redirect: 'error'`. The storage and grant Workers now use manual redirect handling for all three subrequests and reject redirects without forwarding the request to another destination.
- `bash cloudflare/xml-sync/verify-local.sh` passed 63 JavaScript and 9 SQLite tests. The separate signed XML fixtures passed 7 tests. The new `storage-runtime.test.mjs` passed under Miniflare 4.20260730.0 with local D1/R2 and simulated grants. It verified migrations, default budget denial, redirect denial, exact UTF-8/CRLF download, hash, replay deduplication, revision conflict, manifest cursor, quota, vault isolation and revocation before download. Reproduction commands are in `STAGING-RUNBOOK.md`.
- GitHub returned zero PR workflow runs for the code SHA. No branch-push workflow applies. Vercel APK preview was blocked by the project collaboration settings. [Vercel preview status](https://vercel.com/hddv/autotax-apk-build/Awb2mVQJ94kbGyZ1JnSx7tccDKHw)
- Codex Cloud has no Cloudflare staging credentials or configured identity. `tendoodn/tax:main` was independently matched to `4543f77ed81d09cd550ba498618d6d26bde7228f`; the named development branch remains absent.

## 2026-11-26 03:00 · Asia/Ho_Chi_Minh

- Latest tested code commit on `tendoodn/hddv:feature/cloud-xml-sync` is `c161c5ce583df485f870fe519770b2d5567465d2`. It adds the standalone Python XMLDSig fixture suite, pinned dependencies, and reproduction commands. The Worker remains a structural validator.
- `bash cloudflare/xml-sync/verify-local.sh` passed 62 JavaScript and 9 Python SQLite tests. `python cloudflare/xml-sync/signature_fixture_test.py` in the pinned Python 3.12 environment passed 7 tests, including three verified invoice forms/party cases. The local suite matches the signed invoice to Worker-derived identity and verifies signature, digest, local CA chain and rejection of duplicate IDs, wrapping, external references and DTDs. `pip check` and `git diff --check` passed.
- GitHub returned zero PR workflow runs for the code SHA. The branch has no applicable push workflow. Vercel APK preview for the SHA was blocked by project collaboration settings. [Vercel preview status](https://vercel.com/hddv/autotax-apk-build/CTMRHvvnsKtW9Ga2yqHfkyDPhEuG)
- Cloudflare credentials are still absent. Supabase staging and production received no writes in this session. `tendoodn/tax:main` is still `4543f77ed81d09cd550ba498618d6d26bde7228f` and the development branch is still absent.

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

Read the current HEAD, `PHASE2C.md`, `STAGING-RUNBOOK.md`, and actual Web and Worker source. The Web code and local tests are ready for an isolated Cloudflare staging pilot. Verify the Cloudflare account, staging D1/R2, Pages origin, Worker binding, scoped permissions and approved budget before remote operations. Verify the staging Supabase RPC with a fixture sign-out and the private schema exposure settings. Run staging D1/R2 recovery, live authorization, cold IndexedDB restore, Tax-miss upload and PDF source cases before requesting Web activation. Approved genuine-format samples, issuer trust and revocation policy remain necessary before selecting a production XMLDSig profile.

Use private R2 for XML, Workers for authorization and synchronization, D1 for metadata, and IndexedDB for the client cache. Preserve the current PDF flow. Do not store XML in Supabase or call the Tax API again for XML already in Cloud. Use the development branch, protect credentials and customer data, and keep spending within the approved scope.
