import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';

const dist = new URL('./dist/', import.meta.url);
const tp = new URL('tp/', dist);
await rm(dist, {recursive: true, force: true});
await mkdir(tp, {recursive: true});
await cp(new URL('../../docs/tp/', import.meta.url), tp, {
  recursive: true,
  filter: path => !path.endsWith('/README.md')
});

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
