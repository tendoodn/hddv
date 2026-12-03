/* AutoTax Chia sẻ MST v1: new independent component.
 * No consumption histories, invoice quota sharing or legacy group RPCs.
 */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const client=window.AutoTaxSharedClient;
 const panel=$('autotaxSharePanel'),tab=$('atShareTab');
 if(!client||!panel||!tab)return;
 const element=(tag,txt,cls)=>{
  const el=document.createElement(tag);if(txt!=null)el.textContent=String(txt);
  if(cls)el.className=cls;return el;
 };
 const rpc=async(fn,args)=>{
  const {data,error}=await client.rpc(fn,args);
  if(error)throw error;
  return data;
 };
 const message=(text,bad=false)=>{
  const el=$('atShareNotice');el.hidden=!text;el.textContent=text||'';
  el.classList.toggle('error',bad);
 };
 const run=async task=>{try{await task()}catch(error){message(String(error?.message||error),true)}};
 let userId='',capacity=0,groups=[],active='',currentMember=null;
 let refreshSequence=0,detailsSequence=0,grantSequence=0,renderSignature='';
 let refreshFlight=null,refreshScheduled=false,authOwner='',renderedFree=null;
 let ready=false,requestedShare=false;
 const details=$('atShareDetails'),dialog=$('atShareMstDialog');
 // Search is presentation-only: keep every checkbox in the form so hidden
 // selected MSTs are still included in the existing save operation.
 const shareChoices=$('atShareMstChoices');
 const shareSearch=element('input');
 shareSearch.id='atShareMstSearch';shareSearch.type='search';
 shareSearch.placeholder='Tìm MST hoặc tên hồ sơ';shareSearch.autocomplete='off';
 shareSearch.setAttribute('aria-label','Tìm nhanh MST hoặc tên hồ sơ chia sẻ');
 shareSearch.setAttribute('aria-controls','atShareMstChoices');
 const shareSearchStatus=element('p','Không tìm thấy MST phù hợp.','muted');
 shareSearchStatus.id='atShareMstSearchStatus';shareSearchStatus.hidden=true;
 shareSearchStatus.setAttribute('role','status');
 shareChoices.before(shareSearch);shareChoices.after(shareSearchStatus);
 const foldSearch=value=>String(value||'').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').trim();
 const filterShareChoices=()=>{
  const query=foldSearch(shareSearch.value);
  const terms=query.split(/\s+/).filter(Boolean);
  const numeric=/^[\d\s.-]+$/.test(query)?query.replace(/\D/g,''):'';
  const rows=[...shareChoices.querySelectorAll('label')];
  let visible=0;
  for(const row of rows){
   const mst=row.querySelector('input').value;
   const matches=numeric?mst.includes(numeric):terms.every(term=>foldSearch(row.textContent).includes(term));
   row.hidden=!matches;if(matches)visible++;
  }
  shareSearchStatus.hidden=!query||!rows.length||visible>0;
 };
 shareSearch.addEventListener('input',filterShareChoices);
 shareSearch.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!event.isComposing)event.preventDefault();
 });
 // Invitations must remain actionable even if the invited member owns no MST package.
 // The Chia sẻ MST tab itself stays hidden unless that member purchases an MST package.
 const basicInvites=document.createElement('div');
 basicInvites.id='atShareBasicInvitations';
 basicInvites.setAttribute('aria-live','polite');
 basicInvites.hidden=true;
 $('autotaxAccountSummary')?.append(basicInvites);

 const free=()=>window.AutoTaxAccountIsFree?.()===true;
 const paid=()=>window.AutoTaxAccountRequirePaid?.()===true;
 const selectedGroup=()=>groups.find(g=>g.id===active);
 const owner=g=>g?.owner_id===userId;
 const setView=open=>{
  requestedShare=Boolean(open);
  if(!open)grantSequence++;
  const unavailable=$('atShareUnavailable');
  if(unavailable)unavailable.hidden=true;
  const dashboard=$('dashboard');if(!dashboard||dashboard.hidden)return;
  if(open&&!ready){
   // Parent iframe can request Share before Supabase returns entitlements.
   // Render stable loading text; resolve the request once, without click loops.
   dashboard.classList.add('autotax-share-active');
   panel.hidden=false;
   message('Đang kiểm tra quyền Chia sẻ MST…');
   return;
  }
  if(open&&capacity<1&&!free()){
   requestedShare=false;panel.hidden=true;
   if(unavailable)unavailable.hidden=false;
   dashboard.classList.remove('autotax-share-active');
   message('Chỉ tài khoản có gói MST còn hiệu lực được sử dụng mục Chia sẻ MST.',true);
   return;
  }
  dashboard.classList.toggle('autotax-share-active',open);
  panel.hidden=!open;
  tab.classList.toggle('is-active',open);
  $('autotaxBasicTab')?.classList.toggle('is-active',!open);
  tab.setAttribute('aria-selected',String(open));
  $('autotaxBasicTab')?.setAttribute('aria-selected',String(!open));
  if(open)message('');
 };
 const notifyShareChanged=()=>{
  document.dispatchEvent(new CustomEvent('autotax-share-msts-changed'));
  if(window.parent!==window)window.parent.postMessage({type:'autotax:share-refresh'},location.origin);
 };
 const closeDialog=()=>{grantSequence++;if(dialog?.open)dialog.close();currentMember=null};
 const putGroups=()=>{
  renderedFree=free();
  const container=$('atShareGroups');container.replaceChildren();
  const count=groups.filter(owner).length;
  $('atShareCount').textContent=count+' / 50 nhóm';
  $('atShareNew').disabled=!free()&&(capacity<1||count>=50);
  for(const group of groups){
   if(group.status==='invited'&&!owner(group))continue;
   const expanded=group.id===active&&!details.hidden;
   const role=owner(group)?'Trưởng nhóm':'Thành viên';
   const btn=element('button',null,'autotax-share-group');
   btn.append(element('span',group.name,'at-share-group-name'),element('span',role,'at-share-group-role'));
   btn.setAttribute('data-share-role',owner(group)?'owner':'member');
   btn.setAttribute('aria-label',group.name+' · '+role);
   btn.type='button';btn.classList.toggle('is-open',expanded);
   btn.setAttribute('aria-expanded',String(expanded));btn.setAttribute('aria-controls','atShareDetails');
   btn.addEventListener('click',()=>void run(async()=>{
    if(expanded){active='';details.hidden=true;closeDialog();putGroups();return}
    active=group.id;await openGroup();putGroups();
   }));
   container.append(btn);
  }
  if(!container.children.length)container.append(element('p','Chưa có nhóm chia sẻ MST.','muted'));
  const invites=$('atShareInvitations');invites.replaceChildren();
  basicInvites.replaceChildren();
  for(const group of groups.filter(g=>!owner(g)&&g.status==='invited')){
   const row=element('div',null,'notice');
   row.append(element('span','Lời mời tham gia '+group.name+' '));
   const accept=element('button','Chấp nhận');accept.type='button';
   accept.addEventListener('click',()=>void run(async()=>{
    await rpc('autotax_share_accept_v1',{p_group:group.id});
    message('Đã tham gia nhóm '+group.name);await refresh();notifyShareChanged();
   }));
   row.append(accept);
   const destination=capacity>0?invites:basicInvites;
   destination.append(row);
  }
  basicInvites.hidden=!basicInvites.childElementCount;
 };
 const grantDialog=async member=>{
  if(!paid())return;
  const group=selectedGroup();if(!owner(group))return;
  const requestingOwner=userId,requestingGroup=active,request=++grantSequence;
  const {data,error}=await client.from('addon_mst_assignments').select('mst,display_name,mst_allowed').eq('user_id',requestingOwner);
  if(request!==grantSequence||userId!==requestingOwner||active!==requestingGroup||!requestedShare)return;
  if(error)throw error;
  currentMember=member;
  $('atShareMstTitle').textContent='Quản lý MST chia sẻ · '+(member.display_name||member.email||'Thành viên');
  const choices=$('atShareMstChoices');choices.replaceChildren();
  const already=new Set(member.shared_msts||[]);
  for(const item of (data||[]).filter(m=>m.mst_allowed===true)){
   const label=element('label');
   const input=element('input');input.type='checkbox';input.value=item.mst;input.checked=already.has(item.mst);
   label.append(input,element('span',item.mst+(item.display_name?' · '+item.display_name:'')));
   choices.append(label);
  }
  if(!choices.children.length)choices.append(element('p','Hãy cấp quyền MST cho hồ sơ của trưởng nhóm trước.','muted'));
  shareSearch.value='';filterShareChoices();
  $('atShareMstStatus').hidden=true;dialog.showModal();
 };
 async function openGroup(){
  const group=selectedGroup();if(!group)return;
  const ticket=++detailsSequence;
  details.hidden=false;
  $('atShareGroupTitle').textContent=group.name;
  $('atShareGroupRole').textContent=owner(group)?'Bạn là trưởng nhóm':'Bạn là thành viên';
  $('atShareMemberCount').textContent='Đang tải…';
  $('atShareInvite').hidden=!owner(group);
  $('atShareLeave').hidden=owner(group);
  $('atShareDelete').hidden=!owner(group);
  const rows=$('atShareMemberRows');rows.replaceChildren();
  const people=await rpc('autotax_share_members_list_v1',{p_group:group.id});
  if(ticket!==detailsSequence||details.hidden||active!==group.id)return;
  $('atShareMemberCount').textContent=(people||[]).length+' thành viên';
  for(const p of people||[]){
   const row=element('tr');row.setAttribute('role','row');
   const name=element('td',p.display_name||'Thành viên','at-share-member-name');
   const email=element('td',owner(group)?(p.email||'—'):'—','at-share-member-email');
   name.setAttribute('role','cell');email.setAttribute('role','cell');
   row.append(name,email);
   const grant=element('td',null,'at-share-member-grant');grant.setAttribute('role','cell');
   if(owner(group)){
    const gear=element('button','⚙︎','autotax-share-gear');
    gear.type='button';gear.title='Chỉ quản lý MST được chia sẻ';
    gear.setAttribute('aria-label','Chọn MST chia sẻ cho '+(p.display_name||p.email));
    gear.addEventListener('click',()=>void run(()=>grantDialog(p)));
    const box=element('div',null,'at-share-grant-control');
    if(Array.isArray(p.shared_msts)){
     const count=p.shared_msts.length;
     const pending=p.status==='invited';
     const state=element('span',pending?'Chờ chấp nhận':count?'Đã cấp quyền gói MST':'Chưa cấp quyền','at-share-grant-state');
     state.setAttribute('data-state',pending?'pending':count?'granted':'empty');
     const label=element('div',null,'at-share-grant-label');label.append(state);
     if(count)label.append(element('small',count+' MST','at-share-grant-count'));
     box.append(label);
    }
    box.append(gear);grant.append(box);
   }else grant.textContent=(p.user_id===userId?(p.shared_msts||[]).join(', '):'')||'—';
   row.append(grant);
   const action=element('td',null,'at-share-member-action');action.setAttribute('role','cell');
   if(owner(group)){
    const remove=element('button','Xóa thành viên','secondary at-share-danger');remove.type='button';
    remove.addEventListener('click',()=>void run(async()=>{
     if(!confirm('Thu hồi toàn bộ quyền MST của thành viên này?'))return;
     await rpc('autotax_share_remove_v1',{p_group:group.id,p_user:p.user_id});
     await openGroup();notifyShareChanged();
    }));
    action.append(remove);
   }
   row.append(action);rows.append(row);
  }
  if(!rows.children.length){
   const row=element('tr'),td=element('td','Chưa có thành viên.','muted at-share-empty');
   row.setAttribute('role','row');td.setAttribute('role','cell');td.colSpan=4;row.append(td);rows.append(row);
  }
 }
 function scheduleRefresh(){
  if(refreshScheduled)return;
  refreshScheduled=true;
  queueMicrotask(()=>{
   refreshScheduled=false;
   if(refreshFlight)return;
   const flight=run(refresh);
   refreshFlight=flight;
   void flight.finally(()=>{
    if(refreshFlight!==flight)return;
    refreshFlight=null;
   });
  });
 }
 async function refresh(){
  const req=++refreshSequence;
  const auth=await client.auth.getSession();
  if(req!==refreshSequence)return;
  const id=auth.data?.session?.user?.id||'';
  if(!id){
   // A temporarily empty session during token restoration is not sign-out.
   // Preserve the pending share request; the SIGNED_IN event retries it.
   if(requestedShare&&!ready)message('Đang xác minh phiên Chia sẻ MST…');
   return;
  }
  if(authOwner&&authOwner!==id)return;
  authOwner=id;
  let ownCapacity=null;
  try{ownCapacity=window.parent.WebInvoiceApp?.getOwnMstShareCapacity?.(id);}catch{}
  const [cap,grp]=await Promise.all([
   Number.isSafeInteger(ownCapacity)?{data:ownCapacity}:client.rpc('autotax_share_capacity_v1'),
   client.rpc('autotax_share_groups_list_v1')
  ]);
  if(req!==refreshSequence)return;
  if(cap.error)throw cap.error;
  if(grp.error)throw grp.error;
  const newCapacity=Number(cap.data||0);
  const newGroups=Array.isArray(grp.data)?grp.data:[];
  // Reordering server rows or refreshing a personal MST catalog must not
  // replace group buttons while a member is clicking them.
  const normalizedGroups=newGroups.map(g=>({
   id:g.id,name:g.name,owner_id:g.owner_id,status:g.status,
   shared_msts:[...(g.shared_msts||[])].sort()
  })).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
  const signature=JSON.stringify([id,newCapacity,normalizedGroups]);
  const readyBefore=ready;
  const changed=!ready||signature!==renderSignature;
  if(userId&&userId!==id){active='';details.hidden=true;closeDialog();}
  userId=id;capacity=newCapacity;groups=newGroups;
  renderSignature=signature;ready=true;
  tab.hidden=capacity<=0&&!free();
  if(capacity<=0){details.hidden=true;active='';}
  if(changed)putGroups(); // Preserve live buttons on identical refreshes.
  if(requestedShare&&(!readyBefore||changed))setView(true);
  if(changed&&active&&groups.some(g=>g.id===active)&&!details.hidden)await openGroup();
 }
 const passwordDialog=mst=>new Promise(resolve=>{
  const dlg=element('dialog');dlg.className='autotax-signup-dialog';
  const form=element('form');form.method='dialog';
  const label=element('label','Mật khẩu cổng Thuế của MST '+mst);
  const input=element('input');input.type='password';input.maxLength=256;input.required=true;
  input.autocomplete='off';label.append(input);
  const actions=element('div',null,'actions');
  const yes=element('button','Cấp mật khẩu');yes.type='submit';
  const no=element('button','Bỏ qua','secondary');no.type='button';
  no.addEventListener('click',()=>dlg.close('cancel'));
  actions.append(yes,no);form.append(label,actions);dlg.append(form);document.body.append(dlg);
  let password=null;
  form.addEventListener('submit',event=>{
   event.preventDefault();if(!input.value)return;
   password=input.value;input.value='';dlg.close('save');
  });
  dlg.addEventListener('close',()=>{dlg.remove();resolve(password)},{once:true});
  dlg.showModal();input.focus();
 });
 async function writePasswords(group,msts){
  const missing=await rpc('autotax_share_passwords_pending_v1');
  let skipped=0;
  for(const mst of msts.filter(x=>Array.isArray(missing)&&missing.includes(x))){
   let password=null;
   try{password=await window.AutoTaxProfileVault?.get?.(userId,mst)}catch{}
   if(!password)password=await passwordDialog(mst);
   if(!password){skipped++;continue}
   await rpc('autotax_share_password_write_v1',{
    p_group:group,p_mst:mst,p_password:password
   });
  }
  return skipped;
 }
 $('autotaxBasicTab')?.addEventListener('click',()=>setView(false));
 tab.addEventListener('click',()=>setView(true));
 // Parent navigation is a state event, not click() on an invisible tab.
 document.addEventListener('autotax:account-panel-change',event=>{
  setView(event.detail?.panel==='share');
 });
 window.addEventListener('message',event=>{if(event.source!==window.parent||event.origin!==location.origin||event.data?.type!=='autotax:account-tier-changed')return;tab.hidden=capacity<=0&&!free();if(ready&&renderedFree!==free()){putGroups();if(requestedShare)setView(true);}});
 $('atShareRefresh').addEventListener('click',()=>void run(refresh));
 $('atShareNew').addEventListener('click',()=>{
  if(!paid())return;
  if(capacity<1){message('Cần gói MST còn hiệu lực.',true);return}
  $('atShareCreate').hidden=false;$('atShareName').focus();
 });
 $('atShareCancel').addEventListener('click',()=>{$('atShareCreate').hidden=true});
 $('atShareCreate').addEventListener('submit',event=>{
  event.preventDefault();if(!paid())return;void run(async()=>{
   const id=await rpc('autotax_share_create_v1',{p_name:$('atShareName').value.trim()});
   $('atShareName').value='';$('atShareCreate').hidden=true;
   message('Đã tạo nhóm chia sẻ MST.');await refresh();active=id;await openGroup();putGroups();
  });
 });
 $('atShareInvite').addEventListener('submit',event=>{
  event.preventDefault();if(!paid())return;void run(async()=>{
   await rpc('autotax_share_invite_v1',{p_group:active,p_email:$('atShareInviteEmail').value.trim()});
   $('atShareInviteEmail').value='';message('Đã gửi lời mời tham gia nhóm.');await openGroup();
  });
 });
 $('atShareLeave').addEventListener('click',()=>void run(async()=>{
  if(!confirm('Rời nhóm và thu hồi quyền MST chia sẻ?'))return;
  await rpc('autotax_share_leave_v1',{p_group:active});
  active='';details.hidden=true;await refresh();notifyShareChanged();
 }));
 $('atShareDelete').addEventListener('click',()=>void run(async()=>{
  if(!confirm('Xóa vĩnh viễn nhóm chia sẻ MST và mọi quyền thành viên?'))return;
  await rpc('autotax_share_delete_v1',{p_group:active});
  active='';details.hidden=true;await refresh();notifyShareChanged();
 }));
 $('atShareMstClose').addEventListener('click',closeDialog);
 $('atShareMstForm').addEventListener('submit',event=>{
  event.preventDefault();if(!paid()||!currentMember||!active)return;
  void run(async()=>{
   const save=$('atShareMstSave');save.disabled=true;
   try{
    const msts=[...$('atShareMstChoices').querySelectorAll('input:checked')].map(x=>x.value);
    const saved=await rpc('autotax_share_set_msts_v1',{
     p_group:active,p_user:currentMember.user_id,p_msts:msts
    });
    if(!saved)throw Error('Không lưu được quyền MST.');
    const group=active;
    closeDialog();await openGroup();
    const skipped=await writePasswords(group,msts);
    message(skipped?'Đã lưu MST nhưng có '+skipped+' mật khẩu chưa chia sẻ.':'Đã lưu MST chia sẻ.');
    notifyShareChanged();
   }finally{save.disabled=false}
  });
 });
 document.addEventListener('autotax-web-account-ready',scheduleRefresh);
 document.addEventListener('autotax-web-user-ready',scheduleRefresh);
 function resetShareOwner(preserveView=false){
  refreshSequence++;detailsSequence++;renderSignature='';refreshFlight=null;authOwner='';renderedFree=null;
  ready=false;if(!preserveView)requestedShare=false;
  userId='';groups=[];capacity=0;active='';
  closeDialog();details.hidden=true;tab.hidden=true;panel.hidden=true;
  $('atShareGroups').replaceChildren();$('atShareMemberRows').replaceChildren();
  $('atShareInvitations').replaceChildren();$('atShareMstChoices').replaceChildren();
  basicInvites.hidden=true;basicInvites.replaceChildren();
  if(requestedShare)setView(true);
 }
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'){
   resetShareOwner();
  }else if(['SIGNED_IN','INITIAL_SESSION','TOKEN_REFRESHED','USER_UPDATED'].includes(event)){
   // Initial session restoration can complete without a SIGNED_IN event.
   const nextOwner=session?.user?.id||'';
   if(nextOwner&&authOwner&&nextOwner!==authOwner)resetShareOwner(true);
   if(nextOwner)authOwner=nextOwner;
   scheduleRefresh();
  }
 });
 tab.hidden=true;scheduleRefresh();
})();
