import { createRangePicker } from './datepicker.js';
import {openTendooCheckout} from './tendoo-checkout-v126.js';
import {legacyImportLocked, runTendooImportBatch, TendooImportContextError, withTendooImportLock} from './tendoo-import-batch.js';


const $ = (id) => document.getElementById(id);
const OPEN_COMPLETED_PREF='autotax_tendoo_open_completed_v1';
const openCompletedInput=$('tendooOpenAfterFinishCheck');
if(openCompletedInput){
 let userChangedOpenCompleted=false;
 openCompletedInput.addEventListener('change',()=>{
  userChangedOpenCompleted=true;
  void chrome.storage.local.set({[OPEN_COMPLETED_PREF]:openCompletedInput.checked}).catch(()=>{});
 });
 void chrome.storage.local.get(OPEN_COMPLETED_PREF).then(saved=>{
  if(!userChangedOpenCompleted&&typeof saved?.[OPEN_COMPLETED_PREF]==='boolean')
   openCompletedInput.checked=saved[OPEN_COMPLETED_PREF];
 }).catch(()=>{});
}
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toVN = (s) => s.split('-').reverse().join('/'); // yyyy-mm-dd -> dd/mm/yyyy
// DEMO native has no hoadondientu tab requirement: keep the original
// panel layout, selections and job semantics; only transport is local.
let tabId = 1;
let connected = false;
let portalMst = '';
let configuredMsts = [];
let profilesLoaded = false;
const normalizeMst = value => String(value || '').replace(/\D/g, '');
const profileMatches = () => connected && !!portalMst &&
 (globalThis.License?.getState?.()?.mode==='invoice' ||
   (profilesLoaded && configuredMsts.includes(portalMst)));
let busy = false;
let stopped = false;


async function findTab(){ return 1; }
const ask = (msg) => window.DemoNative.ask(msg);


// Nhật ký nằm dưới các lựa chọn: dòng đầu tiên thì cuộn xuống, sau đó bám cuối trang
// trừ khi người dùng đã cuộn lên xem chỗ khác
const page = document.documentElement;
let followLog = true;
addEventListener('scroll', () => { followLog = innerHeight + scrollY >= page.scrollHeight - 40; }, { passive: true });
// Batch scroll measurements into one animation frame during large invoice scans.
// Synchronous scrollHeight reads on each log append previously forced layouts.
let logScrollFrame = 0;
function scheduleLogScroll() {
  if (logScrollFrame) return;
  logScrollFrame = requestAnimationFrame(() => {
    logScrollFrame = 0;
    const box = $('log');
    if (box) box.scrollTop = box.scrollHeight;
    if (followLog && !document.body.classList.contains('autotax-scanning'))
      window.scrollTo(0, page.scrollHeight);
  });
}
// Theo thứ tự thời gian (1 = việc đầu tiên), dòng mới ở cuối và khung nhật ký tự cuộn tới dòng mới
function log(text, level = '') {
  const box = $('log');
  if (box.lastElementChild?.textContent === text) return box.lastElementChild;
  if (!box.firstElementChild) followLog = true;
  const li = document.createElement('li'); li.textContent = text; li.className = level; box.append(li);
  // Cap hidden legacy log DOM too: a long scan must not freeze the side panel.
  while(box.children.length>200)box.firstElementChild.remove();
  // The existing log remains intact for "Tiếp tục tra cứu"; only the
  // dedicated terminal is capped at ten visible progress entries.
  addScanConsoleLine(text,level);
  scheduleLogScroll();
  return li;
}
let connErr = null;


let scanConsoleLine=0,scanQuotaInFlight=false,scanQuotaLast=0,scanQuotaTimer=null;
let scanScrollFrame=0;
function scheduleScanScroll() {
 if(scanScrollFrame)return;
 scanScrollFrame=requestAnimationFrame(()=>{
  scanScrollFrame=0;
  const scroll=$('autotaxConsoleLines')?.parentElement;
  if(scroll&&scanShown)scroll.scrollTop=scroll.scrollHeight;
 });
}
let scanFinished=false,scanShown=false,scanSessionActive=false,scanEpoch=0;
let scanDismissTimer=null;
function scheduleScanDismiss(ms=2200){
 if(scanDismissTimer)clearTimeout(scanDismissTimer);
 const epoch=scanEpoch;
 scanDismissTimer=setTimeout(()=>{
  scanDismissTimer=null;
  if(epoch!==scanEpoch||!scanShown||(busy&&!scanFinished))return;
  closeScanScreen();
 },ms);
}
let scanLastStatus='',scanLastStatusAt=0;
function appendScanStatus(text){
 if(!scanShown||!scanSessionActive)return;
 text=String(text||'').trim();
 if(!text||text===scanLastStatus)return;
 const now=Date.now(),box=$('autotaxConsoleLines'),last=box?.lastElementChild;
 if(last?.dataset.kind==='status'&&now-scanLastStatusAt<850){
  last.lastElementChild.textContent=text;
 }else{
  addScanConsoleLine(text,'system');
  if(box?.lastElementChild)box.lastElementChild.dataset.kind='status';
 }
 scanLastStatus=text;scanLastStatusAt=now;
}
function addScanConsoleLine(text,level=''){
 if(!scanSessionActive)return;
 const box=$('autotaxConsoleLines');if(!box)return;
 const line=document.createElement('div');
 line.className='autotax-console-line '+(level||'');
 const count=document.createElement('span');
 count.className='autotax-console-number';
 count.textContent=String(++scanConsoleLine).padStart(2,'0');
 const content=document.createElement('span');content.textContent=String(text||'');
 line.append(count,content);box.append(line);
 while(box.children.length>20)box.firstElementChild.remove();
 $('autotaxConsoleLineCount').textContent=box.children.length+' / 20';
 scheduleScanScroll();
}
const scanNum=v=>{
 const n=Number(v);return Number.isFinite(n)&&n>0?Math.floor(n):0;
};
function updateScanQuota(state=globalThis.License?.getState?.()){
 if(!state||!$('autotaxScanQuotaValue'))return;
 const inv=state.packages?.invoice||{},mst=state.packages?.mst||{};
 const mode=state.mode==='invoice'?'invoice':'mst';
 const ownInv=scanNum(inv.remaining);
 const purchased=scanNum(inv.purchased);
 const sharedCount=Array.isArray(state.share_profiles)?state.share_profiles.length:0;
 const activeMsts=scanNum(mst.active_quantity);
 $('autotaxScanQuotaValue').textContent=ownInv.toLocaleString('vi-VN')+' / '+purchased.toLocaleString('vi-VN');
 $('autotaxScanQuotaDetails').textContent='Số tờ cá nhân: '+ownInv.toLocaleString('vi-VN');
 $('autotaxScanMstCount').textContent=activeMsts.toLocaleString('vi-VN')+' MST'+(sharedCount?' · chia sẻ '+sharedCount:'');
 $('autotaxScanMode').textContent=mode==='invoice'?'Đang sử dụng gói Số tờ':'Đang sử dụng gói MST';
 $('autotaxScanQuotaLabel').textContent=mode==='invoice'?
  'Số tờ đang dùng · Còn lại / Tổng đã mua':'Hạn mức Số tờ · Còn lại / Tổng đã mua';
}
async function refreshScanQuota(force=false){
 if((!scanShown&&!force)||scanQuotaInFlight||!globalThis.License?.refreshQuota)return;
 // Avoid Supabase quota polling on every GDT page: quota RPC is requested
 // at most once per 20s while scanning, but always once on completion.
 if(!force&&Date.now()-scanQuotaLast<20000)return;
 const epoch=scanEpoch;
 scanQuotaInFlight=true;scanQuotaLast=Date.now();
 try{
  const state=await globalThis.License.refreshQuota();
  if(epoch===scanEpoch)updateScanQuota(state);
 }catch(error){console.warn('Chưa cập nhật được số tờ trực tiếp:',error.message)}
 finally{scanQuotaInFlight=false}
}
function setScanState(value,label){
 const badge=$('autotaxScanState');
 const titles={RUNNING:'Đang chạy',STOPPING:'Đang dừng',STOPPED:'Đã dừng',DONE:'Hoàn tất',ERROR:'Có lỗi',IDLE:'Sẵn sàng'};
 badge.textContent=titles[value]||value;
 badge.classList.toggle('is-done',value==='DONE');
 badge.classList.toggle('is-running',value==='RUNNING');
 badge.classList.toggle('is-stopping',value==='STOPPING');
 if(label)$('autotaxScanProgressText').textContent=label;
}
function beginScanScreen(){
 if(scanDismissTimer){clearTimeout(scanDismissTimer);scanDismissTimer=null}
 scanEpoch++;scanShown=true;scanSessionActive=true;scanFinished=false;scanConsoleLine=0;scanLastStatus='';scanLastStatusAt=0;
 $('autotaxConsoleLines').replaceChildren();
 $('autotaxConsoleLineCount').textContent='0 / 20';
 $('autotaxScanGreeting').hidden=true;
 const scanButton=$('autotaxScanStop');
 scanButton.hidden=false;scanButton.disabled=false;
 scanButton.dataset.mode='stop';scanButton.textContent='Dừng';
 $('autotaxScanProgressBar').style.width='0%';
 $('autotaxScanMst').textContent='MST '+(portalMst||'đang kết nối')+
  ' · '+($('sumRange').textContent||'');
 $('autotaxScanScreen').hidden=false;
 document.body.classList.add('autotax-scanning');
 $('autotaxConsoleReopen').hidden=false;
 setScanState('RUNNING','Đang khởi tạo phiên quét…');
 // Quota is already validated by the export backend. No extra background
 // quota polling is needed while scanning; reserve space for progress output.
 if(scanQuotaTimer){clearInterval(scanQuotaTimer);scanQuotaTimer=null}
 log('> autotax scan --mst='+portalMst+' --date="'+$('sumRange').textContent+'"','system');
 appendScanStatus('Đang khởi tạo phiên quét…');
}
function endScanScreen(result){
 scanFinished=true;
 if(scanQuotaTimer){clearInterval(scanQuotaTimer);scanQuotaTimer=null}
 const stoppedNow=!!result?.stopped||stopped;
 const total=scanNum(result?.total),saved=scanNum(result?.saved),errors=scanNum(result?.errors);
 setScanState(stoppedNow?'STOPPED':'DONE',
  stoppedNow?'Đã dừng. Dữ liệu tải được vẫn được lưu.':'Đã hoàn tất phiên quét.');
 $('autotaxScanStop').hidden=false;
 {const b=$('autotaxScanStop');b.dataset.mode='back';b.textContent='Quay lại';b.disabled=false;}
 $('autotaxScanProgressBar').style.width=stoppedNow?
  $('autotaxScanProgressBar').style.width:'100%';
 if(!stoppedNow){
  $('autotaxScanGreetingDetails').textContent=
   'Đã xử lý '+total.toLocaleString('vi-VN')+' hóa đơn, lưu '+
    saved.toLocaleString('vi-VN')+' tệp'+(errors?' · '+errors+' lỗi.':'.');
  $('autotaxScanGreeting').hidden=false;
 }
 addScanConsoleLine(stoppedNow?'Đã dừng. Đã lưu phần tải thành công.':'Đã hoàn tất phiên quét.','system');
 // Keep completed summary in normal footer/history, but never leave a
 // reopened/stale Console after the run ends.
 $('autotaxConsoleReopen').hidden=true;
 if(scanShown)scheduleScanDismiss(stoppedNow?1000:1700);
 else closeScanScreen();
}
function closeScanScreen(){
 if(scanDismissTimer){clearTimeout(scanDismissTimer);scanDismissTimer=null}
 scanShown=false;scanSessionActive=false;scanEpoch++;
 const b=$('autotaxScanStop');b.dataset.mode='stop';b.textContent='Dừng';
 $('autotaxScanScreen').hidden=true;
 document.body.classList.remove('autotax-scanning');
 // Show the affordance only during a live scan, not after completion.
 $('autotaxConsoleReopen').hidden=!busy||scanFinished;
 if(scanQuotaTimer){clearInterval(scanQuotaTimer);scanQuotaTimer=null}
 window.scrollTo(0,0);
}
$('autotaxScanContinue').addEventListener('click',closeScanScreen);
$('autotaxConsoleReopen').addEventListener('click',()=>{
 if(!busy||scanFinished)return;
 if(scanDismissTimer){clearTimeout(scanDismissTimer);scanDismissTimer=null}
 scanShown=true;scanSessionActive=true;
 $('autotaxScanScreen').hidden=false;
 document.body.classList.add('autotax-scanning');
 // Resume the same in-memory progress output without restarting any task.
});
$('autotaxScanStop').addEventListener('click',()=>{
 const button=$('autotaxScanStop');
 if(button.dataset.mode==='back'){closeScanScreen();return;}
 if(!busy){closeScanScreen();return;}
 stopped=true;
 button.dataset.mode='back';button.textContent='Quay lại';button.disabled=false;
 setScanState('STOPPING','Đang dừng phiên quét an toàn…');
 appendScanStatus('Đã yêu cầu dừng, đang lưu các tệp hoàn tất.');
 if(tabId)void ask({type:'stop'}).catch(e=>log('Không dừng được: '+e.message,'error'));
});
document.addEventListener('autotax-license-change',event=>{
 if(scanShown)updateScanQuota(event.detail?.license);
});


// Các lựa chọn Sheet luôn hiển thị để người dùng tự quyết định xuất biểu mẫu nào.
// Đặc biệt không tự tắt Bảng kê HĐKD khi đổi hồ sơ MST hoặc mất kết nối.
function syncHousehold() {
  summarize();
}


function setConnected(on, info = {}) {
  const previousMst=portalMst;
  connected = on;
  portalMst = on ? normalizeMst(info.mst) : '';
  syncHousehold(on ? info : {});
  // getSessionInfo() only marks ready when the GDT JWT is valid.
  globalThis.AutoTaxGdtProfile=on?
   {mst:normalizeMst(info.mst),company:String(info.company||'').trim()}:null;
  if(on&&info.company){
   Promise.resolve().then(()=>globalThis.License?.autoNameFromGdt?.(
    globalThis.AutoTaxGdtProfile)).catch(()=>{});
  }
  const taxNumber=on?normalizeMst(info.mst):'';
  const companyName=on?String(info.company||'').trim():'';
  const companyLine=$('company');
  companyLine.hidden=!(taxNumber||companyName);
  $('companyMst').textContent=taxNumber;
  $('companyNameMarquee').textContent=companyName;
  companyLine.title=[taxNumber,companyName].filter(Boolean).join(' – ');
  const fullLabel=[companyName,taxNumber].filter(Boolean).join(' · ');
  const full=$('companyFullLabel');if(full.textContent!==fullLabel)full.textContent=fullLabel;
  globalThis.AutoTaxMstMarquee?.attach($('companyNameClip'));
  $('noCompany').hidden = !!(taxNumber||companyName);
  $('session').className = `badge ${on ? 'on' : 'off'}`;
  $('session').textContent = on ? 'Đã kết nối' : 'Chưa kết nối – hãy đăng nhập';
  syncRun();
  if(previousMst!==portalMst&&skuSyncUserId){
    void refreshTendooPhoneFromStorage().catch(()=>{});
    void restoreStockCatalog().catch(error=>log('Không đổi được danh mục SKU theo MST: '+error.message,'warn'));
  }
}


async function init() {
  tabId = await findTab();
  if (!tabId) { setConnected(false); return; }
  let info;
  try { info = await ask({ type: 'info' }); } catch {
    // Tab mở trước khi cài/tải lại extension → chưa có content script
    setConnected(false);
    connErr = log('Hãy đăng nhập cổng Thuế trong khung MST của Add-on.', 'warn');
    tabId = null; return;
  }
  connErr?.remove(); connErr = null;
  if (info.error) log(info.error, 'error');
  setConnected(!!info.ready, info);
  setBusy(!!info.busy);
  if(info.busy)ensureJobPort().postMessage({type:'attach'});
}


// Khoảng chọn nhanh
function presets() {
 const now=new Date(),y=now.getFullYear(),m=now.getMonth(),d=now.getDate();
 const dt=(year,month,day)=>new Date(year,month,day);
 const today=dt(y,m,d),yesterday=dt(y,m,d-1),week=dt(y,m,d-(today.getDay()+6)%7);
 const before=(date,n)=>dt(date.getFullYear(),date.getMonth(),date.getDate()-n);
 const cap=(a,b)=>[a,b>today?today:b];
 const mon=n=>cap(dt(y,n,1),dt(y,n+1,0));
 const quarter=n=>cap(dt(y,n*3,1),dt(y,n*3+3,0));
 const q=Math.floor(m/3);
 return [
 ['today','Hôm nay',[today,today]],['thisWeek','Tuần này',[week,today]],['thisMonth','Tháng này',mon(m)],['thisYear','Năm nay',[dt(y,0,1),today]],
 ['yesterday','Hôm qua',[yesterday,yesterday]],['lastWeek','Tuần trước',[before(week,7),before(week,1)]],['lastMonth','Tháng trước',[dt(y,m-1,1),dt(y,m,0)]],['lastYear','Năm trước',[dt(y-1,0,1),dt(y-1,11,31)]],
 ...Array.from({length:12},(_,i)=>['month'+i,'Tháng '+(i+1),mon(i)]),
 ...['Quý I','Quý II','Quý III','Quý IV'].map((label,i)=>['quarter'+i,label,quarter(i)]),
 ['thisQuarter','Quý này',quarter(q)],['lastQuarter','Quý trước',[dt(y,(q-1)*3,1),dt(y,q*3,0)]],['firstHalf','6 tháng đầu năm',cap(dt(y,0,1),dt(y,6,0))],['lastHalf','6 tháng cuối năm',cap(dt(y,6,1),dt(y,12,0))]
 ].map(([key,label,range])=>({key,label,range:range.map(iso)}));
}
let activePreset = null;
function preset(kind) {
  const p = presets().find((x) => x.key === kind);
  if (!p||p.range[0]>p.range[1]||p.range[1]>limits().max) return;
  [$('from').value, $('to').value] = p.range;
  activePreset = kind; renderPresets();
  checkRange();
  picker?.refresh(true);
}
function renderPresets() {
  $('presets').replaceChildren(...presets().map((p) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + (p.key === activePreset ? ' active' : ''); b.textContent = p.label;
    b.title = `${toVN(p.range[0])} – ${toVN(p.range[1])}`;
    b.disabled=p.range[0]>p.range[1]||p.range[1]>limits().max;
    b.setAttribute('aria-pressed', String(p.key === activePreset));
    b.addEventListener('click', () => { preset(p.key); picker?.close(); });
    return b;
  }));
}


// Khoảng ngày người dùng chọn được chia thành các đợt tra cứu ở tầng API.
const fullDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && +v.slice(0, 4) >= 2000;
const limits = () => ({ min: '2018-01-01', max: iso(new Date()) });
function maxTo(_from) { return limits().max; }
function rangeError() {
  const from = $('from').value, to = $('to').value;
  if (!fullDate(from) || !fullDate(to)) return 'Hãy chọn Từ ngày và Đến ngày';
  if (to > limits().max) return 'Đến ngày không được sau hôm nay';
  if (from > to) return 'Từ ngày không được sau Đến ngày';
  return null;
}
function checkRange() {
  const err = rangeError();
  $('rangeHint').textContent = err || '';
  $('rangeHint').classList.toggle('error', !!err);
  $('toText').classList.toggle('invalid', !!err);
  summarize();
  return !err;
}
function clampTo() {
  const from = $('from').value, to = $('to').value;
  if (!fullDate(from)) return;
  const max = maxTo(from), today = iso(new Date());
  if (!fullDate(to) || to < from || to > max) { $('to').value = today >= from && today <= max ? today : max; picker?.refresh(); }
}
$('from').addEventListener('input', () => { activePreset = null; renderPresets(); checkRange(); });
$('from').addEventListener('change', () => { clampTo(); checkRange(); });
$('to').addEventListener('input', () => { activePreset = null; renderPresets(); checkRange(); });


const checked = (name) => name==='form'?['hddt','mtt']:[...document.querySelectorAll(`input[name=${name}]:checked`)].map((i) => i.value);
function formats() {
  // Keep a single PDF checkbox; set obsolete PDF Goc flag false.
  const selected=checked('fmt');
  const f=Object.fromEntries(['excel','xml','pdf','html'].map(k=>[k,selected.includes(k)]));
  f.pdfOriginal=false;
  f.lines=f.excel;
  return f;
}
const SHEETS = ['risk', 'seller', 'adjust', 'reduction', 'hdkd', 'gtgt', 'tendoo'];
// All supplemental Excel sheets are on by default. Stock-file export requires
// an existing product catalog; when missing it is skipped rather than blocking search.
const sheets = () => Object.fromEntries(SHEETS.map(k => [k,
  k==='tendoo'?!!$('tendooSyncCheck').checked&&tendooReady():
   !!document.querySelector('input[name="sheet"][value="'+k+'"]:checked')]));


