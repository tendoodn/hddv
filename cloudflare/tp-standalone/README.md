# Move TP Office to a separate Cloudflare account

The new account serves the TP Office static app, password API and R2 API from a
standalone Worker. The existing account still owns the DNS zone and routes only
`/tp` and `/tp/*` to the new Worker. The public URL, HSTP project and Supabase
Auth redirect URLs stay the same.

## Prepare the destination

1. In the new account, create the private R2 Standard bucket
   `tp-office-production`. Leave the public bucket domain disabled.
2. From the repository root run `node cloudflare/tp-standalone/build.mjs`.
   Confirm **the new account** in `wrangler whoami`, then deploy with
   `wrangler deploy --config cloudflare/tp-standalone/wrangler.origin.jsonc`.
3. In the new Worker's Variables and Secrets, set `TP_ORIGIN_TOKEN` to a new
   high-entropy value and configure `TP_SUPABASE_PUBLISHABLE_KEY` from HSTP.
   If temporary CTV passwords were enabled, configure
   `TP_SUPABASE_AUTH_ADMIN_KEY` as a Worker secret. Keep all secrets outside Git
   and chat. Use the destination's own account access to create secrets.
4. Verify the direct Worker URL returns 404 without the private origin token.
   Use the token only from a test client or the gateway Worker. Verify TP HTML,
   JS, WASM, HSTP login, R2 and role checks with synthetic records. Use a
   separate destination bucket for Preview when staging tests.

## Copy private files and switch routes

1. Copy, without deleting, the old R2 production bucket to the private
   destination. Preserve object keys and HTTP metadata. Exclude the internal
   `_tp/quota-write-lock`; it belongs to an in-flight operation in one bucket.
   Keep the buckets private and verify matching object counts, byte sizes,
   sampled contents and document MIME metadata. Leave legacy documents stored
   in HSTP where they are.
2. Prepare the old-account gateway with
   `wrangler deploy --config cloudflare/tp-standalone/wrangler.gateway.jsonc`.
   Set `TP_UPSTREAM_URL` to the new Worker's HTTPS URL and set the same
   `TP_ORIGIN_TOKEN` as a gateway secret. Do not add routes during preparation.
3. Before the final copy, pause TP R2 uploads and deletions on the source
   production deployment. The Pages function supports
   `TP_R2_READ_ONLY=true`; apply the variable and redeploy the old Pages
   build, then verify writes return 503 and reads still work. Ensure nobody is
   writing directly to the old bucket or through older production aliases.
   Do the final delta copy while writes are paused and verify the inventory again.
4. In the old account add exactly two Workers routes
   `tracuuhoadon.top/tp` and `tracuuhoadon.top/tp/*` to
   `tp-office-gateway`. Do not use `tracuuhoadon.top/tp*`, which catches
   unrelated paths. If the old Pages project also serves `www`, route only
   `www.tracuuhoadon.top/tp` and `www.tracuuhoadon.top/tp/*` to the gateway
   so those aliases redirect to the canonical hostname. Keep the root site's
   DNS and configuration as they were.
5. Verify the live `/tp/` login, one private file read/write/delete,
   forbidden access, HSTP recovery redirect, and the AutoTax root,
   `/pdf/` and `/baogia/` paths. Keep the source bucket as a private rollback
   copy while checking the new installation.

If rollback is needed before the new bucket accepts writes, remove the two
gateway routes and restore writes on the source. After new writes are accepted,
set `TP_PAUSE_WRITES=true` on the gateway and reconcile the changed files and
deletion list before returning to the source bucket, to preserve updates and
removals. Never delete the source bucket as
part of the cutover.

## Deploying updates (official TP: studioken66 account, Worker `tp-office-origin`)

The live path is `tracuuhoadon.top/tp*` → `tp-office-gateway` (AutoTax account, routes only) →
`tp-office-origin` (TP account: static app as Workers Static Assets, password API, R2 API).
Merging into `main` alone changes nothing on `/tp`; the origin Worker must be redeployed.

Workers Builds settings for `tp-office-origin` (Settings → Build):

- Repository `tendoodn/hddv`, production branch `main`, root directory `/`.
- Build command: `node cloudflare/tp-standalone/build.mjs`
  (copies `docs/tp`, writes the /tp security headers, verifies the pinned scanner libraries).
- Deploy command: `npx wrangler deploy --config cloudflare/tp-standalone/wrangler.origin.jsonc`
- Build watch paths: `docs/tp/*`, `functions/tp/*`, `cloudflare/tp-standalone/*`, `cloudflare/pages/build.mjs`.
- Non-production branch builds: off.

`keep_vars: true` keeps dashboard variables such as `TP_SUPABASE_PUBLISHABLE_KEY`; secrets
(`TP_ORIGIN_TOKEN`, optional `TP_SUPABASE_AUTH_ADMIN_KEY`) are never part of a deploy.
`/tp/vendor/*` is served with `public, max-age=31536000, immutable` by the origin and the gateway
keeps that header for those pinned files only; every other TP response is `no-store`.
The gateway (AutoTax account) is deployed separately:
`wrangler deploy --config cloudflare/tp-standalone/wrangler.gateway.jsonc` (keeps its secret and `TP_UPSTREAM_URL`).

Local check before deploying:
`node cloudflare/tp-standalone/build.mjs && node --test cloudflare/tp-standalone/standalone.test.mjs` and
`TP_TARGET=origin node tests/tp-scanner/browser.test.mjs cloudflare/tp-standalone/dist <fixtures>`.
