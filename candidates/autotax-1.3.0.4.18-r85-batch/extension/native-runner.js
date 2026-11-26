// DEMO: xử lý gốc ngay trong Side Panel; dùng phiên cổng Thuế đã xác thực trong Add-on.
// 1 lần bấm "Tải dữ liệu": tra cứu từng tháng → (nếu cần) tải chi tiết từng hóa đơn → zip XML/HTML/PDF từng tháng
// → Excel bảng kê. Mọi xử lý trong bộ nhớ tiện ích, file ghi vào Downloads.
let stopFlag = false;
let busy = false;
const perfClock=()=>globalThis.performance?.now?.()??Date.now();

const safeName = (s) => (s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 120);
const pdfStemFor=(row,head={},seller='')=>{
 try{return globalThis.AutoTaxPdfNames.stem(row,head,seller)}catch{return ''}
};
const pdfSellerMst=(row,head,owner)=>{
 for(const value of [head?.nbmst,row?.nbmst,row?.kind==='sold'?owner:'']){
  const digits=String(value||'').replace(/\D/g,'');
  if(/^(?:\d{10}|\d{12}|\d{13})$/.test(digits))return digits;
 }
 return '';
};
const issuerPdfStem=(row,head,seller)=>globalThis.AutoTaxPdfNames.stem(row,head,seller);
const waitText = ({ secs, attempt, max, rate }) => (rate
  ? `cổng thuế báo gửi quá nhiều yêu cầu (429), tự thử lại sau ${secs} giây (lần ${attempt}/${max})`
  : `cổng thuế chưa trả lời, đã chờ ${secs} giây${max > 1 ? ` (lần ${attempt}/${max})` : ''}`);
const isoOf = (vn) => vn.split('/').reverse().join('-'); // dd/mm/yyyy → yyyy-mm-dd
const DOWNLOAD_ROOT = 'HoaDon'; // Legacy naming only; files now go directly to user-selected folder.
const ZIP_PART_BYTES = 40 * 1024 * 1024; // ~40 MB/zip: data URL base64 còn ~55 MB, dưới giới hạn 64 MB của tin nhắn Chrome

const HISTORY_KEY = 'autotax_invoice_history_v1';
const HISTORY_LIMIT = 20000;
const invoiceHistoryKey = (r, mst) => [mst || '', r.kind || '', r.form || '', r.khmshdon || '', r.khhdon || '', r.shdon || ''].join('|');
// Team-first, idempotent counted-invoice authorization is handled by autotax_claim_invoice_quota_v118.
// MST mode does not deduct invoice quota; repeated reads use backend deduplication.
async function updateInvoiceHistory(rows, mst, mode, formats = {}) {
  if (!rows?.length) return;
  const stored = await chrome.storage.local.get(HISTORY_KEY);
  const db = stored[HISTORY_KEY] || { version: 1, records: {} };
  const now = new Date().toISOString();
  for (const r of rows) {
    const key = invoiceHistoryKey(r, mst);
    const old = db.records[key] || {};
    const rec = {
      key, mst: mst || '', kind: r.kind || '', form: r.form || '',
      invoiceNo: String(r.shdon ?? ''), series: r.khhdon || '', template: r.khmshdon || '',
      sellerTax: r.nbmst || '', sellerName: r.nbten || '',
      buyerTax: r.nmmst || '', buyerName: r.nmten || '',
      totalAmount: r.tgtttbso!==null&&r.tgtttbso!==undefined&&r.tgtttbso!==''&&Number.isFinite(Number(r.tgtttbso))?Number(r.tgtttbso):(old.totalAmount??null), currency: r.dvtte||old.currency||'VND',
      date: r.tdlap || '', status: r.tthai ?? null, processing: r.ttxly ?? null,
      firstSeenAt: old.firstSeenAt || now,
      lastSearchedAt: mode === 'searched' ? now : (old.lastSearchedAt || ''),
      searchedCount: (old.searchedCount || 0) + (mode === 'searched' ? 1 : 0),
      downloadedAt: mode === 'downloaded' ? now : (old.downloadedAt || ''),
      downloadedFormats: mode === 'downloaded' ? [...new Set([...(old.downloadedFormats || []), ...Object.keys(formats[invoiceHistoryKey(r, mst)] || formats).filter(k => (formats[invoiceHistoryKey(r, mst)] || formats)[k])])] : (old.downloadedFormats || []),
    };
    db.records[key] = rec;
  }
  const entries = Object.entries(db.records).sort((a,b) => (b[1].lastSearchedAt || b[1].firstSeenAt).localeCompare(a[1].lastSearchedAt || a[1].firstSeenAt));
  db.records = Object.fromEntries(entries.slice(0, HISTORY_LIMIT));
  await chrome.storage.local.set({ [HISTORY_KEY]: db });
}

async function save(bytes,mime,filename,identity=''){
 if(window.NativeZipBatch?.capturing())return window.NativeZipBatch.capture(filename,bytes,mime,identity);
 if(!window.AutoTaxDownloadFolder)throw Error('Chưa khởi tạo bộ lưu thư mục.');
 return window.AutoTaxDownloadFolder.save(filename,bytes,mime);
}

