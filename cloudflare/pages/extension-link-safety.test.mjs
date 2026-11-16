import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=p=>readFileSync(new URL('../../docs/'+p,import.meta.url),'utf8');
const OFFICIAL_FOLDER='https://drive.google.com/drive/folders/1q8l5pDqb0UzxFF2ma7Nm6KQyGX9UB0WF';
const RETIRED_DRIVE_ID='1EOZ5GSepiUH77ieJlHmXt-hY7_PUrntG';

test('Web/User Extension anchors link to the official folder; Lite enables its link via the trusted reader',()=>{
 for(const path of ['index.html','user/index.html']){
  const html=read(path);
  assert.doesNotMatch(html,new RegExp(RETIRED_DRIVE_ID));
  assert.ok(html.includes('href="'+OFFICIAL_FOLDER+'"'),path+' must offer the official Drive folder');
  assert.match(html,/<a\b[^>]+id="(?:extensionHeaderDownloadBtn|extensionDownloadBtn)"/);
  assert.match(html,/extension-link-v118\.js\?v=/,'Keep one compatible static reader');
 }
 const lite=read('lite/index.html');
 assert.doesNotMatch(lite,new RegExp(RETIRED_DRIVE_ID));
 assert.match(lite,/<a\b[^>]+id="extensionHeaderDownloadBtn"/);
 // Lite may initially show a disabled placeholder until its trusted static script runs.
 assert.match(lite,/extension-link-v120\.js\?v=/);
});

test('Both Extension readers use a fixed official Drive folder, with no orphaned download file or polling',()=>{
 for(const path of ['extension-link-v118.js','extension-link-v120.js']){
  const script=read(path);
  assert.ok(script.includes("const FOLDER='"+OFFICIAL_FOLDER+"'"),path+' must retain the approved folder');
  assert.match(script,/a\.href=FOLDER/);
  assert.match(script,/a\.removeAttribute\('aria-disabled'\)/);
  assert.match(script,/a\.target='_blank'/);
  assert.match(script,/a\.rel='noopener noreferrer'/);
  assert.match(script,/Tải Extension Chrome/);
  assert.match(script,/window\.AutoTaxExtensionLatest=Object\.freeze/);
  assert.doesNotMatch(script,new RegExp(RETIRED_DRIVE_ID));
  assert.doesNotMatch(script,/\bfetch\s*\(|\bsetInterval\s*\(/,'No polling for releases');
  assert.doesNotMatch(script,/Giữ liên kết Extension dự phòng/);
 }
});