/* Stock import templates are bundled, only the product catalog is uploaded. */
let stockPlatform='tendoo',tendooCatalog=null;
let tendooTemplate=TendooImport.builtinTemplate(stockPlatform);
let tendooMappingRequest=null,tendooPendingNames=[],tendooSavedLinks={};
let tendooQueueRefreshId=null;
let skuOverlayTabId=null,skuOverlayReadyMapping=null;
const TENDOO_LINKS_KEY='autotax_tendoo_sku_links_v1';
const STOCK_SETTINGS_KEY='autotax_stock_import_settings_v1';
const STOCK_EXPORT_KEY='autotax_stock_export_opt_in_v1';
const STOCK_IMPORT_KEY='autotax_stock_import_list_opt_in_v1';
const TENDOO_IDENTITY_KEY='autotax_tendoo_identity_binding_v12425_';
let tendooIdentityPendingScope=null;
// DATA365 removed: the SKU and product-name mappings never leave this device.
let skuSyncUserId=null,skuSyncAccessToken=null,stockLoadSeq=0,stockFilename='',stockCatalogRevision='';
const stockCache=globalThis.AutoTaxStockCatalog;
const stockMst=()=>normalizeMst(globalThis.DemoNativeAuth?.selectedMst?.()||portalMst||'');
// A user-approved Tendoo account/store binding is scoped to AutoTax account + GDT MST.
// This UI never collects a Tendoo password or auth token.
const tendooIdentityScope=(userId=skuSyncUserId,mst=stockMst())=>({userId:String(userId||''),mst:String(mst||'')});
const tendooIdentityStorageKey=({userId,mst})=>TENDOO_IDENTITY_KEY+userId+'_'+String(mst||'').replace(/\D/g,'');
function renderTendooPhoneEditor(phone='',name=''){
  const raw=String(phone||'').replace(/\D/g,'');
  const saved=raw.startsWith('84')&&raw.length===11?'0'+raw.slice(2):raw;
  $('tendooPhoneSavedRow').hidden=!saved;
  $('tendooPhoneEditRow').hidden=!!saved;
  $('tendooPhoneSavedValue').textContent=saved;
  $('tendooNameSavedValue').textContent=String(name||'').trim()||'Tên cửa hàng chưa đặt';
  $('tendooAccountName').value=String(name||'').trim();
  $('tendooAccountPhone').value=saved;
  $('tendooPhoneVerifiedLabel').hidden=!saved;
  $('tendooAccountPhoneStatus').textContent=saved?'':
    'Nhập Tên và SĐT trong Thông tin cửa hàng Tendoo, sau đó bấm Lưu.';
}
async function refreshTendooPhoneFromStorage(){
  const field=$('tendooAccountPhoneWrap');
  field.hidden=!$('tendooImportCheck').checked;
  if(field.hidden)return;
  const scope=tendooIdentityScope();
  const stored=(await chrome.storage.local.get(tendooIdentityStorageKey(scope)))
    [tendooIdentityStorageKey(scope)];
  if(scope.userId!==(skuSyncUserId||'')||scope.mst!==stockMst())return;
  renderTendooPhoneEditor(stored?.phone||'',stored?.name||'');
}
$('tendooPhoneChange').addEventListener('click',()=>{
  $('tendooPhoneEditRow').hidden=false;
  $('tendooPhoneSavedRow').hidden=true;
  $('tendooPhoneVerifiedLabel').hidden=true;
  $('tendooAccountPhone').focus();
  $('tendooAccountPhoneStatus').textContent='';
});
$('tendooPhoneSave').addEventListener('click',async()=>{
  const button=$('tendooPhoneSave'),scope=tendooIdentityScope();
  if(!scope.userId||!scope.mst){$('tendooAccountPhoneStatus').textContent='Hãy đăng nhập AutoTax và chọn MST trước.';return}
  const phone=$('tendooAccountPhone').value.trim(),name=$('tendooAccountName').value.trim();button.disabled=true;
  try{
    const response=await chrome.runtime.sendMessage({type:'autotax-tendoo-identity-bind',...scope,phone,name});
    if(!response?.ok)throw Error(response?.error||'Không thể xác minh SĐT tại Tendoo.');
    if(scope.userId!==(skuSyncUserId||'')||scope.mst!==stockMst()||!$('tendooImportCheck').checked)return;
    renderTendooPhoneEditor(phone,name);
    $('tendooPhoneVerifiedLabel').hidden=false;
    $('tendooAccountPhoneStatus').textContent='';
  }catch(error){
    $('tendooAccountPhoneStatus').textContent='Thông tin chưa đúng, vui lòng kiểm tra lại';
  }finally{button.disabled=false}
});
function showTendooIdentityDialog(message,scope){
  tendooIdentityPendingScope=scope||tendooIdentityScope();
  $('tendooIdentityPopupPhone').value=$('tendooAccountPhone').value.trim();
  $('tendooIdentityPopupName').value=$('tendooAccountName').value.trim();
  $('tendooIdentityDialogMessage').textContent=String(message||'Cần xác minh phiên Tendoo trước khi nhập hàng.');
  $('tendooIdentityPopupStatus').textContent='Chưa cập nhật. Không có lệnh nhập hoặc hủy nào được gửi.';
  const popup=$('tendooIdentityDialog');if(!popup.open)popup.showModal();
}
$('tendooAccountName').addEventListener('input',()=>{
  $('tendooPhoneVerifiedLabel').hidden=true;
  $('tendooAccountPhoneStatus').textContent='Tên và SĐT cần trùng với cửa hàng trên Tendoo.';
});
$('tendooAccountPhone').addEventListener('input',()=>{
  $('tendooPhoneVerifiedLabel').hidden=true;
  $('tendooAccountPhoneStatus').textContent='SĐT thay đổi; cần xác minh lại trước khi nhập.';
});
$('tendooIdentityClose').addEventListener('click',()=>$('tendooIdentityDialog').close());
$('tendooIdentityUpdate').addEventListener('click',async()=>{
  const btn=$('tendooIdentityUpdate');btn.disabled=true;
  const scope=tendooIdentityPendingScope||tendooIdentityScope();
  try{
    const phone=$('tendooIdentityPopupPhone').value.trim(),name=$('tendooIdentityPopupName').value.trim();
    const response=await chrome.runtime.sendMessage({type:'autotax-tendoo-identity-bind',...scope,phone,name});
    if(!response?.ok)throw Error(response?.error||'Không thể xác minh phiên Tendoo.');
    if(scope.userId!==(skuSyncUserId||'')||scope.mst!==stockMst())return;
    renderTendooPhoneEditor(phone,name);
    $('tendooPhoneVerifiedLabel').hidden=false;
    $('tendooAccountPhoneStatus').textContent='';
    $('tendooIdentityPopupStatus').textContent='Đã cập nhật. Bấm Lưu Nháp hoặc Nhập Hàng lại để xác nhận phiếu.';
    $('tendooIdentityDialog').close();
  }catch(error){
    $('tendooIdentityPopupStatus').textContent=error.message||String(error);
  }finally{btn.disabled=false}
});
function showTendooPlanDialog(reason=''){
 const modal=$('autotaxTendoo365Dialog');
 const mst=stockMst();
 const label=$('autotaxTendoo365Message');
 if(label)label.textContent='MST đang tra cứu: '+(mst||'Chưa chọn');
 const price=$('autotaxTendoo365Price');
 if(price)price.textContent='TENDOO365 · 99.000đ / 365 ngày';
 if(modal&&!modal.open)modal.showModal();
 // Display the current server price, never derive payment authority from UI.
 const base=globalThis.AutoTaxContract?.supabase||{};
 if(base.url&&base.publishableKey&&skuSyncAccessToken&&price){
  void fetch(base.url+'/rest/v1/rpc/autotax_tendoo_catalog_v126',{
   method:'POST',cache:'no-store',
   headers:{apikey:base.publishableKey,Authorization:'Bearer '+skuSyncAccessToken,'Content-Type':'application/json'},
   body:'{}',signal:AbortSignal.timeout(8000)
  }).then(async response=>{
   if(!response.ok)throw Error('catalog_unavailable');
   const p=await response.json();
   if(p?.code==='TENDOO365'&&Number.isSafeInteger(p.price_vnd)&&p.validity_days===365)
    price.textContent='TENDOO365 · '+Number(p.price_vnd).toLocaleString('vi-VN')+'đ / 365 ngày';
  }).catch(()=>{});
 }
}
$('autotaxTendoo365Close')?.addEventListener('click',()=>$('autotaxTendoo365Dialog')?.close());
$('autotaxTendoo365Buy')?.addEventListener('click',()=>{
 // Keep the offer dialog visible: its QR stage replaces the offer inside the same popup.
 const mst=stockMst();
 if(!mst)return log('Chọn MST đang tra cứu trước khi mua gói Tendoo.','warn');
 void openTendooCheckout(mst);
});
async function requireTendoo365ForMst(userId,mst,{showOffer=false}={}){
 let result;
 try{result=await chrome.runtime.sendMessage({type:'autotax-tendoo-entitlement-check',userId,mst})}
 catch(error){result={allowed:false,reason:'Không xác minh được quyền Nhập Tendoo trên máy chủ.',reason_code:'network_error'}}
 if(result?.allowed===true){
  if($('autotaxTendoo365Dialog')?.open)$('autotaxTendoo365Dialog').close();
  return true;
 }
 // A purchase offer is appropriate ONLY when the authoritative RPC
 // confirms no package. A broken message channel must not sell another one.
 const message=String(result?.reason||'Chưa xác minh được quyền TENDOO365.');
 if(showOffer&&result?.reason_code==='no_package')showTendooPlanDialog(message);
 else log('Nhập hàng Tendoo: '+message,'warn');
 return false;
}
async function verifyTendooIdentityBeforeImport(queue){
  const scope=tendooIdentityScope(queue.userId,queue.mst);
  const phone=$('tendooAccountPhone').value.trim();
  try{
    const response=await chrome.runtime.sendMessage({type:'autotax-tendoo-identity-verify',...scope,phone});
    if(!response?.ok){
      showTendooIdentityDialog(response?.error||'Phiên Tendoo chưa khớp.',scope);
      throw Error('Chưa xác minh SĐT cửa hàng Tendoo. Hãy cập nhật SĐT trong popup.');
    }
    $('tendooPhoneVerifiedLabel').hidden=false;
    $('tendooAccountPhoneStatus').textContent='';
  }catch(error){
    if(!$('tendooIdentityDialog').open)showTendooIdentityDialog(error.message,scope);
    throw error;
  }
}
async function restoreStockExportOption(){
 const id=skuSyncUserId||'anonymous';
 try{
  const stored=await chrome.storage.local.get(STOCK_EXPORT_KEY);
  if(id!==(skuSyncUserId||'anonymous'))return;
  // Stock modes affect how a search runs. Never restore an old paid
  // "Nhập hàng" choice when reopening the Side Panel: ordinary invoice
  // search must remain independent of TENDOO365 entitlement.
  $('tendooSyncCheck').checked=false;
  $('tendooImportCheck').checked=false;
  updateTendooUi();summarize();
  await refreshTendooPhoneFromStorage();
 }catch(error){console.warn('Chưa đọc được lựa chọn nhập kho:',error.message)}
}
async function saveStockExportOption(){
 const id=skuSyncUserId||'anonymous';
 try{
  const data=await chrome.storage.local.get(STOCK_EXPORT_KEY);
  const state={...(data[STOCK_EXPORT_KEY]||{})};
  state[id]=$('tendooSyncCheck').checked;
  await chrome.storage.local.set({[STOCK_EXPORT_KEY]:state});
  const storedImport=await chrome.storage.local.get(STOCK_IMPORT_KEY);
  const imported={...(storedImport[STOCK_IMPORT_KEY]||{})};
  imported[id]=$('tendooImportCheck').checked;
  await chrome.storage.local.set({[STOCK_IMPORT_KEY]:imported});
 }catch(error){console.warn('Chưa lưu được lựa chọn nhập kho:',error.message)}
}
async function restoreStockCatalog(){
 // The BC_San/Excel stock route is retired. AI tickets query Tendoo directly,
 // so NEVER decrypt or load legacy catalog when using the AI import checkbox.
 if(!$('tendooSyncCheck').checked)return;
 const seq=++stockLoadSeq,user=skuSyncUserId,platform=stockPlatform,token=skuSyncAccessToken,mst=stockMst();
 tendooCatalog=null;tendooSavedLinks={};stockFilename='';stockCatalogRevision='';
 updateTendooUi();
 if(!user||!mst)return;
 const result=await stockCache.restore(user,platform,mst,token);
 if(seq!==stockLoadSeq||user!==skuSyncUserId||platform!==stockPlatform||mst!==stockMst())return;
 if(result.catalog){
  tendooCatalog=result.catalog.products;stockFilename=result.catalog.filename||'';stockCatalogRevision=result.catalog.revisionId||result.catalog.updatedAt||'';
  await loadTendooLinks();
  if(result.warning)log('Danh mục cục bộ đã tải; đồng bộ online: '+result.warning,'warn');
  updateTendooUi();
 }else{
  updateTendooUi();
  if(result.warning)log('Danh mục SKU cục bộ của MST '+mst+': '+result.warning,'warn');
 }
}
function clearSkuSelectionsFromPreviousCatalog(){
 // Do not trust manually selected SKUs from a previous BC_San_Pham revision.
 for(const input of $('tendooMissingList').querySelectorAll('input[type="hidden"][data-key]'))
   input.value='';
}
async function replaceStockCatalog(file){
 if(!file)return;
 const user=skuSyncUserId,platform=stockPlatform,token=skuSyncAccessToken,mst=stockMst();
 if(!user)throw Error('Hãy đăng nhập AutoTax trước khi lưu danh mục hàng hóa.');
 if(!mst)throw Error('Hãy đăng nhập MST cần dùng file SKU trước khi tải danh mục.');
 const parsed=await TendooImport.catalog(file,platform);
 if(user!==skuSyncUserId||platform!==stockPlatform||mst!==stockMst())throw Error('Tài khoản, MST hoặc nền tảng đã thay đổi, hãy tải file lại.');
 const payload=stockCache.makePayload(file.name,parsed,mst);
 // The new BC_San_Pham file replaces both SKU catalog and all learned links.
 await discardAllTendooLinks(user,platform,mst,token);
 await stockCache.saveLocal(user,platform,mst,payload);
 tendooCatalog=parsed;stockFilename=payload.filename;stockCatalogRevision=payload.revisionId||payload.updatedAt;
 tendooSavedLinks={};
 clearSkuSelectionsFromPreviousCatalog();
 updateTendooUi();
 return {count:parsed.length,synced:false};
}
const skuStorageKey=()=>skuSyncUserId+':'+stockPlatform+':'+(stockMst()||'global')+'::aliases-v3';
const skuCloudKey=()=> 'aliases:'+(stockMst()||'global')+':'+(stockCatalogRevision||'original');
const skuSyncHeaders=()=>({
 apikey:SKU_SYNC_APIKEY,Authorization:'Bearer '+skuSyncAccessToken,
 'Content-Type':'application/json'
});
function tendooCatalogKey(){
  if(!tendooCatalog?.length)return '';
  let hash=2166136261;
  for(const product of tendooCatalog){
    const value=product.sku+'|'+product.name+'\n';
    for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619)>>>0;
  }
  return stockPlatform+'-catalog-'+tendooCatalog.length+'-'+hash.toString(16);
}
async function loadTendooLinks(){
 tendooSavedLinks={};
 if(!tendooCatalog?.length)return;
 const data=(await chrome.storage.local.get(TENDOO_LINKS_KEY))[TENDOO_LINKS_KEY]||{};
 const known=new Set(tendooCatalog.map(p=>p.sku));
 tendooSavedLinks=Object.fromEntries(Object.entries(data[skuStorageKey()]||{})
  .filter(([name,sku])=>name&&known.has(sku)));
}
async function keepTendooLinks(mapping){
 const known=new Set((tendooCatalog||[]).map(p=>p.sku));
 const accepted=Object.fromEntries(Object.entries(mapping||{}).filter(([key,sku])=>key&&known.has(sku)));
 if(!Object.keys(accepted).length)return;
 const data=(await chrome.storage.local.get(TENDOO_LINKS_KEY))[TENDOO_LINKS_KEY]||{};
 tendooSavedLinks={...tendooSavedLinks,...accepted};
 data[skuStorageKey()]=tendooSavedLinks;
 await chrome.storage.local.set({[TENDOO_LINKS_KEY]:data});
 updateTendooUi();
}
async function discardAllTendooLinks(user,platform,mst){
 const key=user+':'+platform+':'+mst+'::aliases-v3';
 const data=(await chrome.storage.local.get(TENDOO_LINKS_KEY))[TENDOO_LINKS_KEY]||{};
 delete data[key];
 await chrome.storage.local.set({[TENDOO_LINKS_KEY]:data});
 tendooSavedLinks={};
}
const tendooDialog=$('tendooSettingsDialog');
function tendooStatus(message,error=false){
  const el=$('tendooSetupStatus');el.textContent=message;
  el.style.color=error?'#b91c1c':'#166534';
}
const misaSettings=()=>({
  warehouse:$('misaWarehouse').value.trim(),
  lastDocNumber:$('misaLastDoc').value.trim()
});
function stockSettingsValid(){
  if(stockPlatform!=='misa')return true;
  const settings=misaSettings();
  if(!settings.warehouse)return false;
  try{TendooImport.nextDocumentNumber(settings.lastDocNumber,1);return true}
  catch{return false}
}
const tendooReady=()=>Array.isArray(tendooCatalog)&&tendooCatalog.length>0&&
  !!tendooTemplate?.headers?.length&&stockSettingsValid();
