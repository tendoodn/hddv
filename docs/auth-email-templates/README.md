# AutoTax Auth email templates – new Supabase project

Production Supabase project: `lggtdlxztweyyzdcjkbg`. Web domain: `https://tracuuhoadon.top`.

## IMPORTANT: deployment boundary

The HTML files in this folder are *source candidates*. Publishing these files
through GitHub/Cloudflare **does not** alter email bodies sent by hosted Supabase
Auth. In Supabase Dashboard, open **Authentication → Email Templates**:

1. **Confirm sign up:** paste all of `confirm-signup.html`, save.
2. **Reset password:** paste all of `reset-password.html`, save.
3. Under **Authentication → URL Configuration**, ensure Site URL uses
   `https://tracuuhoadon.top` and the redirect URL allowlist permits
   `https://tracuuhoadon.top/` and `https://tracuuhoadon.top/xac-nhan/`.
4. Deploy the corresponding Cloudflare Pages static route
   `/xac-nhan/` from `docs/xac-nhan/index.html` before enabling the templates.
5. Send fresh test messages to a **disposable test account** and verify both
   the clickable button and the complete text link, from both mobile and desktop.
   Old already-sent messages retain their old template.

## Link behavior

- First click opens `/xac-nhan/`; it does **not** consume the token.
- The user clicks **Confirm**; the page calls Supabase `verifyOtp` over POST.
- Both templates show a full URL for copying and include `{{ .Token }}` as
  a manual OTP fallback.
- Recovery returns to `/?type=recovery` to open AutoTax's new-password dialog.
- Use the same site origin, not an external open redirect.
- Do not log or disclose token hashes, email OTPs or account passwords.

Manual `{{ .Token }}` and `{{ .TokenHash }}` placeholders are provided by
Supabase Auth; do not replace them with static tokens.

Do **not** change `auth.users` directly to resolve email template problems,
disable confirmation indiscriminately, or lower the project's password policy.
