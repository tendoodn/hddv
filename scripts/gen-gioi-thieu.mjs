// R138 gói 7 (owner decision 27/11/2026): /gioi-thieu = /signin without the login part.
// Generates docs/gioi-thieu/index.html from docs/signin/index.html so there is one source.
// Usage: node scripts/gen-gioi-thieu.mjs [--check]
import {readFileSync,writeFileSync} from 'node:fs';
const src=readFileSync(new URL('../docs/signin/index.html',import.meta.url),'utf8');
const fail=m=>{throw Error('gen-gioi-thieu: '+m)};
let out=src;
// 1) Replace the login card (non-modal <dialog id="webLoginDialog" …>…</dialog>) by a CTA card.
const start=out.indexOf('<dialog id="webLoginDialog"');if(start<0)fail('login dialog not found');
const end=out.indexOf('</dialog>',start);if(end<0)fail('login dialog end not found');
const cta='<div class="signin-preview at-intro-login-cta" aria-labelledby="atIntroLoginTitle">'+
 '<div class="signin-preview-top"><span class="signin-status-dot"></span> TÀI KHOẢN AUTOTAX <span class="signin-preview-tag">Đăng nhập</span></div>'+
 '<div class="at-intro-login-body"><h2 id="atIntroLoginTitle">Bắt đầu với AutoTax</h2>'+
 '<p>Tra cứu hóa đơn mua vào, bán ra và AI hỗ trợ nhập hàng nhanh vào Tendoo.</p>'+
 '<a class="btn btn-primary at-intro-login-btn" href="/signin/">Đăng nhập</a></div></div>';
out=out.slice(0,start)+cta+out.slice(end+'</dialog>'.length);
// 2) No Supabase/auth scripts on the intro page (no auth redirects either way).
const authScripts=[
 /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"><\/script>\n?/,
 /<script>if\(!window\.supabase\)\{document\.write\(.*?\)\}<\/script>\n?/,
 /<script src="\/account-flow\.js\?v=[^"]+"><\/script>\n?/,
 /<script src="\/auth-extension-bridge\.js\?v=[^"]+"><\/script>\n?/,
 /<script src="\/mst-sync\.js\?v=[^"]+"><\/script>\n?/,
 /<script src="\/signin\/(?:r28\/)?signin-auth-v1\.js\?v=[^"]+"><\/script>\n?/,
 /<script defer src="\/signin\/v4-auth-fixed-height-v10\.js\?v=[^"]+"><\/script>\n?/,
];
for(const re of authScripts){if(!re.test(out))fail('script not found: '+re);out=out.replace(re,'');}
// 3) Minimal styling for the CTA inside the existing card frame (signin look unchanged).
const style='<style id="at-intro-login-cta">.at-intro-login-body{display:flex;flex-direction:column;gap:14px;padding:28px 24px;text-align:center;align-items:center}'+
 '.at-intro-login-body h2{margin:0;font-size:22px;font-weight:800}.at-intro-login-body p{margin:0;opacity:.8;line-height:1.6}'+
 '.at-intro-login-btn{min-width:180px;justify-content:center}</style>';
out=out.replace('</head>',style+'\n</head>');
out=out.replace(/^<!doctype html>/i,'<!doctype html>\n<!-- GENERATED from /signin/index.html by scripts/gen-gioi-thieu.mjs. Do not edit by hand. -->');
if(/supabase|signin-auth-v1|webLoginForm/.test(out.replace(/<!--[\s\S]*?-->/g,'')))fail('auth remnants left');
const target=new URL('../docs/gioi-thieu/index.html',import.meta.url);
if(process.argv.includes('--check')){
 if(readFileSync(target,'utf8')!==out)fail('docs/gioi-thieu/index.html is stale; run node scripts/gen-gioi-thieu.mjs');
 console.log('gioi-thieu up to date');
}else{writeFileSync(target,out);console.log('wrote docs/gioi-thieu/index.html',out.length,'bytes');}
