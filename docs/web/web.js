/* AutoTax Web v1 — shared GDT invoice engine + shared AutoTax Supabase license.
   The GDT password and token are kept in memory only; no browser storage or server database. */
(function(){
'use strict';
const SUPABASE='https://lggtdlxztweyyzdcjkbg.supabase.co';
const PUBLIC_KEY='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const GATEWAY=SUPABASE+'/functions/v1/autotax-web-gateway';
// Non-Admin Cloudflare canary is explicit, server-allowlisted and disabled for all users by default.
// The Worker rechecks MST/MST sharing entitlement for EACH GDT GET. No quota claims run here.
const CF_BETA_ENDPOINT='https://autotax-gdt-gateway-preview.cogio34.workers.dev/';
const CF_BETA_REQUESTED=new URLSearchParams(location.search).get('autotax_cf_beta')==='1';
let cfBetaUser='',cfBetaStatusPromise=null;
const GATEWAY_REGIONS=['ap-southeast-1','ap-northeast-1','ap-southeast-2'];
let gatewayRegion=GATEWAY_REGIONS[0];
const gatewayUrl=()=>GATEWAY+'?forceFunctionRegion='+gatewayRegion;
const CF_GDT_AUTH='/api/gdt-auth';
let captchaGateway='supabase';
const $=id=>document.getElementById(id);
const timingNow=()=>globalThis.performance?.now?.()??Date.now();
const timingState=window.AutoTaxTimings||(window.AutoTaxTimings={list:null,details:[]});
// Local-only measurements: never send invoice identifiers, cookies or credentials.
const client=window.AutoTaxSharedClient||(window.AutoTaxSharedClient=window.supabase?.createClient(SUPABASE,PUBLIC_KEY));
window.AutoTaxSharedMstVault?.setAuthProvider(async()=>{
 const {data:{session}}=await client.auth.getSession();
 return {userId:session?.user?.id,token:session?.access_token};
});
let account=null,govtToken='',govtMst='',captchaKey='',captchaValue='',captchaUrl='',captchaMode='pending',captchaIssuedAt=0,captchaSession='',captchaRecognitionScore=null,rows=[],details=new Map();
let xmlDiagnosticRun=null;
let modePending=false,modeOptions=[];
let busy=false,stopped=false,selectedMode='mst',profileMsts=[],profileAllowedMsts=[],sharedAllowedMsts=[],searchedBothKinds=false;
let mstGrantReturnPending=false;
window.AutoTaxTier=window.AutoTaxTier||Object.freeze({free_only:false,free_active:false});
const isTracuuOnly=()=>window.AutoTaxTier?.free_only===true;
let verifiedTierOwner='';
const paidReady=()=>!!account?.id&&verifiedTierOwner===account.id&&!isTracuuOnly();
window.AutoTaxPaidReady=paidReady;
const isLiteSurface=()=>/^\/lite(?:\/|$)/.test(location.pathname);
const boundTracuuMst=()=>isTracuuOnly()?String(window.AutoTaxTier?.bound_mst||''):'';

// Free has the same workspace navigation, but premium operations are gated.
function requirePaid(){
 if(paidReady())return true;
 if(!isTracuuOnly()){show('Chưa xác minh được quyền sử dụng. Vui lòng thử lại sau khi đồng bộ tài khoản.');void refreshAccount({force:true});return false;}
 let modal=$('autotaxFreeLimit');
 if(!modal){
  modal=document.createElement('dialog');modal.id='autotaxFreeLimit';modal.className='at-query-dialog at-query-small';
  modal.setAttribute('aria-labelledby','autotaxFreeLimitTitle');
  const title=document.createElement('h2');title.id='autotaxFreeLimitTitle';title.textContent='Giới hạn quyền sử dụng';
  const text=document.createElement('p');text.textContent='Tài khoản chưa có gói sử dụng chỉ có thể xem trước hoá đơn';
  const actions=document.createElement('div');actions.className='at-query-actions';
  const close=document.createElement('button');close.type='button';close.textContent='Đóng';close.onclick=()=>modal.close();
  const buy=document.createElement('button');buy.type='button';buy.className='at-query-red';buy.textContent='Mua gói';
  buy.onclick=()=>{modal.close();window.AutoTaxPremiumUI?.openAccount('account');};
  actions.append(close,buy);modal.append(title,text,actions);document.body.append(modal);
 }
 try{for(const pop of document.querySelectorAll(':popover-open'))pop.hidePopover?.();}catch{}
 if(!modal.open)modal.showModal();
 return false;
}
window.AutoTaxRequirePaid=requirePaid;
const premiumActions=['#atLedgerExcelMenu','#exportAllZip','#exportExcel','#exportExcelExpense','#exportExcelFull','#exportXml','#exportHtml','#exportPdf','#resyncInvoices','#exportPdfXmlPairs','#atLedgerExcelConfig','#atLedgerImportToggle','#changeOutputFolderWeb','#openingStockToggle','#openingStockSave','#stockSkuOpen','#stockSkuChoose','#stockSkuSave','#stockMapBtn','#stockCreateProductsBtn','#stockCreateProductsDialogBtn','#stockDownloadBtn','#stockSingleBtn','#saveSkuMap','#downloadMappedStock','#downloadSingleMappedStock','#stockCatalogUpdate','#clearLocalInvoiceHistory','#atEditGrant','#extensionHeaderDownloadBtn','#atSideDownloadBundle','[data-audit]','[data-issuer-popup]','.at-ledger-xml','.at-ledger-import-delete','.lite-entered-check'].join(',');
document.addEventListener('click',event=>{
 if(paidReady()||!(event.target instanceof Element)||!event.target.closest(premiumActions))return;
 event.preventDefault();event.stopImmediatePropagation();requirePaid();
},true);
const syncTierUi=tier=>{
 const free=tier?.free_only===true;
 document.documentElement.classList.toggle('at-tracuu-free-only',free);
 window.AutoTaxTier=Object.freeze({...tier,free_only:free});
 const locked=free&&typeof tier?.bound_mst==='string'&&tier.bound_mst!=='';
 const mstInput=$('mstFree');
 if(mstInput){
  mstInput.readOnly=locked;
  mstInput.setAttribute('aria-readonly',String(locked));
  if(locked){
   mstInput.value=tier.bound_mst;
   mstInput.title='MST TRACUU đã khóa, không thể đổi';
  }else mstInput.removeAttribute('title');
 }
 for(const id of ['exportAllZip','exportExcel','exportExcelExpense','exportExcelFull','exportXml','exportHtml','exportPdf','resyncInvoices','exportPdfXmlPairs']){
  const el=$(id);if(!el)continue;el.hidden=false;el.disabled=busy;
 }
 document.dispatchEvent(new CustomEvent('autotax-tier-change',{detail:{tier:window.AutoTaxTier}}));
};
const vn=iso=>iso?iso.split('-').reverse().join('/'):'';
const parseVnDate=text=>{
 const raw=String(text||'').trim();
 const matched=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
 if(!matched)return '';
 const [,dd,mm,yyyy]=matched;
 const dt=new Date(Date.UTC(Number(yyyy),Number(mm)-1,Number(dd)));
 if(dt.getUTCFullYear()!==Number(yyyy)||dt.getUTCMonth()!==Number(mm)-1||dt.getUTCDate()!==Number(dd))return '';
 return yyyy+'-'+mm+'-'+dd;
};
const formatVnDateInput=value=>{
 const digits=String(value||'').replace(/\D/g,'').slice(0,8);
 return digits.slice(0,2)+(digits.length>2?'/'+digits.slice(2,4):'')+
  (digits.length>4?'/'+digits.slice(4):'');
};
const readVnDate=id=>parseVnDate($(id).value);
const setVnDate=(id,iso)=>{$(id).value=vn(iso);window.AutoTaxQueryControls?.refresh()};
function configureVnDates(){}

const dateOnly=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const idOf=r=>JSON.stringify([r.kind,r.form,r.khhdon,r.shdon,r.nbmst,r.nmmst]);
function invoiceCalendarDay(value){
 const raw=String(value??'').trim();
 let m=/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(raw);
 if(m)return parseVnDate(m[3]+'/'+m[2]+'/'+m[1]);
 m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s|T)/.exec(raw);
 return m?parseVnDate(m[1].padStart(2,'0')+'/'+m[2].padStart(2,'0')+'/'+m[3]):'';
}
const invoiceIssueDay=row=>invoiceCalendarDay(details.get(idOf(row))?.head?.nlap)||invoiceCalendarDay(row?.issueDay)||invoiceCalendarDay(row?.tdlap)||invoiceCalendarDay(row?.nlap);
const invoiceSignedDay=row=>{const head=details.get(idOf(row))?.head;return invoiceCalendarDay(head?.seller?.time)||invoiceCalendarDay(head?.signatureTime)||invoiceCalendarDay(row?.signedDay)||invoiceCalendarDay(row?.nky);};
function invoiceRange(items,dayOf){
 if(!items.length)return null;
 const dates=items.map(dayOf);
 if(dates.some(x=>!x))return null;
 dates.sort();
 return {from:dates[0],to:dates[dates.length-1]};
}
const validOriginalXml=d=>!d?.error&&d?.xml instanceof Uint8Array&&d.xml.length>0;
const money=n=>Number(n||0).toLocaleString('vi-VN')+' ₫';
const safe=s=>String(s||'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,70);
const selected=name=>name==='form'?['hddt','mtt']:[...document.querySelectorAll('input[name="'+name+'"]:checked')].map(el=>el.value);
const localSearchScope=mst=>({userId:String(account?.id||''),mst:normalizedMst(mst||currentSearchMst?.()||'')});
const localSearchQuery=(start,end)=>({
 from:String(start||''),to:String(end||''),kinds:selected('kind'),forms:selected('form'),
 filters:{},mode:selectedMode,engine:'local-v029'
});
async function restoreLatestLocalResults(force=false){
 if(busy||(!force&&rows.length)||!account?.id||!window.AutoTaxInvoiceCache?.getLatestSearch)return false;
 const scope=localSearchScope(currentSearchMst()),{mst}=scope,epoch=detailEpoch;
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst))return false;
 const current=()=>!busy&&(force||!rows.length)&&account?.id===scope.userId&&currentSearchMst()===mst&&detailEpoch===epoch;
 const record=await window.AutoTaxInvoiceCache.getLatestSearch(scope);
 if(!record?.rows?.length||!current())return false;
 const free=isTracuuOnly();
 if(!paidReady()&&!free)return false;
 const authorizedRows=free?await claimRows(record.rows,mst):record.rows;
 if(!authorizedRows.length||!current())return false;
 const query=record.query||{};
 if(/^\d{4}-\d{2}-\d{2}$/.test(query.from||''))setVnDate('fromDate',query.from);
 if(/^\d{4}-\d{2}-\d{2}$/.test(query.to||''))setVnDate('toDate',query.to);
 if(Array.isArray(query.kinds)&&query.kinds.length){
  const wanted=new Set(query.kinds);
  for(const el of document.querySelectorAll('input[name="kind"]'))el.checked=wanted.has(el.value);
  window.AutoTaxQueryControls?.refresh();
 }
 rows=authorizedRows.map(r=>({...r}));details.clear();
 searchedBothKinds=Array.isArray(query.kinds)&&query.kinds.includes('purchase')&&query.kinds.includes('sold');
 if(window.WebResults?.finish)window.WebResults.finish(rows,record.meta?.skipped||[]);
 else renderResults(rows,record.meta?.skipped||[]);

 const verifiedAt=!free&&!isLiteSurface()?window.AutoTaxInvoiceCache.verifiedTaxListAt?.(record):null;
 const checked=verifiedAt&&authorizedRows.length===record.rows.length
  ?' Đã đối chiếu danh sách với cổng Thuế lúc '+new Intl.DateTimeFormat('vi-VN',{
   dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh',
  }).format(verifiedAt)+'.':'';
 resultsOrigin={kind:'saved',key:savedPeriodKey(scope,query.from||'',query.to||'',Array.isArray(query.kinds)&&query.kinds.length?query.kinds:selected('kind'))};
 show('Đã khôi phục '+rows.length+' hóa đơn từ bộ nhớ cục bộ.'+checked+' Bấm Tra Cứu để cập nhật dữ liệu mới.',true);
 return true;
}
const show=(msg,ok=false)=>{
 const box=$('notice'),cached=$('localCacheRecoveryLine');
 if(cached&&/^(?:Đã khôi phục \d+ hóa đơn từ bộ nhớ cục bộ|Hóa đơn đã lưu:)/.test(String(msg||''))){
  cached.textContent=String(msg).replace(/\s+/g,' ').trim();cached.hidden=false;
  box.hidden=true;box.textContent='';return;
 }
 if(cached&&(!msg||!ok))cached.hidden=true;
 box.hidden=!msg;box.textContent=msg||'';box.classList.toggle('success',!!ok);
};
function setPlanStatusLine(message){
 // The account panel owns quota presentation. Keep the status signal for
 // diagnostics without reviving the retired search-page account strip.
 window.AutoTaxPlanStatus=String(message||'').trim();
 document.dispatchEvent(new CustomEvent('autotax-plan-status',{
  detail:{message:window.AutoTaxPlanStatus}
 }));
}
const QUOTA_MESSAGE='Hạn mức tài khoản đạt giới hạn. Vui lòng gia hạn thêm';
const QUOTA_REASONS=new Set(['mst_not_whitelisted','mst_package_expired','mst_capacity_reduced','mst_capacity_reached','invoice_package_required','invoice_quota_exceeded','quota_exceeded','quota_reached','mst_limit_reached']);
let quotaExceededDuringSearch=false;
function showQuotaWarning(mode=selectedMode){
 quotaExceededDuringSearch=true;
 const dialog=$(mode==='invoice'?'invoiceQuotaDialog':'mstLimitDialog');
 if(dialog&&!dialog.open)dialog.showModal();
 show(QUOTA_MESSAGE);
 progress(QUOTA_MESSAGE);
}
const isQuotaMessage=message=>/(hết hạn mức|hạn mức tài khoản đạt giới hạn|gói MST đã hết hạn|MST vượt số lượng hồ sơ|gói số tờ không còn lượt mới|mst_capacity_reached|mst_package_expired|mst_capacity_reduced|invoice_package_required|quota_exceeded)/i.test(String(message||''));
let scanQuotaCounter=null;
let progressIndex=0;
const progress=msg=>{
 const log=$('progressLog'),line=document.createElement('div');
 line.className='autotax-terminal-line';
 const severity=/lỗi|thất bại|không thể|gián đoạn/i.test(String(msg))?'error':
  /cảnh báo|bỏ qua|chưa lấy|thiếu|lưu ý/i.test(String(msg))?'warn':
  /hoàn tất|thành công|đã tải|đã xuất|tổng kết/i.test(String(msg))?'success':'info';
 line.classList.add('terminal-'+severity);
 const num=document.createElement('span');num.className='autotax-terminal-line-number';
 num.textContent=String(++progressIndex).padStart(2,'0');
 const message=document.createElement('span');message.textContent=String(msg||'Đang xử lý…');
 line.append(num,message);log.append(line);
 while(log.children.length>5)log.firstElementChild.remove();
 const count=$('progressConsoleCount');if(count)count.textContent=log.children.length+' / 5';
 log.scrollTop=log.scrollHeight;
 document.dispatchEvent(new CustomEvent('autotax-lite-progress',{detail:{message:String(msg||'Đang xử lý…')}}));
};
function activeXmlDiagnosticRun(){
 const r=xmlDiagnosticRun;
 return !busy&&paidReady()&&r&&r.scope.userId===account?.id&&r.scope.mst===normalizedMst(currentSearchMst())&&r.scope.mst===govtMst&&!!govtToken&&r.epoch===detailEpoch&&r.mode===selectedMode?r:null;
}
function refreshXmlDiagnosticControl(){const b=$('exportXmlDiagnostic');if(b)b.hidden=!activeXmlDiagnosticRun()?.diagnostics.length;}
const busyState=(value,keepLog=false,success=false)=>{busy=!!value;refreshXmlDiagnosticControl();document.dispatchEvent(new CustomEvent('autotax-lite-busy',{detail:{busy,success}}));
  const indicator=$('downloadConsoleDone'),spinner=$('downloadConsoleSpinner');
  if(indicator)indicator.hidden=!!value||!success;
  if(spinner)spinner.hidden=!value;
  const active=$('downloadConsoleActive');if(active)active.hidden=!value;
  $('progress').hidden=!value&&!keepLog;if(value){$('progressLog').replaceChildren();progressIndex=0;progress('> autotax scan --live');progress('Đang khởi tạo phiên quét…');$('stopBtn').textContent='Dừng'}else if(keepLog){$('stopBtn').textContent='Đóng'}$('searchBtn').disabled=false;$('searchBtn').textContent=value?'Dừng':'Tìm kiếm';
  for(const id of ['exportAllZip','exportExcel','exportExcelExpense','exportExcelFull','exportXml','exportHtml','exportPdf','resyncInvoices','exportPdfXmlPairs'])if($(id))$(id).disabled=!!value;};
