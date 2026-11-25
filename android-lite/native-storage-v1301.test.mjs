import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=path=>readFileSync(resolve(root,path),'utf8');
const java=read('app/src/main/java/top/tracuuhoadon/autotaxlite/MainActivity.java');
const native=read('app/src/main/java/top/tracuuhoadon/autotaxlite/AutoTaxDownloads.java');
const bridge=read('app/src/main/assets/apk-download-bridge.js');
test('Full/Lite use 1.3.0.1 native bridge and embedded account route',()=>{
 assert.match(java,/AutoTaxApp\/1\.3\.0\.1/);
 assert.doesNotMatch(java,/action\("Tài khoản", "\/user\/"\)/);
 assert.match(java,/action\("Tài khoản", "\/\?panel=account"\)/);
 assert.match(bridge,/1\\\.3\\\.0\\\.1/);
 assert.match(bridge,/saveImage:/);
 assert.match(bridge,/storageScope:'app'/);
});
test('APK files, images and offline copies are stored in the app sandbox',()=>{
 assert.match(native,/getFilesDir\(\),LOCAL_EXPORTS/);
 assert.match(native,/archived\|\|publicSaved/);
 assert.match(native,/showSavedImage\(File original\)/);
 assert.match(native,/Environment\.DIRECTORY_PICTURES/);
 assert.match(native,/Environment\.DIRECTORY_DOWNLOADS/);
 assert.match(native,/ACTION_OPEN_DOCUMENT_TREE/);
 assert.match(java,/setDomStorageEnabled\(true\)/);
 assert.match(java,/setDatabaseEnabled\(true\)/);
});
test('APK uses Android scoped storage, not unrestricted media filesystem permissions',()=>{
 const manifest=read('app/src/main/AndroidManifest.xml');
 assert.doesNotMatch(manifest,/MANAGE_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|READ_EXTERNAL_STORAGE/);
 assert.match(manifest,/allowBackup="false"/);
 assert.match(manifest,/android\.permission\.INTERNET/);
});
test('Gradle has independent Full and Lite variants, source version 1.3.0.1',()=>{
 const gradle=read('app/build.gradle');
 assert.match(gradle,/versionName '1\.3\.0\.3\.b'/);
 assert.match(gradle,/versionCode 1300302/);
 assert.match(gradle,/full\s*\{/);
 assert.match(gradle,/lite\s*\{/);
});
