# OTP rollout — AutoTax

Production target: lggtdlxztweyyzdcjkbg only. Do not use the older tax workflow targeting ucqqjdsoyvvaxswzbhaw.

Deploy frontend first and verify staging signup and recovery. Then in Supabase Auth > Email Templates replace Confirm signup and Reset password with these two HTML files. Keep SMTP unchanged. Confirm email must stay enabled. Check email OTP length (6) and expiry; a 300-second global expiry also affects other email token flows, so review them before changing it. Test resend throttling and expired/reused codes. Legacy links remain supported for outstanding emails. Do not mark production GO before real SMTP delivery and successful verification. Add-on compatibility requires a separate release.
