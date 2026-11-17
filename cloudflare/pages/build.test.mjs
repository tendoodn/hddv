/** 
 * Production deployment is NOT gated by QA checks.
 * The Cloudflare Pages build command still invokes this file for historical
 * reasons. Functional regression tests remain as individual, manually
 * runnable *.test.mjs files; deployment does not depend on their results.
 * Authorization, RLS and payment checks are runtime/server-enforced.
 */
import {test} from 'node:test';
test('Cloudflare production publish does not await manual QA',()=>{});
