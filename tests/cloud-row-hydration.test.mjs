import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const web=readFileSync(new URL('../docs/web/web.js',import.meta.url),'utf8');
const cache=readFileSync(new URL('../docs/web/invoice-cache-v120.js',import.meta.url),'utf8');
const manual=readFileSync(new URL('../docs/web/manual-xml-repair-v1.js',import.meta.url),'utf8');
const scope={userId:'fixture',mst:'0312345678'};
const placeholder=()=>({key:'fixture-key',kind:'purchase',form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:'00000123',nbmst:'0109999999',nmmst:scope.mst,cloudPlaceholder:true,taxPlaceholder:true,xmlMissing:true,xmlFailure:'tax_missing',nbten:'Chưa đồng bộ',sellerName:'Tên danh sách',tgtcthue:0,tgtthue:0,tgtttbso:0,tthai:1,tdlap:'2026-11-19'});
const head={khmshdon:'1',khhdon:'C26TAA',shdon:'123',nbmst:'0109999999',nmmst:scope.mst,nbten:'CÔNG TY MẪU',nlap:'2026-11-19',signatureTime:'2026-11-20T08:00:00',tgtcthue:892999,tgtthue:71440,tgtttbso:964439};
const detail={source:'xml',xml:new Uint8Array([1,2,3]),head,diagnostics:{xml:'cloud_restored'},cloudMeta:{taxStatus:2},lines:[{ten:'Mẫu'}]};
const helper=web.slice(web.indexOf('function hydrateVerifiedRow('),web.indexOf('// 29/11 (owner): XML order'));
function fixture(){
 const context={Uint8Array,window:{},validOriginalXml:d=>!d?.error&&d?.xml instanceof Uint8Array&&d.xml.length>0,invoiceCalendarDay:v=>String(v||'').slice(0,10)};
 runInNewContext(manual,context);context.window.AutoTaxManualXml=context.AutoTaxManualXml;
 const hydrate=runInNewContext(helper+'\nhydrateVerifiedRow',context);
 return {context,hydrate};
}
test('verified XML promotes the existing row without changing key or Tax status',()=>{
 const {hydrate}=fixture(),row=placeholder();assert.equal(hydrate(scope,row,detail),true);
 assert.equal(row.nbten,head.nbten);assert.equal(row.tgtcthue,892999);assert.equal(row.tgtthue,71440);assert.equal(row.tgtttbso,964439);
 assert.equal(row.issueDay,'2026-11-19');assert.equal(row.signedDay,'2026-11-20');assert.equal(row.tthai,1);assert.equal(row.key,'fixture-key');assert.equal(row.shdon,'00000123');assert.equal(row.savedSource,'cloud');
 for(const f of ['taxPlaceholder','cloudPlaceholder','xmlMissing','xmlFailure','sellerName'])assert.equal(f in row,false);
});
test('wrong invoice, wrong MST, blocked response and missing XML cannot clear placeholders',()=>{
 const {hydrate}=fixture();for(const [s,d] of [[scope,{...detail,head:{...head,shdon:'124'}}],[{...scope,mst:'0312345679'},detail],[scope,{...detail,error:'blocked'}],[scope,{...detail,xml:null}]]){const row=placeholder();assert.equal(hydrate(s,row,d),false);assert.deepEqual(row,placeholder());}
});
test('cached preview path updates row and emits redraw without loading remotely',async()=>{
 const {context,hydrate}=fixture(),row=placeholder(),events=[];let calls=0;
 Object.assign(context,{hydrateVerifiedRow:hydrate,details:new Map(),idOf:r=>r.key,localSearchScope:()=>scope,currentSearchMst:()=>scope.mst,govtMst:scope.mst,govtToken:'session',detailEpoch:1,account:{id:scope.userId},selectedMode:'mst',normalizedMst:x=>x,cloudXml:()=>null,prioritizesCloudXml:()=>false,timingNow:()=>0,timingState:{details:[]},needsOriginalEnrichment:()=>false,loadDetails:async()=>{calls++;throw Error('unexpected');},document:{dispatchEvent:e=>events.push(e)},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}}});context.window.AutoTaxInvoiceCache={get:async()=>detail};
 const body=web.slice(web.indexOf(' async fetchDetail(row){'),web.indexOf('\n};\nfunction syncUsageMode()'));
 const app=runInNewContext('({'+body+'})',context);assert.equal(await app.fetchDetail(row),detail);assert.equal(calls,0);assert.equal(row.tgtttbso,964439);assert.equal(events.length,1);assert.equal(events[0].detail.rowMetadataChanged,true);
});
test('saved period merges a durable XML row with an existing placeholder, keeps account scope and no duplicate',async()=>{
 const row=placeholder(),q={from:'2026-11-01',to:'2026-11-30',kinds:['purchase'],mode:'mst'};
 const c={validScope:s=>s.userId===scope.userId&&s.mst===scope.mst,open:async()=>({}),isPeriodDay:v=>/^\d{4}-\d{2}-\d{2}$/.test(v),MAX_SEARCH_ROWS:50000,verifiedTaxListAt:()=>0,canonicalMst:v=>String(v||''),readScopeSearches:async()=>[{query:q,rows:[row]}],readScopeXmlRows:async(_db,_s,visit)=>{visit({...row,shdon:'123',nbten:head.nbten,tdlap:head.nlap,signedDay:'2026-11-20',tgtcthue:892999,tgtthue:71440,tgtttbso:964439,tthai:2,savedSource:'cloud'});return true;}};
 const keys=cache.slice(cache.indexOf('const isoDay='),cache.indexOf('const isPeriodDay='));const fn=cache.slice(cache.indexOf('async function listSavedPeriod('),cache.indexOf('async function clearForAccount('));const list=runInNewContext(keys+fn+'\nlistSavedPeriod',c);const result=await list(scope,q);assert.equal(result.rows.length,1);const got=result.rows[0];assert.equal(got.nbten,head.nbten);assert.equal(got.tgtttbso,964439);assert.equal(got.signedDay,'2026-11-20');assert.equal(got.tthai,1);assert.equal(got.shdon,'00000123');assert.equal(got.cloudPlaceholder,undefined);assert.equal(got.taxPlaceholder,undefined);assert.equal(await list({...scope,userId:'other'},q),null);
});
test('quick list scan fills existing Cloud placeholders without fetching XML or duplicating rows',async()=>{
 const r={...placeholder(),taxPlaceholder:false,sellerName:'',tdlap:'',tgtttbso:null};const actual={...placeholder(),nbten:head.nbten,tgtttbso:964439};let searches=0,refresh=0;
 const key=x=>[x.kind,x.form,x.khmshdon,x.khhdon,String(x.shdon).replace(/^0+(?=\d)/,''),x.nbmst,x.nmmst].join('|');
 const ctx={window:{AutoTaxInvoiceCache:{savedRowKey:key},HDDT:{search(){}},WebResults:{finish:()=>refresh++}},HDDT:{getSessionInfo:async()=>({ready:true,mst:scope.mst}),search:async()=>{searches++;return {rows:[actual,{...actual,shdon:'124'}],listComplete:true,skipped:[]}}},rows:[r],isTracuuOnly:()=>false,selectedMode:'mst',profileAllowedMsts:[scope.mst],sharedAllowedMsts:[],selected:()=>['hddt'],savedPeriodKey:()=>'',vn:x=>x,renderCloudRestoreStatus:()=>{},show:()=>{},performance:{now:()=>0}};
 const body=web.slice(web.indexOf('const TAX_UNSYNCED='),web.indexOf('// Real Cloud XML entitlement'));const scan=runInNewContext(body+'\naddTaxPlaceholders',ctx);await scan(scope,{from:'2026-11-01',to:'2026-11-30',kinds:['purchase']},()=>true);assert.equal(ctx.rows.length,2);assert.equal(r.sellerName,head.nbten);assert.equal(r.tgtttbso,964439);assert.equal(r.cloudPlaceholder,true);assert.equal(r.taxPlaceholder,false);assert.equal(ctx.rows[1].taxPlaceholder,true);assert.equal(searches,1);assert.equal(refresh,1);
});