const govSession={get token(){return govtToken}};
window.WebTaxState=govSession;
// QA13 platform: use the existing Web session only; no Chrome storage or new credentials.
window.AutoTaxQA13Platform=Object.freeze({
 scope:()=>localSearchScope(currentSearchMst()||govtMst),
 current:scope=>!!scope?.userId&&account?.id===scope.userId&&!!scope.mst&&
  normalizedMst(currentSearchMst()||govtMst)===scope.mst&&govtMst===scope.mst,
 session:async()=>(await client.auth.getSession()).data?.session||null
});
const showGatewayHelp=visible=>{$('gdtConnectionHelp').hidden=!visible;};
function resetCaptchaImage(){
 if(captchaUrl){URL.revokeObjectURL(captchaUrl);captchaUrl='';}
 const img=$('captchaImage');
 img.removeAttribute('src');
 img.hidden=true;
}
function clearGov(){
 xmlDiagnosticRun=null;refreshXmlDiagnosticControl();
 govtToken='';govtMst='';details=new Map();rows=[];$('gdtPassword').value='';$('gdtStatus').textContent='Chưa có phiên đăng nhập cổng Thuế.';
 captchaKey='';captchaValue='';captchaMode='pending';captchaIssuedAt=0;captchaSession='';captchaRecognitionScore=null;
 resetCaptchaImage();
 $('captchaBox').hidden=true;showGatewayHelp(false);
 setCaptchaStatus('',false);
 $('results').hidden=true;
 // Redundant top-of-search totals were removed; results use #results only.
}
// Beta flag does not authorize traffic. Supabase Auth identity and the Worker's
// GDT_BETA_USER_IDS allowlist must both pass before routing any government request.
async function cfBetaAllowed(token,user,signal){
 if(!CF_BETA_REQUESTED||!user)return false;
 if(cfBetaUser!==user){cfBetaUser=user;cfBetaStatusPromise=null;}
 if(!cfBetaStatusPromise){
  cfBetaStatusPromise=fetch(CF_BETA_ENDPOINT,{
   method:'POST',signal,headers:{'Content-Type':'application/json',
    apikey:PUBLIC_KEY,Authorization:'Bearer '+token},
   body:JSON.stringify({op:'beta_status'})
  }).then(async r=>r.ok&&(await r.json().catch(()=>({})))?.allowed===true).catch(()=>false);
 }
 return cfBetaStatusPromise;
}
async function authedRequest(op,data={},signal,onXmlTrace=null){
 const {data:sessionData}=await client.auth.getSession();
 const token=sessionData?.session?.access_token;
 if(!token)throw Error('Phiên AutoTax đã hết hạn. Vui lòng đăng nhập lại ở trang tài khoản.');
 const useBeta=!isTracuuOnly()&&await cfBetaAllowed(token,sessionData?.session?.user?.id,signal);
 // Trace only the XML request; preserve the existing gateway/fallback policy.
 const observe=(route,region,send)=>onXmlTrace&&window.AutoTaxManualXml?.observeGateway
  ?window.AutoTaxManualXml.observeGateway(route,region,send,onXmlTrace):send();
 const request=beta=>{
  const region=gatewayRegion,url=beta?CF_BETA_ENDPOINT:gatewayUrl();
  return observe(beta?'beta':'web',beta?null:region,()=>fetch(url,{
   method:'POST',signal,headers:{'Content-Type':'application/json',
    apikey:PUBLIC_KEY,Authorization:'Bearer '+token},
   body:JSON.stringify({op:beta?'beta_'+op:op,...data,appSurface:isLiteSurface()?'lite':'full'})
  }));
 };
 const pagesRequest=()=>observe('pages',null,()=>fetch(CF_GDT_AUTH,{
  method:'POST',signal,cache:'no-store',
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
  body:JSON.stringify({op,...data,appSurface:isLiteSurface()?'lite':'full'})
 }));
 if(op==='authenticate'&&captchaGateway==='cloudflare')return pagesRequest();
 if(op==='get'&&!useBeta){
  // Invoice reads keep working when the Supabase GDT egress times out.
  // Pages independently verifies AutoTax JWT and MST entitlement.
  try{
   const primary=await request(false);
   if([502,503,504].includes(primary.status)&&!signal?.aborted)
    return pagesRequest();
   return primary;
  }catch(error){
   if(signal?.aborted)throw error;
   return pagesRequest();
  }
 }
 if(!useBeta)return request(false);
 try{
  const result=await request(true);
  // Tax login/CAPTCHA credentials are never retried. Only GET and CAPTCHA
  // can fall back on transient 502/503/504, never on revoked MST rights/403/429.
  if(['get','captcha'].includes(op)&&[502,503,504].includes(result.status))
   return request(false);
  return result;
 }catch(error){
  if(!signal?.aborted&&['get','captcha'].includes(op))return request(false);
  throw error;
 }
}
const messageOf=async res=>{
 const data=await res.json().catch(()=>({}));
 const code=data?.error||data?.message||'';
 const errs={
  autotax_sign_in_required:'Bạn cần đăng nhập tài khoản AutoTax.',
  autotax_session_expired:'Phiên AutoTax hết hạn. Hãy đăng nhập lại.',
  invalid_login_details:'Kiểm tra MST, mật khẩu và CAPTCHA rồi thử lại.',
  gdt_timeout:'Máy chủ AutoTax kết nối cổng Thuế bị hết thời gian chờ. Đây không phải lỗi CAPTCHA nhập sai.',
  gdt_captcha_timeout:'Máy chủ kết nối không lấy được CAPTCHA từ cổng Thuế. Không có ảnh để nhập thủ công; hãy thử kết nối lại hoặc dùng trang Thuế chính thức.',
  gdt_captcha_unavailable:'Máy chủ kết nối chưa lấy được ảnh CAPTCHA từ cổng Thuế.',
  autotax_auth_unavailable:'Dịch vụ xác thực AutoTax tạm thời không phản hồi.',
  gdt_connection_unavailable:'Máy chủ chưa kết nối được với cổng Thuế. Có thể bị chặn hoặc đang bảo trì.',
  gdt_sign_in_required:'Cổng Thuế yêu cầu đăng nhập lại.',
  gdt_mst_mismatch:'MST phiên Thuế không khớp MST hồ sơ AutoTax.',
  mst_profile_not_configured:'Hãy thêm MST này vào hồ sơ trên trang tài khoản AutoTax.',
  mst_package_expired:QUOTA_MESSAGE,
  mst_capacity_reduced:QUOTA_MESSAGE,
  mst_capacity_reached:QUOTA_MESSAGE,
  invoice_package_required:QUOTA_MESSAGE,
  invoice_quota_exceeded:QUOTA_MESSAGE,
  quota_exceeded:QUOTA_MESSAGE,
  origin_not_allowed:'Trang kết nối không đúng địa chỉ AutoTax chính thức.',
  upstream_path_not_allowed:'Đường dẫn API cổng Thuế chưa được hỗ trợ.',
 };
 return errs[code]||data?.message||code||'Máy chủ trả về HTTP '+res.status;
};
// Every GDT GET goes through a fixed-host server gateway; no cross-origin direct requests.
window.WebTaxTransport=async function(url,init={}){
 const target=new URL(url);
 const captcha=target.pathname==='/api/captcha';
 const res=await authedRequest(captcha?'captcha':'get',captcha?{}:{
   url:target.toString(),gdtToken:govtToken,mst:govtMst,
   headers:init.headers||{}
 },init.signal,/\/invoices\/export-xml$/.test(target.pathname)?init.onXmlTrace:null);
 // Preserve upstream status/content-type for the extension's existing parser.
 return res;
};
function extractToken(obj){
 if(!obj||typeof obj!=='object')return '';
 const c=[obj.token,obj.access_token,obj.accessToken,obj.jwt,obj?.data?.token,
   obj?.data?.accessToken,obj?.data?.access_token,obj?.result?.token,obj?.data];
 return c.find(x=>typeof x==='string'&&x.split('.').length===3)||'';
}
function tokenMst(token){
 try{
 const p=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
 if(p.exp&&p.exp*1000<Date.now())throw Error('Phiên hết hạn');
 return String(p.sub||'').replace(/\D/g,'');
 }catch{return '';}
}
// Uses the exact SVG recognition engine shared with the extension. Never stores CAPTCHA or passwords.
function normalizeCaptchaSvg(content){
 const value=String(content||'').trim();
 let svg=value;
 if(/^data:image\/svg\+xml;base64,/i.test(value))
   svg=atob(value.split(',').slice(1).join(','));
 else if(/^data:image\/svg\+xml,/i.test(value))
   svg=decodeURIComponent(value.slice(value.indexOf(',')+1));
 else if(value.startsWith('<?xml'))svg=value.slice(value.indexOf('<svg'));
 if(!/^<svg(?:\s|>)/i.test(svg))throw Error('Cổng Thuế không trả CAPTCHA SVG đúng định dạng.');
 const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
 if(doc.querySelector('parsererror')||doc.documentElement.localName!=='svg')
   throw Error('Không đọc được CAPTCHA SVG từ cổng Thuế.');
 return doc.documentElement.outerHTML;
}
function setCaptchaStatus(text='',visible=false){
 for(const id of ['captchaStatus','captchaConfidenceLite']){
  const el=$(id);if(!el)continue;
  el.textContent=text;el.hidden=!visible;
 }
}
function manualCaptcha(msg){
 if(!captchaKey||!captchaUrl||!$('captchaImage').naturalWidth){
  captchaMode='error';$('captchaBox').hidden=true;showGatewayHelp(true);
  setCaptchaStatus('Không có ảnh CAPTCHA hợp lệ để nhập thủ công.',true);return;
 }
 captchaMode='manual';captchaValue='';showGatewayHelp(false);
 $('captchaImage').hidden=false;$('captchaBox').hidden=false;$('captchaInput').value='';
 setCaptchaStatus(msg||'Không đủ độ tin cậy để tự đọc mã. Vui lòng nhập CAPTCHA trên ảnh.',true);
}
async function getCaptcha(options={}){
 const silentAttempt=Number(options?.silentAttempt)||0;
 if(!account)return false;
 $('reloadCaptcha').disabled=true;$('retryConnectionBtn').disabled=true;
 captchaKey='';captchaValue='';captchaMode='pending';captchaIssuedAt=0;captchaSession='';captchaRecognitionScore=null;
 $('captchaBox').hidden=true;setCaptchaStatus('',false);showGatewayHelp(false);resetCaptchaImage();
 try{
  captchaGateway='supabase';
  let res=null,lastMessage='';
  try{
   res=await authedRequest('captcha');
   if(!res.ok)lastMessage=await messageOf(res.clone());
  }catch(error){lastMessage=String(error?.message||error)}
  // Use the same Cloudflare edge for CAPTCHA and matching authentication.
  // Do not try the fallback on revoked/unauthorized AutoTax sessions.
  if(!res?.ok&&(!res||[502,503,504].includes(res.status))){
   try{
    const {data:{session}}=await client.auth.getSession();
    const token=session?.access_token;
    if(token){
     const alternative=await fetch(CF_GDT_AUTH,{method:'POST',cache:'no-store',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({op:'captcha'})});
     if(alternative.ok){res=alternative;captchaGateway='cloudflare';}
     else lastMessage=await messageOf(alternative.clone());
    }
   }catch(error){lastMessage=String(error?.message||error)}
  }
  if(!res?.ok)throw Error(lastMessage||'Không lấy được CAPTCHA từ cổng Thuế.');
  const data=await res.json().catch(()=>null);if(!data?.key||!data?.content)throw Error('Cổng Thuế chưa trả mã xác nhận hoặc ảnh CAPTCHA.');
  const svg=normalizeCaptchaSvg(data.content);captchaUrl=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  const img=$('captchaImage');img.src=captchaUrl;await img.decode();if(!img.naturalWidth)throw Error('Không hiển thị được ảnh CAPTCHA nhận từ cổng Thuế.');
  captchaKey=String(data.key);captchaSession=String(data.session||'').slice(0,3500);captchaIssuedAt=Date.now();$('captchaInput').value='';
  $('captchaImage').hidden=true;$('captchaBox').hidden=true;
  let result=null;try{const solver=await window.HDDT?.ensureCaptchaSolver?.();result=solver?.solve?.(svg)||window.SvgCaptcha?.solve?.(svg)||null}catch(error){console.warn('Không nạp được bộ giải CAPTCHA tự động:',error?.message||error)}
  const text=String(result?.text||'').trim(),confidence=Number(result?.confidence||0);
  captchaRecognitionScore=result&&Number.isFinite(Number(result.confidence))?
   Math.max(0,Math.min(100,Math.round(confidence))):null;
  if(text.length>=4&&text.length<=8&&/^[a-z0-9]+$/i.test(text)&&confidence>=80){
   captchaValue=text;captchaMode='automatic';$('captchaInput').value=text;
   setCaptchaStatus('CAPTCHA nhận dạng tự động · độ tin cậy '+captchaRecognitionScore+'% (ước tính, chưa được cổng Thuế xác thực).',true);
   return true;
  }
  // Keep the first visible CAPTCHA instead of spending another gateway
  // round-trip fetching a replacement before manual entry.

  manualCaptcha('CAPTCHA: '+(captchaRecognitionScore===null?'chưa có điểm tin cậy':'độ tin cậy nhận dạng '+captchaRecognitionScore+'% (ước tính)')+'. Vui lòng nhập mã trên ảnh.');return false;
 }catch(e){
  captchaKey='';captchaValue='';captchaMode='error';captchaIssuedAt=0;captchaSession='';resetCaptchaImage();$('captchaBox').hidden=true;showGatewayHelp(true);
  setCaptchaStatus('Kết nối cổng Thuế chưa sẵn sàng — không có CAPTCHA để nhập.',true);show('Không tải được CAPTCHA: '+e.message);return false;
 }finally{$('reloadCaptcha').disabled=false;$('retryConnectionBtn').disabled=false}
}
// Account-owned display name: prefer the authenticated GDT profile name;
 // fall back only to an invoice buyer/seller name whose MST matches this session.
