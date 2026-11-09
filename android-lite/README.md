# AutoTax Android 1.2.4.16

Two native Android packages built from the same source: **AutoTax Full** and **AutoTax Lite**. Their package IDs (and cookies, WebView database, files and preferences) are separate.

- Native splash: canonical APK logo, “AutoTax”, “Tải nhanh hoá đơn hàng loạt”.
- Generated Excel/XML/ZIP/PDF/PNG/HTML uses `AutoTaxNativeDownloads.saveBlob`.
- Direct HTTPS downloads and image/PDF links are handled by Android, not an external browser.
- Every successfully received export is first archived inside each APK's app-private files directory (`files/AutoTaxDownloads`); this is unaffected by browser cache or website changes, but is removed when the user clears Android app data or uninstalls the app.
- Files are also copied to `Downloads/AutoTax` or `Pictures/AutoTax`, or a SAF folder selected by the user. On Android 7–9 the Storage Access Framework requests a destination.
- Live tax lookups, account synchronization and other online backend functions still need internet access. The app does **not** promise fully offline tax lookups.
- Authentication and MST password vault stay in Android's own WebView storage, isolated from Chrome and from the other flavor.

Build release:
```bash
gradle --no-daemon -p android-lite :app:assembleLiteRelease :app:assembleFullRelease
```

Official release must be signed with the preserved AutoTax signing certificate. A newly debug-signed APK cannot be installed over an existing production app without uninstalling the original.