async function assertPackageAccessForMst(mst) {
  const stored=await chrome.storage.local.get('autotax_license_session_v1');
  const token=stored.autotax_license_session_v1?.access_token;
  if(!token)throw new Error('Vui lòng đăng nhập AutoTax và cấu hình hồ sơ MST.');
  const base='https://lggtdlxztweyyzdcjkbg.supabase.co';
  const key='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
  const headers={apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'};
  // A server-side READ-ONLY check against the ACTUAL GDT session MST.
  // Never auto-assign unknown MSTs just because a package has spare capacity.
  const response=await fetch(base+'/rest/v1/rpc/autotax_verify_session_mst_v118',{
    method:'POST',headers,body:JSON.stringify({p_mst:mst})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.message||
    'Không kiểm tra được danh sách hồ sơ MST. Tìm kiếm đã bị khóa.');
  if(!result.allowed){
    const messages={
      mst_profile_not_configured:'Chưa cấu hình MST '+(mst||'đang đăng nhập')+
        '. Hãy thêm MST này trong danh sách hồ sơ của AutoTax.',
      mst_capacity_reduced:'MST này vượt quá số hồ sơ còn hiệu lực trong gói.',
      mst_package_expired:'Gói MST đã hết hạn.',
      invoice_package_required:'Gói số tờ không còn quyền tra cứu.',
      invalid_mst:'MST của phiên đăng nhập cổng Thuế không hợp lệ.'
    };
    throw new Error(messages[result.reason]||
      'MST đang đăng nhập không được phép tra cứu với tài khoản AutoTax.');
  }
  return {mode:result.mode||'mst',remaining:null};
}
async function claimInvoiceQuota(rows,mst,send){
 const scanQuota=globalThis.AutoTaxAccountFlow.createScanQuotaCounter();
 // A successful scan can have zero invoices and must still report zero charges.
 if(!rows.length){
  send({type:'log',level:'ok',text:scanQuota.summary()});
  return rows;
 }
 const stored=await chrome.storage.local.get('autotax_license_session_v1');
 const token=stored.autotax_license_session_v1?.access_token;
 if(!token)throw Error('Phiên AutoTax đã hết hạn. Đăng nhập lại để xác minh lượt tờ.');
 const base='https://lggtdlxztweyyzdcjkbg.supabase.co';
 const key='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
 const accepted=[];
 const identity=i=>JSON.stringify([i.mst,i.direction,i.form_code,i.series,i.invoice_number]);
 // Deduplicate transport only; never bypass server authorization or charge decisions.
 // Stable authenticated account identity is taken from the JWT by Supabase;
 // the display username is not a safe primary key because it can be renamed.
 const unique=new Map();
 for(const row of rows){
  const item={mst,direction:row.kind||'',
   form_code:(row.form||'')+':'+(row.khmshdon||''),
   series:row.khhdon||'',invoice_number:String(row.shdon??'')};
  const k=identity(item);
  if(!unique.has(k))unique.set(k,{item,row});
 }
 const unseen=[...unique.values()];
 try{
 for(let n=0;n<unseen.length;n+=250){
  const chunk=unseen.slice(n,n+250);
  const items=chunk.map(x=>x.item);
  const response=await fetch(base+'/rest/v1/rpc/autotax_claim_invoice_quota_v118',{
   method:'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({p_items:items})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error('Không xác minh được số lượt đã mua: '+(result.message||response.status));
  const allowed=new Set((result.allowed_items||[]).map(identity));
  for(let i=0;i<chunk.length;i++)if(allowed.has(identity(items[i])))accepted.push(chunk[i].row);
  if(Number(result.denied||0)>0)document.dispatchEvent(new Event('autotax-invoice-quota-exhausted'));
  scanQuota.add(result);
  send({type:'log',level:Number(result.denied||0)?'warn':'ok',
   text:'Lô xác minh: trừ '+Number(result.deducted||0)+' lượt số tờ'+
    ' (cá nhân: '+Number(result.personal_deducted||result.deducted||0)+'); '+
    Number(result.previously_deducted||0)+' hóa đơn đọc lại không trừ; '+
    Number(result.recorded_without_charge||0)+' hóa đơn dùng MST không trừ số tờ'+
     (Number(result.shared_reads||0)?' (chia sẻ: '+Number(result.shared_reads||0)+')':'')+'; '+
    Number(result.denied||0)+' thiếu quyền hoặc lượt.'});
 }
 }finally{
  // Report already committed counts even if another batch fails or is stopped.
  send({type:'log',level:'ok',text:scanQuota.summary()});
 }
 return accepted;
}
// Positive-value invoices with empty cached details must not stay incomplete
// forever: re-read the GDT detail when a user explicitly requests item lines.

function issuerReferenceRecord(row,inv,lookup,ownerMst,invoiceName){
 const head=inv?.head||{};
 // Extract only the supplier's DLHDon/@Id and QR tag from the signed source
 // XML. The reference engines need these for BKAV/Hilo/Nacencomm/MISA;
 // never send the full signed XML or passwords to a supplier.
 let documentId='',qrCode=String(head.qrCode||row.qrCode||'');
 if(inv?.xml instanceof Uint8Array&&inv.xml.length<=3*1024*1024){
  try{
   const sourceXml=new TextDecoder('utf-8').decode(inv.xml);
   const id=sourceXml.match(/<(?:[\w.-]+:)?DLHDon\b[^>]*\bId\s*=\s*["']([^"']{6,160})["']/i)?.[1];
   const qr=sourceXml.match(/<(?:[\w.-]+:)?(?:QRCode|DLQRCode)\b[^>]*>\s*([^<]{12,750})\s*</i)?.[1];
   if(id)documentId=id.trim();
   if(qr)qrCode=qr.trim();
  }catch{}
 }

 return {
  link:String(lookup?.link||'').trim(),code:String(lookup?.code||'').trim(),
  ownerMst:String(ownerMst||'').replace(/\D/g,''),
  sellerMst:String(head.nbmst||row.nbmst||'').replace(/\D/g,''),
  buyerMst:String(head.nmmst||row.nmmst||'').replace(/\D/g,''),
  invoiceNumber:String(head.shdon||row.shdon||'').trim(),
  series:String(head.khhdon||row.khhdon||''),
  templateCode:String(head.khmshdon||row.khmshdon||''),
  date:String(head.nlap||row.tdlap||''),
  ngcnhat:String(head.ngcnhat||head.NgcNhat||row.ngcnhat||''),
  msttcgp:String(head.msttcgp||head.MSTTCGP||row.msttcgp||''),
  providerInvoiceId:String(documentId||head.providerInvoiceId||row.providerInvoiceId||'').replace(/^_/,'').slice(0,180),
  documentId:documentId.slice(0,160),qrCode:qrCode.slice(0,750),
  providerName:String(lookup?.name||''),invoice:invoiceName
 };
}

const isPdfBytes=bytes=>bytes instanceof Uint8Array&&bytes.length>=5&&
 bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;

async function requestIssuerPdf(record,previous){
 // A GDT detail response can add the supplier ID or link missing from the
 // list. Retry only when it provides different lookup evidence.
 const {invoice,date,...lookupEvidence}=record;
 const evidence=JSON.stringify(lookupEvidence);
 if(previous?.evidence===evidence)return previous;
 try{
  const response=await chrome.runtime.sendMessage({type:'issuer-reference-direct',allowNativeDownload:false,...record});
  const bytes=response?.ok&&response.pdfBase64?
   Uint8Array.from(atob(response.pdfBase64),c=>c.charCodeAt(0)):null;
  if(isPdfBytes(bytes))return {evidence,bytes,provider:response.origin||response.providerId||'nhà phát hành'};
  if(response?.downloadedViaChrome===true)return {evidence,
   error:'Nhà phát hành chỉ trả lượt tải rời, chưa có byte PDF cho ZIP.'};
  return {evidence,error:response?.error||'Nhà phát hành chưa trả PDF hợp lệ.'};
 }catch(error){return {evidence,error:error.message||String(error)}}
}

function needsDetailRefresh(row,cachedInv,needsLines){
 return !!cachedInv&&!!needsLines&&
  Number(row.tgtcthue||row.tgtttbso||0)>0&&
  (!Array.isArray(cachedInv.lines)||!cachedInv.lines.length);
}
async function runJob({ tuNgay, denNgay, kinds, forms, filters, formats, adjOnly, sheets = {}, tendoo = null, stockImportQueue = false, stockExportOnly = false }, send, linkSku) {
  stopFlag = false;
  const shouldStop = () => stopFlag;
  const profile = await HDDT.getSessionInfo();
  if (!profile.ready) throw new Error('Chưa đăng nhập hoadondientu – hãy đăng nhập rồi bấm ↻');
  const packageAccess = await assertPackageAccessForMst(profile.mst);
  // Cache is read only AFTER server authorization; quota claims remain unchanged.
  // A fresh scan invalidates all previous demo stock imports (no stale stock orders).
  await chrome.storage.session.remove('autotax_demo_tendoo_queue').catch(()=>{});
  const storedSession=(await chrome.storage.local.get('autotax_license_session_v1')).autotax_license_session_v1;
  const detailCache=window.AutoTaxInvoiceCache;
  const detailScope={userId:String(storedSession?.user?.id||''),mst:String(profile.mst||'')};
  const dir = `${DOWNLOAD_ROOT}/${safeName([profile.mst, profile.company].filter(Boolean).join(' – ')) || 'CongTy'}/${isoOf(tuNgay)}_${isoOf(denNgay)}`;

  window.NativeZipBatch?.cancel();window.NativeZipBatch?.begin(profile.mst,profile.company,tuNgay,denNgay);

  // 1. Tra cứu
  // Hóa đơn điện tử tra theo tháng; máy tính tiền chia đoạn tối đa 30 ngày, mỗi đoạn có CAPTCHA riêng.
  // MTT dùng phân đoạn 30 ngày theo v0.2.9, không thay đổi cấu hình bằng dữ liệu từ xa.
  const parts = forms.map((f) => `${HDDT.splitFor(f, tuNgay, denNgay).length} ${HDDT.FORMS[f].days ? `đoạn ${HDDT.FORMS[f].days} ngày` : 'tháng'}`);
  const searchQuery={from:tuNgay,to:denNgay,kinds,forms,filters,mode:packageAccess.mode||'mst',engine:'local-v029'};
  const listStarted=perfClock();
  send({ type: 'status', text: `Đang tra cứu ${parts.join(' + ')}…` });
  let res=null,usedFreshCache=false;
  try{
    const cached=await detailCache?.getSearch?.(detailScope,searchQuery,{maxAgeMs:5*60*1000});
    if(cached?.rows?.length&&!cached.meta?.skipped?.length){
      res={rows:cached.rows,skipped:cached.meta?.skipped||[],cached:true};
      usedFreshCache=true;
      send({type:'log',level:'ok',text:`Đã dùng nhanh ${cached.rows.length} hóa đơn từ bộ nhớ cục bộ (snapshot dưới 5 phút).`});
    }
  }catch(error){console.warn('Không đọc được clipboard hóa đơn Add-on:',error.message)}
  if(!res){
    try{
      res = await HDDT.search({ tuNgay, denNgay, kinds, forms, filters, shouldStop,
        onProgress: (p) => send({ type: 'status', text: `${p.label}: đã đọc ${p.count} hóa đơn` }),
        onWarn: (text) => send({ type: 'log', level: 'warn', text }),
        // Cổng chậm: đếm giây ngay trên dòng trạng thái để người dùng biết vẫn đang chờ, không phải treo
        onWait: (w) => send({ type: 'status', text: `${w.label}: ${waitText(w)}${w.slow && !w.rate ? ' (tra máy tính tiền thường chậm, chờ tối đa 90 giây)' : ''}` }) });
      if(!res.skipped?.length)void detailCache?.putSearch?.(detailScope,searchQuery,res.rows||[],{
        skipped:[],searchedAt:new Date().toISOString()
      }).catch(()=>{});
    }catch(error){
      const stale=await detailCache?.getSearch?.(detailScope,searchQuery).catch(()=>null);
      if(!stale?.rows?.length)throw error;
      res={rows:stale.rows,skipped:stale.meta?.skipped||[],cached:true,stale:true};
      send({type:'log',level:'warn',text:'Cổng Thuế đang lỗi/chậm; tạm dùng '+stale.rows.length+' hóa đơn đã lưu cục bộ để tiếp tục.'});
    }
  }
  // If the GDT profile response has no name, infer it only from invoice
  // parties whose own MST is exactly the signed-in GDT MST.
  if(!profile.company){
   const names=new Map(),digits=v=>String(v||'').replace(/\D/g,'');
   for(const r of res.rows||[]){
    const same=r.kind==='purchase'?digits(r.nmmst)===digits(profile.mst):
      digits(r.nbmst)===digits(profile.mst);
    if(!same)continue;
    const name=String((r.kind==='purchase'?r.nmten:r.nbten)||'')
      .replace(/\s+/g,' ').trim();
    if(name.length>=3&&name.length<=120&&/[\p{L}]/u.test(name)&&
       !/^(khách lẻ|khach le)$/i.test(name))
      names.set(name,(names.get(name)||0)+1);
   }
   const probable=[...names.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0];
   if(probable)send({type:'mst-name',mst:profile.mst,name:probable,
     source:'Tên người mua/bán có MST trùng phiên Thuế'});
  }
  let rows = res.rows;
  // Chỉ HĐ thay thế / điều chỉnh / hủy: lọc theo tthai ngay sau tra cứu, trước khi tải chi tiết (tthai 1 = hóa đơn mới)
  if (adjOnly) {
    rows = rows.filter((r) => r.tthai && Number(r.tthai) !== 1);
    send({ type: 'log', level: 'ok', text: `Chỉ lấy hóa đơn thay thế/điều chỉnh/hủy: ${rows.length}/${res.rows.length} hóa đơn` });
  }
  // A counted-invoice account may read arbitrary MSTs; each new invoice is
  // authorized by the server, including Excel-only search and repeated runs.
  // Read history is shared across modes. MST reads cost zero but must be remembered.
  rows=await claimInvoiceQuota(rows,profile.mst,send);
  await updateInvoiceHistory(rows, profile.mst, 'searched');
  void window.AutoTaxAiCore?.reconcileRows(detailScope,rows,()=>!shouldStop()).catch(()=>{});
  send({type:'log',level:'ok',text:'Thời gian lên danh sách: '+Math.round(perfClock()-listStarted)+
    ' ms ('+(res.cached?'bộ nhớ cục bộ':'Cổng Thuế')+'; '+rows.length+' hóa đơn đã xác minh quyền).'});
  if(usedFreshCache)send({type:'status',text:'Đang dùng dữ liệu hóa đơn cục bộ đã xác minh quyền; chi tiết/XML sẽ lấy từ cache nếu đã có.'});
  const count = (k, f) => rows.filter((r) => r.kind === k && (!f || r.form === f)).length;
  // Mỗi loại 1 phần; chọn cả 2 hình thức thì tách thêm điện tử / máy tính tiền
  const byForm = (k) => (forms.length > 1 ? ` (${forms.map((f) => `${f === 'mtt' ? 'máy tính tiền' : 'điện tử'} ${count(k, f)}`).join(', ')})` : '');
  const found = kinds.map((k) => `${HDDT.KINDS[k].act} ${count(k)}${byForm(k)}`).join('; ');
  send({ type: 'log', level: 'ok', text: `Tìm thấy ${rows.length} hóa đơn: ${found}` });
  send({ type: 'summary', total: rows.length, purchase: count('purchase'), sold: count('sold') });
  if (!rows.length) {window.NativeZipBatch?.cancel();return send({ type: 'done', total: 0, saved: 0, errors: 0, stopped: res.stopped, dir:window.AutoTaxDownloadFolder?.label||'' });}

  // 2. Tra từng hóa đơn và lưu file XML/HTML/PDF riêng lẻ theo loại, không ZIP.
  // Hóa đơn không mã (ttxly 6): cổng không lưu XML gốc → chỉ gọi API chi tiết khi cần dòng hàng hóa cho Excel.
  // PDF Gốc ưu tiên byte nhà phát hành rồi byte cổng Thuế, cuối cùng là bản dựng có nhãn riêng.
  // Excel "Mua vào" / "Bán ra" needs raw item codes from each invoice, even if
  // the user did not select "Chi tiết sản phẩm" or upload any SKU catalog.
  // Always prefer source XML for invoice metadata, including SKU, issuer lookup
  // link and lookup code. Export original XML bytes only when XML is selected.
  // The reference viewer lists invoices before loading costly XML/detail.
  // AutoTax preserves full SKU details for Excel/warehouse exports, but
  // PDF-only runs do NOT need a second JSON detail request when XML has
  // already identified the invoice and its supplier metadata.
  const needProductLines=!!(formats.excel||stockImportQueue||stockExportOnly||
    sheets.adjust||sheets.seller||sheets.tendoo);
  const needDetail=!!(needProductLines||formats.xml||formats.html||
    formats.pdf||formats.pdfOriginal);
  const originalOnly=!!(formats.pdfOriginal||formats.pdf)&&!needProductLines&&!formats.xml&&!formats.html;
  const details = new Map();
  const issuerSamples=new Map();
  let errors = 0, saved = 0, done = 0;
  let detailNetworkMs=0,detailRequests=0,publisherMs=0,publisherRequests=0,downloadHandoffMs=0,downloadCount=0;
  const downloadedInZip=new Map(), formatsInZip={};
  if (needDetail && !res.stopped) {
    const order = rows.filter((r) => needProductLines || formats.pdf || formats.pdfOriginal || r.ttxly !== 6)
      .sort((a, b) => `${a.kind}|${a.month}|${a.form}`.localeCompare(`${b.kind}|${b.month}|${b.form}`));
    let bucket=null,files=[],bytes=0,activeInvoiceKey='',bucketInvoiceFormats=new Map();
    const flush=async()=>{
      if(!files.length)return;
      const succeeded=new Set();
      for(const file of files){
       try{
        const saveStarted=perfClock();
        try{await save(file.data,'application/octet-stream',`${dir}/${file.name}`,file.owner)}
        finally{downloadHandoffMs+=perfClock()-saveStarted;downloadCount++}
        if(file.owner)succeeded.add(file.owner);
        saved++;
       }catch(error){
        errors++;
        send({type:'log',level:'error',text:'Không lưu được '+file.name+': '+error.message});
       }
      }
      if(succeeded.size){
       const savedRows=rows.filter(row=>succeeded.has(invoiceHistoryKey(row,profile.mst)));
       const formatsByRow=Object.fromEntries([...bucketInvoiceFormats].filter(([key])=>succeeded.has(key)));
       for(const row of savedRows)downloadedInZip.set(invoiceHistoryKey(row,profile.mst),row);
       Object.assign(formatsInZip,formatsByRow);
      }
      files=[];bytes=0;bucketInvoiceFormats=new Map();
    };
    const add=(name,data)=>{
      files.push({name,data,owner:activeInvoiceKey});
      bytes+=typeof data==='string'?new TextEncoder().encode(data).length:data.length;
    };
    for (const row of order) {
      if (stopFlag) break;
      const b = `${row.kind}|${row.month}`;
      if (b !== bucket) { await flush(); bucket = b; }
      if (bytes > ZIP_PART_BYTES) await flush();
      // Bán cho khách lẻ thường không có MST người mua → "KhachLe"
      activeInvoiceKey=invoiceHistoryKey(row,profile.mst);
      const sub = HDDT.FORMS[row.form].ep === 'sco-query' ? 'MayTinhTien/' : '';
      const nameFor=head=>safeName(`${head?.nbmst||row.nbmst||'KhongMST'}_${row.khhdon||'KhongKyHieu'}_${row.shdon||'KhongSo'}`);
      let pdfStem=pdfStemFor(row);
      const startOfInvoice=files.length;
      const addOriginal=(folder,name,data)=>{
        // This invoice contributes exactly one PDF. Keep the bytes unmodified.
        // If source and renderer both run, the verified source takes precedence.
        const isPdf=folder==='PDF'&&/\.pdf$/i.test(name);
        const incomingOriginal=isPdf&&globalThis.AutoTaxPdfNames.parse(name)?.kind==='goc';
        if(isPdf){
          if(!isPdfBytes(data))throw Error('PDF không có chữ ký %PDF-.');
          const existing=files.slice(startOfInvoice).filter(f=>
            /\.pdf$/i.test(f.name)&&!!globalThis.AutoTaxPdfNames.parse(f.name));
          if(!incomingOriginal&&existing.some(f=>globalThis.AutoTaxPdfNames.parse(f.name)?.kind==='goc'))return;
          for(let k=files.length-1;k>=startOfInvoice;k--){
            if(existing.includes(files[k])){
              const removed=files.splice(k,1)[0];
              bytes-=typeof removed.data==='string'?new TextEncoder().encode(removed.data).length:removed.data.length;
            }
          }
        }
        const path=`${sub}${folder}/${name}`;
        if(!files.slice(startOfInvoice).some(f=>f.name===path&&f.data===data))add(path,data);
      };
      try {
        const cachedInv=await detailCache?.get(detailScope,row).catch(()=>null);
        let earlyIssuer;
        // Fast path only when the seller MST is already known. Otherwise
        // the detail lookup below must supply the correct source filename.
        const knownEarlySeller=pdfSellerMst(row,cachedInv?.head,profile.mst);
        if(originalOnly&&knownEarlySeller){
          const lookup=HDDT.originalLookup(row,cachedInv?.head);
          const publisherStarted=perfClock();
          try{earlyIssuer=await requestIssuerPdf(issuerReferenceRecord(row,cachedInv,lookup,profile.mst,nameFor(cachedInv?.head)))}
          finally{publisherMs+=perfClock()-publisherStarted;publisherRequests++}
          if(shouldStop())break;
          if(earlyIssuer.bytes){
            pdfStem=issuerPdfStem(row,cachedInv?.head,knownEarlySeller);
            addOriginal('PDF',`${pdfStem}_pdf_goc.pdf`,earlyIssuer.bytes);
            bucketInvoiceFormats.set(activeInvoiceKey,{pdfIssuerSource:true,...(formats.pdf?{pdf:true}:{})});
            send({type:'log',level:'ok',text:`${row.khhdon}-${row.shdon}: đã lưu PDF gốc từ ${earlyIssuer.provider}.`});
            send({type:'progress',done:++done,total:order.length});
            continue;
          }
        }
        // A prior empty JSON/XML response is not a complete cache hit for
        // a positive-value invoice: re-fetch when exporting product lines.
        const needsLines=!!(formats.excel||stockImportQueue||stockExportOnly||formats.pdfOriginal&&!cachedInv?.taxPdf);
        const retryMissing=needsDetailRefresh(row,cachedInv,needsLines);
        let inv=cachedInv,detailError='';
        if(!cachedInv||retryMissing){
          try{
            const detailStarted=perfClock();
            try{
              inv=await HDDT.fetchInvoice(row,shouldStop,
                (w)=>send({type:'status',text:`Đang tải chi tiết ${done + 1}/${order.length}: ${waitText(w)}`}),
                {metadataOnly:!needProductLines&&!formats.pdfOriginal&&!formats.pdf});
            }finally{detailNetworkMs+=perfClock()-detailStarted;detailRequests++}
          }catch(error){
            if(!originalOnly||error.status===401||shouldStop())throw error;
            detailError=error.message||String(error);
          }
        }
        if(inv&&(!cachedInv||retryMissing)&&!shouldStop())
          void detailCache?.put(detailScope,row,inv).catch(()=>{});
        inv ||= {source:'unavailable',head:{},lines:[]};
        const base=pdfStemFor(row,inv.head,pdfSellerMst(row,inv.head,profile.mst));
        const sellerMst=pdfSellerMst(row,inv.head,profile.mst);
        if(sellerMst)pdfStem=issuerPdfStem(row,inv.head,sellerMst);
        // head (chữ ký số, ngày ký, hình thức thanh toán…) dùng cho DS hóa đơn + Kiểm tra rủi ro HĐ; dòng hàng chỉ giữ khi cần
        details.set(row.key, { source: inv.source, head: inv.head, xmlFields:inv.xmlFields||{},
          diagnostics:inv.diagnostics||null,
          lines: (formats.excel||stockImportQueue||stockExportOnly) ? inv.lines : (inv.lines||[]).map(line=>({ma:line.ma,ten:line.ten})),
          ...((formats.excel||stockImportQueue||stockExportOnly)?{fees:inv.fees}:{}) });
        const sample=window.AutoTaxIssuerReference?.sample(row,inv,profile.mst);
        if(sample)issuerSamples.set(sample.session_mst+'|'+sample.form_code+'|'+
          sample.series+'|'+sample.invoice_number,sample);
        const invoiceFormats = {};
        if (inv.source === 'xml') {
          // Nguyên bytes gốc của cổng (không giải mã/mã hóa lại) để mở được bằng phần mềm của Cục Thuế
          if (formats.xml && inv.xml) { if(!base)throw Error('Thiếu định danh hóa đơn để đặt tên XML.'); add(`XML/${sub}${base}.xml`, inv.xml); invoiceFormats.xml = true; }
          // HTML: chỉ ghi nhận khi thực sự thêm được ít nhất một tệp HTML/tài nguyên vào ZIP.
          if (formats.html) { if(!base)throw Error('Thiếu định danh hóa đơn để đặt tên HTML.'); const hs=Object.entries(inv.files||{}).filter(([n])=>/\.html?$/i.test(n)); for (const [i,[n,data]] of hs.entries()){ add(`HTML/${sub}${base}${i?'_'+(i+1):''}.html`,data); invoiceFormats.html=true; } }
        } else if (row.ttxly !== 6 && (formats.xml || formats.html)) {
          send({ type: 'log', level: 'warn', text: `${row.khhdon}-${row.shdon}: cổng không trả được XML gốc (chỉ có trong Excel${formats.pdf ? ', PDF' : ''})` });
        }
        // One PDF checkbox: original issuer bytes -> unchanged AutoTax renderer.
        // No CQT source PDF export.
        if(formats.pdfOriginal||formats.pdf){
          if(!sellerMst)throw Error('Không xác định được MST người bán, không tạo tên PDF sai.');
          const lookup=HDDT.originalLookup(row,inv.head);
          const record=issuerReferenceRecord(row,inv,lookup,profile.mst,base||nameFor(inv.head));
          const publisherStarted=perfClock();
          let issuer;
          try{issuer=await requestIssuerPdf(record,earlyIssuer)}
          finally{publisherMs+=perfClock()-publisherStarted;publisherRequests++}
          if(shouldStop())break;
          if(issuer.bytes&&sellerMst){
            addOriginal('PDF',`${pdfStem}_pdf_goc.pdf`,issuer.bytes);
            invoiceFormats.pdfIssuerSource=true;
            if(formats.pdf)invoiceFormats.pdf=true;
            send({type:'log',level:'ok',text:`${row.khhdon}-${row.shdon}: đã lưu PDF gốc từ ${issuer.provider}.`});
          }else{
            let queueError='',fallbackError=detailError;
            try{
              const queued=await chrome.runtime.sendMessage({type:'issuer-queue-add',...record});
              if(!queued?.ok)queueError=queued?.error||'Chưa lưu được yêu cầu.';
            }catch(error){queueError=error.message||String(error)}
            if(shouldStop())break;
            let result='Chưa lưu được PDF.';
            // Reuse the exact current PDF renderer. CQT-PDF bytes are no
            // longer an output tier. Never label reconstructed PDF as goc.
            if(!detailError){
              try{
                const rendered=await Pdf.buildInvoicePdf(row,inv,lookup);
                if(!isPdfBytes(rendered))throw Error('PDF dựng không hợp lệ.');
                addOriginal('PDF',`${pdfStem}_pdf_dung_lai.pdf`,rendered);
                invoiceFormats.pdfAutoTaxFallback=true;
                if(formats.pdf)invoiceFormats.pdf=true;
                result='Đã lưu PDF dựng AutoTax, không phải PDF gốc.';
              }catch(error){fallbackError=error.message||String(error)}
            }
            if(!invoiceFormats.pdfAutoTaxFallback)errors++;
            const info=[
              `Hóa đơn ${record.series} / ${record.invoiceNumber}, MST bán ${record.sellerMst}`,
              result,
              'PDF nhà phát hành: '+issuer.error,
              ...(fallbackError?['Lỗi dữ liệu hoặc PDF dựng: '+fallbackError]:[]),
              queueError?'Cổng phát hành: '+queueError:'Bấm Tiếp tục lấy PDF gốc để tra trên cổng phát hành.'
            ].join('\n');
            addOriginal('PDF',`PDF_${pdfStem}_NGUON.txt`,new TextEncoder().encode(info));
            send({type:'log',level:'warn',text:`${row.khhdon}-${row.shdon}: ${result}`});
          }
        }
        // Lưu chính xác các định dạng hóa đơn đã đóng góp tệp vào ZIP.
        if (Object.values(invoiceFormats).some(Boolean)) bucketInvoiceFormats.set(invoiceHistoryKey(row, profile.mst), invoiceFormats);
      } catch (e) {
        if (e.status === 401) throw e;
        if (stopFlag) break; // Dừng: request đang chờ bị hủy, không tính là lỗi
        errors++;
        // Keep only machine-safe HTTP and XML status in reconciliation XLSX.
        details.set(row.key,{error:e.message,errorStatus:Number(e.status)||null,
          diagnostics:{xml:e.xmlState||'unknown',
            detail:e.status?'HTTP_'+Number(e.status):'transport_error'}});
        const mst = row.kind === 'purchase' ? row.nbmst : row.nmmst;
        send({ type: 'log', level: 'error', text: `Không tải được hóa đơn ${row.khhdon}-${row.shdon} (${mst ? `MST ${mst}` : 'khách lẻ'}): ${e.message}` });
      }
      send({ type: 'progress', done: ++done, total: order.length });
      // HDDT.get() already spaces GDT requests; do not wait twice per invoice.
    }
    await flush();
    send({type:'log',level:'ok',text:'Thời gian riêng: chi tiết CQT '+
      Math.round(detailNetworkMs)+' ms / '+detailRequests+' lượt; PDF nhà phát hành '+
      Math.round(publisherMs)+' ms / '+publisherRequests+' lượt; bàn giao tải tệp '+
      Math.round(downloadHandoffMs)+' ms / '+downloadCount+' tệp. Không tính thời gian Chrome ghi xong xuống ổ đĩa.'});
    if(issuerSamples.size){
      try{
        const issuerStats=await window.AutoTaxIssuerReference.submit([...issuerSamples.values()],storedSession);
        send({type:'log',level:'ok',text:'Chân PDF dựng: '+issuerStats.registered+
          ' mẫu nhà cung cấp được cập nhật; '+issuerStats.skipped+
          ' mẫu giữ nguyên (đủ 5/5 hoặc dữ liệu không tốt hơn); '+issuerStats.rejected+
          ' không khớp quyền đọc.'});
      }catch(error){
        send({type:'log',level:'warn',text:'Đã đọc hóa đơn, chưa ghi được mẫu tham chiếu nhà phát hành: '+error.message});
      }
    }
    window.AutoTaxXmlColumns?.registerFields?.([...details.values()].flatMap(d=>Object.keys(d.xmlFields||{})));
    const xmlRead=[...details.values()].filter(d=>d.source==='xml').length;
    const skuRead=[...details.values()].filter(d=>(d.lines||[]).some(line=>String(line.ma||'').trim())).length;
    const lookupRead=[...details.values()].filter(d=>d.head?.lookup?.code||d.head?.lookup?.link).length;
    const xmlColumns=new Set([...details.values()].flatMap(d=>Object.keys(d.xmlFields||{}))).size;
    send({type:'log',level:'ok',text:
      'Đã phân tích XML/chi tiết: '+xmlRead+'/'+rows.length+' có XML gốc, '+
      skuRead+' có mã hàng hóa, '+lookupRead+' có dữ liệu tra cứu, '+
      xmlColumns+' tên cột XML (bao gồm trường trống). '+
      'Chỉ lưu tệp XML nếu người dùng chọn tải XML.'});
    const khongMa = rows.filter((r) => r.ttxly === 6).length;
    if (khongMa && (formats.xml || formats.html)) send({ type: 'log', text: `${khongMa} hóa đơn không mã (ký hiệu bắt đầu bằng K): cổng thuế không lưu file XML/HTML gốc nên chỉ có trong Excel – bình thường, không phải lỗi` });
  }

  // 3. Sheet HĐ thay thế / điều chỉnh: cần dòng hàng của cả 2 hóa đơn → tải thêm HĐ thay thế/điều chỉnh chưa có chi tiết
  // và hóa đơn gốc (kể cả gốc nằm ngoài khoảng ngày). Thường chỉ vài hóa đơn nên tải luôn, tuần tự như bước 2.
  const originals = new Map();
  if (formats.excel && sheets.adjust && !stopFlag && !res.stopped) {
    const adj = rows.filter((r) => Report.isAdjusting(r));
    const { unique: byRef, ambiguous: ambiguousRefs } = Report.indexByRef(rows);
    const todo = [];
    for (const r of adj) {
      if (!details.get(r.key)?.lines) todo.push({ row: r, get: () => HDDT.fetchInvoice(r, shouldStop), put: (inv) => details.set(r.key, { source: inv.source, head: inv.head, lines: inv.lines, fees: inv.fees }) });
      const k = Report.refKey(r.gocRef), inRange = byRef.get(k);
      if (ambiguousRefs.has(k)) { originals.set(k, { ambiguous: true }); continue; }
      if (inRange ? details.get(inRange.key)?.lines || todo.some((t) => t.row === inRange) : originals.has(k)) continue;
      if (inRange) todo.push({ row: inRange, get: () => HDDT.fetchInvoice(inRange, shouldStop), put: (inv) => details.set(inRange.key, { source: inv.source, head: inv.head, lines: inv.lines, fees: inv.fees }) });
      else { originals.set(k, null); todo.push({ row: r, gocOf: true, originalKey: k, get: () => HDDT.fetchOriginal(r, shouldStop), put: (inv) => originals.set(k, inv) }); }
    }
    let i = 0;
    for (const t of todo) {
      if (stopFlag) break;
      send({ type: 'status', text: `Đang tải hóa đơn gốc để so sánh HĐ thay thế/điều chỉnh ${++i}/${todo.length}` });
      try { t.put(await t.get()); } catch (e) {
        if (e.status === 401) throw e;
        if (stopFlag) break;
        if (t.gocOf && t.originalKey) originals.set(t.originalKey, { error: e.message || 'Lỗi không xác định' });
        const ref = t.gocOf ? t.row.goc : `${t.row.khhdon}-${t.row.shdon}`;
        send({ type: 'log', level: 'warn', text: `Không tải được hóa đơn ${t.gocOf ? 'gốc ' : ''}${ref}: ${e.message}` });
      }
      // Shared GDT queue applies its own retry and cooldown for originals.
    }
  }

  // 3b. Sheet Kiểm tra rủi ro MST: đối chiếu MST người bán (mua vào) / người mua (bán ra) với danh sách công khai sử dụng hóa đơn
  // không hợp pháp của cổng (cache trên máy, tra gộp nhiều MST / request). Lỗi → chỉ cảnh báo, Excel vẫn lưu.
  let illegal = null;
  if (formats.excel && sheets.seller && !stopFlag && !res.stopped) {
    const msts = rows.map((r) => (r.kind === 'purchase' ? r.nbmst : r.nmmst)).filter(Boolean);
    try {
      illegal = await HDDT.illegalCheck(msts, { shouldStop, onStatus: (text) => send({ type: 'status', text }) });
      const hits = Object.values(illegal).filter((e) => e.recs.length).length;
      send({ type: 'log', level: hits ? '' : 'ok', text: hits ? `${hits} người bán/người mua có tên trong danh sách sử dụng hóa đơn không hợp pháp của Cục Thuế – xem cột "Kiểm tra rủi ro MST" trong Excel` : 'Không người bán/người mua nào có tên trong danh sách sử dụng hóa đơn không hợp pháp của Cục Thuế' });
    } catch (e) {
      if (e.status === 401) throw e;
      if (!stopFlag) send({ type: 'log', level: 'warn', text: `Không đối chiếu được danh sách công khai hóa đơn không hợp pháp: ${e.message}` });
    }
  }

  // 4. Excel bảng kê (kể cả khi đã bấm Dừng: lưu với dữ liệu đã có)
  if (formats.excel) {
    const name = `${dir}/Bang_ke_chi_tiet_${profile.mst}_${AutoTaxPdfNames.date(tuNgay)}_${AutoTaxPdfNames.date(denNgay)}.xlsx`;
    const productCodeInvoiceCount = rows.filter(row=>(details.get(row.key)?.lines||[]).some(line=>String(line.ma??'').trim())).length;
    send({ type: 'log',level: productCodeInvoiceCount?'ok':'warn', text:
      'Mã hàng hóa gốc (XML/JSON): '+productCodeInvoiceCount+'/'+rows.length+
      ' hóa đơn có mã đọc được; hóa đơn không ghi mã hoặc không tải được chi tiết sẽ để trống cột Mã hàng hóa.' });
    const book = Report.buildSheets(rows, details, { withLines: formats.lines, withPdf: formats.pdf, sheets, originals, illegal, tuNgay, denNgay, mst: profile.mst, company: profile.company,
      kinds, adjOnly, skipped: res.skipped || [], stopped: stopFlag || res.stopped });
    await save(await window.AutoTaxFastWorkbook.build(book), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name);
    // Excel không đánh dấu đã tải và không trừ quota.
    // 1 dòng: số sheet + tóm tắt rủi ro (chỉ nêu khi có cảnh báo / lưu ý)
    const risk = book.find((x) => x.summary)?.summary;
    const flags = risk ? [risk.bad && `${risk.bad} hóa đơn bị cảnh báo`, risk.warn && `${risk.warn} hóa đơn cần lưu ý`].filter(Boolean).join(', ') : '';
    send({ type: 'log', level: 'ok', text: `Đã lưu file Excel bảng kê (${book.length} sheet)` });
    if (flags) send({ type: 'log', text: `Có ${flags} – xem lý do trong sheet "Kiểm tra rủi ro HĐ"` });
    else if (risk) send({ type: 'log', level: 'ok', text: 'Kiểm tra rủi ro: tất cả hóa đơn hợp lệ' });
    for (const note of book.notes || []) send({ type: 'log', level: 'warn', text: note });
    saved++;
  }
  // Warehouse import is an optional in-panel review phase. The regular ZIP and
  // Excel have already been captured by NativeZipBatch; they are NOT downloaded
  // until the user explicitly closes the list in the side panel.
  let stockArchiveResult=null;
  if((sheets.tendoo&&(formats.excel||stockExportOnly))||stockImportQueue){
    try{
      if(!stockImportQueue&&(!tendoo?.products?.length||!tendoo?.template?.headers?.length))
        throw Error('Thiếu danh mục SKU hoặc mẫu nhập kho.');
      if(stockImportQueue&&tendoo?.template?.platform&&tendoo.template.platform!=='tendoo')
        throw Error('Giao diện nhập hàng AI chỉ hỗ trợ Tendoo.');
      const purchases=rows.filter(row=>row.kind==='purchase');
      if(!purchases.length)throw Error('Không có hóa đơn mua vào.');
      let products=tendoo?.products||[],skuLinks={...(tendoo?.links||{})};
      // AI import operates from the unchanged AutoTax PDF renderer.
      // No SKU mapping or creation is required before the ticket stage.
      let unknown=[];
      if(!stockImportQueue){
        unknown=TendooImport.missing(purchases,details,products,skuLinks);
        if(unknown.length&&!stockExportOnly){
          const reply=await linkSku(unknown);
          if(reply?.cancel)throw Error('Đã hủy liên kết SKU.');
          if(Array.isArray(reply?.products)&&reply.products.length)products=reply.products;
          Object.assign(skuLinks,reply?.mapping||{});
          unknown=TendooImport.missing(purchases,details,products,skuLinks);
        }
      }
      if(stockImportQueue){
        if(!storedSession?.user?.id)throw Error('Phiên AutoTax không còn hợp lệ.');
        const invoices=purchases.map(row=>({
          row:{...row,kind:'purchase',key:row.key,form:row.form,nbmst:row.nbmst||'',
            nbten:row.nbten||'',khhdon:row.khhdon||'',shdon:String(row.shdon||''),
            tdlap:row.tdlap||'',tgtttbso:Number(row.tgtttbso||0),
            tgtthue:row.tgtthue??null,rates:Array.isArray(row.rates)?row.rates:[],nmmst:row.nmmst||'',nmten:row.nmten||''},
          lines:TendooImport.goods(details.get(row.key)?.lines).map(line=>({
            ten:line.ten,ma:line.ma||'',dvt:line.dvt||'',sl:line.sl,
            dgia:line.dgia,ck:line.ck,tsuat:line.tsuat,tthue:line.tthue,
            thtien:line.thtien??null,ttien:line.ttien??null
          }))
        }));
        const queue={version:1,platform:'tendoo',userId:storedSession.user.id,
          mst:profile.mst,from:tuNgay,to:denNgay,createdAt:Date.now(),products,links:skuLinks,invoices};
        if(invoices.length>200||JSON.stringify(queue).length>5*1024*1024)
          throw Error('Danh sách nhập hàng vượt 200 hóa đơn hoặc 5 MB. Hãy quét kỳ nhỏ hơn.');
        await chrome.storage.session.set({autotax_demo_tendoo_queue:queue});
        send({type:'stock-queue-ready',count:invoices.length});
        send({type:'log',level:'ok',text:'Đã đối chiếu '+invoices.length+
          ' hóa đơn. Chỉ khi Đóng danh sách mới tải bảng kê/XML/PDF/HTML/ZIP.'});
        // This completion gate is intentionally in the runJob lifecycle:
        // NativeZipBatch.finish() must never run before an explicit Close.
        await waitForStockQueueClose();
        send({type:'log',level:'ok',text:'Đã đóng giao diện nhập hàng; bắt đầu lưu các tệp đã quét.'});
      }else if(stockExportOnly){
        // Exactly one ZIP of XLSX imports: no general reports, no README TXT,
        // no separate files. Reject missing/ambiguous SKU before exporting.
        if(unknown.length)throw Error('Còn '+unknown.length+' sản phẩm chưa liên kết SKU.');
        // Build XLSX directly. ZIP is created only once for the final download;
        // never compress → decompress → recompress the same Excel files.
        const pkg=TendooImport.makePackage(purchases,details,products,tendoo.template,
          skuLinks,tendoo.settings||{}, {filesOnly:true});
        if(pkg.skipped||pkg.count!==purchases.length)
          throw Error('Có hóa đơn chưa đủ chi tiết sản phẩm; hãy tải lại dữ liệu kỳ này.');
        const xlsx=(pkg.files||[]).filter(file=>/\.xlsx$/i.test(file.name))
          .map(file=>({name:file.name.split('/').at(-1),data:file.data}));
        if(xlsx.length!==pkg.count)throw Error('Số tệp XLSX trong gói nhập kho không khớp.');
        for(const file of xlsx){
          await AutoTaxDownloadFolder.saveRootFile(file.name,file.data,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        }
        window.NativeZipBatch.cancel(); // Excel files remain standalone, no ZIP.
        stockArchiveResult={name:xlsx.length+' file Excel nhập kho',count:xlsx.length,archive:false};
        saved+=xlsx.length;
        if(tendoo.template.platform==='misa'&&pkg.lastIssued)
          await chrome.storage.local.set({autotax_misa_last_document_v1:pkg.lastIssued});
        send({type:'log',level:'ok',text:'Đã lưu '+xlsx.length+' phiếu nhập kho XLSX độc lập, không nén ZIP.'});
      }else if(sheets.tendoo&&formats.excel){
        // Legacy opt-in remains for compatibility if invoked by older callers.
        const pkg=TendooImport.makePackage(purchases,details,products,tendoo.template,
          skuLinks,tendoo.settings||{}, {filesOnly:true});
        let count=0;
        for(const file of pkg.files||[]){
          if(!/\.xlsx$/i.test(file.name))continue;
          await save(file.data,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            dir+'/nhap_hang/'+file.name);
          count++;saved++;
        }
        send({type:'log',level:'ok',text:'Đã đưa '+count+' Excel nhập kho vào gói xuất.'});
      }
    }catch(error){
      errors++;
      await chrome.storage.session.remove('autotax_demo_tendoo_queue').catch(()=>{});
      send({type:'log',level:'warn',text:'Nhập hàng: '+error.message});
    }
  }
  const zipResult=stockArchiveResult||await window.NativeZipBatch.finish();
  if(downloadedInZip.size)
   await updateInvoiceHistory([...downloadedInZip.values()],profile.mst,'downloaded',formatsInZip);
  if(zipResult.count)send({type:'log',level:'ok',text:(zipResult.archive?'Đã lưu 1 ZIP: ':'Đã lưu Excel độc lập: ')+zipResult.name+
    (zipResult.archive?' ('+zipResult.count+' tệp, phân nhóm theo MST và định dạng).':' (không nén).')});
  else send({type:'log',level:'ok',text:'Không yêu cầu file xuất bổ sung; nhập kho thực hiện theo từng hóa đơn trên Side Panel.'});
  send({ type: 'done', total: rows.length, saved:zipResult.count, errors, stopped: stopFlag || res.stopped, dir:window.AutoTaxDownloadFolder?.label||'' });
}

// The job runs in the GDT page's content script, independent of sidepanel life.
// Keep the GDT tab open during downloads; reloading it will terminate the job.
const jobPorts=new Set(),pendingSku=new Map(),jobEvents=[];
let stockQueueCloseResolver=null;
function waitForStockQueueClose(){
  if(stockQueueCloseResolver)throw Error('Đã có giao diện nhập hàng đang chờ đóng.');
  return new Promise(resolve=>{stockQueueCloseResolver=resolve});
}
function sendJob(event){
  if(event.type==='progress'||event.type==='status'){
    for(let i=jobEvents.length-1;i>=0;i--)
      if(jobEvents[i].type===event.type)jobEvents.splice(i,1);
  }
  jobEvents.push(event);
  if(jobEvents.length>250)jobEvents.splice(0,jobEvents.length-250);
  for(const port of [...jobPorts]){
    try{port.postMessage(event)}catch{jobPorts.delete(port)}
  }
}
function finishSkuMapping(msg){
  const task=pendingSku.get(msg.requestId);
  if(!task)return false;
  clearTimeout(task.timeout);pendingSku.delete(msg.requestId);
  task.resolve(msg);return true;
}
function linkSku(names){
  if(!jobPorts.size)return Promise.resolve({mapping:{}});
  return new Promise(resolve=>{
    const requestId='tendoo-map-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);
    const timeout=setTimeout(()=>{
      pendingSku.delete(requestId);resolve({mapping:{}});
      sendJob({type:'log',level:'warn',text:'Hết thời gian ánh xạ; tiếp tục xuất với mã THIẾU MÃ.'});
    },900000);
    pendingSku.set(requestId,{resolve,timeout,keepTab:false});
    sendJob({type:'tendoo-map-request',requestId,names});
  });
}
// Native in-extension transport: same original runJob and messages,
 // but all requests now run inside Chrome Side Panel via Supabase GDT gateway.
 // Never looks for, injects into or requires a hoadondientu browser tab.
 async function ask(msg){
  if(msg?.type==='info')return {...await window.DemoNativeAuth.info(),busy};
  if(msg?.type==='stop'){stopFlag=true;return {ok:true}}
  if(msg?.type==='tendoo-map-response')
   return {ok:finishSkuMapping(msg)};
  return {error:'Lệnh không được hỗ trợ.'};
 }
 function createJobPort(onMessage){
  const receiver={postMessage(event){onMessage(event)}};
  jobPorts.add(receiver);
  function dispatch(msg){
   if(msg?.type==='attach'){
    for(const event of jobEvents){
     if(event.type==='tendoo-map-request'&&!pendingSku.has(event.requestId))continue;
     receiver.postMessage(event);
    }
    return;
   }
   if(msg?.type==='stock-queue-close'){
    if(stockQueueCloseResolver){const done=stockQueueCloseResolver;stockQueueCloseResolver=null;done()}
    return;
   }
   if(msg?.type==='tendoo-mapping-tab-open'){
    const task=pendingSku.get(msg.requestId);if(task)task.keepTab=true;
    return;
   }
   if(msg?.type==='tendoo-map-response'){
    finishSkuMapping(msg);return;
   }
   if(msg?.type!=='run')return;
   if(busy)return sendJob({type:'log',level:'warn',
    text:'Đang có tác vụ chạy. Hãy đợi hoặc bấm Dừng.'});
   busy=true;stopFlag=false;jobEvents.length=0;
   sendJob({type:'run-started'});
   Promise.resolve().then(()=>runJob(msg,sendJob,linkSku))
    .catch(e=>sendJob({type:'error',text:e.message||String(e)}))
    .finally(()=>{busy=false;sendJob({type:'idle'})});
  }
  return {
   postMessage:dispatch,
   disconnect:()=>{
    jobPorts.delete(receiver);
    if(!jobPorts.size){
     for(const [id,task] of pendingSku){
      if(task.keepTab)continue;
      clearTimeout(task.timeout);pendingSku.delete(id);task.resolve({mapping:{}});
     }
    }
   }
  };
 }
 window.DemoNative=Object.freeze({ask,createJobPort,isBusy:()=>busy});
