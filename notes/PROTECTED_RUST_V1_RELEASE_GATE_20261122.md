# AutoTax Protected Rust V1 — isolated QA candidate (2026-11-22)

## Boundaries and source
- Repository `tendoodn/tax`: full Chrome extension, MST login, issuer original PDF retrieval, quota/entitlement workflows, Tendoo operations.
- Repository `tendoodn/hddv`: Web, Cloudflare Pages Functions and previews.
- Starting point: each repository's **current** main at branch creation, not a historical backup.
- Independent feature branch: `feature/autotax-protected-rust-v1` in BOTH repos. Nothing from this branch should alter production main or its release directory.
- Reference `tendoodn/rust-anything` is accessible. `tendoodn/rust-lab` was not found with the connected GitHub account; it has not been copied.

## Technical design and current scope
- Deterministic, pure functions are moved to a shared Rust/WASM QA crate: original PDF signature check, ZIP CRC32, invoice identity canonicalization.
- The Add-on QA builder stages official/ into an isolated temporary folder, adjusts MV3 CSP for bundled WASM, links a bridge in the Side Panel and uses Rust byte validation with byte-for-byte compatible JavaScript fallback.
- The Web QA builder stages the current Cloudflare **staging** bundle; it imports the same Rust WASM core for issuer ZIP PDF validation and CRC32 with the existing JavaScript fallback.
- Both outputs are **unsigned QA ZIPs**; Rust is not installed in the editing container and GitHub Actions runners have not been confirmed. Do not represent checked-in Rust source as a compiled WASM or a delivered ZIP.
- All publisher PDF files remain on the client. Correct PDF selection: original publisher PDF wins and REPLACES reconstructed PDF in PDF.zip. If unavailable, use existing reconstructed PDF unchanged. Never add a government-portal PDF fallback or modify reconstructed template/watermark/signature.
- The original Add-on manifest key/ID is retained. Chrome cannot safely install two extensions of the same ID side by side in the same profile; use a separate Chrome QA profile.

## Anti-clone threat model
1. A public ZIP or CRX can ALWAYS be extracted and modified. WASM raises reverse-engineering costs but does not make executable code secret.
2. CRX signing verifies provenance of a released artifact, not that all locally modified unpacked extensions are impossible.
3. A client-side `allowed=true`, native gate or Rust/WASM function can be patched by the attacker. Never treat it as final permission.
4. Server APIs must independently authenticate the real user and enforce MST entitlements, dates, package grants and atomic invoice quota claims for EVERY protected operation. Do not trust client-supplied `userId`, `premium` or remaining quota.
5. For locally reproducible interactions with third-party tax/issuer services, even strong server-side protection of AutoTax APIs cannot prevent someone from implementing similar functions independently. Do not claim absolute anti-copy protection.
6. Do not embed any private CRX signing key, Supabase service role, payment webhook secret, signed-use token or tax password in JS/WASM/release ZIP.
7. If introducing a server gateway for a protected operation, enforce the operation there; a Boolean 'license verified' response alone is insufficient. Maintain replay resistance, bounded payloads, strict upstream host/path allowlists, server-side throttling and idempotency for quota operations.
8. Keep all browser-executed JS/WASM bundled locally for Manifest V3; do not download remote executable code.

## Release checklist (all required for GO)
- [x] Feature branches isolated from main in both repos.
- [x] Rust core implementation, native unit tests and independent candidate build scripts committed.
- [x] Static entitlement boundary preflight tests added to both repos.
- [ ] `cargo test` / `wasm-pack build` pass using actual toolchain.
- [ ] ZIPs are produced, tested for CRC, checksums and manifests, and physically retrieved.
- [ ] Chrome QA profile test: Web↔Add-on session, GDT login, MISA original PDF, PDF.zip substitution, Tendoo and all package modes.
- [ ] Hostile ZIP tests: patch local UI, bypass local license checks, edit compiled WASM, repackage unsigned extension; verify **server-side** authorization still denies unauthorized and does not grant/free quota.
- [ ] Authentication/entitlement/atomic-claim authorization integration validated against an isolated staging Supabase instance; production tables/credentials remain untouched.
- [ ] Release signing with the OWNER'S protected private key and CRX extension ID verified (not present in this QA bundle).
- [ ] Real output `PDF.zip` checked from the user's Chrome; no GO based only on simulated tests.
- [ ] Explicit user approval before merging or deploying.

## Operational state
NO-GO for public release. Current work is an isolated Rust conversion pilot and a build pipeline, not a verified anti-piracy release.