const profileDisplayNames=new Map(),profileVerifiedNames=new Set();
const normalizedMst=v=>String(v||'').replace(/\D/g,'');
const currentSearchMst=()=>normalizedMst(boundTracuuMst()||$('mstFree')?.value||$('mst').value);
const validProfileLabel=v=>{
 const s=String(v||'').trim().replace(/\s+/g,' ');
 return s.length>=3&&s.length<=120&&/[\p{L}]/u.test(s)&&
  !/^(khách lẻ|khach le|người mua không lấy hóa đơn|không có tên)$/i.test(s)?s:'';
};
async function assignAutoMstName(mst,candidate,source){
 const label=validProfileLabel(candidate),id=normalizedMst(mst);
 const verifiedSource=source==='cổng Thuế đã đăng nhập';
 if(!label||!account||!profileMsts.includes(id)||sharedAllowedMsts.includes(id))return false;
 if(verifiedSource?profileVerifiedNames.has(id):!!profileDisplayNames.get(id))return false;
 try{
  const {error}=await client.rpc(
   verifiedSource?'addon_confirm_gdt_mst_name':'addon_set_mst_profile_name',
   {p_mst:id,p_display_name:label});
  if(error)throw error;
  profileDisplayNames.set(id,label);
  if(verifiedSource)profileVerifiedNames.add(id);
  // Reload account-scoped labels in the MST picker, preserving the selection.
  await refreshAccount({force:true});
  $('gdtStatus').textContent='Tên hồ sơ '+id+' được nhận từ '+source+': '+label;
  return true;
 }catch(e){console.warn('Không đồng bộ được tên hồ sơ MST:',e.message);return false}
}
function nameFromMatchedInvoices(rows,mst){
 const normalized=normalizedMst(mst),names=new Map();
 for(const r of rows){
  const match=r.kind==='purchase'?
   normalizedMst(r.nmmst)===normalized:normalizedMst(r.nbmst)===normalized;
  if(!match)continue;
  const name=validProfileLabel(r.kind==='purchase'?r.nmten:r.nbten);
  if(name)names.set(name,(names.get(name)||0)+1);
 }
 return [...names.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||'';
}

function maybeRemindTaxPassword(profiles){
 if(selectedMode!=='mst'||!account)return;
 const due=profiles.find(p=>p.password_updated_at&&
  Date.now()-new Date(p.password_updated_at).getTime()>=80*86400000);
 if(!due)return;
 if(!window.GdtVault?.claimPasswordReminder?.(due.mst))return;
 const popup=$('mstPasswordReminder');if(!popup||popup.open)return;
 const days=Math.floor((Date.now()-new Date(due.password_updated_at).getTime())/86400000);
 $('mstPasswordReminderText').textContent='MST '+due.mst+' đã '+days+
  ' ngày kể từ lần ghi nhận mật khẩu. Hãy kiểm tra và đổi mật khẩu nếu cần.';
 popup.showModal();
}
// Multiple login, focus and account-change events may arrive together.
 // Coalesce same-account refreshes, but let a new account or explicit mode
 // change invalidate an older response before it can touch the UI.
let accountRefreshEpoch=0,accountRefreshFlight=null,accountRefreshOwner=null;

async function shareProfilesFromEntitlementsOrFetch(ent,fetchFallback){
 const rows=ent?.error?null:ent?.data?.share_profiles;
 if(Array.isArray(rows))return {data:rows,error:null};
 return fetchFallback();
}
const shareEntry=document.querySelector('#atSettingsSection [data-at-go="settings-share"]');
let shareEntryOwner=null,shareOwnMstCapacity=null,shareHasFreeTier=false;
function renderShareEntry(){
 if(shareEntry)shareEntry.hidden=!shareEntryOwner||!(shareOwnMstCapacity>0||shareHasFreeTier);
}
client?.auth?.onAuthStateChange?.((event,session)=>{
 if(event==='SIGNED_OUT'||(event==='SIGNED_IN'&&session?.user?.id!==shareEntryOwner)){
  shareEntryOwner=null;
  shareOwnMstCapacity=null;shareHasFreeTier=false;
  renderShareEntry();
 }
});
function refreshAccount({force=false}={}){
 const wanted=account?.id||null;
 if(!force&&accountRefreshFlight&&accountRefreshOwner===wanted)
  return accountRefreshFlight;
 const epoch=++accountRefreshEpoch;
 accountRefreshOwner=wanted;
 const flight=refreshAccountCore(epoch);
 accountRefreshFlight=flight;
 void flight.finally(()=>{
  if(accountRefreshFlight===flight)accountRefreshFlight=null;
 }).catch(()=>{});
 return flight;
}
async function refreshAccountCore(epoch){
 if(!client){show('Không tải được thư viện đăng nhập Supabase. Vui lòng tải lại trang.');return}
 try{
  const {data:{session},error:sessionError}=await client.auth.getSession();
  if(epoch!==accountRefreshEpoch)return;
  if(sessionError)throw sessionError; // transport/refresh failure is not confirmed logout
  const previousAccount=account;
  account=session?.user||null;
  const userId=account?.id||null;
  if(shareEntryOwner!==userId){
   shareEntryOwner=userId;
   shareOwnMstCapacity=null;shareHasFreeTier=false;
   renderShareEntry();
  }
  if(previousAccount?.id!==account?.id){
   cloudRestoreRun=null;cloudRestorePaused=null;
   verifiedTierOwner='';syncTierUi({free_only:false,free_active:false});
  }
  document.documentElement.dataset.autotaxSignedIn=account?.id?'true':'false';
  accountRefreshOwner=account?.id||null;
  // Focus refreshes must not collapse a user's open account menu or dialog.
  if(previousAccount?.id!==account?.id||
     previousAccount?.email!==account?.email||
     previousAccount?.updated_at!==account?.updated_at)
   window.AutoTaxWebAccount?.sync(account);
  if(!account){
    modeOptions=[];syncUsageMode();
    syncTierUi({free_only:false,free_active:false});
   profileMsts=[];profileAllowedMsts=[];sharedAllowedMsts=[];profileDisplayNames.clear();
   void window.GdtVault?.setUser(null,[])?.catch(error=>
    console.warn('Chưa khóa được bộ chọn MST:',error.message));
   // Clear catalog from the previous user's in-memory UI immediately after sign-out.
   document.dispatchEvent(new CustomEvent('autotax-web-user-ready',{detail:{userId:null}}));
   show('Hãy bấm Đăng nhập ở phía trên để sử dụng AutoTax.');
   return;
  }
  // A valid session must immediately clear any signed-out notice left by the initial boot.
  show('');
  // A normal account refresh already contains the shared MST sharing rows.
  // This is a presentation reuse ONLY; entitlement checks still happen live
  // inside every server-side MST/Team RPC and every GDT lookup.
  // Run cache invalidation and account RPCs concurrently: returning to a tab
  // must not pay an extra sequential network round trip before rendering MSTs.
  const requestedUserId=account.id;
  const resetPromise=Promise.resolve().then(()=>window.AutoTaxMemberCacheReset?.check?.({
   userId:requestedUserId,token:session?.access_token
  })).catch(error=>{
   console.warn('Không kiểm tra được reset cache thành viên:',error.message);
   return null;
  });
  // The entitlement RPC already invokes autotax_share_profiles_v1
  // and returns the exact row array. A second RPC repeats the same expensive
  // MST sharing permission work. Fetch separately ONLY on failed/legacy responses.
  const currentShareOwner=()=>epoch===accountRefreshEpoch&&shareEntryOwner===requestedUserId;
  // Both results are already needed by the workspace. Render as soon as each
  // resolves, independently of the MST list and device cache read.
  let capacityProbeStarted=false,fullCapacityVerified=false;
  const probeShareCapacity=()=>{
   if(capacityProbeStarted||!shareEntry||!currentShareOwner())return;
   capacityProbeStarted=true;
   void client.rpc('autotax_share_capacity_v1').then(({data,error})=>{
    if(currentShareOwner()&&!fullCapacityVerified&&!error&&Number.isSafeInteger(data)&&data>=0){
     shareOwnMstCapacity=data;
     renderShareEntry();
    }
   }).catch(()=>{});
  };
  // Use the existing narrow permission query if the full account snapshot is slow.
  const capacityTimer=shareOwnMstCapacity===null?setTimeout(probeShareCapacity,650):null;
  const entitlements=client.rpc('autotax_my_entitlements_v118').then(result=>{
   const capacity=result.data?.packages?.mst?.active_quantity;
   if(!currentShareOwner())return result;
   if(!result.error&&Number.isSafeInteger(capacity)&&capacity>=0){
    fullCapacityVerified=true;
    shareOwnMstCapacity=capacity;
    renderShareEntry();
   }else{
    probeShareCapacity();
   }
   return result;
  }).finally(()=>clearTimeout(capacityTimer));
  const tierRequest=Promise.resolve().then(()=>client.rpc('autotax_tracuu_access_v1'))
   .then(result=>{
    if(currentShareOwner()&&!result.error&&typeof result.data?.free_only==='boolean'){
     verifiedTierOwner=requestedUserId;
     syncTierUi(result.data);
     shareHasFreeTier=result.data.free_only;
     renderShareEntry();
    }
    return result;
   }).catch(error=>({data:null,error}));
  let [ent,profiles,invalidated,tier]=await Promise.all([
   entitlements,client.rpc('addon_list_my_mst_assignments'),resetPromise,tierRequest
  ]);
  if(epoch!==accountRefreshEpoch||account?.id!==requestedUserId)return;
   if(tier?.error)console.warn('Chưa nhận được quyền TRACUU:',tier.error.message);
   $('webLiteHeader')?.removeAttribute('aria-disabled');
  const sharedRows=await shareProfilesFromEntitlementsOrFetch(ent,
   ()=>client.rpc('autotax_share_profiles_v1'));
  if(epoch!==accountRefreshEpoch||account?.id!==requestedUserId)return;
  if(invalidated?.cleared&&!busy){
   details.clear();pendingDetails.clear();rows=[];
   window.WebResults?.resetForSearch?.();
   show('Đã xóa bộ nhớ đệm hóa đơn thành viên trên thiết bị này. Bộ nhớ quyền chia sẻ đã làm mới.',true);
  }

  // MST profiles are critical UI state and must not disappear just because an
  // unrelated entitlement/MST-sharing RPC transiently fails. Fall back to the RLS-
  // protected table, which exposes only this signed-in user's assignments.
  if(profiles.error||!Array.isArray(profiles.data)){
   console.warn('RPC hồ sơ MST chưa sẵn sàng, dùng bảng RLS dự phòng:',profiles.error?.message||'invalid payload');
   const fallback=await client.from('addon_mst_assignments')
    .select('id,mst,display_name,assigned_at,password_updated_at,name_verified_at,mst_allowed')
    .order('assigned_at',{ascending:true});
   if(!fallback.error&&Array.isArray(fallback.data))profiles=fallback;
   else console.warn('Không tải được hồ sơ MST dự phòng:',fallback.error?.message||'empty fallback');
  }
  if(sharedRows.error)console.warn('Không tải được MST chia sẻ:',sharedRows.error.message);
  const shared=Array.isArray(sharedRows.data)?sharedRows.data:[];
  const ownProfiles=Array.isArray(profiles.data)?profiles.data:[];
  const previewMerged=new Map(ownProfiles.map(x=>[normalizedMst(x.mst),{...x,source:'personal'}]));
  for(const sharedRow of shared){
   const mst=normalizedMst(sharedRow.mst);
   if(!mst)continue;
   const original=previewMerged.get(mst)||{};
   previewMerged.set(mst,{...original,...sharedRow,source:'share',mst,
    mst_allowed:sharedRow.shared_readonly===true||original.mst_allowed===true});
  }
  // Only authoritative profile snapshots may remove cached credentials.
  if(profiles.error||sharedRows.error||!Array.isArray(profiles.data)||!Array.isArray(sharedRows.data)){show('Đang đồng bộ lại hồ sơ MST.');return;}
  // Successful entitlement path renders the picker once, after mode is known.
  if(ent.error)await window.GdtVault?.setUser(account.id,[...previewMerged.values()],selectedMode);
  if(epoch!==accountRefreshEpoch||account?.id!==requestedUserId)return;

  if(ent.error){
   console.warn('Không tải được quyền AutoTax:',ent.error.message);
   document.dispatchEvent(new CustomEvent('autotax-web-user-ready',{detail:{userId:account.id}}));
   show('Đã tải hồ sơ MST. Trạng thái gói AutoTax đang được tải lại.');
   return;
  }
  // Server has already applied the persisted automatic switch.
  const choice=window.AutoTaxAccountFlow.quotaModes(ent.data);
  selectedMode=isTracuuOnly()?'mst':choice.selected;
   modeOptions=isTracuuOnly()?['mst']:choice.options;
   syncUsageMode();
  // A borrowed MST is a read-only alias of the leader's profile even if this
  // member previously saved the same tax ID independently.
  const merged=new Map(ownProfiles.map(x=>[normalizedMst(x.mst),{...x,source:'personal'}]));
  for(const sharedRow of shared){
   const mst=normalizedMst(sharedRow.mst);
   if(!mst)continue;
   const original=merged.get(mst)||{};
   merged.set(mst,{...original,...sharedRow,source:'share',mst,
    mst_allowed:sharedRow.shared_readonly===true||original.mst_allowed===true});
  }
  const allProfiles=[...merged.values()];
  profileMsts=allProfiles.map(x=>String(x.mst||'').replace(/\D/g,'')).filter(Boolean);
  sharedAllowedMsts=[...new Set([...(ent.data?.share_mst_allowed||[]),
    ...shared.filter(x=>x.shared_readonly===true).map(x=>x.mst)]
    .map(x=>String(x||'').replace(/\D/g,'')).filter(Boolean))];
  profileAllowedMsts=[...new Set([...allProfiles.filter(x=>x.mst_allowed===true)
   .map(x=>String(x.mst||'').replace(/\D/g,'')).filter(Boolean),...sharedAllowedMsts])];
  profileDisplayNames.clear();profileVerifiedNames.clear();
  for(const item of allProfiles){
   profileDisplayNames.set(normalizedMst(item.mst),String(item.display_name||'').trim());
   if(item.name_verified_at)profileVerifiedNames.add(normalizedMst(item.mst));
  }
  await window.GdtVault?.setUser(account.id,allProfiles,selectedMode);
  if(epoch!==accountRefreshEpoch||account?.id!==requestedUserId)return;
  // Migrate old personal device credentials only after the ownership and
  // shared-profile catalogs succeeded. Shared passwords stay live/read-only.
  if(!profiles.error&&!sharedRows.error&&Array.isArray(profiles.data)&&Array.isArray(sharedRows.data)){
   const migrateUser=requestedUserId;
   void (async()=>{
    if(!await window.AutoTaxSharedMstVault?.unlocked())return;
    for(const profile of allProfiles){
     if(account?.id!==migrateUser||epoch!==accountRefreshEpoch)break;
     if(profile.source!=='personal')continue;
     try{await window.AutoTaxProfileVault?.migrate(migrateUser,profile.mst)}
     catch(error){console.warn('MST local migration pending:',error.message)}
    }
   })();
  }
  maybeRemindTaxPassword(profiles.data||[]);
  document.dispatchEvent(new CustomEvent('autotax-web-user-ready',{detail:{userId:account.id}}));
  if(!rows.length)void restoreLatestLocalResults().catch(error=>
   console.warn('Chưa khôi phục được lịch sử hóa đơn cục bộ:',error.message));
  warmCloudXml();
  if(isTracuuOnly()){
   syncTierUi(window.AutoTaxTier);
   const locked=boundTracuuMst();
   const latest=window.AutoTaxTier?.last_lookup_at;
   setPlanStatusLine('TRACUU 0Đ · 1 MST '+(locked?'đã khóa: '+locked:'sẽ khóa sau lượt tra cứu thành công đầu tiên')+
    (latest?' · Lần tra cứu gần nhất: '+new Date(latest).toLocaleString('vi-VN'):'')+
    '. Không sử dụng chế độ số tờ và không có quyền tải file.');
  }
  else if(selectedMode==='invoice')
   setPlanStatusLine('Chế độ số tờ: nhập MST bất kỳ; hệ thống chỉ trừ lượt hóa đơn mới.');
  else if(!profileAllowedMsts.length)
   setPlanStatusLine('Gói MST: chưa có MST được cấp quyền. Khi tra cứu MST đầu tiên, AutoTax sẽ hỏi cấp phép.');
  else
   setPlanStatusLine('Gói MST: '+(Number(ent.data?.packages?.mst?.active_quantity||0)+sharedAllowedMsts.length)+' MST ('+Number(ent.data?.packages?.mst?.active_quantity||0)+' cá nhân + '+sharedAllowedMsts.length+' chia sẻ). Đã cấp quyền '+profileAllowedMsts.length+' MST.');
  if($('notice')?.textContent==='Đã tải hồ sơ MST. Trạng thái gói AutoTax đang được tải lại.')show('');
 }catch(e){
  if(epoch===accountRefreshEpoch)show('Không đồng bộ được quyền AutoTax: '+e.message);
 }
}
async function signIntoTax(mst){
 const username=mst;
 if(!$('gdtPassword').value)await window.GdtVault?.select(mst);
 const password=$('gdtPassword').value;
 if(!password){
  const profile=window.GdtVault?.getProfiles().find(p=>p.mst===mst);
  if(profile?.source==='share')throw Error('MST chia sẻ chưa có mật khẩu khả dụng. Vui lòng kiểm tra quyền chia sẻ.');
  if(!await window.AutoTaxSharedMstVault?.unlocked())
   throw Error('Kho MST chưa mở khóa trên thiết bị này. Vào Quản lý MST → Sửa và xác thực bằng mật khẩu AutoTax hiện tại; không cần đăng xuất.');
  throw Error('Chưa tìm thấy mật khẩu MST khả dụng. Kiểm tra máy đã lưu mật khẩu hoặc mở Quản lý MST → Sửa để cập nhật.');
 }
 if(!captchaKey||Date.now()-captchaIssuedAt>120000)await getCaptcha();
 if(!captchaKey)throw Error('Không lấy được CAPTCHA từ cổng Thuế. Hãy bấm Đổi mã và thử lại.');
 const getValue=()=>$('captchaInput').value.trim()||(captchaMode==='automatic'?captchaValue:'');
 if(!getValue()){
  $('captchaBox').hidden=false;
  throw Error('Không nhận dạng được CAPTCHA tự động. Hãy nhập mã trên ảnh.');
 }
 progress('Đang xác thực cổng Thuế…');
 try{
  // One bounded automatic retry, only when the server explicitly identifies CAPTCHA failure.
  for(let attempt=0;attempt<2;attempt++){
   const cvalue=getValue();
   if(!cvalue)throw Error('Hãy nhập CAPTCHA hiển thị trên ảnh.');
   const usingAuto=captchaMode==='automatic';
   const key=captchaKey;
   captchaKey='';captchaValue='';
   const session=captchaSession;captchaSession='';
   const res=await authedRequest('authenticate',{username,password,ckey:key,cvalue,session});
   if(res.ok){
    const json=await res.json().catch(()=>({}));
    const token=extractToken(json),sub=tokenMst(token);
    if(!token||!sub)throw Error('Cổng Thuế chưa trả phiên đăng nhập hợp lệ. Vui lòng kiểm tra tên đăng nhập và dịch vụ kết nối.');
    if(sub!==mst)throw Error('MST đăng nhập cổng Thuế khác MST hồ sơ AutoTax đang chọn.');
    govtToken=token;govtMst=mst;$('captchaBox').hidden=true;
    // Login only saves the MST profile; granting a paid whitelist slot
    // is requested explicitly on the FIRST invoice search, not at GDT login.
    if(!sharedAllowedMsts.includes(mst)&&!profileMsts.includes(mst)){
     const registration=await client.rpc('addon_add_mst_profile_v33',{p_mst:mst});
     if(registration.error)throw Error('Đã vào cổng Thuế nhưng không lưu được hồ sơ MST: '+registration.error.message);
     profileMsts.push(mst);
    }
    const vaultSaved=await window.GdtVault?.saveAfterLogin(mst,password);
    if(vaultSaved?.changed&&profileMsts.includes(mst)){
     const {error:stampError}=await client.rpc('addon_mark_mst_password_updated',{p_mst:mst});
     if(stampError)console.warn('Chưa lưu được mốc mật khẩu:',stampError.message);
    }
    $('gdtStatus').textContent='Đã xác thực cổng Thuế cho MST '+mst+' · phiên chỉ ở bộ nhớ tab.';
    setCaptchaStatus(usingAuto&&captchaRecognitionScore!==null?
     'CAPTCHA đã được cổng Thuế chấp nhận · độ tin cậy nhận dạng '+captchaRecognitionScore+'% (ước tính).':
     'CAPTCHA nhập thủ công đã được cổng Thuế chấp nhận.',true);
    // A first-time grant decision is shared across Web and Chrome Add-on.
    // Do not automatically grant an MST simply because login succeeded.
    await refreshAccount();
    // TRACUU Lite does not consume a paid MST slot or ask for one.
    if(!isTracuuOnly()&&!sharedAllowedMsts.includes(mst))await ensureFirstTimeMstConsent(mst);
    return;
   }
   const message=await messageOf(res);
   const captchaRejected=/captcha|mã xác nhận|mã kiểm tra|cvalue|ckey/i.test(message);
   const retry=usingAuto&&captchaRejected&&attempt===0;
   await getCaptcha();
   if(retry&&captchaMode==='automatic'){
    progress('CAPTCHA chưa được chấp nhận, đang thử lại một lần với mã mới…');
    continue;
   }
   if(captchaRejected&&captchaMode!=='automatic')
    throw Error('CAPTCHA tự động chưa được chấp nhận. Vui lòng nhập mã thủ công trong khung bên dưới.');
   if(!captchaRejected&&/mật khẩu|mat khau|sai mật khẩu|incorrect password|invalid credentials|wrong password|tài khoản.*không đúng/i.test(message)){
    $('gdtLoginErrorText').textContent='Cổng Thuế từ chối mật khẩu MST '+mst+
     '. Hãy nhập mật khẩu mới cho đúng hồ sơ, sau khi đăng nhập thành công AutoTax sẽ cập nhật mật khẩu mã hóa trên thiết bị.';
    $('gdtLoginErrorDialog').showModal();
   }
   throw Error('Cổng Thuế từ chối đăng nhập: '+message);
  }
  throw Error('Cổng Thuế không chấp nhận CAPTCHA sau lần thử lại. Vui lòng thử thủ công.');
 }finally{
  // No persistence; after one sign-in attempt remove password from HTML input.
  $('gdtPassword').value='';
 }
}
function openMissingMstPermission(mst){
 // A missing MST grant is an actionable decision, not a transient toast.
 // The account page opens its permissions editor via the validated deep link;
 // only an explicit user save can change Supabase authorization.
 const number=String(mst||'').replace(/\D/g,'');
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(number))return false;
 const dialog=$('mstPermissionRequiredDialog');
 if(!dialog)return false;
 $('mstPermissionRequiredText').textContent='MST '+number+
  ' chưa được cấp quyền sử dụng gói MST. Mở Thông tin tài khoản để cấp quyền nếu còn hạn mức.';
 const link=$('mstPermissionManageLink');
 link.href=(location.pathname.startsWith('/lite')?'/lite/':'/')+'?panel=mst&mst='+encodeURIComponent(number);
 link.setAttribute('aria-label','Mở danh sách MST và cấp quyền cho '+number);
 link.onclick=()=>{mstGrantReturnPending=true;};
 $('mstPermissionRequiredClose').onclick=()=>dialog.close();
 if(!dialog.open)dialog.showModal();
 return true;
}
async function ensurePermission(mst){
  if(isTracuuOnly())return;
 const {data,error}=await client.rpc('autotax_verify_session_mst_v118',{p_mst:mst});
 if(error)throw Error(error.message);
 if(!data?.allowed){
  const reason=String(data?.reason||'');
  if(QUOTA_REASONS.has(reason)){
   showQuotaWarning(data?.mode==='invoice'?'invoice':'mst');
   throw Error(QUOTA_MESSAGE);
  }
  if(data?.mode==='mst'||selectedMode==='mst')openMissingMstPermission(mst);
  throw Error('MST '+mst+' chưa được cấp quyền sử dụng. Mở hộp cấp quyền để chỉnh sửa danh sách MST.');
 }
 selectedMode=data.mode||selectedMode;
}
async function claimRows(all,mst){
 if(!all.length)return all;
  // Free-only Lite never consumes a paid invoice quota.
  // Each GDT GET is still checked at the server using the taxpayer token.
  if(isTracuuOnly()){
   const accepted=[];
   for(let i=0;i<all.length;i+=250){
    const batch=all.slice(i,i+250),keys=batch.map(row=>[row.nbmst,row.khmshdon,row.khhdon,row.shdon].map(v=>String(v??'').trim()));
    const {data,error}=await client.rpc('autotax_free_invoice_quota_v120',{p_mst:mst,p_keys:keys,p_claim:true});
    if(error)throw Error('Không xác minh được hạn mức Free.');
    if(!Array.isArray(data?.allowed_indexes))throw Error('Không xác minh được hạn mức Free.');
    if(data.reason)continue;
    const allowed=new Set(data.allowed_indexes);
    accepted.push(...batch.filter((_,j)=>allowed.has(j)));
    if(allowed.size<batch.length)progress('Gói Free: đã đạt giới hạn 20 hóa đơn/tháng.');
   }
   return accepted;
  }
 const accepted=[],max=250;
 // Stable canonical key: authenticated account + queried MST + invoice form,
 // template/series and invoice number. Display name is mutable; using it
 // as the sole quota identifier would re-charge invoices after a rename.
 // The server remains authoritative and keeps its existing unique indexes.
 const key=r=>JSON.stringify([r.mst,r.direction,r.form_code,r.series,r.invoice_number]);
 const unique=new Map();
 for(const row of all){
  const item={mst,direction:row.kind||'',
   form_code:(row.form||'')+':'+(row.khmshdon||''),
   series:row.khhdon||'',invoice_number:String(row.shdon??'')};
  const identity=JSON.stringify([account?.id||'',item.mst,item.direction,item.form_code,item.series,item.invoice_number]);
  if(!unique.has(identity))unique.set(identity,{row,item});
 }
 const unseen=[...unique.values()];
 for(let from=0;from<unseen.length;from+=max){
  const batch=unseen.slice(from,from+max);
  const items=batch.map(x=>x.item);
  const {data,error}=await client.rpc('autotax_claim_invoice_quota_v118',{p_items:items});
  if(error)throw Error('Không kiểm tra được lượt hóa đơn: '+error.message);
  const allowed=new Set((data.allowed_items||[]).map(key));
  for(let i=0;i<items.length;i++)if(allowed.has(key(items[i])))accepted.push(batch[i].row);
  scanQuotaCounter?.add(data);
  progress('Lô xác minh: trừ '+Number(data.deducted||0)+' lượt số tờ (nhóm: '+
   Number(data.shared_reads||0)+', cá nhân: '+Number(data.personal_deducted||0)+'); '+
   Number(data.recorded_without_charge||0)+' hóa đơn dùng gói MST không trừ số tờ; '+
   Number(data.previously_deducted||0)+' hóa đơn đọc lại không trừ; '+
   Number(data.denied||0)+' hóa đơn thiếu quyền hoặc lượt.');
  if(Number(data.denied||0)>0&&selectedMode==='invoice'){
   showQuotaWarning('invoice');
  }
 }
 return accepted;
}
function askMstGrantConsent(){
 const dialog=$('mstGrantConsentDialog');
 return new Promise(resolve=>{
  let answered=false;
  const finish=choice=>{
   if(answered)return;answered=true;
   dialog.removeEventListener('close',closed);
   yes.removeEventListener('click',allow);
   no.removeEventListener('click',deny);
   if(dialog.open)dialog.close();resolve(choice);
  };
  const yes=$('mstGrantConsentYes'),no=$('mstGrantConsentNo');
  const allow=()=>finish(true),deny=()=>finish(false),closed=()=>finish(false);
  yes.addEventListener('click',allow,{once:true});no.addEventListener('click',deny,{once:true});
  dialog.addEventListener('close',closed,{once:true});dialog.showModal();
 });
}
async function ensureFirstTimeMstConsent(mst){
 const {data:status,error:statusError}=await client.rpc('autotax_mst_consent_status_v128',{p_mst:mst});
 if(statusError)throw Error('Không kiểm tra được trạng thái cấp quyền MST: '+statusError.message);
 if(status?.allowed){if(!profileAllowedMsts.includes(mst))profileAllowedMsts.push(mst);return true}
 if(!status?.should_ask)return false;
 const dialog=$('mstGrantConsentDialog');
 const question=dialog?.querySelector('p');
 if(question)question.textContent='Có muốn cấp quyền sử dụng MST cho MST: '+mst+' không?';
 const yes=await askMstGrantConsent();
 const {data:decision,error:decisionError}=await client.rpc('autotax_mst_consent_decide_v128',
  {p_mst:mst,p_grant:yes});
 if(decisionError)throw Error('Không lưu được lựa chọn MST: '+decisionError.message);
 if(decision?.allowed&&!profileAllowedMsts.includes(mst))profileAllowedMsts.push(mst);
 if(!yes)progress('Bạn đã chọn không cấp quyền MST '+mst+'. Quyết định được ghi nhớ trên tài khoản.');
 return !!decision?.allowed;
}
function renderResults(list,warnings=[]){
 if(window.WebResults?.render)window.WebResults.render(list,warnings);
 else show('Đã có '+list.length+' hóa đơn. Giao diện kết quả chưa tải xong, vui lòng làm mới trang.');
}
async function search(e,{forceXml=false}={}){
 e?.preventDefault();if(busy)return;
 const mst=currentSearchMst();
 const start=readVnDate('fromDate'),end=readVnDate('toDate');
 if(!account)return show('Bấm Đăng nhập tại ô Chế độ sử dụng để bắt đầu.');

 if(account.app_metadata?.autotax_force_password_change)return show('Bạn cần đổi mật khẩu do Admin cấp lại trước khi tra cứu.');
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst))
  return show('MST phải có 10, 12 hoặc 13 chữ số hợp lệ.');
 if(isTracuuOnly()&&boundTracuuMst()&&mst!==boundTracuuMst())
   return show('Gói TRACUU chỉ được sử dụng MST đã khóa: '+boundTracuuMst());
  if(!start||!end||start>end)return show('Khoảng ngày chưa hợp lệ. Nhập ngày/tháng/năm (dd/mm/yyyy).');
 if(!selected('kind').length||!selected('form').length)return show('Chọn ít nhất một loại và một hình thức hóa đơn.');
 // Searching invoices must not require download-folder permissions.
 // Browser/PWA users can search first; output storage is handled only when exporting.
 stopped=false;quotaExceededDuringSearch=false;taxScanNote=null;busyState(true);
 timingState.list=null;timingState.details.length=0;
 const scanStarted=timingNow();
 // Invalidate the previous background XML scan before starting a new search.
 const searchUser=account.id,searchEpoch=++detailEpoch;
 pendingDetails.clear();details.clear();
 scanQuotaCounter=window.AutoTaxAccountFlow.createScanQuotaCounter();
 let scanCompleted=false,xmlWarningRows=null;
 $('results').hidden=true;// Redundant top-of-search totals were removed; results use #results only.
 window.WebResults?.resetForSearch?.();
 try{
  if(govtMst!==mst||!govtToken)await signIntoTax(mst);
  // Consent must precede the first MST-package lookup. No = no whitelist slot.
  const mstGranted=isTracuuOnly()
     ?true:await ensureFirstTimeMstConsent(mst);
   if(!isTracuuOnly()&&selectedMode==='mst'&&!mstGranted&&!sharedAllowedMsts.includes(mst)){
   openMissingMstPermission(mst);
   throw Error('MST '+mst+' chưa được cấp quyền. Bấm Cấp quyền MST trong hộp thoại.');
  }
  await ensurePermission(mst);
  progress('Đang kiểm tra phiên cổng Thuế…');
  const info=await HDDT.getSessionInfo();
  if(!info?.ready||String(info.mst||'').replace(/\D/g,'')!==mst)
    throw Error('Phiên cổng Thuế hết hạn hoặc MST không khớp.');
  window.GdtVault?.rememberSearch?.(mst);
  if(info.company)await assignAutoMstName(mst,info.company,'cổng Thuế đã đăng nhập');
  // Read the next GDT page while Supabase validates the previous one.
  // Nothing reaches the result table until server quota returns allowed_items.
  const authorized=new Map();
  const cacheScope=localSearchScope(mst);
  const cacheQuery=localSearchQuery(start,end);
  const searchToken=govtToken;
  const activeSearchScope=()=>!stopped&&account?.id===searchUser&&cacheScope.userId===searchUser&&
   detailEpoch===searchEpoch&&currentSearchMst()===mst&&govtMst===mst&&govtToken===searchToken&&
   selectedMode===cacheQuery.mode;
  // QA13 native-runner: take a complete scoped snapshot under five minutes,
  // otherwise perform one sequential list scan, then authorize the result.
  // The current Web permission/quota RPC remains authoritative.
  let restoredFromCache=0,result=null;
  const portalStarted=timingNow();
  const quick=!forceXml&&lastQuickScan&&lastQuickScan.key===savedPeriodKey(cacheScope,start,end,cacheQuery.kinds)&&
   lastQuickScan.forms===JSON.stringify([...cacheQuery.forms].sort())&&Date.now()-lastQuickScan.at<5*60000?lastQuickScan:null;
  lastQuickScan=null;
  if(quick)result={rows:quick.rows.map(row=>({...row})),skipped:[],listComplete:true,reusedQuickScan:true};
  if(!result&&!forceXml)try{
   const cached=await window.AutoTaxInvoiceCache?.getSearch?.(cacheScope,cacheQuery,{maxAgeMs:5*60*1000});
   if(cached?.rows?.length&&!cached.meta?.skipped?.length){
    result={rows:cached.rows,skipped:[],cached:true,listComplete:false};
    restoredFromCache=cached.rows.length;
    progress('Đã dùng danh sách '+restoredFromCache+' hóa đơn lưu cục bộ dưới 5 phút.');
   }
  }catch(error){console.warn('Không đọc được danh sách lưu cục bộ:',error.message)}
  if(!activeSearchScope())throw Error('Phiên tra cứu đã thay đổi.');
  if(!result){
   result=await HDDT.search({tuNgay:vn(start),denNgay:vn(end),
    kinds:cacheQuery.kinds,forms:cacheQuery.forms,shouldStop:()=>!activeSearchScope(),
    onProgress:p=>progress(p.label+' · '+p.count+' hóa đơn'),
    onWarn:msg=>show(msg),onWait:w=>progress(w.label+' · đang đợi cổng Thuế '+(w.secs||0)+' giây')});
  }
  const portalMs=Math.round(timingNow()-portalStarted);
  if(!activeSearchScope())throw Error('Đã dừng theo yêu cầu hoặc phiên đã thay đổi.');
  const accepted=await claimRows(result.rows,mst);
  if(!activeSearchScope())throw Error('Phiên tra cứu đã thay đổi.');
  for(const row of accepted)authorized.set(idOf(row),row);
  rows=result.rows.filter(row=>authorized.has(idOf(row)));
  details.clear();
  if(!profileVerifiedNames.has(mst)&&!profileDisplayNames.get(mst))
   await assignAutoMstName(mst,nameFromMatchedInvoices(rows,mst),
    'tên người mua/người bán khớp MST trên hóa đơn');
  searchedBothKinds=cacheQuery.kinds.includes('purchase')&&cacheQuery.kinds.includes('sold');
  resultsOrigin={kind:result.cached?'saved':'live',key:savedPeriodKey(cacheScope,start,end,cacheQuery.kinds)};
  if(window.WebResults?.finish)window.WebResults.finish(rows,result.skipped||[]);
  else renderResults(rows,result.skipped||[]);
  const verifiedAt=Date.now();
  const searchMeta={skipped:[],restoredFromCache,searchedAt:new Date(verifiedAt).toISOString()};
  if(!isLiteSurface()&&!isTracuuOnly()&&cacheQuery.mode==='mst'&&profileAllowedMsts.includes(mst)&&
     !sharedAllowedMsts.includes(mst)&&activeSearchScope()&&!quotaExceededDuringSearch&&
     result.listComplete===true&&!result.skipped?.length&&rows.length===result.rows.length&&
     new Set(rows.map(idOf)).size===rows.length){
   searchMeta.taxList={version:1,verifiedAt,rowCount:rows.length};
  }
  // If sold or machine-cashier source failed, preserve the previous complete
  // cache instead of replacing it with an incomplete result.
  if(!result.cached&&!result.skipped?.length&&activeSearchScope())void window.AutoTaxInvoiceCache?.putSearch?.(cacheScope,cacheQuery,rows,searchMeta)
   .catch(error=>console.warn('Không lưu được bộ nhớ hóa đơn cục bộ:',error.message));
  const listReadyMs=Math.round(timingNow()-scanStarted);
  // Authorized rows appear first; the bounded local XML scan is part of this same search.
  // Free TRACUU keeps its existing preview-only behavior, never bulk download XML.
  let xmlSummary=null;
  if(!isTracuuOnly()&&rows.length){
   xmlSummary=await primeInvoiceXml(rows,cacheScope,{force:forceXml,query:cacheQuery});
   if(stopped||!activeSearchScope())throw Error('Đã dừng theo yêu cầu hoặc phiên đã thay đổi.');
   if(xmlSummary.taxFailed)xmlWarningRows=rows.filter(r=>r.xmlMissing===true);
   if(!result.cached&&!result.skipped?.length&&activeSearchScope())await window.AutoTaxInvoiceCache?.putSearch?.(cacheScope,cacheQuery,rows,searchMeta);
  }
  if(quotaExceededDuringSearch)show(QUOTA_MESSAGE);
  else show((result.cached?'Đã đọc danh sách lưu cục bộ: ':'Đã tra cứu ')+rows.length+' hóa đơn được phép sử dụng.'+
   (result.skipped?.length?' CHƯA ĐỦ DỮ LIỆU: '+result.skipped.join('; '):'')+
   (xmlSummary?' · XML đã có: '+xmlSummary.cached+' · tải mới: '+xmlSummary.saved+' · chưa lấy được XML: '+xmlSummary.taxFailed+' · lỗi quyền/kho: '+xmlSummary.blocked+' · không lưu được: '+xmlSummary.unsaved:''),
   !result.skipped?.length&&(!xmlSummary||!xmlSummary.failed&&!xmlSummary.unsaved));
  scanCompleted=true;
  // After a fully completed search (not a partial batch/cache restore), show
  // the result heading automatically, preserving native touch scrolling.
  requestAnimationFrame(()=>{
   const target=document.getElementById('results');
   if(!target||target.hidden)return;
   const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
   target.scrollIntoView({behavior:reduce?'instant':'smooth',block:'start'});
  });
  if(isTracuuOnly()){
   const {data:tier,error:tierError}=await client.rpc('autotax_tracuu_access_v1');
   if(!tierError&&tier){syncTierUi(tier);if(tier.free_only===true)progress('Gói Free: '+Number(tier.monthly_invoice_used||0)+'/20 hóa đơn tháng này · còn '+Number(tier.monthly_invoice_remaining??20)+' tờ.');}
  }
  timingState.list={totalMs:listReadyMs,portalMs,rows:rows.length,
   restoredFromCache,recordedAt:new Date().toISOString()};
  progress('Thời gian lên danh sách: '+timingState.list.totalMs+' ms (cổng Thuế: '+
   timingState.list.portalMs+' ms; '+rows.length+' hóa đơn).');
  window.GdtVault?.rememberSearch?.(mst); // Account-scoped, ID only; no passwords or tokens.
 }catch(error){
  const msg=error?.message||'Tra cứu không thành công.';
  if(isQuotaMessage(msg)&&!quotaExceededDuringSearch)showQuotaWarning(selectedMode);
  else if(selectedMode==='mst'&&/chưa được cấp quyền|chưa cấp quyền/i.test(msg)&&
    openMissingMstPermission(mst)){
   // Dialog with the grant action replaces the passive error banner.
   progress('MST '+mst+' cần được cấp quyền trước khi tra cứu.');
  }else show(quotaExceededDuringSearch?QUOTA_MESSAGE:msg);
 }
 finally{
  // Even on Stop/Error, successfully authorized batches may have consumed
  // quota. Always show the exact committed total for this scan session.
  if(scanQuotaCounter)progress(scanQuotaCounter.summary());
  scanQuotaCounter=null;
  busyState(false,true,scanCompleted);
  if(scanCompleted&&xmlWarningRows?.length&&!stopped&&detailEpoch===searchEpoch&&account?.id===searchUser&&currentSearchMst()===mst)window.AutoTaxManualXml?.warn(xmlWarningRows);
 }
}
const pendingDetails=new Map();
// 29/11 (owner): XML order is device store -> Cloud -> Tax portal, like the
// Add-on. An invoice whose verified original is already on the device is never
// fetched again ("bỏ qua HĐ không gắn tag đỏ"). Any Cloud failure falls back to
// Tax instead of stopping the run. The strict Cloud-first mode (no Tax fallback)
// only returns through <meta name="autotax-xml-order" content="cloud-first">.
const taxFirstXml=()=>!document.querySelector('meta[name="autotax-xml-order"][content="cloud-first"]');
const taxReadyFor=scope=>!!govtToken&&!!scope?.mst&&govtMst===scope.mst;
const pendingCloudXml=new Map();
const legacyXmlLookup={matchLegacyIdentity:true};
let detailEpoch=0;
let cloudRestoreRun=null,cloudRestorePaused=null;
const cloudRestoreKey=({userId,mst})=>JSON.stringify([userId,mst]);
const cloudXmlProduction=()=>!!document.querySelector('meta[name="autotax-cloud-xml"][content="production"]')&&
 ['https://tracuuhoadon.top','https://www.tracuuhoadon.top'].includes(window.location?.origin);
