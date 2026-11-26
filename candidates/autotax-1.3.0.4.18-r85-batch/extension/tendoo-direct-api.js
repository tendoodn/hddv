/* AutoTax Tendoo verified processing draft API (V1.2.4.17_alpha2).
 * Grounded in the first-party Tendoo browser flow recorded 2026-11-09:
 * pre-up -> signed S3 PUT -> files/confirm -> import -> get-detail-upload
 * -> preview -> calculate-prices -> precheck -> commit (explicit per-invoice click).
 * API upload/commit is headless and independent of Tendoo page loading.
 * First-party Tendoo login must still be observed at least once. The short-lived
 * bearer is cached in trusted chrome.storage.session (memory, not persistent),
 * never in local storage, files, or Supabase.
 */
(() => {
  'use strict';
  // Production: restore the proven first-party Tendoo import engine.
  // Every new mutating entrypoint below MUST validate the current server-side
  // TENDOO365 entitlement for the exact authenticated AutoTax user and MST.
  // This local interlock is not authorization and never substitutes the RPC.
  function requireServerMutation(){
    if(typeof globalThis.AutoTaxTendooFeatureGate?.requirePermission!=='function')
      throw Error('Không thể xác minh gói TENDOO365; hãy đăng nhập AutoTax lại.');
  }
  const API='https://apiv3.tendoo.vn';
  const AUTH_ORIGIN='https://seller-v3.tendoo.vn';
  const PATHS=Object.freeze({
    preup:'/upload/api/v1/mass-upload/pre-up',
    confirm:'/media/v2/files/confirm',
    upload:'/upload/api/v1/mass-upload/import',
    status:'/upload/api/v1/mass-upload/get-detail-upload',
    preview:'/warehouse/v2/import/preview',
    calculate:'/warehouse/v2/import/calculate-prices',
    precheck:'/warehouse/v2/import/precheck',
    commit:'/warehouse/v2/import/commit',
    identity:'/user/v2/auth/info',
    store:'/business/v3/stores',
    orderDetail:'/warehouse/v2/purchase-orders/import-detail',
    cancelOrderDetail:'/warehouse/v2/purchase-orders/detail',
    contacts:'/business/v2/contacts',
    fundSources:'/transaction/v2/fund-sources',
    aiNativePricing:'/pricing/api/v2/calculate-purchase-order',
    aiNativePrecheck:'/warehouse/v2/purchase-orders/inbound/precheck',
    aiNativeInbound:'/warehouse/v2/purchase-orders/inbound'
  });
  const MAX_BYTES=5*1024*1024;
  const MAX_RUNTIME=3*60*1000;
  const inProgress=new Set();
  const inProgressInvoice=new Set();
  const RECEIPTS='autotax_demo_tendoo_draft_state_v10';
  const UPLOAD_UNCERTAIN=new Set(['UPLOAD_PENDING','UPLOAD_PROCESSING','UPLOAD_UNCONFIRMED']);
  const CANCEL_UNCERTAIN=new Set(['CANCEL_PENDING','CANCEL_UNCONFIRMED']);
  const UNCERTAIN=new Set(['COMMIT_PENDING','COMMIT_UNCONFIRMED',...UPLOAD_UNCERTAIN,...CANCEL_UNCERTAIN]);
  let receiptWrites=Promise.resolve(),timingWrites=Promise.resolve();
  // One worker owns receipt writes. Serialize read/modify/write across invoices
  // and cancellation checks so one completed invoice cannot erase another.
  function updateReceipt(key,change){
    const op=receiptWrites.then(async()=>{
      const all=(await chrome.storage.local.get(RECEIPTS))[RECEIPTS]||{};
      const next=change(all[key]);
      if(next===undefined)return;
      if(next===null)delete all[key];else all[key]=next;
      await chrome.storage.local.set({[RECEIPTS]:all});
    });
    receiptWrites=op.catch(()=>{});
    return op;
  }
  function assertReceiptRetryable(receipt){
    if(CANCEL_UNCERTAIN.has(receipt?.state))
      throw Error('Đã gửi hủy phiếu hoặc kết quả hủy chưa xác minh. Chỉ kiểm tra trạng thái phiếu cũ; không nhập hoặc gửi hủy lại.');
    if(receipt?.state==='DRAFT_SAVED')
      throw Error('Đã lưu nháp trên Tendoo. Cả Lưu Nháp và Nhập Hàng đều khóa đến khi xác minh hủy đúng phiếu cũ.');
    if(receipt?.state==='IMPORT_COMPLETED')
      throw Error('Đã Nhập Kho. Chỉ có thể nhập lại sau khi Tendoo xác nhận phiếu cũ đã hủy.');
    if(UPLOAD_UNCERTAIN.has(receipt?.state))
      throw Error('Tendoo có tác vụ upload trước chưa xác minh ('+receipt.state+'). Đã khóa gửi lại để tránh nhập trùng; hãy kiểm tra tác vụ Excel trên Tendoo.');
    if(UNCERTAIN.has(receipt?.state))
      throw Error('Kết quả commit trước chưa được xác minh. Đã khóa nhập lại; kiểm tra Sổ nhập hàng Tendoo để tránh tạo trùng phiếu.');
  }
  async function saveTimings(trace,outcome){
    const record={startedAt:trace.startedAt,durationMs:Date.now()-trace.startedAt,
      outcome,calls:trace.calls,processing:trace.processing||null};
    const op=timingWrites.then(async()=>{
      const key='autotax_tendoo_timings_v12425';
      const old=(await chrome.storage.session.get(key))[key];
      await chrome.storage.session.set({[key]:[...(Array.isArray(old)?old:[]),record].slice(-10)});
    });
    timingWrites=op.catch(()=>{});
    return op;
  }
  const watchTabs=new Map();
  const AUTH_TTL=15*60*1000;
  const AUTH_SESSION_KEY='autotax_tendoo_auth_session_v12417';
  let authorization=null; // also cached in trusted ephemeral chrome.storage.session
  let authContextVersion=0;
  // Exact enum values grounded in the FIRST-PARTY successful draft request
  // (#150, ok tendoo 2026-11-09): processing/un_paid/create_po/in.
  // No need to inspect or persist other sites' request bodies to learn them.
  const VERIFIED_DRAFT=Object.freeze({order_status:'processing',
    payment_status:'un_paid',option:'create_po',purchase_order_type:'in',
    is_debit:false});


  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const tokenOK=v=>/^[0-9a-f-]{36}$/i.test(String(v||''));
  function redactError(err) {
    // Never reflect Authorization headers, presigned S3 URLs or raw responses.
    const msg=String(err?.message||'Lỗi Tendoo API');
    return msg.slice(0,300).replace(/Bearer\s+\S+/ig,'Bearer [đã ẩn]')
      .replace(/https?:\/\/\S+(?:X-Amz-Signature|token|access_token)\S*/ig,'[URL xác thực đã ẩn]');
  }
  function progressStage(message,summary){
    const t=String(message||'').toLowerCase();
    if(['DRAFT_SAVED','IMPORT_COMPLETED'].includes(summary?.state))return 'done';
    if(/gửi yêu cầu|lưu nháp|commit/.test(t))return 'save';
    if(/precheck|đang cập nhật tồn kho|đã khớp nhà cung cấp|các dòng hợp lệ/.test(t))return 'precheck';
    if(/tính giá|giá\/thuế|tổng tiền|bảng tính/.test(t))return 'price';
    if(/nhà cung cấp|người bán/.test(t))return 'supplier';
    if(/kết quả hóa đơn|xem trước|dòng hàng/.test(t))return 'preview';
    if(/upload|xlsx|excel|xử lý file/.test(t))return 'upload';
    return 'prepare';
  }
  async function progress(tabId,invoiceKey,text,error=false,summary=null){
    const stage=progressStage(text,summary);
    try { await chrome.runtime.sendMessage({
      type: 'autotax-tendoo-direct-progress', tabId,invoiceKey,stage,
      text:String(text||'').slice(0,320),error:!!error,
      ...(summary?{summary}:{})
    }) } catch {};
    const watcher=watchTabs.get(invoiceKey);
    if(Number.isInteger(watcher)){
      const update={type:'autotax-tendoo-watch-progress',invoiceKey,stage,
        text:String(text||'').slice(0,320),error:!!error,...(summary?{summary}:{})};
      // The visual overlay is a best-effort subscriber. Never stall S3 upload,
      // status polling, or commit while a Tendoo tab is loading/unresponsive.
      void chrome.storage.session.set({['autotax_demo_tendoo_watch_progress_'+watcher]:update}).catch(()=>{});
      void chrome.tabs.sendMessage(watcher,update).catch(()=>{});
    }
  }
  // Show Tendoo's error codes/field names, not raw responses, sensitive values or tokens.
  const safeDiagnostic = value => String(value ?? '').slice(0,180)
    .replace(/Bearer\s+\S+/ig,'Bearer [ẩn]')
    .replace(/(?:eyJ[A-Za-z0-9_\-]+\.){2}[A-Za-z0-9_\-]+/g,'[JWT ẩn]')
    .replace(/https?:\/\/\S+/ig,'[URL ẩn]')
    .replace(/X-Amz-(?:Signature|Credential)=[^\s&]+/ig,'[Chữ ký ẩn]');
  function serverErrorDetail(parsed){
    if(!parsed||typeof parsed!=='object')return '';
    const items=[];
    const add=(v)=>{if(typeof v==='string'||typeof v==='number'){
      const text=safeDiagnostic(v);if(text&&!items.includes(text))items.push(text);
    }};
    add(parsed.code);add(parsed.error_code);add(parsed.error?.code);
    const list=Array.isArray(parsed.errors)?parsed.errors:
      Array.isArray(parsed.data?.errors)?parsed.data.errors:[];
    for(const err of list.slice(0,4)){
      if(typeof err==='string')add(err);
      else if(err&&typeof err==='object'){
        add(err.field||err.path||err.param);add(err.code);add(err.message||err.msg);
      }
    }
    add(parsed.message);add(parsed.msg);add(parsed.error?.message);
    return items.join(' · ').slice(0,245);
  }
  async function getJson(bearer,method,path,body=null,trace=null){
    const cancelPreviewAllowed=method==='GET'&&
      /^\/warehouse\/v2\/purchase-orders\/[0-9a-f-]{36}\/cancel-payment-preview$/i.test(path);
    // Paid and unpaid modes are source-backed by first-party recordings.
    // The paid mutation is still guarded by original-voucher equality checks.
    const unpaidCancelAllowed=method==='PATCH'&&
      /^\/warehouse\/v2\/purchase-orders\/[0-9a-f-]{36}\/cancel$/i.test(path);
    if(!Object.values(PATHS).some(p=>path===p||path.startsWith(p+'?'))&&
       !(path.startsWith(PATHS.store+'/')&&tokenOK(path.slice(PATHS.store.length+1)))&&
       !(method==='PUT'&&path.startsWith(PATHS.aiNativeInbound+'/')&&
         tokenOK(path.slice(PATHS.aiNativeInbound.length+1)))&&
       !cancelPreviewAllowed&&!unpaidCancelAllowed)
      throw Error('API Tendoo ngoài danh sách cho phép.');
    const opts={method,credentials:'omit',cache:'no-store',redirect:'error',
      headers:{'Accept':'application/json','Authorization':bearer,'app-platform':'web'},
      signal:AbortSignal.timeout(28000)};
    if(body!==null){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body)}
    const started=Date.now();let status=0,ok=false;
    try{
      const res=await fetch(API+path,opts);status=res.status;
      if(res.status===401||res.status===403){
        authorization=null;
        void chrome.storage.session.remove(AUTH_SESSION_KEY).catch(()=>{});
        throw Error('Tendoo từ chối xác thực (HTTP '+res.status+'). Hãy đăng nhập lại Tendoo.');
      }
      let out=null;
      try{out=await res.json()}catch{}
      if(!res.ok||out?.success===false){
        const detail=serverErrorDetail(out);
        const reason='Tendoo API '+path.split('?')[0]+' HTTP '+res.status+
          (detail?' — '+detail:' — chưa có nội dung lỗi từ máy chủ.');
        const e=new Error(reason);e.httpStatus=res.status;
        e.rejected=[400,422].includes(res.status)&&out?.success===false&&!out?.data?.purchase_order?.id;
        throw e;
      }
      if(!out||typeof out!=='object')throw Error('Tendoo API trả dữ liệu không phải JSON.');
      ok=true;return out;
    }finally{
      // Paths only: no IDs, query strings, phone numbers, bodies or tokens.
      if(trace)trace.calls.push({method,path:path.startsWith(PATHS.store+'/')?
        PATHS.store+'/:id':path.split('?')[0],ms:Date.now()-started,status,ok});
    }
  }
  // Verified against the user's 11/11 first-party completed-import recording:
  // GET /transaction/v2/fund-sources?business_id=...&page=1&page_size=75&sort=sort_order
  // The active default source has fund_category="cash" and its own UUID.
  // Never assume an empty or global payment_method_id for other stores.
  const cashSourceCache=new Map();
  async function activeCashSource(bearer,businessId,trace=null){
    if(!tokenOK(businessId))throw Error('Thiếu mã cửa hàng Tendoo để xác định nguồn tiền mặt.');
    const cached=cashSourceCache.get(businessId);
    if(cached&&Date.now()-cached.at<60000)return cached.value;
    const params=new URLSearchParams({business_id:businessId,page:'1',
      page_size:'75',sort:'sort_order'});
    const response=await getJson(bearer,'GET',PATHS.fundSources+'?'+params,null,trace);
    if(!Array.isArray(response.data))throw Error('Tendoo không trả danh sách nguồn tiền hợp lệ.');
    if(Number(response.meta?.total_pages||1)>1)
      throw Error('Danh sách nguồn tiền có nhiều trang; không tự chọn tiền mặt khi chưa đủ dữ liệu.');
    const cash=response.data.filter(item=>item?.is_active===true&&
      item.fund_category==='cash'&&item.business_id===businessId&&
      tokenOK(item.id));
    const defaults=cash.filter(item=>item.is_default===true);
    const found=defaults.length===1?defaults[0]:cash.length===1?cash[0]:null;
    if(!found)throw Error('Không xác định duy nhất nguồn Tiền mặt đang hoạt động cho cửa hàng Tendoo.');
    const value={id:String(found.id),name:String(found.source_name||'Tiền mặt')};
    if(value.name.trim().toLocaleLowerCase('vi')!=='tiền mặt')
      throw Error('Nguồn thu mặc định không có tên Tiền mặt; hãy kiểm tra thiết lập Tendoo.');
    cashSourceCache.set(businessId,{at:Date.now(),value});
    if(cashSourceCache.size>12)cashSourceCache.clear();
    return value;
  }
  // From user-authorized Tendoo cancel recording #441/#443 (2026-11-12):
  // cancel_original_payment -> payment_cancelled, non_refund, refund_amount=0,
  // no refund_payments; the original payment remains referenced on the order.
  // This proves Tendoo's ORDER-level payment-cancel acknowledgment; it is NOT
  // an independent transaction ledger GET / proof of a voided voucher.
  function originalCashPaymentAcknowledged(order){
    return String(order?.payment_status||'').toLowerCase()==='payment_cancelled'&&
      String(order?.refund_state||'').toLowerCase()==='non_refund'&&
      Number(order?.refund_amount)===0&&
      Array.isArray(order?.refund_payments)&&order.refund_payments.length===0&&
      Array.isArray(order?.payments)&&order.payments.length===1&&
      tokenOK(order.payments[0]?.transaction_id);
  }
  function verifiedCashOriginalCandidate(detail,preview){
    if(!detail||!preview||String(detail.payment_status||'').toLowerCase()!=='paid'||
       preview.show_payment_handling!==true||preview.has_payment_in_other_month===true||
       !Array.isArray(preview.payments)||preview.payments.length!==1||
       !['paid','payment_received'].includes(String(detail.payment_status||'').toLowerCase()))return null;
    const payment=preview.payments[0];
    if(!tokenOK(payment?.transaction_id)||!tokenOK(payment?.payment_source_id)||
       String(payment.payment_source_name||'').trim().toLocaleLowerCase('vi')!=='tiền mặt')return null;
    const amount=Number(payment.amount),total=Number(detail.total_amount);
    if(!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(total)||total!==amount)return null;
    // Bind the preview voucher to the same payment on the order detail.
    // Rechecked using a fresh detail GET immediately before the paid PATCH.
    if(!Array.isArray(detail.payments)||detail.payments.length!==1)return null;
    const original=detail.payments[0];
    if(String(original?.transaction_id||'')!==String(payment.transaction_id)||
       String(original?.payment_method_id||original?.payment_source_id||'')!==String(payment.payment_source_id)||
       Number(original?.amount)!==amount)return null;
    if(detail.is_debit===true||
       (detail.purchase_order_type&&detail.purchase_order_type!=='in')||
       Number(detail.refund_amount||0)!==0||
       (Array.isArray(detail.refund_payments)&&detail.refund_payments.length>0))return null;
    return {amount,sourceId:String(payment.payment_source_id),transactionId:String(payment.transaction_id)};
  }
  function requireData(value,label){
    if(!value||typeof value!=='object'||Array.isArray(value))
      throw Error(label+' không trả dữ liệu hợp lệ.');
    return value;
  }
  async function readBinding(token){
    const key='autotax_demo_tendoo_headless_'+token;
    const binding=(await chrome.storage.session.get(key))[key];
    if(!binding||!tokenOK(binding.token)||binding.token!==token||
       Date.now()-Number(binding.createdAt)>15*60*1000)return null;
    const uid=String((await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id||'');
    if(!uid||uid!==binding.userId)return null;
    return binding;
  }
  async function requireFreshAuth(){
    if(!authorization||Date.now()-authorization.observedAt>AUTH_TTL){
      const saved=(await chrome.storage.session.get(AUTH_SESSION_KEY))[AUTH_SESSION_KEY];
      authorization=saved&&typeof saved.bearer==='string'&&
        /^Bearer\s+[^\s]{20,}$/i.test(saved.bearer)&&
        Date.now()-Number(saved.observedAt)<AUTH_TTL?saved:null;
    }
    if(!authorization)throw Error('Chưa có phiên API Tendoo hợp lệ. Hãy đăng nhập Tendoo một lần để AutoTax nhận quyền API; sau đó không cần mở trang Tendoo khi nhập hàng.');
    return authorization.bearer;
  }
  // Re-read first-party account+active-store identity and the actual store-info phone.
  // Never trust a stale cached browser request alone for stock mutations.
  async function liveIdentity(expectedAuth='',trace=null){
    const bearer=await requireFreshAuth();
    if(expectedAuth&&bearer!==expectedAuth)
      throw Error('Phiên Tendoo vừa thay đổi trong khi xử lý. Không nhập/hủy phiếu.');
    const stamp=authorization?.observedAt||0;
    if(Date.now()-stamp>5*60*1000)
      throw Error('Chưa thấy hoạt động xác thực Tendoo gần đây. Mở trang Cài đặt cửa hàng Tendoo để xác minh phiên.');
    const activeBusinessId=String(authorization?.businessId||'');
    const contextVersion=authContextVersion;
    const response=await getJson(bearer,'GET',PATHS.identity,null,trace);
    if(authorization?.bearer!==bearer)
      throw Error('Phiên Tendoo đổi tài khoản giữa lúc xác minh. Không thực hiện lệnh.');
    const identity=globalThis.AutoTaxTendooIdentity.extract(response);
    // The visible Số điện thoại* input is backed by store_phone. Compare with
    // the store-details API, not with mobile_number (login phone can differ).
    const store=(await getJson(bearer,'GET',PATHS.store+'/'+identity.storeId,null,trace)).data;
    if(!store||String(store.id||'')!==identity.storeId||
       globalThis.AutoTaxTendooIdentity.phone(store.store_phone)!==identity.storePhone)
      throw Error('Số điện thoại* hoặc cửa hàng Tendoo thay đổi giữa hai lần xác minh. Đã chặn thao tác.');
    if(authorization?.bearer!==bearer||String(authorization?.businessId||'')!==activeBusinessId||
       authContextVersion!==contextVersion)
      throw Error('Phiên đăng nhập Tendoo đã đổi trong lúc kiểm tra cửa hàng.');
    return {...identity,storeName:store.store_name||store.name||identity.storeName,bearer,activeBusinessId,contextVersion};
  }
  async function assertVerifiedIdentity(binding,expectedAuth='',baseline=null,trace=null,candidatePhone=''){
    const latest=await liveIdentity(expectedAuth,trace);
    const result=await globalThis.AutoTaxTendooIdentity.verify(
      binding.userId,binding.mst,latest,latest.activeBusinessId,candidatePhone||binding.phone||'');
    if(!result.ok)throw Error('CHẶN TENDOO: '+result.error);
    assertAuthUnchanged(expectedAuth||latest.bearer,latest);
    if(baseline&&(baseline.accountId!==latest.accountId||
       baseline.storeId!==latest.storeId||baseline.businessId!==latest.businessId||
       baseline.storePhone!==latest.storePhone||baseline.activeBusinessId!==latest.activeBusinessId||
       baseline.contextVersion!==latest.contextVersion))
      throw Error('Tendoo đã đổi tài khoản/cửa hàng trong lúc xử lý. Không ghi phiếu.');
    return latest;
  }
  function assertAuthUnchanged(bearer,baseline){
    if(authorization?.bearer!==bearer||authContextVersion!==baseline.contextVersion||
       String(authorization?.businessId||'')!==baseline.activeBusinessId)
      throw Error('Phiên Tendoo đã thay đổi trong lúc xử lý. Đã chặn ghi phiếu.');
  }
  function assertBatchStore(msg,identity){
    if((msg.expectedAccountId||msg.expectedStoreId)&&
       (msg.expectedAccountId!==identity.accountId||msg.expectedStoreId!==identity.storeId))
      throw Error('Tài khoản hoặc cửa hàng Tendoo đã đổi trong khi nhập hàng loạt.');
  }
  async function readXlsx(binding){
    const key='autotax_demo_tendoo_pending_'+binding.token;
    const payload=(await chrome.storage.session.get(key))[key];
    if(!payload||payload.token!==binding.token||payload.userId!==binding.userId||
       !tokenOK(payload.token)||Date.now()-Number(payload.createdAt)>15*60*1000||
       !/\.xlsx$/i.test(String(payload.filename||'')))
      throw Error('XLSX không hợp lệ hoặc phiên nhập đã hết hạn.');
    let bytes;
    if(typeof payload.base64==='string'){
      // Strict size cap before decoding. Invalid/truncated payloads fail closed.
      const firstPad=payload.base64.indexOf('=');
      if(payload.base64.length>Math.ceil(MAX_BYTES/3)*4||
         payload.base64.length%4!==0||/[^A-Za-z0-9+/=]/.test(payload.base64)||
         (firstPad!==-1&&(firstPad<payload.base64.length-2||
           !/^={1,2}$/.test(payload.base64.slice(firstPad)))))
        throw Error('Dữ liệu XLSX mã hóa phiên không hợp lệ.');
      let data;
      try{data=atob(payload.base64)}catch{throw Error('Không giải mã được XLSX của phiên nhập.');}
      bytes=Uint8Array.from(data,c=>c.charCodeAt(0));
    }else if(Array.isArray(payload.bytes)){
      // Backward compatibility with pending sessions from 1.2.4.19.
      bytes=new Uint8Array(payload.bytes);
    }else throw Error('Phiên nhập XLSX không có dữ liệu hợp lệ.');
    if(bytes.length<100||bytes.length>MAX_BYTES)
      throw Error('XLSX vượt quá giới hạn cho phép.');
    return {filename:String(payload.filename),bytes,invoiceKey:binding.invoiceKey};
  }
  function safeSignedUploadUrl(raw){
    let url;
    try{url=new URL(String(raw||''))}catch{throw Error('Tendoo không trả đường dẫn upload hợp lệ.')}
    if(url.protocol!=='https:'||url.hostname!=='dev-tendoo-vn.s3.ap-southeast-1.amazonaws.com'||
       !url.pathname.startsWith('/tendoo-prd/')||
       !url.searchParams.has('X-Amz-Signature')||url.username||url.password)
      throw Error('Đường dẫn upload không phải S3 Tendoo đã xác minh.');
    return url.href;
  }
  async function uploadToS3(signedUrl,bytes,trace=null){
    const started=Date.now();let status=0,ok=false;
    try{
      const res=await fetch(signedUrl,{method:'PUT',body:bytes,credentials:'omit',
        cache:'no-store',redirect:'error',signal:AbortSignal.timeout(60000),
        headers:{'Content-Type':'excel','x-amz-acl':'public-read'}});
      status=res.status;ok=res.ok;
      if(!res.ok)throw Error('S3 từ chối upload XLSX (HTTP '+res.status+').');
    }finally{if(trace)trace.calls.push({method:'PUT',path:'S3 XLSX',ms:Date.now()-started,status,ok})}
  }
  function assertStoredUrl(raw){
    const url=new URL(String(raw||''));
    if(url.protocol!=='https:'||url.hostname!=='static.tendoo.vn'||
       !url.pathname.startsWith('/tendoo-prd/')||!/\.xlsx$/i.test(url.pathname))
      throw Error('Tendoo trả đường dẫn XLSX không hợp lệ.');
    return url.href;
  }
  async function waitUploadDone(bearer,id,tabId,key,trace=null){
    if(!tokenOK(id))throw Error('Upload ID Tendoo không hợp lệ.');
    // PROCESSING is a real server state, not XLSX ZIP decompression.
    // Poll only the existing upload_id; never resend an invoice or commit.
    const started=Date.now(),until=started+100000;
    let lastStatus='',lastNotice=0,lastRows='';
    if(trace)trace.processing={polls:0,ms:0,status:''};
    try{
      while(Date.now()<until){
        if(trace)trace.processing.polls++;
        const data=requireData((await getJson(bearer,'GET',PATHS.status+'?'+new URLSearchParams({upload_id:id}),null,trace)).data,'get-detail-upload');
        const status=String(data.status||'').toUpperCase();
        if(trace)trace.processing.status=['NEW','PROCESSING','DONE','COMPLETED','SUCCESS','FAILED','FAIL','ERROR','CANCELED','CANCELLED'].includes(status)?status:'UNKNOWN';
        const total=Number(data.total_rows),good=Number(data.success_rows),bad=Number(data.fail_rows);
        const counts=Number.isFinite(total)&&total>0?
          ' · '+(Number.isFinite(good)?good:0)+'/'+total+' dòng'+(bad>0?' · '+bad+' lỗi':''):'';
        const elapsed=Math.floor((Date.now()-started)/1000);
        if(status!==lastStatus||counts!==lastRows||Date.now()-lastNotice>=8000){
          lastStatus=status;lastRows=counts;lastNotice=Date.now();
          await progress(tabId,key,'Tendoo xử lý file: '+(status||'CHỜ PHẢN HỒI')+counts+
            ' · '+elapsed+' giây. AutoTax vẫn đang kiểm tra tiến trình…');
        }
        if(['FAILED','FAIL','ERROR','CANCELED','CANCELLED'].includes(status))
          throw Error('Tendoo báo xử lý Excel thất bại: '+status+counts);
        if(status==='DONE'||status==='COMPLETED'||status==='SUCCESS'){
          if(!(total>0&&good===total&&bad===0))
            throw Error('Tendoo xử lý file chưa đạt 100% ('+good+'/'+total+', lỗi '+bad+').');
          return data;
        }
        // Tendoo sometimes finishes the second XLSX in ~4-5 s.
        // Sample quickly at first, then back off rather than slowing every row.
        const elapsedMs=Date.now()-started;
        await delay(elapsedMs<6000?600:elapsedMs<16000?1100:1600);
      }
      throw Error('Tendoo giữ trạng thái '+(lastStatus||'PROCESSING')+
        ' quá 100 giây. AutoTax chưa gửi lệnh lưu nháp/nhập hàng để tránh đơn trùng. '+
        'Hãy kiểm tra tác vụ nhập Excel trong Tendoo và chỉ thử lại sau khi xử lý xong.');
    }finally{if(trace)trace.processing.ms=Date.now()-started}
  }
  function calculatePayload(id,preview,issuedAt,supplier){
    const d=preview.data;
    return {
      purchase_order_type:'in',contact_phone:supplier.info.contact_phone,
      contact_name:supplier.info.contact_name,contact_avatar:supplier.info.avatar,
      contact_id:supplier.id,supplier_id:supplier.id,supplier_info:supplier.info,
      contact_debt_amount:0,note:'',discount_amount:0,surcharge:0,buyer_amount:0,
      option:'create_po',media_urls:[],payment_status:'paid',payment_method_id:'',
      payment_method_name:'',is_debit:false,invoice_type:d.invoice_type||'vat',
      issued_at:issuedAt,roundingDecimal:true,
      import_id:id,order_metadata:{discount_value:0,type:'',total_tax_reduction:null},
      lines:[],material_lines:[],changed_lines:[]
    };
  }
  function normalName(value){
    return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase()
      .replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();
  }
  function onlyDigits(value){return String(value||'').replace(/\D/g,'')}
  async function resolveSupplier(bearer,businessId,sellerMst,sellerName,tabId,invoiceKey,trace=null,options={}){
    if(!/^[0-9a-f-]{36}$/i.test(businessId))
      throw Error('Tendoo chưa xác nhận mã cửa hàng; không ghép nhà cung cấp tùy đoán.');
    const name=normalName(sellerName),tax=onlyDigits(sellerMst);
    if(!name&&!tax)throw Error('Hóa đơn không có thông tin người bán để tìm nhà cung cấp.');
    await progress(tabId,invoiceKey,'Đang tìm nhà cung cấp Tendoo theo MST/tên hóa đơn…');
    const matched=new Map();
    const collect=records=>{
      for(const supplier of records){
        const id=String(supplier?.id||'');
        if(!/^[0-9a-f-]{36}$/i.test(id))continue;
        if(supplier.business_id&&String(supplier.business_id)!==businessId)continue;
        const role=String(supplier.contact_role||'').toLowerCase();
        if(role&&(/customer|khach|buyer/.test(role))&&!/supplier|nhacungcap|vendor/.test(role))continue;
        const supplierMst=onlyDigits(supplier.billing_info?.tax_code||supplier.tax_number||supplier.tax_code||
          supplier.tax_id||supplier.contact_tax_number||supplier.contact_info?.tax_number);
        const supplierName=normalName(supplier.contact_name||supplier.name);
        const matchTax=!!tax&&supplierMst===tax;
        const matchName=!!name&&supplierName===name;
        if(matchTax||matchName)matched.set(id,{id,tax:matchTax,name:matchName,info:supplier});
      }
    };
    const rowsOf=response=>Array.isArray(response?.data)?response.data:
      Array.isArray(response?.data?.items)?response.data.items:
      Array.isArray(response?.data?.contacts)?response.data.contacts:[];
    // The recorded Tendoo contacts endpoint accepts `search`; most stores can
    // identify the seller in ONE exact-name query, without scanning 10 pages.
    // If search is unsupported/ambiguous, fall back to the complete scan.
    let searched=false;
    if(String(sellerName||'').trim()){
      try{
        const quick=new URLSearchParams({roles:'supplier',page:'1',page_size:'100',
          is_active:'true',business_id:businessId,search:sellerName.trim()});
        const result=await getJson(bearer,'GET',PATHS.contacts+'?'+quick,null,trace);
        const records=rowsOf(result),meta=result.meta||result.data?.meta||{};
        const count=Number(meta.total_pages||0);
        if((count===1||count===0&&records.length<100)&&records.length){
          collect(records);
          // A nonempty exact-name search may resolve quickly; if no exact
          // matches, use the full scan to avoid accidental duplicate contacts.
          searched=[...matched.values()].some(x=>x.name);
        }
      }catch(error){
        // Only a schema-level 400/422 warrants falling back to page scanning.
        // Authentication failures, timeouts and network errors must surface;
        // silently retrying them would add delay and risk duplicate creation.
        if(![400,422].includes(error?.httpStatus))throw error;
      }
    }
    if(!searched){
      matched.clear();
      const pageParams=page=>new URLSearchParams({roles:'supplier',page:String(page),
        page_size:'100',is_active:'true',business_id:businessId});
      const first=await getJson(bearer,'GET',PATHS.contacts+'?'+pageParams(1),null,trace);
      const firstRows=rowsOf(first);collect(firstRows);
      const meta=first.meta||first.data?.meta||{},pages=Number(meta.total_pages||0);
      // Prefetch only 3 pages concurrently. The bound protects Tendoo from
      // aggressive polling and preserves exact duplicate detection.
      const last=pages>0?Math.min(10,pages):firstRows.length<100?1:10;
      for(let offset=2;offset<=last;offset+=3){
        const batch=await Promise.all(Array.from({length:Math.min(3,last-offset+1)},(_,i)=>
          getJson(bearer,'GET',PATHS.contacts+'?'+pageParams(offset+i),null,trace)));
        for(const response of batch)collect(rowsOf(response));
        if(pages===0&&batch.some(response=>rowsOf(response).length<100))break;
      }
    }
    // Match SELLER NAME first as requested; the MST is only a second check.
    const byName=[...matched.values()].filter(x=>x.name);
    const byTax=[...matched.values()].filter(x=>x.tax);
    const conflicts=byName.filter(x=>tax&&x.tax===false&&
      onlyDigits(x.info.billing_info?.tax_code||x.info.tax_number||x.info.tax_code));
    if(conflicts.length)throw Error('Nhà cung cấp trùng tên nhưng khác MST trên hóa đơn; cần kiểm tra thủ công.');
    const candidates=byName.length?byName:byTax;
    if(candidates.length>1)throw Error('Có nhiều nhà cung cấp Tendoo cùng tên/MST, không thể tự lựa chọn.');
    if(candidates.length===1){
      const rec=candidates[0];
      const nameFound=String(rec.info.contact_name||rec.info.name||sellerName);
      return {id:rec.id,info:{id:rec.id,contact_name:nameFound,
        contact_phone:String(rec.info.contact_phone||''),
        address_line:String(rec.info.address_line||rec.info.full_address||''),
        avatar:String(rec.info.avatar||''),avatar_url:String(rec.info.avatar_url||'')}};
    }
    if(options.lookupOnly)return null; // Only Tendoo UI may click Tạo mới in the NH workflow.
    if(!name)throw Error('Không thể tạo nhà cung cấp khi hóa đơn thiếu tên người bán.');
    await progress(tabId,invoiceKey,'Không có nhà cung cấp trùng tên. Đang tạo mới trên Tendoo…');
    // Schema matched to the user's first-party recording of POST /contacts.
    const created=requireData((await getJson(bearer,'POST',PATHS.contacts,{
      contact_name:sellerName.trim(),contact_phone:'',contact_email:'',
      reference_code:tax||'',contact_role:'supplier',contact_group_ids:[],tag_list:[],
      // User's Nov 22 Tendoo POST /business/v2/contacts: this checkbox
      // corresponds to has_billing_info=true plus billing_info.tax_code.
      address_metadata:null,address_schema_version:2,has_billing_info:true,
      billing_info:{billing_address:'',billing_bank_account:'',billing_bank_name:'',
       billing_contact_name:sellerName.trim(),billing_email:'',billing_phone:'',
       company_name:sellerName.trim(),complete_billing_address:'',country_code:'VN',
       country_name:'Việt Nam',district_id:'',district_name:'',province_id:'',
       province_name:'',ward_id:'',ward_name:'',tax_authority_code:'',
       id_document_number:'',tax_code:tax}
    },trace)).data,'create supplier');
    const id=String(created.id||'');
    if(!tokenOK(id)||created.business_id&&String(created.business_id)!==businessId)
      throw Error('Tendoo không xác nhận tạo đúng nhà cung cấp cho cửa hàng hiện tại.');
    return {id,info:{id,contact_name:String(created.contact_name||sellerName),
      contact_phone:String(created.contact_phone||''),
      address_line:String(created.address_line||''),
      avatar:String(created.avatar||''),avatar_url:String(created.avatar_url||'')}};
  }
  async function runDirect(auth,binding,identityAtStart,trace){
    requireServerMutation();
    await globalThis.AutoTaxTendooFeatureGate.requirePermission(binding.userId,binding.mst);
    const request=(method,path,body=null)=>getJson(auth,method,path,body,trace);
    const tabId=null; // headless, send progress to the extension Side Panel only
    const invoiceKey=String(binding.invoiceKey||'');
    const progressHere=(msg,error,summary)=>progress(tabId,invoiceKey,msg,error,summary);
    const current=await readBinding(binding.token);
    if(!current||current.token!==binding.token)return;
    const resumeOnly=binding.resumeOnly===true;
    const xlsx=resumeOnly?null:await readXlsx(binding);
    if(Date.now()-Number(binding.createdAt)>MAX_RUNTIME)
      throw Error('Phiên nhập quá hạn. Hãy bấm Nhập hàng lại.');
    const receiptKey=[binding.userId,binding.mst,invoiceKey].join('::');
    const uploadStamp={attemptId:binding.token,accountId:identityAtStart.accountId,
      storeId:identityAtStart.storeId,businessId:identityAtStart.businessId||'',
      requestedMode:binding.mode==='complete'?'complete':'draft',resumeVersion:1,
      sellerMst:String(binding.sellerMst||''),sellerName:String(binding.sellerName||'').trim(),
      invoiceNumber:String(binding.invoiceNumber||''),invoiceSeries:String(binding.invoiceSeries||''),
      invoiceTotal:Number(binding.invoiceTotal),savedAt:Date.now()};
    let beforeUpload=null,massUploadIssued=false;
    if(resumeOnly){
      // Resume only a previously journaled task. Never resend XLSX or mass-upload/import.
      await updateReceipt(receiptKey,old=>{
        if(old?.state!=='UPLOAD_PROCESSING'||old.resumeVersion!==1||
           !tokenOK(old.uploadId)||!tokenOK(old.uploadBusinessId)||
           old.accountId!==identityAtStart.accountId||
           old.storeId!==identityAtStart.storeId||
           old.businessId!==identityAtStart.businessId||
           old.uploadBusinessId!==identityAtStart.activeBusinessId||
           old.requestedMode!==uploadStamp.requestedMode||
           old.sellerMst!==uploadStamp.sellerMst||
           old.sellerName!==uploadStamp.sellerName||
           old.invoiceNumber!==uploadStamp.invoiceNumber||
           old.invoiceSeries!==uploadStamp.invoiceSeries||
           old.invoiceTotal!==uploadStamp.invoiceTotal)
          throw Error('ID upload cũ thiếu bằng chứng hoặc hóa đơn/cửa hàng đã đổi. Không tải lại file; kiểm tra Tendoo thủ công.');
        beforeUpload=old;
        return {...old,attemptId:binding.token,resumeStartedAt:Date.now()};
      });
      massUploadIssued=true;
    }else{
      // Record the original upload intent before any network operation.
      await updateReceipt(receiptKey,old=>{
        assertReceiptRetryable(old);
        beforeUpload=old||null;
        return {...uploadStamp,state:'UPLOAD_PENDING'};
      });
    }
    try {
    let upload;
    if(resumeOnly){
      upload={id:beforeUpload.uploadId,business_id:beforeUpload.uploadBusinessId};
      await progressHere('Đang tiếp tục tác vụ ID cũ; không tải lại XLSX…');
    }else{
      const {filename,bytes}=xlsx;
      await progressHere('API trực tiếp: yêu cầu Tendoo cấp đường dẫn upload…');
      const pre=requireData((await request('POST',PATHS.preup,
        {original_file_name:filename,mime_type:'excel'})).data,'pre-up');
      if(!pre.file_name||!pre.link)throw Error('Thiếu tên hoặc URL upload từ Tendoo.');
      await progressHere('API trực tiếp: đang gửi XLSX lên vùng lưu trữ Tendoo…');
      await uploadToS3(safeSignedUploadUrl(pre.link),bytes,trace);
      const confirmed=requireData((await request('POST',PATHS.confirm,
        {original_file_name:pre.file_name,mime_type:'excel'})).data,'files/confirm');
      const filePath=assertStoredUrl(confirmed.storage_url);
      await progressHere('API trực tiếp: yêu cầu Tendoo xử lý Excel…');
      massUploadIssued=true;
      upload=requireData((await request('POST',PATHS.upload,{
        file_name:pre.file_name,file_name_origin:pre.file_name_origin||filename,
        file_path:filePath,type:'import_po_vat',status:'NEW'
      })).data,'mass-upload/import');
    }
    const id=String(upload.id||'');
    if(!tokenOK(id))throw Error('Tendoo không trả upload ID hợp lệ. Không gửi lại tự động.');
    if(!tokenOK(upload.business_id)||
       (identityAtStart.businessId&&identityAtStart.businessId!==String(upload.business_id))||
       (identityAtStart.activeBusinessId&&identityAtStart.activeBusinessId!==String(upload.business_id)))
      throw Error('Tài khoản Tendoo đang ở cửa hàng khác, đã chặn nhập kho.');
    if(!resumeOnly){
      await updateReceipt(receiptKey,old=>{
        if(old?.attemptId!==binding.token||old.state!=='UPLOAD_PENDING')
          throw Error('Phiên upload đã thay đổi; không xử lý thêm.');
        return {...old,state:'UPLOAD_PROCESSING',uploadId:id,uploadBusinessId:String(upload.business_id)};
      });
    }
    const result=await waitUploadDone(auth,id,tabId,invoiceKey,trace);
    if(result.business_id&&String(result.business_id)!==String(upload.business_id))
      throw Error('Tác vụ ID cũ khác cửa hàng Tendoo hiện tại. Chưa gửi commit.');
    await progressHere('API trực tiếp: tải và kiểm tra kết quả hóa đơn…');
    const qs=new URLSearchParams({import_id:id,product_page:'1',product_page_size:'5000'});
    const preview=await request('GET',PATHS.preview+'?'+qs);
    const p=requireData(preview.data,'preview');
    if(p.business_id&&String(p.business_id)!==String(upload.business_id))
      throw Error('Xem trước upload ID cũ khác cửa hàng; không ghi phiếu.');
    const lines=[...(Array.isArray(p.lines)?p.lines:[]),
      ...(Array.isArray(p.material_lines)?p.material_lines:[])];
    const total=Number(p.lines_pagination?.total_rows||0)+Number(p.material_lines_pagination?.total_rows||0);
    if(total!==lines.length||total!==Number(result.success_rows)||!lines.length)
      throw Error('Dòng hàng xem trước không khớp Excel ('+lines.length+'/'+total+').');
    if(!lines.every(x=>String(x.item_code||x.variant_code||x.row_id||'').trim()))
      throw Error('Tendoo trả dòng hàng chưa ghép được sản phẩm.');
    await assertVerifiedIdentity(binding,auth,identityAtStart,trace);
    const supplier=await resolveSupplier(auth,String(upload.business_id||''),
      binding.sellerMst,binding.sellerName,tabId,invoiceKey,trace);
    await progressHere('API trực tiếp: tính giá/thuế với nhà cung cấp '+supplier.info.contact_name+'…');
    const issuedAt=new Date().toISOString();
    // Reproduce both first-party calculate-prices requests from the captured
    // successful draft: initial (buyer_amount 0), followed by server total.
    const firstBody=calculatePayload(id,preview,issuedAt,supplier);
    const first=requireData((await request('POST',PATHS.calculate,firstBody)).data,'calculate-prices #1');
    const firstSnap=requireData(first.price_snapshot,'price_snapshot #1');
    const totalFirst=Number(firstSnap.total_amount_final);
    if(!Number.isFinite(totalFirst)||totalFirst<=0)
      throw Error('Tendoo chưa tính được tổng tiền hợp lệ.');
    await progressHere('Đang cập nhật tổng tiền '+totalFirst.toLocaleString('vi-VN')+'đ theo bảng tính Tendoo…');
    const secondBody={...firstBody,buyer_amount:totalFirst,price_snapshot:firstSnap};
    const c=requireData((await request('POST',PATHS.calculate,secondBody)).data,'calculate-prices #2');
    const snap=requireData(c.price_snapshot,'price_snapshot #2');
    if(!Number.isFinite(Number(snap.total_amount_final))||Number(snap.total_amount_final)<=0||
       Math.round(Number(snap.total_amount_final))!==Math.round(totalFirst))
      throw Error('Giá trị giữa hai lần tính giá Tendoo không khớp; không lưu nháp.');
    const precheck=requireData((await request('POST',PATHS.precheck+'?'+new URLSearchParams({import_id:id}))).data,'precheck');
    if(precheck.is_stock_updating)
      throw Error('Tendoo đang cập nhật tồn kho; chưa được xác nhận nhập hàng.');
    await progressHere('Đã khớp nhà cung cấp. Đang đối chiếu tổng tiền trước khi tạo phiếu.');
    // Compare rounded VND values, not a tolerant difference between floats.
    // Example: invoice 1000.49 / Tendoo 1000.51 -> 1000 / 1001 => warn.
    const wholeDong=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&
      Number.isFinite(Number(value))&&Number(value)>=0&&
      Number.isSafeInteger(Math.round(Number(value)))?Math.round(Number(value)):null;
    const invoiceTotal=wholeDong(binding.invoiceTotal);
    const tendooTotal=wholeDong(snap.total_amount_final);
    if(invoiceTotal===null||tendooTotal===null)
      throw Error('Thiếu tổng tiền hóa đơn/Tendoo để đối chiếu; không tự lưu phiếu.');
    const amountDelta=tendooTotal-invoiceTotal;
    const amountWarning=amountDelta!==0?{
      expected:invoiceTotal,actual:tendooTotal,difference:amountDelta
    }:null;
    const summary={invoiceKey,importId:id,tabId,businessId:String(upload.business_id||''),rows:lines.length,
      quantity:Number(p.total_quantity_sku||0)+Number(p.total_quantity_material||0),
      total:Number(snap.total_amount_final),tax:Number(snap.total_tax_amount||0),
      ...(amountWarning?{amountWarning}:{}),
      state:'PRECHECK_PASSED',preparedAt:Date.now()};
    if(amountWarning){
      await progressHere('Cảnh báo: Tổng Tendoo chênh '+amountDelta.toLocaleString('vi-VN')+
        'đ so với hóa đơn gốc. Sau khi lưu nháp sẽ tự mở phiếu để kiểm tra trước khi hoàn thành.',
        false,{invoiceKey,state:'AMOUNT_WARNING',amountWarning});
    }
    await chrome.storage.session.set({['autotax_demo_tendoo_direct_preview_'+binding.token]:{
      ...summary,userId:binding.userId
    }});
    // Use actual server-calculated pricing; never synthesize a tax total.
    // Mismatched invoices MUST remain processing/un_paid, even when the user requested completion.
    if(!Number.isFinite(summary.total)||summary.total<=0||
       !Number.isFinite(summary.tax)||summary.tax<0||summary.tax>summary.total)
      throw Error('Giá hoặc thuế Tendoo chưa hợp lệ, không được tạo phiếu.');
    if(!Array.isArray(c.lines)||c.lines.length!==summary.rows||
       !c.lines.every(x=>Number(x.quantity)>0&&!!x.sku_id))
      throw Error('Tendoo chưa tính đủ mã SKU và số lượng trên từng dòng.');
    if(!current.invoiceKey||!current.userId||!current.mst)
      throw Error('Thiếu thông tin hóa đơn/tài khoản AutoTax.');
    // The processing/un_paid values were confirmed by the user-supplied
    // first-party success recording. Do not require a separate learning step.
    const requestedMode=binding.mode==='complete'?'complete':'draft';
    const complete=requestedMode==='complete'&&!amountWarning;
    // Verified draft enums remain the safe fallback for any mismatch.
    // Completion is a separate explicit user choice and must be confirmed
    // by Tendoo's returned status, never guessed from HTTP 200 alone.
    const learned=VERIFIED_DRAFT;
    const cash=complete?await activeCashSource(auth,String(upload.business_id||''),trace):null;
    const commitPayload={
      import_id:id,
      purchase_order_type:String(c.purchase_order_type||p.purchase_order_type||learned.purchase_order_type),
      invoice_type:String(c.invoice_type||p.invoice_type||'vat'),
      issued_at:issuedAt,order_status:complete?'completed':learned.order_status,
      option:learned.option,note:'AutoTax · '+(complete?'NHẬP HÀNG':'NHÁP')+' · HĐ mua vào '+String(binding.invoiceNumber||'').slice(0,40),
      supplier_id:supplier.id,contact_id:supplier.id,supplier_info:supplier.info,
      is_debit:false,buyer_amount:summary.total,payment_status:complete?'paid':learned.payment_status,
      ...(complete?{payment_method_id:cash.id,payment_method_name:cash.name,
        payment_date:new Date().toISOString()}:{}),
      discount_amount:Number(c.discount_amount??p.discount_amount??0),
      surcharge:Number(c.surcharge??p.surcharge??0),
      media_urls:[],lines:[],material_lines:[],product_changed_lines:{},
      ingredient_changed_lines:{},price_snapshot:snap,roundingDecimal:true,
      skip_verify_price_info:true,
      order_metadata:{discount_value:Number(c.order_metadata?.discount_value??p.order_metadata?.discount_value??0),
        type:String(c.order_metadata?.type??p.order_metadata?.type??''),
        total_tax_reduction:Number(snap.total_tax_reduction??0),
        is_applied_tax_reduction:!!p.import_metadata?.apply_tax_reduction,
        skip_notify_negative_stock:false}
    };
    await progressHere(complete?'Các dòng hợp lệ. Gửi yêu cầu NHẬP HÀNG, thanh toán tiền mặt…':
      'Các dòng hợp lệ. Gửi yêu cầu LƯU NHÁP (không hoàn thành, không ghi nợ)…');
    await assertVerifiedIdentity(binding,auth,identityAtStart,trace);
    const stamp={attemptId:binding.token,accountId:identityAtStart.accountId,
      storeId:identityAtStart.storeId,businessId:identityAtStart.businessId||'',savedAt:Date.now()};
    let previous=beforeUpload,sent=false,receiptSaved=false,observedOrder={};
    // Write-ahead receipt survives a worker restart or a lost commit response.
    // Failure to persist this boundary prevents the stock mutation altogether.
    await updateReceipt(receiptKey,old=>{
      // The same attempt may advance its own upload journal to COMMIT_PENDING.
      // An unrelated attempt, even with the same invoice key, cannot take over.
      if(old?.attemptId!==binding.token||old.state!=='UPLOAD_PROCESSING')
        throw Error('Upload Tendoo không còn thuộc phiên này. Chặn gửi commit.');
      return {...stamp,state:'COMMIT_PENDING'};
    });
    try{
      const stillSame=await readBinding(binding.token);
      if(!stillSame||stillSame.userId!==binding.userId)
        throw Error('Tài khoản AutoTax đã thay đổi trong lúc xử lý; không ghi kho.');
      // No asynchronous UI work between this synchronous guard and fetch().
      assertAuthUnchanged(auth,identityAtStart);
      sent=true;
      const result=requireData((await request('POST',PATHS.commit,commitPayload)).data,'commit');
      const po=result.purchase_order;
      if(tokenOK(po?.id)&&String(po?.po_code||'').trim()&&String(po.po_code).length<=64)
        observedOrder={poId:String(po.id),poCode:String(po.po_code)};
      if(result.is_success!==true||Number(result.failure_count)!==0||
         Number(result.success_count)!==summary.rows||!observedOrder.poId)
        throw Error('Tendoo chưa xác nhận lưu phiếu. Kiểm tra Sổ nhập hàng trước khi gửi lại.');
      const poStatus=String(po.status||'').toLowerCase();
      const unpaid=String(po.payment_state||po.payment_status||'').toLowerCase();
      const expectedStatus=complete?'completed':'processing';
      const expectedPayment=complete?'paid':'un_paid';
      if(poStatus!==expectedStatus||unpaid!==expectedPayment||po.is_debit!==false)
        throw Error('Tendoo đã trả ID phiếu nhưng KHÔNG xác nhận '+expectedStatus+'/'+expectedPayment+
          '/is_debit=false ('+safeDiagnostic(poStatus||'không có trạng thái')+
          '). Không gửi lại tự động; kiểm tra Tendoo để tránh tạo trùng phiếu.');
      if(complete){
        // A real first-party completion returns a cash payment entry. Verify
        // its source ID and full amount before reporting any paid success.
        const matched=Array.isArray(po.payment_purchase_order)&&
          po.payment_purchase_order.some(row=>row?.payment_source_id===cash.id&&
            String(row.payment_source_name||'').trim()==='Tiền mặt'&&
            Number.isSafeInteger(Number(row.amount))&&
            Number(row.amount)===summary.total);
        if(!matched)
          throw Error('Tendoo đã trả phiếu hoàn thành nhưng chưa xác minh đủ tiền mặt. '+
            'Kiểm tra phiếu trước, KHÔNG gửi lại để tránh tạo trùng đơn.');
      }
      await updateReceipt(receiptKey,()=>({...stamp,...observedOrder,
        state:complete?'IMPORT_COMPLETED':'DRAFT_SAVED',
        ...(amountWarning?{amountWarning}:{})}));
      receiptSaved=true;
      await chrome.storage.session.remove([
        'autotax_demo_tendoo_pending_'+binding.token,
        'autotax_demo_tendoo_headless_'+binding.token,
        'autotax_demo_tendoo_direct_preview_'+binding.token
      ]).catch(()=>{});
      await progressHere((complete?'ĐÃ ĐỒNG BỘ NHẬP HÀNG ':'ĐÃ LƯU NHÁP ')+String(po.po_code||po.id)+
        ' · '+summary.rows+' dòng · '+summary.total.toLocaleString('vi-VN')+
        (complete?'đ · Tiền mặt.':'đ · Chưa tăng tồn kho.'),false,{...summary,
        state:complete?'IMPORT_COMPLETED':'DRAFT_SAVED',
        poId:String(po.id),poCode:String(po.po_code||''),payment:complete?'cash':'none',
        accountId:identityAtStart.accountId,storeId:identityAtStart.storeId,
        businessId:identityAtStart.businessId||''});
      // Drafts always reopen after confirmation; completed imports reopen only
      // with the user's green opt-in. Never replay login or open before commit.
      const watchedTab=watchTabs.get(invoiceKey);
      watchTabs.delete(invoiceKey);
      if(Number.isInteger(watchedTab))
        await chrome.storage.session.remove('autotax_demo_tendoo_watch_'+watchedTab).catch(()=>{});
      if(!complete||binding.openAfterSave===true){
        const orderId=String(po.id||''),orderCode=String(po.po_code||'');
        if(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(orderId)&&
           orderCode.length>0&&orderCode.length<=64){
          const url=new URL(AUTH_ORIGIN+'/goods/inventory/import-book');
          url.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',
            id:orderId,po_code:orderCode}).toString();
          // Never block the next batch item on a Tendoo page load or tab event.
          if(Number.isInteger(watchedTab))
            void chrome.tabs.update(watchedTab,{url:url.href,active:true}).catch(()=>{});
          else void chrome.tabs.create({url:url.href,active:true}).catch(()=>{});
        }
      }


    }catch(error){
      if(!receiptSaved)await updateReceipt(receiptKey,old=>{
        if(old?.attemptId!==binding.token)return old;
        return !sent||error?.rejected?previous:
          {...stamp,...observedOrder,state:'COMMIT_UNCONFIRMED'};
      }).catch(()=>{}); // The durable COMMIT_PENDING still blocks a retry.
      // HTTP 400/422 = explicit rejection: never try completed/debt fallback.
      // detail so the user can test again. Network failure is ambiguous;
      // never silently resubmit after a timeout or lost connection.
      if(error?.rejected)
        throw Error('Tendoo từ chối '+(complete?'NHẬP HÀNG':'LƯU NHÁP')+'. '+redactError(error)+
          (String(error.message||'').includes('POSCPV04')?
            ' · POSCPV04 (chưa có diễn giải công khai). Enum đã gửi: order_status='+
            safeDiagnostic(commitPayload.order_status)+', payment_status='+
            safeDiagnostic(commitPayload.payment_status)+', option='+
            safeDiagnostic(commitPayload.option)+'.':'')+
          ' Có thể bấm Nhập hàng lại để thử; chưa xác nhận tạo phiếu.');
      throw Error('Chưa xác nhận kết quả commit. Không thử lại tự động; đối chiếu Tendoo trước. '+redactError(error));
    }
    }catch(error){
      if(!massUploadIssued){
        // Only this attempt, before any POST mass-upload/import, may be safely
        // cleared. Do not unlock another attempt or a commit journal.
        await updateReceipt(receiptKey,old=>
          old?.attemptId===binding.token&&old.state==='UPLOAD_PENDING'?beforeUpload:old
        ).catch(()=>{});
      }else{
        // Even an HTTP timeout after POST import might represent a server task.
        // Keep the durable block across browser restart / date-range changes.
        await updateReceipt(receiptKey,old=>
          old?.attemptId===binding.token&&old.state==='UPLOAD_PENDING'?
            {...old,state:'UPLOAD_UNCONFIRMED'}:old
        ).catch(()=>{});
      }
      throw error;
    }
  }
  async function startHeadless(token,trace){
    requireServerMutation();
    let outcome='error';
    try{
      if(!tokenOK(token))throw Error('Phiên nhập AutoTax không hợp lệ.');
      const binding=await readBinding(token);
      if(!binding)throw Error('Phiên nhập hàng không khớp tài khoản hoặc đã hết hạn.');
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(binding.userId,binding.mst);
      const auth=await requireFreshAuth();
      const identity=await assertVerifiedIdentity(binding,auth,null,trace);
      await runDirect(auth,binding,identity,trace);outcome='confirmed';
      return {ok:true,started:true};
    }finally{await saveTimings(trace,outcome).catch(()=>{})}
  }
  // TEST10: authenticated background PDF -> AI ticket. No Tendoo tab opens
  // until POST extraction yields a real voucherId and GET confirms SUCCESS.
  // Only the extension Side Panel may initiate; each call is scoped to the
  // exact existing job, user/MST and previously bound Tendoo store/phone.
  const AI_JOB_STORE='autotax_ai_ticket_jobs_v1';
  const AI_VALIDATE='/ai-gateway/api/proxy/warehouse-service/api/v1/validate-files';
  const AI_UPLOAD='/ai-gateway/api/proxy/warehouse-service/api/v1/ai-extractions/upload';
  const AI_VOUCHERS='/ai-gateway/api/proxy/warehouse-service/api/v2/ai-vouchers';
  const AI_CREATE_NH='/ai-gateway/api/proxy/warehouse-service/api/v2/ai-mappings/create-stock-in';
  const AI_RATES='/ai-gateway/api/proxy/warehouse-service/api/v2/ai-extracted-product/rate-list';
  const AI_UPDATE_VAT='/ai-gateway/api/proxy/warehouse-service/api/v2/ai-mappings/update-extract-product';
  const aiRunning=new Set();
  async function aiModify(jobKey,fn){
    const {job}=await globalThis.AutoTaxAiJournal.update(jobKey,current=>{
      if(!current)throw Error('Tác vụ AI không còn thuộc phiên AutoTax.');
      const update=fn(current);
      if(!update)return null;
      // Once Tendoo has confirmed deletion, the associated AI ticket must
      // not be presented as LINKING_REQUIRED on the next panel refresh.
      const terminal=update.state==='CANCELLED';
      return {...current,...update,updatedAt:Date.now(),
       ...(terminal?{cancelledTicketId:current.ticketId||'',ticketId:'',createNhAttempt:null}:{})};
    });
    return job;
  }
  const aiVoucherId=x=>/^\d{1,14}$/.test(String(x||''))?String(x):'';
  const aiState=globalThis.AutoTaxTendooOrderState;
  const ticketProgressStates=['TICKET_CREATED','EXTRACTING','EXTRACTION_UNCERTAIN','TICKET_READY','LINKING_REQUIRED','TICKET_ALL_LINKED'];
  const ticketHasOrder=detail=>!!(detail.appVoucherCode||detail.purchaseOrderId||detail.poId);
  const ticketStatus=detail=>String(detail.status||detail.voucherStatus||'').toUpperCase();
  function voucherDetail(reply){
    const data=reply.data;
    if(!data||typeof data!=='object'||Array.isArray(data))return reply;
    if(data.voucherId!=null&&reply.voucherId!=null&&String(data.voucherId)!==String(reply.voucherId))return {};
    return {...reply,...data,voucherId:data.voucherId??reply.voucherId};
  }
  function aiStoreMatches(job,live){
    return (!job.storeId||job.storeId===live.storeId)&&
      (!job.businessId||[live.businessId,live.activeBusinessId].includes(job.businessId));
  }
  function ticketLink(detail){
    if(detail.totalProducts==null||detail.linkedProducts==null||
       detail.totalProducts===''||detail.linkedProducts==='')return null;
    const total=Number(detail.totalProducts),linked=Number(detail.linkedProducts);
    if(detail.extractStatus!=='SUCCESS'||!Number.isInteger(total)||total<1||
       !Number.isInteger(linked)||linked<0||linked>total)return null;
    return {total,linked,allLinked:total===linked};
  }
  async function recordTicketLink(key,ticketId,link,{auth,live}){
    return aiModify(key,x=>{
      assertAuthUnchanged(auth,live);
      if(x.ticketId!==ticketId||x.poId||x.createNhAttempt||!ticketProgressStates.includes(x.state))return null;
      const state=link.allLinked?'TICKET_ALL_LINKED':'LINKING_REQUIRED';
      const manualLinkRequired=!!x.manualLinkRequired||x.state==='LINKING_REQUIRED'||!link.allLinked;
      if(x.state===state&&x.manualLinkRequired===manualLinkRequired&&x.totalProducts===link.total&&
         x.linkedProducts===link.linked&&!x.diagnostic)return null;
      return {state,manualLinkRequired,totalProducts:link.total,linkedProducts:link.linked,diagnostic:''};
    });
  }
  async function aiFetch(bearer,identity,method,path,body=null){
    if(![AI_VALIDATE,AI_UPLOAD,AI_VOUCHERS,AI_VOUCHERS+'/canceled',AI_VOUCHERS+'/deleted',AI_RATES,AI_UPDATE_VAT,AI_CREATE_NH].includes(path)&&
       !(method==='GET'&&/^\/ai-gateway\/api\/proxy\/warehouse-service\/api\/v2\/ai-vouchers\/\d{1,14}$/.test(path)))
      throw Error('Đường API AI không nằm trong danh sách cho phép.');
    const opts={method,cache:'no-store',credentials:'omit',redirect:'error',
      signal:AbortSignal.timeout(30000),headers:{'Accept':'application/json',
      'Authorization':bearer,'app-platform':'web',
      'x-business-id':identity.activeBusinessId||identity.businessId,
      'x-user-id':identity.accountId,'app-version':'2.0.39'}};
    if(body instanceof FormData)opts.body=body;
    else if(body!==null){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body)}
    const response=await fetch(API+path,opts);
    if(response.status===401||response.status===403)throw Error('Tendoo đã hết phiên đăng nhập.');
    if(!response.ok){
      const payload=await response.json().catch(()=>null);
      const detail=safeDiagnostic(payload?.message||payload?.label||payload?.code||'');
      const rejected=new Error('Tendoo AI HTTP '+response.status+' tại '+path.split('/').at(-1)+
       (detail?' ('+detail.slice(0,110)+')':''));
      rejected.apiRejected=true;rejected.httpStatus=response.status;
      throw rejected;
    }
    const json=await response.json().catch(()=>null);
    if(!json||typeof json!=='object'||json.code&&Number(json.code)!==200||json.success===false)
      throw Error('Tendoo AI từ chối thao tác: '+safeDiagnostic(json?.message||json?.code||'không có dữ liệu'));
    assertAuthUnchanged(bearer,identity);
    return json;
  }
  // Tax is set on the AI ticket BEFORE Tendoo's native "Tạo phiếu nhập"
  // creates NHxxx. The user's capture proves the official API uses the exact
  // rate-list code, label and value on update-extract-product. Do not invent
  // a code or prefill an unrecognized rate. POST is journalled *before* send.
  const aiVatRunning=new Set();
  async function aiEnsureVat(key,job,auth,live,ticket){
    if(aiVatRunning.has(key))return {ready:false,reason:'Đang xác minh thuế suất.'};
    aiVatRunning.add(key);
    try{
      const data=ticket.data?.voucherId?ticket.data:ticket;
      const products=(Array.isArray(data.images)?data.images:[])
        .flatMap(img=>Array.isArray(img.extractedProducts)?img.extractedProducts:[]);
      if(products.length!==Number(data.totalProducts))
        return {ready:false,reason:'Chưa nhận đủ dòng sản phẩm Tendoo để kiểm tra thuế.'};
      const ratesResp=await aiFetch(auth,live,'GET',AI_RATES);
      const catalog=Array.isArray(ratesResp)?ratesResp:
        Array.isArray(ratesResp.data)?ratesResp.data:[];
      const planned=globalThis.AutoTaxTendooVat.plan(job.invoiceLines,products,catalog);
      if(planned.ready){
        if(job.vatAttempt)await aiModify(key,x=>x.ticketId===job.ticketId?{vatAttempt:null}:null);
        return {ready:true,reason:''};
      }
      if(!planned.updates?.length)return {ready:false,reason:planned.reason};
      const next=planned.updates[0],prev=job.vatAttempt;
      if(prev){
        if(Number(prev.productId)===next.extractedProductId){
          return {ready:false,reason:prev.state==='SENT'? 
            'Đã gửi thuế GTGT; đang đợi Tendoo phản ánh giá trị. Không gửi lại lần hai.':
            'Lệnh cập nhật VAT chưa xác minh; vui lòng kiểm tra trên ticket, không gửi lại tự động.'};
        }
        // The previous line is now verified by a fresh GET; proceed to next.
        if(planned.updates.some(x=>x.extractedProductId===Number(prev.productId)))
          return {ready:false,reason:'Thuế GTGT còn thay đổi ngoài mong đợi; cần kiểm tra.'};
      }
      // Changing a VAT rate changes accounting totals. Require a live same-
      // account/store check AND an existing, all-linked authenticated voucher.
      requireServerMutation();
      await assertVerifiedIdentity({userId:job.userId,mst:job.mst},auth,live);
      const attempt={productId:next.extractedProductId,code:next.taxRateCode,
        state:'COMMIT_PENDING',at:Date.now()};
      const locked=await aiModify(key,x=>x.ticketId===job.ticketId&&!x.poId?
        {vatAttempt:attempt}:null);
      if(locked.vatAttempt?.productId!==next.extractedProductId||locked.poId)
        return {ready:false,reason:'Ticket đã thay đổi trong lúc xác minh VAT; không gửi cập nhật.'};
      let sent=false;
      try{
        assertAuthUnchanged(auth,live);
        sent=true;
        const result=await aiFetch(auth,live,'POST',AI_UPDATE_VAT,next);
        const responseOk=result===true||Array.isArray(result)&&result.length>0&&result.every(Boolean)||
          result.success===true||result.data===true;
        if(!responseOk)throw Error('Tendoo chưa xác nhận cập nhật thuế suất.');
        await aiModify(key,x=>x.vatAttempt?.productId===next.extractedProductId?
          {vatAttempt:{...attempt,state:'SENT'}}:null);
        return {ready:false,reason:'Đã gửi mức thuế cho một dòng; đang đọc lại ticket để xác minh.'};
      }catch(error){
        if(sent)await aiModify(key,x=>x.vatAttempt?.productId===next.extractedProductId?
          {vatAttempt:{...attempt,state:'UNCERTAIN'}}:null).catch(()=>{});
        return {ready:false,reason:'Không xác minh được việc cập nhật VAT; dừng tự tạo phiếu để tránh gửi lại: '+
          safeDiagnostic(error?.message||error).slice(0,85)};
      }
    }finally{aiVatRunning.delete(key)}
  }
  async function aiTicketCheck(msg){
    const key=String(msg.jobKey||''),uid=String(msg.userId||''),mst=String(msg.mst||'').replace(/\D/g,'');
    const jobs=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]||{};
    const job=jobs[key];
    if(!job||job.userId!==uid||job.mst!==mst||!aiVoucherId(job.ticketId))
      return {ok:false,error:'Không tìm thấy ticket của đúng hóa đơn/cửa hàng.'};
    const actualUser=(await chrome.storage.local.get('autotax_license_session_v1')).autotax_license_session_v1?.user?.id;
    if(actualUser!==uid)return {ok:false,error:'Tài khoản AutoTax đã đổi.'};
    const bearer=await requireFreshAuth();
    const live=await assertVerifiedIdentity({userId:uid,mst},bearer);
    if(job.storeId&&job.storeId!==live.storeId||job.businessId&&job.businessId!==live.businessId)
      return {ok:false,error:'Ticket thuộc cửa hàng khác. Không tự tạo phiếu.'};
    const ticket=await aiFetch(bearer,live,'GET',AI_VOUCHERS+'/'+job.ticketId);
    const detail=voucherDetail(ticket);
    if(String(detail.voucherId||'')!==String(job.ticketId))
      return {ok:false,error:'Tendoo không trả đúng ID ticket.'};
    if(ticketHasOrder(detail)||['CANCELED','CANCELLED','DELETED'].includes(ticketStatus(detail))){
      await aiReconcileJob({...job,key},{auth:bearer,live},ticket);
      return {ok:false,ticketId:job.ticketId,error:'Ticket đã đổi trạng thái; xem lại trong AutoTax.'};
    }
    const link=ticketLink(detail);
    if(!link)
      return {ok:false,waiting:true,ticketId:job.ticketId,error:'Ticket đang chờ đối soát trên Tendoo.'};
    const current=await recordTicketLink(key,job.ticketId,link,{auth:bearer,live});
    const eligible=aiState.canOpenTicket(current);
    const requiresManualClick=!!current.manualLinkRequired;
    return {ok:true,...link,ticketId:job.ticketId,requiresManualClick,
      autoEligible:eligible&&link.allLinked&&!requiresManualClick,allowAutoCreate:eligible};
  }
  async function aiHeadlessStart(msg){
    requireServerMutation();
    const key=String(msg.jobKey||''),uid=String(msg.userId||''),mst=String(msg.mst||'').replace(/\D/g,'');
    const logged=(await chrome.storage.local.get('autotax_license_session_v1')).autotax_license_session_v1?.user?.id;
    if(!key||key.length>1000||logged!==uid||!/^[0-9a-f-]{36}$/i.test(uid))
      throw Error('Phiên AutoTax hoặc định danh AI không hợp lệ.');
    const all=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]||{};
    const job=all[key];
    if(!job||job.userId!==uid||job.mst!==mst||job.state!=='UPLOADING'||job.ticketId)
      throw Error('Phiên AI đã thay đổi hoặc đã có ticket. Không upload trùng.');
    if(aiRunning.has(key))throw Error('Tác vụ AI này đang chạy.');
    const b64=String(msg.pngBase64||'');
    if(b64.length<80||b64.length>Math.ceil(8*1024*1024/3)*4+4||
       b64.length%4!==0||/[^A-Za-z0-9+/=]/.test(b64))throw Error('PNG hóa đơn không hợp lệ.');
    const bin=atob(b64),bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
    if(bytes.length<33||bytes.length>8*1024*1024||
       ![137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x)||
       String.fromCharCode(...bytes.subarray(12,16))!=='IHDR')
       throw Error('Không nhận được ảnh PNG hóa đơn AutoTax.');
    const imageHeader=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const pngWidth=imageHeader.getUint32(16),pngHeight=imageHeader.getUint32(20);
    if(pngWidth<1100||pngWidth>6500||pngHeight<1450||pngHeight>16000)
     throw Error('Kích thước PNG hóa đơn vượt ngoài giới hạn AI.');
    const filename=String(msg.name||'');
    if(!globalThis.AutoTaxPdfNames?.parsePng?.(filename)||filename!==job.fileName)
      throw Error('Tên PNG không khớp hóa đơn được chọn.');
    aiRunning.add(key);
    let submitted=false,startedUpload=false,definitelyRejected=false;
    try{
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const auth=await requireFreshAuth();
      const live=await assertVerifiedIdentity({userId:uid,mst},auth);
      assertBatchStore(msg,live);
      await aiModify(key,old=>({...old,storeId:live.storeId,businessId:live.businessId,
       state:'VALIDATING_PDF'}));
      const form=()=>{const f=new FormData();f.append('files',new Blob([bytes],{type:'image/png'}),filename);return f};
      // TEST27: the successful Nov 20 Tendoo recording uploads the PNG
      // directly to ai-extractions/upload without a validate-files request.
      // A previous validation response must not prevent this explicit upload.
      // The authenticated upload response, NOT file-extension speculation,
      // determines whether a ticket can be created.
      await aiModify(key,()=>({state:'UPLOADING_AI'}));
      startedUpload=true;
      // Exactly one multipart upload; no automatic retry on ambiguous replies.
      const received=await aiFetch(auth,live,'POST',AI_UPLOAD,form());
      const proof=globalThis.AutoTaxTendooAiUploadContract?.interpret(received);
      if(!proof)throw Error('Thiếu bộ xác minh upload PNG của AutoTax.');
      if(proof.state==='rejected')definitelyRejected=true;
      if(proof.state!=='accepted')throw Error(proof.reason||'Chưa xác nhận upload PNG.');
      // Only an HTTPS URL returned by the authenticated Tendoo upload may
      // be sent to the first-party ticket endpoint, without fetching it.
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      await aiModify(key,()=>({state:'CREATING_TICKET'}));
      submitted=true;
      const created=await aiFetch(auth,live,'POST',AI_VOUCHERS,
       globalThis.AutoTaxTendooAiUploadContract.makeTicketBody(proof));
      const ticketId=aiVoucherId(created.voucherId||created.data?.voucherId);
      if(!ticketId)throw Error('Tendoo đã nhận lệnh trích xuất nhưng chưa trả ID ticket. Không tự gửi lại.');
      await aiModify(key,()=>({state:'TICKET_CREATED',ticketId,storeId:live.storeId,businessId:live.businessId}));
      // A successfully issued ticket is journaled BEFORE polling, so network
      // loss or service worker suspension can never cause a second ticket.
      for(let step=0;step<48;step++){
       const result=await aiFetch(auth,live,'GET',AI_VOUCHERS+'/'+ticketId);
       const detail=voucherDetail(result);
       const status=String(detail.extractStatus||'');
       if(status==='SUCCESS'){
        if(String(detail.voucherId||'')!==ticketId)
          throw Error('Tendoo chưa trả đúng ticket đã tạo.');
        const link=ticketLink(detail);
        if(!link)return {ok:true,ticketId};
        const current=await recordTicketLink(key,ticketId,link,{auth,live});
        return {ok:true,ticketId,totalProducts:link.total,linkedProducts:link.linked,
          requiresManualClick:!!current.manualLinkRequired};
       }
       if(['ERROR','FAILED','FAILURE'].includes(status))
        throw Error('Tendoo báo lỗi trích xuất ticket #'+ticketId+'.');
       await delay(1500);
      }
      throw Error('Tendoo chưa trích xuất xong ticket #'+ticketId+'. Có thể mở lại ticket, không upload lại.');
    }catch(error){
      const saved=await aiModify(key,x=>x.poId||x.createNhAttempt||
       ['CANCEL_PENDING','CANCEL_UNVERIFIED','TICKET_CANCELLED','DELETE_PENDING','DELETE_UNVERIFIED','CANCELLED'].includes(x.state)?null:{
        state:x.ticketId?x.state:submitted?'EXTRACTION_UNCERTAIN':
          (startedUpload&&!definitelyRejected)?'UPLOAD_UNCERTAIN':'PNG_REJECTED',
        diagnostic:redactError(error).slice(0,170)
      }).catch(()=>null);
      if(saved?.ticketId&&aiState.canOpenTicket(saved))return {ok:true,ticketId:saved.ticketId};
      throw error;
    }finally{aiRunning.delete(key)}
  }

  // TEST28 R13: Tendoo's recorded 1-click create-stock-in endpoint accepts
  // {voucherId: number}; skip the intermediate ticket TAB when all SKU linked.
  // A durable journal is written BEFORE the POST; never replay an ambiguous
  // POST merely because the response was lost or the MV3 worker restarted.
  const aiCreatingNh=new Set();
  async function aiCreateNH(msg){
    requireServerMutation();
    const key=String(msg.jobKey||''),uid=String(msg.userId||'');
    const mst=String(msg.mst||'').replace(/\D/g,'');
    const signed=(await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id;
    if(!key||signed!==uid||!/^[0-9a-f-]{36}$/i.test(uid))
      throw Error('Phiên AutoTax không khớp.');
    if(aiCreatingNh.has(key)||aiTicketCancelRunning.has(key))throw Error('Ticket đang được xử lý.');
    aiCreatingNh.add(key);
    let posted=false,scope=null,attemptedAt;
    try{
      const job=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]?.[key];
      if(!job||job.userId!==uid||job.mst!==mst||!aiVoucherId(job.ticketId)||
         job.poId||!ticketProgressStates.includes(job.state)||
         job.createNhAttempt)
        throw Error('Ticket đã có phiếu hoặc lượt tạo NH chưa xác minh. Không tạo lại.');
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const auth=await requireFreshAuth();
      const live=await assertVerifiedIdentity({userId:uid,mst},auth);
      scope={auth,live};
      assertBatchStore(msg,live);
      if(job.storeId&&job.storeId!==live.storeId||
         job.businessId&&job.businessId!==live.businessId&&job.businessId!==live.activeBusinessId)
        throw Error('Ticket thuộc cửa hàng Tendoo khác.');
      const voucher=await aiFetch(auth,live,'GET',AI_VOUCHERS+'/'+job.ticketId);
      const detail=voucherDetail(voucher);
      if(String(detail.voucherId)!==String(job.ticketId))throw Error('Tendoo không trả đúng ticket.');
      if(ticketHasOrder(detail)||['CANCELED','CANCELLED','DELETED'].includes(ticketStatus(detail))){
        const result=await aiReconcileJob({...job,key},scope,voucher);
        return {...result,finalState:result.state,error:result.poId?undefined:'Đã đọc lại ticket. Kiểm tra trạng thái trên AutoTax.'};
      }
      const link=ticketLink(detail);
      if(!link||!link.allLinked){
        if(link)await recordTicketLink(key,job.ticketId,link,scope);
        return {ok:false,incomplete:!!link,
          error:'Ticket chưa liên kết đủ SKU; không tự tạo phiếu NH.'};
      }
      if((job.manualLinkRequired||job.state==='LINKING_REQUIRED')&&msg.manualTicketClick!==true)
        return {ok:false,error:'Cần bấm Tạo phiếu nhập trên ticket đã liên kết đủ SKU.'};
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      const stamp=attemptedAt=Date.now();
      const locked=await aiModify(key,x=>{
        if(x.poId||x.createNhAttempt||x.ticketId!==job.ticketId||
           !ticketProgressStates.includes(x.state)||
           (x.manualLinkRequired||x.state==='LINKING_REQUIRED')&&msg.manualTicketClick!==true)return null;
        return {state:'CREATING_ORDER',totalProducts:link.total,linkedProducts:link.linked,
          createNhAttempt:{ticketId:job.ticketId,stamp,status:'PENDING'}};
      });
      if(locked.createNhAttempt?.stamp!==stamp||locked.poId)
        throw Error('Đã có lệnh tạo phiếu NH, không gọi trùng.');
      assertAuthUnchanged(auth,live);
      posted=true;
      const created=await aiFetch(auth,live,'POST',AI_CREATE_NH,{voucherId:Number(job.ticketId)});
      const po=created.data?.id?created.data:created;
      const id=String(po.id||''),code=String(po.purchase_order_code||po.po_code||'');
      if(!tokenOK(id)||!code||code.length>64||
         (po.business_id&&po.business_id!==live.businessId&&po.business_id!==live.activeBusinessId))
        throw Error('Tendoo đã nhận tạo NH nhưng chưa trả đủ ID và mã phiếu. KHÔNG tạo lại.');
      const saved=await aiModify(key,x=>x.createNhAttempt?.stamp===stamp&&x.ticketId===job.ticketId&&
        x.state==='CREATING_ORDER'&&!x.poId?
        {state:'ORDER_READY',poId:id,poCode:code,
         createNhAttempt:{ticketId:job.ticketId,stamp,status:'CONFIRMED'}}:null);
      if(saved.poId!==id||saved.poCode!==code)
        throw Error('NH đã tạo nhưng phiên AutoTax đổi khi lưu ID. Không gửi lại.');
      if(['DRAFT_SAVED','IMPORTED'].includes(saved.state))
        return {ok:true,poId:id,poCode:code,ticketId:job.ticketId,finalState:saved.state,finalized:true};
      // Fully background: use only data in THIS create-stock-in response.
      // Never show a blank NH to obtain the page's pricing request.
      let finalState=null,finalError='';
      try{
        const pricingInput=globalThis.AutoTaxTendooHeadlessPricing.fromCreatedOrder(po,id);
        const finalized=await aiApiFinalize({headless:true,jobKey:key,userId:uid,mst,
          poId:id,poCode:code,pricingInput},scope);
        if(finalized?.ok)finalState=finalized.state;
        else finalError=String(finalized?.error||'API nền không xác nhận NH.').slice(0,180);
      }catch(error){finalError=redactError(error).slice(0,180)}
      if(finalError){
        await aiModify(key,j=>j.poId===id&&j.state==='ORDER_READY'?{
         diagnostic:'API nền: '+finalError}:null).catch(()=>{});
      }
      return {ok:true,poId:id,poCode:code,ticketId:job.ticketId,
        finalState,finalized:!!finalState,
        ...(finalError?{finalError}:{})};
    }catch(error){
      if(!posted&&attemptedAt){
        await aiModify(key,x=>x.state==='CREATING_ORDER'&&x.createNhAttempt?.stamp===attemptedAt?
          {state:'TICKET_ALL_LINKED',createNhAttempt:null}:null).catch(()=>{});
      }else if(posted){
        // Explicit HTTP 400/422 means Tendoo rejected the create request;
        // unlike a timeout it is safe to let the user finish SKU linking and
        // click the same button again. Never unlock 409/5xx/unknown replies.
        const definite=error?.apiRejected===true&&[400,422].includes(error.httpStatus);
        const pending=await aiModify(key,x=>x.state==='CREATING_ORDER'&&x.createNhAttempt?.stamp===attemptedAt?
          definite?{state:'LINKING_REQUIRED',manualLinkRequired:true,createNhAttempt:null}:
            {createNhAttempt:{...(x.createNhAttempt||{}),status:'UNCONFIRMED'}}:null).catch(()=>{});
        if(!definite&&pending&&scope){
          const recovered=await aiReconcileJob({...pending,key},scope).catch(()=>null);
          if(recovered?.ok&&['DRAFT_SAVED','IMPORTED'].includes(recovered.state))
            return {...recovered,finalState:recovered.state,finalized:true,ticketId:pending.ticketId};
        }
      }
      throw error;
    }finally{aiCreatingNh.delete(key)}
  }

  // R20: Resume a VERIFIED, already-created NH after a prior headless
  // pricing-format rejection. Never POST create-stock-in a second time.
  // User must explicitly click the tracked ticket or Import button to resume.
  const aiResumeRunning=new Set();
  async function aiResumeExistingNH(msg){
    requireServerMutation();
    const key=String(msg.jobKey||''),uid=String(msg.userId||'');
    const mst=String(msg.mst||'').replace(/\D/g,'');
    const signed=(await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id;
    const job=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]?.[key];
    if(!key||!job||signed!==uid||job.userId!==uid||job.mst!==mst||
      !tokenOK(String(job.poId||''))||!String(job.poCode||'')||
      !['ORDER_READY','AWAITING_CONFIRMATION'].includes(job.state)||
      job.apiAttempt||aiResumeRunning.has(key))
      return {ok:false,error:'NH không đủ điều kiện tiếp tục hoặc đã có lệnh ghi; không tạo trùng.'};
    aiResumeRunning.add(key);
    try{
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const auth=await requireFreshAuth();
      const live=await assertVerifiedIdentity({userId:uid,mst},auth);
      assertBatchStore(msg,live);
      if(job.storeId&&job.storeId!==live.storeId||
         job.businessId&&job.businessId!==live.businessId&&job.businessId!==live.activeBusinessId)
        throw Error('Phiếu NH thuộc cửa hàng Tendoo khác.');
      const query=new URLSearchParams({business_id:live.businessId||live.activeBusinessId,
        purchase_order_code:job.poCode,id:job.poId,is_staff:'true',is_updated_price:'false'});
      const order=requireData((await getJson(auth,'GET',PATHS.cancelOrderDetail+'?'+query)).data,
        'existing NH detail');
      if(String(order.id)!==job.poId||String(order.purchase_order_code)!==job.poCode||
         order.business_id&&order.business_id!==live.businessId&&order.business_id!==live.activeBusinessId)
        throw Error('Không xác minh được chính xác NH đã tạo.');
      if(!uninitializedAiOrder(order)){
        const verify=await aiOrderVerify({jobKey:key,userId:uid,mst,quiet:true},{auth,live},order);
        if(verify?.ok&&['DRAFT_SAVED','IMPORTED'].includes(verify.state))
          return {...verify,finalState:verify.state,finalized:true};
        return {ok:false,alreadyChanged:true,error:'NH đã đổi trạng thái; chỉ đối soát, không ghi mới.',
          finalState:verify?.state||''};
      }
      const pricingInput=globalThis.AutoTaxTendooHeadlessPricing.fromCreatedOrder(order,job.poId);
      const outcome=await aiApiFinalize({headless:true,jobKey:key,userId:uid,mst,
        poId:job.poId,poCode:job.poCode,pricingInput},{auth,live},order);
      return outcome?.ok?{ok:true,poId:job.poId,poCode:job.poCode,
         finalState:outcome.state,finalized:true}:
        {ok:false,poId:job.poId,poCode:job.poCode,error:String(outcome?.error||'Không xác minh được NH.'),
         maybeCommitted:outcome?.maybeCommitted===true};
    }finally{aiResumeRunning.delete(key)}
  }

  // TEST28: resolve/create the seller contact for this EXACT AI purchase order.
  // Existing fixed Tendoo contacts API checks all contacts by name/tax before
  // creating, with the user's initiated import as the authorization context.
  const aiSupplierRunning=new Set();
  async function aiResolveSupplier(msg){
    requireServerMutation();
    const key=String(msg.jobKey||''),uid=String(msg.userId||'');
    const mst=String(msg.mst||'').replace(/\D/g,'');
    const active=(await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id;
    if(!key||uid!==active||!/^[0-9a-f-]{36}$/i.test(uid))
      return {ok:false,error:'Phiên AutoTax đã đổi.'};
    if(aiSupplierRunning.has(key))return {ok:false,pending:true,error:'Đang tìm nhà cung cấp.'};
    aiSupplierRunning.add(key);
    try{
      const job=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]?.[key];
      if(!job||job.userId!==uid||job.mst!==mst||!tokenOK(job.poId)||
         !String(job.sellerName||'').trim()||!String(job.sellerMst||'').match(/^(\d{10}|\d{12}|\d{13})$/)||
         !['ORDER_READY','AWAITING_CONFIRMATION'].includes(job.state))
        throw Error('Phiếu AI chưa được xác minh, không tự tạo nhà cung cấp.');
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const auth=await requireFreshAuth();
      const live=await assertVerifiedIdentity({userId:uid,mst},auth);
      if(job.storeId&&job.storeId!==live.storeId||
         job.businessId&&job.businessId!==live.businessId&&job.businessId!==live.activeBusinessId)
        throw Error('Cửa hàng Tendoo đã thay đổi.');
      const supplier=await resolveSupplier(auth,live.businessId||live.activeBusinessId,
        job.sellerMst,job.sellerName,job.tabId,job.invoiceKey,null,{lookupOnly:msg.lookupOnly===true});
      if(!supplier)return {ok:true,missing:true};
      if(normalName(supplier.info.contact_name)!==normalName(job.sellerName))
        return {ok:false,error:'MST có NCC tên khác trên Tendoo; cần xác nhận trước khi chọn.'};
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      // Store the verified first-party supplier ID with THIS AI order. A display
      // name alone is not evidence that Tendoo persisted the correct contact.
      const updated=await aiModify(key,j=>j.poId===job.poId&&j.userId===uid&&j.mst===mst?
        {supplierId:supplier.id,supplierName:supplier.info.contact_name}:null);
      if(String(updated?.supplierId||'')!==String(supplier.id))
        throw Error('Tendoo đã thay đổi phiếu, chưa thể ghép nhà cung cấp.');
      return {ok:true,supplierId:supplier.id,supplierName:supplier.info.contact_name};
    }finally{aiSupplierRunning.delete(key)}
  }
  // TEST28: exact ticket cancellation recorded on Tendoo. Never confuse
  // voucher cancellation with deletion of a paid/inventory purchase order.
  const aiTicketCancelRunning=new Set();
  async function aiCancelTicket(msg){
    requireServerMutation();
    const key=String(msg.jobKey||''),uid=String(msg.userId||'');
    const mst=String(msg.mst||'').replace(/\D/g,'');
    const logged=(await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id;
    if(!key||logged!==uid||!/^[0-9a-f-]{36}$/i.test(uid)||
       !/^(?:\d{10}|\d{12}|\d{13})$/.test(mst))
      throw Error('Phiên AutoTax không hợp lệ.');
    if(msg.confirmCancel!==true)throw Error('Cần xác nhận hủy Ticket.');
    if(aiTicketCancelRunning.has(key)||aiCreatingNh.has(key))throw Error('Ticket đang được xử lý.');
    aiTicketCancelRunning.add(key);
    let sent=false;
    try{
      const jobs=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]||{};
      const job=jobs[key],id=String(job?.ticketId||'');
      if(!job||job.userId!==uid||job.mst!==mst||!aiVoucherId(id)||
         String(msg.confirmTicketId||'')!==id||job.poId||job.createNhAttempt||!aiState.canCancel(job))
        throw Error('Ticket không thuộc đúng hóa đơn hoặc đã tạo phiếu nhập.');
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const auth=await requireFreshAuth();
      const live=await assertVerifiedIdentity({userId:uid,mst},auth);
      if(job.storeId&&job.storeId!==live.storeId||
         job.businessId&&job.businessId!==live.businessId&&job.businessId!==live.activeBusinessId)
        throw Error('Ticket thuộc cửa hàng Tendoo khác.');
      const read=()=>aiFetch(auth,live,'GET',AI_VOUCHERS+'/'+id);
      const data=voucherDetail(await read());
      if(String(data.voucherId||'')!==id)
        throw Error('Tendoo trả ticket không đúng ID.');
      if(ticketHasOrder(data))
        throw Error('Ticket đã có phiếu nhập liên kết; cần hủy phiếu, không hủy ticket.');
      const status=ticketStatus(data);
      if(status==='DELETED'){
        await aiModify(key,j=>j?.ticketId===id&&!j.poId?{state:'CANCELLED',cancelledAt:Date.now(),ticketDeleted:true}:null);
        return {ok:true,cancelled:true,deleted:true,ticketId:id,alreadyDeleted:true};
      }
      if(['CANCEL_UNVERIFIED','CANCEL_PENDING','DELETE_PENDING','DELETE_UNVERIFIED'].includes(job.state))
        return {ok:false,uncertain:true,error:'Lệnh hủy/xóa trước chưa rõ kết quả. Không gửi lại để tránh xóa nhầm.'};
      if(!['CANCELLED','CANCELED'].includes(status)){
        await aiModify(key,j=>{
          if(!j||j.ticketId!==id||!aiState.canOpenTicket(j))
            throw Error('Ticket đã đổi trạng thái, không gửi yêu cầu.');
          return {state:'CANCEL_PENDING',cancelAttemptedAt:Date.now()};
        });
        sent=true;
        const answer=await aiFetch(auth,live,'POST',AI_VOUCHERS+'/canceled',{voucherId:Number(id)});
        const result=voucherDetail(answer);
        if(String(result.voucherId||'')!==id||
          !['CANCELLED','CANCELED'].includes(String(result.status||result.voucherStatus||'').toUpperCase())){
          const verified=voucherDetail(await read());
          if(String(verified.voucherId||'')!==id||
             !['CANCELLED','CANCELED'].includes(String(verified.status||verified.voucherStatus||'').toUpperCase()))
            throw Error('Tendoo chưa xác nhận hủy ticket.');
        }
        await aiModify(key,j=>j?.ticketId===id&&!j.poId?{state:'TICKET_CANCELLED'}:null);
        sent=false;
      }
      // Recorded 2026-11-21: Tendoo requires a distinct POST deleted after canceled.
      // This is still the user's explicit Xóa request for the SAME ticket; no order exists.
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      await aiModify(key,j=>{
        if(!j||j.ticketId!==id||!aiState.canCancel(j)||j.poId)
          throw Error('Ticket đã đổi trước khi xóa.');
        return {state:'DELETE_PENDING',deleteAttemptedAt:Date.now()};
      });
      sent=true;
      const deleted=await aiFetch(auth,live,'POST',AI_VOUCHERS+'/deleted',{voucherId:Number(id)});
      const result=voucherDetail(deleted);
      if(String(result.voucherId||'')!==id||String(result.status||'').toUpperCase()!=='DELETED')
        throw Error('Tendoo chưa xác nhận trạng thái DELETED của ticket.');
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      await aiModify(key,j=>j?.ticketId===id&&!j.poId?{state:'CANCELLED',cancelledAt:Date.now(),ticketDeleted:true}:null);
      return {ok:true,cancelled:true,deleted:true,ticketId:id};
    }catch(error){
      if(sent)await aiModify(key,j=>['DELETE_PENDING','CANCEL_PENDING'].includes(j.state)?
        {state:j.state==='DELETE_PENDING'?'DELETE_UNVERIFIED':'CANCEL_UNVERIFIED',cancelErrorAt:Date.now()}:null).catch(()=>{});
      throw error;
    }finally{aiTicketCancelRunning.delete(key)}
  }
  // AI-ticket purchase orders use the SAME verified unpaid cancellation path
  // as legacy Tendoo imports. The user clicks Xóa; paid orders are never
  // financially reversed by guessing a refund/accounting operation.
  const aiCancelRunning=new Set();
  async function aiCancelOrder(msg){
    requireServerMutation();
    const jobKey=String(msg.jobKey||''),uid=String(msg.userId||''),mst=String(msg.mst||'').replace(/\D/g,'');
    const logged=(await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id;
    if(!jobKey||uid!==logged||!/^[0-9a-f-]{36}$/i.test(uid)||
       !/^(?:\d{10}|\d{12}|\d{13})$/.test(mst))throw Error('Sai phiên AutoTax.');
    if(msg.confirmCancel!==true||msg.confirmAction!=='cancel-unpaid')throw Error('Cần xác nhận hủy phiếu nháp.');
    if(aiCancelRunning.has(jobKey))throw Error('Đang kiểm tra/hủy phiếu, không gửi lần hai.');
    aiCancelRunning.add(jobKey);
    let requested=false;
    try{
      const all=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]||{};
      const job=all[jobKey];
      if(!job||job.userId!==uid||job.mst!==mst||!tokenOK(String(job.poId||''))||
         !String(job.poCode||'')||String(msg.confirmPoCode||'')!==String(job.poCode)||job.state!=='DRAFT_SAVED')
        throw Error('Không khớp đúng phiếu nhập cần hủy.');
      if(job.state==='CANCEL_UNVERIFIED'||job.state==='CANCEL_PENDING')
        throw Error('Lệnh hủy trước chưa được xác minh. Không gửi lại.');
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const auth=await requireFreshAuth();
      const live=await assertVerifiedIdentity({userId:uid,mst},auth);
      if((job.storeId&&job.storeId!==live.storeId)||
         (job.businessId&&job.businessId!==live.businessId&&job.businessId!==live.activeBusinessId))
        throw Error('Đã đổi cửa hàng Tendoo. Không hủy phiếu cửa hàng khác.');
      const params=new URLSearchParams({business_id:live.businessId||live.activeBusinessId,
        purchase_order_code:job.poCode,id:job.poId,is_staff:'true',is_updated_price:'false'});
      const getDetails=()=>getJson(auth,'GET',PATHS.cancelOrderDetail+'?'+params);
      const data=(await getDetails()).data;
      if(!data||String(data.id||'')!==job.poId||
         String(data.purchase_order_code||'')!==job.poCode||
         (data.business_id&&data.business_id!==live.businessId&&data.business_id!==live.activeBusinessId))
        throw Error('Tendoo không xác nhận đúng phiếu/cửa hàng.');
      const state=String(data.purchase_order_status||data.state||'').toLowerCase();
      const payment=String(data.payment_status||data.payment_state||'').toLowerCase();
      if(['canceled','cancelled'].includes(state)){
        if(aiState.cancellationVerified(job,data,false)){
          await aiModify(jobKey,j=>j.poId===job.poId?{state:'CANCELLED',cancelledAt:Date.now()}:null);
          return {ok:true,cancelled:true,state:'CANCELLED'};
        }
        return {ok:false,requiresManualPaidCancel:true,error:'Đã hủy nhưng chưa xác minh chứng từ chi tiền gốc.'};
      }
      if(!['un_paid','unpaid'].includes(payment)||state!=='processing')
        return {ok:false,requiresManualPaidCancel:true,
          error:'Phiếu đã thanh toán hoặc không rõ thanh toán; chỉ hủy bằng thao tác thủ công kiểm tra phiếu chi.'};
      const preview=requireData((await getJson(auth,'GET',
        '/warehouse/v2/purchase-orders/'+job.poId+'/cancel-payment-preview')).data,
        'cancel-payment-preview');
      if(preview.show_payment_handling===true||!Array.isArray(preview.payments)||preview.payments.length)
        return {ok:false,requiresManualPaidCancel:true,error:'Phiếu có chứng từ thanh toán, không tự hủy.'};
      const cash=await activeCashSource(auth,live.activeBusinessId||live.businessId);
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      const fresh=(await getDetails()).data;
      if(String(fresh?.id)!==job.poId||String(fresh.purchase_order_code||'')!==job.poCode||
         fresh.business_id&&![live.businessId,live.activeBusinessId].includes(fresh.business_id)||
         !['un_paid','unpaid'].includes(String(fresh.payment_status||fresh.payment_state||'').toLowerCase())||
         String(fresh.purchase_order_status||'').toLowerCase()!=='processing')
        throw Error('Phiếu/thanh toán thay đổi trước lúc hủy.');
      await aiModify(jobKey,j=>{
        if(!j||j.poId!==job.poId||j.state!=='DRAFT_SAVED')
          throw Error('Phiếu thay đổi khi đặt khóa hủy. Không gửi PATCH.');
        return {state:'CANCEL_PENDING',cancelOriginState:'DRAFT_SAVED',cancelAttemptedAt:Date.now()};
      });
      requested=true;
      await getJson(auth,'PATCH','/warehouse/v2/purchase-orders/'+job.poId+'/cancel',{
        refund_amount:0,save_to_cashbook:true,payment_method_id:cash.id,
        payment_method_name:cash.name,unlink_purchase_invoice:true
      });
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      const check=(await getDetails()).data;
      if(String(check?.id)!==job.poId||String(check.purchase_order_code||'')!==job.poCode||
         check.business_id&&![live.businessId,live.activeBusinessId].includes(check.business_id)||
         !aiState.cancellationVerified(job,check,false))
        throw Error('Tendoo chưa xác nhận phiếu đã hủy; giữ khóa để đối soát.');
      await aiModify(jobKey,j=>j.poId===job.poId?{state:'CANCELLED',cancelledAt:Date.now()}:null);
      return {ok:true,cancelled:true,state:'CANCELLED'};
    }catch(error){
      if(requested)await aiModify(jobKey,j=>j.state==='CANCEL_PENDING'?
        {state:'CANCEL_UNVERIFIED',cancelErrorAt:Date.now()}:null).catch(()=>{});
      throw error;
    }finally{aiCancelRunning.delete(jobKey)}
  }
  // TEST8 reconciliation port: paid AI orders can only cancel the ORIGINAL cash
  // payment after the exact original transaction is verified. No refund fallback.
  async function aiCancelPaidOriginal(msg){
    requireServerMutation();
    const jobKey=String(msg.jobKey||''),uid=String(msg.userId||''),mst=String(msg.mst||'').replace(/\D/g,'');
    const logged=(await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id;
    if(!jobKey||uid!==logged||!/^[0-9a-f-]{36}$/i.test(uid)||
       !/^(?:\d{10}|\d{12}|\d{13})$/.test(mst)||
       msg.confirmAction!=='cancel-paid-original'||msg.confirmCancel!==true)
      throw Error('Chưa có xác nhận hủy phiếu chi gốc.');
    if(aiCancelRunning.has(jobKey))throw Error('Phiếu đang có thao tác hủy; không gửi lặp.');
    aiCancelRunning.add(jobKey);
    let requested=false;
    try{
      const job=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]?.[jobKey];
      if(!job||job.userId!==uid||job.mst!==mst||!tokenOK(job.poId)||
         !String(job.poCode||'')||String(msg.confirmPoCode)!==job.poCode||
         job.state!=='IMPORTED')
        throw Error('Phiếu chưa có bằng chứng đã nhập hàng/đã thanh toán đúng mã.');
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const auth=await requireFreshAuth();
      const live=await assertVerifiedIdentity({userId:uid,mst},auth);
      if(job.storeId&&job.storeId!==live.storeId||
         job.businessId&&job.businessId!==live.businessId&&job.businessId!==live.activeBusinessId)
        throw Error('Cửa hàng Tendoo đã thay đổi.');
      const params=new URLSearchParams({business_id:live.businessId||live.activeBusinessId,
        purchase_order_code:job.poCode,id:job.poId,is_staff:'true',is_updated_price:'false'});
      const details=()=>getJson(auth,'GET',PATHS.cancelOrderDetail+'?'+params);
      const first=requireData((await details()).data,'purchase-orders/detail');
      if(String(first.id)!==job.poId||String(first.purchase_order_code)!==job.poCode||
         first.business_id&&first.business_id!==live.businessId&&first.business_id!==live.activeBusinessId||
         !['completed','complete','inbounded','received','imported','done'].includes(
            String(first.purchase_order_status||first.state||'').toLowerCase()))
        throw Error('Không xác minh được phiếu nhập đã hoàn thành.');
      const preview=requireData((await getJson(auth,'GET',
        '/warehouse/v2/purchase-orders/'+job.poId+'/cancel-payment-preview')).data,'cancel-payment-preview');
      const choice=verifiedCashOriginalCandidate(first,preview);
      if(!choice)return {ok:false,requiresManualPaidCancel:true,
        error:'Đơn không có đúng một chứng từ chi tiền mặt, hoặc đã hoàn/khác tháng; hãy hủy thủ công trên Tendoo.'};
      const cash=await activeCashSource(auth,live.activeBusinessId||live.businessId);
      if(choice.sourceId!==cash.id)return {ok:false,requiresManualPaidCancel:true,
        error:'Phiếu chi gốc không thuộc nguồn tiền mặt mặc định, chỉ hủy thủ công.'};
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      const fresh=requireData((await details()).data,'purchase-orders/detail before cancel');
      const second=verifiedCashOriginalCandidate(fresh,preview);
      if(String(fresh.id)!==job.poId||String(fresh.purchase_order_code)!==job.poCode||
         fresh.business_id&&fresh.business_id!==live.businessId&&fresh.business_id!==live.activeBusinessId||
         !second||second.transactionId!==choice.transactionId||second.amount!==choice.amount||
         second.sourceId!==choice.sourceId)
        throw Error('Phiếu hoặc chứng từ chi đã thay đổi; không hủy.');
      const attemptedAt=Date.now();
      await aiModify(jobKey,j=>{
        if(j.poId!==job.poId||j.poCode!==job.poCode||j.state!=='IMPORTED')
          throw Error('Trạng thái đã đổi; không gửi hủy.');
        return {state:'CANCEL_PENDING',cancelOriginState:'IMPORTED',
          cancelMode:'cancel_original_payment',cancelAttemptedAt:attemptedAt,
          cancelPaymentId:choice.transactionId,cancelSourceId:choice.sourceId,cancelPaymentAmount:choice.amount};
      });
      requested=true;
      // Source-backed TEST8 body, never create a refund voucher.
      await getJson(auth,'PATCH','/warehouse/v2/purchase-orders/'+job.poId+'/cancel',{
        refund_amount:0,save_to_cashbook:true,payment_method_id:choice.sourceId,
        payment_method_name:cash.name,max_refund_amount:choice.amount,
        payment_handling:'cancel_original_payment',save_as_default:true,
        unlink_purchase_invoice:true
      });
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      const verifyParams=new URLSearchParams({id:job.poId,is_staff:'false',is_updated_price:'false'});
      const after=requireData((await getJson(auth,'GET',
        PATHS.orderDetail+'?'+verifyParams)).data,'import-detail after cancel');
      const payment=after.payments?.[0];
      if(String(after.id)!==job.poId||String(after.purchase_order_code)!==job.poCode||
         after.business_id&&after.business_id!==live.businessId&&after.business_id!==live.activeBusinessId||
         !['canceled','cancelled'].includes(String(after.purchase_order_status||after.state||'').toLowerCase())||
         !originalCashPaymentAcknowledged(after)||
         String(payment?.transaction_id)!==choice.transactionId||
         String(payment?.payment_method_id||payment?.payment_source_id)!==choice.sourceId||
         Number(payment?.amount)!==choice.amount)
        throw Error('Tendoo chưa xác minh hủy phiếu chi gốc; giữ khóa không gửi lại.');
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      await aiModify(jobKey,j=>j.poId===job.poId&&j.state==='CANCEL_PENDING'&&
         j.cancelAttemptedAt===attemptedAt?{state:'CANCELLED',cancelledAt:Date.now(),
         tendooPaymentStatus:'payment_cancelled'}:null);
      return {ok:true,cancelled:true,originalPaymentCancelled:true,poId:job.poId};
    }catch(error){
      if(requested)await aiModify(jobKey,j=>j.state==='CANCEL_PENDING'?{
        state:'CANCEL_UNVERIFIED',cancelErrorAt:Date.now()}:null).catch(()=>{});
      throw error;
    }finally{aiCancelRunning.delete(jobKey)}
  }

  // R17API: A separate test build. Same first-party AI ticket -> create-stock-in;
  // after NH exists, run the NATIVE inbound API with live pricing request lines
  // emitted by Tendoo itself (captured only in memory by our bridge).
  const apiFinalizing=new Set();
  const uninitializedAiOrder=order=>
    String(order?.purchase_order_status||'').toLowerCase()==='processing'&&
    ['un_paid','unpaid'].includes(String(order?.payment_status||'').toLowerCase())&&
    (!order?.supplier_id||order.supplier_id==='00000000-0000-0000-0000-000000000000');
  async function aiApiFinalize(msg,verified=null,verifiedOrder=null){
    requireServerMutation();
    const key=String(msg.jobKey||''),uid=String(msg.userId||'');
    const mst=String(msg.mst||'').replace(/\D/g,'');
    const initial=(await chrome.storage.local.get(AI_JOB_STORE))[AI_JOB_STORE]?.[key];
    const headless=msg.headless===true;
    const tabId=headless?(Number.isInteger(initial?.tabId)?initial.tabId:null):Number(msg.tabId);
    const poId=String(initial?.poId||'');
    if(!initial||initial.userId!==uid||initial.mst!==mst||
       !tokenOK(poId)||initial.poCode!==String(msg.poCode||'')||
       (!headless&&initial.tabId!==tabId)||String(msg.poId||'')!==poId||
       !['ORDER_READY','AWAITING_CONFIRMATION'].includes(initial.state)||
       initial.apiAttempt||apiFinalizing.has(key)||
       !globalThis.AutoTaxTendooAiNativeBuild.inputOK(msg.pricingInput,poId))
      return {ok:false,error:'Phiếu NH/API đã chạy hoặc dữ liệu tính giá không khớp. Không gửi lệnh lần hai.'};
    if(!headless){
      const tab=await chrome.tabs.get(tabId).catch(()=>null);
      const tabUrl=tab?.url?new URL(tab.url):null;
      if(!tabUrl||tabUrl.origin!=='https://seller-v3.tendoo.vn'||
        tabUrl.pathname!=='/goods/inventory/import-book'||
        tabUrl.searchParams.get('id')!==poId||
        tabUrl.searchParams.get('po_code')!==initial.poCode)
        return {ok:false,error:'Tab đang mở phiếu NH khác, API nền không tiếp tục.'};
    }
    if(!Number.isSafeInteger(initial.invoiceTotal)||initial.invoiceTotal<=0||
       !['VND','VNĐ'].includes(String(initial.invoiceCurrency||'VND').toUpperCase())||
       !String(initial.sellerName||'').trim()||!
       /^(\d{10}|\d{12}|\d{13})$/.test(String(initial.sellerMst||'')))
      return {ok:false,error:'Thiếu người bán/MST/tổng tiền gốc để thực hiện nhập kho.'};
    apiFinalizing.add(key);
    let putSent=false,lockAt=0;
    try{
      if(!verified)await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      const sessionUser=(await chrome.storage.local.get('autotax_license_session_v1'))
       .autotax_license_session_v1?.user?.id;
      if(sessionUser!==uid)throw Error('Tài khoản AutoTax đã đổi.');
      const auth=verified?.auth||await requireFreshAuth();
      const live=verified?.live||await assertVerifiedIdentity({userId:uid,mst},auth);
      assertAuthUnchanged(auth,live);
      if(initial.businessId&&initial.businessId!==live.businessId&&
          initial.businessId!==live.activeBusinessId||
         initial.storeId&&initial.storeId!==live.storeId)
        throw Error('Cửa hàng Tendoo đã thay đổi.');
      const detailParams=new URLSearchParams({business_id:live.businessId||live.activeBusinessId,
       purchase_order_code:initial.poCode,id:poId,is_staff:'true',is_updated_price:'false'});
      const readDetail=async()=>requireData((await getJson(auth,'GET',
        PATHS.cancelOrderDetail+'?'+detailParams)).data,'Tendoo NH detail');
      const before=verifiedOrder||await readDetail();
      if(String(before.id)!==poId||String(before.purchase_order_code)!==initial.poCode||
         before.business_id&&before.business_id!==live.businessId&&
         before.business_id!==live.activeBusinessId)
        throw Error('Tendoo không trả đúng mã NH hoặc cửa hàng.');
      if(!uninitializedAiOrder(before))
        throw Error('NH đã được lưu/chốt hoặc thay đổi từ trước. Chỉ đọc trạng thái, không ghi đè.');
      await progress(tabId,initial.invoiceKey,'API nền: đang tìm NCC theo tên/MST…');
      const supplier=await resolveSupplier(auth,live.businessId||live.activeBusinessId,
        initial.sellerMst,initial.sellerName,tabId,initial.invoiceKey);
      if(!supplier||!tokenOK(supplier.id))throw Error('Không xác minh được NCC Tendoo.');
      await progress(tabId,initial.invoiceKey,'API nền: Tendoo đang tính giá phiếu '+initial.poCode+'…');
      const original=globalThis.AutoTaxTendooAiNativeBuild.makeCalculation(msg.pricingInput,supplier);
      const priced=await getJson(auth,'POST',PATHS.aiNativePricing,original);
      const total=Number(priced?.data?.price_info?.total_amount_final);
      const equal=Number.isSafeInteger(total)&&total===initial.invoiceTotal;
      const cash=equal?await activeCashSource(auth,live.businessId||live.activeBusinessId):null;
      const prepared=globalThis.AutoTaxTendooAiNativeBuild.makeInbound({
       input:msg.pricingInput,calculated:priced,supplier,issuedAt:msg.pricingInput.created_po_at,
       cash,invoiceTotal:initial.invoiceTotal});
      // The user asked not to re-check/modify Tendoo VAT. The first-party
      // pricing response is used directly, without a separate VAT decision.
      await progress(tabId,initial.invoiceKey,
        'API nền: đối chiếu tổng '+prepared.actual.toLocaleString('vi-VN')+'đ với hóa đơn '+
        prepared.expected.toLocaleString('vi-VN')+'đ; '+
        (prepared.complete?'sẽ nhập hàng.':'lệch tiền, sẽ lưu nháp.'));
      await assertVerifiedIdentity({userId:uid,mst},auth,live);
      const pre=await getJson(auth,'POST',PATHS.aiNativePrecheck,prepared.precheck);
      if(pre?.data?.has_negative_quantity_stock!==false)
        throw Error('Tendoo chưa xác nhận an toàn tồn kho qua precheck.');
      const fresh=await readDetail();
      if(String(fresh.id)!==poId||String(fresh.purchase_order_code)!==initial.poCode||
         !uninitializedAiOrder(fresh)||
         fresh.business_id&&![live.businessId,live.activeBusinessId].includes(fresh.business_id))
        throw Error('Phiếu NH đã thay đổi trước lệnh API. Không ghi đè.');
      const stamp=Date.now();
      const locked=await aiModify(key,j=>j.poId===poId&&j.poCode===initial.poCode&&
         j.userId===uid&&['ORDER_READY','AWAITING_CONFIRMATION'].includes(j.state)&&!j.apiAttempt?{
         state:'AWAITING_CONFIRMATION',supplierId:supplier.id,supplierName:supplier.info.contact_name,
         intent:prepared.complete?'IMPORT':'DRAFT',apiAttempt:{stamp,state:'PENDING',poId}
       }:null);
      if(locked.apiAttempt?.stamp!==stamp)throw Error('Có tác vụ khác đã bắt đầu ghi NH.');
      lockAt=stamp;
      await progress(tabId,initial.invoiceKey,'API nền: gửi '+
        (prepared.complete?'NHẬP HÀNG':'LƯU NHÁP')+' cho phiếu '+initial.poCode+'…');
      // This is the only non-idempotent native PUT. Journal BEFORE sending.
      assertAuthUnchanged(auth,live);
      putSent=true;
      const out=await getJson(auth,'PUT',PATHS.aiNativeInbound+'/'+poId,prepared.body);
      if(out?.success!==true||String(out.data?.id||poId)!==poId)
        throw Error('Tendoo không xác nhận PUT đúng phiếu NH.');
      await aiModify(key,j=>j.apiAttempt?.stamp===stamp?{
       apiAttempt:{stamp,state:'SENT',poId}}:null);
      const observed=await aiOrderVerify({jobKey:key,userId:uid,mst,quiet:headless},{auth,live});
      if(!observed?.ok||!['DRAFT_SAVED','IMPORTED'].includes(observed.state))
        throw Error('Tendoo nhận PUT nhưng chưa xác minh trạng thái sau khi lưu. KHÔNG gửi lại.');
      return {ok:true,state:observed.state,poId,poCode:initial.poCode,
       amount:prepared.actual,difference:prepared.actual-prepared.expected};
    }catch(error){
      const diagnostic=redactError(error).slice(0,190);
      if(lockAt){
       const pending=await aiModify(key,j=>j.apiAttempt?.stamp===lockAt&&
        ['AWAITING_CONFIRMATION','COMPLETE_UNVERIFIED'].includes(j.state)?{
        state:putSent?'COMPLETE_UNVERIFIED':'ORDER_READY',diagnostic,
        intent:putSent?j.intent:null,
        apiAttempt:putSent?{...j.apiAttempt,state:'UNCERTAIN'}:null}:null).catch(()=>{});
       if(['IMPORTED','DRAFT_SAVED'].includes(pending?.state))
        return {ok:true,state:pending.state,poId,poCode:initial.poCode};
       if(putSent){
        const reported=await aiOrderVerify({jobKey:key,userId:uid,mst,quiet:headless}).catch(()=>null);
        if(reported?.ok&&['IMPORTED','DRAFT_SAVED'].includes(reported.state))
         return {ok:true,state:reported.state,poId,poCode:initial.poCode};
       }
      }else{
       await aiModify(key,j=>j.poId===poId&&j.state==='ORDER_READY'?{
        diagnostic:'API nền: '+diagnostic}:null).catch(()=>{});
      }
      return {ok:false,error:diagnostic,maybeCommitted:putSent};
    }finally{apiFinalizing.delete(key)}
  }

  async function readAiOrder(auth,live,job){
    const params=new URLSearchParams({business_id:live.businessId||live.activeBusinessId,
      purchase_order_code:job.poCode,is_staff:'true',is_updated_price:'false'});
    if(job.poId)params.set('id',job.poId);
    const detail=(await getJson(auth,'GET',PATHS.cancelOrderDetail+'?'+params)).data;
    if(!detail||String(detail.purchase_order_code||'')!==job.poCode)return null;
    const sameBusiness=!!detail.business_id&&[live.businessId,live.activeBusinessId].includes(detail.business_id);
    if(job.poId)return String(detail.id||'')===job.poId&&(!detail.business_id||sameBusiness)?detail:null;
    // Code-only lookup is used only for the exact code from the voucher.
    // Require the server to return both the real UUID and its business.
    return sameBusiness&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(detail.id||''))&&
      detail.id!=='00000000-0000-0000-0000-000000000000'?detail:null;
  }

  async function aiReconcileJob(job,verified,knownVoucher=null){
    const {auth,live}=verified;
    const key=job.key;
    const message={jobKey:key,userId:job.userId,mst:job.mst,quiet:true};
    if(!aiStoreMatches(job,live))return {ok:false};
    if(job.poId)return aiOrderVerify(message,verified);
    const ticketId=aiVoucherId(job.ticketId);
    if(!ticketId)return {ok:false};
    const reply=knownVoucher||await aiFetch(auth,live,'GET',AI_VOUCHERS+'/'+ticketId);
    const detail=voucherDetail(reply);
    if(String(detail.voucherId||'')!==ticketId)return {ok:false};
    const reference=aiState.ticketOrder(detail);
    if(reference){
      const order=await readAiOrder(auth,live,reference);
      if(!order)return {ok:false};
      const id=String(order.id);
      const recovered=await aiModify(key,x=>{
        assertAuthUnchanged(auth,live);
        if(String(x.ticketId)!==ticketId||x.poId||x.state==='CANCELLED')return null;
        return {state:'ORDER_READY',poId:id,poCode:reference.poCode,
          createNhAttempt:{...x.createNhAttempt,ticketId,status:'CONFIRMED'}};
      });
      if(recovered.poId!==id||recovered.poCode!==reference.poCode)return {ok:false};
      return aiOrderVerify(message,verified,order);
    }
    // A voucher referencing an order but lacking exact searchable identity
    // must remain locked, even if the link or cancellation status changed.
    if(ticketHasOrder(detail))return {ok:false};
    const state=ticketStatus(detail);
    if(!job.createNhAttempt&&['CANCELED','CANCELLED','DELETED'].includes(state)){
      const record=await aiModify(key,x=>{
        assertAuthUnchanged(auth,live);
        if(String(x.ticketId)!==ticketId||x.poId||x.createNhAttempt||x.state==='CANCELLED')return null;
        if(state==='DELETED')return {state:'CANCELLED',cancelledAt:Date.now(),ticketDeleted:true};
        if(['DELETE_PENDING','DELETE_UNVERIFIED'].includes(x.state))return null;
        return {state:'TICKET_CANCELLED'};
      });
      return {ok:true,state:record.state};
    }
    const link=ticketLink(detail);
    if(link&&!job.createNhAttempt){
      const record=await recordTicketLink(key,job.ticketId,link,verified);
      return {ok:true,state:record.state};
    }
    return {ok:true,state:job.state};
  }

  const aiReadbacks=new Map();
  async function aiReconcileJobs(msg){
    const uid=String(msg.userId||''),mst=String(msg.mst||'');
    const active=async()=>(await chrome.storage.local.get('autotax_license_session_v1')).autotax_license_session_v1?.user?.id;
    if(!uid||uid!==await active())return {ok:false,error:'Tài khoản AutoTax đã đổi.'};
    globalThis.AutoTaxTendooIdentity.scope(uid,mst);
    const legacyKeys=msg.legacyKeys??[];
    if(!Array.isArray(msg.jobKeys)||msg.jobKeys.length>100||!Array.isArray(legacyKeys)||legacyKeys.length>100)
      return {ok:false,error:'Danh sách phiếu đối soát không hợp lệ.'};
    const journal=await globalThis.AutoTaxAiJournal.read();
    const keys=[...new Set(msg.jobKeys)].filter(key=>typeof key==='string'&&key.length<=1000&&
      journal[key]?.userId===uid&&journal[key].mst===mst&&journal[key].state!=='CANCELLED'&&
      (journal[key].poId||journal[key].ticketId));
    const work=keys.map(key=>({key}));
    for(const key of new Set(legacyKeys)){
      if(typeof key==='string'&&key&&key.length<=320)work.push({key,legacy:true});
    }
    if(!work.length)return {ok:true,checked:0,failed:0};
    const auth=await requireFreshAuth(),live=await assertVerifiedIdentity({userId:uid,mst},auth);
    let index=0,checked=0,failed=0;
    await Promise.all(Array.from({length:Math.min(3,work.length)},async()=>{
      while(index<work.length){
        const {key,legacy}=work[index++];
        try{
          if(uid!==await active())throw Error('Tài khoản AutoTax đã đổi.');
          assertAuthUnchanged(auth,live);
          const readKey=legacy?[uid,mst,key].join('::'):key;
          let task=aiReadbacks.get(readKey);
          if(!task){
            const request=legacy?onAction({type:'autotax-tendoo-order-status',userId:uid,mst,invoiceKey:key},
              {url:chrome.runtime.getURL('index.html')},{auth,live}):
              aiReconcileJob({...journal[key],key},{auth,live});
            task=request.finally(()=>aiReadbacks.delete(readKey));
            aiReadbacks.set(readKey,task);
          }
          if((await task)?.ok)checked++;else failed++;
        }catch{failed++;}
      }
    }));
    return {ok:true,checked,failed};
  }

  async function aiOrderVerify(msg,verified=null,provenDetail=null){
    // Read-only audit of the SAME authenticated Tendoo store; no invoice
    // state is inferred from a mere click or a browser URL.
    const uid=String((await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id||'');
    const mst=String(msg.mst||'').replace(/\D/g,'');
    if(!uid||uid!==String(msg.userId||''))
      return {ok:false,error:'Phiên AutoTax đã đổi; không kiểm tra phiếu khác tài khoản.'};
    globalThis.AutoTaxTendooIdentity.scope(uid,mst);
    const jobsKey='autotax_ai_ticket_jobs_v1';
    const jobs=(await chrome.storage.local.get(jobsKey))[jobsKey]||{};
    const requested=String(msg.jobKey||'');
    const job=jobs[requested];
    if(!job||job.userId!==uid||job.mst!==mst||job.state==='CANCELLED'||!tokenOK(String(job.poId||''))||
       !String(job.poCode||''))return {ok:false,error:'Chưa có phiếu AI phù hợp cần xác minh.'};
    const auth=verified?.auth||await requireFreshAuth();
    const live=verified?.live||await assertVerifiedIdentity({userId:uid,mst},auth);
    if(!aiStoreMatches(job,live))return {ok:false,error:'Phiếu thuộc cửa hàng Tendoo khác.'};
    const detail=provenDetail||await readAiOrder(auth,live,job);
    if(!detail)return {ok:false,error:'Tendoo không trả đúng phiếu/cửa hàng; chưa cập nhật trạng thái.'};
    const status=String(detail.purchase_order_status||detail.state||'').trim().toLowerCase();
    const payment=String(detail.payment_status||detail.payment_state||'').trim().toLowerCase();
    const canceled=['canceled','cancelled'].includes(status);
    let cancellationDetail=detail;
    if(canceled&&payment==='payment_cancelled'&&!originalCashPaymentAcknowledged(detail)){
      const params=new URLSearchParams({id:job.poId,is_staff:'false',is_updated_price:'false'});
      const full=(await getJson(auth,'GET',PATHS.orderDetail+'?'+params).catch(()=>null))?.data;
      if(full&&String(full.id||'')===job.poId&&String(full.purchase_order_code||'')===job.poCode&&
         (!full.business_id||[live.businessId,live.activeBusinessId].includes(full.business_id)))
        cancellationDetail=full;
    }
    // TEST28-R2: Nov 21 recording shows AI create-stock-in already returns
    // processing/un_paid but supplier_id=0000; that is NOT a saved draft.
    // Native inbound PUT is a separate first-party action and may persist
    // is_debit=true even after the user saves a draft. Supplier evidence
    // distinguishes the server-persisted draft from a newly created order.
    const observedDraft=globalThis.AutoTaxTendooOrderState.classify(detail,'DRAFT');
    const observedImport=globalThis.AutoTaxTendooOrderState.classify(detail,'IMPORT');
    // GET purchase-orders/detail after the native NH save is the only
    // authoritative persistence evidence. A nonzero VAT source cannot be
    // classified as success with a blank/zero VAT total. Same for a wrong
    // supplier name, even if Tendoo returned a successful HTTP status.
    // Tendoo calculates line VAT automatically. The addon must not reject
    // an otherwise persisted NH on a separate inferred VAT heuristic.
    // Financial safety remains: verify exact NH, supplier, state and total.
    const vatPersisted=true;
    const sellerMatches=normalName(detail.supplier_info?.contact_name||'')===
      normalName(job.sellerName||'')&&!!String(job.sellerName||'').trim();
    const observedSupplier=String(detail.supplier_id||detail.contact_id||'');
    const supplierIdMatches=tokenOK(observedSupplier)&&
      String(detail.supplier_info?.id||observedSupplier)===observedSupplier;
    // A user may select a different valid contact manually. The verified
    // Tendoo supplier name and MST take precedence over a stale cached ID.
    const recordedTax=onlyDigits(detail.supplier_info?.billing_info?.tax_code||
      detail.supplier_info?.tax_code||'');
    const taxMatches=!recordedTax||recordedTax===onlyDigits(job.sellerMst||'');
    const supplierPersisted=sellerMatches&&supplierIdMatches&&taxMatches;
    const draftVerified=observedDraft.state==='DRAFT_SAVED'&&vatPersisted&&supplierPersisted;
    const importVerified=observedImport.state==='IMPORTED'&&vatPersisted&&supplierPersisted;
    const money=globalThis.AutoTaxTendooMoneyR8;
    const amount=money?.decide(job.invoiceTotal,detail.price_snapshot?.total_amount_final??detail.total_amount);
    const amountDifference=amount?.ok?amount.difference:null;
    let state=job.state;
    const cancellationPending=['CANCEL_PENDING','CANCEL_UNVERIFIED'].includes(state);
    if(canceled){
      const original=cancellationDetail.payments?.[0];
      const proof=originalCashPaymentAcknowledged(cancellationDetail)&&
        (!job.cancelPaymentId||String(original?.transaction_id)===job.cancelPaymentId&&
          String(original?.payment_method_id||original?.payment_source_id)===job.cancelSourceId&&
          Number(original?.amount)===job.cancelPaymentAmount);
      state=aiState.cancellationVerified(job,detail,proof)?
        'CANCELLED':'CANCEL_UNVERIFIED';
    }else if(!cancellationPending){
      if(importVerified)state='IMPORTED';
      else if(draftVerified)state='DRAFT_SAVED';
      else if(['DRAFT','IMPORT'].includes(job.intent)&&
              ['ORDER_READY','AWAITING_CONFIRMATION','COMPLETE_UNVERIFIED'].includes(state))
        state='COMPLETE_UNVERIFIED';
    }
    // Unknown statuses are never promoted to green, even after HTTP 200.
    // Save diagnostic fields only; never persist raw Tendoo JSON or secrets.
    if(!verified)await assertVerifiedIdentity({userId:uid,mst},auth,live);
    const active=(await chrome.storage.local.get('autotax_license_session_v1')).autotax_license_session_v1?.user?.id;
    if(active!==uid)return {ok:false,error:'Tài khoản AutoTax đã đổi.'};
    assertAuthUnchanged(auth,live);
    const {applied}=await globalThis.AutoTaxAiJournal.update(requested,current=>
     current?.userId===uid&&current.poId===job.poId&&current.state===job.state&&
     current.updatedAt===job.updatedAt&&current.checkedAt===job.checkedAt&&
     current.apiAttempt?.stamp===job.apiAttempt?.stamp&&current.cancelAttemptedAt===job.cancelAttemptedAt?{
      ...current,state,checkedAt:Date.now(),storeId:live.storeId,businessId:live.businessId,
      ...(state==='IMPORTED'?{intent:'IMPORT'}:state==='DRAFT_SAVED'?{intent:'DRAFT'}:{}),
      ...(['DRAFT_SAVED','IMPORTED','CANCELLED'].includes(state)?{diagnostic:''}:{}),
      ...(state==='CANCELLED'?{cancelledAt:current.cancelledAt||Date.now()}:{}),
      checkedStatus:status.slice(0,60),checkedPayment:payment.slice(0,60),
      vatReviewNeeded:false,supplierReviewNeeded:!supplierPersisted,
      ...(supplierPersisted?{supplierId:observedSupplier,supplierName:String(detail.supplier_info?.contact_name||'')}:{}),
      amountDifference,invoiceTotal:Number.isSafeInteger(job.invoiceTotal)?job.invoiceTotal:null,
      tendooTotal:amount?.ok?amount.tendoo:null}:null);
    if(!applied)return {ok:false,error:'Phiếu thay đổi khi kiểm tra; không ghi đè trạng thái.'};
    // A confirmed draft is reopened as the exact NH detail, with a one-time
    // comparison popup sourced from the verified server snapshot. Never
    // redirect on a click alone; require persisted supplier + VAT proof.
    if(!msg.quiet&&state==='DRAFT_SAVED'&&job.state!=='DRAFT_SAVED'&&Number.isInteger(job.tabId)){
     const tab=await chrome.tabs.get(job.tabId).catch(()=>null);
     if(tab&&new URL(tab.url||'https://invalid.invalid').origin==='https://seller-v3.tendoo.vn'){
      const url=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');
      url.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',
       id:job.poId,po_code:job.poCode}).toString();
      if(amount?.ok&&amount.difference!==0){
       await chrome.storage.session.set({['autotax_ai_notice_tab_'+tab.id]:{
        code:'DRAFT_MISMATCH',poId:job.poId,poCode:job.poCode,
        invoiceTotal:amount.invoice,tendooTotal:amount.tendoo,
        at:Date.now()}}).catch(()=>{});
      }
      const current=new URL(tab.url);
      if(current.pathname!==url.pathname||current.searchParams.get('id')!==job.poId||
         current.searchParams.get('po_code')!==job.poCode)
        void chrome.tabs.update(tab.id,{url:url.href,active:true}).catch(()=>{});
      else void chrome.tabs.update(tab.id,{active:true}).catch(()=>{});
     }
    }
    if(!msg.quiet&&state==='IMPORTED'&&job.state!=='IMPORTED'&&Number.isInteger(job.tabId)&&
       (await chrome.storage.local.get('autotax_tendoo_open_completed_v1')).autotax_tendoo_open_completed_v1!==false){
     const tab=await chrome.tabs.get(job.tabId).catch(()=>null);
     if(tab&&new URL(tab.url||'https://invalid.invalid').origin==='https://seller-v3.tendoo.vn')
      void chrome.tabs.update(tab.id,{url:(()=>{const u=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');
       u.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',
        id:job.poId,po_code:job.poCode}).toString();return u.href})(),active:true}).catch(()=>{});
    }
    return {ok:true,state,status,payment,poId:job.poId,poCode:job.poCode,
     invoiceTotal:Number.isSafeInteger(job.invoiceTotal)?job.invoiceTotal:null,
     tendooTotal:amount?.ok?amount.tendoo:null,amountDifference};
  }

  async function onAction(msg,sender,readback=null){
    if(msg.type==='autotax-demo-tendoo-watch-bootstrap'){
      const tabId=sender?.tab?.id;
      if(!Number.isInteger(tabId)||
         !String(sender.url||'').startsWith(AUTH_ORIGIN+'/goods/inventory/import-book')||
         String(sender.url||'').includes('dialog=ImportBookDetails'))return {ok:false};
      const entry=(await chrome.storage.session.get('autotax_demo_tendoo_watch_'+tabId))
        ['autotax_demo_tendoo_watch_'+tabId];
      const uid=String((await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1?.user?.id||'');
      if(!entry||entry.userId!==uid||Date.now()-entry.createdAt>15*60*1000)return {ok:false};
      return {ok:true,invoiceKey:entry.invoiceKey,
        last:(await chrome.storage.session.get('autotax_demo_tendoo_watch_progress_'+tabId))
          ['autotax_demo_tendoo_watch_progress_'+tabId]||null};
    }
    if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('index.html')))
      throw Error('Chỉ Side Panel AutoTax mới được yêu cầu nhập kho.');
    if(msg.type==='autotax-tendoo-entitlement-check')
      return globalThis.AutoTaxTendooFeatureGate.check(String(msg.userId||''),String(msg.mst||''));
    if(msg.type==='autotax-tendoo-product-api-start'){
      requireServerMutation();
      globalThis.AutoTaxTendooIdentity.scope(String(msg.userId||''),String(msg.mst||''));
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(String(msg.userId||''),String(msg.mst||''));
      return productEngine.start(msg);
    }
    if(msg.type==='autotax-tendoo-product-api-status')return productEngine.status();
    if(msg.type==='autotax-tendoo-product-api-resume'){
      requireServerMutation();
      return productEngine.resume(msg);
    }
    if(msg.type==='autotax-tendoo-api-status'){
      let connected=false;
      try{connected=!!(await requireFreshAuth())}catch{}
      return {ok:true,connected};
    }
    if(msg.type==='autotax-tendoo-api-timings'){
      const key='autotax_tendoo_timings_v12425';
      return {ok:true,records:(await chrome.storage.session.get(key))[key]||[]};
    }
    if(msg.type==='autotax-tendoo-identity-verify'||msg.type==='autotax-tendoo-identity-bind'){
      const uid=String((await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1?.user?.id||'');
      if(!uid||uid!==String(msg.userId||''))
        return {ok:false,code:'AUTOTAX_CHANGED',error:'Phiên AutoTax đã đổi. Hãy đăng nhập lại.'};
      const mst=String(msg.mst||''),provided=String(msg.phone||'');
      // Scope validation rejects malformed user/MST before a network request.
      globalThis.AutoTaxTendooIdentity.scope(uid,mst);
      const live=await liveIdentity();
      if(msg.type==='autotax-tendoo-identity-bind'){
        if(!globalThis.AutoTaxTendooIdentity.phone(provided))
          return {ok:false,code:'INVALID_PHONE',error:'Hãy nhập SĐT Tendoo hợp lệ để cập nhật.'};
        return globalThis.AutoTaxTendooIdentity.save(uid,mst,provided,live,live.activeBusinessId,String(msg.name||''));
      }
      return globalThis.AutoTaxTendooIdentity.verify(uid,mst,live,live.activeBusinessId,provided);
    }
    if(msg.type==='autotax-ai-api-finalize')return aiApiFinalize(msg);
    if(msg.type==='autotax-ai-headless-start')return aiHeadlessStart(msg);
    if(msg.type==='autotax-ai-create-nh')return aiCreateNH(msg);
    if(msg.type==='autotax-ai-resume-existing-nh')return aiResumeExistingNH(msg);
    if(msg.type==='autotax-ai-supplier-resolve')return aiResolveSupplier(msg);
    if(msg.type==='autotax-ai-ticket-cancel')return aiCancelTicket(msg);
    if(msg.type==='autotax-ai-order-cancel')return aiCancelOrder(msg);
    if(msg.type==='autotax-ai-order-cancel-paid-original')return aiCancelPaidOriginal(msg);
    if(msg.type==='autotax-ai-ticket-check')return aiTicketCheck(msg);
    if(msg.type==='autotax-ai-ticket-recheck')return aiTicketCheck(msg);
    if(msg.type==='autotax-ai-order-verify')return aiOrderVerify(msg);
    if(msg.type==='autotax-ai-reconcile-jobs')return aiReconcileJobs(msg);
    if(msg.type==='autotax-tendoo-order-status'||msg.type==='autotax-tendoo-cancel-preview'||
       msg.type==='autotax-tendoo-cancel-unpaid'||
       msg.type==='autotax-tendoo-cancel-paid-original'){
      const uid=String((await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1?.user?.id||'');
      const mst=String(msg.mst||''),invoiceKey=String(msg.invoiceKey||'');
      if(!uid||uid!==String(msg.userId||'')||!invoiceKey||invoiceKey.length>320)
        return {ok:false,error:'Phiên AutoTax hoặc hóa đơn không hợp lệ.'};
      globalThis.AutoTaxTendooIdentity.scope(uid,mst);
      const rowKey=[uid,mst,invoiceKey].join('::');
      const mutating=['autotax-tendoo-cancel-unpaid','autotax-tendoo-cancel-paid-original'].includes(msg.type);
      if(mutating){
        requireServerMutation();
        await globalThis.AutoTaxTendooFeatureGate.requirePermission(uid,mst);
      }
      // Acquire synchronously before the first awaited receipt read.
      if(mutating){
        if(inProgressInvoice.has(rowKey))return {ok:false,error:'Phiếu đang được xử lý; không thể hủy lần nữa.'};
        inProgressInvoice.add(rowKey);
      }
      try{
      const stateKey='autotax_demo_tendoo_draft_state_v10';
      const all=(await chrome.storage.local.get(stateKey))[stateKey]||{};
      const receipt=all[rowKey];
      if(!receipt||!['DRAFT_SAVED','IMPORT_COMPLETED','COMMIT_UNCONFIRMED','COMMIT_PENDING',
         'CANCEL_PENDING','CANCEL_UNCONFIRMED'].includes(receipt.state)||
         !tokenOK(receipt.poId)||!String(receipt.poCode||'').trim())
        return {ok:false,error:'Không có phiếu nhập đã xác minh cần hủy.'};
      if(inProgressInvoice.has(rowKey)&&!mutating)return {ok:false,error:'Phiếu đang xử lý; đợi kết quả trước khi kiểm tra hủy.'};
      const auth=readback?.auth||await requireFreshAuth();
      const live=readback?.live||await assertVerifiedIdentity({userId:uid,mst},auth);
      // Legacy v1.2.4.24 receipts have no store identity. Cannot safely
      // attribute them to the currently selected Tendoo store automatically.
      if(!receipt.accountId||!receipt.storeId||
         receipt.accountId!==live.accountId||receipt.storeId!==live.storeId||
         (receipt.businessId&&live.businessId&&receipt.businessId!==live.businessId))
        return {ok:false,error:'Phiếu thuộc phiên/cửa hàng khác hoặc chưa ghi định danh Tendoo. Mở Tendoo kiểm tra thủ công.'};
      // Exact GET request recorded after a Tendoo cancellation on 12/11:
      // /warehouse/v2/purchase-orders/detail with business_id, code and UUID.
      const params=new URLSearchParams({business_id:live.businessId||live.activeBusinessId,
        purchase_order_code:receipt.poCode,id:receipt.poId,is_staff:'true',is_updated_price:'false'});
      const detail=(await getJson(auth,'GET',PATHS.cancelOrderDetail+'?'+params)).data;
      if(!detail||String(detail.id||'')!==receipt.poId||
         String(detail.purchase_order_code||'')!==receipt.poCode)
        return {ok:false,error:'Không xác minh được đúng mã NH trên Tendoo.'};
      if(detail.business_id&&live.businessId&&detail.business_id!==live.businessId)
        return {ok:false,error:'Phiếu nhập thuộc doanh nghiệp Tendoo khác.'};
      const status=String(detail.purchase_order_status||detail.state||'').trim().toLowerCase();
      const cancelled=['canceled','cancelled'].includes(status);
      if(cancelled){
        // A canceled purchase order does NOT prove the original CASH OUT voucher
        // is canceled. The recorded create_refund flow also returns cancelled,
        // refund_state=refund and a positive refund_amount, leaving two vouchers.
        // Keep paid/unknown orders locked until the ORIGINAL VOUCHER has been
        // independently verified, not just until purchase_order_status changes.
        const originalDraft=receipt.state==='DRAFT_SAVED'||
          (CANCEL_UNCERTAIN.has(receipt.state)&&receipt.cancelOriginState==='DRAFT_SAVED');
        const noPayment=String(detail.payment_status||detail.payment_state||'').toLowerCase();
        const refundState=String(detail.refund_state||'').toLowerCase();
        const refundAmount=Number(detail.refund_amount||0);
        const refunded=refundState==='refund'||refundState==='refunded'||
          (Number.isFinite(refundAmount)&&refundAmount>0);
        const verifiedUnpaid=originalDraft&&['un_paid','unpaid'].includes(noPayment)&&
          Number.isFinite(refundAmount)&&refundAmount===0&&!refunded;
        const completedOrigin=receipt.state==='IMPORT_COMPLETED'||
          (CANCEL_UNCERTAIN.has(receipt.state)&&receipt.cancelOriginState==='IMPORT_COMPLETED');
        const paidOriginalAcknowledged=completedOrigin&&originalCashPaymentAcknowledged(detail);
        if(!verifiedUnpaid&&!paidOriginalAcknowledged){
          return {ok:true,cancelled:true,paymentVerificationRequired:true,
            refundDetected:refunded,poId:receipt.poId,poCode:receipt.poCode,
            status:status.slice(0,30),
            note:refunded?'Tendoo ghi nhận hoàn tiền. Phiếu chi gốc chưa được xác nhận hủy; chưa mở khóa nhập lại.':
              'Tendoo đã hủy phiếu nhập, nhưng chưa có bằng chứng hủy phiếu chi gốc. Chưa mở khóa nhập lại.'};
        }
        // Only a confirmed UNPAID DRAFT is eligible for immediate unlock.
        await assertVerifiedIdentity({userId:uid,mst},auth,live);
        const active=(await chrome.storage.local.get('autotax_license_session_v1'))
          .autotax_license_session_v1?.user?.id;
        if(active!==uid)throw Error('Phiên AutoTax đã đổi; chưa mở khóa nhập hàng.');
        await updateReceipt(rowKey,current=>{
          assertAuthUnchanged(auth,live);
          if(current?.poId!==receipt.poId||current?.poCode!==receipt.poCode||
             (inProgressInvoice.has(rowKey)&&!mutating))
            throw Error('Phiếu đã thay đổi trong lúc xác minh; chưa mở khóa nhập hàng.');
          return {...current,state:'IMPORT_CANCELED',cancelledAt:Date.now(),
            cancelledPoId:receipt.poId,cancelledPoCode:receipt.poCode};
        });
        return {ok:true,cancelled:true,originalPaymentCancelled:paidOriginalAcknowledged,
          poId:receipt.poId,poCode:receipt.poCode,status:status.slice(0,30)};
      }
      if(mutating&&msg.type==='autotax-tendoo-cancel-paid-original'){
        if(receipt.state!=='IMPORT_COMPLETED'||
           msg.confirmCancel!==true||String(msg.confirmPoCode||'')!==receipt.poCode||
           msg.confirmAction!=='cancel-paid-original')
          return {ok:false,error:'Chỉ hủy phiếu đã nhập, đúng mã NH và đã xác nhận lựa chọn Hủy phiếu chi gốc.'};
        const preview=requireData((await getJson(auth,'GET',
          '/warehouse/v2/purchase-orders/'+receipt.poId+'/cancel-payment-preview')).data,'cancel-payment-preview');
        const choice=verifiedCashOriginalCandidate(detail,preview);
        if(!choice)return {ok:false,requiresManualPaidCancel:true,
          error:'Thanh toán không phải một phiếu chi tiền mặt đầy đủ, có nhiều nguồn tiền, khác tháng hoặc đã hoàn trước đó. Mở Tendoo để hủy thủ công.'};
        // A fund source belongs to one business. Never select a new/different
        // payment source for an already settled original voucher.
        const cash=await activeCashSource(auth,live.activeBusinessId||live.businessId);
        if(choice.sourceId!==cash.id) return {ok:false,requiresManualPaidCancel:true,
          error:'Phiếu chi gốc không dùng nguồn Tiền mặt mặc định của cửa hàng. Hủy thủ công trên Tendoo.'};
        await assertVerifiedIdentity({userId:uid,mst},auth,live);
        // Fresh read immediately before the durable financial mutation. A paid
        // purchase may have been refunded, moved or canceled after the preview.
        const refreshed=requireData((await getJson(auth,'GET',
          PATHS.cancelOrderDetail+'?'+params)).data,'purchase-orders/detail before cancel');
        if(String(refreshed.id||'')!==receipt.poId||
           String(refreshed.purchase_order_code||'')!==receipt.poCode||
           (refreshed.business_id&&live.businessId&&refreshed.business_id!==live.businessId)||
           !verifiedCashOriginalCandidate(refreshed,preview)||
           String(refreshed.purchase_order_status||'').toLowerCase()==='cancelled')
          throw Error('Phiếu hoặc thanh toán Tendoo đã thay đổi trước lúc hủy. Không gửi lệnh.');
        await assertVerifiedIdentity({userId:uid,mst},auth,live);
        const attemptedAt=Date.now();
        await updateReceipt(rowKey,current=>{
          assertAuthUnchanged(auth,live);
          if(current?.state!=='IMPORT_COMPLETED'||current.poId!==receipt.poId||
             current.poCode!==receipt.poCode||current.storeId!==live.storeId)
            throw Error('Phiếu đã đổi trước lúc hủy; không gửi lệnh.');
          return {...current,state:'CANCEL_PENDING',cancelOriginState:'IMPORT_COMPLETED',
            cancelMode:'cancel_original_payment',cancelAttemptedAt:attemptedAt};
        });
        try{
          // Exact on-wire body confirmed in the user's first-party request #441.
          await getJson(auth,'PATCH','/warehouse/v2/purchase-orders/'+receipt.poId+'/cancel',{
            refund_amount:0,save_to_cashbook:true,payment_method_id:choice.sourceId,
            payment_method_name:cash.name,max_refund_amount:choice.amount,
            payment_handling:'cancel_original_payment',save_as_default:true,
            unlink_purchase_invoice:true
          });
          await assertVerifiedIdentity({userId:uid,mst},auth,live);
          // Tendoo's #443 follow-up used import-detail?is_staff=false with ID.
          const verifyQuery=new URLSearchParams({id:receipt.poId,is_staff:'false',is_updated_price:'false'});
          const reread=requireData((await getJson(auth,'GET',
            PATHS.orderDetail+'?'+verifyQuery)).data,'import-detail');
          const payment=reread.payments?.[0];
          if(String(reread.id||'')!==receipt.poId||
             String(reread.purchase_order_code||'')!==receipt.poCode||
             (reread.business_id&&live.businessId&&reread.business_id!==live.businessId)||
             !['canceled','cancelled'].includes(String(reread.purchase_order_status||reread.state||'').toLowerCase())||
             !originalCashPaymentAcknowledged(reread)||
             String(payment?.transaction_id||'')!==choice.transactionId||
             String(payment?.payment_method_id||'')!==choice.sourceId||
             Number(payment?.amount)!==choice.amount)
            throw Error('Phiếu nhập hoặc trạng thái Hủy phiếu chi gốc chưa khớp; đã giữ khóa, không gửi lại PATCH.');
          await assertVerifiedIdentity({userId:uid,mst},auth,live);
          await updateReceipt(rowKey,current=>{
            assertAuthUnchanged(auth,live);
            if(current?.state!=='CANCEL_PENDING'||current.cancelAttemptedAt!==attemptedAt||
               current.poId!==receipt.poId||current.poCode!==receipt.poCode)
              throw Error('Phiếu thay đổi khi xác minh đã hủy; chưa mở khóa.');
            return {...current,state:'IMPORT_CANCELED',cancelledAt:Date.now(),
              cancelMode:'cancel_original_payment',tendooPaymentStatus:'payment_cancelled',
              cancelledPoId:receipt.poId,cancelledPoCode:receipt.poCode};
          });
          return {ok:true,cancelled:true,originalPaymentCancelled:true,poId:receipt.poId,poCode:receipt.poCode};
        }catch(error){
          await updateReceipt(rowKey,current=>current?.state==='CANCEL_PENDING'&&
            current.cancelAttemptedAt===attemptedAt?
            {...current,state:'CANCEL_UNCONFIRMED',cancelErrorAt:Date.now()}:current).catch(()=>{});
          throw Error('Tendoo chưa xác nhận Hủy phiếu chi gốc; không gửi lại PATCH: '+redactError(error));
        }
      }
      if(mutating){
        if(!['DRAFT_SAVED','IMPORT_COMPLETED'].includes(receipt.state))
          return {ok:false,error:'Phiếu đã có yêu cầu hủy hoặc ghi nhận chưa chắc chắn. Không gửi PATCH hủy lần hai.'};
        if(msg.confirmCancel!==true||String(msg.confirmPoCode||'')!==receipt.poCode||
           msg.confirmAction!=='cancel-unpaid')
          return {ok:false,error:'Chưa xác nhận đúng mã phiếu để hủy.'};
        const preview=requireData((await getJson(auth,'GET',
          '/warehouse/v2/purchase-orders/'+receipt.poId+'/cancel-payment-preview')).data,
          'cancel-payment-preview');
        const paidStatus=String(detail.payment_status||detail.payment_state||'').toLowerCase();
        // Hard no-go for ANY paid / unknown payment, even if client requested unpaid.
        if(!['un_paid','unpaid'].includes(paidStatus)||preview.show_payment_handling===true||
           !Array.isArray(preview.payments)||preview.payments.length!==0)
          return {ok:false,requiresManualPaidCancel:true,
            error:'Tendoo ghi nhận thanh toán hoặc trạng thái tiền chưa rõ. Mở phiếu trên Tendoo, chọn Hủy phiếu chi gốc; AutoTax không tự tạo hoàn tiền.'};
        // Revalidate after preview and before the first financial/stock write.
        await assertVerifiedIdentity({userId:uid,mst},auth,live);
        const cash=await activeCashSource(auth,live.activeBusinessId||live.businessId);
        await assertVerifiedIdentity({userId:uid,mst},auth,live);
        const attemptedAt=Date.now();
        await updateReceipt(rowKey,current=>{
          assertAuthUnchanged(auth,live);
          if(current?.state!==receipt.state||current.poId!==receipt.poId||
             current.poCode!==receipt.poCode||current.storeId!==live.storeId)
            throw Error('Phiếu đã đổi trong lúc xác minh; không gửi hủy.');
          return {...current,state:'CANCEL_PENDING',cancelOriginState:receipt.state,cancelAttemptedAt:attemptedAt};
        });
        try{
          // Exact unpaid body observed in the 12/11 first-party Tendoo capture.
          // Do not send payment_handling or refund instructions for paid orders.
          await getJson(auth,'PATCH','/warehouse/v2/purchase-orders/'+receipt.poId+'/cancel',{
            refund_amount:0,save_to_cashbook:true,payment_method_id:cash.id,
            payment_method_name:cash.name,unlink_purchase_invoice:true
          });
          await assertVerifiedIdentity({userId:uid,mst},auth,live);
          const reread=requireData((await getJson(auth,'GET',
            PATHS.cancelOrderDetail+'?'+params)).data,'purchase-orders/detail');
          if(String(reread.id||'')!==receipt.poId||
             String(reread.purchase_order_code||'')!==receipt.poCode||
             (reread.business_id&&live.businessId&&reread.business_id!==live.businessId)||
             !['canceled','cancelled'].includes(String(reread.purchase_order_status||reread.state||'').toLowerCase())||
             !['un_paid','unpaid'].includes(String(reread.payment_status||reread.payment_state||'').toLowerCase())||
             !(Number(reread.refund_amount||0)===0)||
             ['refund','refunded'].includes(String(reread.refund_state||'').toLowerCase()))
            throw Error('Tendoo chưa xác nhận phiếu đã hủy. Đã giữ khóa, chỉ bấm Kiểm tra đã hủy.');
          await assertVerifiedIdentity({userId:uid,mst},auth,live);
          await updateReceipt(rowKey,current=>{
            if(current?.state!=='CANCEL_PENDING'||current.poId!==receipt.poId||
               current.poCode!==receipt.poCode||current.cancelAttemptedAt!==attemptedAt)
              throw Error('Phiếu đã đổi trong khi hủy; vẫn giữ khóa.');
            return {...current,state:'IMPORT_CANCELED',cancelledAt:Date.now(),
              cancelledPoId:receipt.poId,cancelledPoCode:receipt.poCode};
          });
          return {ok:true,cancelled:true,poId:receipt.poId,poCode:receipt.poCode};
        }catch(error){
          await updateReceipt(rowKey,current=>current?.state==='CANCEL_PENDING'&&
            current.cancelAttemptedAt===attemptedAt?
            {...current,state:'CANCEL_UNCONFIRMED',cancelErrorAt:Date.now()}:current).catch(()=>{});
          throw Error('Chưa xác nhận kết quả hủy trên Tendoo. Không gửi lại lệnh: '+redactError(error));
        }
      }
      if(msg.type==='autotax-tendoo-order-status'&&
         ['DRAFT_SAVED','COMMIT_UNCONFIRMED','COMMIT_PENDING'].includes(receipt.state)){
        const complete=aiState.classify(detail,'IMPORT').state==='IMPORTED';
        const draft=aiState.classify(detail,'DRAFT').state==='DRAFT_SAVED';
        const state=complete?'IMPORT_COMPLETED':draft?'DRAFT_SAVED':receipt.state;
        if(state!==receipt.state)await updateReceipt(rowKey,current=>{
          assertAuthUnchanged(auth,live);
          return current?.poId===receipt.poId&&current.poCode===receipt.poCode&&current.state===receipt.state?
            {...current,state,verifiedAt:Date.now()}:current;
        });
      }
      if(msg.type==='autotax-tendoo-cancel-preview'){
        if(cancelled)return {ok:true,cancelled:true,status:status.slice(0,30),
          poId:receipt.poId,poCode:receipt.poCode};
        // Both Tendoo paid modes are recorded, but the original cashbook
        // voucher still requires independent live ledger acceptance.
        const preview=requireData((await getJson(auth,'GET',
          '/warehouse/v2/purchase-orders/'+receipt.poId+'/cancel-payment-preview')).data,
          'cancel-payment-preview');
        return {ok:true,cancelled:false,poId:receipt.poId,poCode:receipt.poCode,
          paymentCount:Array.isArray(preview.payments)?preview.payments.length:0,
          requiresPaymentHandling:preview.show_payment_handling===true,
          hasPaymentOtherMonth:preview.has_payment_in_other_month===true,
          automaticCancellationEnabled:preview.show_payment_handling!==true&&
            Array.isArray(preview.payments)&&preview.payments.length===0&&
            ['un_paid','unpaid'].includes(String(detail.payment_status||detail.payment_state||'').toLowerCase()),
          automaticOriginalCancelEligible:receipt.state==='IMPORT_COMPLETED'&&
            !!verifiedCashOriginalCandidate(detail,preview),
          requiresManualPaidCancel:preview.show_payment_handling===true||
            (Array.isArray(preview.payments)&&preview.payments.length>0)};
      }
      return {ok:true,cancelled,status:status.slice(0,30),
        poId:receipt.poId,poCode:receipt.poCode};
      }finally{if(mutating)inProgressInvoice.delete(rowKey)}
    }
    if(msg.type==='autotax-tendoo-api-import'||msg.type==='autotax-tendoo-api-resume-upload'){
      const token=String(msg.token||'');
      const binding=await readBinding(token);
      if(!binding)throw Error('Phiên nhập hàng không còn hợp lệ.');
      const resume=msg.type==='autotax-tendoo-api-resume-upload';
      if((binding.resumeOnly===true)!==resume||(resume&&msg.confirmResume!==true))
        throw Error('Phiên resume không hợp lệ hoặc chưa xác nhận.');
      globalThis.AutoTaxTendooIdentity.scope(binding.userId,binding.mst);
      await globalThis.AutoTaxTendooFeatureGate.requirePermission(binding.userId,binding.mst);
      if(!binding.invoiceKey||String(binding.invoiceKey).length>320)
        throw Error('Mã hóa đơn nhập hàng không hợp lệ.');
      if(inProgress.has(token))throw Error('Hóa đơn đang nhập kho, không thể gửi trùng.');
      const invoiceLock=[binding.userId,binding.mst,binding.invoiceKey].join('::');
      if(inProgressInvoice.has(invoiceLock))
        throw Error('Phiếu này đang được nhập từ một thao tác khác, đã chặn gửi trùng.');
      // Acquire before the first await after the check. Two Side Panels can
      // otherwise both pass while identity/receipt reads are still pending.
      inProgress.add(token);inProgressInvoice.add(invoiceLock);
      const trace={startedAt:Date.now(),calls:[]};
      try{
        const receipts=(await chrome.storage.local.get(RECEIPTS))[RECEIPTS]||{};
        if(resume){
          const prior=receipts[invoiceLock];
          if(prior?.state!=='UPLOAD_PROCESSING'||prior.resumeVersion!==1||
             !tokenOK(prior.uploadId)||!tokenOK(prior.uploadBusinessId))
            throw Error('Không có ID upload đã xác minh đủ điều kiện tiếp tục. Không tải file lại.');
        }else assertReceiptRetryable(receipts[invoiceLock]);
        // Viewing the progress is optional to the engine, not to the API:
        // no page-load, DOM ready, or Tendoo tab navigation is awaited here.
        if(Number.isInteger(msg.viewTabId))watchTabs.set(binding.invoiceKey,msg.viewTabId);
        else watchTabs.delete(binding.invoiceKey);
        await assertVerifiedIdentity(binding,'',null,trace);
        void startHeadless(token,trace).catch(async error=>{
          const receipt=(await chrome.storage.local.get(RECEIPTS))[RECEIPTS]?.[invoiceLock];
          await progress(null,binding.invoiceKey,redactError(error),true,
            UNCERTAIN.has(receipt?.state)?receipt:null);
        }).catch(()=>{})
          .finally(()=>{inProgressInvoice.delete(invoiceLock);inProgress.delete(token)});
        return {ok:true,started:true};
      }catch(error){
        inProgress.delete(token);inProgressInvoice.delete(invoiceLock);
        await saveTimings(trace,'error').catch(()=>{});throw error;
      }
    }
    return {ok:false};
  }
  // Read the status of an XLSX upload initiated by Tendoo's own product UI.
  // We never supply an unverified mass-upload type or replay the import call.
  async function productImportStatus(uploadId){
    if(!tokenOK(uploadId))throw Error('Mã tác vụ Tendoo không hợp lệ.');
    const bearer=await requireFreshAuth();
    const active=await liveIdentity();
    const response=await getJson(bearer,'GET',PATHS.status+
      '?'+new URLSearchParams({upload_id:uploadId}));
    const data=requireData(response.data,'get-detail-upload');
    if(String(data.id||'')!==uploadId)
      throw Error('Tendoo chưa trả đúng ID tác vụ vừa tải.');
    if(data.file_name_origin&&String(data.file_name_origin)!=='Tao_Them_SP_Tendoo.xlsx')
      throw Error('ID tác vụ không thuộc file tạo sản phẩm AutoTax.');
    if(!tokenOK(data.business_id)||!tokenOK(active.activeBusinessId)||
       String(data.business_id)!==String(active.activeBusinessId))
      throw Error('Tác vụ đang thuộc cửa hàng Tendoo khác.');
    return {ok:true,status:String(data.status||'').slice(0,25),
      total:Number(data.total_rows)||0,success:Number(data.success_rows)||0,
      failed:Number(data.fail_rows)||0};
  }
  const productEngine=globalThis.AutoTaxTendooProducts.create({
    verify:binding=>assertVerifiedIdentity(binding,'',null,null,binding.phone||''),
    assertAuth:assertAuthUnchanged,
    getJson,
    uploadS3:uploadToS3,
    signedUrl:safeSignedUploadUrl,
    storedUrl:assertStoredUrl
  });
  globalThis.AutoTaxTendooDirect=Object.freeze({onAction,productImportStatus});
  // Observe only authenticated API requests initiated by the genuine Tendoo
  // website. Never collect authorization headers from unrelated websites.
  try{
    chrome.webRequest.onBeforeSendHeaders.addListener(details=>{
      if(details.initiator!==AUTH_ORIGIN)return;
      const header=(details.requestHeaders||[]).find(h=>h.name?.toLowerCase()==='authorization');
      const bearer=String(header?.value||'');
      if(!/^Bearer\s+[^\s]{20,}$/i.test(bearer))return;
      const businessHeader=(details.requestHeaders||[])
        .find(h=>h.name?.toLowerCase()==='x-business-id');
      const businessId=String(businessHeader?.value||
        (authorization?.bearer===bearer?authorization.businessId:'')||'');
      if(authorization?.bearer!==bearer||String(authorization?.businessId||'')!==businessId||
         String(details.url||'').split('?')[0]===API+'/business/v3/staff-memberships/switch')
        authContextVersion++;
      authorization={bearer,observedAt:Date.now(),
        businessId};
      // Ephemeral memory-backed session cache survives service-worker sleep.
      void chrome.storage.session.set({[AUTH_SESSION_KEY]:authorization}).catch(()=>{});
    },{urls:[API+'/*']},['requestHeaders','extraHeaders']);
  }catch(error){console.warn('[AutoTax Demo] Tendoo auth listener unavailable:',redactError(error))}

})();
