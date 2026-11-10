# AutoTax 1.2.4.17_alpha — 10/11/2026

- Version visible on Web, Lite, User, Admin, PDF and Android Gradle source: `1.2.4.17`.
- Add-on manifest version `1.2.4.17`, version name `1.2.4.17_alpha`.
- Within **Nhap hang**, the red **Chi tiet hoa don** link beside each invoice's total opens a floating popup in the current tab with the same nine invoice columns and Close control as Web.
- A successfully confirmed Tendoo draft (processing/un_paid) shows **Xem don tren Tendoo**; clicking navigates the current tab using the real Tendoo purchase-order ID and code, not a hard-coded example.
- Other stock workflows remain: ZIP-only XLSX export, draft API, optional visual progress, SKU linking, and sequential bulk import.
- No confirmed production Tendoo draft transaction was executed in this release preparation. Verify one invoice before bulk imports. Never automatically retry an ambiguous commit.
- Android Gradle was updated to 12417 but APKs require new signed builds; older APKs must not be relabelled as 1.2.4.17.
- The shared public extension download link is stored in Supabase `addon_public_settings.extension_download_url`.
