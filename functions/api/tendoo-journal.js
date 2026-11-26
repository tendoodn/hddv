const reply = (error,status) => Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
const preview = /^https:\/\/[a-z0-9-]+\.autotax-xml-staging\.pages\.dev$/;
const addon = /^chrome-extension:\/\/[a-p]{32}$/;

export async function onRequest({request,env}) {
  const site = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  if (env.CLOUD_TENDOO_JOURNAL_ENABLED !== 'staging-approved' ||
      !preview.test(site) || env.CLOUD_TENDOO_WEB_ORIGIN !== site || !env.CLOUD_TENDOO_JOURNAL)
    return reply('journal_disabled',503);
  if (origin && origin!==site && !(addon.test(origin) && origin===env.CLOUD_TENDOO_ADDON_ORIGIN))
    return reply('origin_not_allowed',403);
  if (request.method!=='POST') return reply('method_not_allowed',405);
  if (!request.headers.has('Authorization') || !request.headers.has('X-AutoTax-Tendoo-Authorization'))
    return reply('journal_session_required',401);
  const headers = new Headers();
  for (const name of ['Authorization','X-AutoTax-Tendoo-Authorization','Content-Type']) {
    const value = request.headers.get(name);
    if (value!==null) headers.set(name,value);
  }
  try {
    const response = await env.CLOUD_TENDOO_JOURNAL.fetch('https://internal/v1/tendoo-journal',{
      method:'POST',headers,body:request.body,redirect:'manual',
    });
    if (response.status>=300 && response.status<400) return reply('journal_unavailable',503);
    return new Response(response.body,{status:response.status,headers:{
      'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    }});
  } catch {
    return reply('journal_unavailable',503);
  }
}