function updateTendooUi(){
  $('tendooSummary').hidden=!($('tendooSyncCheck').checked||$('tendooImportCheck').checked);
  const data365Btn=$('tendooData365Buy');
  if(data365Btn){data365Btn.hidden=true;data365Btn.disabled=true;}
  const label=stockPlatform==='misa'?'MISA':'Tendoo';
  $('tendooSummaryText').textContent=tendooReady()?
    label+': '+tendooCatalog.length+' mã hàng · '+Object.keys(tendooSavedLinks).length+
      ' liên kết đã lưu · danh mục '+(stockFilename||'đã ghi nhớ'):
    label+': cần tải '+(stockPlatform==='misa'?'Danh sách hàng hóa':'BC_San_Pham')+
      (stockPlatform==='misa'?' và nhập Mã kho / Mã chứng từ gần nhất.':'.');
  const hasSkuSample=!!tendooCatalog?.length;
  const shortStatus=$('tendooQuickStatus');
  if(shortStatus){
   shortStatus.textContent=hasSkuSample?'Đã có mẫu SKU '+label:'Chưa có mẫu SKU '+label;
   shortStatus.classList.toggle('has-sku',hasSkuSample);
   shortStatus.classList.toggle('missing-sku',!hasSkuSample);
   shortStatus.title=$('tendooSummaryText').textContent;
  }
  $('tendooQuickSetup').textContent=hasSkuSample?'Cập nhật mẫu':'Cập nhật file mẫu';
  if(stockPlatform!=='tendoo'||!tendooReady())
   $('openTendooDemoQueue').hidden=true;
}
function refreshPlatformFields(){
  const misa=stockPlatform==='misa';
  $('misaStockSettings').hidden=!misa;
  $('stockCatalogLabel').textContent=misa?
    '2. Tải Danh sách hàng hóa MISA (.xlsx)':
    '2. Tải báo cáo sản phẩm BC_San_Pham_*.xlsx';
  $('stockTemplateInfo').textContent=misa?
    'MISA eShop: mẫu nhap_khau_hang_hoa (22 cột phiếu nhập kho) tích hợp sẵn.':
    'Tendoo: mẫu nhập kho GTGT (11 cột) tích hợp sẵn.';
  $('stockPlatform').value=stockPlatform;
  tendooTemplate=TendooImport.builtinTemplate(stockPlatform);
  updateTendooUi();
}
function openTendooSettings(){
  refreshPlatformFields();
  if(!tendooDialog.open)tendooDialog.showModal();
  tendooStatus(tendooReady()?
    'Đã đọc '+tendooCatalog.length+' mã hàng, mẫu '+stockPlatform.toUpperCase()+' tích hợp.':
    'Chọn file danh mục sản phẩm, rồi hoàn tất các ô bắt buộc.');
}
async function storeStockSettings(){
  await chrome.storage.local.set({[STOCK_SETTINGS_KEY]:{platform:stockPlatform,...misaSettings()}});
}
for(const tick of ['tendooSyncCheck','tendooImportCheck'])$(tick).addEventListener('change',async()=>{
  // Generating/downloading XLSX stock receipts is free. Only direct
  // provider import mutates Tendoo and needs TENDOO365.
  if(tick==='tendooImportCheck'&&$(tick).checked){
   const scope=tendooIdentityScope();
   if(!await requireTendoo365ForMst(scope.userId,scope.mst,{showOffer:true})){
    $(tick).checked=false;updateTendooUi();summarize();return;
   }
  }
  if($(tick).checked)$(tick==='tendooSyncCheck'?'tendooImportCheck':'tendooSyncCheck').checked=false;
  updateTendooUi();
  window.AutoTaxAiProgressRender?.('NOT_STARTED');
  void refreshTendooPhoneFromStorage();
  // Only the encrypted local cache is consulted for the selected MST.
  // Only ask for a file when that MST truly has no saved catalog.
  if($('tendooSyncCheck').checked&&!tendooReady()){
   if(!stockMst()){log('Chọn MST trong hồ sơ trước để khôi phục mẫu SKU đã lưu.','warn');return;}
   void restoreStockCatalog().then(()=>{
    if($('tendooSyncCheck').checked&&!tendooReady())openTendooSettings();
    else if(tendooReady())log('Đã tự khôi phục mẫu SKU '+stockPlatform.toUpperCase()+' cho MST '+(stockMst()||'đang chọn')+'.','ok');
   }).catch(error=>{log('Không khôi phục được mẫu SKU: '+error.message,'warn');openTendooSettings()});
  }
  void saveStockExportOption();
  summarize();
  if(tick==='tendooImportCheck'&&$(tick).checked){
    // If the user already scanned, jump straight to the AI cards.
    void getStockQueue().then(()=>showStockQueueScreen()).catch(()=>{
      log('Đã bật AI. Bấm Tìm kiếm để lập danh sách hóa đơn mua vào.', 'ok');
    });
  }
});
$('tendooConfigureBtn').addEventListener('click',openTendooSettings);
$('tendooQuickSetup').addEventListener('click',openTendooSettings);
$('openTendooDemoQueue').addEventListener('click',async()=>{
 try{
  const q=(await chrome.storage.session.get('autotax_demo_tendoo_queue')).autotax_demo_tendoo_queue;
  if(!q||q.userId!==skuSyncUserId||q.mst!==stockMst()||
     Date.now()-Number(q.createdAt)>2*60*60*1000||q.platform!=='tendoo')
   throw Error('Phiên nhập hàng không còn phù hợp với tài khoản hoặc MST. Hãy quét lại.');
  await showStockQueueScreen();
 }catch(error){$('openTendooDemoQueue').hidden=true;log(error.message,'warn')}
});
$('stockPlatform').addEventListener('change',()=>{
  stockPlatform=$('stockPlatform').value;
  tendooCatalog=null;tendooSavedLinks={};$('tendooCatalogFile').value='';
  refreshPlatformFields();
  void restoreStockCatalog().then(()=>{
   tendooStatus(tendooCatalog?'Đã khôi phục '+tendooCatalog.length+' mã hàng cục bộ/online.':
     'Hãy tải danh sách hàng hóa '+stockPlatform.toUpperCase()+'.');
  }).catch(e=>tendooStatus(e.message,true));
});
async function refreshStockQueueAfterCatalogUpload(){
  if(tendooMappingRequest)return recheckSkuPopupAfterCatalogUpdate();
  let q;
  try{q=await getStockQueue()}catch{return}
  const products=tendooCatalog||[];
  const refreshed={...q,products,links:{},createdAt:Date.now()};
  await chrome.storage.session.set({[STOCK_QUEUE_SESSION]:refreshed});
  stockUiQueue=refreshed;
  const rows=refreshed.invoices.map(i=>i.row);
  const details=new Map(refreshed.invoices.map(i=>[i.row.key,{lines:i.lines}]));
  const unresolved=TendooImport.missing(rows,details,products,{});
  if(unresolved.length){
    document.body.classList.remove('autotax-stock-list-view');
    $('tendooImportScreen').hidden=true;
    const requestId='queue-refresh-'+crypto.randomUUID();
    tendooQueueRefreshId=requestId;
    mapUnknownTendoo({requestId,names:unresolved});
    stockStatus('Danh mục vừa được thay thế. Cần liên kết lại '+unresolved.length+' sản phẩm trước khi vào danh sách.',true);
  }else{
    await showStockQueueScreen();
    stockStatus('Đã ghép đủ SKU mới, mở lại danh sách nhập hàng.');
  }
}
$('tendooCatalogFile').addEventListener('change',async e=>{
  const file=e.target.files?.[0];if(!file)return;
  tendooCatalog=null;updateTendooUi();tendooStatus('Đang đọc danh mục sản phẩm...');
  try{
    const result=await replaceStockCatalog(file);
    await refreshStockQueueAfterCatalogUpload();
    tendooStatus('Đã làm mới '+result.count+' mã SKU, đã xóa toàn bộ liên kết cũ. '+
      ' · chỉ lưu cục bộ trên thiết bị này.');
  }catch(err){tendooStatus('Danh mục không hợp lệ: '+err.message,true)}
  updateTendooUi();
});
$('tendooReplaceCatalog').addEventListener('click',()=>$('tendooReplacementFile').click());
$('tendooReplacementFile').addEventListener('change',async event=>{
 const file=event.target.files?.[0];if(!file)return;
 try{
  const result=await replaceStockCatalog(file);
  log('Đã ghi đè file mẫu mới: '+result.count+' mã hàng'+(result.synced?' · đã đồng bộ online':' · lưu trên máy'),'ok');
  await refreshStockQueueAfterCatalogUpload();
 }catch(error){log('Không cập nhật được file mẫu: '+error.message,'error')}
 finally{event.target.value=''}
});
for(const id of ['misaWarehouse','misaLastDoc'])$(id).addEventListener('input',updateTendooUi);
$('tendooSettingsApply').addEventListener('click',async()=>{
  if(!tendooReady())return tendooStatus('Thiếu danh mục, mã kho hoặc mã chứng từ gần nhất không hợp lệ.',true);
  try{
    await storeStockSettings();tendooDialog.close();
    log(stockPlatform.toUpperCase()+': đã cấu hình '+tendooCatalog.length+
      ' mã hàng và mẫu nhập kho tích hợp.','ok');
  }catch(e){tendooStatus('Lỗi lưu cấu hình: '+e.message,true)}
});
$('tendooSettingsCancel').addEventListener('click',()=>{
  tendooDialog.close();
  if(!tendooReady()){
   $('tendooSyncCheck').checked=false;
   void saveStockExportOption();
  }
  updateTendooUi();summarize();
});
chrome.storage.local.get([STOCK_SETTINGS_KEY,'autotax_misa_last_document_v1']).then(data=>{
  const old=data[STOCK_SETTINGS_KEY]||{};
  stockPlatform=old.platform==='misa'?'misa':'tendoo';
  $('misaWarehouse').value=old.warehouse||'';
  $('misaLastDoc').value=data.autotax_misa_last_document_v1||old.lastDocNumber||'';
  refreshPlatformFields();
  // The SKU catalog may contain tens of thousands of items. Do not decrypt,
  // parse or reconcile it during ordinary invoice-search startup; load it
  // only after the user actually opts into the stock workflow.
  if($('tendooSyncCheck').checked)
   void restoreStockCatalog().catch(e=>log('Không khôi phục được danh mục: '+e.message,'warn'));
}).catch(()=>{});
// SKU reconciliation is contained in the Add-on popup; no external mapper tab.
// Return results from the original standalone SKU matching tab.
chrome.runtime.onMessage.addListener((message,_sender,reply)=>{
 if(message?.type==='demo-native-allocate-spn'){
  (async()=>{
   if(message.requestId!==tendooMappingRequest||!tendooPendingNames.length)
     throw Error('Phiên liên kết đã hết hạn.');
   if(stockPlatform!=='tendoo')throw Error('Chỉ mẫu Tendoo hỗ trợ tạo sản phẩm.');
   const entries=await allocateAddonSpn(tendooPendingNames);
   return {ok:true,entries};
  })().then(reply,e=>reply({ok:false,error:e.message}));
  return true;
 }
 if(message?.type==='demo-native-mapping'){
  finishTendooMapping(message.requestId,message.mapping)
   .then(()=>reply({ok:true}),error=>reply({ok:false,error:error.message}));
  return true;
 }
 if(message?.type==='demo-native-stock-catalog'){
  (async()=>{
   if(message.requestId!==tendooMappingRequest||!skuSyncUserId)
    throw Error('Phiên ánh xạ SKU đã hết hạn hoặc không có tài khoản.');
   const products=message.products;
   if(!Array.isArray(products)||!products.length||products.length>25000||
    products.some(p=>!p||typeof p.sku!=='string'||typeof p.name!=='string'))
    throw Error('File mẫu sản phẩm không hợp lệ.');
   const mst=normalizeMst(portalMst);
   if(!mst)throw Error('Hãy đăng nhập MST trước khi cập nhật file SKU.');
   const payload=stockCache.makePayload(message.filename,products,mst);
   await discardAllTendooLinks(skuSyncUserId,stockPlatform,mst,skuSyncAccessToken);
   await stockCache.saveLocal(skuSyncUserId,stockPlatform,mst,payload);
   tendooCatalog=products;stockFilename=payload.filename;stockCatalogRevision=payload.revisionId||payload.updatedAt;
   tendooSavedLinks={};
   clearSkuSelectionsFromPreviousCatalog();
   updateTendooUi();
   await refreshStockQueueAfterCatalogUpload();
   return {ok:true,count:products.length};
  })().then(reply,e=>reply({ok:false,error:e.message}));
  return true;
 }
 return false;
});
async function finishTendooMapping(requestId,mapping){
  if(requestId!==tendooMappingRequest)throw Error('Phiên liên kết đã kết thúc.');
  if(!port&&requestId!==tendooQueueRefreshId)throw Error('Không có phiên liên kết SKU đang chờ.');
  if(!mapping||typeof mapping!=='object')throw Error('Dữ liệu liên kết không hợp lệ.');
  const known=new Set((tendooCatalog||[]).map(p=>p.sku));
  const accepted=Object.fromEntries(Object.entries(mapping).filter(([,sku])=>!!sku));
  for(const [key,sku] of Object.entries(accepted)){
    if(!tendooPendingNames.some(entry=>entry.key===key)||!known.has(sku))
      throw Error('Mã sản phẩm không hợp lệ: '+key);
  }
  // Import mode requires every stockable item to match before releasing the scan.
  const merged={...tendooSavedLinks,...accepted};
  const stillUnmatched=$('tendooImportCheck').checked?tendooPendingNames.filter(entry=>
    !TendooImport.canImportInvoice({kind:'purchase'},[
      {ten:entry.name,ma:entry.code,sl:1,dgia:0}],tendooCatalog||[],merged)):[];
  if(Object.keys(accepted).length)await keepTendooLinks(accepted);
  if(stillUnmatched.length){
    log('Đã ghi nhớ '+Object.keys(accepted).length+' liên kết; còn '+stillUnmatched.length+
      ' tên hàng chưa khớp SKU. Chưa cho phép nhập hàng.','warn');
    return false;
  }
  const skipped=tendooPendingNames.length-Object.keys(accepted).length;
  if(requestId===tendooQueueRefreshId){
    let q=await getStockQueue();
    q={...q,products:tendooCatalog||[],links:{...tendooSavedLinks,...accepted}};
    const allReady=q.invoices.every(i=>TendooImport.canImportInvoice(
      i.row,i.lines,q.products,q.links));
    if(!allReady)throw Error('Còn hóa đơn thiếu SKU, chưa thể vào danh sách nhập hàng.');
    await chrome.storage.session.set({[STOCK_QUEUE_SESSION]:q});
    tendooQueueRefreshId=null;
  }else{
    port.postMessage({type:'tendoo-map-response',requestId,
      mapping:{...tendooSavedLinks,...accepted},products:tendooCatalog||[]});
  }
  tendooMappingRequest=null;tendooPendingNames=[];
  skuOverlayReadyMapping=null;skuOverlayTabId=null;
  $('autotaxSkuHold').hidden=true;
  document.body.classList.remove('autotax-sku-hold');
  showBcRefreshGuide(null);
  const dialog=$('tendooMatchDialog');
  if(dialog.open)dialog.close();
  if(requestId.startsWith('queue-refresh-'))await showStockQueueScreen();
  log('Đã liên kết '+Object.keys(accepted).length+' mã hàng; danh mục đã kiểm tra lại.','ok');
  return true;
}
// Local SPN registry: stable ten digits, no duplicates after reopening the preview.
async function allocateAddonSpn(entries){
 const list=(entries||[]).map(x=>({...x}));
 const key='autotax_spn_10digit_registry_v12424_'+(skuSyncUserId||'anonymous')+'_'+(stockMst()||'global');
 const stored=(await chrome.storage.local.get(key))[key]||{};
 const registry={...stored.codes};
 const catalogCodes=new Set((tendooCatalog||[]).map(p=>String(p.sku||'')));
 let next=Number(stored.next);
 if(!Number.isSafeInteger(next)||next<1000000000||next>=10000000000){
   const seed=new Uint32Array(1);crypto.getRandomValues(seed);
   next=1000000000+(seed[0]%8000000000);
 }
 const allocated=new Set(Object.values(registry));
 for(const entry of list){
   const name=TendooImport.normalize(entry.name||'');if(!name)continue;
   let code=registry[name];
   if(!/^SPN\d{10}$/.test(code||'')){
     while(next<10000000000&&(catalogCodes.has('SPN'+next)||allocated.has('SPN'+next)))next++;
     if(next>=10000000000)throw Error('Đã dùng hết dải SPN 10 chữ số.');
     code='SPN'+next++;registry[name]=code;allocated.add(code);
   }
   entry.code=code;
 }
 await chrome.storage.local.set({[key]:{next,codes:registry}});
 return list;
}
let tendooCreateEntries=[];
async function downloadCreateProductsFile(entries=tendooCreateEntries){
 if(!entries?.length)throw Error('Không có sản phẩm để xuất file.');
 const bytes=TendooImport.makeProductCreationFile(entries);
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 try{await chrome.downloads.download({url,filename:'Tao_Them_SP_Tendoo.xlsx',saveAs:true})}
 finally{setTimeout(()=>URL.revokeObjectURL(url),60000)}
 return entries.length;
}
const PRODUCT_PROGRESS_KEY='autotax_tendoo_product_api_progress_v12302';
let productRunToken='',productRunHideTimer=null;
function productProgressMessage(message){
 if(!message||message.userId!==skuSyncUserId||!message.token)return;
 if(productRunToken&&message.token!==productRunToken)return;
 productRunToken=message.token;
 const progress=$('autotaxTaskProgress');
 const stage=String(message.state||'').toLowerCase(),finished=
  ['success','partial','failed','unknown'].includes(stage);
 if(productRunHideTimer){clearTimeout(productRunHideTimer);productRunHideTimer=null}
 progress.hidden=false;
 const titles={starting:'Đang khởi tạo tác vụ Tendoo',
  uploading:'Đang tải Excel lên Tendoo',confirmed:'Đang tạo sản phẩm',
  processing:'Tendoo đang xử lý sản phẩm',
  success:'Đã nhập sản phẩm thành công',partial:'Tendoo tạo được một phần sản phẩm',
  failed:'Nhập sản phẩm không thành công',unknown:'Chưa xác định kết quả Tendoo'};
 $('autotaxTaskProgressTitle').textContent=titles[stage]||'Đang nhập sản phẩm Tendoo';
 $('autotaxTaskProgressText').textContent=String(message.message||'Đang xử lý…').slice(0,260);
 const total=Number(message.total)||1,done=Number(message.done)||0;
 const start={starting:6,uploading:23,confirmed:52,processing:66,success:100,partial:100,failed:100,unknown:100}[stage]||5;
 $('autotaxTaskProgressBar').value=stage==='processing'?
  Math.max(66,Math.min(98,66+Math.round(32*done/Math.max(1,total)))):start;
 if(finished){
  $('tendooCreatePreviewSave').disabled=false;
  $('tendooCreatePreviewStatus').textContent=String(message.message||'').slice(0,260);
  const final=$('autotaxProductFinalStatus');
  final.hidden=stage==='success';
  if(!final.hidden)final.textContent=stage==='unknown'?
   'Kết quả cũ chưa chắc chắn. Có thể kiểm tra Upload ID hoặc chủ động nhập lại; Tendoo sẽ kiểm tra SKU trùng.':
   'Có thể bấm nhập lại. Mẫu SKU chỉ ghi các mã Tendoo xác nhận thành công.';
  $('autotaxProductResume').hidden=stage!=='unknown'||!message.uploadId;
  // A partially completed batch can have correctly confirmed SKU rows.
  // Refresh whenever a verified subset was actually persisted, even if 5/10.
  if(message.catalogStatus==='saved'||Number(message.catalogAdded||0)>0){
   void restoreStockCatalog().then(async()=>{
    log('Đã bổ sung '+Number(message.catalogAdded||0)+
     ' SKU Tendoo xác nhận vào bộ nhớ mẫu cục bộ.','ok');
    if(tendooMappingRequest)await recheckSkuPopupAfterCatalogUpdate();
   }).catch(error=>log('Chưa tải lại danh mục SKU: '+error.message,'warn'));
  }else if(message.catalogStatus==='catalog_updated_by_user'){
   log('Giữ nguyên mẫu SKU mới do anh vừa tải lên, không ghi đè.','warn');
  }else if(message.catalogStatus==='partial_unverified'){
   log('Tendoo mới trả tổng số thành công, chưa trả SKU cụ thể. Không ghi bừa vào mẫu.','warn');
  }
  const token=message.token;
  productRunHideTimer=setTimeout(()=>{
   if(productRunToken===token)progress.hidden=true;
  },1600);
 }
}
chrome.runtime.onMessage.addListener(message=>{
 if(message?.type==='autotax-tendoo-product-api-progress')productProgressMessage(message);
});
$('autotaxProductResume').addEventListener('click',async()=>{
 const button=$('autotaxProductResume');button.disabled=true;
 try{
  if(!productRunToken)throw Error('Không tìm thấy phiên nhập Tendoo.');
  const result=await chrome.runtime.sendMessage({
   type:'autotax-tendoo-product-api-resume',token:productRunToken
  });
  if(!result?.ok)throw Error(result?.error||'Không đọc lại được Upload ID cũ.');
  button.hidden=true;
 }catch(error){
  $('autotaxProductFinalStatus').textContent=String(error.message||error).slice(0,230);
 }finally{button.disabled=false}
});
async function restoreProductProgressFromWorker(){
 if(!skuSyncUserId)return;
 try{
  const result=await chrome.runtime.sendMessage({type:'autotax-tendoo-product-api-status'});
  const msg=result?.progress;
  if(!msg||msg.userId!==skuSyncUserId)return;
  if(['starting','uploading','confirmed','processing'].includes(msg.state)&&
     Date.now()-Number(msg.at||0)<3*60*1000){
    productProgressMessage(msg);
  }else if(msg.state==='unknown'&&msg.uploadId){
    productRunToken=msg.token;
    $('autotaxProductFinalStatus').hidden=false;
    $('autotaxProductFinalStatus').textContent=
     'Tendoo chưa xác nhận kết quả. Có thể kiểm tra Upload ID hoặc chủ động nhập lại.';
    $('autotaxProductResume').hidden=false;
  }
 }catch{}
}
void restoreProductProgressFromWorker();
async function sendCreateProductsToTendoo(entries){
 if(!Array.isArray(entries)||!entries.length)throw Error('Chưa có sản phẩm để nhập.');
 if(!skuSyncUserId||!stockMst())throw Error('Hãy đăng nhập AutoTax, chọn MST và xác minh Tendoo.');
 if(!await requireTendoo365ForMst(skuSyncUserId,stockMst()))
   throw Error('Chưa có quyền Nhập Tendoo.');
 const bytes=TendooImport.makeProductCreationFile(entries);
 if(bytes.length>5*1024*1024)throw Error('Excel sản phẩm vượt giới hạn 5 MB.');
 const token=crypto.randomUUID();productRunToken=token;
 productProgressMessage({token,userId:skuSyncUserId,state:'starting',message:
  'Đang kiểm tra SĐT cửa hàng Tendoo…',done:0,total:entries.length});
 const result=await chrome.runtime.sendMessage({
  type:'autotax-tendoo-product-api-start',
  token,userId:skuSyncUserId,mst:stockMst(),phone:$('tendooAccountPhone').value.trim(),rows:entries.length,
  skus:entries.map(entry=>String(entry.code||'').toUpperCase()),
  products:entries.map(entry=>({sku:String(entry.code||'').toUpperCase(),
    name:String(entry.name||'').trim(),unit:String(entry.unit||'').trim()})),
  catalogRevision:stockCatalogRevision,
  filename:'Tao_Them_SP_Tendoo.xlsx',base64:encodeStockXlsx(bytes)
 });
 if(!result?.ok)throw Error(result?.error||
  'Tendoo chưa nhận tác vụ. Kiểm tra trạng thái trước khi thử lại.');
 return {count:entries.length,token:result.token};
}
async function openCreateProductsPreview(){
 if(!tendooPendingNames.length)throw Error('Chưa có sản phẩm lệch SKU để tạo mới.');
 tendooCreateEntries=await allocateAddonSpn(tendooPendingNames);
 const body=$('tendooCreatePreviewRows');body.replaceChildren();
 for(const [index,entry] of tendooCreateEntries.entries()){
   const tr=document.createElement('tr');
   for(const value of [entry.code,entry.name,entry.unit||'',Number(entry.price||0).toLocaleString('vi-VN')+' đ']){
     const td=document.createElement('td');td.textContent=String(value);tr.append(td);
   }
   const td=document.createElement('td'),input=document.createElement('input');
   input.type='number';input.min='0';input.step='0.01';input.value=String(Number(entry.salePrice??entry.price??0));input.dataset.index=String(index);
   input.setAttribute('aria-label','Giá bán sản phẩm '+entry.name);
   td.append(input);tr.append(td);body.append(tr);
 }
 $('tendooCreatePreviewStatus').textContent='Chưa gửi dữ liệu. Kiểm tra và bấm Lưu Excel để xác nhận.';
 const dialog=$('tendooCreatePreviewDialog');if(!dialog.open)dialog.showModal();
}
$('tendooCreatePreviewCloseTop').addEventListener('click',()=>$('tendooCreatePreviewDialog').close());
$('tendooCreatePreviewClose').addEventListener('click',()=>$('tendooCreatePreviewDialog').close());
$('tendooCreatePreviewManual').addEventListener('click',async()=>{
 try{
  for(const input of $('tendooCreatePreviewRows').querySelectorAll('input[data-index]')){
   const n=Number(input.value);
   if(!input.value.trim()||!Number.isFinite(n)||n<0)throw Error('Giá bán không hợp lệ.');
   tendooCreateEntries[Number(input.dataset.index)].salePrice=n;
  }
  const count=await downloadCreateProductsFile(tendooCreateEntries);
  $('tendooCreatePreviewStatus').textContent='Đã lưu Excel '+count+' sản phẩm trên máy.';
 }catch(error){$('tendooCreatePreviewStatus').textContent=error.message}
});
$('tendooCreatePreviewSave').addEventListener('click',async()=>{
 const button=$('tendooCreatePreviewSave');button.disabled=true;
 let accepted=false;
 try{
   for(const input of $('tendooCreatePreviewRows').querySelectorAll('input[data-index]')){
     const value=Number(input.value);
     if(input.value.trim()===''||!Number.isFinite(value)||value<0)throw Error('Giá bán không hợp lệ ở dòng '+(Number(input.dataset.index)+1));
     tendooCreateEntries[Number(input.dataset.index)].salePrice=value;
   }
   $('tendooCreatePreviewStatus').textContent='Đang tạo file Excel và gửi tác vụ API nền…';
   const {count}=await sendCreateProductsToTendoo(tendooCreateEntries);
   accepted=true;
   // Enable a later user-initiated retry after this API call returns.
   // The background busy guard prevents simultaneous duplicate submissions.
   button.disabled=false;
   $('tendooCreatePreviewStatus').textContent=
    'Tendoo đang xử lý '+count+' sản phẩm. Chỉ xác nhận thành công khi đủ dòng.';
   const dialog=$('tendooCreatePreviewDialog');
   if(dialog.open)dialog.close();
   log('Đã gửi tác vụ API nền. AutoTax đang theo dõi Upload ID để xác minh, không gửi lại.', 'system');
 }catch(error){
   const message=String(error.message||error).slice(0,230);
   $('tendooCreatePreviewStatus').textContent='Chưa bắt đầu/không thể nhập: '+message;
   productProgressMessage({token:productRunToken,userId:skuSyncUserId,state:'failed',message});
 }finally{if(!accepted)button.disabled=false}
});
async function recheckSkuPopupAfterCatalogUpdate({tabId=skuOverlayTabId}={}){
  if(!tendooMappingRequest)return {ok:false,error:'Không có phiên liên kết SKU đang chờ.'};
  const requestId=tendooMappingRequest;
  const selected={};
  const known=new Set((tendooCatalog||[]).map(p=>p.sku));
  // Keep only selections that are still present in the newly uploaded catalog.
  for(const input of $('tendooMissingList').querySelectorAll('input[type="hidden"][data-key]')){
    if(known.has(input.value))selected[input.dataset.key]=input.value;
  }
  const links={...tendooSavedLinks,...selected};
  const unresolved=tendooPendingNames.filter(entry=>
    !TendooImport.canImportInvoice({kind:'purchase'},
      [{ten:entry.name,ma:entry.code,sl:1,dgia:0}],tendooCatalog||[],links));
  if(!unresolved.length){
    const finished=await finishTendooMapping(requestId,selected);
    if(!finished)throw Error('Chưa xác minh đủ SKU để chuyển sang Nhập hàng.');
    log('Danh mục SKU đã liên kết đầy đủ. Tự chuyển sang giao diện Nhập hàng.','ok');
    return {ok:true,ready:true,remaining:0};
  }
  // In-page SKU popup and Side Panel use one shared catalog and mapping state.
  if(Number.isInteger(tabId)&&tabId===skuOverlayTabId){
    const response=await chrome.tabs.sendMessage(tabId,{
      type:'autotax-stock-map-open',requestId,
      names:unresolved,products:tendooCatalog||[],savedLinks:links
    });
    if(!response?.ok)throw Error('Đã lưu danh mục nhưng popup SKU chưa cập nhật; bấm cập nhật liên kết lần nữa.');
  }else{
    mapUnknownTendoo({requestId,names:unresolved,suppressTab:true});
  }
  log('Vẫn còn '+unresolved.length+' tên sản phẩm lệch SKU. Kiểm tra file tạo sản phẩm/file BC_San_Pham.','warn');
  return {ok:true,ready:false,remaining:unresolved.length,
    warning:'Vẫn còn lệch SKU, vui lòng kiểm tra lại file tạo sản phẩm/file BC_San_Pham'};
}

