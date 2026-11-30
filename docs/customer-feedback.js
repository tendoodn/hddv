/* AutoTax account feedback. All records require authenticated Supabase RPCs;
   images live in a private 2 MiB-per-file Storage bucket. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const BUCKET='autotax-feedback-images',MAX_BYTES=2*1024*1024,MAX_WORDS=1000;
 const formats={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
 const status=(text,error=false)=>{
  const el=$('feedbackStatus');if(!el)return;
  el.textContent=text;el.classList.toggle('error',error);
 };
 const button=(text,action)=>{
  const b=document.createElement('button');
  b.type='button';b.className='secondary';b.textContent=text;
  b.addEventListener('click',action);return b;
 };
 const wordCount=text=>text.trim()?text.trim().split(/\s+/u).length:0;
 function validate(body,files){
  if(!body.trim())throw Error('Nhập nội dung phản hồi trước khi gửi.');
  if(wordCount(body)>MAX_WORDS)throw Error('Nội dung không được vượt quá 1.000 từ.');
  if(body.length>7000)throw Error('Nội dung dài hơn giới hạn lưu trữ 7.000 ký tự.');
  if(files.length>5)throw Error('Chỉ được đính kèm tối đa 5 ảnh.');
  for(const f of files){
   if(!formats[f.type])throw Error('Ảnh không hợp lệ. Chỉ nhận JPEG, PNG hoặc WEBP.');
   if(f.size>MAX_BYTES)throw Error('Mỗi ảnh phải nhỏ hơn hoặc bằng 2 MB: '+f.name);
  }
 }
 const imageCurrent=(owner,sequence)=>sequence===feedbackRenderGeneration&&owner===feedbackOwner;
 let imageObserver=null;
 const clearImageObserver=()=>{imageObserver?.disconnect();imageObserver=null;};
 function queueImages(row,owner,article,sequence){
  if(typeof IntersectionObserver==='undefined'){void showImages(row,owner,article,sequence).catch(()=>{});return;}
  if(!imageObserver)imageObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;imageObserver?.unobserve(entry.target);entry.target.__atLoadImages?.();delete entry.target.__atLoadImages;}},{root:$('feedbackInboxList'),rootMargin:'100px'});
  article.__atLoadImages=()=>{if(imageCurrent(owner,sequence))void showImages(row,owner,article,sequence).catch(()=>{});};
  imageObserver.observe(article);
 }
 async function showImages(row,owner,article,sequence){
  if(!imageCurrent(owner,sequence))return;
  const prefix=owner+'/'+row.id;
  const {data:files,error}=await client.storage.from(BUCKET).list(prefix,{limit:6});
  if(error||sequence!==feedbackRenderGeneration||owner!==feedbackOwner)return;
  const holder=document.createElement('div');
  holder.className='at-chat-attachments';
  for(const file of (files||[]).filter(f=>f.name&&!f.name.startsWith('.')).slice(0,5)){
   const {data}=await client.storage.from(BUCKET).createSignedUrl(prefix+'/'+file.name,300);
   if(sequence!==feedbackRenderGeneration||owner!==feedbackOwner)return;
   if(!data?.signedUrl)continue;
   const link=document.createElement('a');link.href=data.signedUrl;link.target='_blank';link.rel='noopener noreferrer';
   const img=document.createElement('img');img.src=data.signedUrl;img.loading='lazy';
   img.alt='Ảnh đính kèm phản ánh';img.decoding='async';
   link.append(img);holder.append(link);
  }
  if(sequence===feedbackRenderGeneration&&owner===feedbackOwner&&holder.children.length)article.append(holder);
 }
 async function deleteThread(row,owner){
  const prefix=owner+'/'+row.id;
  const {data:files,error:readError}=await client.storage.from(BUCKET).list(prefix,{limit:100});
  if(readError)throw readError;
  const paths=(files||[]).filter(f=>f.name&&!f.name.startsWith('.')).map(f=>prefix+'/'+f.name);
  if(paths.length){
   const {error}=await client.storage.from(BUCKET).remove(paths);
   if(error)throw error;
  }
  const {error}=await client.rpc('addon_feedback_delete_thread',{p_feedback_id:row.id});
  if(error)throw error;
 }
 let feedbackView='all',feedbackSequence=0,feedbackOwner='',feedbackKey='',feedbackRenderedAt=0,feedbackRenderGeneration=0,feedbackFlight=null,feedbackScheduled=false,feedbackAgain=false,feedbackAuthOwner='';
 const inboxActive=()=>{
  if(document.hidden||$('atChatSupportPane')?.hidden)return false;
  if(window.parent===window)return true;
  try{return document.documentElement.dataset.atEmbeddedPanel==='inbox'&&window.parent.document.documentElement.dataset.atView==='settings'&&!window.parent.document.getElementById('atAccountPanel')?.hidden}catch{return false;}
 };
 function scheduleInbox(){
  if(feedbackScheduled)return;
  feedbackScheduled=true;
  queueMicrotask(()=>{
   feedbackScheduled=false;
   if(!inboxActive())return;
   if(feedbackFlight){feedbackAgain=true;return;}
   const flight=inbox();feedbackFlight=flight;
   void flight.finally(()=>{
    if(feedbackFlight!==flight)return;
    feedbackFlight=null;
    if(feedbackAgain){feedbackAgain=false;scheduleInbox();}
   }).catch(()=>{});
  });
 }
 async function inbox(force=false){
  const sequence=++feedbackSequence;
  const box=$('feedbackInboxList');if(!box)return;
  const {data:{session}}=await client.auth.getSession();
  if(sequence!==feedbackSequence)return;
  if(!session){clearImageObserver();feedbackOwner='';feedbackKey='';feedbackRenderGeneration++;box.textContent='Đăng nhập để đọc phản hồi từ quản trị.';return}
  const owner=session.user.id;
  if(feedbackAuthOwner&&feedbackAuthOwner!==owner)return;
  feedbackAuthOwner=owner;
  if(feedbackOwner!==owner){clearImageObserver();feedbackOwner=owner;feedbackKey='';feedbackRenderGeneration++;box.replaceChildren();}
  const {data,error}=await client.rpc('addon_feedback_my_inbox');
  if(sequence!==feedbackSequence||feedbackOwner!==owner)return;
  if(error){if(!feedbackKey)box.textContent='Không tải được tin nhắn: '+error.message;return}
  const threads=(Array.isArray(data)?data:[]).filter(row=>feedbackView!=='received'||(row.replies||[]).length);
  const key=JSON.stringify([owner,feedbackView,threads]);
  if(!force&&key===feedbackKey&&Date.now()-feedbackRenderedAt<240000)return;
  feedbackKey=key;feedbackRenderedAt=Date.now();
  const renderGeneration=++feedbackRenderGeneration;
  clearImageObserver();
  const oldTop=box.scrollTop,nearBottom=box.scrollHeight-box.scrollTop-box.clientHeight<80;
  box.replaceChildren();
  if(!threads.length){box.textContent=feedbackView==='sent'?'Chưa có tin đã gửi.':feedbackView==='received'?'Chưa có tin trả lời.':'Chưa có phản ánh hoặc tin nhắn nào.';return}
  for(const row of [...threads].reverse()){
   const article=document.createElement('article');article.className='feedback-thread';
   const header=document.createElement('strong');
   header.textContent=new Date(row.created_at).toLocaleString('vi-VN')+
    (row.status==='answered'?' · Đã được trả lời':' · Đang tiếp nhận');
   const original=document.createElement('p');original.textContent=row.body;
   const sent=document.createElement('div');sent.className='at-chat-sent';sent.append(header,original);article.append(sent);
   for(const reply of feedbackView==='sent'?[]:(row.replies||[])){
    const boxReply=document.createElement('div');boxReply.className='feedback-reply';
    const title=document.createElement('strong');title.textContent='Tin từ quản trị · '+
     new Date(reply.created_at).toLocaleString('vi-VN');
    const text=document.createElement('p');text.textContent=reply.body;
    const until=document.createElement('small');
    until.textContent='Tin này tự hết hạn sau 7 ngày · '+new Date(reply.expires_at).toLocaleString('vi-VN');
    const del=button('Xóa tin nhắn',async()=>{
     del.disabled=true;
     const {error}=await client.rpc('addon_feedback_hide_reply',{p_reply_id:reply.id});
     if(error){status(error.message,true);del.disabled=false;return}
     await inbox(true);
    });
    boxReply.append(title,text,until,del);article.append(boxReply);
   }
   const remove=button('Xóa phản ánh',async()=>{
    if(!confirm('Xóa toàn bộ phản ánh này, tin nhắn và ảnh đính kèm?'))return;
    remove.disabled=true;
    try{await deleteThread(row,session.user.id);await inbox(true);}
    catch(e){status('Không xóa được: '+e.message,true);remove.disabled=false;}
   });
   sent.append(remove);box.append(article);
   queueImages(row,owner,sent,renderGeneration);
  }
  box.scrollTop=force||nearBottom||!Number.isFinite(oldTop)?box.scrollHeight:oldTop;
 }
 async function submit(event){
  event.preventDefault();
  const submitButton=$('feedbackSubmit'),body=$('feedbackBody').value;
  const files=[...$('feedbackImages').files];
  try{validate(body,files)}catch(e){status(e.message,true);return}
  submitButton.disabled=true;
  try{
   const {data:{session}}=await client.auth.getSession();
   if(!session?.user?.id)throw Error('Bạn cần đăng nhập tài khoản AutoTax.');
   const {data:id,error}=await client.rpc('addon_feedback_submit',{p_body:body});
   if(error)throw error;
   const failed=[];
   for(const file of files){
    const path=session.user.id+'/'+id+'/'+crypto.randomUUID()+'.'+formats[file.type];
    const {error:uploadError}=await client.storage.from(BUCKET).upload(path,file,{
     contentType:file.type,upsert:false,cacheControl:'0'
    });
    if(uploadError)failed.push(file.name+': '+uploadError.message);
   }
   $('feedbackForm').reset();
   $('feedbackWordCount').textContent='0 / 1000 từ · 0 / 5 ảnh';
   await inbox(true);
   if(failed.length)status('Phản hồi đã gửi nhưng có ảnh không tải được: '+failed.join('; '),true);
   else{
    status('Phản hồi đã gửi thành công.');
    $('feedbackBody').focus();
   }
  }catch(e){status('Không gửi được phản hồi: '+e.message,true)}
  finally{submitButton.disabled=false}
 }
 function count(){
  const words=wordCount($('feedbackBody').value),files=$('feedbackImages').files.length;
  $('feedbackWordCount').textContent=words+' / '+MAX_WORDS+' từ · '+files+' / 5 ảnh';
  $('feedbackWordCount').style.color=words>MAX_WORDS||files>5?'#b91c1c':'';
 }
 function init(){
  if(!$('feedbackOpen'))return;
  $('feedbackOpen').addEventListener('click',()=>$('feedbackBody').focus());
  $('atChatSupport')?.addEventListener('click',()=>{ $('feedbackBody').focus();scheduleInbox(); });
  document.addEventListener('autotax:chat-support-open',scheduleInbox);
  $('atChatFilter')?.addEventListener('input',event=>{
   $('atChatSupport').hidden=!('hỗ trợ autotax'.includes(event.target.value.trim().toLocaleLowerCase('vi')));
  });
  document.querySelectorAll('[data-chat-text]').forEach(b=>b.addEventListener('click',()=>{
   $('feedbackBody').value=b.dataset.chatText;count();$('feedbackBody').focus();
  }));
  document.querySelectorAll('[data-feedback-view]').forEach(button=>button.addEventListener('click',()=>{
   feedbackView=button.dataset.feedbackView;
   document.querySelectorAll('[data-feedback-view]').forEach(b=>{
    const active=b===button;b.classList.toggle('secondary',!active);b.setAttribute('aria-pressed',String(active));
   });
   scheduleInbox();
  }));
  $('feedbackForm').addEventListener('submit',submit);
  $('feedbackBody').addEventListener('input',count);
  $('feedbackImages').addEventListener('change',count);
  $('feedbackInboxRefresh').addEventListener('click',()=>{if(inboxActive())void inbox(true);});
  window.addEventListener('message',event=>{
   if(event.source!==window.parent||event.origin!==location.origin)return;
   if(event.data?.type==='autotax:feedback-refresh'){scheduleInbox();if(event.data.focus)$('feedbackBody').focus();}
  });
  document.addEventListener('autotax:account-panel-change',event=>{if(event.detail?.panel==='inbox')scheduleInbox();});
  client.auth.onAuthStateChange((event,session)=>{
   const owner=session?.user?.id||'';
   if(event==='SIGNED_OUT'||(feedbackAuthOwner&&owner&&owner!==feedbackAuthOwner)){
    clearImageObserver();feedbackSequence++;feedbackRenderGeneration++;feedbackFlight=null;feedbackAgain=false;feedbackOwner='';feedbackKey='';$('feedbackInboxList')?.replaceChildren();
   }
   if(event==='SIGNED_OUT'){feedbackAuthOwner='';return;}
   if(owner)feedbackAuthOwner=owner;
   scheduleInbox();
  });
  scheduleInbox();
 }
 window.AutoTaxFeedbackInbox={refresh:inbox};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
 else init();
})();
