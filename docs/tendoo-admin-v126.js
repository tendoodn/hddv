/* AutoTax TENDOO365 Admin Candidate: pricing + per-account MST controls.
 * Supabase RPC remains authoritative. No browser/client-side grant flags.
 */
(()=>{'use strict';
if(window.AutoTaxTendooAdmin)return;
const c=()=>window.AutoTaxSharedClient;
const $=id=>document.getElementById(id);
let selected=null,loading=false;
const set=(id,s)=>{if($(id))$(id).textContent=String(s||'')};
const validMst=s=>/^(?:\d{10}|\d{12}|\d{13})$/.test(String(s||''));
function createDialog(){
 if($('autotaxAdminTendooDlg'))return;
 const d=document.createElement('dialog');d.id='autotaxAdminTendooDlg';
 d.style.cssText='border:1px solid #fecdd3;border-radius:14px;background:white;max-width:min(95vw,440px);width:100%;padding:22px;color:#251519';
 d.innerHTML='<h2>Quyền đồng bộ Tendoo</h2>'+
  '<p id="autotaxAdminTendooWho"></p>'+
  '<fieldset style="display:flex;gap:20px;flex-wrap:wrap">'+
  '<legend>Trạng thái quyền</legend>'+
  '<label><input type="radio" name="autotaxAdminTendooOn" value="0" checked> Đóng</label>'+
  '<label><input type="radio" name="autotaxAdminTendooOn" value="1"> Mở</label>'+
  '</fieldset>'+
  '<label style="display:block;margin:12px 0">Ngày hết hạn<input id="autotaxAdminTendooUntil" type="date"></label>'+
  '<p id="autotaxAdminTendooStatus" role="status"></p>'+
  '<div style="display:flex;justify-content:end;gap:10px">'+
  '<button type="button" id="autotaxAdminTendooClose" class="secondary">Đóng</button>'+
  '<button type="button" id="autotaxAdminTendooSave">Lưu</button></div>';
 d.querySelector('#autotaxAdminTendooClose').addEventListener('click',()=>d.close());
 d.querySelector('#autotaxAdminTendooSave').addEventListener('click',()=>void save());
 d.querySelectorAll('input[name=autotaxAdminTendooOn]').forEach(x=>
  x.addEventListener('change',()=>{
   $('autotaxAdminTendooUntil').disabled=
    d.querySelector('input[name=autotaxAdminTendooOn]:checked')?.value!=='1';
  }));
 document.body.append(d);
}
function getExpiry(){const v=$('autotaxAdminTendooUntil').value;
 return v&&/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+'T23:59:59').toISOString():null}
async function open(row){
 if(!row?.user_id||!validMst(row.mst))return;
 createDialog();selected={user_id:String(row.user_id),mst:String(row.mst)};
 set('autotaxAdminTendooWho','Tài khoản: '+String(row.email||'')+' · MST: '+selected.mst);
 $('autotaxAdminTendooSave').disabled=true;
 set('autotaxAdminTendooStatus','Đang xác minh trạng thái từ Supabase…');
 $('autotaxAdminTendooDlg').showModal();
 try{
  const {data,error}=await c().rpc('autotax_admin_tendoo_mst_state_v126',{
   p_user_id:selected.user_id,p_mst:selected.mst});
  if(error||!data)throw Error(error?.message||'RPC chưa hoạt động');
  const radio=$('autotaxAdminTendooDlg').querySelector(
   'input[name=autotaxAdminTendooOn][value="'+(data.enabled?'1':'0')+'"]');
  radio.checked=true;
  $('autotaxAdminTendooUntil').disabled=!data.enabled;
  $('autotaxAdminTendooUntil').value=data.expires_at?
   new Date(data.expires_at).toLocaleDateString('en-CA',{
     year:'numeric',month:'2-digit',day:'2-digit'}):'';
  set('autotaxAdminTendooStatus',data.enabled?
   'Đang mở · nguồn '+data.source:'Mặc định Đóng (chưa mua/chưa được cấp quyền).');
  $('autotaxAdminTendooSave').disabled=false;
 }catch{set('autotaxAdminTendooStatus','Chưa đọc được quyền Tendoo. Cần triển khai SQL 074 trước khi lưu.')}
}
async function save(){
 if(!selected||loading)return;
 const enable=$('autotaxAdminTendooDlg').querySelector(
  'input[name=autotaxAdminTendooOn]:checked')?.value==='1';
 const ends=enable?getExpiry():null;
 if(enable&&(!ends||Date.parse(ends)<=Date.now())){
  set('autotaxAdminTendooStatus','Chọn ngày hết hạn lớn hơn thời điểm hiện tại.');return;
 }
 loading=true;$('autotaxAdminTendooSave').disabled=true;
 set('autotaxAdminTendooStatus','Đang lưu quyền theo MST…');
 try{
  const {data,error}=await c().rpc('autotax_admin_set_tendoo_mst_v126',{
   p_user_id:selected.user_id,p_mst:selected.mst,
   p_enabled:enable,p_expires_at:ends});
  if(error||data?.success!==true)throw Error(error?.message||'Máy chủ chưa ghi nhận');
  set('autotaxAdminTendooStatus',enable?
   'Đã Mở Tendoo cho MST '+selected.mst+' đến '+$('autotaxAdminTendooUntil').value:
   'Đã Đóng Tendoo cho MST '+selected.mst);
  if(typeof window.loadMstAssignments==='function')void window.loadMstAssignments();
 }catch(e){set('autotaxAdminTendooStatus','Không lưu được: '+String(e?.message||'RPC chưa sẵn sàng').slice(0,140))}
 finally{loading=false;$('autotaxAdminTendooSave').disabled=false}
}
function mountPackage(){
 const panel=$('packageCatalog');if(!panel||$('autotaxAdminTendooPlan'))return;
 const section=document.createElement('section');
 section.id='autotaxAdminTendooPlan';
 section.style.cssText='margin:14px 0;padding:14px;border:1px solid #fecdd3;border-radius:10px';
 section.innerHTML='<h3>Gói TENDOO365 · đồng bộ nhập kho theo MST</h3>'+
  '<div class="row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">'+
  '<label>Giá bán (VND)<input id="autotaxAdminTendooPrice" type="number" min="1000" max="100000000" step="1000" value="99000"></label>'+
  '<label>Hạn gói<input type="text" value="365 ngày / 1 MST" disabled></label>'+
  '<button id="autotaxAdminTendooPriceSave" type="button">Lưu giá</button>'+
  '<button id="autotaxAdminTendooRefreshPrice" type="button" class="secondary">Làm mới</button></div>'+
  '<p id="autotaxAdminTendooPlanStatus" role="status">Đang đọc giá trên Supabase…</p>';
 panel.append(section);
 $('autotaxAdminTendooRefreshPrice').addEventListener('click',()=>void refreshPrice());
 $('autotaxAdminTendooPriceSave').addEventListener('click',()=>void savePrice());
 void refreshPrice();
}
async function refreshPrice(){
 try{
  const {data,error}=await c().rpc('autotax_tendoo_catalog_v126');
  if(error||!data)throw Error(error?.message||'RPC chưa hoạt động');
  $('autotaxAdminTendooPrice').value=Number(data.price_vnd)||99000;
  set('autotaxAdminTendooPlanStatus',data.active?
   'Trạng thái gói: Đang mở bán. Giá chỉ áp dụng đơn mua mới.':
   'Trạng thái gói: Chưa mở bán. Giá chỉ áp dụng cho đơn mua mới.');
 }catch{
  set('autotaxAdminTendooPlanStatus',
   'Chưa đọc được giá TENDOO365. Chưa triển khai SQL Candidate.');
 }
}
async function savePrice(){
 const price=Number($('autotaxAdminTendooPrice').value);
 if(!Number.isSafeInteger(price)||price<1000||price>100000000){
  set('autotaxAdminTendooPlanStatus','Giá phải từ 1.000đ đến 100.000.000đ.');return;
 }
 const btn=$('autotaxAdminTendooPriceSave');btn.disabled=true;
 try{
  const {data,error}=await c().rpc('autotax_admin_set_tendoo_price_v126',{p_price_vnd:price});
  if(error||data?.success!==true)throw Error(error?.message||'Lỗi ghi giá');
  set('autotaxAdminTendooPlanStatus','Đã lưu giá '+price.toLocaleString('vi-VN')+
   'đ. Đơn đã thanh toán giữ nguyên giá và quyền đã cấp.');
 }catch(e){set('autotaxAdminTendooPlanStatus','Không lưu được: '+String(e.message||e).slice(0,120))}
 finally{btn.disabled=false}
}
window.AutoTaxTendooAdmin=Object.freeze({open,refreshPrice});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountPackage,{once:true});
else mountPackage();
})();