const cloudXmlStaging=()=>!!document.querySelector('meta[name="autotax-cloud-xml"][content="staging"]');
function cloudXml(scope=localSearchScope(currentSearchMst()||govtMst)){
 if(isLiteSurface()||isTracuuOnly())return null;
 if(cloudXmlProduction()){
  // The rollout marker persists after Cloud entitlement revocation.
  // The Worker always checks the live entitlement before serving XML.
  // One Cloud package covers every personal MST granted for use (not only the MST it was bought from).
  const rollout=account?.app_metadata?.autotax_cloud_xml_msts;
  if(scope.userId!==account?.id||!Array.isArray(rollout)||!rollout.length||
     (!rollout.includes(scope.mst)&&!(profileAllowedMsts.includes(scope.mst)&&!sharedAllowedMsts.includes(scope.mst))))return null;
 }else if(!cloudXmlStaging())return null;
 if(!window.AutoTaxCloudXml)throw Error('Chưa tải được bộ đồng bộ XML Cloud.');
 return window.AutoTaxCloudXml;
}
// No chooser: Cloud accounts read Cloud first, accounts without Cloud read the device store.
function prioritizesCloudXml(scope){
 if(!scope?.userId||!cloudXml(scope))return false;
 const status=window.AutoTaxCloudStatus?.peek(scope.mst);
 if(!status)window.AutoTaxCloudStatus?.request([scope.mst]);
 return status?.state==='active';
}
function initCloudXmlSource(){
 const field=$('cloudXmlSourceField');
 if(!field||!window.AutoTaxCloudXml||(!cloudXmlProduction()&&!cloudXmlStaging()))return;
 const refresh=()=>{
  const scope=localSearchScope(currentSearchMst());
  renderCloudRestoreStatus(scope);
  field.hidden=$('cloudXmlRestoreStatus')?.hidden!==false;
  if(cloudXml(scope)&&selectedMode==='mst')window.AutoTaxCloudStatus?.request([scope.mst]);
 };
 for(const event of ['autotax-web-user-ready','autotax-plan-status','autotax-lite-busy','autotax-cloud-status'])document.addEventListener(event,refresh);
 for(const input of [$('mstFree'),$('mst')].filter(Boolean))input.addEventListener('change',refresh);
 window.addEventListener('online',()=>warmCloudXml(true));
 refresh();
}
// CLOUD-WEB-BEFORE-R138 — saved invoices for the selected period.
// Saved rows first (0 Tax requests); then a quick Tax LIST scan (no XML/detail, no quota)
// adds invoices not saved yet as symbol + number only. Full detail stays on "Tra cứu".
let resultsOrigin={kind:'',key:''},savedPeriodSeq=0,savedPeriodTimer=0;
const savedPeriodKey=(scope,from,to,kinds)=>JSON.stringify([scope.userId,scope.mst,from,to,[...kinds].sort(),selectedMode]);
const vnStamp=ms=>new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(ms);
function scheduleSavedPeriod(reason){
 if(typeof setTimeout!=='function'||typeof clearTimeout!=='function')return;
 clearTimeout(savedPeriodTimer);
 const seq=++savedPeriodSeq;
 savedPeriodTimer=setTimeout(()=>{void showSavedPeriod(reason,seq).catch(error=>
  console.warn('Chưa mở được hóa đơn đã lưu theo kỳ:',error?.message))},220);
}
async function showSavedPeriod(reason='period',seq=++savedPeriodSeq){
 const cache=window.AutoTaxInvoiceCache;
 if(busy||!account?.id||!cache?.listSavedPeriod||!paidReady())return false;
 const scope=localSearchScope(currentSearchMst()),{mst,userId}=scope;
 const from=readVnDate('fromDate'),to=readVnDate('toDate'),kinds=selected('kind'),mode=selectedMode;
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst)||!from||!to||from>to||!kinds.length)return false;
 const key=savedPeriodKey(scope,from,to,kinds);
 // Never replace the table of a live search for the same scope and period.
 if(resultsOrigin.kind==='live'&&resultsOrigin.key===key)return false;
 if(reason==='cloud'&&!(resultsOrigin.kind==='saved'&&resultsOrigin.key===key))return false;
 let epoch=detailEpoch;const started=performance.now();
 const current=()=>seq===savedPeriodSeq&&!busy&&account?.id===userId&&currentSearchMst()===mst&&
  readVnDate('fromDate')===from&&readVnDate('toDate')===to&&selectedMode===mode&&
  savedPeriodKey(localSearchScope(mst),from,to,selected('kind'))===key&&detailEpoch===epoch;
 // Progressive: render what is read so far (lists, then XML-only rows in batches).
 let partialShown=false;
 const onPartial=({rows:part})=>{
  if(!current()||!part.length)return;
  if(!partialShown){partialShown=true;epoch=++detailEpoch;pendingDetails.clear();details.clear();taxScanNote=null;}
  rows=part.map(r=>({...r}));resultsOrigin={kind:'saved',key};
  if(window.WebResults?.finish)window.WebResults.finish(rows,[]);else renderResults(rows,[]);
  show('Hóa đơn đã lưu: đang đọc… '+rows.length+' hóa đơn kỳ '+vn(from)+' – '+vn(to)+'.',true);
 };
 const saved=await cache.listSavedPeriod(scope,{from,to,kinds,mode,onPartial});
 if(!current())return false;
 if(!saved){show('Bộ nhớ trên trình duyệt này không khả dụng. Bấm Tra cứu để lấy danh sách từ cổng Thuế.');return false;}
 ++detailEpoch;pendingDetails.clear();details.clear();taxScanNote=null;
 rows=saved.rows.map(r=>({...r}));
 searchedBothKinds=kinds.includes('purchase')&&kinds.includes('sold');
 resultsOrigin={kind:'saved',key};
 if(window.WebResults?.finish)window.WebResults.finish(rows,[]);else renderResults(rows,[]);
 const range=vn(from)+' – '+vn(to);
 const parts=[];
 if(!rows.length)parts.push('Hóa đơn đã lưu: chưa có hóa đơn nào cho kỳ '+range+' trên thiết bị này.');
 else parts.push('Hóa đơn đã lưu: '+rows.length+' hóa đơn kỳ '+range+'.');
 if(saved.xmlOnlyCount)parts.push(saved.xmlOnlyCount+' hóa đơn chỉ có XML đã lưu'+(saved.cloudCount?' ('+saved.cloudCount+' từ Cloud)':'')+'.');
 if(saved.verifiedAt)parts.push('Đã đối chiếu danh sách với cổng Thuế lúc '+vnStamp(saved.verifiedAt)+'.');
 else if(rows.length)parts.push('Đây là phần đã lưu, có thể chưa đủ cả kỳ.');
 parts.push('Bấm Tra cứu để lấy danh sách mới từ cổng Thuế.');
 show(parts.join(' '),true);
 window.AutoTaxSavedPeriodTiming={reason,ms:Math.round(performance.now()-started),rows:rows.length,taxRequests:0};
 const shownEpoch=detailEpoch,shownSeq=seq;
 const stillShown=()=>shownSeq===savedPeriodSeq&&!busy&&detailEpoch===shownEpoch&&account?.id===userId&&currentSearchMst()===mst&&
  readVnDate('fromDate')===from&&readVnDate('toDate')===to&&resultsOrigin.kind==='saved'&&resultsOrigin.key===key;
 void addCloudPlaceholders(scope,{from,to,kinds},stillShown)
  .catch(()=>{}).then(()=>addTaxPlaceholders(scope,{from,to,kinds},stillShown)).catch(()=>{});
 // The epoch change cancels an older restore run; start a fresh one for this scope.
 if(cloudRestoreRun&&reason!=='cloud')cloudRestoreRun=null;
 warmCloudXml();
 return true;
}
// Invoices that exist on Cloud for the period but are not on this device yet:
// list only symbol + number (no XML download), other cells stay "—".
const CLOUD_UNSYNCED='Dữ liệu cục bộ/đám mây chưa đồng bộ. Bấm tra cứu để tải lại';
async function addCloudPlaceholders(scope,{from,to,kinds},current){
 const cloud=cloudXml(scope),cache=window.AutoTaxInvoiceCache;
 if(!cloud?.catalog||!cache?.savedRowKey)return;
 if((await window.AutoTaxCloudStatus?.ensure?.(scope.mst))?.state!=='active'||!current())return;
 const have=new Set(rows.map(cache.savedRowKey)),added=[];let after=null;
 for(let page=0;page<20;page++){
  const result=await cloud.catalog(scope,{from,to,after},current,cloudSession);
  for(const entry of result.entries){
   const {issueDay,taxStatus,signedDay,...identity}=entry.row;
   if(!kinds.includes(identity.kind))continue;
   const key=cache.savedRowKey(identity);if(have.has(key))continue;
   have.add(key);added.push({...identity,cloudPlaceholder:true,nbten:CLOUD_UNSYNCED,nbmst:identity.nbmst,catalogDay:issueDay,
    ...(Number.isInteger(taxStatus)?{tthai:taxStatus}:{}),...(signedDay?{signedDay}:{})});
  }
  if(!result.more)break;after=result.next;
 }
 if(!added.length||!current())return;
 rows=[...rows,...added];
 if(window.WebResults?.finish)window.WebResults.finish(rows,[]);else renderResults(rows,[]);
 show('Hóa đơn đã lưu: '+rows.length+' hóa đơn, trong đó '+added.length+' hóa đơn có trên Cloud nhưng chưa đồng bộ về thiết bị (chỉ có ký hiệu, số). Bấm Tra cứu để tải lại.',true);
}
// Owner rule 28/11/2026: "Chọn" quickly scans the Tax portal list for the period (a few seconds,
// list pages only — no XML, no detail, no quota claim) and shows invoices that are not saved
// yet with only symbol + number. Details are fetched only by "Tra cứu".
const TAX_UNSYNCED='HĐ mới chưa đồng bộ từ TCT. Bấm Tra Cứu để tải lại';
const TAX_SCAN_MS=20000,taxScanSignInTried=new Set();
var taxScanNote=null,lastQuickScan=null;
const PLACEHOLDER_FIELDS=['kind','form','khmshdon','khhdon','shdon','nbmst','nmmst'];
const QUICK_LIST_FIELDS=['tdlap','nky','tgtcthue','tgtthue','tgtphi','tgtttbso','dvtte','tgia','tthai','ttxly','rates','goc'];
async function addTaxPlaceholders(scope,{from,to,kinds},current){
 const cache=window.AutoTaxInvoiceCache,mst=scope.mst;
 if(!current()||!cache?.savedRowKey||!window.HDDT?.search||isTracuuOnly())return;
 if(selectedMode==='mst'&&!profileAllowedMsts.includes(mst)&&!sharedAllowedMsts.includes(mst))return;
 const forms=selected('form');if(!forms.length)return;
 const sessionFor=async()=>{const info=await HDDT.getSessionInfo().catch(()=>null);
  return !!info?.ready&&String(info.mst||'').replace(/\D/g,'')===mst;};
 if(!await sessionFor()){
  // One silent sign-in attempt per MST per page (saved password + automatic CAPTCHA).
  const tryKey=scope.userId+'|'+mst;
  if(!current()||taxScanSignInTried.has(tryKey)||captchaMode==='manual'||captchaMode==='error')return;
  taxScanSignInTried.add(tryKey);
  try{await signIntoTax(mst)}catch{return}
  if(!current()||!await sessionFor())return;
 }
 if(!current())return;
 const deadline=Date.now()+TAX_SCAN_MS,started=performance.now();
 const result=await HDDT.search({tuNgay:vn(from),denNgay:vn(to),kinds,forms,
  shouldStop:()=>!current()||Date.now()>deadline}).catch(()=>null);
 if(!result?.rows||!current())return;
 if(!result.stopped&&result.listComplete===true&&!result.skipped?.length)
  lastQuickScan={key:savedPeriodKey(scope,from,to,kinds),forms:JSON.stringify([...forms].sort()),at:Date.now(),rows:result.rows};
 const have=new Set(rows.map(cache.savedRowKey)),added=[];
 for(const row of result.rows){
  const key=cache.savedRowKey(row);if(have.has(key))continue;have.add(key);
  // Owner 28/11: quick-scan row = symbol + number + seller name + warning.
  const item={taxPlaceholder:true,cloudPlaceholder:true,nbten:TAX_UNSYNCED,sellerName:String(row.nbten||'').trim()};
  for(const field of PLACEHOLDER_FIELDS)if(row[field]!==undefined)item[field]=row[field];
  // Owner 29/11: the quick list already carries date, status and amounts (no XML
  // needed) — show them. Anything that would need the XML stays "—".
  for(const field of QUICK_LIST_FIELDS)if(row[field]!==undefined&&row[field]!==null&&row[field]!=='')item[field]=row[field];
  added.push(item);
 }
 window.AutoTaxSavedPeriodTiming={...(window.AutoTaxSavedPeriodTiming||{}),taxScanMs:Math.round(performance.now()-started),
  taxListed:result.rows.length,taxNew:added.length,taxPartial:!!result.stopped||!result.listComplete};
 if(!current())return;
 taxScanNote={key:scope.userId+'|'+mst,count:added.length};renderCloudRestoreStatus(scope);
 if(!added.length)return;
 rows=[...rows,...added];
 if(window.WebResults?.finish)window.WebResults.finish(rows,[]);else renderResults(rows,[]);
 show('Hóa đơn đã lưu: '+(rows.length-added.length)+' hóa đơn. Cổng Thuế có thêm '+added.length+
  ' hóa đơn mới chưa đồng bộ (chỉ hiện ký hiệu, số). Bấm Tra cứu để tải chi tiết.'+
  (result.stopped||!result.listComplete?' Danh sách quét nhanh có thể chưa đủ.':''),true);
}
// Real Cloud XML entitlement per MST (read-only RPC). Unknown is never shown as "synced".
window.AutoTaxCloudStatus=window.AutoTaxCloudStatus||(()=>{
 const cache=new Map(),TTL=5*60000,ERROR_TTL=60000;let inflight=null,owner='',missingRpc=false;
 const fresh=entry=>entry&&Date.now()-entry.at<(entry.state==='unknown'?ERROR_TTL:TTL);
 const reset=()=>{if(owner!==(account?.id||'')){cache.clear();owner=account?.id||'';missingRpc=false;}};
 function peek(mst){reset();return cache.get(mst)||null;}
 async function viaSnapshot(msts){
  const out=[];
  for(const mst of msts){
   const {data,error}=await client.rpc('autotax_cloud_paid_snapshot_v1',{p_mst:mst});
   out.push(error?{mst,state:'unknown'}:data?.state==='never_enrolled'?{mst,state:'never_enrolled'}:
    data?.mst===mst&&Number.isSafeInteger(data.expiresAt)?{mst,state:'active',expiresAt:data.expiresAt}:{mst,state:'unavailable'});
  }
  return out;
 }
 async function request(msts){
  reset();
  const userId=account?.id;
  const wanted=[...new Set(msts)].filter(m=>/^(?:\d{10}|\d{12}|\d{13})$/.test(m)&&!fresh(cache.get(m))).slice(0,20);
  if(!userId||!client||!wanted.length)return inflight||undefined;
  if(inflight)return inflight;
  inflight=(async()=>{
   let list=null;
   if(!missingRpc){
    const {data,error}=await client.rpc('autotax_cloud_status_v1',{p_msts:wanted});
    if(error&&(error.code==='PGRST202'||/autotax_cloud_status_v1/.test(error.message||'')))missingRpc=true;
    else if(!error&&Array.isArray(data))list=data;
   }
   if(!list&&missingRpc)list=await viaSnapshot(wanted.slice(0,10));
   if(account?.id!==userId)return;
   const at=Date.now(),seen=new Set();
   for(const item of Array.isArray(list)?list:[]){
    if(!wanted.includes(item?.mst))continue;seen.add(item.mst);
    cache.set(item.mst,{state:String(item.state||'unknown'),expiresAt:Number.isSafeInteger(item.expiresAt)?item.expiresAt:null,deleteAt:Number.isSafeInteger(item.deleteAt)?item.deleteAt:null,at});
   }
   for(const mst of wanted)if(!seen.has(mst)&&!(missingRpc&&!list))cache.set(mst,{state:'unknown',expiresAt:null,at});
  })().catch(()=>{for(const mst of wanted)cache.set(mst,{state:'unknown',expiresAt:null,at:Date.now()});})
   .finally(()=>{inflight=null;document.dispatchEvent(new CustomEvent('autotax-cloud-status'));});
  return inflight;
 }
 async function ensure(mst){if(!peek(mst))await request([mst]);if(!peek(mst))await request([mst]);return peek(mst);}
 return Object.freeze({peek,request,ensure,clear:()=>cache.clear()});
})();
function renderCloudRestoreStatus(scope){
 const label=document.getElementById('cloudXmlRestoreStatus');
 if(!label)return;
 const eligible=scope.userId&&selectedMode==='mst'&&profileAllowedMsts.includes(scope.mst)&&!sharedAllowedMsts.includes(scope.mst);
 const cloudStatus=eligible&&cloudRestoreRun?.key===cloudRestoreKey(scope)?cloudRestoreRun.status:'';
 // Owner 28/11: also say how many new invoices the quick Tax scan found (symbol + number, no XML yet).
 const taxNote=taxScanNote&&taxScanNote.key===scope.userId+'|'+scope.mst&&taxScanNote.count&&resultsOrigin.kind==='saved'
  ?'Tìm thấy '+taxScanNote.count+' HĐ mới chưa đồng bộ từ TCT.':'';
 const message=[cloudStatus,taxNote].filter(Boolean).join(' ');
 if(label.textContent!==message)label.textContent=message;
 label.hidden=!message;
 const field=document.getElementById('cloudXmlSourceField');if(field)field.hidden=!message;
}
const cloudSession=async()=> (await client.auth.getSession()).data?.session;
function warmCloudXml(reconnected=false){
 const scope=localSearchScope(currentSearchMst()),{mst,userId}=scope,epoch=detailEpoch;
 const key=cloudRestoreKey(scope);
 if(!userId||selectedMode!=='mst'||!profileAllowedMsts.includes(mst)||sharedAllowedMsts.includes(mst)){
  cloudRestoreRun=null;
  renderCloudRestoreStatus(scope);
  return;
 }
 const cache=window.AutoTaxInvoiceCache;
 if(!window.AutoTaxCloudXml?.recover||!cache?.getCloudCursor)return;
 const cloud=cloudXml();
 if(!cloud||busy||document.hidden||window.navigator.onLine===false||cloudRestorePaused===key)return;
 const previous=cloudRestoreRun,now=Date.now();
 const earlyRetry=previous?.key===key&&now<previous.retryAt;
 if(previous?.key===key&&(previous.flight||
    (earlyRetry&&!(reconnected&&previous.retryOnReconnect))))return;
 const run={key,retryAt:now+45000,flight:null,status:'Đang kiểm tra XML Cloud…'};
 cloudRestoreRun=run;
 renderCloudRestoreStatus(scope);
 const current=()=>cloudRestoreRun===run&&account?.id===userId&&currentSearchMst()===mst&&
  detailEpoch===epoch&&!busy&&!document.hidden&&selectedMode==='mst'&&profileAllowedMsts.includes(mst)&&!sharedAllowedMsts.includes(mst);
 run.flight=cloud.recover(scope,current,cloudSession,cache,HDDT.invoiceFromXml).then(({restored,more})=>{
  if(!current()){run.status='';return;}
  if(!more)run.retryAt=Date.now()+5*60000;
  const confirmed=restored?'Đã xác nhận '+restored+' XML trên thiết bị.':'';
  if(restored)scheduleSavedPeriod('cloud');
  const pending=more?'Còn XML đang chờ khôi phục.':'';
  run.status=[confirmed,pending].filter(Boolean).join(' ')||'Không có XML mới cần khôi phục trên thiết bị này.';
 },error=>{
  if(!current()){run.status='';return;}
  const denied=error.xmlState==='cloud_denied';
  if(denied)run.retryAt=Date.now()+5*60000;
  run.retryOnReconnect=!earlyRetry&&error.retryOnReconnect===true;
  run.status=denied?'MST này chưa có quyền khôi phục XML Cloud.':'Chưa kiểm tra xong XML Cloud.';
 }).finally(()=>{
  run.flight=null;
  renderCloudRestoreStatus(localSearchScope(currentSearchMst()));
 });
}
const xmlRichness=d=>[Object.keys(d?.xmlFields||{}).length,(d?.lines||[]).length,(d?.fees||[]).length,d?.xml?.length||0];
const notPoorer=(fresh,old)=>{const a=xmlRichness(fresh),b=xmlRichness(old);for(let i=0;i<a.length;i++){if(a[i]!==b[i])return a[i]>b[i];}return true;};
async function refreshCloudOriginal(cloud,scope,row,stored,current){
 if(!cloud?.replace)return null;
 const fresh=await HDDT.fetchInvoice(row,()=>!current());
 if(!current()||!validOriginalXml(fresh)||!notPoorer(fresh,stored))return null;
 let ok=false;try{ok=await cloud.replace(scope,fresh.xml,current,cloudSession);}catch{ok=false;}
 if(!ok||!current())return null;
 // Read back the new Cloud revision so the device copy carries its version.
 const restored=await cloud.restore(scope,row,current,cloudSession,HDDT.invoiceFromXml).catch(()=>null);
 if(!current()||!restored)return null;
 await window.AutoTaxInvoiceCache?.put?.(scope,row,restored).catch?.(()=>false);
 return restored;
}
// Cloud keeps Tax status + signed day per invoice so another device can show them.
const pendingCloudMeta=new Map();
function queueCloudMeta(cloud,scope,row,detail,current){
 if(!cloud?.putMeta||!scope?.userId||!scope.mst)return;
 const status=Number(row?.tthai);
 const taxStatus=Number.isInteger(status)&&status>=0&&status<=99?status:undefined;
 const signedDay=invoiceCalendarDay(detail?.head?.seller?.time)||invoiceCalendarDay(detail?.head?.signatureTime)||undefined;
 if(taxStatus===undefined&&!signedDay)return;
 if(detail?.cloudMeta&&detail.cloudMeta.taxStatus===taxStatus&&(!signedDay||detail.cloudMeta.signedDay===signedDay))return;
 const key=scope.userId+'|'+scope.mst;
 let batch=pendingCloudMeta.get(key);
 if(!batch){
  batch={items:new Map(),timer:0};pendingCloudMeta.set(key,batch);
  batch.timer=setTimeout(()=>{
   pendingCloudMeta.delete(key);
   if(!current())return;
   void cloud.putMeta(scope,[...batch.items.values()],current,cloudSession).catch(()=>0);
  },1500);
 }
 batch.items.set(cloud.identity(scope,row),{row,taxStatus,signedDay});
}
async function uploadCloudXml(cloud,scope,detail,current){
 if(!cloud||!current()||!validOriginalXml(detail))return false;
 try{return await cloud.upload(scope,detail.xml,current,cloudSession)}catch{return false}
}
function cloudEnrollmentCheck(cloud,scope,current){
 let check;
 return ()=>cloudXmlProduction()&&cloud?.neverEnrolled?
  (check??=cloud.neverEnrolled(scope,current,cloudSession).catch(()=>false)):false;
}
function syncCloudXml(cloud,scope,row,epoch,current,checkEnrollment,trace=()=>{},{metadataOnly=false}={}){
 trace('cloud_identity');
 const key=JSON.stringify([scope.userId,scope.mst,epoch,cloud.identity(scope,row)]);
 let pending=pendingCloudXml.get(key);
 if(!pending){
  const taxToken=govtToken,mode=selectedMode;
  const taxCurrent=()=>current()&&!!taxToken&&govtToken===taxToken&&govtMst===scope.mst&&selectedMode===mode;
  pending=(async()=>{
   const cache=window.AutoTaxInvoiceCache;
   trace('cloud_lookup');
   const checkpoint=await cache?.getCloudCursor?.(scope);
   let restored=null,neverEnrolled=!checkpoint?.source&&await checkEnrollment();
   if(!current())return null;
   try{
    if(!neverEnrolled)restored=await cloud.restore(scope,row,current,cloudSession,HDDT.invoiceFromXml);
    trace(neverEnrolled?'cloud_not_enrolled':restored?'cloud_hit':'cloud_miss');
   }
   catch(error){
    if(!current())return null;
    trace('cloud_error',{status:error.status});
    if(error.xmlState==='cloud_never_enrolled'&&cloudXmlProduction()&&!checkpoint?.source){
     neverEnrolled=true;
     restored=null;
    }else{
     // QA13 retrieval is independent from a transient Cloud connection failure.
     // Never bypass Cloud denial/integrity/conflict, and never write a new Cloud/local
     // revision when the Cloud checkpoint could not be verified.
     // Device->Cloud->Tax order: the caller does the single Tax request and saves it.
     if(taxFirstXml())throw error;
     if(error.xmlState!=='cloud_unavailable'||(error.status&&error.status<500))throw error;
     const local=await cache?.lookupXml?.(scope,row,legacyXmlLookup);
     if(!current())return null;
     if(local?.state==='found'&&validOriginalXml(local.detail)){
      trace('local_hit');
      return {detail:local.detail,saved:true,fromLocalFallback:true};
     }
     if(local?.state!=='missing'||!taxCurrent())throw error;
     trace('local_miss');trace('tax_requested');
     const detail=await HDDT.fetchInvoice(row,()=>!taxCurrent(),undefined,{scope,metadataOnly,requireXml:true,onXmlTrace:trace});
     if(!taxCurrent())return null;
     if(!validOriginalXml(detail)||!window.AutoTaxManualXml?.matches(scope,row,detail.head))throw error;
     return {detail,saved:false,cloudUnsynced:true,readOnlyTaxFallback:true};
    }
   }
   if(!current())return null;
   let detail=restored,localOriginal=false;
   if(restored===null){
    const local=await cache?.lookupXml?.(scope,row,legacyXmlLookup);
    trace(local?.state==='found'?'local_hit':local?.state==='missing'?'local_miss':'local_blocked');
    const active=await cache?.getCloudCursor?.(scope);
    if(!current())return null;
    if(active?.source!==checkpoint?.source||active?.generation!==checkpoint?.generation)
     throw Object.assign(Error('Kho XML Cloud đã thay đổi. Vui lòng thử lại.'),{xmlState:'cloud_source_changed'});
    if(local?.state==='found'&&validOriginalXml(local.detail)){detail=local.detail;localOriginal=true;}
    else if(local?.state==='missing'){
     if(!taxCurrent())throw Error('Phiên cổng Thuế chưa sẵn sàng cho MST này.');
     trace('tax_requested');
     detail=await HDDT.fetchInvoice(row,()=>!taxCurrent(),undefined,{metadataOnly,onXmlTrace:trace});
     if(!taxCurrent())return null;
    }else if(local?.state==='ambiguous')throw Object.assign(Error('Có nhiều bản XML cục bộ dùng cùng số hóa đơn. Cần xác minh bản gốc.'),{xmlState:'local_ambiguous'});
    else throw Object.assign(Error('Chưa kiểm tra được XML trong bộ nhớ thiết bị. Vui lòng thử lại.'),{xmlState:'local_unavailable'});
   }
   if(!current())return null;
   let persisted=localOriginal?detail:null;
   if(!localOriginal){
    try{
     if(validOriginalXml(detail))persisted=await cache?.saveXml?.(scope,row,detail,checkpoint);
     else if(await cache?.put(scope,row,detail))persisted=detail;
    }catch(error){
     trace('local_unsaved');
     throw Object.assign(Error('Chưa lưu được XML cục bộ.'),{xmlState:error?.xmlState||'local_unavailable'});
    }
   }
   if(!current())return null;
   const cloudUnsynced=!neverEnrolled&&!restored&&(!persisted||persisted===detail)&&validOriginalXml(detail)&&!await uploadCloudXml(cloud,scope,detail,current);
   if(!neverEnrolled&&!cloudUnsynced&&validOriginalXml(detail))try{queueCloudMeta(cloud,scope,row,restored||detail,current)}catch{}
   return current()?{detail:persisted||detail,saved:!!persisted,cloudUnsynced}:null;
  })().finally(()=>pendingCloudXml.delete(key));
  pendingCloudXml.set(key,pending);
 }
 return pending;
}
async function catalogXmlMatches(cloud,scope,items,query,current){
 const matches=new Map();
 if(!cloud?.catalog||query?.mode!=='mst'||items.length<2||
    !profileAllowedMsts.includes(scope.mst)||sharedAllowedMsts.includes(scope.mst))return matches;
 const {from,to}=query,days=(Date.parse(to)-Date.parse(from))/86400000;
 if(!Number.isInteger(days)||days<0||days>=92)return matches;
 const active=()=>current()&&selectedMode==='mst'&&profileAllowedMsts.includes(scope.mst)&&!sharedAllowedMsts.includes(scope.mst);
 if(!active())return matches;
 const candidates=new Map();
 for(const row of items){
  if(Number(row.ttxly)===6)continue;
  const day=invoiceIssueDay(row);
  if(!day||day<from||day>to)continue;
  let key;
  try{key=cloud.identity(scope,row)}catch{continue}
  candidates.set(key,candidates.has(key)?null:{row,day});
 }
 if(candidates.size<2)return matches;
 const seen=new Set();
 let after=null;
 try{
  for(let pageNumber=0;pageNumber<2;pageNumber++){
   const page=await cloud.catalog(scope,{from,to,after},active,cloudSession);
   if(!active())break;
   for(const entry of page.entries){
    const key=cloud.identity(scope,entry.row),candidate=candidates.get(key);
    if(!candidate)continue;
    if(seen.has(key))matches.delete(candidate.row);
    else if(candidate.day===entry.row.issueDay)matches.set(candidate.row,entry);
    seen.add(key);
   }
   if(!page.more)return matches;
   after=page.next;
  }
 }catch{
  // The exact lookup still checks permission and presence before any Tax request.
 }
 matches.clear();
 return matches;
}
async function primeInvoiceXml(items,scope,{force=false,query=null}={}){
 const epoch=detailEpoch,cache=window.AutoTaxInvoiceCache,cloud=cloudXml(),fallback=taxFirstXml();
 const cloudFirst=!!cloud&&prioritizesCloudXml(scope);
 const token=govtToken,mode=selectedMode;
 const current=()=>!stopped&&epoch===detailEpoch&&account?.id===scope.userId&&normalizedMst(currentSearchMst())===scope.mst&&
  govtMst===scope.mst&&govtToken===token&&selectedMode===mode;
 const cloudAccount=!!cloud;
 const checkEnrollment=cloudEnrollmentCheck(cloud,scope,current);
 const matches=!force&&cloudFirst&&cache?.getXml&&await catalogXmlMatches(cloud,scope,items,query,current);
 const manual=window.AutoTaxManualXml,diagnostics=[];
 xmlDiagnosticRun={scope:{...scope},epoch,mode,diagnostics};
 const summary={cached:0,saved:0,failed:0,taxFailed:0,blocked:0,unsaved:0,notApplicable:0,cloudUnsynced:0};let next=0,done=0;
 const summarize=(row,d)=>{const day=invoiceCalendarDay(d?.head?.nlap);if(day)row.issueDay=day;const signed=invoiceCalendarDay(d?.head?.seller?.time)||invoiceCalendarDay(d?.head?.signatureTime);if(signed)row.signedDay=signed;
  if(validOriginalXml(d)||d?.diagnostics?.xml==='not_applicable'){delete row.xmlMissing;delete row.xmlFailure;}
  if(details.get(idOf(row))===d&&validOriginalXml(d))return;
  // Keep the date and XML status in RAM; the full payload is read from IndexedDB on demand.
  details.set(idOf(row),{cachedOnly:true,xmlCached:validOriginalXml(d),head:{nlap:d?.head?.nlap||'',signatureTime:d?.head?.seller?.time||d?.head?.signatureTime||''},diagnostics:d?.diagnostics||{},...(d?.error?{error:d.error}:{})});};
 const worker=async()=>{while(current()){
  const i=next++;if(i>=items.length)return;const row=items[i];
  const record=manual?.diagnostic(row,i+1),trace=record?.trace||(()=>{});
  let outcome='unknown';
  const fail=(state,d)=>{
   const kind=manual?.markFailure(row,state,record?.attempted()===true)||'unknown';
   outcome=kind;summary.failed++;
   if(kind==='tax_missing'||kind==='tax_error')summary.taxFailed++;else summary.blocked++;
   summarize(row,d);
  };
  try{
   if(Number(row.ttxly)===6){outcome='not_applicable';summary.notApplicable++;summarize(row,{diagnostics:{xml:'not_applicable'}});continue;}
   const match=matches&&matches.get(row);
   const cached=force||(!fallback&&cloudFirst&&!match)?null:await cache?.getXml?.(scope,row,cloud||cloudAccount?legacyXmlLookup:undefined);
   if(!current())return;
   // A listed digest can only confirm a previously verified local original. The
   // catalog cannot confirm a miss or stand in for downloading a new revision.
   const useLocal=fallback||!cloudFirst||(match&&profileAllowedMsts.includes(scope.mst)&&!sharedAllowedMsts.includes(scope.mst)&&
    cached?.diagnostics?.cloudSha256===match.sha256&&String(cached.head?.shdon??'').trim()===match.row.shdon);
   if(validOriginalXml(cached)&&useLocal){trace('local_hit');outcome='cached';summary.cached++;summarize(row,cached);continue;}
   let synced=null;
   if(cloud){
    try{synced=await syncCloudXml(cloud,scope,row,epoch,current,checkEnrollment,trace,{metadataOnly:true});}
    catch(error){if(!fallback||!current())throw error;trace('cloud_fallback_tax',{state:error?.xmlState||''});synced=null;}
    if(!current())return;
   }
   // "Đồng bộ": also re-download from Tax and replace the Cloud original when the
   // new XML carries at least as much data as the stored one.
   if(force&&cloud&&synced&&!synced.fromLocalFallback&&synced.detail?.diagnostics?.xml==='cloud_restored'&&govtToken&&govtMst===scope.mst){
    const replaced=await refreshCloudOriginal(cloud,scope,row,synced.detail,current);
    if(!current())return;
    if(replaced)synced={...synced,detail:replaced,saved:true};
   }
   if(!synced)trace('tax_requested');
   const fresh=synced?synced.detail:await HDDT.fetchInvoice(row,()=>!current(),undefined,{
    scope,metadataOnly:true,requireXml:true,cachePolicy:force?'network-only':'local-first',onXmlTrace:trace});
   if(!current())return;
   if(synced?.fromLocalFallback){
    if(force)throw Object.assign(Error('Chưa kết nối được Cloud để đồng bộ lại XML.'),{xmlState:'cloud_unavailable'});
    outcome='cached';summary.cached++;summarize(row,fresh);continue;
   }
   if(!validOriginalXml(fresh)){const state=fresh?.diagnostics?.xml||'not_received';fail(state,{...fresh,error:'Chưa lấy được XML gốc hợp lệ.',diagnostics:{...fresh?.diagnostics,xml:state}});continue;}
   let saved=synced?.saved||false;
   if(!synced)try{saved=await cache?.put(scope,row,fresh);}catch{saved=false;}
   if(!current())return;
   if(saved){outcome='saved';trace('local_saved');summary.saved++;summarize(row,fresh);}
   else{outcome='unsaved';trace('local_unsaved');summary.unsaved++;delete row.xmlMissing;delete row.xmlFailure;details.set(idOf(row),fresh);const day=invoiceCalendarDay(fresh?.head?.nlap);if(day)row.issueDay=day;}
   if(synced?.cloudUnsynced)summary.cloudUnsynced++;
  }catch(error){if(current()){const state=error.xmlState||(Number.isInteger(error.status)?'HTTP_'+error.status:'xml_transport_or_parse_error');fail(state,{error:error.message||String(error),diagnostics:{xml:state}});if(error.status===429)throw error;}}
  finally{done++;if(current()){if(record&&diagnostics.length<500)diagnostics.push(record.finish(outcome));if(done%5===0||done===items.length)progress('XML '+done+'/'+items.length+' · đã có '+summary.cached+' · tải mới '+summary.saved+' · lỗi tải XML '+summary.taxFailed+' · lỗi quyền/kho '+summary.blocked+' · chưa lưu '+summary.unsaved);}}
 }};
 // Same sequential invoice processing order as QA13: one complete XML job at a time.
 await worker();
 if(current())document.dispatchEvent(new CustomEvent('autotax-invoice-detail-changed'));
 return summary;
}
function needsOriginalEnrichment(d){
 return validOriginalXml(d)&&!d.lines?.length&&(!d.diagnostics?.detail||d.diagnostics.detail==='not_requested');
}
async function loadDetails(scopeRows=rows,{quiet=false,retryIncomplete=false,includeErrors=false,cacheOnly=false,requireXml=false}={}){
 const epoch=detailEpoch;
 const scope=localSearchScope(currentSearchMst()||govtMst),cloud=cloudXml();
 const fallback=taxFirstXml(),cloudFirst=!fallback&&!!cloud&&prioritizesCloudXml(scope);
 const token=govtToken,mode=selectedMode;
 const current=()=>!stopped&&epoch===detailEpoch&&account?.id===scope.userId&&normalizedMst(currentSearchMst()||govtMst)===scope.mst&&govtToken===token&&selectedMode===mode;
 const checkEnrollment=cloudEnrollmentCheck(cloud,scope,current);
 if(!scopeRows.length)throw Error('Chưa có hóa đơn để xuất.');
 if(cacheOnly){
  const result=new Map();
  for(const row of scopeRows){
   if(!current())break;
   const memory=details.get(idOf(row));
   const d=memory&&!memory.cachedOnly&&!memory.error?memory:await window.AutoTaxInvoiceCache?.get(scope,row,cloud?legacyXmlLookup:undefined);
   if(d&&!d.error&&!d.cachedOnly&&(!requireXml||validOriginalXml(d))&&current())result.set(row.key,d);
  }
  return result;
 }
 const queue=scopeRows.filter(r=>{
  if(requireXml&&Number(r.ttxly)===6)return false;
  const d=details.get(idOf(r));
  return (requireXml&&!validOriginalXml(d))||(!requireXml&&needsOriginalEnrichment(d))||!d||d.cachedOnly||d.error||(retryIncomplete&&!validOriginalXml(d)&&Number(r.tgtcthue||0)>0&&!d.lines?.length);
 });
 let next=0,completed=0;
 const worker=async()=>{
  for(;;){
   if(!current())return;
   const index=next++;
   if(index>=queue.length)return;
   const row=queue[index],id=idOf(row),pendingKey=JSON.stringify([scope.userId,scope.mst,epoch,id,requireXml]);
   try{
    if(!pendingDetails.has(pendingKey)){
     const cache=window.AutoTaxInvoiceCache;
     const request=(async()=>{
      const canUseCloud=cloud&&Number(row.ttxly)!==6;
      // Read the common verified original first; full-detail consumers may
      // enrich it separately, without replacing the durable original.
      const enrich=async(d,allow=true)=>{
       if(!current()||!d)return null;
       if(requireXml||!allow||!needsOriginalEnrichment(d)||!token||govtMst!==scope.mst)return d;
       const enriched=await HDDT.fetchInvoice(row,()=>!current(),undefined,{localXml:d,localScope:scope});
       if(!current())return null;
       if(!validOriginalXml(enriched)||!window.AutoTaxManualXml?.equalBytes(d.xml,enriched.xml))
        throw Error('Chi tiết bổ sung không giữ nguyên XML gốc.');
       return enriched;
      };
      const readCloud=async()=>{
       let result;
       try{result=await syncCloudXml(cloud,scope,row,epoch,current,checkEnrollment,undefined,{metadataOnly:true});}
       catch(error){
        // Cloud problems never block reading: go to Tax when a session exists.
        if(!fallback||!current()||!taxReadyFor(scope))throw error;
        const fresh=await HDDT.fetchInvoice(row,()=>!current(),undefined,{scope,metadataOnly:requireXml,requireXml,cachePolicy:'local-first'});
        if(!current())return null;
        try{await cache?.put(scope,row,fresh);}catch{}
        return current()?fresh:null;
       }
       return enrich(result?.detail,!result?.fromLocalFallback&&!result?.readOnlyTaxFallback);
      };
      if(canUseCloud&&cloudFirst)return readCloud();
      const cached=canUseCloud?await cache?.getXml?.(scope,row,legacyXmlLookup):await cache?.get(scope,row);
      if(!current())return null;
      if(cached&&(validOriginalXml(cached)||(!requireXml&&!canUseCloud&&!(retryIncomplete&&Number(row.tgtcthue||0)>0&&!cached.lines?.length))))return enrich(cached);
      if(canUseCloud)return readCloud();
      const fresh=await HDDT.fetchInvoice(row,()=>!current(),undefined,{scope,metadataOnly:requireXml,requireXml,
        cachePolicy:retryIncomplete?'network-only':'local-first'});
      if(!current())return null;
      if(!isTracuuOnly())try{await cache?.put(scope,row,fresh);}catch{}
      return current()?fresh:null;
     })().then(
      result=>{if(current()&&result){
       const previous=details.get(id);
       // A late XML-only consumer must not replace a richer view of the same bytes.
       if(!(requireXml&&validOriginalXml(previous)&&previous.lines?.length&&!result.lines?.length&&
          window.AutoTaxManualXml?.equalBytes(previous.xml,result.xml)))details.set(id,result);
      }return result},
      error=>{if(current())details.set(id,{error:error.message,errorStatus:Number(error.status)||null,
       diagnostics:{xml:error.xmlState||'unknown',detail:error.status?'HTTP_'+Number(error.status):'transport_error'}});return null}
     ).finally(()=>{if(pendingDetails.get(pendingKey)===request)pendingDetails.delete(pendingKey)});
     pendingDetails.set(pendingKey,request);
    }
    await pendingDetails.get(pendingKey);
   }catch(error){if(current())details.set(id,{error:error.message,errorStatus:Number(error.status)||null,
       diagnostics:{xml:error.xmlState||'unknown',detail:error.status?'HTTP_'+Number(error.status):'transport_error'}})}
   completed++;
   if(!quiet&&epoch===detailEpoch)progress('Đã đọc '+completed+'/'+queue.length+' chi tiết hóa đơn (tuần tự)');
  }
 };
 // Wait for each invoice detail and its cache write before advancing.
 await worker();
 if(!current())return new Map();
 if(queue.length)document.dispatchEvent(new CustomEvent('autotax-invoice-detail-changed'));
 const good=new Map();
 for(const row of scopeRows){
  const result=details.get(idOf(row));
  if(result&&!result.cachedOnly&&(!result.error||includeErrors)&&(!requireXml||validOriginalXml(result)))good.set(row.key,result);
 }
 return good;
}

