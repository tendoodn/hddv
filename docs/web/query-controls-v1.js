/* Shared Web/Lite/PWA/APK search controls; no tax credentials in UI persistence. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const valid=m=>/^(?:\d{10}|\d{12}|\d{13})$/.test(m);
const normalize=v=>String(v||'').replace(/\D/g,'');
const profiles=()=>window.GdtVault?.getProfiles()||[];
const active=()=>normalize(window.AutoTaxTier?.free_only&&window.AutoTaxTier?.bound_mst||$('mstFree').value||$('mst').value);
const owner=()=>window.GdtVault?.getOwner();
const label=p=>p?.display_name||'Chưa đặt tên hồ sơ';
const locked=()=>window.AutoTaxTier?.free_only&&!!window.AutoTaxTier?.bound_mst;
const dateISO=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const vn=iso=>iso.split('-').reverse().join('/');
const iso=vnDate=>String(vnDate||'').split('/').reverse().join('-');
const status=(id,msg)=>{$(id).textContent=msg||''};
const rpc=async(name,args={})=>{const c=window.AutoTaxSharedClient;if(!c||!owner())throw Error('Vui lòng đăng nhập AutoTax.');const {data,error}=await c.rpc(name,args);if(error)throw Error(error.message);return data};
function createMstDialogFlow(list,children,getOwner,render){
 let returnToList=null;
 function restore(child){
  if(child.open||returnToList?.child!==child)return;
  const saved=returnToList;returnToList=null;
  if(!saved.owner||saved.owner!==getOwner()||children.some(d=>d.open))return;
  render();
  if(!list.open)list.showModal();
  list.scrollTop=saved.scrollTop;
 }
 function open(child){
  if(!getOwner()||!children.includes(child)||children.some(d=>d.open))return false;
  returnToList=list.open?{child,owner:getOwner(),scrollTop:list.scrollTop}:null;
  if(list.open)list.close();
  try{child.showModal()}catch(error){restore(child);throw error}
  return true;
 }
 for(const child of children)child.addEventListener('close',()=>restore(child));
 return {open,clear:()=>{returnToList=null}};
}
let page=1,editing=null,deleting=null,editingOwner='',deletingOwner='',working=false,mstDialogs=null;
const borrowed=p=>p?.shared_readonly===true||p?.source==='share'||p?.source==='team';
const passwordDate=value=>{if(!value)return '';const d=new Date(value);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'}).format(d):''};
function maskSecret(field,show=false){
 if(window.CSS?.supports?.('-webkit-text-security','disc')){
  field.classList.toggle('at-tax-secret-reveal',show);
  field.type='text';
  if(!show&&getComputedStyle(field).getPropertyValue('-webkit-text-security')!=='disc')field.type='password';
 }else field.type=show?'text':'password';
}
function resetSecret(){
 const field=$('atEditPassword'),toggle=$('atEditPasswordToggle');
 field.value='';maskSecret(field);toggle.textContent='Hiện';toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-label','Hiện mật khẩu');
 const unlock=$('atMstAccountSecret');if(unlock){unlock.value='';maskSecret(unlock);}
 $('atMstVaultUnlock').hidden=true;
}
async function showUnlockIfNeeded(requestedOwner){
 const vault=window.AutoTaxSharedMstVault;
 if(!vault?.unlocked)return;
 const unlocked=await vault.unlocked();
 if(!$('atMstEdit').open||editingOwner!==requestedOwner||owner()!==requestedOwner)return;
 $('atMstVaultUnlock').hidden=unlocked;
 if(!unlocked&&!$('atMstEditStatus').textContent)status('atMstEditStatus','Đã đăng nhập AutoTax. Cần xác thực một lần để mở kho mật khẩu MST trên thiết bị này.');
}
const button=(text,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.addEventListener('click',fn);return b};
// One native scroll controller for the selected MST. No CSS animation cascade.
let marqueeFrame=0,mstScrollFrame=0,mstScrollKey='',mstTravel=0,mstPosition=0,mstDirection=1,mstTick=0,mstHold=0;
function stopMstScroll(){
 if(mstScrollFrame)cancelAnimationFrame(mstScrollFrame);
 mstScrollFrame=0;mstTick=0;mstHold=0;
}
function advanceMstMarquee(now){
 mstScrollFrame=0;
 const clip=$('atSelectedMstClip');
 if(!clip?.isConnected||document.hidden||!clip.clientWidth||mstTravel<=1){mstTick=0;return}
 if(!mstTick){mstTick=now;mstHold=now+600}
 const elapsed=Math.max(0,Math.min(now-mstTick,100));
 mstTick=now;
 if(now>=mstHold){
  mstPosition=Math.max(0,Math.min(mstTravel,mstPosition+mstDirection*elapsed*.024));
  if(mstPosition===0||mstPosition===mstTravel){mstDirection*=-1;mstHold=now+800}
  clip.scrollLeft=Math.round(mstPosition);
 }
 mstScrollFrame=requestAnimationFrame(advanceMstMarquee);
}
function measureMstMarquee(){
 if(marqueeFrame)return;
 marqueeFrame=requestAnimationFrame(()=>{
  marqueeFrame=0;
  const e=$('atSelectedMstText'),clip=$('atSelectedMstClip');
  if(!e||!clip)return;
  const available=clip.clientWidth;
  if(!available||document.hidden){stopMstScroll();return}
  // scrollWidth measures the unbroken label regardless of parent zoom, CSS
  // transform, animation priority, or system animation preference.
  const travel=Math.max(0,clip.scrollWidth-available);
  const key=JSON.stringify([e.textContent,available,travel]);
  if(key!==mstScrollKey){
   stopMstScroll();mstScrollKey=key;mstTravel=travel;mstPosition=0;mstDirection=1;clip.scrollLeft=0;
  }
  if(travel<=1){stopMstScroll();clip.scrollLeft=0;return}
  if(!mstScrollFrame)mstScrollFrame=requestAnimationFrame(advanceMstMarquee);
 });
}
function refresh(){
 if($('atMstQuick')?.open&&quickOwner!==owner()){mstDialogs?.clear();$('atMstQuick').close();resetQuick()}

 if($('atMstEdit').open&&editingOwner!==owner()){mstDialogs?.clear();$('atMstEdit').close();resetSecret()}
 if($('atMstDelete').open&&deletingOwner!==owner()){mstDialogs?.clear();$('atMstDelete').close()}
 if(!owner()&&$('atMstList').open)$('atMstList').close();
 const m=active(),p=profiles().find(x=>x.mst===m);
 const title=p?label(p)+' · '+m:m||'Chọn hồ sơ MST';
 const e=$('atSelectedMstText');if(e.textContent!==title)e.textContent=title;$('atSelectedMst').title=title;
 measureMstMarquee();
 $('atDeleteMst').disabled=!owner()||!p||borrowed(p)||working;
 $('atEditCurrentMst').disabled=!owner()||!p||borrowed(p)||working;
 $('atManageMst').disabled=!owner()||working;
 $('atSelectedMst').disabled=!owner()||working;
 const k=[...document.querySelectorAll('input[name="kind"]:checked')].map(x=>x.value);
 $('atQueryKind').value=k.length===2?'both':k[0]||'purchase';
 const a=$('fromDate').value,b=$('toDate').value;
 $('atQueryRange').textContent=a&&b?a+' - '+b:'Chọn khoảng ngày';
 if($('atMstList').open)renderList();
}
// Cloud XML entitlement from the authenticated read-only resolver (AutoTaxCloudStatus).
// MST package rights and browser storage choices are never used to infer Cloud rights.
function cloudLabel(profile){
 const cloud=profile?.cloud_status;
 if(cloud?.code==='synced')return ['Đã đồng bộ Cloud','synced'];
 if(cloud?.code==='unsynced')return ['Chưa đồng bộ Cloud','unsynced'];
 if(cloud?.code==='grace')return ['Tự xoá Cloud sau 7 ngày','grace'];
 if(cloud?.code==='deleting')return ['Đang xoá Cloud','grace'];
 if(profile?.shared_readonly===true||profile?.source==='share'||profile?.source==='team')
  return ['Cloud: không áp dụng cho hồ sơ chia sẻ','unknown'];
 const status=profile?.mst?globalThis.AutoTaxCloudStatus?.peek?.(profile.mst):null;
 if(!status)return ['Chưa xác minh Cloud','unknown'];
 const until=Number.isSafeInteger(status.expiresAt)?new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'}).format(status.expiresAt):'';
 switch(status.state){
  case 'grace':{
   const day=Number.isSafeInteger(status.deleteAt)?new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'}).format(status.deleteAt):'';
   return ['Đã huỷ quyền: tự xoá Cloud'+(day?' ngày '+day:' sau 7 ngày')+' (cấp lại để giữ)','grace'];
  }
  case 'active':{
   // Owner 28/11: with Cloud, show the storage already used instead of the expiry date.
   const cloudXml=globalThis.AutoTaxCloudXml,used=cloudXml?.peekUsage?.(profile.mst);
   if(used&&cloudXml.formatBytes)return ['Cloud: đã dùng '+cloudXml.formatBytes(used.allocatedBytes),'synced'];
   return ['Có quyền Cloud'+(until?' đến '+until:''),'synced'];
  }
  case 'expired':return ['Cloud đã hết hạn'+(until?' ('+until+')':''),'grace'];
  case 'revoked':return ['Quyền Cloud đã bị thu hồi','grace'];
  case 'ineligible':return ['Có gói Cloud, cần cấp quyền gói MST','unsynced'];
  case 'never_enrolled':return ['Chưa đăng ký Cloud','unsynced'];
  case 'unavailable':return ['Cloud chưa hoạt động (hết hạn, thu hồi hoặc chưa đủ điều kiện)','grace'];
  default:return ['Chưa kiểm tra được Cloud','unknown'];
 }
}
function measureCloudListNames(){
 if(!$('atMstList').open)return;
 for(const inner of $('atMstRows').querySelectorAll('.at-mst-name-text')){
  const clip=inner.parentElement;
  const travel=Math.max(0,Math.ceil(inner.scrollWidth-clip.clientWidth));
  inner.style.setProperty('--at-mst-travel',(-travel)+'px');
  inner.style.setProperty('--at-mst-duration',Math.max(5,travel/24+2)+'s');
  inner.classList.toggle('at-query-scroll',travel>1&&clip.clientWidth>0);
 }
}
let filterTyped=false;
function guardMstFilter(){
 const f=$('atMstFilter');if(!f)return;
 filterTyped=false;f.value='';f.setAttribute('readonly','');
 setTimeout(()=>{if(!filterTyped&&f.value){f.value='';page=1;renderList()}},500);
}
function renderList(){
 const q=$('atMstFilter').value.trim().toLocaleLowerCase('vi-VN');
 const filtered=profiles().filter(p=>!q||(p.mst+' '+label(p)).toLocaleLowerCase('vi-VN').includes(q));
 const pages=Math.max(1,Math.ceil(filtered.length/10));page=Math.min(Math.max(1,page),pages);
 const target=$('atMstRows');target.replaceChildren();
 for(const p of filtered.slice((page-1)*10,page*10)){
  const row=document.createElement('div');row.className='at-mst-row';
  const id=document.createElement('span');id.textContent=p.mst;
  const name=document.createElement('span');name.className='at-mst-name';name.title=label(p);
  const nameText=document.createElement('span');nameText.className='at-mst-name-text';nameText.textContent=label(p);name.append(nameText);
  const cloud=document.createElement('span'),[cloudText,cloudCode]=cloudLabel(p);
  cloud.className='at-mst-cloud at-mst-cloud-'+cloudCode;cloud.textContent=cloudText;cloud.title=cloudText;
  const grant=document.createElement('span');grant.textContent=p.mst_allowed?'Đã cấp quyền gói MST':'Chưa cấp quyền gói MST';
  grant.className=p.mst_allowed?'at-mst-granted':'at-mst-ungranted';
  const actions=document.createElement('div');actions.className='at-mst-actions';
  const edit=button('Sửa',()=>openEdit(p)),use=button('Dùng MST này',()=>choose(p.mst)),del=button('Xóa',()=>openDelete(p));
  edit.disabled=borrowed(p)||working;del.disabled=borrowed(p)||working;
  use.disabled=working||!!(locked()&&active()!==p.mst);
  actions.append(use,edit,del);
  const strip=document.createElement('div');strip.className='at-mst-action-strip';
  strip.append(grant,cloud,actions);row.append(id,name,strip);target.append(row);
 }
 if(!filtered.length){const t=document.createElement('p');t.textContent='Không có hồ sơ MST.';target.append(t)}
 // Only the visible personal rows are checked (max 10 per page, cached 5 minutes).
 const visible=filtered.slice((page-1)*10,page*10).filter(p=>!borrowed(p)).map(p=>p.mst);
 window.AutoTaxCloudStatus?.request(visible);
 const activeCloud=visible.filter(mst=>window.AutoTaxCloudStatus?.peek?.(mst)?.state==='active');
 if(activeCloud.length)window.AutoTaxCloudXml?.requestUsage?.(activeCloud);
 requestAnimationFrame(measureCloudListNames);
 $('atMstPage').textContent=page+' / '+pages;$('atMstPrev').disabled=page===1;$('atMstNext').disabled=page===pages;
}
function manage(){
 if(!owner()||$('atMstEdit').open||$('atMstDelete').open)return;
 page=1;guardMstFilter();status('atMstListStatus','');renderList();
 if(!$('atMstList').open)$('atMstList').showModal();
}
function choose(mst){
 if(working||locked()&&mst!==active()||!profiles().some(p=>p.mst===mst))return;
 $('mst').value=mst;$('mst').dispatchEvent(new Event('change',{bubbles:true}));
 $('atMstList').close();refresh();
}
function openEdit(p=null){
 if(working||borrowed(p)||!owner()||$('atMstEdit').open||$('atMstDelete').open)return;
 editing=p;editingOwner=owner();resetSecret();
 $('atMstEditTitle').textContent=p?'Sửa hồ sơ MST '+p.mst:'Thêm hồ sơ MST';
 $('atEditMst').value=p?.mst||'';$('atEditMst').readOnly=!!p;
 $('atEditName').value=p?.display_name||'';
 $('atEditPassword').placeholder=p?'Để trống nếu không đổi mật khẩu':'Nhập mật khẩu cổng Thuế';
 $('atEditPasswordDate').value=passwordDate(p?.password_updated_at)|| (p?'Chưa nhập mật khẩu':'');
 $('atEditPassword').required=!p;$('atEditGrant').checked=!!p?.mst_allowed;
 status('atMstEditStatus','');mstDialogs.open($('atMstEdit'));
 void showUnlockIfNeeded(editingOwner).catch(()=>{});
 // Leave passwords blank; users enter a replacement only when needed.
}
async function saveEdit(e){
 e.preventDefault();if(working||!owner()||editingOwner!==owner())return;
 if(editing&&borrowed(profiles().find(p=>p.mst===editing.mst)))return status('atMstEditStatus','Hồ sơ MST chia sẻ không được chỉnh sửa.');
 const currentOwner=owner(),mst=normalize($('atEditMst').value),name=$('atEditName').value.trim(),password=$('atEditPassword').value;
 const grant=$('atEditGrant').checked,old=editing;
 if(grant&&!old?.mst_allowed&&window.AutoTaxRequirePaid?.()===false)return;
 if(!valid(mst)||old&&mst!==old.mst)return status('atMstEditStatus','MST phải có 10, 12 hoặc 13 chữ số.');
 if(!old&&profiles().some(p=>p.mst===mst))return status('atMstEditStatus','Hồ sơ đã tồn tại. Bấm Sửa để cập nhật.');
 if(!old&&!password)return status('atMstEditStatus','Nhập mật khẩu cổng Thuế.');
 const same=()=>{if(currentOwner!==owner())throw Error('Tài khoản đã thay đổi. Đăng nhập lại.')};
 working=true;$('atMstSave').disabled=true;status('atMstEditStatus','Đang lưu…');
 try{
  const vault=window.AutoTaxSharedMstVault;
  const accountPassword=$('atMstAccountSecret').value;
  if(password||accountPassword){
   if(!vault?.unlocked||!vault?.unlockCurrentAccount)throw Error('Kho đồng bộ mật khẩu chưa sẵn sàng.');
   if(!await vault.unlocked()||accountPassword){
    $('atMstVaultUnlock').hidden=false;
    if(!accountPassword){
     $('atMstAccountSecret').focus();
     throw Error('Anh/chị đã đăng nhập. Nhập mật khẩu AutoTax ở ô xác thực để mở kho MST, không cần đăng xuất.');
    }
    status('atMstEditStatus','Đang xác thực kho MST…');
    try{await vault.unlockCurrentAccount(window.AutoTaxSharedClient,currentOwner,accountPassword);same();}
    finally{$('atMstAccountSecret').value='';}
    $('atMstVaultUnlock').hidden=true;
   }
  }
  if(!old){await rpc('addon_add_mst_profile_v33',{p_mst:mst});same()}
  if(name!==(old?.display_name||'')){await rpc('addon_set_mst_profile_name',{p_mst:mst,p_display_name:name});same()}
  if(password){
   const vault=window.AutoTaxSharedMstVault;
   if(!vault?.get)throw Error('Kho đồng bộ mật khẩu chưa sẵn sàng.');
   const prior=old?await vault.get(mst):null;same();
   const saved=await window.AutoTaxProfileVault.save(currentOwner,mst,password);same();
   if(!saved?.synced)throw Error('Mật khẩu chưa đồng bộ máy chủ. '+(saved?.error||'Đăng nhập lại AutoTax để mở kho mã hóa.'));
   if(prior!==password||!old?.password_updated_at)await rpc('addon_mark_mst_password_updated',{p_mst:mst});same();
  }
  if(grant!==!!old?.mst_allowed){
   const result=await rpc('autotax_mst_permission_set_v129',{p_mst:mst,p_grant:grant});same();
   if(result?.success!==true||result.allowed!==grant)throw Error('Máy chủ chưa xác nhận thay đổi quyền MST.');
  }
  await window.AutoTaxRefreshWebAccount?.({force:true});same();
  if(active()===mst&&password)await window.GdtVault?.select(mst);
  $('atMstEdit').close();status('atMstListStatus','Đã lưu hồ sơ MST.');
 }catch(err){
  status('atMstEditStatus',String(err.message||err));
  // RPCs are separate operations: reload any changes already committed,
  // so the UI never pretends an unsuccessful grant undid the saved profile.
  if(currentOwner===owner())await window.AutoTaxRefreshWebAccount?.({force:true}).catch(()=>{});
  editing=profiles().find(p=>p.mst===mst)||editing;
  if(editing)$('atEditMst').readOnly=true;
 }finally{working=false;$('atMstSave').disabled=false;refresh()}
}
function openDelete(p){
 if(!p||working||borrowed(p)||!owner()||$('atMstEdit').open||$('atMstDelete').open)return;
 deleting=p;deletingOwner=owner();status('atDeleteQuestion','Bạn có muốn xóa hồ sơ '+label(p)+' ('+p.mst+')?');
 status('atDeleteStatus','');mstDialogs.open($('atMstDelete'));
}
async function deleteProfile(){
 if(working||!deleting||!owner()||deletingOwner!==owner()||borrowed(profiles().find(p=>p.mst===deleting.mst)))return;
 const p=deleting,currentOwner=owner();working=true;$('atDeleteAgree').disabled=true;
 try{
  await rpc('addon_remove_mst_profile_v113',{p_mst:p.mst,p_confirm:true});
  if(owner()!==currentOwner)throw Error('Tài khoản đã thay đổi.');
  await window.GdtVault?.forget(p.mst);
  if(active()===p.mst){$('mst').value='';$('mstFree').value='';$('gdtPassword').value='';$('mst').dispatchEvent(new Event('change',{bubbles:true}))}
  await window.AutoTaxRefreshWebAccount?.({force:true});
  $('atMstDelete').close();status('atMstListStatus','Đã xóa hồ sơ MST.');
 }catch(err){status('atDeleteStatus',String(err.message||err));if(owner()===currentOwner)await window.AutoTaxRefreshWebAccount?.({force:true}).catch(()=>{})}
 finally{working=false;$('atDeleteAgree').disabled=false;refresh()}
}
function rangeRows(now){
 const y=now.getFullYear(),m=now.getMonth(),d=now.getDate();
 const dt=(year,month,day)=>new Date(year,month,day);
 const today=dt(y,m,d),yesterday=dt(y,m,d-1),week=dt(y,m,d-(today.getDay()+6)%7);
 const before=(date,n)=>dt(date.getFullYear(),date.getMonth(),date.getDate()-n);
 const interval=(first,last)=>[first,last];
 const cap=(first,last)=>[first,first<=today&&today<last?today:last];
 const mon=n=>cap(dt(y,n,1),dt(y,n+1,0));
 const q=Math.floor(m/3);
 const quarter=n=>cap(dt(y,n*3,1),dt(y,n*3+3,0));
 return [
 [['Hôm nay',interval(today,today)],['Tuần này',interval(week,today)],['Tháng này',mon(m)],['Năm nay',interval(dt(y,0,1),today)]],
 [['Hôm qua',interval(yesterday,yesterday)],['Tuần trước',interval(before(week,7),before(week,1))],['Tháng trước',interval(dt(y,m-1,1),dt(y,m,0))],['Năm trước',interval(dt(y-1,0,1),dt(y-1,11,31))]],
 ...[0,4,8].map(start=>Array.from({length:4},(_,i)=>['Tháng '+(start+i+1),mon(start+i)])),
 ['Quý I','Quý II','Quý III','Quý IV'].map((s,i)=>[s,quarter(i)]),
 [['Quý này',quarter(q)],['Quý trước',interval(dt(y,(q-1)*3,1),dt(y,q*3,0))],['6 tháng đầu năm',cap(dt(y,0,1),dt(y,6,0))],['6 tháng cuối năm',cap(dt(y,6,1),dt(y,12,0))]]
 ];
}
let rangePurpose='search';
function setRange(a,b,search=false){
 if(!a||!b||a>b){status('atRangeStatus','Khoảng ngày chưa hợp lệ.');return}
 if(rangePurpose==='display'){if(window.AutoTaxInvoiceLedger?.setDisplayDate(a,b))$('atRangeDialog').close();else status('atRangeStatus','Khoảng ngày chưa hợp lệ.');return;}
 $('fromDate').value=vn(a);$('toDate').value=vn(b);
 for(const id of ['fromDate','toDate'])$(id).dispatchEvent(new Event('change',{bubbles:true}));
 $('atRangeDialog').close();refresh();if(search)$('searchBtn').click();
}
function openRange(purpose='search'){
 rangePurpose=purpose==='display'?'display':'search';
 const display=rangePurpose==='display',range=display?window.AutoTaxInvoiceLedger?.getDisplayDate():null;
 $('atRangeDialog').querySelector('h2').textContent=display?'Lọc ngày hiển thị':'Khoảng thời gian';
 $('atRangeApply').textContent=display?'Áp dụng':'Chọn';
 $('atRangeFrom').value=range?.from||iso($('fromDate').value);$('atRangeTo').value=range?.to||iso($('toDate').value);
 status('atRangeStatus','');const target=$('atRangePresets');target.replaceChildren();
 for(const entries of rangeRows(new Date())){
  const row=document.createElement('div');row.className='at-range-row';
  for(const [name,[a,b]] of entries)row.append(button(name,()=>setRange(dateISO(a),dateISO(b))));
  target.append(row);
 }
 $('atRangeDialog').showModal();
}
// Web-only import, no plaintext persistence and no updates to existing MSTs.
let quickOwner='',quickBusy=false;
function resetQuick(){
 const f=$('atMstQuickFile'),p=$('atMstQuickSecret');
 if(f)f.value='';if(p)p.value='';
}
async function openQuick(){
 if(working||quickBusy||!owner()||!$('atMstQuick'))return;
 quickOwner=owner();resetQuick();status('atMstQuickStatus','');$('atMstQuickReport').replaceChildren();
 $('atMstQuickUnlock').hidden=true;
 if(!mstDialogs.open($('atMstQuick')))return;
 try{const unlocked=await window.AutoTaxSharedMstVault?.unlocked();if(quickOwner===owner()&&$('atMstQuick').open)$('atMstQuickUnlock').hidden=!!unlocked;}catch{}
}
function downloadQuickTemplate(){
 try{
  const bytes=window.AutoTaxMstQuickExcel.template(),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const link=document.createElement('a');link.href=url;link.download='Mau_tao_nhanh_ho_so_MST.xlsx';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch{status('atMstQuickStatus','Không tạo được file mẫu.')}
}
async function importQuick(){
 const requestedOwner=quickOwner,dialog=$('atMstQuick'),file=$('atMstQuickFile').files?.[0];
 if(working||quickBusy||!requestedOwner||requestedOwner!==owner()||!dialog.open)return;
 if(!file)return status('atMstQuickStatus','Chọn file Excel trước.');
 const same=()=>{if(requestedOwner!==owner()||!dialog.open)throw Error('account_changed')};
 const statusEl=$('atMstQuickStatus'),report=$('atMstQuickReport'),vault=window.AutoTaxSharedMstVault;
 const show=(line,msg)=>{const p=document.createElement('p');p.textContent='Dòng '+line+': '+msg;report.append(p)};
 let rows=[],added=0,skipped=0,failed=0,partial=0,processed=0;
 working=quickBusy=true;report.replaceChildren();
 for(const id of ['atMstQuickImport','atMstQuickClose','atMstQuickTemplate','atMstQuickFile','atMstQuickSecret'])$(id).disabled=true;
 try{
  statusEl.textContent='Đang đọc file…';rows=await window.AutoTaxMstQuickExcel.read(file);same();
  $('atMstQuickFile').value='';
  if(!rows.length)throw Error('empty_file');
  const existing=await rpc('addon_list_my_mst_assignments');same();
  if(!Array.isArray(existing))throw Error('catalog_unavailable');
  const known=new Set([...profiles(),...existing].map(p=>p.mst)),seen=new Set();
  // Owner rule 27/11/2026: never grant more MSTs than the package still allows (file order).
  const ent=await rpc('autotax_my_entitlements_v118').catch(()=>null);same();
  const bought=Number(ent?.packages?.mst?.active_quantity||0);
  const budget=window.AutoTaxMstQuickExcel.createGrantBudget(bought-existing.filter(p=>p.mst_allowed===true).length);
  let granted=0,ungranted=0;
  // Preflight skips duplicates before considering validation errors.
  const queue=[];
  for(const r of rows){
   if(r.mst&&(known.has(r.mst)||seen.has(r.mst))){skipped++;show(r.line,'Bỏ qua MST trùng.');continue;}
   if(r.mst)seen.add(r.mst);
   if(r.error){failed++;show(r.line,r.error);continue;}
   queue.push(r);
  }
  if(queue.length){
   if(!vault?.unlocked||!vault?.importLocal||!vault?.get)throw Error('vault_unavailable');
   if(!await vault.unlocked()){
    const secret=$('atMstQuickSecret').value;$('atMstQuickUnlock').hidden=false;
    if(!secret)throw Error('vault_locked');
    try{await vault.unlockCurrentAccount(window.AutoTaxSharedClient,requestedOwner,secret);same()}finally{$('atMstQuickSecret').value='';}
   }
   $('atMstQuickUnlock').hidden=true;
  }
  for(const r of queue){
   same();let created=false,pendingGrant=false;
   try{
    statusEl.textContent='Đang tạo '+(processed+1)+'/'+queue.length+'…';
    const found=await vault.get(r.mst);same();
    if(found!==null){skipped++;show(r.line,'Bỏ qua vì đã có mật khẩu trong kho.');continue;}
    const result=await rpc('addon_add_mst_profile_v33',{p_mst:r.mst});same();
    if(result?.already_linked===true){skipped++;show(r.line,'Bỏ qua MST đã tồn tại.');continue;}
    if(result?.success!==true||result?.already_linked!==false)throw Error('create_unconfirmed');
    created=true;
    // Insert-only cloud vault operation; never overwrite a concurrent credential.
    const inserted=await vault.importLocal(r.mst,r.password,requestedOwner);same();
    if(!inserted||await vault.get(r.mst)!==r.password)throw Error('vault_unconfirmed');same();
    if(r.name){await rpc('addon_set_mst_profile_name',{p_mst:r.mst,p_display_name:r.name});same();}
    await rpc('addon_mark_mst_password_updated',{p_mst:r.mst});same();
    let decision=budget.take(r);
    if(decision==='grant'&&window.AutoTaxRequirePaid?.()===false){budget.refund();decision='over_quota';}
    if(decision==='grant'){
     pendingGrant=true;
     try{
      const grants=await rpc('addon_list_my_mst_assignments');same();
      if(!Array.isArray(grants))throw Error('grant_unconfirmed');
      const allowed=new Set(grants.filter(p=>p.mst_allowed===true).map(p=>p.mst));allowed.add(r.mst);
      await rpc('addon_set_allowed_msts_v115',{p_msts:[...allowed]});same();
     }catch(error){
      // Server is the last guard: package changed mid-import -> stop granting, keep profiles.
      if(!/mst_capacity_reached/.test(String(error?.message||'')))throw error;
      budget.exhaust();decision='over_quota';
     }
     pendingGrant=false;
    }
    added++;
    if(decision==='grant'){granted++;show(r.line,'Đã tạo hồ sơ, đã cấp quyền.');}
    else if(decision==='over_quota'){ungranted++;show(r.line,'Đã tạo hồ sơ, không cấp quyền vì đã dùng hết '+bought+' MST của gói.');}
    else{ungranted++;show(r.line,'Đã tạo hồ sơ, không cấp quyền (để trống hoặc chọn Không kích hoạt).');}
   }catch(error){
    if(pendingGrant)budget.refund();
    if(requestedOwner!==owner()||!dialog.open)throw Error('account_changed');
    if(created){partial++;show(r.line,'Đã tạo hồ sơ nhưng chưa hoàn tất mật khẩu hoặc quyền. Kiểm tra bằng nút Sửa.');}
    else{failed++;show(r.line,'Không tạo được hồ sơ. Kiểm tra quyền và thử lại.');}
   }finally{r.password='';processed++;}
  }
  same();await window.AutoTaxRefreshWebAccount?.({force:true});same();
  statusEl.textContent='Đã tạo '+added+' · Bỏ qua '+skipped+' · Lỗi '+failed+' · Chưa hoàn tất '+partial+' · Đã cấp quyền '+granted+' · Chưa cấp '+ungranted;
 }catch(error){
  const messages={empty_file:'File không có hồ sơ.',vault_locked:'Nhập mật khẩu AutoTax hiện tại, sau đó chọn lại file.',vault_unavailable:'Kho mật khẩu chưa sẵn sàng.',catalog_unavailable:'Không đọc được danh sách MST.',account_changed:'Tài khoản đã thay đổi. Đã dừng nhập.'};
  statusEl.textContent=messages[error.message]||'Không xử lý được file. Kiểm tra file mẫu, kho MST và thử lại.';
  if(requestedOwner===owner())await window.AutoTaxRefreshWebAccount?.({force:true}).catch(()=>{});
 }finally{
  for(const r of rows)r.password='';rows=[];resetQuick();
  working=quickBusy=false;
  for(const id of ['atMstQuickImport','atMstQuickClose','atMstQuickTemplate','atMstQuickFile','atMstQuickSecret'])$(id).disabled=false;
  refresh();
 }
}
function init(){
 mstDialogs=createMstDialogFlow($('atMstList'),[$('atMstEdit'),$('atMstDelete'),$('atMstQuick')].filter(Boolean),owner,renderList);
 if($('atMstQuick')){
  $('atMstQuickOpen').addEventListener('click',()=>void openQuick());
  // Account-wide Cloud usage (all personal MSTs with an active Cloud right).
  $('atCloudUsageOpen')?.addEventListener('click',async()=>{
   const msts=profiles().filter(p=>!borrowed(p)).map(p=>p.mst);
   await window.AutoTaxCloudStatus?.request?.(msts);await window.AutoTaxCloudStatus?.request?.(msts);
   window.AutoTaxCloudXml?.openUsage?.(msts.filter(mst=>window.AutoTaxCloudStatus?.peek?.(mst)?.state==='active'));
  });
  $('atMstQuickClose').addEventListener('click',()=>{if(!quickBusy)$('atMstQuick').close()});
  $('atMstQuickTemplate').addEventListener('click',downloadQuickTemplate);
  $('atMstQuickImport').addEventListener('click',()=>void importQuick());
  $('atMstQuick').addEventListener('cancel',e=>{if(quickBusy)e.preventDefault()});
  $('atMstQuick').addEventListener('close',()=>{resetQuick();quickOwner='';$('atMstQuickReport').replaceChildren()});
 }
 for(const b of document.querySelectorAll('[data-at-close]'))b.addEventListener('click',()=>{const d=$(b.dataset.atClose);if(!working)d.close()});
 $('atSelectedMst').addEventListener('click',manage);$('atManageMst').addEventListener('click',manage);
 $('atEditCurrentMst').addEventListener('click',()=>{const p=profiles().find(p=>p.mst===active());if(p)openEdit(p)});
 $('atDeleteMst').addEventListener('click',()=>openDelete(profiles().find(p=>p.mst===active())));
 // Owner 28/11: browsers autofill the AutoTax login name into this search box. Only text the
 // user actually types/pastes is accepted; autofill (an input event with no typing) is cleared.
 {const f=$('atMstFilter');
  const unlock=()=>f.removeAttribute('readonly');
  const typed=()=>{filterTyped=true};
  f.addEventListener('focus',unlock);f.addEventListener('pointerdown',unlock);
  f.addEventListener('keydown',typed);f.addEventListener('beforeinput',typed);f.addEventListener('paste',typed);
  f.addEventListener('input',()=>{if(!filterTyped&&f.value){f.value='';}page=1;renderList()});}
 $('atMstPrev').addEventListener('click',()=>{page--;renderList()});$('atMstNext').addEventListener('click',()=>{page++;renderList()});
 $('atMstAdd').addEventListener('click',()=>openEdit());$('atMstEditForm').addEventListener('submit',saveEdit);
 $('autotaxTaxCredentialSilo')?.addEventListener('submit',e=>e.preventDefault());
 $('atEditPassword').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!working)$('atMstEditForm').requestSubmit();}});
 resetSecret();
 $('atEditPasswordToggle').addEventListener('click',()=>{const field=$('atEditPassword'),toggle=$('atEditPasswordToggle');const show=toggle.getAttribute('aria-pressed')!=='true';maskSecret(field,show);toggle.textContent=show?'Ẩn':'Hiện';toggle.setAttribute('aria-pressed',String(show));toggle.setAttribute('aria-label',show?'Ẩn mật khẩu':'Hiện mật khẩu')});
 $('atMstEdit').addEventListener('close',()=>{resetSecret();editing=null;editingOwner=''});
 $('atMstEdit').addEventListener('cancel',e=>{if(working)e.preventDefault()});
 $('atMstDelete').addEventListener('close',()=>{deleting=null;deletingOwner=''});
 $('atMstDelete').addEventListener('cancel',e=>{if(working)e.preventDefault()});
 $('atDeleteAgree').addEventListener('click',deleteProfile);
 $('atQueryKind').addEventListener('change',()=>{
  const k=$('atQueryKind').value;
  const checks=[...document.querySelectorAll('input[name="kind"]')];
  for(const check of checks)check.checked=k==='both'||check.value===k;
  for(const check of checks)check.dispatchEvent(new Event('change',{bubbles:true}));
 });
 $('atQueryRange').addEventListener('click',()=>openRange('search'));
 $('atLedgerDateRange')?.addEventListener('click',()=>openRange('display'));
 // "Chọn" opens saved invoices (device/Cloud) for the period at once; "Tra cứu" is the live Tax search.
 $('atRangeApply').addEventListener('click',()=>setRange($('atRangeFrom').value,$('atRangeTo').value,false));
 // Owner 28/11: clicking anywhere in a date box opens the calendar (no typing needed).
 for(const id of ['atRangeFrom','atRangeTo']){
  const input=$(id);if(!input)continue;
  input.addEventListener('click',()=>{try{input.showPicker?.()}catch{}});
 }
 document.addEventListener('autotax-query-profiles',refresh);
 document.addEventListener('autotax-cloud-status',()=>{if($('atMstList').open)renderList()});
 document.addEventListener('autotax-tier-change',refresh);
 window.addEventListener('resize',()=>{measureMstMarquee();measureCloudListNames()},{passive:true});
 if(window.ResizeObserver){const observer=new ResizeObserver(measureMstMarquee);observer.observe($('atSelectedMstClip'));observer.observe($('atSelectedMstText'));}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopMstScroll();else measureMstMarquee()});
 window.addEventListener('pageshow',measureMstMarquee);
 document.fonts?.ready?.then(()=>{measureMstMarquee();measureCloudListNames()});
 refresh();
}
function openMst(mst=''){
 const number=normalize(mst);
 if(!owner()){
  const retry=()=>{if(!owner())return;document.removeEventListener('autotax-query-profiles',retry);openMst(number)};
  document.addEventListener('autotax-query-profiles',retry);
  return;
 }
 manage();
 if(!number||!$('atMstList').open)return;
 $('atMstFilter').value=number;
 renderList();
 const profile=profiles().find(p=>p.mst===number);
 if(profile&&!borrowed(profile))openEdit(profile);
}
window.AutoTaxQueryControls={refresh,openMst};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
