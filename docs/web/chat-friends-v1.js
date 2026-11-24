/* One authenticated chat controller for the existing messages workspace.
   Private conversations are authorized by the server; no local chat storage. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),root=document.documentElement;
 const support=$('atChatSupportPane'),privatePane=$('atChatPrivatePane');
 if(!support||!privatePane)return;
 const api=window.AutoTaxSharedClient;
 if(!api){$('atChatFriendStatus').textContent='Không kết nối được dịch vụ bạn bè.';return;}
 let owner='',peer='',friends=[],listKey='',historyKey='',generation=0,flight=false,sending=false,selfProfile={};
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const display=x=>String(x?.display_name||x?.peer||'Bạn').trim()||'Bạn';
 const fallbackAvatar=()=>'/assets/autotax-favicon-browser-'+(root.dataset.atUiTheme==='dark'?'dark':'light')+'-v13.png';
 const avatarSrc=x=>typeof x?.avatar==='string'&&x.avatar.length<65000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x.avatar)?x.avatar:fallbackAvatar();
 const avatar=x=>{const img=el('img',undefined,'at-chat-avatar');img.alt='';img.src=avatarSrc(x);return img;};
 const person=x=>{const row=el('span',undefined,'at-chat-person');row.append(avatar(x),el('strong',display(x)));return row;};
 const profile=p=>friends.find(x=>x.peer===p)||{peer:p};
 const syncHeading=()=>{if(peer){const x=profile(peer);$('atChatPeerName').textContent=display(x);$('atChatPeerName').title=x.peer;$('atChatPeerAvatar').src=avatarSrc(x);}};
 const button=(label,action,cls='secondary')=>{const b=el('button',label,cls);b.type='button';b.addEventListener('click',action);return b;};
 const status=(text,privateMessage=false)=>{$(privateMessage?'atChatPrivateStatus':'atChatFriendStatus').textContent=text;};
 const errors={username_not_found:'Không tìm thấy username.',invalid_username:'Username không hợp lệ.',friendship_already_exists:'Đã có lời mời hoặc quan hệ trước đó.',incoming_request_required:'Lời mời không còn hợp lệ.',friendship_required:'Hai tài khoản chưa kết bạn hoặc đã hủy kết bạn.',friend_request_rate_limit:'Đã đạt giới hạn gửi lời mời trong ngày.',message_rate_limit:'Gửi tin quá nhanh. Vui lòng thử lại.',invalid_message:'Nội dung tin nhắn không hợp lệ.'};
 const message=e=>errors[e?.message]||'Không thực hiện được. Vui lòng thử lại.';
 const rpc=async(action,p=null,body=null)=>{
  const {data,error}=await api.rpc('autotax_chat_v1',{p_action:action,p_peer:p,p_body:body});
  if(error)throw error;
  return data;
 };
 const active=()=>{try{return document.visibilityState==='visible'&&root.dataset.atEmbeddedPanel==='inbox'&&window.parent.document.documentElement.dataset.atView==='settings'&&!window.parent.document.getElementById('atAccountPanel')?.hidden}catch{return false}};
 function showSupport(focus=false){
  peer='';generation++;historyKey='';privatePane.hidden=true;support.hidden=false;
  $('atChatSupport').setAttribute('aria-current','true');
  $('atChatPrivateBody').value='';$('atChatPrivateHistory').replaceChildren();
  renderFriends();if(focus)$('feedbackBody').focus();
 }
 function resetOwner(next=''){
  if(owner===next)return;
  owner=next;selfProfile={};friends=[];listKey='';generation++;$('atChatFindResult').replaceChildren();$('atChatUsername').value='';status('');status('',true);showSupport();
 }
 async function session(){
  const {data:{session}}=await api.auth.getSession();
  resetOwner(session?.user?.id||'');if(owner){const m=session.user.user_metadata||{};selfProfile={display_name:m.full_name||m.display_name||'Bạn',avatar:m.avatar_data_url};}return owner;
 }
 async function history(){
  if(!peer||!owner)return;
  const p=peer,seq=generation,u=owner;
  const rows=await rpc('history',p);
  if(seq!==generation||p!==peer||u!==owner)return;
  const list=Array.isArray(rows)?rows:[],key=JSON.stringify(list.map(x=>x.id));
  if(key===historyKey)return;
  historyKey=key;
  const box=$('atChatPrivateHistory'),nearBottom=box.scrollHeight-box.scrollTop-box.clientHeight<80;
  box.replaceChildren();
  if(!list.length)box.append(el('p','Chưa có tin nhắn. Gửi lời chào đầu tiên.','muted'));
  for(const row of list){
   const bubble=el('article',undefined,row.mine?'at-chat-sent':'feedback-reply');
   const who=row.mine?selfProfile:profile(p),heading=person(who);heading.append(el('small',new Date(row.created_at).toLocaleString('vi-VN')));bubble.append(heading,el('p',row.body));
   box.append(bubble);
  }
  if(nearBottom||box.scrollTop===0)box.scrollTop=box.scrollHeight;
 }
 async function openFriend(name){
  if(window.AutoTaxAccountRequirePaid?.()!==true)return;
  if(!friends.some(x=>x.peer===name&&x.status==='accepted'))return;
  peer=name;generation++;historyKey='';support.hidden=true;privatePane.hidden=false;
  $('atChatSupport').removeAttribute('aria-current');syncHeading();
  $('atChatPrivateBody').value='';$('atChatPrivateHistory').textContent='Đang tải tin nhắn…';status('',true);renderFriends();
  try{await history();if(peer===name)$('atChatPrivateBody').focus();}catch(e){if(peer===name)status(message(e),true);}
 }
 async function change(action,name,b){
  if(['request','accept'].includes(action)&&window.AutoTaxAccountRequirePaid?.()!==true)return;
  b.disabled=true;const u=owner;
  try{await rpc(action,name);if(owner!==u)return;status(action==='request'?'Đã gửi lời mời kết bạn.':action==='accept'?'Đã chấp nhận kết bạn.':action==='decline'?'Đã từ chối lời mời.':'Đã hủy kết bạn.');
   $('atChatFindResult').replaceChildren();await refresh(true);
  }catch(e){if(owner===u)status(message(e));}finally{b.disabled=false;}
 }
 function renderFriends(){
  const list=$('atChatFriends');list.replaceChildren();
  const filter=$('atChatFilter').value.trim().toLowerCase();
  const incoming=friends.filter(x=>x.status==='pending'&&x.incoming);
  if(incoming.length)list.append(el('h3','Lời mời kết bạn ('+incoming.length+')'));
  for(const x of friends.filter(x=>(x.peer+' '+display(x)).toLocaleLowerCase('vi-VN').includes(filter))){
   if(x.status==='accepted'){
    const b=button('',()=>void openFriend(x.peer),'at-chat-contact secondary');b.append(person(x));b.title=x.peer;
    if(peer===x.peer)b.setAttribute('aria-current','true');
    list.append(b);continue;
   }
   const row=el('div',undefined,'at-chat-request');
   row.append(person(x),el('small',x.incoming?'Muốn kết bạn':'Đang chờ đồng ý'));
   if(x.incoming){
    const accept=button('Đồng ý',()=>void change('accept',x.peer,accept),'primary');
    const decline=button('Từ chối',()=>void change('decline',x.peer,decline));row.append(accept,decline);
   }
   list.append(row);
  }
 }
 async function refresh(force=false){
  if(flight||(!force&&!active()))return;
  flight=true;
  try{
   const u=await session();if(!u)return;
   const rows=await rpc('list');if(owner!==u)return;
   const next=Array.isArray(rows)?rows:[],key=JSON.stringify(next);
   if(key!==listKey){friends=next;listKey=key;if(peer&&!friends.some(x=>x.peer===peer&&x.status==='accepted'))showSupport();else {renderFriends();syncHeading();}}
   if(peer)await history();
  }catch(e){if(active())status(message(e));}
  finally{flight=false;}
 }
 $('atChatAddFriend').addEventListener('click',()=>{
  if(window.AutoTaxAccountRequirePaid?.()!==true)return;
  const form=$('atChatFindForm');form.hidden=!form.hidden;$('atChatAddFriend').setAttribute('aria-expanded',String(!form.hidden));if(!form.hidden)$('atChatUsername').focus();
 });
 $('atChatFindForm').addEventListener('submit',async event=>{
  event.preventDefault();if(window.AutoTaxAccountRequirePaid?.()!==true)return;const name=$('atChatUsername').value.trim().toLowerCase(),result=$('atChatFindResult'),b=event.target.querySelector('button[type=submit]');
  if(!/^[a-z][a-z0-9]{3,31}$/.test(name)){result.textContent='Username phải gồm 4–32 chữ thường hoặc số, bắt đầu bằng chữ.';return;}
  b.disabled=true;result.textContent='Đang tìm…';
  try{
   const u=await session();if(!u)throw Error('authentication_required');
   const found=await rpc('find',name);if(owner!==u)return;
   result.replaceChildren(el('strong',found.peer));
   if(found.status==='none'){
    const add=button('Gửi lời mời',()=>void change('request',found.peer,add),'primary');result.append(add);
   }else result.append(el('small',found.status==='accepted'?'Đã kết bạn':found.status==='pending'?'Đã có lời mời':'Không thể gửi lại lời mời này.'));
  }catch(e){result.textContent=message(e);}finally{b.disabled=false;}
 });
 $('atChatSupport').addEventListener('click',()=>showSupport(true));
 $('atChatFilter').addEventListener('input',renderFriends);
 $('feedbackInboxRefresh').addEventListener('click',()=>void refresh(true));
 $('atChatRemoveFriend').addEventListener('click',event=>{if(peer&&confirm('Hủy kết bạn với '+display(profile(peer))+'?'))void change('remove',peer,event.currentTarget);});
 $('atChatPrivateForm').addEventListener('submit',async event=>{
  event.preventDefault();if(window.AutoTaxAccountRequirePaid?.()!==true)return;const p=peer,seq=generation,u=owner,input=$('atChatPrivateBody'),body=input.value.trim(),b=$('atChatPrivateSend');
  if(!p||!body||sending)return;sending=true;b.disabled=true;
  try{
   await rpc('send',p,body);
   if(seq===generation&&owner===u){input.value='';status('',true);await history();}
  }catch(e){if(seq===generation&&owner===u)status(message(e),true);}
  finally{sending=false;b.disabled=false;}
 });
 document.addEventListener('autotax:account-panel-change',event=>{if(event.detail?.panel==='inbox')void refresh(true);});
 window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==window.parent)return;if(event.data?.type==='autotax:feedback-refresh'){if(event.data.focus)showSupport(true);void refresh(true);}});
 api.auth.onAuthStateChange((_event,s)=>{resetOwner(s?.user?.id||'');if(s)queueMicrotask(()=>void refresh());});
 document.addEventListener('visibilitychange',()=>{if(active())void refresh();});
 const poll=async()=>{await refresh();setTimeout(poll,10000);};void poll();
})();
