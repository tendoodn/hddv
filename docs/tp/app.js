import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4?bundle';
import {initialize as initializeEngine,expiry as calculateExpiry,debt as calculateDebt,daysBetween} from '/tp/engine.js';
import {customerGroups,customerMatches,customerIds} from '/tp/customers.js?v=1';
import {createDocumentManager} from '/tp/documents.js?v=mobile36';
import {createSignatureStore} from '/tp/signature.js?v=scan15';
import {createSettings} from '/tp/settings.js?v=mobile36';
import {createMySign} from '/tp/mysign.js?v=mobile36';
import {bindPasswords,temporaryPasswordRequest} from '/tp/passwords.js';
const $=id=>document.getElementById(id);
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const numberFormat=new Intl.NumberFormat('vi-VN');const V=n=>numberFormat.format(Number(n)||0);
const D=s=>s?new Date(String(s).slice(0,10)+'T12:00:00Z').toLocaleDateString('vi-VN',{timeZone:'UTC'}):'—';
const services={tendoo:'Tendoo',sinvoice:'Sinvoice',cks:'CKS'};
const pages={overview:['Tổng quan','Tổng quan'],tax:['Hồ sơ theo MST','Theo MST'],debts:['Công nợ','Công nợ'],handover:['Bàn giao công nợ','Bàn giao công nợ'],mysign:['MySign trường học','MySign trường học'],expiry:['Thời hạn gói','Thời hạn'],team:['Nhóm & thành viên','Thành viên'],pdfnhanh:['PDF nhanh','PDF nhanh'],settings:['Cấu hình chữ ký','Cấu hình chữ ký']};
const state={db:null,user:null,member:null,group:null,records:[],members:[],invites:[],handover:null,handoverHistory:[],handoverAvailable:[],collectionsReady:false,admin:false,canCreateGroup:false,view:'overview',filters:{search:'',product:'all',status:'all',mst:'all',before:'',debtSearch:'',debtCustomer:''},authMode:'login',pages:{tax:1,debt:1,expiry:1}};
let confirmAction=null,noticeTimer=null,passwords,reloadGeneration=0,authCheckTimer=null,authRetryTimer=null;
let lookupGeneration=0,lookupRows=[],reuseCustomer=null,customerBusy=false,recordSaving=false;
const validMst=v=>/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(v);
const validCccd=v=>/^[0-9]{12}$/.test(v);
const cf=window.TP_CONFIG||{};
let bootBusy=false;
function bootStatus(message,retry=false){const b=$('tpBoot');b.hidden=!retry;$('tpBootText').textContent=message;$('tpBootRetry').hidden=!retry}
function finishBoot(){const b=$('tpBoot');b.hidden=true;b.dataset.pending='false'}
function bounded(p,ms=25000){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Kết nối quá thời gian. Vui lòng thử lại.')),ms)})]).finally(()=>clearTimeout(timer))}
async function timedFetch(input,init={}){const c=new AbortController(),signal=init.signal,abort=()=>c.abort(signal?.reason);if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>c.abort(),30000);try{return await fetch(input,{...init,signal:c.signal})}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}}
const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(cf.url||'') && typeof cf.publishableKey==='string'&&cf.publishableKey.length>15;
if(configured){state.db=createClient(cf.url,cf.publishableKey,{global:{fetch:timedFetch},auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}})}
else{$('authHint').textContent='Trang TP chưa được kết nối với dự án Supabase riêng. Cần cấu hình /tp/config.js trước khi sử dụng.';$('authSubmit').disabled=true}
function toast(msg,error=false){const el=$('notice');el.textContent=msg;el.className='notice'+(error?' error':'');el.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>el.hidden=true,5200)}
function fail(err){console.error('[TP] Yêu cầu không thành công',err?.code||err?.message||'');toast(err?.message||'Thao tác không thành công. Vui lòng thử lại.',true)}
function isLeader(){return state.member?.role==='leader'}
function isAdmin(){return state.admin===true}
function todayVN(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function expiryOf(r){if(!r.connected_at||!r.duration_years||r.status!=='connected')return null;return calculateExpiry(r.connected_at,r.duration_years)}
function daysUntil(s){return s?daysBetween(todayVN(),s):null}
function money(n){return (typeof n==='string'&&/^\d+$/.test(n)?numberFormat.format(BigInt(n)):V(n))+' đ'}
function debt(r){return calculateDebt(r.amount,r.paid_amount||0)}
function packageName(r){return r.product==='sinvoice'?V(r.invoice_quantity)+' tờ':String(r.duration_years||'—')+' năm'}
function pill(r){return r.status==='connected'?'<span class="pill done">Đã đấu nối</span>':'<span class="pill wait">Chờ đấu nối</span>'}
function service(r){return '<span class="service '+E(r.product)+'">'+E(services[r.product]||r.product)+'</span>'}
async function request(fn){try{const result=await fn();if(result?.error)throw result.error;return result}catch(error){fail(error);return null}}
function showAuth(){finishBoot();bootBusy=false;clearTimeout(authRetryTimer);if(sidebarMedia.matches)setSidebarExpanded(false,{remember:false});reloadGeneration++;$('appPage').classList.remove('is-auth-pending');$('appPage').inert=false;if($('recordDialog').open)$('recordDialog').close();resetCustomerLookup();profile.reset();mySign.close();state.user=null;state.member=null;state.group=null;state.admin=false;state.canCreateGroup=false;state.records=[];state.members=[];state.invites=[];state.handover=null;state.handoverHistory=[];state.handoverAvailable=[];if($('moneyDialog').open)$('moneyDialog').close();$('pageHead').replaceChildren();$('pageBody').replaceChildren();for(const id of ['userEmail','mobileUserEmail','roleTag'])$(id).textContent='';$('authPage').hidden=false;$('appPage').hidden=true}
function showApp(){finishBoot();clearTimeout(authRetryTimer);$('appPage').classList.remove('is-auth-pending');$('appPage').inert=false;$('authPage').hidden=true;$('appPage').hidden=false;$('userEmail').textContent=state.user?.email||'';$('mobileUserEmail').textContent=state.user?.email||'';$('roleTag').textContent=isAdmin()?'Admin':isLeader()?'Trưởng nhóm':state.member?'Cộng tác viên':'Chưa có nhóm'}
function showPendingShell(){
 if(state.user||!$('authPage').hidden)return;
 const app=$('appPage');app.hidden=false;app.classList.add('is-auth-pending');app.inert=true;
 // Empty layout only: never restore unverified account details or customer data.
}
function bootError(){
 if(state.user)return;
 showPendingShell();
 clearTimeout(authRetryTimer);bootStatus('Không tải được dữ liệu. Kiểm tra mạng và thử lại.',true);
}
async function reload(){
 if(!state.db){showAuth();return}
 if(!state.user&&bootBusy)return;
 bootBusy=true;clearTimeout(authCheckTimer);if(!state.user){$('tpBoot').dataset.pending='true';$('tpBoot').hidden=true;}
 const generation=++reloadGeneration,active=()=>generation===reloadGeneration;
 clearTimeout(authRetryTimer);showPendingShell();
 try{
  // getSession waits for Supabase's persisted-session initialization/refresh.
  const session=await bounded(state.db.auth.getSession());if(!active())return;
  if(session.error){if(session.error.name==='AuthSessionMissingError'){showAuth();return}throw session.error}
  if(!session.data?.session){showAuth();return}
  const userRes=await bounded(state.db.auth.getUser());if(!active())return;
  if(userRes.error){
   if(userRes.error.name==='AuthSessionMissingError'||['session_not_found','refresh_token_not_found','refresh_token_already_used','user_not_found'].includes(userRes.error.code)){showAuth();return}
   throw userRes.error;
  }
  const user=userRes.data?.user;if(!user){showAuth();return}
  if(user.app_metadata?.tp_password_reset_required===true){showAuth();passwords.requireNewPassword(user);return}
  if(state.user&&state.user.id!==user.id){showAuth();return void reload()}
  const [adminRes,memberRes]=await Promise.all([state.db.rpc('tp_admin_status'),state.db.from('tp_members').select('*').eq('user_id',user.id).maybeSingle()]);if(!active())return;if(adminRes.error)throw adminRes.error;if(memberRes.error)throw memberRes.error;
  const admin=adminRes.data?.admin===true,canCreateGroup=adminRes.data?.can_create_group===true;
  const member=memberRes.data;let group=null,records=[],members=[],invites=[],collectionsReady=false;
  if(member){
   const groupId=member.group_id;
   const [groupRes,...results]=await Promise.all([
    state.db.from('tp_groups').select('*').eq('id',groupId).single(),
    state.db.from('tp_records').select('*').eq('group_id',groupId).order('created_at',{ascending:false}).limit(2000),
    state.db.from('tp_members').select('user_id,email,role,created_at').eq('group_id',groupId).order('created_at'),
    member.role==='leader'?state.db.from('tp_invites').select('*').eq('group_id',groupId).order('created_at',{ascending:false}):Promise.resolve({data:[]}),
    state.db.from('tp_records').select('collector_id,handed_amount').limit(0)
   ]);if(!active())return;if(groupRes.error)throw groupRes.error;group=groupRes.data;
   for(const result of results.slice(0,3))if(result.error)throw result.error;
   [records,members,invites]=results.slice(0,3).map(r=>r.data||[]);collectionsReady=!results[3].error;
  }else{
   const result=await state.db.from('tp_invites').select('*').eq('email',String(user.email||'').toLowerCase()).eq('status','pending');if(!active())return;if(result.error)throw result.error;invites=result.data||[];
  }
  if(!active())return;
  const first=state.user?.id!==user.id;
  Object.assign(state,{user,member,group,records,members,invites,collectionsReady,admin,canCreateGroup,handover:null,handoverHistory:[],handoverAvailable:[]});
  if(!member)state.view='team';
  else if(first){try{const saved=sessionStorage.getItem('tp-office-view:'+user.id);if(saved&&pages[saved])state.view=saved}catch{}}
  showApp();render();
 }catch(error){if(active()){fail(error);bootError()}}
 finally{if(active())bootBusy=false}
}
function reconcileAuthEvent(event,session){
 // Supabase emits SIGNED_IN on tab focus, not just actual login. Never redraw for the same user.
 if(event!=='SIGNED_OUT'&&event!=='SIGNED_IN')return;
 if(event==='SIGNED_OUT'){clearTimeout(authCheckTimer);showAuth();return}
 if(event==='SIGNED_IN'&&(session?.user?.id===state.user?.id||bootBusy))return;
 clearTimeout(authCheckTimer);
 authCheckTimer=setTimeout(()=>{void reload()},0);
}
function head(title,sub,actions=''){$('pageHead').innerHTML='<div><span class="eyebrow">KHÔNG GIAN TP / '+E(state.group?.name||'THIẾT LẬP')+'</span><h1>'+E(title)+'</h1><p>'+E(sub)+'</p></div><div class="page-actions">'+actions+'</div>'}
const newButton=()=>'<button class="btn primary" data-action="new">+ Thêm hồ sơ</button>';
function totalStats(){
 const rec=state.records, connected=rec.filter(r=>r.status==='connected');
 return '<section class="stats">'+[
 ['Tổng hồ sơ',V(customerGroups(rec).length),'Khách hàng thuộc quyền xem'],
 ['Đã đấu nối',V(connected.length),'Hồ sơ đã xác nhận'],
 ['Giá trị đăng ký',money(rec.reduce((a,r)=>a+Number(r.amount),0)),'Bao gồm hồ sơ đang chờ'],
 ['Công nợ còn lại',money(rec.reduce((a,r)=>a+debt(r),0)),'Số tiền chưa thu đủ']
 ].map(([a,b,c])=>'<article class="stat"><div class="stat-label">'+a+'</div><div class="stat-value">'+b+'</div><div class="stat-note">'+c+'</div></article>').join('')+'</section>'
}
function canCollect(r){return state.collectionsReady&&debt(r)>0&&(isLeader()||(r.collector_id===state.user?.id&&r.created_by===state.user?.id))}
function isEditable(r){return isLeader()||(r.created_by===state.user.id&&r.status==='pending')}
function row(r){
 const id=E(r.id);
 const view=(kind,label,short)=>'<button class="link-btn" data-action="view-file" data-kind="'+kind+'" data-id="'+id+'" aria-label="Xem '+label+'">'+short+'</button>';
 const papers='<td class="document-cell record-cccd" data-label="CCCD"><div class="record-stack">'+view('cccd_front','CCCD mặt trước','CCCD MT')+view('cccd_back','CCCD mặt sau','CCCD MS')+'</div></td><td class="document-cell" data-label="GPKD">'+view('gpkd','GPKD','Xem<br>GPKD')+'</td>';
 const pdf='<td class="document-cell record-pdf" data-label="PDF"><div class="record-stack"><button type="button" class="link-btn" data-action="comparison" data-kind="cccd" data-id="'+id+'">PDF CCCD</button><button type="button" class="link-btn" data-action="comparison" data-kind="gpkd" data-id="'+id+'">PDF GPKD</button></div></td>';
 const connect=isLeader()&&r.status==='pending'?'<button class="link-btn" data-action="connect" data-id="'+id+'">Đã đấu nối</button>':'';
 const status='<td class="record-status" data-label="Trạng thái"><div class="record-stack">'+pill(r)+(r.connected_at?'<span class="muted-cell">'+D(r.connected_at)+'</span>':'')+connect+'</div></td>';
 const action='<div class="action-bar">'+(canCollect(r)?taxAction('payment',r.id,'Thanh toán'):'')+(isEditable(r)?'<button class="link-btn" data-action="edit" data-id="'+id+'">Sửa</button><button class="link-btn red" data-action="delete" data-id="'+id+'">Xóa</button>':'')+'</div>';
 return '<tr><td data-label="Dịch vụ">'+service(r)+'</td><td data-label="MST"><strong>'+E(r.mst||'Chưa có')+'</strong></td><td class="record-buyer" data-label="Người mua"><strong>'+E(r.buyer_name)+'</strong><br><span class="muted-cell">'+E(r.phone)+' · CCCD ••••'+E(r.cccd?String(r.cccd).slice(-4):'—')+'</span></td><td data-label="Gói">'+E(packageName(r))+'</td><td data-label="Giá trị" class="money">'+money(r.amount)+'</td><td data-label="Công nợ" class="money '+(debt(r)?'positive':'')+'">'+money(debt(r))+'</td>'+status+papers+pdf+'<td class="record-actions" data-label="Thao tác">'+action+'</td></tr>'
}
const table=(items)=>'<div class="table-scroll record-scroll"><table class="data-table record-table"><thead><tr><th scope="col">Dịch vụ</th><th scope="col">MST</th><th scope="col">Người mua</th><th scope="col">Gói</th><th scope="col">Giá trị</th><th scope="col">Công nợ</th><th scope="col">Trạng thái</th><th scope="col">CCCD</th><th scope="col">GPKD</th><th scope="col">Tải PDF</th><th scope="col">Thao tác</th></tr></thead><tbody>'+items.map(row).join('')+'</tbody></table></div>'+(items.length?'':'<div class="empty"><b>Chưa có hồ sơ phù hợp</b>Hãy tạo hồ sơ đầu tiên hoặc thay đổi bộ lọc.</div>');
function overview(){
 head('Tổng quan hoạt động','Theo dõi hồ sơ và các số liệu mới nhất.',newButton());
 const recent=state.records.filter(r=>r.product).slice(0,6),soon=state.records.map(r=>({...r,expiry:expiryOf(r)})).filter(r=>r.expiry&&daysUntil(r.expiry)<=30).sort((a,b)=>a.expiry.localeCompare(b.expiry)).slice(0,5);
 $('pageBody').innerHTML=totalStats()+'<div class="panels-grid"><div class="panel"><div class="panel-head"><div><h3>Hồ sơ gần đây</h3><p>Tổng hợp các hồ sơ mới nhất</p></div><button class="link-btn" data-view="tax">Xem tất cả</button></div>'+ (recent.length?recent.map(r=>'<div class="summary-line"><span>'+service(r)+' &nbsp;'+E(r.buyer_name)+'</span><strong>'+money(r.amount)+'</strong></div>').join(''):'<div class="empty">Chưa có hồ sơ</div>')+'</div><div class="panel"><div class="panel-head"><div><h3>Gói cần chú ý</h3><p>Sắp hết hạn hoặc quá hạn</p></div><button class="link-btn" data-view="expiry">Chi tiết</button></div>'+(soon.length?soon.map(r=>'<div class="summary-line"><span>'+E(r.buyer_name)+' · '+E(services[r.product])+'</span><strong>'+D(r.expiry)+'</strong></div>').join(''):'<div class="empty">Chưa có gói gần hết hạn</div>')+'</div></div><div class="panel"><div class="panel-head"><h3>Hồ sơ vừa cập nhật</h3></div>'+table(recent)+'</div>';
}
function filtered(){
 const s=state.filters.search.trim().toLocaleLowerCase('vi-VN');
 return state.records.filter(r=>(!s||[r.buyer_name,r.phone,r.cccd,r.mst].some(v=>String(v||'').toLocaleLowerCase('vi-VN').includes(s)))&&(state.filters.product==='all'||r.product===state.filters.product)&&(state.filters.status==='all'||(r.product&&r.status===state.filters.status))&&(state.filters.mst==='all'||r.mst===state.filters.mst)&&(!state.filters.before||new Date(r.created_at).getTime()<Date.parse(state.filters.before+'T00:00:00+07:00')))
}
const PAGE_SIZE=10;
function pageSlice(items,page){
 const count=items.length,pages=Math.max(1,Math.ceil(count/PAGE_SIZE)),current=Math.max(1,Math.min(pages,Number.isInteger(page)?page:1)),start=(current-1)*PAGE_SIZE;
 return {items:items.slice(start,start+PAGE_SIZE),count,pages,current,start};
}
function paginate(items,key){
 const p=pageSlice(items,state.pages[key]);state.pages[key]=p.current;return p;
}
function pageControls(p,key){
 if(!p.count)return '';
 return '<nav class="record-pager" aria-label="Phân trang"><span>'+V(p.start+1)+'–'+V(p.start+p.items.length)+' / '+V(p.count)+'</span><div><button type="button" class="btn sm ghost" data-page-key="'+key+'" data-page="'+(p.current-1)+'"'+(p.current===1?' disabled':'')+'>Trước</button><b aria-live="polite">Trang '+V(p.current)+' / '+V(p.pages)+'</b><button type="button" class="btn sm ghost" data-page-key="'+key+'" data-page="'+(p.current+1)+'"'+(p.current===p.pages?' disabled':'')+'>Sau</button></div></nav>';
}
function taxAction(action,id,label,kind='',extra=''){
 return '<button type="button" class="link-btn'+(extra?' '+extra:'')+'" data-action="'+E(action)+'" data-id="'+E(id)+'"'+(kind?' data-kind="'+E(kind)+'"':'')+'>'+E(label)+'</button>';
}
function customerHeaderMarkup(g){
 const {root,mst,cccd}=g, id=root.id;
 const edit=isEditable(root)?taxAction('edit-customer',id,'Sửa'):'';
 // A whole-customer delete requires a leader and a separate count-confirmation.
 const remove=isLeader()?taxAction('delete-customer',id,'Xóa hồ sơ','','red'):'';
 return '<div class="tax-customer-header"><div class="tax-customer-identity"><span class="tax-customer-key">CCCD: '+E(cccd||'—')+'</span></div>'+
 '<div class="tax-customer-links tax-document-links">'+taxAction('customer-file',id,'Xem GPKD','gpkd')+taxAction('customer-file',id,'CCCD MT','cccd_front')+taxAction('customer-file',id,'CCCD MS','cccd_back')+'</div>'+
 '<div class="tax-customer-links tax-pdf-links">'+taxAction('customer-pdf',id,'PDF CCCD','cccd')+taxAction('customer-pdf',id,'PDF GPKD','gpkd')+'</div><div class="tax-customer-links tax-edit-links">'+edit+remove+'</div></div>';
}
function contractMarkup(r){
 const owed=debt(r),connected=r.status==='connected',editable=isEditable(r);
 const status=connected?'<span class="pill done">'+E(D(r.connected_at))+'</span>':(isLeader()?taxAction('connect',r.id,'Chưa đấu nối','','tax-connect'):'<span class="pill wait">Chưa đấu nối</span>');
 return '<div class="tax-contract-row"><div class="tax-contract-service">'+service(r)+'</div><strong>'+E(packageName(r))+'</strong><div>'+status+'</div><span class="money">'+money(r.amount)+'</span><span class="money '+(owed?'positive':'')+'">'+(owed?'Nợ: '+money(owed):'<span class="pill done">Đã thanh toán</span>')+'</span><div class="tax-contract-actions">'+(canCollect(r)?taxAction('payment',r.id,'Thanh toán'):'')+(editable?taxAction('edit',r.id,'Sửa')+(Number(r.paid_amount)>0?'':taxAction('delete',r.id,'Xóa','','red')):'')+'</div></div>';
}
function taxGroupsMarkup(){
 const groups=new Map(),all=customerGroups(state.records),matched=new Set(filtered().map(r=>r.id));
 for(const g of all){
  const matches=g.items.filter(r=>matched.has(r.id));if(!matches.length)continue;
  const items=matches.some(r=>r.product)?matches.filter(r=>r.product):matches;
  const mst=g.root.mst||g.items.find(r=>r.mst)?.mst||null,cccd=g.root.cccd||g.items.find(r=>r.cccd)?.cccd||null;
  groups.set(g.root.id,{mst,cccd,items,root:g.root});
 }
 if(!groups.size){state.pages.tax=1;return '<div class="empty">Chưa có hồ sơ phù hợp.</div>'}
 const ordered=[...groups.values()].sort((a,b)=>String(a.mst||a.cccd||'').localeCompare(String(b.mst||b.cccd||''),'vi')||a.root.id.localeCompare(b.root.id));
 const p=paginate(ordered.flatMap(g=>g.items.map(r=>({key:g.root.id,r}))),'tax'),visible=new Map();
 for(const {key,r} of p.items){if(!visible.has(key))visible.set(key,[]);visible.get(key).push(r)}
 return [...visible.entries()].map(([key,shown])=>{
  const {mst,cccd,items,root}=groups.get(key);
  const total=items.reduce((n,r)=>n+Number(r.amount),0),owed=items.reduce((n,r)=>n+debt(r),0);
  return '<details class="tax-block"><summary><div><span class="eyebrow">'+(mst?'MÃ SỐ THUẾ':'CCCD')+'</span><strong>'+E(mst||cccd||'Chưa có mã')+'</strong><span>'+E(root.buyer_name)+'</span></div><div class="tax-summary"><span>'+V(items.filter(r=>r.product).length)+' gói</span><span>'+money(total)+'</span><span class="'+(owed?'money positive':'money')+'">Nợ: '+money(owed)+'</span></div></summary><div class="tax-body">'+customerHeaderMarkup({root,mst,cccd})+'<div class="tax-contract-list">'+(shown.filter(r=>r.product).map(contractMarkup).join('')||'<p class="small-note">Chưa có hợp đồng.</p>')+'</div>'+'<button type="button" class="btn primary sm" data-action="new-for-customer" data-id="'+E(root.id)+'">+ Thêm gói</button></div></details>';
 }).join('')+pageControls(p,'tax');
}
function refreshTaxPage(reset=false){
 if(reset)state.pages.tax=1;
 $('taxGroups').innerHTML=taxGroupsMarkup();$('taxCount').textContent=V(filtered().length)+' hồ sơ';
}
function taxMode(){
 head('Quản lý hồ sơ theo MST','Gom Tendoo, Sinvoice và CKS theo từng khách hàng.',newButton());
 $('pageBody').innerHTML='<div class="panel"><div class="panel-head"><div><h3>Danh mục hồ sơ</h3><p>CTV chỉ sửa hoặc xóa hồ sơ khi trưởng nhóm chưa xác nhận đấu nối.</p></div><span id="taxCount" class="pill neutral">'+V(filtered().length)+' hồ sơ</span></div><div class="filters tax-filters"><input id="taxSearch" type="search" value="'+E(state.filters.search)+'" placeholder="Tìm MST, tên, SĐT, CCCD" aria-label="Tìm hồ sơ"><select id="filterProduct"><option value="all">Mọi dịch vụ</option><option value="tendoo">Tendoo</option><option value="sinvoice">Sinvoice</option><option value="cks">CKS</option></select><select id="filterStatus"><option value="all">Mọi trạng thái</option><option value="pending">Chờ đấu nối</option><option value="connected">Đã đấu nối</option></select><select id="filterTax"><option value="all">Tất cả MST</option>'+[...new Set(state.records.map(r=>r.mst).filter(Boolean))].sort().map(v=>'<option value="'+E(v)+'">'+E(v)+'</option>').join('')+'</select><label>Tạo trước ngày <input id="filterBefore" type="date" value="'+E(state.filters.before)+'"></label></div><div id="taxGroups">'+taxGroupsMarkup()+'</div></div>';
 $('filterProduct').value=state.filters.product;$('filterStatus').value=state.filters.status;$('filterTax').value=state.filters.mst;
}

function debtRows(){
 return customerGroups(state.records).map(g=>({...g,amount:g.items.reduce((n,r)=>n+Number(r.amount),0),paid:g.items.reduce((n,r)=>n+Number(r.paid_amount||0),0),owed:g.items.reduce((n,r)=>n+debt(r),0)})).filter(g=>g.owed>0).sort((a,b)=>b.owed-a.owed);
}
function debtTable(){
 const q=state.filters.debtSearch.trim().toLocaleLowerCase('vi-VN'),selected=state.filters.debtCustomer;
 const rows=debtRows().filter(g=>(!selected||g.root.id===selected)&&(!q||g.items.some(r=>[r.buyer_name,r.phone,r.cccd,r.mst].some(v=>String(v||'').toLocaleLowerCase('vi-VN').includes(q)))));
 const total=rows.reduce((n,r)=>n+r.owed,0),p=paginate(rows,'debt');
 return '<div class="summary-line"><b>'+V(rows.length)+' khách hàng</b><strong>Còn phải thu: '+money(total)+'</strong></div><div class="table-scroll"><table class="data-table"><thead><tr><th>Khách hàng</th><th>MST / CCCD</th><th>Tổng tiền</th><th>Đã thu</th><th>Còn phải thu</th></tr></thead><tbody>'+p.items.map(g=>'<tr><td><strong>'+E(g.root.buyer_name)+'</strong><br><span class="muted-cell">'+E(g.root.phone)+' · '+V(g.items.filter(r=>r.product).length)+' gói</span></td><td>'+E(g.root.mst||g.root.cccd||'—')+'</td><td>'+money(g.amount)+'</td><td>'+money(g.paid)+'</td><td class="money positive">'+money(g.owed)+'</td></tr>').join('')+'</tbody></table></div>'+(rows.length?'':'<div class="empty">Không có khách hàng còn công nợ phù hợp</div>')+pageControls(p,'debt');
}
function debts(){
 head('Báo cáo công nợ','Tiền khách hàng chưa thanh toán, không bao gồm tiền CTV đã thu chưa bàn giao.',newButton());
 const rows=debtRows();
 if(state.filters.debtCustomer&&!rows.some(g=>g.root.id===state.filters.debtCustomer))state.filters.debtCustomer='';
 $('pageBody').innerHTML='<div class="panel"><div class="panel-head"><h3>Công nợ theo khách hàng</h3></div><div class="filters"><input id="debtSearch" type="search" placeholder="Tên, SĐT, CCCD hoặc MST" aria-label="Tìm công nợ khách hàng" value="'+E(state.filters.debtSearch)+'"><select id="debtCustomer" aria-label="Lọc khách hàng"><option value="">Tất cả khách hàng</option>'+rows.map(g=>'<option value="'+E(g.root.id)+'">'+E(g.root.buyer_name+' · '+(g.root.mst||g.root.cccd||g.root.phone))+'</option>').join('')+'</select></div><div id="debtList">'+debtTable()+'</div></div>';
 $('debtCustomer').value=state.filters.debtCustomer;
}
function handover(){
 head('Bàn giao công nợ','Tiền CTV đã thu của khách và còn phải giao cho trưởng nhóm.');
 if(!state.collectionsReady){$('pageBody').textContent='Tính năng bàn giao chưa được cấu hình.';return}
 const rows=state.handover;
 if(rows===null){$('pageBody').innerHTML='<div class="panel"><div class="empty">Đang tải số liệu bàn giao…</div></div>';return}
 const total=key=>rows.reduce((sum,r)=>sum+BigInt(r[key]||0),0n).toString();
 const pending=state.handoverAvailable.reduce((sum,r)=>sum+BigInt(r.pending||0),0n).toString();
 const stats=[['Tổng tiền CTV đã thu',total('collected')],['Đã bàn giao',total('handed')],['Còn phải bàn giao',total('remaining_to_hand')],['Chờ xác nhận',pending]];
 const table=rows.map(r=>{
  const balance=state.handoverAvailable.find(x=>x.collector_id===r.collector_id);
  return '<tr><td>'+E(r.collector_email||'CTV đã rời nhóm')+'</td><td>'+money(r.collected)+'</td><td>'+money(r.handed)+'</td><td class="money positive">'+money(r.remaining_to_hand)+'</td><td>'+money(balance?.pending||0)+'</td><td>'+(Number(balance?.available)>0?taxAction('handover-money',r.collector_id,'Bàn giao công nợ'):'—')+'</td></tr>'
 }).join('');
 const history=state.handoverHistory.map(r=>'<div class="summary-line"><span>'+E(r.collector_email)+' · '+D(r.created_at)+' · <strong>'+money(r.amount)+'</strong></span><span class="action-bar"><span class="pill '+(r.status==='posted'?'done':r.status==='pending'?'wait':'neutral')+'">'+(r.status==='posted'?'Đã nhận':r.status==='pending'?'Chờ xác nhận':'Từ chối')+'</span>'+(isLeader()&&r.status==='pending'?taxAction('handover-accept',r.id,'Xác nhận đã nhận')+taxAction('handover-reject',r.id,'Từ chối','','red'):'')+'</span></div>').join('');
 $('pageBody').innerHTML='<section class="stats">'+stats.map(([label,value])=>'<article class="stat"><div class="stat-label">'+label+'</div><div class="stat-value">'+money(value)+'</div></article>').join('')+'</section><div class="panel"><div class="panel-head"><h3>Tiền CTV đã thu</h3></div>'+(rows.length?'<div class="table-scroll"><table class="data-table"><thead><tr><th>CTV</th><th>Đã thu</th><th>Đã bàn giao</th><th>Còn phải bàn giao</th><th>Chờ xác nhận</th><th>Thao tác</th></tr></thead><tbody>'+table+'</tbody></table></div>':'<div class="empty">Chưa có khoản thu của CTV</div>')+'</div><div class="panel"><div class="panel-head"><h3>Lịch sử bàn giao</h3></div>'+(history||'<div class="empty">Chưa có giao dịch bàn giao</div>')+'</div>';
}
async function loadHandover(){
 const group=state.group?.id,user=state.user?.id;
 const result=await request(async()=>{
  const rows=await Promise.all(['tp_collection_summary','tp_handover_available','tp_handover_history'].map(name=>state.db.rpc(name)));
  for(const r of rows)if(r.error)throw r.error;
  return {data:rows.map(r=>r.data||[])};
 });
 if(state.group?.id!==group||state.user?.id!==user||state.view!=='handover')return;
 if(!result){$('pageBody').textContent='Không tải được số liệu bàn giao.';return}
 [state.handover,state.handoverAvailable,state.handoverHistory]=result.data;
 handover();
}
function expiry(){
 head('Báo cáo thời hạn','Gia hạn kịp thời các gói Tendoo và CKS.');
 const list=state.records.map(r=>({...r,expiry:expiryOf(r)})).filter(r=>r.expiry).sort((a,b)=>a.expiry.localeCompare(b.expiry));
 const p=paginate(list,'expiry');
 const soon=list.filter(r=>daysUntil(r.expiry)>=0&&daysUntil(r.expiry)<=30),expired=list.filter(r=>daysUntil(r.expiry)<0),active=list.filter(r=>daysUntil(r.expiry)>30);
 $('pageBody').innerHTML='<section class="stats">'+[['Đang còn hạn',V(active.length),'Trên 30 ngày'],['Sắp hết hạn',V(soon.length),'Trong 30 ngày'],['Đã hết hạn',V(expired.length),'Cần gia hạn'],['Gói đang theo dõi',V(list.length),'Tendoo và CKS đã đấu nối']].map(([a,b,c])=>'<article class="stat"><div class="stat-label">'+a+'</div><div class="stat-value">'+b+'</div><div class="stat-note">'+c+'</div></article>').join('')+'</section><div class="section-note">Sinvoice quản lý theo số tờ đã đăng ký, không tự áp dụng ngày hết hạn khi chưa có điều khoản thời hạn riêng.</div><div class="panel"><div class="panel-head"><h3>Danh sách thời hạn</h3></div><div class="table-scroll"><table class="data-table"><thead><tr><th>Dịch vụ</th><th>Người mua</th><th>Thời hạn</th><th>Ngày đấu nối</th><th>Ngày hết hạn</th><th>Còn lại</th><th>Trạng thái</th></tr></thead><tbody>'+p.items.map(r=>{const days=daysUntil(r.expiry);return '<tr><td>'+service(r)+'</td><td><strong>'+E(r.buyer_name)+'</strong><br><span class="muted-cell">'+E(r.phone)+'</span></td><td>'+E(packageName(r))+'</td><td>'+D(r.connected_at)+'</td><td><strong>'+D(r.expiry)+'</strong></td><td>'+ (days<0?'Quá '+Math.abs(days)+' ngày':days+' ngày')+'</td><td><span class="pill '+(days<0?'over':days<=30?'due':'done')+'">'+(days<0?'Hết hạn':days<=30?'Sắp hết hạn':'Còn hạn')+'</span></td></tr>'}).join('')+'</tbody></table></div>'+(list.length?'':'<div class="empty">Chưa có gói đã đấu nối có thời hạn</div>')+pageControls(p,'expiry')+'</div>';
}
function team(){
 head('Nhóm & thành viên','Quản lý quyền truy cập và cộng tác viên.');
 if(!state.member){
   $('pageBody').innerHTML='<div class="group-card"><h3>Tham gia không gian làm việc</h3><p>Chấp nhận lời mời cộng tác viên hoặc chờ Admin cấp quyền trưởng nhóm.</p>'+(state.invites.length?state.invites.map(i=>'<div class="summary-line"><span>Lời mời tham gia nhóm · '+E(i.email)+'</span><button class="btn primary sm" data-action="accept" data-id="'+E(i.id)+'">Tham gia</button></div>').join(''):'<p class="small-note">Chưa có lời mời đang chờ cho email này.</p>')+ (state.canCreateGroup?'<form id="createGroupForm" class="inline-form"><label>Tên nhóm mới<input required maxlength="100" name="name" placeholder="Ví dụ: Nhóm kinh doanh"></label><button class="btn primary" type="submit">Tạo nhóm</button></form>':'<p class="small-note">Chưa được cấp quyền tạo nhóm. Liên hệ Admin.</p>')+'</div>';if(isAdmin())void loadAdminAccounts();return;
 }
 $('pageBody').innerHTML='<div class="panels-grid"><div class="panel"><div class="panel-head"><h3>Thông tin nhóm</h3></div><div class="summary-line"><span>Tên nhóm</span><strong>'+E(state.group.name)+'</strong></div><div class="summary-line"><span>Thành viên</span><strong>'+V(state.members.length)+'</strong></div><div class="summary-line"><span>Vai trò của bạn</span><strong>'+(isAdmin()?'Admin':isLeader()?'Trưởng nhóm':'Cộng tác viên')+'</strong></div></div><div class="panel"><div class="panel-head"><h3>Thành viên</h3></div>'+(state.members.map(m=>'<div class="summary-line"><span>'+E(m.email||m.user_id)+'</span><span class="action-bar"><span class="pill '+(m.role==='leader'?'done':'neutral')+'">'+(m.role==='leader'?'Trưởng nhóm':'CTV')+'</span>'+(isLeader()&&m.role==='collaborator'?'<button class="btn sm ghost" data-action="issue-member-password" data-id="'+E(m.user_id)+'">Cấp mật khẩu tạm</button><button class="btn sm danger" data-action="remove-member" data-id="'+E(m.user_id)+'" data-label="'+E(m.email||'')+'">Gỡ</button>':'')+'</span></div>').join('')||'<div class="empty">Không có thành viên</div>')+'</div></div>'+(isLeader()?'<div class="panel"><div class="panel-head"><div><h3>Mời cộng tác viên</h3><p>CTV tạo tài khoản với đúng email được mời, sau đó chấp nhận lời mời.</p></div></div><form id="inviteForm" class="inline-form"><label>Email cộng tác viên<input name="email" type="email" required placeholder="ctv@congty.vn" maxlength="254"></label><button type="submit" class="btn primary">Gửi lời mời</button></form><div style="margin-top:20px">'+state.invites.map(i=>'<div class="summary-line"><span>'+E(i.email)+'</span><span class="action-bar"><span class="pill '+(i.status==='accepted'?'done':i.status==='revoked'?'neutral':'wait')+'">'+(i.status==='accepted'?'Đã tham gia':i.status==='revoked'?'Đã thu hồi':'Đang chờ')+'</span>'+(i.status==='pending'?'<button class="btn sm ghost" data-action="revoke-invite" data-id="'+E(i.id)+'" data-label="'+E(i.email)+'">Thu hồi</button>':'')+'</span></div>').join('')+'</div></div>':'');
 if(isAdmin())void loadAdminAccounts();
}
function render(){
 if(!state.user)return;
 if(!state.member)state.view='team';
 document.querySelectorAll('.nav-link').forEach(el=>{el.classList.toggle('active',el.dataset.view===state.view);el.disabled=!state.member&&el.dataset.view!=='team'});
 ({overview,tax:taxMode,debts,handover,mysign:mySign.render,expiry,team,pdfnhanh:profile.pdfNhanh,settings:profile.settings}[state.view]||overview)();
 profile.onView(state.view);
 if(state.view==='handover'&&state.collectionsReady)void loadHandover();
}
function switchView(view){if(!pages[view]||(!state.member&&view!=='team'))return;if(state.view==='mysign'&&view!=='mysign')mySign.close();state.view=view;try{if(state.user)sessionStorage.setItem('tp-office-view:'+state.user.id,view)}catch{}render()}
// Read selected CCCD files locally; no changes to images and no automatic database write.
let recordOcrController=null,recordOcrTimer=null,recordOcrBusy=false;
const recordFaces=()=>['cccd_front_file','cccd_back_file'].map(n=>$('recordForm').elements.namedItem(n).files[0]||null);
function resetRecordOcr(){
 clearTimeout(recordOcrTimer);recordOcrController?.abort();recordOcrController=null;recordOcrBusy=false;
 $('recordOcrRead').disabled=true;$('recordOcrStatus').textContent='Tự đọc họ tên và số CCCD khi chọn ảnh.';
}
function scheduleRecordOcr(){
 clearTimeout(recordOcrTimer);recordOcrController?.abort();recordOcrController=null;recordOcrBusy=false;
 const files=recordFaces();$('recordOcrRead').disabled=!files.some(Boolean);
 if(!files.some(Boolean)){ $('recordOcrStatus').textContent='Tự đọc họ tên và số CCCD khi chọn ảnh.';return}
 if(documents.draftBusy()){$('recordOcrStatus').textContent='OpenCV đang cắt ảnh · OCR sẽ tự đọc sau khi cắt.';recordOcrBusy=true;$('recordOcrRead').disabled=true;return}
 $('recordOcrStatus').textContent='Đang chuẩn bị đọc CCCD…';recordOcrBusy=true;
 recordOcrTimer=setTimeout(()=>void readRecordCccd(),200);
}
async function readRecordCccd(){
 clearTimeout(recordOcrTimer);recordOcrController?.abort();
 const files=recordFaces(),form=$('recordForm'),user=state.user?.id,group=state.group?.id;
 if(!files.some(Boolean)||!$('recordDialog').open||customerBusy||recordSaving){recordOcrBusy=false;return}
 if(documents.draftBusy()){scheduleRecordOcr();return}
 const controller=new AbortController();recordOcrController=controller;recordOcrBusy=true;
 const valid=()=>!controller.signal.aborted&&recordOcrController===controller&&$('recordDialog').open&&state.user?.id===user&&state.group?.id===group&&recordFaces().every((v,i)=>v===files[i]);
 const name=form.elements.namedItem('buyer_name'),number=form.elements.namedItem('cccd'),oldName=name.value,oldNumber=number.value;
 const urls=[],sources=[[],[]];let scanner=null;
 const stop=()=>scanner?.close();controller.signal.addEventListener('abort',stop,{once:true});
 $('recordOcrStatus').textContent='Đang quét QR, họ tên và số CCCD…';$('recordOcrRead').disabled=true;
 try{
  for(let i=0;i<files.length;i++)if(files[i]){
   if(files[i].size>10*1024*1024)throw Error('Ảnh CCCD vượt 10 MB.');
   const preferred=documents.draftFile(i?'cccd_back':'cccd_front');
   for(const file of new Set([preferred,files[i]].filter(Boolean))){const u=URL.createObjectURL(file);urls.push(u);sources[i].push(u)}
  }
  const {recognizeCccdName,foldName}=await import('/tp/cccd-name-ocr.js?v=ocr31');if(!valid())return;
  let result={};
  try{
   const {createScanner}=await import('/tp/opencv-scanner.js?v=record29');if(!valid())return;
   scanner=createScanner({opTimeout:12000,initTimeout:30000});
   for(const src of urls){
    if(!valid())return;
    const img=new Image();img.src=src;await img.decode();if(!valid())return;
    const s=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*s));c.height=Math.max(1,Math.round(img.naturalHeight*s));
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,c.width,c.height);
    try{const q=await scanner.qrName(ctx.getImageData(0,0,c.width,c.height));if(q.name&&/^\d{12}$/.test(q.cccd||'')){if(result.name&&(foldName(result.name)!==foldName(q.name)||result.cccd!==q.cccd)){result={conflict:true};break}result={name:q.name,cccd:q.cccd,source:'mã QR'}}}finally{c.width=c.height=0}
   }
  }catch{}finally{scanner?.close();scanner=null}
  if(!valid())return;
  if(!result.conflict){
   const qr=result;
   if(!qr.name||!qr.cccd){
    $('recordOcrStatus').textContent='QR chưa đủ thông tin · chuyển sang OCR…';
    try{
     const scanned=await recognizeCccdName(sources,valid,controller.signal,{readNumber:true,onProgress:s=>{if(valid())$('recordOcrStatus').textContent=s}});
     result={...scanned,name:qr.name||scanned.name,cccd:qr.cccd||scanned.cccd};
    }catch(e){
     if(!valid())return;
     $('recordOcrStatus').textContent='OCR không hoàn tất: '+(e?.message==='OCR quá thời gian'?'quá thời gian xử lý':'lỗi khởi tạo hoặc đọc ảnh')+'. Có thể nhập thủ công hoặc đọc lại.';
     return;
    }
   }
  }
  if(!valid())return;
  if(result.conflict||result.numberConflict){$('recordOcrStatus').textContent='Thông tin nhận dạng không khớp. Vui lòng kiểm tra hai mặt và nhập thủ công.';return}
  if((oldNumber&&result.cccd&&oldNumber!==result.cccd)||(oldName&&result.name&&foldName(oldName)!==foldName(result.name))){
   $('recordOcrStatus').textContent='Thông tin ảnh khác thông tin đã nhập. Vui lòng tự đối chiếu, hệ thống không ghi đè.';return;
  }
  if(result.name&&!oldName&&name.value===oldName)name.value=result.name;
  if(result.cccd&&!oldNumber&&number.value===oldNumber&&!reuseCustomer)number.value=result.cccd;
  $('recordOcrStatus').textContent=result.name||result.cccd?'Đã nhận dạng. Kiểm tra họ tên và số CCCD trước khi lưu.':'Chưa đọc được thông tin; hãy chọn ảnh rõ hơn hoặc nhập thủ công.';
 }catch(e){if(valid())$('recordOcrStatus').textContent='Chưa đọc được CCCD. Vui lòng kiểm tra ảnh hoặc nhập thủ công.'}
 finally{
  controller.signal.removeEventListener('abort',stop);scanner?.close();urls.forEach(u=>URL.revokeObjectURL(u));
  if(recordOcrController===controller){recordOcrBusy=false;recordOcrController=null;$('recordOcrRead').disabled=!recordFaces().some(Boolean)}
 }
}