function mapUnknownTendoo(message){
 const requestId=message.requestId,names=message.names||[];
 tendooMappingRequest=requestId;
 if(!tendooPendingNames.length||!message.suppressTab)tendooPendingNames=names;
 const box=$('tendooMissingList');box.replaceChildren();
 for(const [index,entry] of names.entries()){
   const row=document.createElement('div');row.className='tendoo-missing-row';


   // Left: original product name read directly from the purchase invoice.
   const original=document.createElement('div');original.className='tendoo-original-product';
   const sourceLabel=document.createElement('span');sourceLabel.className='tendoo-field-label';
   sourceLabel.textContent='Sản phẩm gốc · HĐ mua vào';
   const originalName=document.createElement('strong');originalName.textContent=entry.name;
   original.append(sourceLabel,originalName);


   // Right: a searchable and explicitly selected product from BC_San_Pham.
   const target=document.createElement('div');target.className='tendoo-linked-product';
   const label=document.createElement('label');label.className='tendoo-field-label';
   const searchId='tendoo-product-search-'+index;
   label.htmlFor=searchId;label.textContent='Sản phẩm liên kết · danh mục '+stockPlatform.toUpperCase();
   const search=document.createElement('input');search.type='search';
   search.id=searchId;search.className='tendoo-product-search';
   search.placeholder='Tìm tên sản phẩm hoặc SKU...';search.autocomplete='off';
   search.setAttribute('aria-label','Tìm sản phẩm BC_San_Pham liên kết với '+entry.name);
   const hidden=document.createElement('input');hidden.type='hidden';
   hidden.dataset.key=entry.key;
   const selected=document.createElement('div');selected.className='tendoo-selected-product';
   selected.textContent='Chưa liên kết — cần chọn đúng mã trước khi nhập.';
   selected.setAttribute('aria-live','polite');
   const results=document.createElement('div');results.className='tendoo-search-results';
   results.setAttribute('role','listbox');
   results.setAttribute('aria-label','Kết quả tìm sản phẩm cho '+entry.name);
   const showResults=term=>{
     results.replaceChildren();
     const matched=TendooImport.searchCatalog(tendooCatalog||[],term,12);
     if(!matched.length){
       const empty=document.createElement('small');
       empty.textContent='Chưa có sản phẩm; hãy bấm Cập nhật file mẫu SKU.';
       results.append(empty);return;
     }
     for(const product of matched){
       const option=document.createElement('button');option.type='button';
       option.className='tendoo-product-option';
       const productName=document.createElement('strong');productName.textContent=product.name;
       const sku=document.createElement('span');
       sku.textContent='SKU: '+product.sku+(product.unit?' · '+product.unit:'');
       option.append(productName,sku);
       option.addEventListener('click',()=>{
         hidden.value=product.sku;
         search.value=product.name+' · '+product.sku;
         selected.textContent='Đã liên kết: '+product.name+' ('+product.sku+')';
         selected.classList.add('tendoo-selected-valid');
         results.replaceChildren();
       });
       results.append(option);
     }
   };
   search.addEventListener('focus',()=>showResults(search.value));
   search.addEventListener('input',()=>{
     hidden.value='';selected.textContent='Chưa liên kết — vui lòng chọn mã SKU.';
     selected.classList.remove('tendoo-selected-valid');
     showResults(search.value);
   });
   search.addEventListener('keydown',event=>{
     if(event.key==='ArrowDown'){
       const first=results.querySelector('button');
       if(first){event.preventDefault();first.focus()}
     }else if(event.key==='Enter'){
       // Enter inside search selects the first match, not the entire form.
       event.preventDefault();results.querySelector('button')?.click();
     }
   });
   target.append(label,search,hidden,selected,results);
   row.append(original,target);
   box.append(row);
 }
 // The Side Panel is narrow. Open the large, resizable mapper directly
 // over the Tendoo tab; do not show the miniature in-panel dialog first.
 const dialog=$('tendooMatchDialog');if(dialog.open)dialog.close();
 $('autotaxSkuHold').hidden=false;
 $('autotaxSkuContinue').disabled=true;
 document.body.classList.add('autotax-sku-hold');
 showBcRefreshGuide(null);
 void openSkuOverlayOnActiveTab();
}
async function openSkuOverlayOnActiveTab(){
 if(!tendooMappingRequest||!tendooPendingNames.length)return false;
 try{
   // Pin SKU mapping on the real Tendoo working tab, not the tiny Side Panel.
   const [focused]=await chrome.tabs.query({active:true,currentWindow:true});
   const openTendoo=await chrome.tabs.query({currentWindow:true,url:'https://seller-v3.tendoo.vn/*'});
   let tab=openTendoo.find(item=>item.id===focused?.id)||openTendoo[0];
   if(!tab){
     tab=await chrome.tabs.create({url:'https://seller-v3.tendoo.vn/products-v2',active:true});
     // Wait for Tendoo to finish navigation before injecting the large dialog.
     await new Promise((resolve,reject)=>{
       const limit=setTimeout(()=>finish(Error('Tendoo tải quá lâu.')),25000);
       const updated=(id,info)=>{if(id===tab.id&&info.status==='complete')finish()};
       const removed=id=>{if(id===tab.id)finish(Error('Đã đóng tab Tendoo.'))};
       const finish=error=>{
         clearTimeout(limit);chrome.tabs.onUpdated.removeListener(updated);
         chrome.tabs.onRemoved.removeListener(removed);error?reject(error):resolve();
       };
       chrome.tabs.onUpdated.addListener(updated);
       chrome.tabs.onRemoved.addListener(removed);
       void chrome.tabs.get(tab.id).then(v=>{if(v.status==='complete')finish()}).catch(finish);
     });
   }else if(tab.id!==focused?.id){
     await chrome.tabs.update(tab.id,{active:true});
   }
   if(!Number.isInteger(tab.id)||!String(tab.url||'').startsWith('https://seller-v3.tendoo.vn/'))
     throw Error('Không có tab Tendoo đáng tin cậy để liên kết SKU.');
   await chrome.scripting.executeScript({target:{tabId:tab.id},files:['stock-map-overlay.js']});
   const response=await chrome.tabs.sendMessage(tab.id,{
     type:'autotax-stock-map-open',requestId:tendooMappingRequest,
     names:tendooPendingNames,products:tendooCatalog||[],savedLinks:tendooSavedLinks
   });
   if(!response?.ok)throw Error('Trang không phản hồi hộp liên kết SKU.');
   skuOverlayTabId=tab.id;skuOverlayReadyMapping=null;
   const dialog=$('tendooMatchDialog');if(dialog.open)dialog.close();
   $('autotaxSkuHold').hidden=false;$('autotaxSkuContinue').disabled=true;
   document.body.classList.add('autotax-sku-hold');
   showBcRefreshGuide(null);return true;
 }catch(error){
   log('Không mở được hộp SKU lớn trên Tendoo: '+error.message+'. Mở Tendoo rồi bấm Hiện liên kết SKU để thử lại.','warn');
   return false;
 }
}
// Post-import help appears in the Side Panel's unused space, but only after
// Tendoo confirms the product import, never after upload or an ambiguous result.
const BC_GUIDE_STATUS_KEY='autotax_tendoo_product_result_v1230';
// Keep guidance inside the SKU mismatch step, never as a detached banner.
const bcGuideContainer=$('autotaxSkuHold')?.querySelector('.autotax-sku-hold-inner');
if(bcGuideContainer&&$('autotaxBcGuide'))bcGuideContainer.append($('autotaxBcGuide'));
function showBcRefreshGuide(result){
 const guide=$('autotaxBcGuide');if(!guide)return;
 const withinSku=!!tendooMappingRequest&&
   document.body.classList.contains('autotax-sku-hold')&&
   !document.body.classList.contains('autotax-stock-list-view');
 const valid=!!$('tendooImportCheck')?.checked&&withinSku&&
   result?.state==='success'&&result?.catalogStatus!=='saved'&&
   result?.catalogStatus!=='catalog_updated_by_user'&&
   result?.userId===skuSyncUserId&&
   result?.mst===stockMst()&&result?.token&&
   productRunToken===result.token&&
   Date.now()-Number(result.at||0)<15*60*1000;
 guide.hidden=!valid;
 if(valid){
  const label=$('autotaxBcGuideStatus');
  if(label)label.textContent='Tendoo xác nhận: '+String(result.message||'Đã tạo sản phẩm').slice(0,200);
 }
}
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==='local'&&changes[BC_GUIDE_STATUS_KEY])
  showBcRefreshGuide(changes[BC_GUIDE_STATUS_KEY].newValue);
});
void chrome.storage.local.get(BC_GUIDE_STATUS_KEY).then(data=>{
 showBcRefreshGuide(data[BC_GUIDE_STATUS_KEY]);
}).catch(()=>{});
$('autotaxBcGuideSetup').addEventListener('click',()=>{
 // Return to the ordinary Add-on panel so its existing BC upload controls
 // and file parser are visible. Never assume newly-created SKUs are already linked.
 $('autotaxSkuHold').hidden=true;
 document.body.classList.remove('autotax-sku-hold');
 $('tendooQuickSetup').click();
});
$('autotaxSkuShow').addEventListener('click',()=>void openSkuOverlayOnActiveTab());
$('autotaxSkuContinue').addEventListener('click',()=>void (async()=>{
 if(!skuOverlayReadyMapping||!tendooMappingRequest)throw Error('Chưa đủ SKU để tiếp tục.');
 await finishTendooMapping(tendooMappingRequest,skuOverlayReadyMapping);
})().catch(error=>log('Chưa thể tiếp tục nhập hàng: '+error.message,'warn')));
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 const type=String(message?.type||'');
 if(!type.startsWith('autotax-stock-map-'))return;
 if(!Number.isInteger(skuOverlayTabId)||sender.tab?.id!==skuOverlayTabId||
    message.requestId!==tendooMappingRequest){reply({ok:false,error:'Phiên liên kết không khớp tab hoặc đã hết hạn.'});return false}
 if(type==='autotax-stock-map-hidden'){reply({ok:true});return false}
 (async()=>{
   if(type==='autotax-stock-map-save'){
     const known=new Set((tendooCatalog||[]).map(p=>p.sku)),mapping={};
     for(const [key,sku] of Object.entries(message.mapping||{})){
       if(!tendooPendingNames.some(n=>n.key===key)||!known.has(sku))
         throw Error('Mã liên kết SKU không có trong file mẫu BC hiện tại.');
       mapping[key]=sku;
     }
     if(Object.keys(mapping).length)await keepTendooLinks(mapping);
     const linked={...tendooSavedLinks,...mapping};
     const remaining=tendooPendingNames.filter(entry=>
       !TendooImport.canImportInvoice({kind:'purchase'},
         [{ten:entry.name,ma:entry.code,sl:1,dgia:0}],tendooCatalog||[],linked));
     if(remaining.length)return {ok:false,error:'Đã lưu liên kết đã chọn. Còn '+remaining.length+
       ' sản phẩm chưa khớp; nút Tiếp tục nhập hàng vẫn bị khóa.'};
     // User pressed Liên kết sản phẩm: advance immediately when no mismatches remain.
     const finished=await finishTendooMapping(tendooMappingRequest,mapping);
     if(!finished)throw Error('Vẫn còn SKU chưa được xác minh.');
     return {ok:true,ready:true,advanced:true};
   }
   if(type==='autotax-stock-map-preview-products'){
     tendooCreateEntries=await allocateAddonSpn(tendooPendingNames);
     return {ok:true,entries:tendooCreateEntries.map(v=>({code:v.code,name:v.name,unit:v.unit,price:v.price,salePrice:v.price}))};
   }
   if(type==='autotax-stock-map-refresh-links'){
     // User explicitly retries a slow catalog refresh without uploading the file again.
     await restoreStockCatalog();
     if(!tendooCatalog?.length)throw Error('Chưa tìm thấy danh mục SKU. Hãy tải lại file BC_San_Pham.');
     return recheckSkuPopupAfterCatalogUpdate({tabId:sender.tab.id});
   }
   if(type==='autotax-stock-map-download-products'||type==='autotax-stock-map-save-products'){
     if(!tendooCreateEntries.length||!Array.isArray(message.prices)||message.prices.length!==tendooCreateEntries.length)
       throw Error('Danh sách sản phẩm đã thay đổi.');
     const entries=tendooCreateEntries.map((entry,i)=>{
       const price=Number(message.prices[i]);
       if(!Number.isFinite(price)||price<0||price>1e12)throw Error('Giá bán không hợp lệ.');
       return {...entry,salePrice:price};
     });
     if(type==='autotax-stock-map-download-products'){
       const count=await downloadCreateProductsFile(entries);
       return {ok:true,count,downloaded:true};
     }
     const {count}=await sendCreateProductsToTendoo(entries);
     return {ok:true,count,processing:true};
   }
   if(type==='autotax-stock-map-update-sku'){
     const encoded=String(message.base64||''),name=String(message.filename||'');
     if(encoded.length>7*1024*1024||!/\.(xlsx|csv)$/i.test(name)||
        encoded.length%4!==0||/[^A-Za-z0-9+/=]/.test(encoded))
       throw Error('File mẫu SKU không hợp lệ hoặc quá dung lượng.');
     const data=atob(encoded),bytes=Uint8Array.from(data,c=>c.charCodeAt(0));
     const file=new File([bytes],name,{type:/\.csv$/i.test(name)?'text/csv':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
     const result=await replaceStockCatalog(file);
     skuOverlayReadyMapping=null;$('autotaxSkuContinue').disabled=true;
     const checked=await recheckSkuPopupAfterCatalogUpdate({tabId:sender.tab.id});
     return {...checked,count:result.count};
   }
   return {ok:false,error:'Lệnh không được hỗ trợ.'};
 })().then(reply,error=>reply({ok:false,error:String(error?.message||error)}));
 return true;
});
$('tendooCreateProducts').addEventListener('click',()=>void openCreateProductsPreview().catch(error=>log(error.message,'warn')));
$('tendooMatchCloseTop').addEventListener('click',()=>{$('tendooMatchClose').click()});
$('tendooMatchForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!tendooMappingRequest)return;
 const inputs=[...$('tendooMissingList').querySelectorAll('input[type="hidden"][data-key]')];
 const known=new Set((tendooCatalog||[]).map(p=>p.sku)),mapping={};
 for(const input of inputs){
   const sku=input.value.trim();
   if(!sku)continue;
   if(!known.has(sku))return log('Mã SKU không hợp lệ; vui lòng chọn lại.','warn');
   mapping[input.dataset.key]=sku;
 }
 try{await finishTendooMapping(tendooMappingRequest,mapping)}catch(error){log('Không lưu được SKU: '+error.message,'warn')}
 // Popup closed by finishTendooMapping on success.
});
// Đóng popup không tự chấp nhận SKU thiếu hoặc ghi THIẾU MÃ vào đơn hàng.
$('tendooMatchClose').addEventListener('click',()=>{
  if(tendooMappingRequest)return log('Hãy liên kết đủ mã, cập nhật mẫu SKU hoặc Hủy nhập hàng.','warn');
  $('tendooMatchDialog').close();
});
$('tendooMatchCancel').addEventListener('click',()=>{
 if(tendooMappingRequest){
  port?.postMessage({type:'tendoo-map-response',requestId:tendooMappingRequest,cancel:true});
  chrome.storage.session.remove('autotax-tendoo-request-'+tendooMappingRequest).catch(()=>{});
 }
 if(tendooQueueRefreshId===tendooMappingRequest)tendooQueueRefreshId=null;
 tendooMappingRequest=null;tendooPendingNames=[];$('tendooMatchDialog').close();
});


// TEST27: chỉ hiện Sheet thêm khi chọn Excel; các tick đã chọn được giữ nguyên.
function syncFormats(e) {
  const box = (v) => document.querySelector(`input[name=fmt][value=${v}]`);
  const excelSelected=!!box('excel')?.checked;
  $('sheetOpts').hidden=!excelSelected;
  $('sheetOpts').disabled=!excelSelected;
  $('tendooSyncCheck').disabled=false; // Standalone ZIP export, no Excel tick required.
  $('tendooImportCheck').disabled=false;
  // Tô ô đang chọn bằng class (không dùng :has() – side panel có bản Chrome không vẽ lại sau cú bấm đầu)
  document.querySelectorAll('input[name=fmt]').forEach((i) => i.closest('.tile').classList.toggle('on', i.checked));
  summarize();
}
document.querySelectorAll('input[name=fmt]').forEach((i) => i.addEventListener('change', syncFormats));
// Tóm tắt lựa chọn ở footer
const LABELS = { hddt: 'HĐ điện tử', mtt: 'HĐ máy tính tiền', purchase: 'Mua vào', sold: 'Bán ra', excel: 'Excel', xml: 'XML', html: 'HTML', pdf: 'PDF', pdfIssuerSource: 'PDF Gốc nhà phát hành', pdfTaxSource: 'PDF nguồn Cổng Thuế', pdfAutoTaxFallback: 'PDF dựng AutoTax' };
const names = (vals) => vals.map((v) => LABELS[v]).join(' + ') || '—';
function summarize() {
  const from = $('from').value, to = $('to').value;
  $('sumRange').textContent = fullDate(from) && fullDate(to) ? `${toVN(from)} – ${toVN(to)}` : '—';
  const dateButton=$('openDateRange');
  dateButton.textContent=$('sumRange').textContent;
  dateButton.title='Chọn khoảng thời gian: '+dateButton.textContent;
  dateButton.dispatchEvent(new Event('autotax-fit-label'));
  const kinds = checked('kind');
  $('sumKinds').textContent = names(checked('form')) + ' · ' + names(kinds) + (kinds.length && $('adjOnly').checked ? ' · chỉ HĐ thay thế/điều chỉnh/hủy' : '');
  const extra = checked('fmt').includes('excel') ? checked('sheet').filter(k=>k!=='tendoo').length : 0;
  const selectedMode=$('tendooSyncCheck').checked?'Tạo phiếu nhập kho (ZIP XLSX)':
    $('tendooImportCheck').checked?'Nhập hàng Tendoo':'';
  $('sumFmt').textContent = selectedMode|| (names(checked('fmt')).replaceAll(' + ', ', ') + (extra ? ` · ${extra} sheet thêm` : ''));
}
document.querySelectorAll('input[name=kind], input[name=sheet], #adjOnly').forEach((i) => i.addEventListener('change', summarize));
document.querySelectorAll('input[name=form]').forEach((i) => i.addEventListener('change', checkRange));
$('clearFmt').addEventListener('click', () => {
  document.querySelectorAll('input[name=fmt]').forEach((i) => { i.checked = false; });
  syncFormats();
});


syncFormats();


function guard(btn, fn) {
  btn.addEventListener('click', async (e) => {
    if (btn.dataset.running) return;
    btn.dataset.running = '1';
    try { await fn(e); } finally { delete btn.dataset.running; }
  });
}
const hideButton=$('hideSidepanel');
if(hideButton)hideButton.addEventListener('click',()=>{
 // Old mini layout remains compatible with previous sessions, but button
 // is no longer exposed in the commercial header.
 document.body.classList.add('autotax-mini-mode');
});
$('autotaxMiniRestore').addEventListener('click',()=>{
 document.body.classList.remove('autotax-mini-mode');
});
async function enableFloatingWindow(){
 try{
  const view=capturePanelView();
  await chrome.storage.session.set({[PANEL_VIEW_KEY]:{...view,returnToPanel:false}});
  const response=await chrome.runtime.sendMessage({type:'autotax-floating-enable'});
  if(!response?.ok)throw Error(response?.error||'Không thể mở khung nổi tại tab này.');
 }catch(error){log('Khung nổi: '+String(error.message||error),'warn');}
}
$('autotaxMiniFloating').addEventListener('click',enableFloatingWindow);
const headerFloating=$('autotaxHeaderFloating');
if(headerFloating)headerFloating.addEventListener('click',enableFloatingWindow);

// Only extension storage gets the current MST/name for the floating title.
// Never send a password, token or MST metadata to the host website DOM.
let floatingIdentityTimer=0;
const publishFloatingIdentity=()=>{
 clearTimeout(floatingIdentityTimer);
 floatingIdentityTimer=setTimeout(async()=>{
  try{
   const auth=globalThis.License?.getState?.();
   const mst=normalizeMst(globalThis.DemoNativeAuth?.selectedMst?.()||portalMst);
   const companyMst=normalizeMst($('companyMst')?.textContent||'');
   const labels=globalThis.License?.getProfileLabels?.()||{};
   const name=String(companyMst===mst?$('companyNameMarquee')?.textContent||'':labels[mst]||'').trim().slice(0,80);
   const current=(await chrome.storage.local.get('autotax_license_session_v1'))
    .autotax_license_session_v1;
   await chrome.storage.session.set({autotax_floating_identity_v128:{
    userId:String(current?.user?.id||''),mst,name,updatedAt:Date.now()
   }});
  }catch{}
 },200);
};
document.addEventListener('autotax-demo-gdt-state',publishFloatingIdentity);
document.addEventListener('autotax-gdt-selected-mst',publishFloatingIdentity);
publishFloatingIdentity();

guard($('reconnect'), async () => {
  const b = $('reconnect');
  b.classList.add('spin');
  $('session').className = 'badge'; $('session').textContent = 'Đang kết nối…';
  try { await init(); } catch (e) { setConnected(false); log(e.message, 'error'); }
  b.classList.remove('spin');
});


// Switching active browser tabs never invalidates the native GDT session.
// Reconnect only when this Add-on's own login/logout state changes.
document.addEventListener('autotax-demo-gdt-state',()=>{
 init().catch(e=>log('Không khôi phục được phiên trong Add-on: '+e.message,'error'));
});


// Bản nội bộ: không gửi thống kê hoặc dữ liệu sử dụng ra ngoài.
$('run').addEventListener('click', run);
$('changeOutputFolder').addEventListener('click',async()=>{
 try{
  const name=await AutoTaxDownloadFolder.change();
  log('Đã chọn lại thư mục lưu: '+name,'ok');
 }catch(error){if(error.name!=='AbortError')log('Không đổi được thư mục: '+error.message,'warn')}
});
$('stop').addEventListener('click', () => { stopped = true; if (tabId) ask({ type: 'stop' }); });


let port=null,portTabId=null;
function ensureJobPort(){
  if(port)return port;
  port=window.DemoNative.createJobPort(onJobMessage);
  portTabId=1;
  return port;
}
function job(msg){
  const current=ensureJobPort();
  setBusy(true);
  current.postMessage(msg);
}
// Per-invoice warehouse actions stay in the existing Side Panel.
const STOCK_QUEUE_SESSION='autotax_demo_tendoo_queue';
const STOCK_PENDING='autotax_demo_tendoo_pending';
// Base64 requires about 1.34x the XLSX size versus a JSON number array's
// 3-4x. This keeps consecutive imports below chrome.storage.session's quota.
function encodeStockXlsx(bytes){
 const chunks=[];
 for(let i=0;i<bytes.length;i+=32768)
   chunks.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
 return btoa(chunks.join(''));
}
const DRAFT_STATE_KEY='autotax_demo_tendoo_draft_state_v10';
const PO_ID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function tendooOrderUrl(summary){
 const id=String(summary?.poId||'');
 if(!PO_ID_RE.test(id))throw Error('Phiếu chưa có ID Tendoo hợp lệ.');
 const code=String(summary?.poCode||'').trim();
 if(!code||code.length>64)throw Error('Phiếu chưa có mã Tendoo hợp lệ.');
 const url=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');
 url.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',id,po_code:code}).toString();
 return url.href;
}
async function openOrderInCurrentTab(summary){
 const url=tendooOrderUrl(summary);
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 if(!Number.isInteger(tab?.id))throw Error('Không xác định được tab hiện hành.');
 await chrome.tabs.update(tab.id,{url,active:true});
}
async function viewInvoiceDetailInCurrentTab(invoice,queue){
 const row=invoice.row;
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 if(!Number.isInteger(tab?.id))throw Error('Không xác định được tab hiện hành.');
 const lines=(invoice.lines||[]).map(l=>({ma:l.ma||'',ten:l.ten||'',dvt:l.dvt||'',
   tsuat:l.tsuat||'',thtien:l.thtien??null,tthue:l.tthue??null,ttien:l.ttien??null,
   sl:l.sl??null,dgia:l.dgia??null}));
 const payload={title:[row.khhdon,row.shdon].filter(Boolean).join(' / '),
   sellerMst:row.nbmst||'',sellerName:row.nbten||'',buyerMst:row.nmmst||queue.mst,
   buyerName:row.nmten||'',issuedAt:row.tdlap||'',tax:row.tgtthue??null,
   total:row.tgtttbso??null,lines};
 try{
   await chrome.scripting.executeScript({target:{tabId:tab.id},files:['invoice-detail-overlay.js']});
   const response=await chrome.tabs.sendMessage(tab.id,{type:'autotax-show-invoice-detail-v12417',payload});
   if(!response?.ok)throw Error('Tab không mở được bảng chi tiết.');
 }catch(error){
   throw Error('Không thể hiển thị popup trên tab hiện hành. Hãy chuyển sang một tab web được AutoTax cấp quyền (cổng Thuế hoặc Tendoo) rồi thử lại. '+String(error?.message||'').slice(0,160));
 }
}


