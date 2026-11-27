import {MYSIGN_FILES} from '/tp/documents.js?v=scan14';

export function createMySign({getContext,documents,request,head,E,toast,fail,confirmBox}) {
 const body=document.getElementById('pageBody');
 let currentSchool='';
 let generation=0;
 const attachments=entity=>MYSIGN_FILES[entity].map(doc=>
  '<label>'+E(doc.label)+'<input type="file" name="'+doc.kind+'" accept="image/jpeg,image/png,image/webp'+(entity==='school'?',application/pdf':'')+'"></label>').join('');
 const buttons=(entity,id,doc)=>'<div class="action-bar">'+
  ['Xem','Tải lên','Gỡ'].map((label,i)=>'<button type="button" class="link-btn" data-mysign-action="'+
   ['view','put','remove'][i]+'" data-entity="'+entity+'" data-id="'+E(id)+'" data-kind="'+doc.kind+'">'+label+'</button>').join('')+'</div>';
 const picker=document.createElement('input');
 picker.type='file';
 picker.hidden=true;
 document.body.appendChild(picker);

 async function render(){
  const version=++generation;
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
   MYSIGN_FILES.school.map(doc=>'<div class="summary-line"><span>'+doc.label+'</span>'+buttons('school',selected.id,doc)+'</div>').join('')+
   '<h3>Danh sách thầy cô</h3><details><summary>Thêm thầy cô</summary><form class="field-grid" data-mysign-form="teacher">'+
   '<input type="hidden" name="school_id" value="'+E(selected.id)+'">'+
   '<label>Tên<input name="name" required minlength="2" maxlength="160"></label>'+
   '<label>SĐT<input name="phone" type="tel" required minlength="9" maxlength="18"></label>'+attachments('teacher')+
   '<div class="full"><button class="btn primary" type="submit">Lưu thầy cô</button></div></form></details><div id="mySignTeachers" aria-live="polite">Đang tải danh sách thầy cô…</div>';
  body.appendChild(detail);
  const teachers=await request(()=>db.from('tp_mysign_teachers').select('id,name,phone').eq('school_id',selected.id).order('name'));
  if(version!==generation||!getContext().active||getContext().user.id!==user.id)return;
  const list=document.getElementById('mySignTeachers');
  if(!teachers){list.textContent='Không tải được danh sách thầy cô.';return}
  list.innerHTML=teachers.data.length?'<div class="table-scroll"><table class="data-table"><thead><tr><th>Tên</th><th>SĐT</th><th>CCCD mặt trước</th><th>CCCD mặt sau</th></tr></thead><tbody>'+
   teachers.data.map(teacher=>'<tr><td>'+E(teacher.name)+'</td><td>'+E(teacher.phone)+'</td>'+
    MYSIGN_FILES.teacher.map(doc=>'<td>'+buttons('teacher',teacher.id,doc)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':
   '<div class="empty">Chưa có hồ sơ thầy cô</div>';
 }

 async function save(form){
  const type=form.dataset.mysignForm;
  const {db,group,user}=getContext();
  const values=new FormData(form);
  const name=String(values.get('name')).trim();
  const fields=type==='school'?{name,group_id:group.id,created_by:user.id}:
   {name,school_id:values.get('school_id'),phone:String(values.get('phone')).trim()};
  const table=type==='school'?'tp_mysign_schools':'tp_mysign_teachers';
  const button=form.querySelector('button[type=submit]');
  button.disabled=true;
  try{
   const result=await request(()=>db.from(table).insert(fields).select('id').single());
   if(!result)return;
   if(type==='school')currentSchool=result.data.id;
   const errors=[];
   for(const doc of MYSIGN_FILES[type]){
    const file=values.get(doc.kind);
    if(file?.size)try{await documents.saveSchoolFile(type,result.data.id,doc.kind,file)}
    catch(error){errors.push(doc.label+': '+error.message)}
   }
   if(getContext().active)await render();
   toast(errors.length?'Đã lưu thông tin. '+errors.join(' · '):'Đã lưu '+(type==='school'?'trường.':'hồ sơ thầy cô.'),Boolean(errors.length));
  }finally{button.disabled=false}
 }

 function action(button){
  const {mysignAction,entity,id,kind}=button.dataset;
  const doc=MYSIGN_FILES[entity]?.find(x=>x.kind===kind);
  if(!doc)return;
  if(mysignAction==='view')return documents.view({entity,id},kind);
  if(mysignAction==='remove')return confirmBox('Gỡ giấy tờ','Gỡ '+doc.label+' khỏi hồ sơ?',async()=>{
   await documents.removeSchoolFile(entity,id,kind);
   toast('Đã gỡ giấy tờ.');
  });
  picker.accept='image/jpeg,image/png,image/webp'+(entity==='school'?',application/pdf':'');
  picker.value='';
  picker.onchange=async()=>{
   if(!picker.files?.length)return;
   try{await documents.saveSchoolFile(entity,id,kind,picker.files[0]);toast('Đã tải giấy tờ.')}
   catch(error){fail(error)}
  };
  picker.click();
 }
 body.addEventListener('change',event=>{
  if(event.target.id==='mySignSchool'){currentSchool=event.target.value;void render()}
 });
 body.addEventListener('submit',event=>{
  if(!event.target.dataset.mysignForm)return;
  event.preventDefault();
  void save(event.target).catch(fail);
 });
 body.addEventListener('click',event=>{
  const button=event.target.closest('[data-mysign-action]');
  if(button)void action(button);
 });
 return {render};
}
