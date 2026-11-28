import {MYSIGN_FILES} from '/tp/documents.js?v=mysign33';
import {autoCropDocument} from '/tp/comparison.js?v=mysign33';
import {recognizeCccdName,foldName} from '/tp/cccd-name-ocr.js?v=ocr31';
import {createScanner} from '/tp/opencv-scanner.js?v=record29';

export function createMySign({getContext,documents,request,head,E,toast,fail,confirmBox}) {
 const body=document.getElementById('pageBody');
 let currentSchool='';
 let generation=0,job=null;const drafts=new WeakMap();
 const attachments=entity=>MYSIGN_FILES[entity].map(doc=>
  '<label>'+E(doc.label)+'<input type="file" name="'+doc.kind+'" accept="'+(entity==='school'?'application/pdf,.pdf':'image/jpeg,image/png,image/webp')+'"'+(entity==='teacher'?' required':'')+'></label>').join('');
 const buttons=(entity,id,doc)=>'<div class="action-bar">'+
  ['Xem','Tải lên','Gỡ'].map((label,i)=>'<button type="button" class="link-btn" data-mysign-action="'+
   ['view','put','remove'][i]+'" data-entity="'+entity+'" data-id="'+E(id)+'" data-kind="'+doc.kind+'">'+label+'</button>').join('')+'</div>';
 const downloadButton=(entity,id,kind,name)=>'<button type="button" class="link-btn" data-mysign-action="download" data-entity="'+entity+'" data-id="'+E(id)+'" data-kind="'+kind+'" data-name="'+E(name)+'">'+(entity==='teacher'?'Tải PDF CCCD':'Tải PDF')+'</button>';
 const picker=document.createElement('input');
 picker.type='file';
 picker.hidden=true;
 document.body.appendChild(picker);

 async function render(){
  job?.abort();const version=++generation;
  const {db,user,group}=getContext();
  head('MySign trường học','Quản lý giấy tờ của trường và hồ sơ từng thầy cô.');
  body.textContent='Đang tải danh sách trường…';
  const result=await request(()=>db.from('tp_mysign_schools').select('id,name').eq('group_id',group.id).order('name'));
  if(version!==generation||!getContext().active)return;
  if(!result){body.textContent='Không tải được danh sách trường.';return}
  const schools=result.data||[];
  if(!schools.some(s=>s.id===currentSchool))currentSchool=schools[0]?.id||'';
  const selected=schools.find(s=>s.id===currentSchool);
  body.innerHTML='<section class="panel"><div class="panel-head"><h3>Danh sách trường</h3></div>'+
   (schools.length?'<label>Chọn trường<select id="mySignSchool">'+schools.map(s=>'<option value="'+E(s.id)+'">'+E(s.name)+'</option>').join('')+'</select></label>':'<p>Chưa có trường.</p>')+
   '<details><summary>Thêm trường</summary><form class="field-grid" data-mysign-form="school"><label class="full">Tên trường<input name="name" required minlength="2" maxlength="160"></label>'+attachments('school')+
   '<div class="full"><button class="btn primary" type="submit">Lưu trường</button></div></form></details></section>';
  if(!selected)return;
  document.getElementById('mySignSchool').value=currentSchool;
  const detail=document.createElement('section');
  detail.className='panel';
  detail.innerHTML='<div class="panel-head"><h3>'+E(selected.name)+'</h3></div>'+
   MYSIGN_FILES.school.map(doc=>'<div class="summary-line"><span>'+doc.label+'</span>'+buttons('school',selected.id,doc)+downloadButton('school',selected.id,doc.kind,selected.name)+'</div>').join('')+
   '<h3>Danh sách thầy cô</h3><details><summary>Thêm thầy cô</summary><form class="field-grid" data-mysign-form="teacher">'+
   '<input type="hidden" name="school_id" value="'+E(selected.id)+'">'+
   '<label class="full">Họ và tên<input name="name" required minlength="2" maxlength="160" autocomplete="off"></label>'+
   attachments('teacher')+'<p class="full small-note" data-ocr-status role="status">Tự cắt ảnh và đọc họ tên từ CCCD.</p>'+
   '<div class="full"><button class="btn primary" type="submit">Lưu thầy cô</button></div></form></details><div id="mySignTeachers" aria-live="polite">Đang tải danh sách thầy cô…</div>';
  body.appendChild(detail);
  const teachers=await request(()=>db.from('tp_mysign_teachers').select('id,name').eq('school_id',selected.id).order('name'));
  if(version!==generation||!getContext().active||getContext().user.id!==user.id)return;
  const list=document.getElementById('mySignTeachers');
  if(!teachers){list.textContent='Không tải được danh sách thầy cô.';return}
  list.innerHTML=teachers.data.length?'<div class="table-scroll"><table class="data-table"><thead><tr><th>Họ và tên</th><th>CCCD mặt trước</th><th>CCCD mặt sau</th><th>PDF</th></tr></thead><tbody>'+
   teachers.data.map(teacher=>'<tr><td>'+E(teacher.name)+'</td>'+
    MYSIGN_FILES.teacher.map(doc=>'<td>'+buttons('teacher',teacher.id,doc)+'</td>').join('')+'<td>'+downloadButton('teacher',teacher.id,'cccd',teacher.name)+'</td></tr>').join('')+'</tbody></table></div>':
   '<div class="empty">Chưa có hồ sơ thầy cô</div>';
 }

 async function processTeacher(form){
  job?.abort();const controller=new AbortController();job=controller;
  const valid=()=>!controller.signal.aborted&&form.isConnected&&getContext().active&&job===controller;
  const button=form.querySelector('button[type=submit]'),status=form.querySelector('[data-ocr-status]'),name=form.elements.namedItem('name'),oldName=name.value;
  const draft={busy:true,files:[]};drafts.set(form,draft);button.disabled=true;
  const urls=[],sources=[[],[]];let scanner=null;
  const stop=()=>scanner?.close();controller.signal.addEventListener('abort',stop,{once:true});
  try{
   for(const [i,doc] of MYSIGN_FILES.teacher.entries()){
    const original=form.elements.namedItem(doc.kind).files[0];if(!original)continue;
    if(original.size>10*1024*1024||!['image/jpeg','image/png','image/webp'].includes(original.type))throw Error('CCCD chỉ nhận ảnh JPG/PNG/WEBP tối đa 10 MB.');
    status.textContent='Đang tự cắt '+doc.label+'…';
    const cropped=await autoCropDocument(original,doc.kind,{signal:controller.signal});if(!valid())return;
    draft.files[i]=cropped.file||original;
    for(const file of new Set([draft.files[i],original])){const url=URL.createObjectURL(file);urls.push(url);sources[i].push(url)}
   }
   if(!urls.length)return;
   let result={};status.textContent='Đang đọc QR CCCD…';
   try{
    scanner=createScanner({opTimeout:12000,initTimeout:30000});
    for(const src of urls){
     const img=new Image();img.src=src;await img.decode();if(!valid())return;
     const c=document.createElement('canvas'),scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
     const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,c.width,c.height);
     try{const q=await scanner.qrName(ctx.getImageData(0,0,c.width,c.height));if(q.name&&/^\d{12}$/.test(q.cccd||'')){if(result.name&&(foldName(q.name)!==foldName(result.name)||q.cccd!==result.cccd)){result={conflict:true};break}result={name:q.name,cccd:q.cccd}}}finally{c.width=c.height=0}
    }
   }catch{}finally{scanner?.close();scanner=null}
   if(!valid())return;
   if(!result.name&&!result.conflict)result=await recognizeCccdName(sources,valid,controller.signal,{readNumber:true,onProgress:s=>{if(valid())status.textContent=s}});
   if(!valid())return;
   if(result.conflict||result.numberConflict){status.textContent='Hai mặt CCCD không khớp. Kiểm tra lại ảnh.';draft.files=[];return}
   if(result.name&&name.value===oldName&&(!oldName||foldName(oldName)===foldName(result.name)))name.value=result.name;
   status.textContent=result.name?'Đã đọc CCCD. Kiểm tra họ tên trước khi lưu.':'Chưa đọc được họ tên; nhập thủ công sau khi đối chiếu ảnh.';
  }catch(e){if(valid())status.textContent=e.message||'Không đọc được CCCD.'}
  finally{scanner?.close();controller.signal.removeEventListener('abort',stop);urls.forEach(u=>URL.revokeObjectURL(u));if(valid()){draft.busy=false;button.disabled=false}}
 }
 async function save(form){
  const type=form.dataset.mysignForm;
  const {db,group,user}=getContext();
  const values=new FormData(form);
  const draft=drafts.get(form);
  if(type==='teacher'&&(!draft||draft.busy||!draft.files[0]||!draft.files[1]))throw Error('Vui lòng chọn đủ hai mặt CCCD và đợi xử lý xong.');
  const name=String(values.get('name')).trim();
  const fields=type==='school'?{name,group_id:group.id,created_by:user.id}:
   {name,school_id:values.get('school_id')};
  const table=type==='school'?'tp_mysign_schools':'tp_mysign_teachers';
  const button=form.querySelector('button[type=submit]');
  button.disabled=true;
  try{
   const result=await request(()=>db.from(table).insert(fields).select('id').single());
   if(!result)return;
   if(type==='school')currentSchool=result.data.id;
   const errors=[];
   for(const doc of MYSIGN_FILES[type]){
    const file=type==='teacher'?draft.files[MYSIGN_FILES.teacher.indexOf(doc)]:values.get(doc.kind);
    if(file?.size)try{await documents.saveSchoolFile(type,result.data.id,doc.kind,file)}
    catch(error){errors.push(doc.label+': '+error.message)}
   }
   if(getContext().active)await render();
   toast(errors.length?'Đã lưu thông tin. '+errors.join(' · '):'Đã lưu '+(type==='school'?'trường.':'hồ sơ thầy cô.'),Boolean(errors.length));
  }finally{button.disabled=false}
 }

 function action(button){
  const {mysignAction,entity,id,kind}=button.dataset;
  if(mysignAction==='download')return entity==='teacher'?documents.exportComparison({entity,id,name:button.dataset.name},'cccd'):documents.downloadSchoolFile(id,kind,button.dataset.name);
  const doc=MYSIGN_FILES[entity]?.find(x=>x.kind===kind);
  if(!doc)return;
  if(mysignAction==='view')return documents.view({entity,id},kind);
  if(mysignAction==='remove')return confirmBox('Gỡ giấy tờ','Gỡ '+doc.label+' khỏi hồ sơ?',async()=>{
   await documents.removeSchoolFile(entity,id,kind);
   toast('Đã gỡ giấy tờ.');
  });
  picker.accept=entity==='school'?'application/pdf,.pdf':'image/jpeg,image/png,image/webp';
  picker.value='';
  picker.onchange=async()=>{
   if(!picker.files?.length)return;
   try{let file=picker.files[0];if(entity==='teacher'){const crop=await autoCropDocument(file,kind);file=crop.file||file}await documents.saveSchoolFile(entity,id,kind,file);toast('Đã tải giấy tờ.')}
   catch(error){fail(error)}
  };
  picker.click();
 }
 body.addEventListener('change',event=>{
  if(event.target.id==='mySignSchool'){currentSchool=event.target.value;void render();return}
  const form=event.target.closest('[data-mysign-form="teacher"]');if(form&&event.target.type==='file')void processTeacher(form).catch(fail);
 });
 body.addEventListener('submit',event=>{
  if(!event.target.dataset.mysignForm)return;
  event.preventDefault();
  void save(event.target).catch(fail);
 });
 body.addEventListener('click',event=>{
  const button=event.target.closest('[data-mysign-action]');
  if(button)void Promise.resolve(action(button)).catch(fail);
 });
 return {render};
}