const stockWaiters=new Map();
let stockUiQueue=null,stockButtonBusy=false;
let activeTendooImportTab='pending';
let batchRunning=false,batchStop=false,batchStarting=false;
function updateTendooImportTabs(){
 const list=$('tendooImportList');if(!list)return;
 let pending=0,done=0;
 for(const card of list.querySelectorAll('.tendoo-import-card')){
  const imported=card.dataset.importGroup==='done';
  if(imported)done++;else pending++;
  card.hidden=imported!== (activeTendooImportTab==='done');
 }
 $('tendooTabPending').setAttribute('aria-selected',String(activeTendooImportTab==='pending'));
 $('tendooTabDone').setAttribute('aria-selected',String(activeTendooImportTab==='done'));
 $('tendooTabPendingCount').textContent='('+pending+')';
 $('tendooTabDoneCount').textContent='('+done+')';
 const empty=$('tendooImportEmpty');
 if(empty)empty.textContent=(activeTendooImportTab==='done'&&done===0)?'Chưa có đơn nhập hàng hoàn thành.':
  (activeTendooImportTab==='pending'&&pending===0)?'Không có đơn đang chờ nhập.':'';
 updateBatchControls();
}
function chooseTendooImportTab(name){
 if(batchRunning&&name==='done')return;
 activeTendooImportTab=name==='done'?'done':'pending';
 updateTendooImportTabs();
}
$('tendooTabPending')?.addEventListener('click',()=>chooseTendooImportTab('pending'));
$('tendooTabDone')?.addEventListener('click',()=>chooseTendooImportTab('done'));
const safeInvoicePart=v=>String(v??'').replace(/[^0-9A-Za-z_-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,65)||'HD';
const stockRef=(row,q)=>[q.userId,q.mst,row.key].join('::');
async function readSavedDrafts(q){
 const state=(await chrome.storage.local.get(DRAFT_STATE_KEY))[DRAFT_STATE_KEY]||{};
 return state;
}
async function markSavedDraft(q,row,summary){
 // The worker persists before publishing success. A second writer here could
 // overwrite another invoice or restore a stale completed/cancelled receipt.
 const receipt=(await readSavedDrafts(q))[stockRef(row,q)];
 if(receipt?.poId!==String(summary.poId)||receipt?.state!==summary.state)
   throw Error('Lịch sử phiếu vừa thay đổi. Kiểm tra Tendoo trước khi thao tác tiếp.');
}
function markDraftCard(rowKey,summary,card,refresh=true){
 card||=[...document.querySelectorAll('.tendoo-import-card')]
   .find(el=>el.dataset.invoiceKey===String(rowKey||''));
 if(!card||!['UPLOAD_PENDING','UPLOAD_PROCESSING','UPLOAD_UNCONFIRMED',
   'DRAFT_SAVED','IMPORT_COMPLETED','IMPORT_CANCELED','COMMIT_PENDING','COMMIT_UNCONFIRMED',
   'CANCEL_PENDING','CANCEL_UNCONFIRMED'].includes(summary?.state))return;
 const completed=summary.state==='IMPORT_COMPLETED';
 const draft=summary.state==='DRAFT_SAVED';
 const uncertain=['UPLOAD_PENDING','UPLOAD_PROCESSING','UPLOAD_UNCONFIRMED',
   'COMMIT_PENDING','COMMIT_UNCONFIRMED','CANCEL_PENDING','CANCEL_UNCONFIRMED'].includes(summary.state);
 const locked=draft||completed||uncertain;
 card.dataset.legacyImportLocked=String(locked);
 // A draft is a real server-side order; both operations must remain disabled.
 card.classList.toggle('is-completed',completed);
 card.dataset.importGroup=completed?'done':'pending';
 card.classList.toggle('is-draft',draft);
 for(const action of ['draft','complete']){
   const button=card.querySelector('.tendoo-import-actions button[data-stock-action="'+action+'"]');
   if(!button)continue;
   button.textContent=uncertain?'Cần đối chiếu':draft?(action==='draft'?'Đã lưu nháp':'Đã lưu nháp'):
     completed?'Đã nhập hàng':
     action==='draft'?'Lưu Nháp':'Nhập Hàng';
   button.disabled=locked||card.dataset.invoiceReady==='false';
   button.dataset.importPending=String(button.disabled);
   button.classList.toggle('is-imported',completed);
   button.title=locked?'Phiếu Tendoo chưa hủy. Chỉ mở khóa khi Tendoo xác nhận hủy đúng phiếu.':
     'Có thể tạo phiếu mới sau khi xác nhận phiếu trước đã hủy.';
 }
 const remove=card.querySelector('.autotax-ai-delete-action');
 if(remove){
  remove.textContent=completed?'Hủy phiếu nhập':draft?'Hủy phiếu nháp':'Xóa';
  remove.disabled=!(completed||draft);
  remove.dataset.importPending=String(remove.disabled);
 }
 const follow=card.querySelector('.autotax-ai-followup-action');
 if(follow){
  follow.hidden=!(uncertain&&summary.poId);
  follow.textContent='Kiểm tra Tendoo';
 }
 const state=card.querySelector('.stock-state');
 if(state){state.hidden=true;state.replaceChildren()}
 if(['DRAFT_SAVED','IMPORT_COMPLETED','IMPORT_CANCELED'].includes(summary.state))
   card.querySelector('.tendoo-resume-upload')?.setAttribute('disabled','');
 const heading=card.querySelector('.tendoo-invoice-heading');
 if(heading){
   let check=heading.querySelector('.tendoo-draft-check');
   if(!check){check=document.createElement('span');check.className='tendoo-draft-check';heading.append(check)}
   check.textContent=summary.state==='IMPORT_CANCELED'?'  ✓ Đã hủy phiếu nhập':
     summary.state==='UPLOAD_PROCESSING'&&summary.resumeVersion===1?
       '  Có upload ID cũ, bấm Tiếp tục ID cũ':
     uncertain?'  Chưa xác minh upload/commit':completed?'  ✓ Đã nhập hàng':'  ✓ Đã lưu nháp';
 }
 const priceLine=card.querySelector('.tendoo-invoice-price-line');
 const buttons=priceLine?.querySelector('.tendoo-invoice-inline-actions');
 buttons?.querySelector('.tendoo-open-order')?.remove();
 if(buttons&&!['IMPORT_CANCELED','CANCEL_PENDING','CANCEL_UNCONFIRMED'].includes(summary.state)&&
    PO_ID_RE.test(String(summary.poId||''))&&String(summary.poCode||'').trim()){
   const view=document.createElement('button');view.type='button';view.className='tendoo-open-order';
   view.textContent='Xem đơn trên Tendoo';
   view.addEventListener('click',()=>void openOrderInCurrentTab(summary).catch(e=>stockStatus(e.message,true)));
   buttons.append(view);
 }
 card.querySelector('.tendoo-amount-mismatch')?.remove();
 if(summary.amountWarning&&priceLine){
   const warning=document.createElement('strong');
   warning.className='tendoo-amount-mismatch';
   warning.textContent='⚠ PHÁT HIỆN TIỀN TỔNG TRÊN TENDOO KHÔNG KHỚP HÓA ĐƠN ('+
      Math.abs(Number(summary.amountWarning.difference)).toLocaleString('vi-VN')+
      ' Đ). KIỂM TRA LẠI PHIẾU TENDOO TRƯỚC KHI HOÀN THÀNH THỦ CÔNG.';
   priceLine.after(warning);
 }
 if(refresh)updateTendooImportTabs();
}


function verifiedStockInvoice(invoice,queue){
 return !!invoice?.row?.key&&Array.isArray(invoice.lines)&&invoice.lines.length>0&&
   TendooImport.canImportInvoice(invoice.row,invoice.lines,queue.products,queue.links||{});
}
async function getStockQueue(){
 const [data,auth]=await Promise.all([
   chrome.storage.session.get(STOCK_QUEUE_SESSION),
   chrome.storage.local.get('autotax_license_session_v1')
 ]);
 const q=data[STOCK_QUEUE_SESSION],uid=auth.autotax_license_session_v1?.user?.id;
 if(!q||q.version!==1||q.platform!=='tendoo'||!uid||q.userId!==uid||
   q.mst!==stockMst()||Date.now()-Number(q.createdAt)>2*60*60*1000||
   !Array.isArray(q.invoices)||!Array.isArray(q.products))
   throw Error('Phiên nhập hàng đã hết hạn hoặc không khớp tài khoản/MST. Hãy quét lại.');
 return q;
}
async function assertCurrentStockQueue(queue){
 const current=await getStockQueue();
 if(!queue||current.userId!==queue.userId||current.mst!==queue.mst||current.createdAt!==queue.createdAt)
  throw Error('Phiên nhập hàng đã thay đổi.');
 return current;
}
function stockStatus(text,error=false){
 const el=$('tendooImportStatus');el.textContent=text;
 el.style.color=error?'#b4233b':'#435267';
}
// TEST8: opt-in Tendoo import progress viewer. Pure UI: it never starts,
// retries, commits or navigates an API task. Existing worker events are the
// single source of truth; the import remains headless when this is unticked.
let liveProgressRun=0,liveProgressTimer=0;
const liveTendooStages=Object.freeze({
 prepare:'Chuẩn bị',upload:'Tải Excel lên Tendoo',preview:'Tendoo xử lý dữ liệu',
 supplier:'Đối chiếu nhà cung cấp',price:'Đối chiếu giá/thuế',
 precheck:'Kiểm tra phiếu',save:'Lưu phiếu',done:'Hoàn tất'
});
const liveProgressEnabled=()=>!!$('tendooProgressCheck')?.checked;
function liveProgressVisibility(){
 const screen=$('tendooLiveProgress');if(!screen)return;
 screen.hidden=!liveProgressEnabled();
}
$('tendooProgressCheck')?.addEventListener('change',liveProgressVisibility);
function liveProgressLine(text,error=false){
 if(!liveProgressEnabled())return;
 const list=$('tendooLiveEvents');if(!list)return;
 const item=document.createElement('li');
 item.textContent=new Date().toLocaleTimeString('vi-VN')+' · '+String(text||'').slice(0,320);
 if(error)item.classList.add('is-error');
 list.append(item);
 while(list.children.length>10)list.firstElementChild.remove();
 list.scrollTop=list.scrollHeight;
}
function liveProgressBegin(row,mode='draft'){
 ++liveProgressRun;
 if(liveProgressTimer){clearTimeout(liveProgressTimer);liveProgressTimer=0}
 if(!liveProgressEnabled())return;
 liveProgressVisibility();
 $('tendooLiveEvents').replaceChildren();
 $('tendooLiveInvoice').textContent='Hóa đơn '+[row?.khhdon,row?.shdon].filter(Boolean).join(' / ')+
  ' · '+(mode==='complete'?'Nhập hàng':mode==='resume'?'Tiếp tục Upload ID':'Lưu nháp');
 $('tendooLiveStage').textContent='Chuẩn bị';
 const bar=$('tendooLiveBar');bar.removeAttribute('value');
 liveProgressLine('Bắt đầu xử lý hóa đơn, đợi phản hồi Tendoo.');
}
function liveProgressFinish(message='',error=false){
 if(!liveProgressEnabled())return;
 $('tendooLiveStage').textContent=error?'Cần kiểm tra':'Đã có kết quả';
 if(message)liveProgressLine(message,error);
 const bar=$('tendooLiveBar');bar.removeAttribute('value');
 const seq=liveProgressRun;
 if(liveProgressTimer)clearTimeout(liveProgressTimer);
 // Older AutoTax flow hid transient progress after confirmation. Preserve
 // final receipts on invoice cards; only the temporary visual viewer closes.
 liveProgressTimer=setTimeout(()=>{
  if(seq===liveProgressRun)$('tendooLiveProgress').hidden=true;
  liveProgressTimer=0;
 },2200);
}
function liveProgressEvent(message){
 if(!liveProgressEnabled())return;
 if(liveProgressTimer){clearTimeout(liveProgressTimer);liveProgressTimer=0}
 $('tendooLiveProgress').hidden=false;
 const stage=liveTendooStages[String(message?.stage||'')];
 $('tendooLiveStage').textContent=message?.error?'Lỗi Tendoo':(stage||'Đang xử lý');
 const content=String(message?.text||'').trim();
 if(content)liveProgressLine(content,!!message?.error);
 // Only display numerical progress when Tendoo supplies a real row count.
 const match=/(?:^|\s)(\d{1,5})\s*\/\s*(\d{1,5})\s*dòng/i.exec(content);
 const bar=$('tendooLiveBar');
 if(match&&Number(match[2])>0&&Number(match[1])<=Number(match[2])){
  bar.max=Number(match[2]);bar.value=Number(match[1]);
  $('tendooLiveStage').textContent+=' · '+match[1]+'/'+match[2]+' dòng';
 }else bar.removeAttribute('value');
 if(message?.error||['DRAFT_SAVED','IMPORT_COMPLETED','UPLOAD_UNCONFIRMED',
   'COMMIT_UNCONFIRMED'].includes(message?.summary?.state))
  liveProgressFinish('',!!message?.error);
}
// Show confirmed results only. Tendoo draft writes still use its API in the
// background; "Lưu Nháp" never opens the Tendoo website unless totals differ.
const TENDOO_IMPORT_BOOK='https://seller-v3.tendoo.vn/goods/inventory/import-book';
const STOCK_WARNING_TEXT='PHÁT HIỆN TIỀN TỔNG TRÊN TENDOO KHÔNG KHỚP TRÊN HÓA ĐƠN, VUI LÒNG KIỂM TRA LẠI ĐƠN HÀNG TRÊN TENDOO TRƯỚC KHI HOÀN THÀNH ĐƠN THỦ CÔNG';
function stockResultDialog(mode,summary=null,count=1){
 const dialog=$('tendooImportResultDialog');
 const completed=summary?.state==='IMPORT_COMPLETED';
 $('tendooImportResultMessage').textContent=completed?'Đã đồng bộ nhập hàng':'Đã lưu nháp';
 const code=String(summary?.poCode||summary?.poId||'');
 $('tendooImportResultInfo').textContent=count>1?`Đã xử lý ${count} phiếu nhập.`:
   (code?'Phiếu NH: '+code+(completed?' · Đã hoàn thành, thanh toán tiền mặt.':' · Đã lưu nháp, chưa hoàn thành nhập kho.'):'Hãy kiểm tra phiếu trong Sổ nhập hàng.');
 const warning=$('tendooImportResultWarning');
 warning.hidden=!summary?.amountWarning;
 warning.textContent=STOCK_WARNING_TEXT;
 if(summary?.amountWarning){
   const w=summary.amountWarning;
   $('tendooImportResultInfo').textContent+=' · Hóa đơn '+Number(w.expected).toLocaleString('vi-VN')+
     ' đ, Tendoo '+Number(w.actual).toLocaleString('vi-VN')+' đ, lệch '+
     Number(w.difference).toLocaleString('vi-VN')+' đ.';
 }
 $('tendooImportGoToList').hidden=false;
 $('tendooImportResultClose').onclick=()=>dialog.close();
 $('tendooImportGoToList').onclick=()=>{
   dialog.close();
   void chrome.tabs.create({url:TENDOO_IMPORT_BOOK,active:true}).catch(e=>stockStatus(e.message,true));
 };
 if(!dialog.open)dialog.showModal();
}
async function prepareInvoiceXlsx(invoice,queue){
  if(!queue)queue=await getStockQueue();
 if(!verifiedStockInvoice(invoice,queue))throw Error('Hóa đơn chưa được ghép đủ SKU.');
 const row=invoice.row,detail=new Map([[row.key,{lines:invoice.lines}]]);
 const pkg=TendooImport.makePackage([row],detail,queue.products,
   TendooImport.builtinTemplate('tendoo'),queue.links||{}, {filesOnly:true});
 if(pkg.count!==1||pkg.skipped||pkg.missing)throw Error('Hóa đơn chưa đủ điều kiện xuất Excel nhập kho.');
 // Direct XLSX bytes: no per-invoice ZIP compression + ZIP decompression.
 const entry=pkg.files?.find(file=>/\.xlsx$/i.test(file.name));
 if(!entry)throw Error('Không tạo được tệp XLSX.');
 const buffer=entry.data;
 const filename='Nhap_kho_'+[safeInvoicePart(row.nbmst||'KhongMST'),safeInvoicePart(row.khhdon),safeInvoicePart(row.shdon)].join('_')+'.xlsx';
 const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
 if(bytes.length>5*1024*1024)throw Error('Tệp XLSX vượt giới hạn 5 MB của Demo.');
 return {filename,bytes,mst:queue.mst,userId:queue.userId,invoiceKey:row.key};
}
async function withStockButton(button,work){
 if(stockButtonBusy||batchRunning||batchStarting)return;
 stockButtonBusy=true;button.disabled=true;
 try{await work()}
 catch(error){stockStatus(error.message||String(error),true)}
 finally{button.disabled=button.dataset.importPending==='true';stockButtonBusy=false}
}

async function withAiStockAction(button,work){
 if(stockButtonBusy||batchRunning||batchStarting)return;
 stockButtonBusy=true;
 button.disabled=true;
 updateBatchControls();
 try{await withTendooImportLock(work);}
 catch(error){stockStatus(error.message||String(error),true);}
 finally{
  stockButtonBusy=false;
  button.disabled=button.dataset.importPending==='true';
  updateBatchControls();
 }
}

async function resumeStockInvoice(invoice,queue){
 const row=invoice.row,prior=(await readSavedDrafts(queue))[stockRef(row,queue)];
 if(prior?.state!=='UPLOAD_PROCESSING'||prior.resumeVersion!==1||
    !PO_ID_RE.test(String(prior.uploadId||''))||!PO_ID_RE.test(String(prior.uploadBusinessId||'')))
   throw Error('Tác vụ cũ thiếu ID hoặc thông tin cửa hàng đủ tin cậy để tiếp tục.');
 if(!verifiedStockInvoice(invoice,queue))
   throw Error('Hóa đơn chưa liên kết đủ SKU để tiếp tục.');
 await verifyTendooIdentityBeforeImport(queue);
 if(stockWaiters.has(row.key))throw Error('Hóa đơn đang được xử lý.');
 if(!window.confirm('Tiếp tục xử lý ID upload cũ cho hóa đơn '+[row.khhdon,row.shdon].filter(Boolean).join('/')+
   '? AutoTax KHÔNG tải lại XLSX. Khi Tendoo xử lý xong sẽ kiểm tra và lưu phiếu theo chế độ đã chọn trước đó.'))return;
 liveProgressBegin(row,'resume');
 const token=crypto.randomUUID(),now=Date.now();
 const binding={token,invoiceKey:row.key,userId:queue.userId,mst:queue.mst,
   sellerMst:row.nbmst||'',sellerName:row.nbten||'',invoiceNumber:row.shdon||'',
   invoiceSeries:row.khhdon||'',invoiceTotal:row.tgtttbso??null,
   mode:prior.requestedMode,resumeOnly:true,
   openAfterSave:!!$('tendooOpenAfterFinishCheck')?.checked,createdAt:now};
 await chrome.storage.session.set({['autotax_demo_tendoo_headless_'+token]:binding});
 try{
   stockStatus('Đang tiếp tục upload ID cũ, không gửi lại XLSX…');
   const result=await new Promise(async(resolve,reject)=>{
     const timer=setTimeout(()=>{stockWaiters.delete(row.key);
       reject(Error('Chưa nhận được kết quả xử lý ID cũ. Kiểm tra trên Tendoo.'));},4*60*1000);
     stockWaiters.set(row.key,{
       resolve:value=>{clearTimeout(timer);stockWaiters.delete(row.key);resolve(value)},
       reject:error=>{clearTimeout(timer);stockWaiters.delete(row.key);reject(error)}
     });
     try{
       const started=await chrome.runtime.sendMessage({type:'autotax-tendoo-api-resume-upload',
         token,confirmResume:true});
       if(!started?.ok)throw Error(started?.error||'Tendoo chưa nhận yêu cầu tiếp tục.');
     }catch(e){stockWaiters.get(row.key)?.reject(e)}
   });
   await markSavedDraft(queue,row,result);markDraftCard(row.key,result);
   stockStatus('✓ Hoàn tất từ upload ID cũ, không tải lại file. Phiếu '+String(result.poCode||'')+'.');
   stockResultDialog(result.state==='IMPORT_COMPLETED'?'complete':'draft',result);
   return result;
 }finally{
   await chrome.storage.session.remove([
     'autotax_demo_tendoo_headless_'+token,
     'autotax_demo_tendoo_direct_preview_'+token
   ]).catch(()=>{});
 }
}
async function importStockInvoice(invoice,queue,{mode='draft'}={}){
 const row=invoice.row;
 const prior=(await readSavedDrafts(queue))[stockRef(row,queue)];
 if(['DRAFT_SAVED','IMPORT_COMPLETED'].includes(prior?.state))
   throw Error('Hóa đơn này đã có phiếu '+String(prior.poCode||prior.poId||'')+
     ' ('+(prior.state==='DRAFT_SAVED'?'Lưu nháp':'Đã nhập kho')+'). Hãy hủy và xác minh phiếu cũ trước khi tạo phiếu mới.');
 if(['UPLOAD_PENDING','UPLOAD_PROCESSING','UPLOAD_UNCONFIRMED',
     'COMMIT_PENDING','COMMIT_UNCONFIRMED'].includes(prior?.state))
   throw Error('Phiếu trước chưa xác minh kết quả upload/commit. Đã khóa cả Lưu Nháp và Nhập Hàng để tránh tạo trùng.');
 await verifyTendooIdentityBeforeImport(queue);
 if(stockWaiters.has(row.key))throw Error('Hóa đơn đang chạy, chưa thể nhập thêm một phiên đồng thời.');
 liveProgressBegin(row,mode);
 stockStatus('Đang tạo Excel cho hóa đơn '+row.khhdon+'/'+row.shdon+'…');
 const excel=await prepareInvoiceXlsx(invoice,queue),token=crypto.randomUUID();
 const openAfterSave=!!$('tendooOpenAfterFinishCheck')?.checked;
 const now=Date.now();
  // Store compact text, not an array of millions of JSON numbers.
  const {bytes,...excelMeta}=excel;
  await chrome.storage.session.set({[STOCK_PENDING+'_'+token]:{
    ...excelMeta,base64:encodeStockXlsx(bytes),createdAt:now,token
  }});
 const binding={token,invoiceKey:row.key,userId:excel.userId,mst:excel.mst,
   sellerMst:row.nbmst||'',sellerName:row.nbten||'',invoiceNumber:row.shdon||'',
   invoiceSeries:row.khhdon||'',invoiceTotal:row.tgtttbso??null,
   openAfterSave,mode,createdAt:now};
 await chrome.storage.session.set({['autotax_demo_tendoo_headless_'+token]:binding});
 // Never navigate before the API commits. Reopening during batch import
 // destroyed the next invoice's Excel-loading context and remounted the panel.
 const viewTabId=null; // Never replace Tendoo's active tab during an in-progress import.
 try{
   const result=await new Promise(async(resolve,reject)=>{
     const timer=setTimeout(()=>{
       stockWaiters.delete(row.key);
       reject(Error('Quá thời gian đợi Tendoo xác nhận phiếu. Kiểm tra Sổ nhập hàng trước khi gửi tiếp.'));
     },4*60*1000);
     stockWaiters.set(row.key,{resolve:value=>{clearTimeout(timer);stockWaiters.delete(row.key);resolve(value)},
       reject:error=>{clearTimeout(timer);stockWaiters.delete(row.key);reject(error)}});
     try{
       const started=await chrome.runtime.sendMessage({
         type:'autotax-tendoo-api-import',token,
         ...(viewTabId!==null?{viewTabId}:{})
       });
       if(!started?.ok)throw Error(started?.error||'Tendoo chưa chấp nhận phiên API.');
       // The worker opens the confirmed order only after successful commit;
       // mismatched amounts open automatically even for background drafts.
     }catch(e){stockWaiters.get(row.key)?.reject(e)}
   });
   await markSavedDraft(queue,row,result);
   markDraftCard(row.key,result);
   const success=result.state==='IMPORT_COMPLETED'?'Đã đồng bộ nhập hàng':'Đã lưu nháp';
   stockStatus('✓ '+success+' '+row.khhdon+'/'+row.shdon+' · '+String(result.poCode||result.poId||'')+'.');
   liveProgressFinish('✓ '+success+' · '+String(result.poCode||result.poId||''));
   stockResultDialog(result.state==='IMPORT_COMPLETED'?'complete':'draft',result);
   return result;
 }catch(e){
   stockStatus('Lỗi hóa đơn '+row.khhdon+'/'+row.shdon+': '+e.message,true);
   liveProgressFinish('Lỗi: '+String(e.message||e),true);
   throw e;
 }finally{
   // A new click creates a fresh, independent import; never retain old XLSX
   // bytes in chrome.storage.session after the API request has settled.
   await chrome.storage.session.remove([
     STOCK_PENDING+'_'+token,
     'autotax_demo_tendoo_headless_'+token,
     'autotax_demo_tendoo_direct_preview_'+token
   ]).catch(()=>{});
 }
}
async function openCancelOrdersDialog(queue,invoiceKey=null){
 const dialog=$('tendooCancelDialog'),list=$('tendooCancelOrders');
 const all=await readSavedDrafts(queue);
 const prefix=[queue.userId,queue.mst].join('::')+'::';
 const found=Object.entries(all).filter(([key,r])=>key.startsWith(prefix)&&
    (!invoiceKey||key===prefix+invoiceKey)&&
    ['DRAFT_SAVED','IMPORT_COMPLETED','COMMIT_PENDING','COMMIT_UNCONFIRMED',
     'CANCEL_PENDING','CANCEL_UNCONFIRMED'].includes(r?.state)&&
    PO_ID_RE.test(String(r.poId||''))&&String(r.poCode||'').trim());
 list.replaceChildren();
 if(!found.length){list.textContent='Không có phiếu nhập thành công nào đang chờ hủy trong lịch sử máy.';}
 for(const [key,receipt] of found.slice(0,100)){
   const row=document.createElement('div');row.className='tendoo-cancel-order';
   const label=document.createElement('strong');label.textContent=receipt.poCode;
   const open=document.createElement('button');open.textContent=receipt.state==='DRAFT_SAVED'?'Xóa phiếu nháp':'Hủy phiếu';open.type='button';
   const verify=document.createElement('button');verify.textContent='Kiểm tra đã hủy';verify.type='button';
   const status=document.createElement('small');
   status.textContent=receipt.state==='DRAFT_SAVED'?'Phiếu NH nháp trên Tendoo. Xóa chỉ sau khi xác minh chưa thanh toán; nếu không đủ điều kiện, mở đúng phiếu để xóa thủ công.':
     'Phiếu đã nhập kho, chưa xác minh hủy. Với phiếu trả tiền, chọn Hủy phiếu chi gốc trên Tendoo.';
   const check=async()=>{
     await verifyTendooIdentityBeforeImport(queue);
     const r=await chrome.runtime.sendMessage({type:'autotax-tendoo-order-status',
       userId:queue.userId,mst:queue.mst,invoiceKey:key.slice(prefix.length)});
     if(!r?.ok)throw Error(r?.error||'Không thể xác minh phiếu Tendoo');
     if(r.cancelled&&r.paymentVerificationRequired){
       status.textContent=r.note||'Phiếu nhập đã hủy, nhưng chưa kiểm chứng hủy phiếu chi gốc. Đang khóa nhập lại.';
       // Do NOT paint the card IMPORT_CANCELED or unlock after create_refund.
     }else if(r.cancelled){status.textContent=r.originalPaymentCancelled?
         '✓ Tendoo báo hủy phiếu chi gốc, không tạo phiếu hoàn tiền. Có thể nhập lại sau khi quét lại.':
         '✓ Tendoo xác nhận đã hủy phiếu nháp chưa thanh toán; có thể nhập lại sau khi quét lại.';
       markDraftCard(key.slice(prefix.length),{...receipt,state:'IMPORT_CANCELED'});
       open.disabled=true;verify.disabled=true;
     }else status.textContent='Tendoo: '+(r.status||'chưa rõ trạng thái')+' · chưa hủy.';
     return r;
   };
   const action=async(btn,openPage)=>{
     open.disabled=true;verify.disabled=true;
     try{
       const r=await check();
       if(r.cancelled){
         // Paid order may be canceled with create_refund while its original
         // expense voucher survives. Open it, but NEVER unlock automatically.
         if(r.paymentVerificationRequired){
           status.textContent=(r.note||'Chưa xác minh hủy phiếu chi gốc.')+
             ' Mở Tendoo để kiểm tra chứng từ chi và sổ quỹ.';
           await chrome.tabs.create({url:tendooOrderUrl(r),active:true});
         }else status.textContent='✓ Phiếu đã hủy; không mở lại đơn hàng cũ.';
       }else if(openPage){
         // Inspect unpaid/paid status from the server before choosing a write.
         // The only automated PATCH here is an explicitly confirmed unpaid
         // cancellation matching the first-party recorded request body.
         const preview=await chrome.runtime.sendMessage({type:'autotax-tendoo-cancel-preview',
           userId:queue.userId,mst:queue.mst,invoiceKey:key.slice(prefix.length)});
         if(['DRAFT_SAVED','IMPORT_COMPLETED'].includes(receipt.state)&&
            preview?.ok&&preview.automaticCancellationEnabled===true){
           const approved=window.confirm('Hủy phiếu NH '+receipt.poCode+'? Đây là phiếu CHƯA THANH TOÁN. '+
             'AutoTax sẽ gửi 1 yêu cầu hủy, sau đó kiểm tra trạng thái Tendoo. Không thể hoàn tác.');
           if(!approved){status.textContent='Đã bỏ qua hủy phiếu.';return}
           status.textContent='Đang hủy phiếu chưa thanh toán và xác minh kết quả…';
           const result=await chrome.runtime.sendMessage({type:'autotax-tendoo-cancel-unpaid',
             userId:queue.userId,mst:queue.mst,invoiceKey:key.slice(prefix.length),
             confirmPoCode:receipt.poCode,confirmAction:'cancel-unpaid',confirmCancel:true});
           if(!result?.ok)throw Error(result?.error||'Chưa xác nhận kết quả hủy; không gửi lại lệnh.');
           if(!result.cancelled)throw Error('Tendoo chưa xác nhận phiếu đã hủy; không gửi lại.');
           status.textContent='✓ Tendoo xác nhận phiếu đã hủy. Có thể nhập lại, không hiển thị nút xem đơn cũ.';
           markDraftCard(key.slice(prefix.length),{...receipt,state:'IMPORT_CANCELED'});
           return;
         }
         if(receipt.state==='IMPORT_COMPLETED'&&preview?.ok&&
            preview.automaticOriginalCancelEligible===true){
           const confirmed=window.confirm('Hủy phiếu NH '+receipt.poCode+' và HỦY CẢ PHIẾU CHI GỐC?\n'+
             'AutoTax sẽ không tạo phiếu thu hoàn tiền. Chỉ áp dụng phiếu đã thanh toán đủ bằng một nguồn Tiền mặt.\n'+
             'Xác nhận gửi một lần và đối chiếu trạng thái trên Tendoo.');
           if(!confirmed){status.textContent='Đã bỏ qua hủy cả phiếu chi gốc.';return}
           status.textContent='Đang hủy phiếu nhập và phiếu chi gốc; xác minh lại kết quả Tendoo…';
           const result=await chrome.runtime.sendMessage({type:'autotax-tendoo-cancel-paid-original',
             userId:queue.userId,mst:queue.mst,invoiceKey:key.slice(prefix.length),
             confirmPoCode:receipt.poCode,confirmAction:'cancel-paid-original',confirmCancel:true});
           if(!result?.ok)throw Error(result?.error||'Chưa xác nhận Hủy phiếu chi gốc; không gửi lại lệnh.');
           if(!result.cancelled||!result.originalPaymentCancelled)
             throw Error('Tendoo chưa xác nhận trạng thái payment_cancelled; chưa mở khóa nhập lại.');
           status.textContent='✓ Tendoo báo hủy phiếu nhập và thanh toán gốc, không tạo phiếu thu hoàn tiền.';
           markDraftCard(key.slice(prefix.length),{...receipt,state:'IMPORT_CANCELED'});
           return;
         }
         let detailHint='';
         if(receipt.state==='IMPORT_COMPLETED'){
           try{
             const paymentInfo=preview?.ok?preview:await chrome.runtime.sendMessage({type:'autotax-tendoo-cancel-preview',
               userId:queue.userId,mst:queue.mst,invoiceKey:key.slice(prefix.length)});
             detailHint=paymentInfo?.ok?
               (' · Tendoo ghi nhận '+paymentInfo.paymentCount+' khoản thanh toán'+
                 (paymentInfo.requiresPaymentHandling?' và yêu cầu chọn xử lý thanh toán.':'.')):
               ' · Chưa lấy được thông tin xử lý tiền.';
           }catch{detailHint=' · Chưa lấy được thông tin xử lý tiền.'}
         }
         await chrome.tabs.create({url:tendooOrderUrl(r),active:true});
         status.textContent=receipt.state==='DRAFT_SAVED'?
           'Đã mở phiếu nháp. Hãy hủy trên Tendoo, sau đó bấm Kiểm tra đã hủy.':
           'Đã mở đúng phiếu. Với phiếu đã thanh toán, chọn Hủy phiếu chi gốc trên Tendoo (không tạo phiếu thu hoàn tiền).'+
            detailHint+' Bấm Kiểm tra đã hủy sau khi thao tác.';
       }
     }catch(e){status.textContent=e.message||String(e)}
     finally{if(!/✓ Tendoo/.test(status.textContent)){open.disabled=false;verify.disabled=false}}
   };
   open.addEventListener('click',()=>void action(open,true));
   verify.addEventListener('click',()=>void action(verify,false));
   row.append(label,open,verify,status);list.append(row);
 }
 if(found.length>100){const note=document.createElement('small');note.textContent='Hiển thị 100 phiếu đầu, không có bộ lọc ngày.';list.append(note)}
 if(!dialog.open)dialog.showModal();
}
$('tendooCancelClose').addEventListener('click',()=>$('tendooCancelDialog').close());
let autotaxAiPdfBlobUrl='';
let autotaxAiPdfFilename='';
let autotaxAiPdfZoom=0; // 0=fit page, otherwise percentage
const renderAiPdfFrame=()=>{
 if(!autotaxAiPdfBlobUrl)return;
  const scale=(autotaxAiPdfZoom||100)/100;
  const frame=$('autotaxAiPdfFrame'),canvas=$('autotaxAiPdfZoomCanvas');
  if(frame&&frame.dataset.currentPdf!==autotaxAiPdfBlobUrl){
   frame.dataset.currentPdf=autotaxAiPdfBlobUrl;
   frame.src=autotaxAiPdfBlobUrl+'#toolbar=0&navpanes=0&view=Fit';
  }
  if(canvas){canvas.style.width=(100*scale)+'%';canvas.style.height=(100*scale)+'%';}
  const value=$('autotaxAiPdfZoomValue');if(value)value.textContent=Math.round(100*scale)+'%';
};
const changeAiPdfZoom=delta=>{
 autotaxAiPdfZoom=Math.max(50,Math.min(250, (autotaxAiPdfZoom||100)+delta));
 renderAiPdfFrame();
};
function closeAiPdfPreview(){
 const dialog=$('autotaxAiPdfDialog');if(dialog?.open)dialog.close();
  const frame=$('autotaxAiPdfFrame');if(frame){frame.removeAttribute('src');delete frame.dataset.currentPdf;}
 if(autotaxAiPdfBlobUrl){URL.revokeObjectURL(autotaxAiPdfBlobUrl);autotaxAiPdfBlobUrl='';}
  autotaxAiPdfFilename='';autotaxAiPdfZoom=0;
}
async function showAiPdfPreview(invoice){
 const dialog=$('autotaxAiPdfDialog'),frame=$('autotaxAiPdfFrame');
 if(!dialog||!frame)throw Error('Chưa tìm thấy trình xem PDF trong Add-on.');
 const row=invoice.row;
 if(!dialog.open)dialog.showModal();
 $('autotaxAiPdfTitle').textContent='PDF dựng · '+[row.khhdon,row.shdon].filter(Boolean).join(' / ');
 $('autotaxAiPdfInfo').textContent='Đang dựng PDF từ dữ liệu hóa đơn…';
 try{
  const full=await HDDT.fetchInvoice(row);
  if(!full?.head||!Array.isArray(full.lines)||!full.lines.length)
   throw Error('Thiếu dữ liệu dòng hàng để dựng PDF.');
  const seller=String(full.head.nbmst||row.nbmst||'').replace(/\D/g,'');
  const safeRow={...row,nbmst:seller};
  const bytes=await Pdf.buildInvoicePdf(safeRow,full,HDDT.originalLookup(row,full.head));
  if(!bytes||bytes.length<64||bytes.length>8*1024*1024||
    String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error('PDF dựng không hợp lệ.');
  if(!dialog.open)return;
  if(autotaxAiPdfBlobUrl)URL.revokeObjectURL(autotaxAiPdfBlobUrl);
  autotaxAiPdfBlobUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  autotaxAiPdfFilename=globalThis.AutoTaxPdfNames.name(safeRow,full.head,'dung_lai');
  autotaxAiPdfZoom=0;renderAiPdfFrame();
  $('autotaxAiPdfInfo').textContent='Bản PDF dựng AutoTax, không phải PDF gốc nhà phát hành.';
 }catch(error){if(dialog.open)$('autotaxAiPdfInfo').textContent='Không xem được PDF: '+String(error.message||error)}
}
$('autotaxAiPdfDownload')?.addEventListener('click',()=>{
 if(!autotaxAiPdfBlobUrl||!autotaxAiPdfFilename)return;
 const link=document.createElement('a');link.href=autotaxAiPdfBlobUrl;
 link.download=autotaxAiPdfFilename;link.click();
});
function importDateKey(value){const text=String(value||'');const a=/^(\d{4})-(\d{2})-(\d{2})/.exec(text),b=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(text);return a?a[1]+a[2]+a[3]:b?b[3]+b[2]+b[1]:'99999999';}
function oldestInvoices(invoices){return [...invoices].sort((a,b)=>importDateKey(a.row?.tdlap).localeCompare(importDateKey(b.row?.tdlap)));}
async function showStockQueueScreen({recheck=true}={}){
 if(batchRunning)return;
 const q=await getStockQueue();
 const list=$('tendooImportList'),selected=new Map();
 if(stockUiQueue?.createdAt===q.createdAt&&stockUiQueue.userId===q.userId&&stockUiQueue.mst===q.mst){
  for(const input of list.querySelectorAll('input[data-batch-invoice]'))selected.set(input.dataset.batchInvoice,input.checked);
 }else{
  $('tendooBatchReport').hidden=true;
  $('tendooBatchResults').replaceChildren();
 }
 stockUiQueue=q;
 list.replaceChildren();
  activeTendooImportTab='pending';
  const [aiJobs,prior]=await Promise.all([window.AutoTaxAiJournal.read(),readSavedDrafts(q)]);
  $('tendooImportSummary').textContent=q.invoices.length+' hóa đơn mua vào · MST '+q.mst;
 for(const invoice of oldestInvoices(q.invoices)){
  const row=invoice.row,ready=!!row.key&&Array.isArray(invoice.lines)&&invoice.lines.length>0,priorDraft=prior[stockRef(row,q)];
  const card=document.createElement('article');card.className='tendoo-import-card';card.dataset.invoiceKey=row.key;
  card.dataset.invoiceReady=String(ready);
  const cachedJob=aiJobs[window.AutoTaxAiCore.identity(row,q)];
  card.dataset.importGroup=cachedJob?.state==='IMPORTED'?'done':'pending';
  const name=document.createElement('strong');name.className='tendoo-invoice-heading';name.textContent=[row.khhdon,row.shdon].filter(Boolean).join(' / ')||'Hóa đơn chưa có số';
  const choice=document.createElement('label');choice.className='tendoo-batch-choice';
  const pick=document.createElement('input');pick.type='checkbox';pick.dataset.batchInvoice=String(row.key||'');
  pick.checked=selected.get(pick.dataset.batchInvoice)??true;
  pick.setAttribute('aria-label','Chọn hóa đơn '+name.textContent);
  pick.addEventListener('change',updateBatchControls);choice.append(pick,name);
  const date=document.createElement('strong');date.className='tendoo-invoice-date';
  const rawDate=String(row.tdlap||'');
  const isoDate=/^(\d{4})-(\d{2})-(\d{2})/.exec(rawDate);
  const issued=isoDate?isoDate[3]+'/'+isoDate[2]+'/'+isoDate[1]:rawDate;
  date.textContent='Ngày lập: '+(issued||'—');
  const meta=document.createElement('div');meta.className='tendoo-import-meta-row';meta.append(choice,date);
  const seller=document.createElement('small');seller.textContent=row.nbten||'Người bán chưa rõ';
  const priceLine=document.createElement('div');priceLine.className='tendoo-invoice-price-line';
  const total=document.createElement('small');total.textContent='Tổng tiền: '+Number(row.tgtttbso||0).toLocaleString('vi-VN')+' đ';
  const detail=document.createElement('button');detail.type='button';detail.className='tendoo-invoice-detail-link';
  detail.textContent='Chi tiết hóa đơn';detail.title='Xem PDF dựng ngay trong khung Add-on';
  detail.addEventListener('click',()=>void showAiPdfPreview(invoice).catch(e=>stockStatus(e.message,true)));
  const inlineActions=document.createElement('div');inlineActions.className='tendoo-invoice-inline-actions';inlineActions.append(detail);
  priceLine.append(total,inlineActions);
  const state=document.createElement('span');state.className='stock-state';
  state.textContent=ready?'':'Chưa đủ chi tiết hóa đơn để xem/nhập hàng';state.hidden=ready;
  const actions=document.createElement('div');actions.className='tendoo-import-actions';
  const refreshCard=async()=>{
   if(!card.isConnected||card.dataset.legacyImportLocked==='true')return;
   const core=window.AutoTaxAiCore,job=await core.get(row,q);
   const group=card.dataset.importGroup;
   core.decorate(invoice,card,job);
   if(group!==card.dataset.importGroup)updateTendooImportTabs();
  };
  const importBtn=document.createElement('button');importBtn.type='button';
  importBtn.dataset.stockAction='complete';importBtn.textContent='Nhập hàng';importBtn.disabled=!ready;
  importBtn.dataset.importPending=String(!ready);
  importBtn.className='autotax-ai-import-action';
  importBtn.addEventListener('click',()=>{
   void withAiStockAction(importBtn,async()=>{
    await assertCurrentStockQueue(q);
    if(legacyImportLocked((await readSavedDrafts(q))[stockRef(row,q)]))
     throw Error('Hóa đơn đã có lịch sử phiếu nhập. Hãy đối soát trên Tendoo.');
    const core=window.AutoTaxAiCore;
    $('tendooImportStatus').dataset.aiJobKey=core.identity(row,q);
    try{await core.start(invoice,q,{status:stockStatus,dialog:$('autotaxAiProgress')});}
    finally{await refreshCard();}
   });
  });
  const cancelBtn=document.createElement('button');cancelBtn.type='button';cancelBtn.textContent='Xóa';
  cancelBtn.className='autotax-ai-delete-action';
  cancelBtn.addEventListener('click',()=>void withAiStockAction(cancelBtn,async()=>{
   await assertCurrentStockQueue(q);
   if(legacyImportLocked((await readSavedDrafts(q))[stockRef(row,q)])){
    await openCancelOrdersDialog(q,row.key);return;
   }
   try{await window.AutoTaxAiCore.remove(invoice,q,{status:stockStatus});}
   finally{await refreshCard();}
  }));
  const follow=document.createElement('button');follow.type='button';follow.className='autotax-ai-followup-action';
  follow.addEventListener('click',()=>void withAiStockAction(follow,async()=>{
   await assertCurrentStockQueue(q);
   if(card.dataset.legacyImportLocked==='true'){await openCancelOrdersDialog(q,row.key);return;}
   try{await window.AutoTaxAiCore.followup(invoice,q,{status:stockStatus});}
   finally{await refreshCard();}
  }));
  actions.append(importBtn,follow,cancelBtn);
  card.append(meta,seller,priceLine,state,actions);list.append(card);
  if(legacyImportLocked(priorDraft)){
   markDraftCard(row.key,priorDraft,card,false);
   card.dataset.legacyImportLocked='true';
   importBtn.disabled=true;importBtn.dataset.importPending='true';
  }else{
   window.AutoTaxAiCore.decorate(invoice,card,cachedJob);
  }
 }
 if(!q.invoices.length)list.textContent='Không có hóa đơn mua vào đủ điều kiện nhập.';
  updateTendooImportTabs();
 $('tendooImportScreen').hidden=false;
 liveProgressVisibility();
 showBcRefreshGuide(null);
 $('autotaxScanScreen').hidden=true;
 document.body.classList.remove('autotax-scanning');
 document.body.classList.add('autotax-stock-list-view');
 $('openTendooDemoQueue').hidden=false;
 stockStatus('');
 if(recheck)refreshKnownStockOrders(q);
}
function refreshKnownStockOrders(q){
 if(!q||$('tendooImportScreen').hidden)return;
 void window.AutoTaxAiCore.reconcileRows(q,q.invoices.map(invoice=>invoice.row),
  ()=>stockUiQueue===q&&!$('tendooImportScreen').hidden).catch(()=>{});
}
window.addEventListener('online',()=>refreshKnownStockOrders(stockUiQueue));
const batchButton=$('tendooImportBatch');
const batchSelectAll=$('tendooBatchSelectAll');
function pendingBatchChoices(){
 return [...$('tendooImportList').querySelectorAll('.tendoo-import-card[data-import-group="pending"] input[data-batch-invoice]')];
}
function updateBatchControls(){
 const choices=pendingBatchChoices();
 const selected=choices.filter(input=>input.checked).length;
 const locked=batchRunning||batchStarting||stockButtonBusy;
 for(const input of $('tendooImportList').querySelectorAll('input[data-batch-invoice]')){
  const done=input.closest('.tendoo-import-card').dataset.importGroup==='done';
  input.hidden=done;
  input.disabled=locked||done;
 }
 for(const button of $('tendooImportList').querySelectorAll('.autotax-ai-import-action,.autotax-ai-delete-action,.autotax-ai-followup-action'))
  button.disabled=locked||button.dataset.importPending==='true';
 $('tendooBatchSelection').hidden=!choices.length||activeTendooImportTab==='done';
 $('tendooBatchSelectedCount').textContent='('+selected+'/'+choices.length+')';
 batchSelectAll.checked=!!choices.length&&selected===choices.length;
 batchSelectAll.indeterminate=selected>0&&selected<choices.length;
 batchSelectAll.disabled=locked;
 batchButton.disabled=batchRunning?batchStop:batchStarting||stockButtonBusy||!selected||activeTendooImportTab==='done';
 batchButton.textContent=batchRunning?'Dừng hàng loạt':'Nhập hàng loạt';
 $('tendooImportClose').disabled=batchRunning||batchStarting;
}
batchSelectAll.addEventListener('change',()=>{
 for(const input of pendingBatchChoices())input.checked=batchSelectAll.checked;
 updateBatchControls();
});
const batchInvoiceName=invoice=>[invoice.row?.khhdon,invoice.row?.shdon].filter(Boolean).join(' / ')||'Hóa đơn chưa có số';
async function startImportBatch(){
 if(batchRunning){
  batchStop=true;updateBatchControls();
  stockStatus('Đang dừng. Hoàn tất lượt xử lý hiện tại trước khi dừng hàng đợi.');
  return;
 }
 if(stockButtonBusy||batchStarting)return;
 batchStarting=true;updateBatchControls();
 try{await withTendooImportLock(async()=>{
  const q=await assertCurrentStockQueue(stockUiQueue),core=window.AutoTaxAiCore;
  const selected=new Set(pendingBatchChoices().filter(input=>input.checked).map(input=>input.dataset.batchInvoice));
  const invoices=oldestInvoices(q.invoices).filter(invoice=>selected.delete(String(invoice.row?.key||'')));
  if(!invoices.length)return;
  const report=$('tendooBatchReport'),results=$('tendooBatchResults');
  results.replaceChildren();report.hidden=true;report.open=false;
  delete $('tendooImportStatus').dataset.aiJobKey;
  batchRunning=true;batchStarting=false;batchStop=false;
  chooseTendooImportTab('pending');
  stockStatus('Đang xác minh cửa hàng Tendoo cho '+invoices.length+' hóa đơn…');
  const totals={imported:0,draft:0,link:0,ticket:0,review:0,error:0};
  let finished=0,failure='';
  const contextError=error=>new TendooImportContextError(String(error?.message||error));
  const checkQueue=()=>assertCurrentStockQueue(q).catch(error=>{throw contextError(error);});
  try{
   const {accountId,storeId}=await core.verify(q);
   if(!accountId||!storeId)throw Error('Tendoo chưa xác minh tài khoản hoặc cửa hàng.');
   const batch={accountId,storeId,checkQueue,contextError};
   await runTendooImportBatch(invoices,{
    checkQueue,isStopped:()=>batchStop,
    readState:async invoice=>{
     const [job,history]=await Promise.all([core.get(invoice.row,q),readSavedDrafts(q)]);
     return {job,legacy:history[stockRef(invoice.row,q)]};
    },
    start:(invoice,status)=>core.start(invoice,q,{status,batch}),
    onStart:(invoice,index)=>stockStatus('Đang xử lý '+(index+1)+'/'+invoices.length+' · '+batchInvoiceName(invoice)),
    onResult:(invoice,result)=>{
     totals[result.state]++;finished++;
     const entry=document.createElement('li');
     entry.textContent=batchInvoiceName(invoice)+' · '+result.message;
     results.append(entry);report.hidden=false;
    }
   });
  }catch(error){failure=String(error?.message||error);}
  finally{
   const allImported=totals.imported===invoices.length;
   const stopped=batchStop&&finished<invoices.length;
   batchRunning=false;batchStop=false;
   chooseTendooImportTab(allImported?'done':'pending');
   report.open=!allImported&&finished>0;
   const counts=[totals.imported+' đã nhập'];
   if(totals.draft)counts.push(totals.draft+' lưu nháp');
   if(totals.link)counts.push(totals.link+' cần liên kết SKU');
   if(totals.ticket)counts.push(totals.ticket+' đã tạo Ticket');
   if(totals.review)counts.push(totals.review+' cần đối soát');
   if(totals.error)counts.push(totals.error+' lỗi');
   if(finished<invoices.length)counts.push((invoices.length-finished)+' chưa xử lý');
   stockStatus((stopped?'Đã dừng · ':'')+counts.join(' · ')+(failure?' · '+failure:''),!!failure||!allImported&&!stopped);
   if(allImported&&openCompletedInput?.checked){
    await chrome.tabs.create({url:TENDOO_IMPORT_BOOK,active:true}).catch(()=>{});
   }
  }
 });}finally{batchStarting=false;updateBatchControls();}
}
batchButton.addEventListener('click',()=>void startImportBatch().catch(error=>stockStatus(String(error?.message||error),true)));
$('tendooDownloadAll').addEventListener('click',()=>void withStockButton($('tendooDownloadAll'),async()=>{
 const q=await getStockQueue();
 if(!q.invoices.length)throw Error('Chưa có hóa đơn để tải.');
 if(q.invoices.some(i=>!verifiedStockInvoice(i,q)))throw Error('Có hóa đơn chưa khớp SKU. Cần liên kết đủ trước khi tải tất cả.');
 const files=[];
 for(const invoice of q.invoices){const excel=await prepareInvoiceXlsx(invoice);files.push({name:excel.filename,data:excel.bytes})}
  const asDay=v=>{const raw=String(v||'');
    const iso=/^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    if(iso)return iso[3]+iso[2]+iso[1];
    const vn=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(raw);
    return vn?vn[1]+vn[2]+vn[3]:'KhongRoNgay';};
 const from=asDay(q.from||q.invoices[0].row.tdlap),to=asDay(q.to||q.invoices.at(-1).row.tdlap);
  const filename='Nhap_kho_'+q.mst+'_'+from+'_'+to+'.zip';
 const zip=Zip.writeZip(files);
 await AutoTaxDownloadFolder.save(q.mst+'/nhap_hang/'+filename,zip,'application/zip');
 stockStatus('Đã tải '+files.length+' Excel nhập hàng trong '+filename+'.');
}));
$('tendooImportClose').addEventListener('click',()=>{
 if(batchRunning||batchStarting){stockStatus('Hãy dừng nhập hàng loạt trước khi đóng.');return;}
 $('tendooImportScreen').hidden=true;
 document.body.classList.remove('autotax-stock-list-view');
 // Always release the old queue gate, even when the Console has been hidden.
 // It is a no-op unless this exact runner is currently waiting for Close.
 ensureJobPort().postMessage({type:'stock-queue-close'});
 if(busy&&scanSessionActive){
   $('autotaxScanScreen').hidden=false;scanShown=true;
   document.body.classList.add('autotax-scanning');
   appendScanStatus('Đã đóng danh sách nhập hàng. Đang lưu bảng kê/ZIP tổng…');
 }else{
   stockStatus('Đã đóng danh sách.');
 }
});
// Show the actual Tendoo automation state, not an optimistic
// "the import is running" message immediately after opening a tab.
chrome.runtime.onMessage.addListener(message=>{
 if(message?.type!=='autotax-tendoo-direct-progress')return;
 if(!document.body.classList.contains('autotax-stock-list-view'))return;
 const msg=String(message.text||'').trim();
 liveProgressEvent(message);
 if(msg)stockStatus('Tendoo API · '+msg,!!message.error);
 const box=$('tendooImportList');
 for(const card of box?.querySelectorAll('article.tendoo-import-card')||[]){
  if(card.dataset.invoiceKey!==String(message.invoiceKey||''))continue;
  let line=card.querySelector('.tendoo-direct-progress');
  if(!line){line=document.createElement('small');line.className='tendoo-direct-progress';card.append(line)}
  line.textContent=msg;
  line.style.color=message.error?'#b4233b':'#166534';
  // Progress is temporary. Keep the final receipt on the card, but discard
  // the transient per-invoice API progress line after Tendoo confirms/rejects.
  if(message.error||['DRAFT_SAVED','IMPORT_COMPLETED','UPLOAD_UNCONFIRMED',
   'COMMIT_UNCONFIRMED'].includes(message.summary?.state)){
    const last=msg;
    setTimeout(()=>{if(line.isConnected&&line.textContent===last)line.remove()},2200);
  }
 }
 if(['DRAFT_SAVED','IMPORT_COMPLETED'].includes(message.summary?.state)){
  stockWaiters.get(String(message.invoiceKey||''))?.resolve(message.summary);
  markDraftCard(message.invoiceKey,message.summary);
 }
 if(['UPLOAD_PENDING','UPLOAD_PROCESSING','UPLOAD_UNCONFIRMED',
      'COMMIT_PENDING','COMMIT_UNCONFIRMED'].includes(message.summary?.state))
  markDraftCard(message.invoiceKey,message.summary);
 if(message.error){
  // A store/account switch during PROCESSING must surface the same repair UI.
  if(/CHẶN TENDOO|Phiên Tendoo.*(thay đổi|đổi)|đổi tài khoản\/cửa hàng/i.test(msg)&&stockUiQueue)
    showTendooIdentityDialog(msg,{userId:stockUiQueue.userId,mst:stockUiQueue.mst});
  stockWaiters.get(String(message.invoiceKey||''))?.reject(Error(msg||'Tendoo chưa xác nhận phiếu nháp.'));
 }
});
chrome.runtime.onMessage.addListener(message=>{
 if(message?.type!=='autotax-demo-tendoo-progress-panel')return;
 if(!document.body.classList.contains('autotax-stock-list-view'))return;
 const text=String(message.text||'');
 if(!text)return;
 stockStatus('Tendoo · '+text,!!message.error);
 if(liveProgressEnabled())liveProgressEvent({...message,stage:'prepare'});
});
function onJobMessage(m) {
  if(m.type==='mst-name'){
   // Names inferred from invoices are only suggestions; do not mark an
   // unverified value as officially confirmed taxpayer identity.
   if(m.mst&&m.name)log('Tên NNT tham khảo từ hóa đơn '+m.mst+': '+m.name,'ok');
   return;
  }
  if(m.type==='stock-queue-ready'){
    void showStockQueueScreen({recheck:false}).catch(error=>{
      log('Không mở được danh sách nhập hàng: '+error.message,'error');
      // Release buffered outputs instead of leaving the scan hung indefinitely.
      ensureJobPort().postMessage({type:'stock-queue-close'});
    });
    return;
  }
  if(m.type==='tendoo-import-ready'){
    $('openTendooDemoQueue').hidden=!Number(m.count);
    return;
  }
  if (m.type === 'run-started'){
    $('openTendooDemoQueue').hidden=true;
    if(!scanSessionActive)beginScanScreen();
    setBusy(true);
  }
  if (m.type === 'tendoo-map-request')return mapUnknownTendoo(m);
  if(m.type==='status'){
    if(scanShown)appendScanStatus(m.text);
    else $('status').textContent=m.text;
  }
  if(m.type==='summary'){
    $('bar').max=Math.max(m.total,1);$('bar').value=0;
    if(scanShown)$('autotaxScanProgressBar').style.width='0%';
  }
  if(m.type==='progress'){
    $('bar').max=m.total||1;$('bar').value=m.done;
    const msg='Đang tải chi tiết '+m.done+'/'+m.total+' hóa đơn';
    if(scanShown){
      appendScanStatus(msg);
      $('autotaxScanProgressBar').style.width=
        Math.min(100,Math.round(100*Number(m.done||0)/Math.max(1,Number(m.total||1))))+'%';
    }
  }
  if(m.type==='log'){
    log(m.text,m.level);
    // Each "Lô xác minh" log follows a confirmed quota transaction.
    // One cheap RPC refreshes the displayed balance; the 3.5 s heartbeat
    // covers long scans whose batch notices arrive between refreshes.
    if(/Lô xác minh|TỔNG KẾT PHIÊN QUÉT|Số tờ: .*trừ lượt/i.test(m.text))
      void refreshScanQuota();
  }
  if(m.type==='error'){
    log(m.text,'error');$('status').textContent='Lỗi – xem chi tiết bên dưới';
    if(scanShown)setScanState('ERROR','Lỗi phiên quét — xem nhật ký Console.');
  }
  if(m.type==='done'){
    void updateIssuerPending();
    $('status').textContent=m.stopped?'Đã dừng – đã lưu phần dữ liệu tải được':
      (m.saved?`Hoàn tất. Tệp xuất nằm trong thư mục ${m.dir||'đã chọn'}/`:'Đã kết thúc phiên nhập hàng. Không có tệp xuất bổ sung.');
    endScanScreen(m);
    log(m.stopped?'Đã dừng quét và lưu các phần hoàn tất.':'Đã hoàn tất xử lý, tệp xuất đã được ghi.',m.stopped?'warn':'ok');
    if(!m.stopped&&!stopped&&m.total)showDone(m);
  }
  if(m.type==='idle'){
    setBusy(false);
    $('autotaxConsoleReopen').hidden=true;
    scanSessionActive=false;
    $('autotaxScanStop').hidden=$('autotaxScanStop').dataset.mode!=='back';
    if(!scanFinished){
      if(scanShown){
       setScanState('IDLE','Phiên quét đã dừng hoặc kết thúc sớm.');
       scheduleScanDismiss(900);
      }else closeScanScreen();
    }
    void refreshScanQuota(true);
  }
}


function showDone(m) {
  $('doneText').textContent = `Đã xử lý ${m.total} hóa đơn, lưu ${m.saved} tệp vào thư mục ${m.dir || 'đã chọn'}/`
    + (m.errors ? ` (${m.errors} hóa đơn lỗi – xem nhật ký).` : '.');
  // Same friendly completion greeting, presented directly inside the
  // full-screen Console. Original dialog remains for users who returned
  // to the normal search screen before scanning finished.
  if(!scanShown&&!$('doneModal').open)$('doneModal').showModal();
}


// Chưa đăng nhập hoặc đang chạy → khóa nút Tìm kiếm
function syncRun() {
  const matched=profileMatches();
  // An unlicensed MST must still let users click Search to see the one-time
  // grant dialog; verification on the server remains mandatory before scanning.
  $('run').disabled = busy || !connected || !licenseAllowed;
  const warning=$('mstGuardMessage');
  const needsProfile=connected && licenseAllowed &&
   globalThis.License?.getState?.()?.mode!=='invoice' && !matched;
  warning.hidden=!needsProfile;
  if(needsProfile){
    $('mstGuardReason').textContent=!profilesLoaded?
      'Chưa tải được danh sách hồ sơ MST. Hãy làm mới gói AutoTax rồi thử lại.':
      'MST đang đăng nhập cổng Thuế ('+(portalMst||'không xác định')+
       ') chưa được cấp quyền. Hãy đăng nhập lại MST và xác nhận Có để cấp phép, hoặc chọn gói phù hợp.';
  }
  $('run').title=!licenseAllowed?'Đăng nhập AutoTax và kích hoạt gói sử dụng':
   !connected?'Hãy đăng nhập cổng Thuế trực tiếp trong Add-on':
   !matched?'Chưa cấu hình MST đang đăng nhập trên cổng Thuế':'';
}


function setBusy(on) {
  busy = on;
  document.body.classList.toggle('busy', on);
  $('stop').hidden = !on;
  $('autotaxScanStop').hidden=!on&&$('autotaxScanStop').dataset.mode!=='back';
  if(on&&$('autotaxScanStop').dataset.mode!=='back')$('autotaxScanStop').disabled=false;
  syncRun();
  $('run').textContent = on ? 'Đang xử lý…' : 'Tìm kiếm';
  // Floating is a display mode and must remain available during AI import.
  $('autotaxMiniFloating').disabled=false;
  if($('autotaxHeaderFloating'))$('autotaxHeaderFloating').disabled=false;
}


async function run() {
  if (busy) return;
  if (!License.canUse()) { log('Tài khoản AutoTax chưa có quyền sử dụng còn hiệu lực. Hãy đăng nhập/kích hoạt tại mục Quản lý bản quyền.', 'warn'); return; }
  if (!tabId || !connected) return init();
  if (!profileMatches()) {
    try{
      const consent=await License.mstConsentStatus(portalMst);
      if(consent?.should_ask){
        const dialog=$('lic-mst-consent-dialog');
        dialog.querySelector('p').textContent=
          'Có muốn cấp quyền sử dụng MST cho MST: '+portalMst+' không?';
        const yes=await new Promise(resolve=>{
          const accept=$('lic-mst-consent-yes'),deny=$('lic-mst-consent-no');
          const finish=value=>{accept.removeEventListener('click',onYes);deny.removeEventListener('click',onNo);
            dialog.removeEventListener('close',onClose);
            if(dialog.open)dialog.close();resolve(value)};
          const onYes=()=>finish(true),onNo=()=>finish(false),onClose=()=>finish(false);
          accept.addEventListener('click',onYes,{once:true});
          deny.addEventListener('click',onNo,{once:true});
          dialog.addEventListener('close',onClose,{once:true});
          dialog.showModal();
        });
        const recorded=await License.mstConsentDecide(portalMst,yes);
        log(yes&&recorded?.allowed?'MST '+portalMst+' đã được cấp quyền.':
          'MST '+portalMst+' chưa được cấp quyền; lựa chọn được lưu trên tài khoản.',yes?'ok':'warn');
        await License.check();
      }
    }catch(error){log('Chưa ghi nhận được lựa chọn cấp phép MST: '+error.message,'warn')}
    if(!profileMatches()){
      const shown=globalThis.AutoTaxMstGrantDialog?.(portalMst);
      log('MST '+(portalMst||'đang đăng nhập')+
        (shown?' cần cấp quyền trong Thông tin tài khoản.':
          ' chưa được cấp quyền. Hãy mở Thông tin tài khoản để cấu hình lại.'),'warn');
      syncRun();return;
    }
  }
  if (!checkRange()) { openDateRange(); $('toText').focus(); return; }
  // Hình thức: hóa đơn điện tử (query, chia tháng) và/hoặc máy tính tiền (sco-query, đoạn 10 ngày + captcha)
  const kinds = checked('kind'), forms = checked('form'), f = formats();
  if (!forms.length) return log('Hãy chọn hình thức hóa đơn (điện tử / máy tính tiền)', 'warn');
  if (!kinds.length) return log('Hãy chọn loại hóa đơn (mua vào / bán ra)', 'warn');
  const stockImportQueue=$('tendooImportCheck').checked;
  const stockExportOnly=$('tendooSyncCheck').checked;
  if(stockImportQueue&&stockExportOnly)return log('Chỉ được chọn một chế độ: Tạo phiếu nhập kho hoặc Nhập hàng.','warn');
  if (!Object.values(f).some(Boolean)&&!stockImportQueue&&!stockExportOnly)
    return log('Chọn định dạng tải hoặc chọn một chế độ nhập hàng','warn');
  if(stockExportOnly){
    // Export mode deliberately yields only XLSX files in one ZIP;
    // ignore general-purpose Excel/XML/PDF/HTML format checkboxes.
    for(const k of Object.keys(f))f[k]=false;
  }
  const options=sheets();
  if((options.tendoo||stockImportQueue||stockExportOnly)&&!kinds.includes('purchase')){
    return log('Tạo phiếu nhập kho/Nhập hàng chỉ áp dụng cho hóa đơn Mua vào. Hãy tick Mua vào.','warn');
  }
  if($('tendooSyncCheck').checked&&!tendooReady()){
   openTendooSettings();
   return log('Chưa có mẫu SKU/cấu hình hợp lệ. Hãy cập nhật danh mục rồi bấm Tìm kiếm lại.','warn');
  }
  if(stockImportQueue){
    // Provider mutations are paid. Creating/exporting Excel stock receipts is free.
    const scope=tendooIdentityScope();
    if(!await requireTendoo365ForMst(scope.userId,scope.mst))return;
    try{
      const verification=await chrome.runtime.sendMessage({
        type:'autotax-tendoo-identity-verify',...scope
      });
      if(!verification?.ok){
        showTendooIdentityDialog('Phiên đăng nhập Tendoo không khớp, vui lòng kiểm tra lại',scope);
        log('Phiên đăng nhập Tendoo không khớp, vui lòng kiểm tra lại','warn');
        return;
      }
      $('tendooAccountPhoneStatus').textContent='✓ Đã đối chiếu đúng phiên Tendoo và cửa hàng của MST.';
    }catch(error){
      showTendooIdentityDialog('Phiên đăng nhập Tendoo không khớp, vui lòng kiểm tra lại',scope);
      log('Phiên đăng nhập Tendoo không khớp, vui lòng kiểm tra lại','warn');
      return;
    }
  }
  // Ask from the click gesture BEFORE starting any GDT queries.
  // Stored handles are reused while Chrome still grants write permission.
  try{
   const folder=await AutoTaxDownloadFolder.prepare();
   $('status').textContent='Lưu tệp rời vào thư mục: '+folder;
  }catch(error){
   if(error.name!=='AbortError')log('Chưa chọn được thư mục lưu: '+error.message,'warn');
   return;
  }
  const msg = { type: 'run', tuNgay: toVN($('from').value), denNgay: toVN($('to').value),
    kinds, forms, formats: f, sheets: options, stockImportQueue, stockExportOnly, adjOnly: $('adjOnly').checked,
    ...((options.tendoo||stockImportQueue||stockExportOnly)?{tendoo:{products:tendooCatalog,template:tendooTemplate,
      links:tendooSavedLinks,settings:misaSettings()}}:{}) };
  $('log').innerHTML = ''; $('bar').value = 0; $('status').textContent = '';
  stopped = false;
  beginScanScreen();
  job(msg);
}


document.querySelectorAll('input[name=form]').forEach((el) => el.addEventListener('change', checkRange));


const picker = createRangePicker({
  from: $('from'), to: $('to'), fromText: $('fromText'), toText: $('toText'), anchor: $('dateRange'), maxTo, limits,
});
preset('thisMonth');
const dateDialog=$('dateRangeDialog');let savedDateRange=null;
function openDateRange(){if(dateDialog.open)return;savedDateRange={from:$('from').value,to:$('to').value,preset:activePreset};picker.refresh(true);dateDialog.showModal();}
function cancelDateRange(){picker.close();if(savedDateRange){$('from').value=savedDateRange.from;$('to').value=savedDateRange.to;activePreset=savedDateRange.preset;renderPresets();picker.refresh(true);checkRange();}savedDateRange=null;dateDialog.close();}
$('openDateRange').addEventListener('click',openDateRange);
$('dateRangeCancel').addEventListener('click',cancelDateRange);
dateDialog.addEventListener('cancel',e=>{e.preventDefault();cancelDateRange();});
$('dateRangeApply').addEventListener('click',()=>{if(!checkRange())return;savedDateRange=null;picker.close();dateDialog.close();});

// Gate the existing invoice workflow using the server-verified license.
let licenseAllowed=false;
function applyLicense(st){licenseAllowed=!!st?.allowed;syncRun()}
document.addEventListener('autotax-license-change',e=>{
 applyLicense(e.detail?.license);
 const sess=e.detail?.session||null,newId=sess?.user?.id||null;
 const userChanged=newId!==skuSyncUserId;
 const tokenChanged=sess?.access_token!==skuSyncAccessToken;
 skuSyncUserId=newId;
 skuSyncAccessToken=sess?.access_token||null;
 if(userChanged){
  productRunToken='';
  $('autotaxTaskProgress').hidden=true;
  $('autotaxProductResume').hidden=true;
  $('autotaxProductFinalStatus').hidden=true;
  void restoreProductProgressFromWorker();
 }
 // A result may arrive before auth state is hydrated. Re-check using the
 // current account, never show another user's BC refresh instructions.
 if(userChanged&&newId)void chrome.storage.local.get(BC_GUIDE_STATUS_KEY).then(data=>
   showBcRefreshGuide(data[BC_GUIDE_STATUS_KEY])).catch(()=>{});
 if(userChanged&&!newId)showBcRefreshGuide(null);
 updateTendooUi();
 if(userChanged)void restoreStockExportOption();
 if($('tendooSyncCheck').checked&&(userChanged||(tokenChanged&&!tendooCatalog?.length&&!!stockMst())))
  void restoreStockCatalog().catch(error=>log('Không khôi phục được danh mục: '+error.message,'warn'));
});
document.addEventListener('autotax-license-gate',e=>{licenseAllowed=!!e.detail?.allowed;syncRun()});
// TEST27: Web and Add-on share AutoTax accounts, allowed MSTs and encrypted
// credentials, but MUST NOT overwrite each other's active GDT MST selection.
// MST chosen inside this Add-on is stored by native-auth.js in its own
// per-account lastMstKey and is NOT published to the Web active-MST key.
document.addEventListener('autotax-gdt-selected-mst',event=>{
 const mst=normalizeMst(event.detail?.mst||'');
 if(mst&&$('tendooSyncCheck').checked)void restoreStockCatalog().catch(error=>
  log('Không khôi phục được SKU theo MST '+mst+': '+error.message,'warn'));
});
document.addEventListener('autotax-mst-profiles',e=>{
 configuredMsts=(e.detail?.allowed||[]).map(normalizeMst);
 profilesLoaded=!!e.detail?.userId;
 syncRun();
});


const HISTORY_KEY = 'autotax_invoice_history_v1';
let historyRecords = [];
let historyPage=1;
const HISTORY_PAGE_SIZE=10;
const historyDate = value => { if(!value) return ''; const d=new Date(value); return Number.isNaN(d.getTime()) ? String(value).slice(0,10) : d.toLocaleDateString('vi-VN'); };
function renderHistory() {
  const q=($('historySearch')?.value||'').trim().toLocaleLowerCase('vi');
  const f=$('historyFilter')?.value||'all';
  const selectedMst=$('historyMst')?.value||'';
  const rows=historyRecords.filter(r=>{
    const text=[r.invoiceNo,r.series,r.template,r.mst,r.sellerTax,r.sellerName,r.buyerTax,r.buyerName].join(' ').toLocaleLowerCase('vi');
    return (!selectedMst||normalizeMst(r.mst)===selectedMst) && (!q||text.includes(q)) && (f==='all'||(f==='searched'&&r.lastSearchedAt)||(f==='downloaded'&&r.downloadedAt)||(f==='notDownloaded'&&!r.downloadedAt));
  });
  const pageCount=Math.max(1,Math.ceil(rows.length/HISTORY_PAGE_SIZE));
  historyPage=Math.min(Math.max(1,historyPage),pageCount);
  const visible=rows.slice((historyPage-1)*HISTORY_PAGE_SIZE,historyPage*HISTORY_PAGE_SIZE);
  $('historyPageInfo').textContent='Trang '+historyPage+' / '+pageCount+' · '+rows.length+' hóa đơn phù hợp';
  $('historyPrev').disabled=historyPage<=1;
  $('historyNext').disabled=historyPage>=pageCount;
  $('historyCount').textContent=historyRecords.length.toLocaleString('vi-VN');
  let downloadedCount=0,searchedCount=0;
  for(const row of historyRecords){if(row.downloadedAt)downloadedCount++;if(row.lastSearchedAt)searchedCount++}
  $('historySummary').textContent=historyRecords.length?downloadedCount+' đã tải · '+searchedCount+' đã tra cứu':'Chưa có dữ liệu lịch sử';
  const body=$('historyRows'); body.replaceChildren();
  if(!visible.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.textContent='Không có hóa đơn phù hợp.';tr.append(td);body.append(tr);return}
  const fragment=document.createDocumentFragment();
  for(const r of visible){
    const tr=document.createElement('tr');
    const partner=r.kind==='purchase' ? (r.sellerName||r.sellerTax) : (r.buyerName||r.buyerTax);
    const values=[historyDate(r.date),[r.series,r.invoiceNo].filter(Boolean).join(' / ')||'—',partner||'—',r.totalAmount==null||!Number.isFinite(Number(r.totalAmount))?'—':Number(r.totalAmount).toLocaleString('vi-VN')+' '+(r.currency==='VND'||!r.currency?'đ':r.currency),r.downloadedAt?'Đã tải về':'Đã tra cứu'];
    for(let i=0;i<values.length;i++){const td=document.createElement('td');td.textContent=values[i];if(i===4)td.className=r.downloadedAt?'history-done':'history-seen';tr.append(td)}
    fragment.append(tr);
  }
  body.append(fragment);
}
async function loadHistory(){
  const data=await chrome.storage.local.get(HISTORY_KEY);
  historyRecords=Object.values(data[HISTORY_KEY]?.records||{}).sort((a,b)=>(b.lastSearchedAt||b.firstSeenAt||'').localeCompare(a.lastSearchedAt||a.firstSeenAt||''));
  const mstFilter=$('historyMst');
  const previous=mstFilter.value;
  const ids=[...new Set(historyRecords.map(r=>normalizeMst(r.mst)).filter(Boolean))].sort();
  mstFilter.replaceChildren();
  const all=document.createElement('option');all.value='';all.textContent='Tất cả MST';mstFilter.append(all);
  for(const mst of ids){const option=document.createElement('option');option.value=mst;option.textContent=mst;mstFilter.append(option)}
  mstFilter.value=ids.includes(previous)?previous:'';
  renderHistory();
}
let historyInputTimer=null;
$('historySearch')?.addEventListener('input',()=>{
 historyPage=1;clearTimeout(historyInputTimer);
 historyInputTimer=setTimeout(renderHistory,130);
});
$('historyFilter')?.addEventListener('change',()=>{historyPage=1;renderHistory()});
$('historyMst')?.addEventListener('change',()=>{historyPage=1;renderHistory()});
$('historyPrev')?.addEventListener('click',()=>{historyPage=Math.max(1,historyPage-1);renderHistory()});
$('historyNext')?.addEventListener('click',()=>{historyPage++;renderHistory()});
$('historyRefresh')?.addEventListener('click',()=>loadHistory().catch(e=>log('Không đọc được lịch sử: '+e.message,'error')));
$('historyExport')?.addEventListener('click',()=>{
  const cols=['mst','kind','form','date','series','invoiceNo','template','sellerTax','sellerName','buyerTax','buyerName','totalAmount','currency','lastSearchedAt','searchedCount','downloadedAt','downloadedFormats'];
  const csv=[cols.join(','),...historyRecords.map(r=>cols.map(k=>'"'+String(Array.isArray(r[k])?r[k].join('|'):(r[k]??'')).replace(/"/g,'""')+'"').join(','))];
  const blob=new Blob(['\uFEFF'+csv.join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='autotax-lich-su-hoa-don.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
// Publisher permissions are declared in the signed Chrome manifest and
// checked silently by the background worker, without extra UI controls.
// Lookup queue is stored only in Chrome's session storage, without invoice
// PDF bytes, and is opened one real supplier portal at a time on user click.
async function updateIssuerPending(){
 const button=$('issuerOpenNext');
 if(!button)return;
 try{
  const r=await chrome.runtime.sendMessage({type:'issuer-queue-count',ownerMst:connected?portalMst:''});
  const n=r?.ok?Number(r.count||0):0;
  button.hidden=n===0||!connected;
  button.textContent='Tiếp tục lấy PDF gốc ('+n+' hóa đơn)';
 }catch{button.hidden=true}
}
$('issuerOpenNext')?.addEventListener('click',async()=>{
 const button=$('issuerOpenNext');button.disabled=true;
 try{
  const res=await chrome.runtime.sendMessage({type:'issuer-open-next',ownerMst:portalMst});
  if(!res?.ok)throw Error(res?.error||'Không mở được cổng phát hành.');
  log('Đã mở cổng tra cứu PDF gốc cho '+res.invoice+
    '. Nhập mã bảo mật, thực hiện CAPTCHA rồi bấm Tìm PDF trên trang.', 'ok');
  await updateIssuerPending();
 }catch(e){log('Không mở được hóa đơn: '+(e.message||e),'error')}
 finally{button.disabled=false}
});
void updateIssuerPending();


// Publisher-domain access is verified silently by the extension background.
// The user does not need to press a permissions-check button.




// Always default to both HDĐT and MTT, but purchase invoices only, on opening the Add-on.
document.querySelectorAll('input[name="form"]').forEach(input=>{input.checked=true});
const soldDefault=document.querySelector('input[name="kind"][value="sold"]');
if(soldDefault)soldDefault.checked=false;
summarize();checkRange();
// Global Side Panel remains open when a shortcut opens a new tab.
const SAFE_SHORTCUT_URLS=new Set([
 'https://tracuuhoadon.top/k',
 'https://tracuuhoadon.top/hddt/',
 'https://tracuuhoadon.top/'
]);
document.querySelectorAll('a[data-open-tab]').forEach(link=>{
 link.addEventListener('click',async event=>{
  event.preventDefault();
  if(!SAFE_SHORTCUT_URLS.has(link.href)){
   log('Liên kết không thuộc AutoTax.','error');return;
  }
  try{await chrome.tabs.create({url:link.href,active:true})}
  catch(e){log('Không mở được trang Web: '+(e.message||e),'error')}
 });
});
loadHistory().catch(e=>log('Không đọc được lịch sử: '+e.message,'error'));
Promise.all([
 chrome.storage.session.get('autotax_demo_tendoo_queue'),
 chrome.storage.local.get('autotax_license_session_v1')
]).then(([data,login])=>{
 const q=data.autotax_demo_tendoo_queue,uid=login.autotax_license_session_v1?.user?.id;
 if(q?.userId&&q.userId===uid&&q.platform==='tendoo'&&
    Date.now()-Number(q.createdAt)<2*60*60*1000&&q.invoices?.length)
   $('openTendooDemoQueue').hidden=false;
}).catch(()=>{});
init().catch((e) => log(e.message, 'error'));

// One account/MST-scoped, session-only view checkpoint. Never store credentials,
// file inputs, invoice bytes, tokens or pending mutation requests.
const PANEL_VIEW_KEY='autotax_floating_view_v123';
const viewParams=new URLSearchParams(location.search),isFloatingView=viewParams.get('autotax-floating')==='1';
const viewId=viewParams.get('autotax-view-id')||'';
const viewOwner=()=>globalThis.License?.getAccountId?.()||'';
const VIEW_CHECKS='input[name="kind"],input[name="form"],input[name="sheet"],input[name="fmt"],#adjOnly,#tendooImportCheck,#tendooProgressCheck,#tendooOpenAfterFinishCheck';
const VIEW_DIALOGS=new Set(['atAddonMstList','dateRangeDialog','atQuickMst']);
let handoffRestoring=true,handoffOutgoing=false;
function capturePanelView(){
 const userId=viewOwner();if(!userId)throw Error('Đăng nhập AutoTax trước khi chuyển cửa sổ.');
 // native-runner and batch controller belong to this document, not the worker.
 if(busy||globalThis.DemoNative?.isBusy?.()||stockButtonBusy||batchRunning||batchStarting)throw Error('Đang xử lý hóa đơn hoặc nhập hàng. Chờ hoàn tất trước khi chuyển cửa sổ.');
 const dialogs=[...document.querySelectorAll('dialog[open]')];
 if(dialogs.some(d=>!VIEW_DIALOGS.has(d.id))||dialogs.length>1||$('atQuickFile')?.files?.length||$('atQuickRun')?.disabled)throw Error('Hoàn tất hoặc đóng biểu mẫu đang mở trước khi chuyển cửa sổ.');
 const screen=document.body.classList.contains('autotax-stock-list-view')?'stock':document.body.classList.contains('autotax-scanning')?'scan':'home';
 return {v:2,userId,mst:stockMst(),screen,stockTab:activeTendooImportTab,createdAt:Date.now(),sourceViewId:viewId,
  from:$('from').value,to:$('to').value,preset:activePreset,dateDraft:dialogs[0]?.id==='dateRangeDialog'?{from:$('fromText').value,to:$('toText').value,original:savedDateRange}:null,
  checks:[...document.querySelectorAll(VIEW_CHECKS)].map(e=>({id:e.id||'',name:e.name||'',value:e.value,checked:e.checked})),
  historyOpen:$('historyCard').open,entitlementsOpen:$('licEntitlementsDisclosure').open,
  historySearch:$('historySearch').value.slice(0,200),historyFilter:$('historyFilter').value,historyMst:$('historyMst').value,
  dialog:dialogs[0]?.id||'',mstFilter:$('atAddonMstFilter').value.slice(0,200),mstScroll:$('atAddonMstRows').scrollTop,
  scrollY:window.scrollY,stockScroll:$('tendooImportList').scrollTop};
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(!isFloatingView||!viewId||msg?.viewId!==viewId||sender.id!==chrome.runtime.id||sender.tab)return false;
 if(msg.type==='autotax-panel-checkpoint-cancel-v11'){handoffOutgoing=false;return false;}
 if(msg.type!=='autotax-panel-checkpoint-v11')return false;
 try{const view=capturePanelView();handoffOutgoing=true;clearTimeout(viewSaveTimer);reply({ok:true,view})}catch(error){reply({ok:false,error:String(error.message||error)})}return false;
});
async function restoreFloatingPanelView(){
 const ready=()=>{handoffRestoring=false;delete document.body.dataset.autotaxRestore};
 try{
  const initial=await chrome.storage.session.get([PANEL_VIEW_KEY,'autotax_floating_active_v12425']);
  let state=initial[PANEL_VIEW_KEY];
  if(!isFloatingView){
   const active=initial.autotax_floating_active_v12425;
   if(active?.enabled&&!state?.returnToPanel){
    // Side panel opens on the user gesture while the worker captures the iframe.
    for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,100));state=(await chrome.storage.session.get(PANEL_VIEW_KEY))[PANEL_VIEW_KEY];if(state?.returnToPanel)break;}
   }
   if(!state?.returnToPanel)state=(await chrome.storage.session.get(PANEL_VIEW_KEY))[PANEL_VIEW_KEY];
   if(!state?.returnToPanel)return;
  }
  if(state?.v!==2||Date.now()-state.createdAt>10*60*1000)return;
  for(let i=0;i<60&&(!viewOwner()||(state.mst&&stockMst()!==state.mst));i++)await new Promise(r=>setTimeout(r,150));
  if(viewOwner()!==state.userId||stockMst()!==state.mst)return;
  if(!isFloatingView)await chrome.storage.session.set({[PANEL_VIEW_KEY]:{...state,returnToPanel:false}});
  if(/^\d{4}-\d{2}-\d{2}$/.test(state.from)&&/^\d{4}-\d{2}-\d{2}$/.test(state.to)){$('from').value=state.from;$('to').value=state.to;activePreset=state.preset;renderPresets();picker.refresh(true);checkRange();}
  for(const e of document.querySelectorAll(VIEW_CHECKS)){const v=state.checks?.find(x=>x.id?x.id===e.id:!e.id&&x.name===e.name&&x.value===e.value);if(v)e.checked=!!v.checked;}
  syncFormats();summarize();
  $('historyCard').open=!!state.historyOpen;$('licEntitlementsDisclosure').open=!!state.entitlementsOpen;
  $('historySearch').value=state.historySearch||'';for(const [id,val] of [['historyFilter',state.historyFilter],['historyMst',state.historyMst]])if([...$(id).options].some(o=>o.value===val))$(id).value=val;
  renderHistory();
  if(state.screen==='stock'){
   try{await showStockQueueScreen();if(viewOwner()!==state.userId||stockMst()!==state.mst)return;chooseTendooImportTab(state.stockTab==='done'?'done':'pending');$('tendooImportList').scrollTop=state.stockScroll||0;}catch{stockStatus('Chưa khôi phục được danh sách nhập hàng.',true);}
  }else if(state.screen==='scan'){await init();if(busy)$('autotaxConsoleReopen').click();}
  if(viewOwner()!==state.userId||stockMst()!==state.mst)return;
  if(state.dialog==='atAddonMstList'||state.dialog==='atQuickMst'){
   $('atAddonMstManage').click();if($('atAddonMstList').open){$('atAddonMstFilter').value=state.mstFilter||'';$('atAddonMstFilter').dispatchEvent(new Event('input'));$('atAddonMstRows').scrollTop=state.mstScroll||0;if(state.dialog==='atQuickMst')$('atQuickOpen').click();}
  }else if(state.dialog==='dateRangeDialog'){$('openDateRange').click();if(state.dateDraft){savedDateRange=state.dateDraft.original;$('fromText').value=state.dateDraft.from;$('toText').value=state.dateDraft.to;}}
  requestAnimationFrame(()=>window.scrollTo(0,Number(state.scrollY)||0));
 }finally{ready()}
}
document.body.dataset.autotaxRestore='pending';
void restoreFloatingPanelView().catch(error=>log('Không khôi phục được giao diện: '+String(error.message||error),'warn'));
// Checkpoint safe, idle state for tab navigation; explicit handoff captures again.
let viewSaveTimer=0;
function scheduleViewSave(){if(!isFloatingView||handoffRestoring||handoffOutgoing||document.hidden)return;clearTimeout(viewSaveTimer);viewSaveTimer=setTimeout(async()=>{try{if(handoffOutgoing||document.hidden)return;const view=capturePanelView();const old=(await chrome.storage.session.get(PANEL_VIEW_KEY))[PANEL_VIEW_KEY];if(!handoffOutgoing&&!old?.returnToPanel)await chrome.storage.session.set({[PANEL_VIEW_KEY]:{...view,returnToPanel:false}});}catch{}},250);}
if(isFloatingView){new MutationObserver(scheduleViewSave).observe(document.body,{attributes:true,attributeFilter:['class']});document.addEventListener('change',scheduleViewSave);document.addEventListener('scroll',scheduleViewSave,true);document.addEventListener('autotax-gdt-selected-mst',scheduleViewSave);}

$('autotaxAiProgressClose')?.addEventListener('click',()=>$('autotaxAiProgress').close());
$('autotaxAiPdfZoomOut')?.addEventListener('click',()=>changeAiPdfZoom(-15));
$('autotaxAiPdfZoomIn')?.addEventListener('click',()=>changeAiPdfZoom(15));
$('autotaxAiPdfFit')?.addEventListener('click',()=>{autotaxAiPdfZoom=0;renderAiPdfFrame()});
$('autotaxAiPdfClose')?.addEventListener('click',closeAiPdfPreview);
$('autotaxAiPdfDialog')?.addEventListener('close',()=>{const frame=$('autotaxAiPdfFrame');if(frame){frame.removeAttribute('src');delete frame.dataset.currentPdf;}if(autotaxAiPdfBlobUrl){URL.revokeObjectURL(autotaxAiPdfBlobUrl);autotaxAiPdfBlobUrl='';}});
const AI_STEP_TITLES=['Dựng ảnh PNG','Kiểm tra ảnh','Tải lên Tendoo','Tạo ticket','Liên kết sản phẩm','Phiếu nhập'];
const AI_STEP_ORDER={
 NOT_STARTED:-1,UPLOADING:0,VALIDATING_PDF:1,PNG_REJECTED:1,UPLOADING_AI:2,
 CREATING_TICKET:3,PENDING_TICKET:3,EXTRACTING:3,EXTRACTION_UNCERTAIN:3,TICKET_CREATED:4,
 TICKET_READY:4,LINKING_REQUIRED:4,TICKET_ALL_LINKED:5,
 CREATING_ORDER:5,ORDER_READY:5,AWAITING_CONFIRMATION:5,
 DRAFT_SAVED:6,IMPORTED:6,UPLOAD_UNCERTAIN:2,COMPLETE_UNVERIFIED:5,
 CANCEL_UNVERIFIED:5,CANCELLED:-1
};
const AI_STEP_ERRORS=new Set(['PNG_REJECTED','UPLOAD_UNCERTAIN','EXTRACTION_UNCERTAIN','COMPLETE_UNVERIFIED','CANCEL_UNVERIFIED']);
const AI_STEP_DONE=new Set(['DRAFT_SAVED','IMPORTED']);
function renderAiProgressSteps(state='NOT_STARTED'){
 const current=AI_STEP_ORDER[state]??-1;
 for(const id of ['autotaxAiProgressSteps']){
  const root=$(id);if(!root)continue;
  root.replaceChildren();
  AI_STEP_TITLES.forEach((title,index)=>{
   const card=document.createElement('div');card.className='autotax-ai-step';
   card.dataset.aiStep=String(index);
   const mode=AI_STEP_DONE.has(state)||index<current?'done':
    index===current?(AI_STEP_ERRORS.has(state)?'error':'running'):'idle';
   card.dataset.state=mode;
   card.textContent=(mode==='done'?'✓ ':mode==='error'?'✕ ':mode==='running'?'● ':'○ ')+title;
   root.append(card);
  });
 }
}
window.AutoTaxAiProgressRender=renderAiProgressSteps;
renderAiProgressSteps('NOT_STARTED');
const pendingAiPopupClose=new Set();
const autotaxAiPromptedTickets=new Set();
// Real-time AI ticket/order progress from storage written by the verified
// Tendoo content script and background worker. No synthetic success status.
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=='local'||(!changes.autotax_ai_ticket_jobs_v1&&!changes[DRAFT_STATE_KEY]))return;
 const q=stockUiQueue;
 if(!q||$('tendooImportScreen')?.hidden)return;
 const jobs=changes.autotax_ai_ticket_jobs_v1?.newValue||{};
 const previous=changes.autotax_ai_ticket_jobs_v1?.oldValue||{};
 const drafts=changes[DRAFT_STATE_KEY];
 const cards=new Map([...$('tendooImportList').querySelectorAll('.tendoo-import-card')].map(card=>[card.dataset.invoiceKey,card]));
 let groupsChanged=false;
 for(const invoice of q.invoices){
  const card=cards.get(String(invoice.row.key));
  const rowRef=stockRef(invoice.row,q),receipt=drafts?.newValue?.[rowRef],oldReceipt=drafts?.oldValue?.[rowRef];
  if(card&&receipt&&(receipt.state!==oldReceipt?.state||receipt.poId!==oldReceipt?.poId)){
   const group=card.dataset.importGroup;
   markDraftCard(invoice.row.key,receipt,card,false);
   groupsChanged=groupsChanged||group!==card.dataset.importGroup;
   if(receipt.state==='IMPORT_CANCELED'){
    const core=window.AutoTaxAiCore;
    void core.get(invoice.row,q).then(job=>{
     if(stockUiQueue!==q||!card.isConnected||card.dataset.legacyImportLocked==='true')return;
     core.decorate(invoice,card,job);updateTendooImportTabs();
    });
   }
  }
  const jobKey=window.AutoTaxAiCore.identity(invoice.row,q);
  const record=jobs[jobKey],before=previous[jobKey];
  if(!record||(before&&before.state===record.state&&before.updatedAt===record.updatedAt&&
     before.checkedAt===record.checkedAt&&before.ticketId===record.ticketId&&
     before.poId===record.poId&&before.manualLinkRequired===record.manualLinkRequired))continue;
  if(card&&card.dataset.legacyImportLocked!=='true'){
   const group=record.state==='IMPORTED'?'done':'pending';
   groupsChanged=groupsChanged||card.dataset.importGroup!==group;
   window.AutoTaxAiCore.decorate(invoice,card,record);
   if(!batchRunning&&$('tendooImportStatus').dataset.aiJobKey===jobKey&&
      record.state==='IMPORTED'&&before?.state!=='IMPORTED'&&activeTendooImportTab==='pending')
    chooseTendooImportTab('done');
  }
  const popup=$('autotaxAiProgress');
  // Ticket progress is visible ONLY after the user clicks Nhập hàng.
 // No unsolicited modal when a ticket changes state in the background.
  // Inline status must follow the same invoice even while the progress popup
  // is closed. Otherwise the old 'Thiếu SKU' notice becomes permanently stale.
  const inline=$('tendooImportStatus');
  if(inline?.dataset.aiJobKey===jobKey){
   const stage=String(record.state||''),ticket='Ticket #'+(record.ticketId||'');
   const message=stage==='TICKET_ALL_LINKED'?ticket+': Đã liên kết '+
     (record.linkedProducts||0)+'/'+(record.totalProducts||'?')+'. '+(record.manualLinkRequired?'Chờ xác nhận trên ticket.':'Đang tạo NH qua API nền.'):
    stage==='LINKING_REQUIRED'?ticket+': Đã liên kết '+
     (record.linkedProducts||0)+'/'+(record.totalProducts||'?')+'. Hãy liên kết sản phẩm còn thiếu.':
    stage==='TICKET_CREATED'?'Đã tạo Ticket #'+(record.ticketId||'')+'.':
    stage==='ORDER_READY'?'Đã tạo NH '+(record.poCode||'')+'. Bấm Tiếp tục xử lý NH để hoàn tất API nền.':
    stage==='DRAFT_SAVED'?'Đã lưu nháp '+(record.poCode||'')+'.':
    stage==='IMPORTED'?'Đã nhập hàng '+(record.poCode||'')+'.':
    stage==='COMPLETE_UNVERIFIED'?'NH chưa xác minh xong. Không gửi trùng.':null;
   if(message)stockStatus(message);
  }
  // Never paint a different invoice's stored green PASS into the active job.
  if(!popup?.open||popup.dataset.aiJobKey!==jobKey)continue;
  renderAiProgressSteps(record.state);
  const descriptions={
   UPLOADING:'Đang chuẩn bị ảnh PNG dựng từ hóa đơn…',
   VALIDATING_PDF:'Đang xác minh ảnh PNG với Tendoo…',
   PNG_REJECTED:'Tendoo đã từ chối PNG trước khi upload. Có thể sửa rồi bấm Nhập hàng để kiểm tra lại.',
   UPLOADING_AI:'Đang tải ảnh PNG lên Tendoo bằng API chính thức…',
   CREATING_TICKET:'Tendoo đang tạo ticket và trích xuất thông tin…',
   EXTRACTING:'Tendoo đang trích xuất từng sản phẩm từ PDF…',
   TICKET_CREATED:'Đã tạo Ticket #'+(record.ticketId||'')+'. Đang chờ trích xuất.',
   PENDING_TICKET:'Đang chờ Tendoo tạo ticket…',
   TICKET_READY:'Ticket #'+(record.ticketId||'')+' đã trích xuất. Đang kiểm tra trạng thái liên kết từng sản phẩm…',
   LINKING_REQUIRED:'Ticket #'+(record.ticketId||'')+': Đã liên kết '+(record.linkedProducts||0)+'/'+(record.totalProducts||'?')+' sản phẩm. Hãy liên kết phần còn lại hoặc tạo sản phẩm trên Tendoo.',
   TICKET_ALL_LINKED:'Đã liên kết đủ. Tự tạo NH nếu không cần liên kết thủ công; nếu trước đó thiếu liên kết thì chờ nút Tạo phiếu nhập.',
   CREATING_ORDER:'Đang chuyển từ ticket sang phiếu nhập trên Tendoo…',
   ORDER_READY:'API nền: đã tạo NH. Đang nhận giá và sản phẩm trực tiếp từ Tendoo.',
   AWAITING_CONFIRMATION:'API nền: đang đối chiếu tiền và gửi lệnh lưu/nhập đúng phiếu NH.',
   DRAFT_SAVED:'Tendoo xác nhận Đã lưu nháp. Đơn đã được khóa tránh tạo trùng.',
   IMPORTED:'Tendoo xác nhận Đã nhập hàng. Đơn đã được khóa tránh tạo trùng.',
   COMPLETE_UNVERIFIED:'API nền đã gửi yêu cầu nhưng kết quả chưa xác minh. Không gửi lại để tránh nhập trùng.',
   CANCEL_UNVERIFIED:'Tendoo có yêu cầu hủy. Chưa xác minh hủy và chứng từ tiền gốc.',
   CANCELLED:'Tendoo đã xác nhận hủy. Đã mở khóa nhập lại.'
  };
  if(descriptions[record.state])$('autotaxAiProgressStatus').textContent=
    descriptions[record.state]+(record.diagnostic?' '+String(record.diagnostic).slice(0,165):'');
  // NH is now processed in the Tendoo tab; avoid obscuring the Side Panel
  // with a blocking progress dialog while a native popup is being selected.
  // Keep the TEST8 progress board visible through NCC, save and final status.
  if(AI_STEP_DONE.has(record.state)&&!pendingAiPopupClose.has(jobKey)){
   pendingAiPopupClose.add(jobKey);
   setTimeout(()=>{if(popup.open&&popup.dataset.aiJobKey===jobKey)popup.close();
    pendingAiPopupClose.delete(jobKey);},2300);
  }
 }
 if(groupsChanged)updateTendooImportTabs();
});


/* Fit the enlarged footer labels in their unchanged equal-width buttons. */
(()=>{const ids=["openDateRange","run","changeOutputFolder"];const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");function fit(){for(const id of ids){const b=document.getElementById(id);if(!b?.clientWidth)continue;b.style.removeProperty("font-size");const cs=getComputedStyle(b),size=parseFloat(cs.fontSize);ctx.font=`${cs.fontWeight} ${size}px ${cs.fontFamily}`;const w=ctx.measureText(b.textContent.trim()).width,available=b.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)-2;if(w>available)b.style.setProperty("font-size",Math.max(10,Math.floor(size*available/w*10)/10)+"px","important");}}document.getElementById("openDateRange").addEventListener("autotax-fit-label",fit);window.addEventListener("resize",fit,{passive:true});document.fonts?.ready?.then(fit);if(window.ResizeObserver)new ResizeObserver(fit).observe(document.querySelector(".footer>.actions"));fit();})();
