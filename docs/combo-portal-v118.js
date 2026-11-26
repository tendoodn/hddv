/* AutoTax V1.1.18: display both entitlements for combo products on the existing portal. */
(()=>{
'use strict';
const lists=['packageList','additionalPackageList'].map(id=>document.getElementById(id)).filter(Boolean);
if(!lists.length||!window.supabase)return;
const db=window.AutoTaxSharedClient||window.supabase.createClient('https://lggtdlxztweyyzdcjkbg.supabase.co','sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn');
let pending=false,lastAt=0,cache=null;
async function getCatalog(){
 if(cache&&Date.now()-lastAt<60000)return cache;
 const [r,c]=await Promise.all([
  db.rpc('addon_list_packages'),
  db.from('autotax_combo_catalog_v118').select('package_code,invoice_quantity,invoice_validity_days')
 ]);
 if(r.error)throw r.error;if(c.error)throw c.error;
 const packages=new Map((Array.isArray(r.data)?r.data:[]).map(x=>[x.code,x]));
 const combos=new Map((c.data||[]).map(x=>[x.package_code,x]));
 cache={packages,combos};lastAt=Date.now();return cache;
}
async function decorate(){
 if(pending||!lists.some(list=>list.querySelector(':scope > [data-package-code]')))return;
 pending=true;
 try{
  const {packages,combos}=await getCatalog();
  for(const card of lists.flatMap(list=>[...list.querySelectorAll(':scope > [data-package-code]')])){
   const code=card.dataset.packageCode,item=packages.get(code),combo=combos.get(code);
   if(!item||!combo)continue;
   const p=card.querySelector('p');if(!p)continue;
   const msg=item.quantity+' MST · '+item.validity_days+' ngày, kèm '+
    Number(combo.invoice_quantity).toLocaleString('vi-VN')+' lượt hóa đơn'+
    (combo.invoice_validity_days?' · hạn số tờ '+combo.invoice_validity_days+' ngày':' · cùng hạn MST')+
    '. Hai quyền được cấp cùng lúc; có thể chuyển chế độ sử dụng khi cần.';
   if(p.textContent!==msg)p.textContent=msg;
   card.dataset.autotaxCombo=item.code;
  }
 }catch(e){console.warn('AutoTax: chưa hiển thị được quyền lợi combo',e)}
 finally{pending=false}
}
async function decorateTeamBalance(){
 try{
  const {data:{session}}=await db.auth.getSession();
  if(!session?.user)return;
  const {data,error}=await db.rpc('autotax_my_entitlements_v118');
  if(error)throw error;
  const remaining=Number(data?.team_invoice_remaining||0);
  let hint=document.getElementById('autotaxTeamInvoiceBalanceHint');
  if(!hint){hint=document.createElement('small');hint.id='autotaxTeamInvoiceBalanceHint';hint.className='muted';document.getElementById('invoiceBalance')?.after(hint)}
  hint.hidden=remaining<=0;
  const teamMstCount=Number(data?.team_mst_count||0);
  let mstHint=document.getElementById('autotaxTeamMstBalanceHint');
  if(!mstHint){mstHint=document.createElement('small');mstHint.id='autotaxTeamMstBalanceHint';mstHint.className='muted';document.getElementById('mstExpiry')?.after(mstHint)}
  mstHint.hidden=teamMstCount<=0;
  if(teamMstCount>0)mstHint.textContent='Nhóm cấp quyền xem '+teamMstCount.toLocaleString('vi-VN')+' MST: '+(data.team_mst_allowed_msts||[]).join(', ')+'. Không sử dụng suất MST cá nhân.';
  if(remaining>0){
   hint.textContent='Nhóm dùng chung còn '+remaining.toLocaleString('vi-VN')+' lượt (ưu tiên trừ trước gói cá nhân).';
   const title=document.getElementById('licenseTitle');
   if(title&&title.textContent==='Chưa có gói hiệu lực')title.textContent='Đang có quyền sử dụng qua nhóm';
  }
 }catch(e){console.warn('AutoTax: chưa đồng bộ được lượt nhóm',e)}
}
const observer=new MutationObserver(()=>{void decorate()});
for(const list of lists)observer.observe(list,{childList:true});
void decorate();void decorateTeamBalance();
window.addEventListener('focus',()=>{cache=null;void decorate();void decorateTeamBalance()});
})();
