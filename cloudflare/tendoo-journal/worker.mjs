import {createJournal,journalCoordinates} from './journal.mjs';
import {readEvidence,verifyScope} from './provider.mjs';

const route = '/v1/tendoo-journal';
const MAX_BODY = 16_384;
const actions = new Set(['read','claim','sent','release','bind-upload','observe']);
const reply = (body,status=200) => Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
}});
const failure = (message,status) => Object.assign(new Error(message),{status});

async function readBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type') || '') || !req.body)
    throw failure('invalid_request',400);
  const reader=req.body.getReader();
  const bytes=new Uint8Array(MAX_BODY);
  let pos=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      if (pos+value.length>MAX_BODY) {
        await reader.cancel();
        throw failure('request_too_large',413);
      }
      bytes.set(value,pos);
      pos+=value.length;
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,pos)));
  } catch(error) {
    if (error.status) throw error;
    throw failure('invalid_request',400);
  } finally { reader.releaseLock(); }
}

export async function handle(req,env,fetcher=fetch) {
  if (env.CLOUD_TENDOO_JOURNAL_ENABLED!=='staging-approved' || !env.INDEX || !env.JOURNAL || !env.SUPABASE_PUBLISHABLE_KEY)
    return reply({error:'journal_disabled'},503);
  if (req.method!=='POST' || new URL(req.url).pathname!==route) return reply({error:'not_found'},404);
  try {
    const input=await readBody(req);
    if (!input || !actions.has(input.action)) throw failure('invalid_request',400);
    const session=await verifyScope(req,env,input.scope,fetcher);
    const store=createJournal(env.INDEX,env.JOURNAL,Date.now,'tendoo-journal/staging/v1');
    if (input.action==='read') {
      if (!Array.isArray(input.identities) || input.identities.length===0 || input.identities.length>12)
        throw failure('invalid_batch',400);
      const coordinates=await Promise.all([...new Set(input.identities)].map(async identity =>
        [identity,await journalCoordinates(session.scope,identity)]));
      const items=await Promise.all(coordinates.map(async ([identity,key])=>({identity,...await store.read(key)})));
      return reply({items});
    }
    const key=await journalCoordinates(session.scope,input.identity);
    if (!Number.isSafeInteger(input.version) || input.version<0) throw failure('invalid_version',400);
    const {version,attempt}=input;
    switch(input.action) {
      case 'claim':
        // The known live Tendoo order GET does not independently prove
        // voiding of the original cash voucher. Never send this mutation.
        if (input.operation==='cancel_paid_order') throw failure('journal_payment_verification_unavailable',409);
        return reply(await store.claim(key,version,input.operation,input.explicitIntent===true));
      case 'sent': return reply(await store.markSent(key,version,attempt));
      case 'release': return reply(await store.release(key,version,attempt));
      case 'bind-upload': return reply(await store.bindUpload(key,version,attempt,input.sourceHash));
      case 'observe': {
        const current=await store.proofContext(key);
        if (current.version!==version) throw failure('journal_conflict',409);
        const evidence=await readEvidence(session,input.identity,current,input.ticketId);
        // Confirm the caller still has the same approved scope before the
        // D1 CAS, even if an upstream read caused a delay or a role changed.
        await verifyScope(req,env,input.scope,fetcher);
        return reply(await store.publish(key,version,evidence));
      }
    }
  } catch(error) {
    if ([400,401,403,409,413,503].includes(error.status)) return reply({error:error.message},error.status);
    return reply({error:'journal_unavailable'},503);
  }
}
export default {fetch(req,env){return handle(req,env);}};
