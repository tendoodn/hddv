# AutoTax 1.2.4.16 — Android signing R2 (new identity)

This is a **new** Android APK signing identity. It is not the original
AutoTax 1.2.4.1 release key.

- Certificate SHA-256 (DER): `8ad87538b047a231b2a5c86f97be9ff089ab14b4328e642877c8f7c316815d2a`
- Subject: `C=VN, O=AutoTax, CN=AutoTax Release R2 2026`
- Private key filename: `AutoTax_APK_signing_key_R2_2026.pem`
- Certificate filename: `AutoTax_APK_signing_cert_R2_2026.pem`
- User-owned restricted Google Drive folder holds both PEM files; **no PEM file is tracked in Git**.

The R2 identity **cannot upgrade** an APK signed with the original
AutoTax release key in place. To prevent unwanted uninstallation or loss
of app-private data, R2 builds have **separate Android package IDs**:

- Full: `top.tracuuhoadon.autotaxlite.full.r2`
- Lite: `top.tracuuhoadon.autotaxlite.r2`

The original Full/Lite APK artifacts and original signing workflow remain
unchanged. Never replace production APK links or files with an R2 APK.

## Configure release signing

In GitHub repository **Settings → Secrets and variables → Actions**,
create these **repository secrets** using the Base64-encoded *contents*
of the two PEM files (without logging or committing the values):

- `AUTOTAX_APK_SIGNING_KEY_R2_B64`
- `AUTOTAX_APK_SIGNING_CERT_R2_B64`

On Windows PowerShell, create each Base64 value locally using
`[Convert]::ToBase64String([IO.File]::ReadAllBytes('path-to-file.pem'))`.
Never post a private key or its Base64 representation in chat, issues,
commit messages, CI logs, or a public Drive folder.

Run `Build separately signed AutoTax R2 APKs (1.2.4.16)` manually.
The workflow fails closed if secrets are absent, validates the SHA-256
certificate fingerprint and private/public-key match, checks v2 signing,
and checks both isolated package IDs. It publishes **only CI artifacts**
for review, never replacing the official APKs on Drive.

The Web ↔ Chrome Add-on sign-in bridge and Supabase entitlement logic are
independent of Android APK signing and must not be modified for this key.
