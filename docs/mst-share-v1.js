/* AutoTax MST Sharing V1. No team consumption or quota-management UI.
 * Reuses authenticated server-side team membership, MST permission and vault
 * until old team/usage SQL can be safely migrated for all Web/Add-on clients. */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 const client=window.AutoTaxSharedClient;
 const panel=$('autotaxTeamPanel'),tab=$('autotaxTeamTab');
 if(!client||!panel||!tab)return;
 const make=(tag,value,cls)=>{
  const el=document.createElement(tag);
  if(value!=null)el.textContent=String(value);
  if(cls)el.className=cls;
  return el;
 };
 const rpc=async(name,args)=>{
  const {data,error}=await client.rpc(name,args);
  if(error)throw error;
  return data;
 };
 const failure=e=>String(e?.message||e||'Không rõ lỗi');
 const notice=(txt,bad=false)=>{
  const target=$('autotaxTeamMessage');
  target.hidden=!txt;target.textContent=txt||'';
  target.classList.toggle('error',bad);
 };
 const run=async(fn)=>{try{await fn()}catch(e){notice(failure(e),true)}};
 let userId='',groups=[],members=[],ownMsts=[],active='',person=null,capacity=0,sequence=0,lastRefresh=0;
 const detail=$('autotaxTeamDetail'),list=$('autotaxTeamList');
 const isOwner=group=>group?.owner_id===userId;
 const groupById=id=>groups.find(group=>group.id===id);
 const closePermissions=()=>{
  const dialog=$('autotaxTeamPermissionDialog');
  if(dialog?.open)dialog.close();
  person=null;
 };
 const tabSelect=share=>{
  const dashboard=$('dashboard');
  if(!dashboard||dashboard.hidden)return;
  dashboard.classList.toggle('autotax-team-active',share);
  panel.hidden=!share;
  $('autotaxBasicTab')?.classList.toggle('is-active',!share);
  tab.classList.toggle('is-active',share);
  $('autotaxBasicTab')?.setAttribute('aria-selected',String(!share));
  tab.setAttribute('aria-selected',String(share));
  if(share&&Date.now()-lastRefresh>45000)void refresh();
 };
 function groupButtons(){
  const mine=groups.filter(isOwner).length;
  $('autotaxTeamCount').textContent=mine+'/50 nhóm';
  $('autotaxTeamNew').disabled=mine>=50||capacity<=0;
  list.replaceChildren();$('autotaxTeamInvitations').replaceChildren();
  for(const group of groups){
   const owner=isOwner(group);
   const membership=members.find(m=>m.team_id===group.id&&m.user_id===userId);
   if(!owner&&membership?.status==='invited'){
    const line=make('div',null,'notice');
    line.append(make('span','Lời mời vào nhóm '+group.name+' '));
    const accept=make('button','Chấp nhận');
    accept.type='button';
    accept.addEventListener('click',()=>void run(async()=>{
     await rpc('autotax_team_accept_v118',{p_team:group.id});
     notice('Đã tham gia nhóm '+group.name);
     await refresh();
    }));
    line.append(accept);$('autotaxTeamInvitations').append(line);continue;
   }
   const expanded=active===group.id&&!detail.hidden;
   const button=make('button',group.name+' - '+(owner?'Trưởng nhóm':'Thành viên'),'secondary autotax-team-button');
   button.type='button';
   button.classList.toggle('is-active',expanded);
   button.setAttribute('aria-expanded',String(expanded));
   button.setAttribute('aria-controls','autotaxTeamDetail');
   button.addEventListener('click',()=>void run(async()=>{
    if(expanded){active='';detail.hidden=true;closePermissions();groupButtons();return}
    await showGroup(group.id);groupButtons();
   }));
   list.append(button);
  }
  if(!groups.length)list.append(make('p','Chưa có nhóm chia sẻ MST.','muted'));
 }
 function mstsForOwner(){
  return ownMsts.filter(m=>m?.mst);
 }
 const check=(mst,title,checked)=>{
  const label=make('label',null,'autotax-share-mst-check');
  const input=make('input');input.type='checkbox';input.value=mst;input.checked=checked;
  label.append(input,make('span',title));return label;
 };
 function showPermissions(member){
  person=member;
  const dialog=$('autotaxTeamPermissionDialog');
  $('autotaxTeamPermissionTitle').textContent='Chia sẻ MST · '+(member.display_name||member.email||'Thành viên');
  $('autotaxTeamPermissionHelp').textContent='Chỉ chọn các MST của trưởng nhóm được phép chia sẻ. Thành viên được sử dụng nhưng không được sửa hoặc thay mật khẩu MST.';
  const choices=$('autotaxTeamPermissionMsts');
  choices.replaceChildren();
  const assigned=new Set(Array.isArray(member.allowed_msts)?member.allowed_msts:[]);
  const avail=mstsForOwner();
  for(const item of avail)
   choices.append(check(item.mst,item.mst+(item.display_name?' · '+item.display_name:''),assigned.has(item.mst)));
  if(!avail.length)choices.append(make('p','Chưa có MST được cấp quyền trong tài khoản trưởng nhóm.','muted'));
  $('autotaxTeamPermissionStatus').hidden=true;
  dialog.showModal();
 }
 async function showGroup(id){
  const group=groupById(id);
  if(!group)return;
  const ticket=++sequence;active=id;
  detail.hidden=false;
  $('autotaxTeamDetailTitle').hidden=true;
  $('autotaxTeamInviteForm').hidden=!isOwner(group);
  $('autotaxTeamLeave').hidden=isOwner(group);
  const body=$('autotaxTeamMembersBody');body.replaceChildren();
  body.append(make('tr','Đang tải thành viên…'));
  const people=await rpc('autotax_team_people_v118',{p_team:id});
  if(ticket!==sequence||active!==id||detail.hidden)return;
  body.replaceChildren();
  for(const member of people||[]){
   const row=make('tr');
   row.append(make('td',member.display_name||'—'));
   if(isOwner(group)){
    row.append(make('td',member.email||'—'));
    const permissions=make('td');
    const gear=make('button','⚙','autotax-permission-gear');
    gear.type='button';gear.title='Quản lý MST chia sẻ';
    gear.setAttribute('aria-label','Quản lý MST chia sẻ cho '+(member.display_name||member.email));
    gear.addEventListener('click',()=>showPermissions(member));
    permissions.append(gear);row.append(permissions);
    const action=make('td');
    const remove=make('button','Xóa khỏi nhóm','secondary');
    remove.type='button';
    remove.addEventListener('click',()=>{
     if(!confirm('Xóa thành viên khỏi nhóm chia sẻ MST?'))return;
     void run(async()=>{
      await rpc('autotax_team_remove_v118',{p_team:id,p_user:member.user_id});
      notice('Đã thu hồi quyền nhóm của thành viên.');
      await showGroup(id);
     });
    });
    action.append(remove);row.append(action);
   }
   body.append(row);
  }
  if(!people?.length)body.append(make('tr','Nhóm chưa có thành viên.'));
  const headers=body.closest('table')?.querySelectorAll('thead th')||[];
  headers.forEach((th,i)=>{th.hidden=!isOwner(group)&&i!==0});
 }
 async function refresh(){
  const request=++sequence;
  const {data:{session}}=await client.auth.getSession();
  const id=session?.user?.id||'';
  if(!id){
   userId='';groups=[];members=[];active='';detail.hidden=true;tab.hidden=true;
   return;
  }
  const [gr,mb,ms,ent]=await Promise.all([
   client.from('autotax_teams_v118').select('id,name,owner_id,created_at').order('created_at'),
   client.from('autotax_team_members_v118').select('team_id,user_id,status').eq('user_id',id),
   client.from('addon_mst_assignments').select('mst,display_name,mst_allowed').eq('user_id',id),
   client.rpc('autotax_my_entitlements_v118')
  ]);
  if(request!==sequence)return;
  if(gr.error)throw gr.error;if(mb.error)throw mb.error;
  if(ent.error)throw ent.error;
  userId=id;groups=gr.data||[];members=mb.data||[];ownMsts=ms.data||[];
  capacity=Number(ent.data?.packages?.mst?.active_quantity||0);
  tab.hidden=capacity<=0;
  if(capacity<=0){detail.hidden=true;active='';}
  lastRefresh=Date.now();groupButtons();
  if(active&&groupById(active))await showGroup(active);
  else{detail.hidden=true;active=''}
 }
 // Use a private password dialog rather than a native browser prompt.
 const passwordDialog=mst=>new Promise(resolve=>{
  const dlg=document.createElement('dialog');
  dlg.className='autotax-signup-dialog';
  const form=make('form');form.method='dialog';
  const label=make('label','Mật khẩu HĐĐT của MST '+mst+' (để thành viên sử dụng)');
  const input=make('input');input.type='password';
  input.autocomplete='off';input.maxLength=256;input.required=true;
  label.append(input);
  const hint=make('p','Mật khẩu được mã hóa trong kho bảo mật, chỉ cấp cho thành viên đang có quyền sử dụng MST.','muted');
  const actions=make('div',null,'actions');
  const save=make('button','Cấp mật khẩu');save.type='submit';
  const cancel=make('button','Bỏ qua','secondary');cancel.type='button';
  cancel.addEventListener('click',()=>dlg.close('cancel'));
  actions.append(save,cancel);form.append(label,hint,actions);dlg.append(form);
  document.body.append(dlg);
  let value=null;
  form.addEventListener('submit',event=>{
   event.preventDefault();if(!input.value)return;
   value=input.value;input.value='';dlg.close('save');
  });
  dlg.addEventListener('close',()=>{dlg.remove();resolve(value)},{once:true});
  dlg.showModal();input.focus();
 });
 async function sharePasswords(teamId,msts){
  let shared=0,skipped=0;
  for(const mst of [...new Set(msts)]){
   let password=null;
   try{password=await window.AutoTaxSharedMstVault?.get?.(mst)}catch{}
   if(!password)password=await passwordDialog(mst);
   if(!password){skipped++;continue}
   if(!window.AutoTaxTeamShared?.sharePassword)throw Error('Kho MST chia sẻ chưa sẵn sàng.');
   await window.AutoTaxTeamShared.sharePassword(teamId,mst,password);
   shared++;
  }
  return {shared,skipped};
 }
 $('autotaxBasicTab')?.addEventListener('click',()=>tabSelect(false));
 tab.addEventListener('click',()=>tabSelect(true));
 $('autotaxTeamRefresh')?.addEventListener('click',()=>void run(refresh));
 $('autotaxTeamNew')?.addEventListener('click',()=>{
  if(capacity<=0){notice('Cần gói MST đang hiệu lực để tạo nhóm chia sẻ.',true);return}
  $('autotaxTeamCreateForm').hidden=false;$('autotaxTeamName').focus();
 });
 $('autotaxTeamCancel')?.addEventListener('click',()=>{$('autotaxTeamCreateForm').hidden=true});
 $('autotaxTeamCreateForm')?.addEventListener('submit',event=>{
  event.preventDefault();void run(async()=>{
   if(capacity<=0)throw Error('Cần có gói MST đang hiệu lực.');
   const id=await rpc('autotax_team_create_v118',{p_name:$('autotaxTeamName').value.trim()});
   $('autotaxTeamName').value='';$('autotaxTeamCreateForm').hidden=true;
   notice('Đã tạo nhóm chia sẻ.');await refresh();await showGroup(id);groupButtons();
  });
 });
 $('autotaxTeamInviteForm')?.addEventListener('submit',event=>{
  event.preventDefault();void run(async()=>{
   const result=await rpc('autotax_team_invite_v118',{
    p_team:active,p_email:$('autotaxTeamInviteEmail').value.trim()
   });
   $('autotaxTeamInviteEmail').value='';
   notice(result==='already_member'?'Thành viên đã tham gia.':result==='already_invited'?'Lời mời đã tồn tại.':'Đã gửi lời mời cho thành viên.');
   await showGroup(active);
  });
 });
 $('autotaxTeamLeave')?.addEventListener('click',()=>{
  if(!confirm('Rời nhóm và thu hồi quyền sử dụng MST chia sẻ?'))return;
  void run(async()=>{await rpc('autotax_team_leave_v118',{p_team:active});
   active='';detail.hidden=true;notice('Đã rời nhóm.');await refresh();
  });
 });
 $('autotaxTeamPermissionClose')?.addEventListener('click',closePermissions);
 $('autotaxTeamPermissionForm')?.addEventListener('submit',event=>{
  event.preventDefault();if(!person||!active)return;
  void run(async()=>{
   const save=$('autotaxTeamPermissionSave');save.disabled=true;
   const status=$('autotaxTeamPermissionStatus');status.hidden=false;
   status.textContent='Đang cập nhật MST chia sẻ…';
   try{
    const selected=[...$('autotaxTeamPermissionMsts').querySelectorAll('input:checked')].map(i=>i.value);
    const result=await rpc('autotax_team_set_permissions_v118',{
     p_team:active,p_user:person.user_id,p_modes:selected.length?['mst']:[],p_msts:selected
    });
    if(result!==true)throw Error('Máy chủ chưa lưu được quyền MST.');
    const teamId=active;
    closePermissions();
    notice('Đã lưu quyền MST. Đang đồng bộ mật khẩu cho các MST đã cấp.');
    await showGroup(teamId);
    if(selected.length){
     try{
      const pending=await rpc('autotax_team_passwords_needing_sync_v121');
      const missing=selected.filter(mst=>Array.isArray(pending)&&pending.includes(mst));
      if(missing.length)await sharePasswords(teamId,missing);
      notice('Đã lưu quyền chia sẻ MST.');
     }catch(e){notice('Đã lưu quyền; chưa đồng bộ đủ mật khẩu MST: '+failure(e),true)}
    }
   }finally{save.disabled=false}
  });
 });
 document.addEventListener('autotax-web-account-ready',()=>{void run(refresh)});
 document.addEventListener('autotax-web-user-ready',()=>{void run(refresh)});
 client.auth.onAuthStateChange((event)=>{
  if(event==='SIGNED_OUT'){
   sequence++;userId='';groups=[];members=[];active='';
   detail.hidden=true;tab.hidden=true;groupButtons();
  }
 });
 tab.hidden=true;void run(refresh);
})();
