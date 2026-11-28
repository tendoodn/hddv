import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {transformPdfPage} from './pdf-nhanh.mjs';
import {bundleCccdOcr} from './bundle-cccd-ocr.mjs';
import {fileURLToPath} from 'node:url';

const dist = new URL('./dist/', import.meta.url);
const tp = new URL('tp/', dist);
await rm(dist, {recursive: true, force: true});
await mkdir(tp, {recursive: true});
await cp(new URL('../../docs/tp/', import.meta.url), tp, {
  recursive: true,
  filter: path => !path.endsWith('/README.md')
});

// "PDF nhanh": generated from /pdf on every build (inherits every /pdf feature).
const pdfNhanh = new URL('pdf/', dist), addon = {};
await mkdir(pdfNhanh,{recursive:true});
for (const name of ['prelude.js', 'tp-addon.css', 'opencv-addon.js']) {
  addon[name] = await readFile(new URL('../../docs/pdf/'+name, import.meta.url), 'utf8');
  await writeFile(new URL(name,pdfNhanh),addon[name]);
}
const generated = transformPdfPage(await readFile(new URL('../../docs/pdf/index.html', import.meta.url), 'utf8'), addon);
for (const [name, text] of Object.entries(generated)) await writeFile(new URL(name, name.startsWith('tp-embedded') ? tp : pdfNhanh), text);

bundleCccdOcr(fileURLToPath(new URL('vendor/cccd-ocr-v5/',tp)));

// Use the same /tp header rules as the current Pages deployment.
const build = await readFile(new URL('../pages/build.mjs', import.meta.url), 'utf8');
const csp = build.match(/^\s*"(  Content-Security-Policy: default-src 'self';.*)"\);$/m);
if (!csp || !csp[1].includes('qzqpsnbdyyginlplhacd.supabase.co')) {
  throw new Error('TP Pages Content-Security-Policy rule not found');
}
await writeFile(new URL('./headers.generated.json', dist), JSON.stringify({
  'Content-Security-Policy': csp[1].trim().slice('Content-Security-Policy: '.length),
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive'
}));

// Scanner libraries are pinned: fail the build if any byte differs from the manifest.
const {createHash} = await import('node:crypto');
const manifest = JSON.parse(await readFile(new URL('tp/vendor/SHA256SUMS.json', dist), 'utf8')).files;
for (const [file, info] of Object.entries(manifest)) {
  const bytes = await readFile(new URL('tp/vendor/' + file, dist));
  if (bytes.byteLength !== info.bytes || createHash('sha256').update(bytes).digest('hex') !== info.sha256) {
    throw new Error('TP vendor integrity failed: ' + file);
  }
}
if (/new Function|new_\(Function/.test(await readFile(new URL('tp/vendor/opencv-4.12.0-csp1.js', dist), 'utf8'))) {
  throw new Error('TP OpenCV.js must not generate code at runtime');
}