function resetCustomerLookup(){
 resetRecordOcr();documents.resetDraft();
 lookupGeneration++;lookupRows=[];reuseCustomer=null;customerBusy=false;
 documents.resetReuse();$('customerQuery').value='';$('customerResults').replaceChildren();
 $('customerLookupStatus').textContent='';$('customerFind').disabled=false;
}
function clearCustomerReuse(){
 if(!reuseCustomer)return;
 reuseCustomer=null;documents.resetReuse();$('recordDialogTitle').textContent='Tạo hồ sơ mới';
 $('customerLookupStatus').textContent='Mã định danh đã thay đổi; không dùng lại giấy tờ cũ. Hãy chọn lại khách hàng nếu cần.';
}
async function findCustomer(){
 const q=$('customerQuery').value.trim();
 const status=$('customerLookupStatus'),results=$('customerResults');
 if(!state.group||!state.user||!$('recordDialog').open||$('recordForm').elements.namedItem('record_id').value)return;
 if(!validMst(q)&&!validCccd(q)){status.textContent='Nhập đủ MST (10, 12 hoặc 13 số) hoặc CCCD (12 số).';return}
 const generation=++lookupGeneration,userId=state.user.id,groupId=state.group.id;
 lookupRows=[];results.replaceChildren();$('customerFind').disabled=true;status.textContent='Đang tìm khách hàng…';
 try{
  const visible=r=>r.group_id===groupId&&(isLeader()||r.created_by===userId);
  const pool=new Map(state.records.filter(visible).map(r=>[r.id,r]));
  const ids=new Set([q]),queried=new Set();
  // Follow identifiers already linked by historical registrations, including records outside the loaded list.
  while(true){
   const linked=customerGroups([...pool.values()]).find(g=>g.ids.some(v=>ids.has(v)));
   for(const v of linked?.ids||[])ids.add(v);
   const next=[...ids].filter(v=>!queried.has(v)&&(validMst(v)||validCccd(v))).slice(0,20);
   if(!next.length)break;
   if(queried.size>=100)throw Error('Cần đối chiếu mã định danh');
   next.forEach(v=>queried.add(v));
   const clauses=next.flatMap(v=>['cccd.eq.'+v,'mst.eq.'+v]);
   const {data,error}=await state.db.from('tp_records').select('id,group_id,created_by,created_at,buyer_name,phone,cccd,mst,product,status').eq('group_id',groupId).or(clauses.join(',')).order('created_at',{ascending:true}).order('id',{ascending:true}).limit(2000);
   if(generation!==lookupGeneration||!$('recordDialog').open||state.user?.id!==userId||state.group?.id!==groupId)return;
   if(error)throw error;
   for(const r of data||[])if(visible(r)&&customerMatches(r,next)){pool.set(r.id,r);customerIds(r).forEach(v=>ids.add(v))}
  }
  const linked=customerGroups([...pool.values()]).find(g=>g.ids.includes(q));
  lookupRows=linked?[linked.root]:[];
  status.textContent=lookupRows.length?'Đã tìm thấy hồ sơ gốc. Chọn để đăng ký thêm gói.':'Không tìm thấy hồ sơ thuộc quyền xem. Có thể nhập thông tin mới.';
  results.innerHTML=lookupRows.map((r,i)=>'<button type="button" class="customer-result" data-customer-index="'+i+'"><b>'+E(r.buyer_name)+'</b><span>'+E(r.phone)+' · '+E(services[r.product]||r.product)+' · '+D(r.created_at)+'</span><small>MST: '+E(r.mst||'—')+' · CCCD: '+E(r.cccd?'••••'+r.cccd.slice(-4):'—')+'</small></button>').join('');
 }catch{if(generation===lookupGeneration)status.textContent='Không tìm được khách hàng. Vui lòng thử lại.'}
 finally{if(generation===lookupGeneration)$('customerFind').disabled=false}
}
async function selectCustomer(i){
 const r=lookupRows[i],f=$('recordForm');
 if(!r||!$('recordDialog').open||f.elements.namedItem('record_id').value||customerBusy||r.group_id!==state.group?.id||(!isLeader()&&r.created_by!==state.user?.id))return;
 resetRecordOcr();documents.resetDraft();
 const generation=++lookupGeneration;
 customerBusy=true;$('saveRecord').disabled=true;$('customerFind').disabled=true;
 reuseCustomer=null;documents.resetReuse();
 for(const k of ['mst','cccd','phone','buyer_name'])f.elements.namedItem(k).value=r[k]||'';
 for(const input of f.querySelectorAll('input[type=file]'))input.value='';
 $('customerResults').replaceChildren();lookupRows=[];
 $('customerLookupStatus').textContent='Đang kiểm tra giấy tờ đã lưu…';
 try{
  const count=await documents.selectReuse(r);
  if(generation!==lookupGeneration||!$('recordDialog').open)return;
  reuseCustomer=r;
  $('recordDialogTitle').textContent='Thêm gói cho khách hàng cũ';
  $('customerLookupStatus').textContent='Đã điền khách hàng cũ · '+count+'/3 giấy tờ có sẵn. Chọn dịch vụ, gói và số tiền mới.';$('customerInfo').open=true;$('customerDocuments').open=true;
 }catch{
  if(generation===lookupGeneration){documents.resetReuse();$('customerLookupStatus').textContent='Đã điền thông tin, nhưng chưa tải được giấy tờ cũ. Hãy tìm và chọn lại hoặc tải giấy tờ mới.'}
 }finally{
  if(generation===lookupGeneration){customerBusy=false;$('saveRecord').disabled=false;$('customerFind').disabled=false}
 }
}
function openRecord(id,{customerOnly=!id,packageFor=null}={}){
 const record=id?state.records.find(r=>r.id===id):null;
 if(id&&!record)return;
 if(record&&!isEditable(record))return toast('Hồ sơ đã được đấu nối. CTV không được phép chỉnh sửa.',true);
 if(packageFor)customerOnly=false;
 const f=$('recordForm');f.reset();resetCustomerLookup();
 const showCustomer=customerOnly;
 $('customerInfo').open=showCustomer;$('customerDocuments').open=showCustomer&&!record;
 $('customerInfo').hidden=!showCustomer;$('customerDocuments').hidden=!showCustomer;
 $('recordDialog').dataset.mode=showCustomer?'customer':record?'contract':'package';
 $('contractCard').hidden=showCustomer;$('contractFields').hidden=showCustomer;$('customerLookup').hidden=true;$('saveRecord').disabled=false;
 for(const section of [$('customerInfo'),$('customerDocuments')])for(const input of section.querySelectorAll('input,select,textarea'))input.disabled=!showCustomer;
 for(const input of $('contractCard').querySelectorAll('input,select,textarea'))input.disabled=showCustomer;
 const fields=['record_id','product','mst','phone','cccd','buyer_name','duration_years','invoice_quantity','amount','paid_amount','connected_at','notes'];
 for(const k of fields){const node=f.elements.namedItem(k);if(!node)continue;node.value=record?(k==='record_id'?record.id:record[k]??''):(k==='record_id'?'':k==='paid_amount'?'0':k==='product'?'tendoo':k==='duration_years'?'1':'')}
 if(!record){f.elements.namedItem('invoice_quantity').value='300'}
 $('recordDialogTitle').textContent=customerOnly?(record?'Chỉnh sửa thông tin khách hàng':'Tạo hồ sơ mới'):record?'Chỉnh sửa hợp đồng':'Thêm gói dịch vụ';
 $('paidWrap').hidden=!isLeader();f.elements.namedItem('paid_amount').readOnly=Boolean(record);
 const collector=$('collectorField');
 const options=state.members.filter(m=>m.role==='collaborator').map(m=>new Option(m.email||m.user_id,m.user_id));
 if(record?.collector_id&&!options.some(o=>o.value===record.collector_id))
  options.push(new Option('CTV đã rời nhóm',record.collector_id));
 collector.replaceChildren(new Option('Trưởng nhóm tự thu',''),...options);
 collector.value=record?.collector_id||'';
 collector.disabled=!state.collectionsReady||!isLeader()||Boolean(record&&Number(record.paid_amount)>0);
 $('collectorWrap').hidden=!state.collectionsReady||!isLeader();
 f.elements.namedItem('handed_amount').value=record?.handed_amount||0;f.elements.namedItem('handed_amount').readOnly=Boolean(record);
 updateHandedField();
 $('connectedWrap').hidden=false;f.elements.namedItem('connected_at').disabled=!(isLeader()&&record?.status==='connected');
 switchProduct();if(customerOnly)for(const input of $('contractCard').querySelectorAll('input,select,textarea'))input.disabled=true;
 documents.refreshLabels();$('recordDialog').showModal();if(record&&customerOnly)void documents.fillExisting(record);
 if(packageFor){lookupRows=[packageFor];void selectCustomer(0)}
}
function updateHandedField(){
 const enabled=state.collectionsReady&&isLeader()&&Boolean($('collectorField').value);
 $('handedWrap').hidden=!enabled;
 $('recordForm').elements.namedItem('handed_amount').disabled=!enabled;
}
function switchProduct(){
 const isInvoice=$('productField').value==='sinvoice';
 $('durationWrap').hidden=isInvoice;$('quantityWrap').hidden=!isInvoice;
 $('recordForm').elements.namedItem('duration_years').required=!isInvoice;
 $('recordForm').elements.namedItem('invoice_quantity').required=isInvoice;
}
async function saveRecord(ev){
 ev.preventDefault();if(!state.group)return;
 const f=ev.currentTarget, get=n=>f.elements.namedItem(n)?.value?.trim()||'';
 if(customerBusy||recordSaving)return;
 if(documents.draftBusy())return toast('Hãy hoàn tất chỉnh ảnh trước khi lưu.',true);
 if(recordOcrBusy)return toast('Đang đọc CCCD. Vui lòng kiểm tra thông tin trước khi lưu.',true);
 const id=get('record_id'),record=state.records.find(r=>r.id===id);
 if(id&&!record)return;
 const mode=$('recordDialog').dataset.mode,customerOnly=mode==='customer',contractOnly=mode==='contract';
 const amount=Number(get('amount')),paid=Number(get('paid_amount')||0);
 if(!customerOnly&&(!Number.isSafeInteger(amount)||amount<0||isLeader()&&(!Number.isSafeInteger(paid)||paid<0||paid>amount)))
  return toast('Số tiền không hợp lệ hoặc đã thu lớn hơn tổng tiền.',true);
 const payload={
  product:get('product'),mst:get('mst')||null,phone:get('phone'),cccd:get('cccd')||null,buyer_name:get('buyer_name'),
  duration_years:get('product')==='sinvoice'?null:Number(get('duration_years')),
  invoice_quantity:get('product')==='sinvoice'?Number(get('invoice_quantity')):null,
  amount,notes:get('notes')||null
 };
 if(!contractOnly&&!payload.mst&&!payload.cccd){$('customerInfo').open=true;return toast('Nhập ít nhất một mã: MST hoặc CCCD.',true)}
 if(!contractOnly&&payload.mst&&!validMst(payload.mst)){$('customerInfo').open=true;return toast('MST/số định danh phải gồm 10, 12 hoặc 13 chữ số.',true)}
 if(!contractOnly&&payload.cccd&&!validCccd(payload.cccd)){$('customerInfo').open=true;return toast('CCCD phải có đúng 12 chữ số.',true)}
 if(reuseCustomer&&((reuseCustomer.mst||null)!==payload.mst||(reuseCustomer.cccd||null)!==payload.cccd)){
  clearCustomerReuse();return toast('Mã định danh đã đổi. Vui lòng kiểm tra lại giấy tờ trước khi lưu.',true);
 }
 if(!customerOnly&&isLeader()){
  if(!id)payload.paid_amount=paid;
  if(state.collectionsReady){
   payload.collector_id=get('collector_id')||null;
   const handed=Number(get('handed_amount')||0);
   if(!Number.isSafeInteger(handed)||handed<0||handed>paid||(!payload.collector_id&&handed))
    return toast('Tiền đã bàn giao phải từ 0 đến số tiền đã thu của CTV.',true);
   if(!id)payload.handed_amount=handed;
  }
  if(record?.status==='connected')payload.connected_at=get('connected_at')||record.connected_at;
 }else if(!id){payload.paid_amount=0}
 if(customerOnly){for(const k of ['product','duration_years','invoice_quantity','amount','paid_amount','collector_id','handed_amount','connected_at'])delete payload[k];if(!id)Object.assign(payload,{product:null,duration_years:null,invoice_quantity:null,amount:0,paid_amount:0})}
 if(contractOnly){for(const k of ['mst','phone','cccd','buyer_name','notes'])delete payload[k]}
 if(!id){Object.assign(payload,{group_id:state.group.id,created_by:state.user.id,status:'pending'});if(!customerOnly){if(!reuseCustomer)return toast('Chưa chọn hồ sơ khách hàng.',true);payload.customer_source_id=reuseCustomer.id}}
 const button=$('saveRecord');button.disabled=true;recordSaving=true;
 try{
  if(!id&&!reuseCustomer){
   const ids=customerIds(payload),clauses=ids.flatMap(v=>['cccd.eq.'+v,'mst.eq.'+v]);
   const existing=await state.db.from('tp_records').select('id,cccd,mst').eq('group_id',state.group.id).or(clauses.join(',')).limit(1);
   if(existing.error)throw existing.error;
   if(existing.data?.length){
    $('customerInfo').open=true;$('customerQuery').value=ids.find(v=>customerMatches(existing.data[0],[v]))||ids[0];
    return toast('Khách hàng đã có hồ sơ. Tìm trong danh sách để chỉnh sửa hoặc thêm gói.',true);
   }
  }
  const files=record&&$('recordDialog').dataset.mode==='contract'?[]:await documents.prepare(!id?reuseCustomer:null);
  const result=await (id?state.db.from('tp_records').update(payload).eq('id',id).eq('updated_at',record.updated_at).select('id').maybeSingle():state.db.from('tp_records').insert(payload).select('id').single());
  if(result.error)throw result.error;
  if(!result.data){await reload();return toast('Hồ sơ vừa thay đổi. Đóng biểu mẫu và mở lại để cập nhật.',true)}
  let uploadError='';
  try{await documents.upload({group_id:state.group.id,id:result.data.id},files)}
  catch(error){uploadError=error?.message||'Không tải đủ giấy tờ.'}
  $('recordDialog').close();
  await reload();
  toast(uploadError?'Hồ sơ đã lưu. '+uploadError:id?'Đã cập nhật hồ sơ.':customerOnly?'Đã tạo hồ sơ khách hàng.':'Đã gửi hồ sơ chờ đấu nối.',Boolean(uploadError));
 }catch(error){if(error?.code==='23505')toast('Mã CCCD hoặc MST đã có hồ sơ. Hãy tìm khách hàng cũ hoặc liên hệ trưởng nhóm.',true);else if(error?.code==='PGRST204'&&reuseCustomer)toast('Chưa cập nhật cơ sở dữ liệu TP để thêm gói khách hàng cũ.',true);else fail(error)}
 finally{recordSaving=false;button.disabled=false}
}
function confirmBox(title,body,action){$('confirmTitle').textContent=title;$('confirmText').textContent=body;confirmAction=action;$('confirmDialog').showModal()}
// Read every visible group row for a whole-customer deletion. Never delete just a paged subset.
async function loadCustomerForDelete(id){
 if(!isLeader()||!state.group)throw Error('Chỉ trưởng nhóm được xóa toàn bộ hồ sơ khách hàng.');
 const groupId=state.group.id,userId=state.user.id,all=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await state.db.from('tp_records').select('*').eq('group_id',groupId).order('id').range(offset,offset+499);
  if(error)throw error;
  if(!isLeader()||state.group?.id!==groupId||state.user?.id!==userId)throw Error('Quyền truy cập đã thay đổi.');
  all.push(...(data||[]));if((data||[]).length<500)break;
 }
 return customerGroups(all).find(g=>g.root.id===id);
}
async function confirmDeleteCustomer(id){
 try{
  const group=await loadCustomerForDelete(id);if(!group)return toast('Hồ sơ đã thay đổi. Vui lòng tải lại.',true);
  if(group.items.some(r=>Number(r.paid_amount)>0))return toast('Khách hàng có hợp đồng đã thu tiền, không thể xóa toàn bộ.',true);
  const expected=group.items.map(r=>r.id+':'+r.updated_at).sort().join('|');
  confirmBox('Xóa toàn bộ hồ sơ','Xóa vĩnh viễn '+group.items.length+' hợp đồng và giấy tờ của khách hàng '+group.root.buyer_name+'? Thao tác không thể hoàn tác.',async()=>{
   const current=await loadCustomerForDelete(id);
   if(!current||current.items.map(r=>r.id+':'+r.updated_at).sort().join('|')!==expected){toast('Hồ sơ đã thay đổi. Vui lòng xác nhận lại.',true);await reload();return}
   let removed=0;
   try{
    for(const item of [...current.items].reverse()){
     if(!isLeader()||state.group?.id!==item.group_id)throw Error('Quyền truy cập đã thay đổi.');
     if(!await documents.removeAll(item)){
      const {data,error}=await state.db.from('tp_records').delete().eq('id',item.id).select('id').single();
      if(error||!data)throw error||Error('Không xóa được hợp đồng.');
     }
     removed++;
    }
    toast('Đã xóa '+removed+' hợp đồng và giấy tờ.');
   }catch(error){toast('Đã xóa '+removed+'/'+current.items.length+' hợp đồng. '+(error?.message||'Không thể xóa hết, vui lòng kiểm tra lại.'),true)}
   finally{await reload()}
  });
 }catch(error){fail(error)}
}
async function actionRecord(action,id,kind){
 const r=state.records.find(x=>x.id===id);if(!r)return;
 if(action==='payment'){if(canCollect(r))openMoney('payment',r.id,debt(r),'Thanh toán · '+r.buyer_name);return}
 if(action==='edit')return openRecord(id,{customerOnly:!r.product});
 if(action==='edit-customer')return openRecord(id,{customerOnly:true});
 if(action==='customer-file'||action==='customer-pdf'){
  try{
   const group=customerGroups(state.records).find(g=>g.root.id===id);if(!group)return;
   const required=action==='customer-pdf'&&kind==='cccd'?['cccd_front','cccd_back']:[kind];
   let source=r;
   // Prefer a complete set on the root; never combine two different records' CCCD faces.
   for(const item of group.items){
    try{const available=await documents.listKinds(item);if(required.every(k=>available.has(k))){source=item;break}}catch{}
   }
   if(!state.user||!state.records.some(x=>x.id===source.id))return;
   return action==='customer-file'?documents.view(source,kind):documents.exportComparison(source,kind);
  }catch(error){return fail(error)}
 }
 if(action==='delete-customer')return confirmDeleteCustomer(id);
 if(action==='view-file')return documents.view(r,kind);
 if(action==='comparison')return documents.exportComparison(r,kind);
 if(action==='documents')return documents.open(r);
 if(action==='connect'){
   if(!r.product||!isLeader()||r.status!=='pending')return;
   return confirmBox('Xác nhận đấu nối','Xác nhận đã đấu nối '+r.buyer_name+'? Ngày đấu nối được ghi tại máy chủ theo giờ Việt Nam.',async()=>{
     const result=await request(()=>state.db.from('tp_records').update({status:'connected'}).eq('id',id).eq('status','pending').select('id').single());
     if(result){toast('Đã xác nhận đấu nối.');await reload()}
   });
 }
 if(action==='delete'){
  if(!isEditable(r))return;
  if(Number(r.paid_amount)>0)return toast('Hồ sơ đã thu tiền, không thể xóa để bảo toàn công nợ.',true);
  return confirmBox('Xóa hồ sơ','Xóa vĩnh viễn hồ sơ của '+r.buyer_name+' cùng giấy tờ đính kèm?',async()=>{
   try{
    if(await documents.removeAll(r)){
     toast('Đã xóa hồ sơ và giấy tờ.');await reload();return;
    }
   }catch(error){return fail(error)}
   const result=await request(()=>state.db.from('tp_records').delete().eq('id',id).select('id').single());
   if(result){toast('Đã xóa hồ sơ và giấy tờ.');await reload()}
  });
 }
}
async function loadAdminAccounts(){
 if(!isAdmin()||state.view!=='team')return;
 const userId=state.user.id,container=document.createElement('section');
 container.className='panel';container.id='tpAdminPanel';
 container.innerHTML='<div class="panel-head"><div><h3>Quản trị tài khoản</h3><p>Chỉ Admin cấp quyền trưởng nhóm. Tài khoản đã được duyệt có thể tạo nhóm riêng.</p></div></div><div id="tpAdminAccounts">Đang tải…</div>';
 $('tpAdminPanel')?.remove();$('pageBody').append(container);
 const result=await request(()=>state.db.rpc('tp_admin_accounts'));
 if(!isAdmin()||state.user?.id!==userId||state.view!=='team'||!container.isConnected)return;
 const list=container.querySelector('#tpAdminAccounts');if(!result){list.textContent='Không tải được danh sách tài khoản.';return}
 list.innerHTML=(result.data||[]).map(u=>{
  const role=u.is_admin?'Admin':u.role==='leader'?'Trưởng nhóm':u.role==='collaborator'?'CTV':u.approved?'Đã cấp quyền trưởng nhóm':u.verified?'Chưa có quyền':'Chưa xác minh email';
  const grant=u.verified&&!u.role&&!u.approved&&!u.is_admin?'<button type="button" class="btn sm primary" data-action="grant-leader" data-id="'+E(u.user_id)+'" data-label="'+E(u.email)+'">Cấp quyền trưởng nhóm</button>':'';
  return '<div class="summary-line"><div><strong>'+E(u.email)+'</strong>'+(u.group_name?'<p class="small-note">'+E(u.group_name)+'</p>':'')+'</div><div class="action-bar"><span class="pill '+(u.role==='leader'||u.approved||u.is_admin?'done':'neutral')+'">'+E(role)+'</span>'+grant+'</div></div>';
 }).join('')||'<div class="empty">Chưa có tài khoản.</div>';
}
function grantLeader(id,email){
 if(!isAdmin())return;
 confirmBox('Cấp quyền trưởng nhóm','Cho phép '+email+' tạo và quản lý nhóm riêng? Không cấp quyền Admin hoặc quyền xem nhóm khác.',async()=>{
  if(!isAdmin())return;
  const result=await request(()=>state.db.rpc('tp_admin_grant_leader',{p_user_id:id}));
  if(result){toast('Đã cấp quyền trưởng nhóm.');await loadAdminAccounts()}
 });
}
async function makeGroup(ev){
 ev.preventDefault();if(!state.canCreateGroup)return toast('Cần Admin cấp quyền trưởng nhóm.',true);const name=ev.currentTarget.elements.namedItem('name').value.trim();if(!name)return;
 const result=await request(()=>state.db.from('tp_groups').insert({name,owner_id:state.user.id}));
 if(result){toast('Đã tạo nhóm.');await reload()}
}
async function makeInvite(ev){
 ev.preventDefault();if(!isLeader())return;
 const email=ev.currentTarget.elements.namedItem('email').value.trim().toLowerCase();
 const result=await request(()=>state.db.from('tp_invites').insert({group_id:state.group.id,email,created_by:state.user.id}).select('id').single());
 if(result){toast('Đã tạo lời mời. CTV đăng nhập bằng email này để nhận lời mời.');await reload()}
}
async function acceptInvite(id){
 const result=await request(()=>state.db.rpc('tp_accept_invite',{p_invite_id:id}));
 if(result){toast('Đã tham gia nhóm.');await reload()}
}
function revokeInvite(id,email){
 if(!isLeader())return;
 confirmBox('Thu hồi lời mời','Thu hồi lời mời gửi tới '+email+'?',async()=>{
  const result=await request(()=>state.db.rpc('tp_revoke_invite',{p_invite_id:id}));
  if(result){toast('Đã thu hồi lời mời.');await reload()}
 });
}
async function issueMemberPassword(id){
 if(!isLeader())return;
 const member=state.members.find(m=>m.user_id===id&&m.role==='collaborator');
 if(!member)return;
 try{
  const available=await temporaryPasswordRequest(state.db.auth);
  if(!available.ok)return toast('Cấp mật khẩu tạm chưa được kích hoạt trên máy chủ.',true);
  passwords.giveTemporaryPassword(member);
 }catch{
  toast('Chưa kết nối được dịch vụ mật khẩu. Vui lòng thử lại.',true);
 }
}
function removeMember(userId,email){
 if(!isLeader())return;
 confirmBox('Gỡ cộng tác viên','Gỡ '+email+' khỏi nhóm? Hồ sơ CTV đã gửi vẫn được giữ lại trong nhóm.',async()=>{
  const result=await request(()=>state.db.rpc('tp_remove_member',{p_user_id:userId}));
  if(result){toast('Đã gỡ cộng tác viên.');await reload()}
 });
}
// The member's own comparison signature (Cấu hình chữ ký). PDF nhanh (same-origin frame) reads it here.
const signature=createSignatureStore({getDb:()=>state.db});
window.TP_SIGNATURE=Object.freeze({get:()=>state.user?signature.get():Promise.resolve(null)});
const profile=createSettings({signature,head,toast,fail,openSignature:()=>switchView('settings')});
const documents=createDocumentManager({getDb:()=>state.db,isEditable,toast,fail,confirmBox,getSignature:()=>signature.get({fresh:true}),canStage:()=>!recordSaving&&!customerBusy,onDraftChanged:kind=>{if(kind.startsWith('cccd_')||recordOcrBusy)scheduleRecordOcr()}});
const mySign=createMySign({
 getContext:()=>({db:state.db,user:state.user,group:state.group,active:state.view==='mysign'&&Boolean(state.group)}),
 documents,request,head,E,toast,fail,confirmBox
});
// One sidebar state controller; no auth or data requests.
const sidebarMedia=matchMedia('(max-width:780px)');
let desktopSidebarOpen=true;
try{desktopSidebarOpen=localStorage.getItem('tp-office-sidebar')!=='collapsed'}catch{}
function setSidebarExpanded(expanded,{remember=true,restoreFocus=false}={}){
 const mobile=sidebarMedia.matches,open=Boolean(expanded),app=$('appPage'),side=$('appSidebar'),edge=$('tpSidebarEdge'),trigger=$('tpSidebarTrigger');
 app.dataset.sidebar=open?'expanded':'collapsed';
 for(const control of [edge,trigger]){
  control.setAttribute('aria-expanded',String(open));
  control.setAttribute('aria-label',open?'Thu gọn menu':'Mở menu');
  control.title=open?'Thu gọn menu':'Mở menu';
 }
 $('tpSidebarBackdrop').hidden=!mobile||!open;
 side.inert=mobile&&!open;
 if(!mobile&&remember){desktopSidebarOpen=open;try{localStorage.setItem('tp-office-sidebar',open?'expanded':'collapsed')}catch{}}
 if(restoreFocus&&mobile&&!open&&!app.hidden)trigger.focus();
}
function bindSidebar(){
 const toggle=()=>setSidebarExpanded($('appPage').dataset.sidebar!=='expanded',{restoreFocus:true});
 $('tpSidebarEdge').addEventListener('click',toggle);
 $('tpSidebarTrigger').addEventListener('click',()=>{setSidebarExpanded(true);$('tpSidebarEdge').focus()});
 $('tpSidebarBackdrop').addEventListener('click',()=>setSidebarExpanded(false,{restoreFocus:true}));
 $('mobileLogout').addEventListener('click',()=>$('logoutBtn').click());
 document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&sidebarMedia.matches&&$('appPage').dataset.sidebar==='expanded'&&!$('appPage').hidden&&!document.querySelector('dialog[open]'))setSidebarExpanded(false,{restoreFocus:true})});
 sidebarMedia.addEventListener('change',()=>setSidebarExpanded(!sidebarMedia.matches&&desktopSidebarOpen,{remember:false}));
 setSidebarExpanded(!sidebarMedia.matches&&desktopSidebarOpen,{remember:false});
}
let moneyTarget=null,moneyBusy=false;
function openMoney(kind,id,max,title){
 if(moneyBusy||!Number.isSafeInteger(Number(max))||Number(max)<=0)return;
 moneyTarget={kind,id,max:Number(max),user:state.user.id,group:state.group.id,operation:crypto.randomUUID(),lastAmount:null};
 $('moneyTitle').textContent=title;$('moneyLimit').textContent=(kind==='payment'?'Khách còn nợ: ':'Còn có thể bàn giao: ')+money(max);
 $('moneyAmount').max=String(max);$('moneyAmount').value=String(max);
 $('moneyHint').textContent=kind==='payment'?'Chỉ ghi nhận số tiền thực tế đã nhận từ khách.':isLeader()?'Xác nhận số tiền đã nhận từ CTV.':'Yêu cầu sẽ chờ trưởng nhóm xác nhận đã nhận tiền.';
 $('moneyDialog').showModal();
}
function openHandoverMoney(id){
 const row=state.handoverAvailable.find(r=>r.collector_id===id);
 if(row&&(isLeader()||id===state.user?.id))openMoney('handover',id,row.available,'Bàn giao công nợ');
}
async function submitMoney(ev){
 ev.preventDefault();const target=moneyTarget;
 if(moneyBusy||!target||target.user!==state.user?.id||target.group!==state.group?.id)return;
 const amount=Number($('moneyAmount').value);
 if(!Number.isSafeInteger(amount)||amount<1||amount>target.max)return toast('Số tiền không hợp lệ.',true);
 if(target.lastAmount!==null&&target.lastAmount!==amount)target.operation=crypto.randomUUID();
 target.lastAmount=amount;moneyBusy=true;$('moneySave').disabled=true;$('moneyCancel').disabled=true;
 try{
  const params=target.kind==='payment'?{p_operation:target.operation,p_record:target.id,p_amount:amount}:{p_operation:target.operation,p_collector:target.id,p_amount:amount};
  const result=await request(()=>state.db.rpc(target.kind==='payment'?'tp_record_payment':'tp_request_handover',params));
  if(!result)return;
  $('moneyDialog').close();moneyTarget=null;
  toast(target.kind==='payment'?'Đã ghi nhận thanh toán.':isLeader()?'Đã xác nhận bàn giao.':'Đã gửi yêu cầu bàn giao.');
  await reload();
 }finally{moneyBusy=false;$('moneySave').disabled=false;$('moneyCancel').disabled=false}
}
function decideHandover(id,accept){
 if(!isLeader())return;
 const row=state.handoverHistory.find(x=>x.id===id&&x.status==='pending');if(!row)return;
 confirmBox(accept?'Xác nhận đã nhận tiền':'Từ chối bàn giao',(accept?'Đã nhận thực tế ':'Từ chối yêu cầu ')+money(row.amount)+' từ '+row.collector_email+'?',async()=>{
  const result=await request(()=>state.db.rpc('tp_decide_handover',{p_operation:id,p_accept:accept}));
  if(result){toast(accept?'Đã ghi nhận bàn giao.':'Đã từ chối yêu cầu.');await reload()}
 });
}
function bind(){
 documents.bind();bindSidebar();
 $('moneyForm').addEventListener('submit',submitMoney);
 $('moneyAll').addEventListener('click',()=>{if(moneyTarget&&!moneyBusy)$('moneyAmount').value=String(moneyTarget.max)});
 $('moneyCancel').addEventListener('click',()=>{if(!moneyBusy)$('moneyDialog').close()});
 $('moneyDialog').addEventListener('cancel',e=>{if(moneyBusy)e.preventDefault()});
 $('collectorField').addEventListener('change',updateHandedField);
 $('authMode').addEventListener('click',()=>{
  state.authMode=state.authMode==='login'?'register':'login';
  $('authTitle').textContent=state.authMode==='login'?'Đăng nhập':'Đăng ký';
  $('authSubmit').textContent=state.authMode==='login'?'Đăng nhập':'Tạo tài khoản';
  $('forgotPassword').hidden=state.authMode!=='login';
  $('authForm').elements.namedItem('password').autocomplete=state.authMode==='login'?'current-password':'new-password';
  $('authMode').textContent=state.authMode==='login'?'Chưa có tài khoản? Đăng ký':'Đã có tài khoản? Đăng nhập';
  $('authHint').textContent=configured?'':$('authHint').textContent;
 });
 $('authForm').addEventListener('submit',async ev=>{
  ev.preventDefault();if(!state.db)return;
  const fd=new FormData(ev.currentTarget),email=String(fd.get('email')).trim().toLowerCase(),password=String(fd.get('password'));
  const b=$('authSubmit');b.disabled=true;
  const result=await request(()=>state.authMode==='login'?state.db.auth.signInWithPassword({email,password}):state.db.auth.signUp({email,password,options:{emailRedirectTo:location.origin+'/tp/'}}));
  b.disabled=false;
  if(!result)return;
  if(state.authMode==='register'&&!result.data.session){toast('Đăng ký thành công. Kiểm tra email để xác nhận tài khoản.');$('authHint').textContent='Vui lòng xác nhận địa chỉ email trước khi đăng nhập.';return}
  await reload();
 });
 $('logoutBtn').addEventListener('click',async()=>{const result=await state.db.auth.signOut({scope:'local'});if(result.error)return fail(result.error);clearTimeout(authCheckTimer);showAuth()});
 $('sideNav').addEventListener('click',ev=>{const item=ev.target.closest('[data-view]');if(item&&!item.disabled){switchView(item.dataset.view);if(sidebarMedia.matches)setSidebarExpanded(false,{restoreFocus:true})}});
 $('pageBody').addEventListener('click',ev=>{
  const view=ev.target.closest('[data-view]');if(view)return switchView(view.dataset.view);
  const pg=ev.target.closest('[data-page-key]');if(pg){if(pg.disabled)return;const key=pg.dataset.pageKey;if(['tax','debt','expiry'].includes(key)){state.pages[key]=Number(pg.dataset.page);if(key==='tax')refreshTaxPage();else if(key==='debt')$('debtList').innerHTML=debtTable();else expiry()}return}
  const btn=ev.target.closest('[data-action]');if(!btn)return;
  if(btn.dataset.action==='handover-money')return openHandoverMoney(btn.dataset.id);
  if(btn.dataset.action==='handover-accept'||btn.dataset.action==='handover-reject')return decideHandover(btn.dataset.id,btn.dataset.action==='handover-accept');
  if(btn.dataset.action==='new')return openRecord();
  if(btn.dataset.action==='new-for-customer'){const r=state.records.find(x=>x.id===btn.dataset.id);if(!r)return;return openRecord(null,{packageFor:r})}
  if(btn.dataset.action==='grant-leader')return grantLeader(btn.dataset.id,btn.dataset.label);
  if(btn.dataset.action==='accept')return acceptInvite(btn.dataset.id);
  if(btn.dataset.action==='revoke-invite')return revokeInvite(btn.dataset.id,btn.dataset.label);
  if(btn.dataset.action==='issue-member-password')return issueMemberPassword(btn.dataset.id);
  if(btn.dataset.action==='remove-member')return removeMember(btn.dataset.id,btn.dataset.label);
  actionRecord(btn.dataset.action,btn.dataset.id,btn.dataset.kind);
 });
 $('pageHead').addEventListener('click',ev=>{if(ev.target.closest('[data-action="new"]'))openRecord()});
 $('pageBody').addEventListener('input',ev=>{if(ev.target.id==='debtSearch'){state.filters.debtSearch=ev.target.value;state.pages.debt=1;$('debtList').innerHTML=debtTable();return}if(ev.target.id==='taxSearch'){state.filters.search=ev.target.value;refreshTaxPage(true)}});
 $('pageBody').addEventListener('change',ev=>{if(ev.target.id==='debtCustomer'){state.filters.debtCustomer=ev.target.value;state.pages.debt=1;$('debtList').innerHTML=debtTable();return}if(ev.target.id==='filterProduct')state.filters.product=ev.target.value;else if(ev.target.id==='filterStatus')state.filters.status=ev.target.value;else if(ev.target.id==='filterTax')state.filters.mst=ev.target.value;else if(ev.target.id==='filterBefore')state.filters.before=ev.target.value;else return;refreshTaxPage(true)});
 $('pageBody').addEventListener('submit',ev=>{if(ev.target.id==='createGroupForm')makeGroup(ev);if(ev.target.id==='inviteForm')makeInvite(ev)});
 $('recordForm').addEventListener('invalid',ev=>{if($('customerInfo').contains(ev.target))$('customerInfo').open=true},true);
 $('recordForm').addEventListener('submit',saveRecord);
 $('recordOcrRead').addEventListener('click',()=>void readRecordCccd());
 $('customerFind').addEventListener('click',()=>{if(!recordSaving)void findCustomer()});
 $('customerQuery').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(!recordSaving)void findCustomer()}});
 $('customerResults').addEventListener('click',e=>{const b=e.target.closest('[data-customer-index]');if(b&&!recordSaving)void selectCustomer(Number(b.dataset.customerIndex))});
 $('recordForm').addEventListener('input',e=>{if(['cccd','mst'].includes(e.target.name)&&reuseCustomer)clearCustomerReuse()});
 $('recordDialog').addEventListener('close',()=>{resetCustomerLookup();$('saveRecord').disabled=false});
 $('productField').addEventListener('change',switchProduct);
 $('closeRecord').addEventListener('click',()=>$('recordDialog').close());
 $('cancelRecord').addEventListener('click',()=>$('recordDialog').close());
 $('confirmNo').addEventListener('click',()=>{$('confirmDialog').close();confirmAction=null});
 $('confirmYes').addEventListener('click',async()=>{const f=confirmAction;confirmAction=null;$('confirmDialog').close();if(f)try{await f()}catch(error){fail(error)}});
}
bind();
initializeEngine();
if(state.db){
 state.db.auth.onAuthStateChange(reconcileAuthEvent);
 passwords=bindPasswords({
  auth:state.db.auth,
  newAuth:()=>createClient(cf.url,cf.publishableKey,{
   auth:{storageKey:'tp-office-password',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  }).auth,
  getUser:()=>state.user,
  toast
 });
 window.addEventListener('hashchange',()=>void passwords.acceptRecoveryLink());
 showPendingShell();
 void bounded(passwords.acceptRecoveryLink()).catch(fail).finally(reload);
}else{finishBoot();$('forgotPassword').disabled=true;$('authPage').hidden=false;}