// Only the matched original byte array is eligible for XML export. Archive
// siblings can be metadata or another invoice, and manual uploads have no files map.
function originalXmlFiles(targetRows,detailMap){
 const files=[];
 for(const row of targetRows){
  const det=detailMap.get(row.key);
  if(!validOriginalXml(det))continue;
  const seller=String(det?.head?.nbmst||row.nbmst||'KhongMST').replace(/\D/g,'')||'KhongMST';
  files.push({name:safe(seller+'_'+(row.khhdon||'KhongKyHieu')+'_'+(row.shdon||'KhongSo'))+'.xml',data:det.xml});
 }
 return files;
}
async function saveFile(filename,data,mime){
  if(isTracuuOnly())throw Error('Gói TRACUU 0Đ không có quyền tải tệp.');
 if(!paidReady())throw Error('Chưa xác minh được quyền tải tệp.');
 if(window.AutoTaxZipExport?.isCapturing())return window.AutoTaxZipExport.capture(filename,data,mime);
 return AutoTaxDownloadFolder.save(filename,data,mime);
}
function download(filename,data,mime){
 if(!requirePaid())return Promise.reject(Error('Chưa có quyền tải tệp.'));
 // Legacy single-file buttons also use the folder if already selected.
 if(AutoTaxDownloadFolder?.label){
  const result=saveFile(filename,data,mime);
  result.catch(error=>show('Không lưu được '+filename+': '+error.message));
  return result;
 }
 const b=new Blob([data],{type:mime});
 const u=URL.createObjectURL(b),a=document.createElement('a');
 a.href=u;a.download=filename;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(u),30000);
 return Promise.resolve();
}
async function exportFileCore(kind,excelOptions=null){
  if(isTracuuOnly())throw Error('Gói TRACUU 0Đ không có quyền xuất tệp.');
 if(!paidReady())throw Error('Chưa xác minh được quyền xuất tệp.');
 let targetRows=kind==='excel'&&excelOptions?(excelOptions.full||excelOptions.expenseOnly?(window.WebResults?.allRows?.()||rows):(window.WebResults?.excelRows?.()||rows)):(window.WebResults?.exportRows?.()||rows);
 if(kind==='excel'&&excelOptions?.expenseOnly)targetRows=targetRows.filter(row=>window.AutoTaxInvoiceLedger?.isExpense(row));
 if(!targetRows.length)throw Error('Không có hóa đơn trong phạm vi xuất. Kiểm tra các ô đã tick, bộ lọc hoặc phân loại chi phí.');
 stopped=false;
 let exportCompleted=false;
 const label={excel:'Excel',xml:'XML',html:'HTML',pdf:'PDF'}[kind]||kind;
 progress('Bắt đầu tải '+targetRows.length+' hóa đơn · '+label+'…');
 try{
  const stamp=(readVnDate('fromDate')||'').replace(/-/g,'')+'_'+(readVnDate('toDate')||'').replace(/-/g,'')+
   (kind==='excel'&&excelOptions?.full?'_tat_ca':kind==='excel'&&excelOptions?.expenseOnly?'_chi_phi':(window.WebResults?.exportSuffix?.()||''));
  const fileBase='AutoTax_'+safe(govtMst)+'_'+stamp;
  let detailMap=new Map();
  if(kind==='xml'||(kind==='excel'&&(!excelOptions||excelOptions.details||excelOptions.hdkd||excelOptions.reduction||excelOptions.lists)))detailMap=await loadDetails(targetRows,{retryIncomplete:kind==='excel',includeErrors:kind==='excel',requireXml:kind==='xml'});
  if(kind==='excel'){
   const incomplete=targetRows.filter(r=>!detailMap.has(r.key)||detailMap.get(r.key)?.error||
    (Number(r.tgtcthue||0)>0&&!detailMap.get(r.key)?.lines?.length));
   if(incomplete.length)progress('CẢNH BÁO: '+incomplete.length+
    ' hóa đơn chưa đủ dòng hàng; Excel ghi từng số hóa đơn thiếu để đối chiếu.');
   const book=Report.buildSheets(targetRows,detailMap,{
    withLines:excelOptions?excelOptions.details:true,withPdf:true,
    sheets:excelOptions?{reduction:excelOptions.reduction,hdkd:excelOptions.hdkd,list:excelOptions.lists,risk:excelOptions.risk,seller:excelOptions.seller,adjust:excelOptions.adjust,gtgt:false}:{reduction:true,hdkd:true,risk:true,seller:true,adjust:true,gtgt:false}
   });
   if(!book.length)throw Error('Không có sheet phù hợp với lựa chọn. Hãy chọn thêm loại bảng kê.');
   window.Report.projectDetailColumns?.(book,window.AutoTaxInvoiceLedger?.savedExcelColumns(),{full:!!excelOptions?.full});
   await saveFile('Bang_ke_chi_tiet_'+safe(govtMst)+'_'+stamp+'.xlsx',await window.AutoTaxFastWorkbook.build(book),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
   show('Đã tạo Excel '+book.length+' sheet.'+
    (incomplete.length?' CẢNH BÁO: '+incomplete.length+' hóa đơn thiếu chi tiết, xem sheet Chi tiết chưa đầy đủ.':'')+
    (book.notes?.length?' Ghi chú: '+book.notes.join('; '):''),incomplete.length===0);
  }else if(kind==='xml'){
   const z=originalXmlFiles(targetRows,detailMap);
   if(!z.length)throw Error('Không tìm thấy XML gốc từ cổng Thuế trong danh sách hóa đơn. Không xuất dữ liệu giả.');
   for(const file of z)await saveFile('xml/'+file.name,file.data,'application/xml');
   show('Đã lưu '+z.length+' file XML gốc riêng lẻ vào xml/.',true);
  }else if(kind==='html'){
   const detail=await loadDetails(targetRows);
   let n=0;
   for(const row of targetRows){
    const inv=detail.get(row.key);
    if(!inv?.files)continue;
    const issue=Report.dateVN(inv?.head?.seller?.time||inv?.head?.signatureTime||inv?.head?.nlap||row.tdlap).split('/').join('');
    const seller=String(inv?.head?.nbmst||row.nbmst||'KhongMST').replace(/[^0-9]/g,'')||'KhongMST';
    const prefix=safe(seller+'_'+(row.khhdon||'KhongKyHieu')+'_'+(row.shdon||'KhongSo'));
    for(const [name,data] of Object.entries(inv.files)){
     if(/\.(?:xml|pdf)$/i.test(name))continue;
     await saveFile('html/'+prefix+'/'+name,data,'text/html');n++;
    }
   }
   if(!n)throw Error('Cổng Thuế chưa cung cấp HTML để xuất.');
   show('Đã lưu '+n+' file HTML/tài nguyên vào html/.',true);
  }else if(kind==='pdf'){
   if(!window.WebPdfExport)throw Error('Bộ xử lý PDF chưa tải xong; vui lòng làm mới trang.');
   const mode='original';
   const result=await window.WebPdfExport.create(targetRows,mode);
   show('PDF gốc nhà phát hành: '+result.originals+
    '; PDF dựng AutoTax: '+result.rendered+
    '; số nhà phát hành có byte PDF gốc trong lượt này: '+(result.issuerProviderCount||0)+
    '. '+(result.errors.length?result.errors.length+
    ' hóa đơn chưa lấy/dựng được PDF; xem báo cáo trong ZIP.':
    'Đã tải PDF cho các hóa đơn đã chọn.')+
    ' Ưu tiên PDF nhà phát hành, nếu không có thì dựng PDF AutoTax; không sử dụng PDF nguồn CQT.',
    result.errors.length===0&&result.count>0);
   if(!result.count)progress('Không có PDF hợp lệ: '+(result.errors[0]||'Không đủ dữ liệu hóa đơn để dựng PDF.')+
    ' Đã tạo báo cáo lỗi trong ZIP.');
  }else{throw Error('Định dạng tải không được hỗ trợ.');}
  exportCompleted=true;
  progress('Đã hoàn tất tải '+label+' · '+targetRows.length+' hóa đơn.');
 }catch(e){progress('Lỗi xuất '+label+': '+e.message);show('Không xuất được tệp: '+e.message);throw e}
 finally{/* Download Console chỉ hoàn tất sau khi ZIP thực sự được lưu. */}
}
function excelPreset(mode,choice={hdkd:true,reduction:false,details:true,lists:false}){
 const full=mode==='full';
 return {hdkd:full||!!choice.hdkd,reduction:full||!!choice.reduction,details:full||!!choice.details,lists:full||!!choice.lists,risk:full,seller:full,adjust:full,full,expenseOnly:mode==='expense'};
}
function selectedExcelSheets(){
 return {hdkd:$('atExcelHdkd')?.checked??true,reduction:$('atExcelReduction')?.checked??false,details:$('atExcelDetails')?.checked??true,lists:$('atExcelLists')?.checked??false};
}
async function exportFile(kind,excelMode='detail'){
 const excelOptions=kind==='excel'&&window.AutoTaxInvoiceLedger?excelPreset(excelMode,selectedExcelSheets()):null;
  if(!requirePaid())return;
 if(excelOptions&&!['hdkd','reduction','details','lists'].some(k=>excelOptions[k]))return show('Vui lòng chọn ít nhất một nhóm sheet Excel.');
 // Original-source mode is best-effort: verified source bytes are preferred,
 // while unavailable originals are explicitly marked as reconstructed PDFs.
 // CAPTCHA and issuer authentication are completed on the issuer's own site.
 if(busy)return;
 try{await window.AutoTaxHeavy?.ensureExport(kind)}
 catch(error){return show('Không tải được bộ xuất file: '+(error.message||error))}
 if(!window.AutoTaxZipExport)return show('Bộ ZIP chưa tải xong; hãy làm mới trang.');
 busyState(true);show('');
 let success=false;
 try{
  if(kind==='all'){
   const warnings=[];
   await window.AutoTaxZipExport.batch(async()=>{
    for(const type of ['excel','xml','html','pdf']){
     const point=window.AutoTaxZipExport.mark();
     try{await exportFileCore(type)}
     catch(error){window.AutoTaxZipExport.rollback(point);warnings.push(type+': '+error.message)}
    }
   },'all');
   if(warnings.length)show('ZIP đã tạo, định dạng không đủ dữ liệu: '+warnings.join('; '),true);
  }else{
   await window.AutoTaxZipExport.batch(()=>exportFileCore(kind,excelOptions),kind);
  }
  success=true;
  progress('Hoàn tất quét, xuất và ghi tệp trên thiết bị.');
 }catch(error){
  progress('Lỗi xuất tệp: '+(error.message||error));
  show('Không xuất được dữ liệu: '+(error.message||error));
 }finally{
  busyState(false,true,success);
 }
}
// Single-row tasks reuse the authorized search result and current GDT session.
function rowTaskGuard(row){
 if(isTracuuOnly())throw Error('Gói TRACUU không có quyền tải tệp.');
 if(!paidReady())throw Error('Chưa xác minh được quyền đồng bộ hoặc tải tệp.');
 if(busy)throw Error('Đang xử lý hóa đơn khác.');
 const mst=normalizedMst(currentSearchMst()||govtMst);
 if(!account?.id||!mst||!rows.some(r=>idOf(r)===idOf(row)))throw Error('Hóa đơn không thuộc phiên tra cứu hiện tại.');
 const epoch=detailEpoch,user=account.id;
 return ()=>!stopped&&epoch===detailEpoch&&account?.id===user&&normalizedMst(currentSearchMst()||govtMst)===mst;
}
// Explicit repair of an existing, authorized invoice. No Tax XML request or
// PDF fallback; the chosen bytes are the only payload saved/uploaded.
async function importManualXml(row,file,signedDay){
 rowTaskGuard(row);
 const manual=window.AutoTaxManualXml,cache=window.AutoTaxInvoiceCache;
 if(!manual||!cache?.saveManualXml)throw Error('Bộ tải XML chưa sẵn sàng.');
 const target=rows.find(r=>r===row);
 if(!target||!manual.missing(target,details.get(idOf(target))))throw Error('Hóa đơn không còn thiếu XML hoặc chưa được xác nhận tra cứu.');
 if(!file||!Number.isSafeInteger(file.size)||file.size<=0||file.size>manual.MAX_ZIP)throw Error('Chỉ nhận XML/ZIP tối đa 32 MB.');
 const scope=localSearchScope(currentSearchMst()||govtMst),expectedMode=selectedMode;
 const expectedSigned=invoiceSignedDay(target);
 if(String(signedDay||'')!==String(expectedSigned||''))throw Error('Ngày ký đã thay đổi. Hãy mở lại hộp tải XML.');
 stopped=false;
 const epoch=++detailEpoch;
 const current=()=>!stopped&&paidReady()&&epoch===detailEpoch&&account?.id===scope.userId&&normalizedMst(currentSearchMst()||govtMst)===scope.mst&&selectedMode===expectedMode&&rows.includes(target);
 const check=()=>{if(!current())throw Error('Phiên tra cứu đã thay đổi.');};
 busyState(true);let success=false;
 try{
  const bytes=new Uint8Array(await file.arrayBuffer());check();
  const detail=await manual.select(bytes,file.name,scope,target,{signedDay:expectedSigned,current});check();
  await ensurePermission(scope.mst);check();
  const allowed=await claimRows([target],scope.mst);check();
  if(!allowed.includes(target))throw Error('Hóa đơn chưa được cấp quyền sử dụng.');
  const saved=await cache.saveManualXml(scope,target,detail,current);check();
  if(!validOriginalXml(saved)||!manual.equalBytes(saved.xml,detail.xml))throw Error('Không lưu được XML vào bộ nhớ cục bộ hoặc đã có bản khác.');
  delete target.xmlMissing;delete target.xmlFailure;details.set(idOf(target),saved);
  const issued=invoiceCalendarDay(saved.head?.nlap),signed=invoiceCalendarDay(saved.head?.seller?.time)||invoiceCalendarDay(saved.head?.signatureTime);
  if(issued)target.issueDay=issued;if(signed)target.signedDay=signed;
  document.dispatchEvent(new CustomEvent('autotax-invoice-detail-changed'));
  const localMessage='Đã lưu XML hóa đơn '+target.khhdon+' '+target.shdon+' trên thiết bị.';
  let message=localMessage;
  let cloud=null;
  try{cloud=cloudXml(scope);}catch{message=localMessage+' Chưa tải được bộ đồng bộ Cloud.';}
  if(cloud){
   const status=await window.AutoTaxCloudStatus?.ensure(scope.mst).catch(()=>null);check();
   if(status?.state==='active'){
    const uploaded=await uploadCloudXml(cloud,scope,saved,current);check();
    if(uploaded){message=localMessage+' Đã đồng bộ Cloud.';try{queueCloudMeta(cloud,scope,target,saved,current)}catch{}}
    else message=localMessage+' Chưa xác nhận đồng bộ Cloud; hãy đồng bộ lại khi có kết nối.';
   }else if(!status||status.state==='unknown')message=localMessage+' Chưa xác minh được quyền Cloud.';
  }
  success=true;show(message,true);return message;
 }finally{busyState(false,true,success);}
}
async function resyncInvoices(items){
 if(!Array.isArray(items)||!items.length)throw Error('Chưa có hóa đơn để đồng bộ.');
 for(const row of items)rowTaskGuard(row);
 const range=invoiceRange(items,invoiceIssueDay);
 if(!range)throw Error('Có hóa đơn chưa xác định được ngày phát hành. Không thể đồng bộ sai khoảng ngày.');
 const mst=normalizedMst(currentSearchMst()||govtMst),scope=localSearchScope(mst);
 const targets=rows.filter(row=>{const day=invoiceIssueDay(row);return day&&day>=range.from&&day<=range.to});
 if(!targets.length)throw Error('Không có hóa đơn trong khoảng ngày đồng bộ.');
 const sameScope=()=>!stopped&&account?.id===scope.userId&&normalizedMst(currentSearchMst())===mst;
 stopped=false;busyState(true);let success=false;
 try{
  if(govtMst!==mst||!govtToken)await signIntoTax(mst);
  if(!sameScope())throw Error('Phiên đồng bộ đã thay đổi.');
  await ensurePermission(mst);
  const info=await HDDT.getSessionInfo();
  if(!sameScope()||!info?.ready||normalizedMst(info.mst)!==mst)throw Error('Phiên cổng Thuế hết hạn hoặc MST không khớp.');
  progress('Đồng bộ XML cục bộ · '+vn(range.from)+' – '+vn(range.to)+' · '+targets.length+' hóa đơn');
  const summary=await primeInvoiceXml(targets,scope,{force:true});
  if(!sameScope())throw Error('Đã dừng đồng bộ.');
  success=!summary.failed&&!summary.unsaved&&!summary.cloudUnsynced;
  show('Đồng bộ XML: '+summary.saved+' đã lưu · '+summary.taxFailed+' lỗi tải XML · '+summary.blocked+' lỗi quyền/kho · '+summary.unsaved+' chưa lưu.'+
   (summary.cloudUnsynced?' '+summary.cloudUnsynced+' chưa đồng bộ Cloud.':''),success);
 }finally{busyState(false,true,success)}
}
async function resyncInvoice(row){return resyncInvoices([row]);}
async function exportInvoicePair(row){return exportInvoicePairs([row])}
async function exportInvoicePairs(items){
 if(!Array.isArray(items)||!items.length)throw Error('Chưa có hóa đơn để tải.');
 const unique=[...new Map(items.map(row=>[idOf(row),row])).values()];
 for(const row of unique)rowTaskGuard(row);
 const current=rowTaskGuard(unique[0]);stopped=false;busyState(true);let success=false;
 try{
  await window.AutoTaxHeavy.ensureExport('pdf');
  const output=[];const used=new Set();
  for(const row of unique){
  if(!current())throw Error('Phiên tra cứu đã thay đổi.');
  const d=await window.WebInvoiceApp.fetchDetail(row);
  if(!(d?.xml instanceof Uint8Array)||!d.xml.length)throw Error('Chưa có XML gốc hợp lệ, hãy đồng bộ lại.');
  if(!current())throw Error('Phiên tra cứu đã thay đổi.');
  const p=await window.WebPdfExport.one(row);
  if(!current())throw Error('Phiên tra cứu đã thay đổi.');
  const seller=String(d.head?.nbmst||row.nbmst||'').replace(/\D/g,''),series=String(d.head?.khhdon||row.khhdon||'').replace(/[^0-9A-Za-z]/g,''),number=String(d.head?.shdon??row.shdon??'').replace(/\D/g,'');
  if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller)||!series||!number)throw Error('Thiếu ký hiệu, số hóa đơn hoặc MST người bán.');
  const name=series+number+'_'+seller;
  const zip=window.Zip.writeZip([{name:p.name.split('/').pop(),data:p.data},{name:name+'.xml',data:d.xml}]);
  let zipName=name+'.zip',i=2;while(used.has(zipName)){zipName=name+'_'+i+'.zip';i++;}used.add(zipName);
  output.push({name:zipName,data:zip});
  }
  if(!current())throw Error('Phiên tra cứu đã thay đổi.');
  const filename=output.length===1?output[0].name:'PDF_XML_'+safe(currentSearchMst()||govtMst)+'.zip';
  await saveFile(filename,output.length===1?output[0].data:window.Zip.writeZip(output),'application/zip');success=true;show('Đã tải PDF+XML: '+output.length+' hóa đơn.',true);
 }finally{busyState(false,true,success)}
}
// Shared in-page adapter: export and stock tools use the exact same invoice rows
// and fetchInvoice() implementation as the extension.
window.WebInvoiceApp={
 getRows:()=>rows,
 getXmlDiagnostics:()=>{const r=activeXmlDiagnosticRun();return r?JSON.parse(JSON.stringify(r.diagnostics)):[];},
 getMst:()=>govtMst||currentSearchMst(),
 getCloudScope:()=>{
  const scope=localSearchScope(currentSearchMst()||govtMst);
  return cloudXmlProduction()&&!cloudXml(scope)?null:scope;
 },
 getCloudPurchaseScope:()=>{
  const scope=localSearchScope(currentSearchMst());
  return scope.userId&&selectedMode==='mst'&&profileAllowedMsts.includes(scope.mst)&&!sharedAllowedMsts.includes(scope.mst)?scope:null;
 },
 getPeriod:()=>({from:readVnDate('fromDate'),to:readVnDate('toDate')}),
 getIssueDay:invoiceIssueDay,getSignedDay:invoiceSignedDay,
 getAccount:()=>account,
 getOwnMstShareCapacity:ownerId=>ownerId&&ownerId===shareEntryOwner?shareOwnMstCapacity:null,
 getClient:()=>client,
 peekDetail:row=>row?details.get(idOf(row)):null,
 refreshAccount,
 searchedBothKinds:()=>searchedBothKinds,
 busy:()=>busy,
 busyState,progress,show,download,saveFile,loadDetails,resyncInvoice,resyncInvoices,exportInvoicePair,exportInvoicePairs,importManualXml,
 startTask:()=>{stopped=false;busyState(true);show('')},
 async fetchDetail(row){
  if(!row)throw Error('Không tìm thấy hóa đơn.');
  const started=timingNow();
  const scope=localSearchScope(currentSearchMst()||govtMst),epoch=detailEpoch;
  const token=govtToken,mode=selectedMode;
  const cloud=cloudXml();
  const cachedDetail=await window.AutoTaxInvoiceCache?.get?.(scope,row,cloud?legacyXmlLookup:undefined);
  if(epoch!==detailEpoch||account?.id!==scope.userId||normalizedMst(currentSearchMst()||govtMst)!==scope.mst||govtToken!==token||selectedMode!==mode)
   throw Error('Phiên đọc chi tiết đã thay đổi.');
  if(cachedDetail&&!cachedDetail.error&&(!cloud||
    (validOriginalXml(cachedDetail)&&!prioritizesCloudXml(scope))||Number(row.ttxly)===6)){
   const memory=details.get(idOf(row));
   if(needsOriginalEnrichment(cachedDetail)&&validOriginalXml(memory)&&!needsOriginalEnrichment(memory)&&
      window.AutoTaxManualXml?.equalBytes(cachedDetail.xml,memory.xml))return memory;
   details.set(idOf(row),cachedDetail);
   if(!needsOriginalEnrichment(cachedDetail))return cachedDetail;
  }
  const existing=details.get(idOf(row));
  if(existing?.error)details.delete(idOf(row));
  try{
   const m=await loadDetails([row]);
   const out=m.get(row.key);
   if(!out)throw Error('Chưa lưu chi tiết/XML đầy đủ cho hóa đơn này trên thiết bị. Danh sách tóm tắt không đủ để dựng PDF. '+(details.get(idOf(row))?.error||'Cổng Thuế chưa trả chi tiết hóa đơn.'));
   return out;
  }finally{
   timingState.details.push({elapsedMs:Math.round(timingNow()-started),
    fromMemory:!!existing&&!existing.error,recordedAt:new Date().toISOString()});
   if(timingState.details.length>30)timingState.details.shift();
  }
 }
};
function syncUsageMode(){
 const box=$('modeSection'),select=$('usageMode');
 if(!box||!select)return;
 box.hidden=!account?.id||modeOptions.length===0;
 for(const option of select.options){option.hidden=!modeOptions.includes(option.value);option.disabled=option.hidden;}
 select.value=selectedMode;
 select.disabled=modePending||modeOptions.length<2;
}
async function changeUsageMode(){
 const select=$('usageMode'),next=select?.value,userId=account?.id;
 if(!userId||modePending||busy||!modeOptions.includes(next)||next===selectedMode){syncUsageMode();return;}
 modePending=true;syncUsageMode();
 try{
  const {error}=await client.rpc('autotax_set_usage_mode_v118',{p_mode:next});
  if(error)throw error;
  if(account?.id!==userId)return;
  await refreshAccount({force:true});
  for(const id of ['atAccountFrame','atInboxFrame']){
   const frame=$(id);
   if(frame?.getAttribute('src')!=='about:blank')frame?.contentWindow?.postMessage({type:'autotax:usage-mode-changed'},location.origin);
  }
 }catch(error){show('Không đổi được chế độ sử dụng: '+error.message,true)}
 finally{modePending=false;syncUsageMode()}
}
function init(){
 $('usageMode')?.addEventListener('change',changeUsageMode);
 initCloudXmlSource();
 // Both HDDT/MTT are permanently enabled; selection UI removed.
 const today=new Date();configureVnDates();setVnDate('toDate',dateOnly(today));
 setVnDate('fromDate',dateOnly(new Date(today.getFullYear(),today.getMonth(),1)));
 $('searchForm').addEventListener('submit',search);
 for(const id of ['fromDate','toDate'])$(id)?.addEventListener('change',()=>scheduleSavedPeriod('period'));
 for(const el of document.querySelectorAll('input[name="kind"]'))el.addEventListener('change',()=>scheduleSavedPeriod('kind'));
 // MST change restores the same account's latest IndexedDB listing without a new GDT scan.
 let mstChangeSeq=0;
 for(const input of [$('mstFree'),$('mst')].filter(Boolean)){
  input.addEventListener('change',async()=>{
   if(busy||!account?.id)return;
   const wanted=currentSearchMst(),userId=account.id,epoch=detailEpoch,seq=++mstChangeSeq;
   warmCloudXml();
   if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(wanted))return;
   // Keep the period the user selected; show what is saved for it (0 Tax requests).
   const shown=paidReady()?await showSavedPeriod('mst'):await restoreLatestLocalResults(true);
   if(seq!==mstChangeSeq||currentSearchMst()!==wanted||account?.id!==userId||busy)return;
   if(!shown&&!paidReady()&&detailEpoch===epoch){
    rows=[];details.clear();resultsOrigin={kind:'',key:''};
    window.WebResults?.resetForSearch?.();
    show('MST '+wanted+' chưa có danh sách hóa đơn lưu cục bộ. Có thể tra cứu khi có phiên Thuế.',false);
   }
  });
 }
 $('clearLocalInvoiceHistory')?.addEventListener('click',async()=>{
  if(busy)return show('Đang quét hoặc tải hóa đơn. Hãy hoàn tất trước khi xóa dữ liệu cục bộ.');
  const mst=currentSearchMst();
  if(!account?.id||!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst))
   return show('Đăng nhập và chọn MST hợp lệ trước khi xóa lịch sử.');
  if(!confirm('Xóa toàn bộ lịch sử và XML hóa đơn đã lưu cục bộ cho MST '+mst+' trên thiết bị này?\nThao tác không thể hoàn tác. Quyền sử dụng và lượt trên Supabase vẫn giữ nguyên.'))return;
  xmlDiagnosticRun=null;refreshXmlDiagnosticControl();
  const button=$('clearLocalInvoiceHistory');button.disabled=true;
  const userId=account.id;
  const cloudFlight=cloudRestoreRun?.flight;
  cloudRestoreRun=null;cloudRestorePaused=cloudRestoreKey({userId,mst});
  renderCloudRestoreStatus({userId,mst});
  try{
   await cloudFlight;
   const count=await window.AutoTaxInvoiceCache?.clearForAccount(userId,mst);
   if(account?.id!==userId||currentSearchMst()!==mst)return;
   details.clear();pendingDetails.clear();rows=[];window.WebResults?.resetForSearch?.();
   show('Đã xóa lịch sử hóa đơn, XML cục bộ và '+(count||0)+' bản dữ liệu đệm cho MST '+mst+'.',true);
  }catch(error){show('Không xóa được bộ nhớ đệm: '+(error.message||error))}
  finally{button.disabled=false}
 });
 // Bring MST profiles and mode from Supabase whenever this tab becomes active.
 // Both Web and Add-on use the same account records; never sync tax passwords.
 let profileRefreshBusy=false,lastProfileRefreshAt=0;
 const profileRefreshInterval=window.AutoTaxRuntime?.kind==='pwa'?120000:45000;
 const refreshVisibleProfiles=async()=>{
  if(busy||document.hidden||profileRefreshBusy||
     (!mstGrantReturnPending&&Date.now()-lastProfileRefreshAt<profileRefreshInterval))return;
  // Only an explicit grant action bypasses the normal tab-focus throttle.
  mstGrantReturnPending=false;
  profileRefreshBusy=true;lastProfileRefreshAt=Date.now();
  try{await refreshAccount()}finally{profileRefreshBusy=false}
 };
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)void refreshVisibleProfiles()
 });
 window.addEventListener('focus',()=>void refreshVisibleProfiles());
 window.addEventListener('online',()=>{if(!busy&&!document.hidden)void refreshAccount()});
 setInterval(()=>{if(account?.id&&!document.hidden)void refreshVisibleProfiles()},profileRefreshInterval);
 $('changeOutputFolderWeb').addEventListener('click',async()=>{
  try{show('Đã chọn thư mục '+await AutoTaxDownloadFolder.change(),true)}
  catch(error){if(error.name!=='AbortError')show(error.message)}
 });
 $('searchBtn').addEventListener('click',()=>{
  if(busy){stopped=true;progress('Đã yêu cầu dừng tra cứu…');return}
  $('searchBtn').closest('form').requestSubmit();
 });
 $('exportXmlDiagnostic')?.addEventListener('click',async()=>{
  try{if(!await window.AutoTaxManualXml?.exportDiagnostics())show('Chưa có nhật ký XML của phiên tra cứu hiện tại.');}
  catch(error){show('Không xuất được nhật ký XML.');}
  finally{refreshXmlDiagnosticControl();}
 });
 for(const event of ['autotax-web-user-ready','autotax-plan-status','autotax-invoice-detail-changed'])document.addEventListener(event,refreshXmlDiagnosticControl);
 for(const id of ['mst','mstFree','usageMode','fromDate','toDate'])$(id)?.addEventListener('change',refreshXmlDiagnosticControl);
 $('stopBtn').addEventListener('click',()=>{if(!busy){$('progress').hidden=true;return}stopped=true;progress('Đang dừng sau yêu cầu hiện tại…')});
 $('reloadCaptcha').addEventListener('click',getCaptcha);
 $('retryConnectionBtn').addEventListener('click',async()=>{
  // Keep the same configured region; do not rotate gateways on errors.
  gatewayRegion=GATEWAY_REGIONS[0];
  $('captchaStatus').textContent='Đang thử lại kết nối máy chủ…';
  const ok=await getCaptcha();
  if(ok)show('Đã lấy CAPTCHA thành công. Nhấn Tra cứu để tiếp tục.',true);
 });
 $('mstFree').addEventListener('input',()=>{
  if(govtToken&&currentSearchMst()!==govtMst)clearGov();
 });
 $('mstLimitClose').addEventListener('click',()=>$('mstLimitDialog').close());
 $('invoiceQuotaClose').addEventListener('click',()=>$('invoiceQuotaDialog').close());
 $('mstPasswordReminderClose').addEventListener('click',()=>$('mstPasswordReminder').close());
 $('mst').addEventListener('change',()=>{
  const x=currentSearchMst();
  if(govtToken&&x!==govtMst)clearGov();
  // GdtVault handles the selection event and encrypted credential autofill.
 });
 document.addEventListener('autotax-share-msts-changed',event=>{
  const revoked=event.detail?.msts||[];
  if(govtMst&&revoked.includes(govtMst)){
   clearGov();
   show('Trưởng nhóm đã thu hồi hồ sơ MST. Phiên cổng Thuế liên quan đã được đóng.');
  }
 });

 $('closeGdtLoginError').addEventListener('click',()=>$('gdtLoginErrorDialog').close());
 for(const [id,kind] of [['exportAllZip','all'],['exportExcel','excel'],['exportXml','xml'],['exportHtml','html'],['exportPdf','pdf']])
  $(id).addEventListener('click',()=>exportFile(kind));
 $('exportExcelExpense')?.addEventListener('click',()=>exportFile('excel','expense'));
 $('exportExcelFull')?.addEventListener('click',()=>exportFile('excel','full'));
 window.addEventListener('pagehide',()=>{xmlDiagnosticRun=null;refreshXmlDiagnosticControl();govtToken='';govtMst='';$('gdtPassword').value='';window.GdtVault?.lock()});
 refreshAccount();
}
// A TRACUU activation from the same-origin embedded account panel
// must recheck full/Lite rights before the user can continue.
window.addEventListener('message',event=>{
 if(event.origin!==location.origin||event.data?.type!=='autotax-tracuu-activated')return;
 void refreshAccount();
});

window.AutoTaxRefreshWebAccount=refreshAccount;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
