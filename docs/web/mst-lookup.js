/* AutoTax public MST lookup. Only the AutoTax Edge broker calls upstream APIs:
   the browser never sends identifiers directly to an opaque third-party endpoint. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const API='https://lggtdlxztweyyzdcjkbg.supabase.co/functions/v1/autotax-mst-lookup';
const state=[];
let running=false,sequence=0,total=0,completed=0;
let officialSelection=null,officialParsed=null,officialCaptchaSession='';
let apiCapsPromise=null;
async function getApiCapabilities(){
 if(apiCapsPromise)return apiCapsPromise;
 apiCapsPromise=(async()=>{
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),9000);
  try{
   const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({op:'capabilities'}),signal:ctrl.signal,cache:'no-store'});
   const data=await res.json().catch(()=>null);
   if(!res.ok||data?.success!==true)throw Error('Nguồn API chưa phản hồi');
   return {xinvoiceConfigured:data.xinvoiceConfigured===true,
     personalApiConfigured:data.personalApiConfigured===true,unknown:false};
  }catch{return {xinvoiceConfigured:false,personalApiConfigured:false,unknown:true}}
  finally{clearTimeout(timer)}
 })();
 return apiCapsPromise;
}
const columns=['STT','Mã số thuế','Loại mã','Thông tin API','Địa chỉ API',
 'Cơ quan quản lý API','Trạng thái API','Kết quả API','Nguồn API',
 'Cổng DN - Ghi nhận','Cổng DN - Tên','Cổng DN - Địa chỉ','Cổng DN - CQT','Cổng DN - Trạng thái',
 'Cổng TNCN - Ghi nhận','Cổng TNCN - Tên','Cổng TNCN - Địa chỉ','Cổng TNCN - CQT',
 'Cổng TNCN - Trạng thái','So sánh tên 2 cổng', 'Loại hình API', 'Dữ liệu cập nhật','Số bản ghi XInvoice',
 'API TNCN - Tên','API TNCN - Địa chỉ','API TNCN - CQT','API TNCN - Trạng thái','API TNCN - Nguồn'];
function normalize(value){
 const s=String(value||'').trim();
 if(!/^\d{10}(?:-\d{3}|\d{3})?$/.test(s)&&!/^\d{12}$/.test(s))return null;
 const digits=s.replace(/\D/g,'');
 if(![10,12,13].includes(digits.length))return null;
 return {digits,display:digits.length===13?digits.slice(0,10)+'-'+digits.slice(10):digits,
  kind:digits.length===12?'personal':digits.length===13?'branch':'business'};
}
function parseInput(){
 const tokens=$('mstInput').value.split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean);
 const valid=[],invalid=[],seen=new Set();
 for(const token of tokens){
  const n=normalize(token);
  if(!n){invalid.push(token);continue}
  if(!seen.has(n.digits)){seen.add(n.digits);valid.push(n)}
 }
 return {valid,invalid};
}
function status(msg){$('noticeMst').textContent=msg}
// Both lookup buttons are optional in older cached HTML: never crash (and
// leave `running` stuck) when one is missing.
function setBusy(busy){
 for(const id of ['startMst','startPersonalMst']){const b=$(id);if(b)b.disabled=busy}
}
function counts(){
 const good=state.filter(x=>x?.verified).length;
 const fail=state.filter(x=>x&&!x.verified).length;
 $('mstTotal').textContent=String(total);
 $('mstPending').textContent=String(total-completed);
 $('mstSuccess').textContent=String(good);
 $('mstFailed').textContent=String(fail);
 $('mstProgressText').textContent='Đã xử lý: '+completed+'/'+total+' mã số thuế';
 const percent=total?Math.round(completed/total*100):0;
 $('mstPercent').textContent=percent+'%';
 $('mstProgressFill').style.width=percent+'%';
 $('mstProgress').setAttribute('aria-valuenow',String(percent));
 $('downloadMst').disabled=!completed;
 $('downloadCount').textContent=completed?'('+completed+')':'';
}
function createCell(tr,value){
 const td=document.createElement('td');
 td.textContent=String(value??'');
 tr.append(td);return td;
}
function render(){
 const kind=$('mstFilter').value,tbody=$('mstResults');
 tbody.replaceChildren();
 const subset=state.map((value,index)=>({value,index})).filter(({value})=>
  value&&(kind==='all'||(kind==='ok'?value.verified:!value.verified)));
 function button(text,handler){
  const b=document.createElement('button');b.type='button';b.className='mst-personal-copy';
  b.textContent=text;b.addEventListener('click',handler);return b;
 }
 function recordRow(v,label,r,portal){
  const tr=document.createElement('tr');
  createCell(tr,'');
  const type=createCell(tr,'');const tag=document.createElement('span');tag.className='mst-kind '+(portal==='personal'?'tncn':'nnt');tag.textContent=label;type.append(tag);
  createCell(tr,v.mst);
  createCell(tr,r?.found===false?'Người dùng ghi nhận không thấy kết quả':r?.name||'Chưa có kết quả');
  createCell(tr,r?.address||'—');
  createCell(tr,r?.office||'—');
  const td=createCell(tr,r?.status||'—');
  const note=document.createElement('div');note.className='mst-source';
  note.textContent=r?.found===false?'Chưa xác minh không tồn tại':r?.serverVerified?
   (portal==='personal'?'Đã xác minh TNCN tại cổng Thuế':'Nhận trực tiếp từ cổng Thuế'):
   r?'Dữ liệu tham khảo / người dùng ghi nhận':'Chưa đối chiếu';
  td.append(note);tbody.append(tr);
 }
 for(const {value:v,index:i} of subset){
  const checks=v.officialChecks||{},group=document.createElement('tr');
  group.className='mst-group';
  const td=createCell(group,'#'+(i+1)+' · '+v.mst);td.colSpan=7;
  const actions=document.createElement('div');actions.className='mst-personal-actions';
  actions.append(button('Tra NTT',()=>openOfficial(i,'business')),
   button('Tra TNCN',()=>openOfficial(i,'personal')));
  if(v.type==='personal')actions.append(button('Đối chiếu cả hai',()=>openOfficial(i,'personal',true)));
  actions.append(button('Sao chép MST',async()=>{try{await navigator.clipboard.writeText(v.mst);status('Đã sao chép MST.')}catch{status('Không thể sao chép tự động.')}}));
  for(const [portal,label] of [['business','Mở cổng NTT'],['personal','Mở cổng TNCN']]){
   const a=document.createElement('a');a.href=window.MstOfficial.officialUrl(v.mst,portal);
   a.target='_blank';a.rel='noopener noreferrer';a.textContent=label;actions.append(a);
  }
  td.append(actions);tbody.append(group);
  if(v.name)recordRow(v,v.personalOnly?'TNCN · API':'NTT · API',v,v.personalOnly?'personal':'business');
  if(v.personalApiRecord)recordRow(v,'TNCN · API',v.personalApiRecord,'personal');
  if(v.type==='personal'||checks.business||!v.name)recordRow(v,'NTT',checks.business,'business');
  if(v.type==='personal'||checks.personal)recordRow(v,'TNCN',checks.personal,'personal');
  if(checks.business?.name&&checks.personal?.name){
   const tr=document.createElement('tr'),cell=createCell(tr,window.MstOfficial.comparePortalNames(checks,v.mst));
   cell.colSpan=7;cell.className='mst-source';tbody.append(tr);
  }
  for(const related of v.relatedRecords||[])recordRow(v,'NTT · liên quan',related,'business');
 }
 if(!subset.length){
  const tr=document.createElement('tr'),td=createCell(tr,completed?'Không có kết quả theo bộ lọc.':'Chưa có kết quả tra cứu.');
  td.colSpan=7;td.className='mst-empty';tbody.append(tr);
 }
 $('mstResultCount').textContent='Danh sách chi tiết ('+subset.length+'/'+completed+')';
 counts();
}
async function requestRegion(batch,region){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),22000);
 try{
  const target=API+'?forceFunctionRegion='+encodeURIComponent(region);
  const res=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({codes:batch.map(x=>x.display)}),signal:ctrl.signal,cache:'no-store'});
  const body=await res.json().catch(()=>null);
  if(!res.ok)throw Error(body?.error==='rate_limited'?
   'Máy chủ tạm giới hạn lượt, thử lại sau.':
   body?.error==='invalid_tax_code'?'Có MST không đúng định dạng.':
   'Máy chủ tra cứu tạm lỗi HTTP '+res.status);
  if(!Array.isArray(body?.data)||body.data.length!==batch.length)
   throw Error('Máy chủ chưa trả đủ kết quả.');
  return body.data;
 }finally{clearTimeout(timer)}
}
async function requestBatch(batch){
 // Single Edge region avoids duplicate billable XInvoice lookups when upstream
 // is unavailable; the backend handles one lookup and rate limiting.
 return requestRegion(batch,'ap-southeast-1');
}
const errorFor=(item,error)=>({mst:item.display,type:item.kind,name:'',
 address:'',office:'',status:'Chưa xác minh',verified:false,
 source:'Không có phản hồi xác thực',error:error?.name==='AbortError'?'upstream_unavailable':
  error?.message?.includes('giới hạn')?'rate_limited':'upstream_unavailable'});
async function run(){
 if(running)return;
 const parsed=parseInput();
 if(!parsed.valid.length){status('Vui lòng nhập ít nhất một MST hợp lệ: 10 số, 10 số–3 số hoặc 12 số.');return}
 if(parsed.valid.length>20){status('Chỉ hỗ trợ tối đa 20 MST một lượt. Hãy giảm danh sách.');return}
 if(!parsed.invalid.length&&parsed.valid.length===1&&parsed.valid[0].kind==='personal')return runPersonal();
 running=true;const stamp=++sequence;
 let caps;
 try{caps=await getApiCapabilities()}
 catch{caps={xinvoiceConfigured:false,personalApiConfigured:false,unknown:true}}
 if($('mstOfficialDialog').open)$('mstOfficialDialog').close();
 setBusy(true);$('mstFilter').value='all';
 state.length=0;total=parsed.valid.length;completed=0;render();
 $('mstState').textContent='Đang thử tra cứu XInvoice (ưu tiên API tax-payer). Cổng Thuế dùng CAPTCHA khi cần đối chiếu.';
 const apiStatus=$('mstApiStatus');
 if(apiStatus)apiStatus.textContent=caps.unknown?
  'Chưa kiểm tra được trạng thái XInvoice. Vui lòng thử lại.':
  caps.xinvoiceConfigured?
   'XInvoice đã có API key: ưu tiên /tax-payer cho DN/chi nhánh/HKD 12 số.':
   'Chưa cấu hình API key: AutoTax sẽ thử GET XInvoice công khai; nếu bị từ chối cần client-id và api-key.';
 status(parsed.invalid.length?'Bỏ qua '+parsed.invalid.length+' mã sai định dạng: '+
  parsed.invalid.slice(0,3).join(', '):'');
 const chunks=[];
 for(let i=0;i<parsed.valid.length;i+=4)chunks.push({
  index:i,items:parsed.valid.slice(i,i+4)
 });
 try{
  // Two server batches at once, each broker batch is internally bounded to 3 queries.
  let next=0;
  async function worker(){
   for(;;){
    const i=next++;if(i>=chunks.length||stamp!==sequence)return;
    const {index,items}=chunks[i];
    let data;
    // The user explicitly requested these lookups. The Edge broker only
    // exposes 12-digit XInvoice results when they are labeled household HKD.
    // Never gate the request on a separately fetched capability flag: the
    // API may permit a public GET even without configured credentials.
    try{data=await requestBatch(items)}
    catch(error){data=items.map(item=>errorFor(item,error))}
    if(stamp!==sequence)return;
    for(let j=0;j<items.length;j++){
     const item=items[j],out=data[j]||errorFor(item);
     // Never invent CQT status or personal taxpayer names.
     state[index+j]={...out,mst:item.display,type:item.kind,
      verified:out.verified===true&&!!String(out.name||'').trim(),apiVerified:out.verified===true&&!!String(out.name||'').trim()};
     completed++;
    }
    render();
    $('mstState').textContent='Đang xử lý '+completed+'/'+total+' mã số thuế';
   }
  }
  await Promise.all(Array.from({length:Math.min(chunks.length,2)},()=>worker()));
  $('mstState').textContent='Đã xử lý toàn bộ danh sách.';
  status('Tra được '+state.filter(x=>x?.verified).length+'/'+total+
   ' MST có dữ liệu từ API. Các MST chưa có dữ liệu cần đối chiếu nguồn chính thức'+
   (parsed.valid.some(x=>x.kind==='personal')?
    '; mã 12 số có thể đối chiếu NTT và TNCN riêng.':'.'));
 }finally{running=false;setBusy(false);render()}

}
// TNCN-only lookup: use the approved personal API when configured and
// automatically fall back to the official GDT CAPTCHA when it is unavailable.
async function runPersonal(){
 if(running)return status('Đang có yêu cầu tra cứu khác.');
 const parsed=parseInput();
 if(parsed.invalid.length||parsed.valid.length!==1||parsed.valid[0].kind!=='personal')
  return status('Tra TNCN yêu cầu đúng một mã định danh 12 chữ số. Không nhập cùng MST khác.');
 const code=parsed.valid[0].display,stamp=++sequence;
 if($('mstOfficialDialog').open)$('mstOfficialDialog').close();
 state.length=0;total=1;completed=0;
 $('mstFilter').value='all';
 state[0]={mst:code,type:'personal',personalOnly:true,name:'',address:'',office:'',
  status:'Đang tra cứu NTT / TNCN',source:'',verified:false,apiVerified:false};
 running=true;
 setBusy(true);
 $('mstState').textContent='Đang tra cứu NTT và kiểm tra quyền API TNCN 12 số…';
 render();
 let matched=false,explanation='';
 try{
  const caps=await getApiCapabilities();
  if(stamp!==sequence)return;
  // Preserve the existing NTT/HKD lookup. It is independent of the approved personal API.
  const businessTask=requestBatch(parsed.valid).then(data=>{
   if(stamp!==sequence)return;
   const out=data[0];
   if(!out||normalize(out.mst)?.digits!==code||out.personalOnly===true)return;
   const verified=out.verified===true&&!!String(out.name||'').trim();
   state[0]={...state[0],...out,mst:code,type:'personal',personalOnly:false,apiVerified:verified,
    verified:verified||!!state[0].personalApiRecord};
   render();
  }).catch(()=>{});
  if(caps.personalApiConfigured){
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),23000);
   try{
    const res=await fetch(API+'?forceFunctionRegion=ap-southeast-1',{
     method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({op:'personal_lookup',identifier:code}),
     cache:'no-store',signal:ctrl.signal
    });
    const data=await res.json().catch(()=>null);
    if(data?.success&&data.found&&data.record?.mst===code&&
       data.record?.personalOnly===true&&String(data.record?.name||'').trim()){
     state[0]={...state[0],personalApiRecord:{...data.record},verified:true};
     matched=true;
    }else{
     const error=data?.error||'personal_api_unavailable';
     explanation={
      personal_api_not_approved:'Pay2S chưa cấp quyền tra cứu cá nhân 12 số (HTTP 403).',
      personal_api_invalid_key:'Secret Key Pay2S không hợp lệ (HTTP 401).',
      personal_api_not_found:'Pay2S chưa có bản ghi khớp; không có nghĩa MST không tồn tại.',
      personal_api_not_configured:'Chưa cấu hình quyền tra cứu cá nhân Pay2S trong Supabase.',
      personal_api_rate_limited:'Pay2S đang giới hạn lượt tra cứu.',
      personal_api_business_only:'API chỉ trả dữ liệu HKD; không dùng tên HKD làm tên cá nhân.',
      personal_api_identifier_mismatch:'API trả sai mã định danh; bỏ qua để tránh nhầm người.'
     }[error]||'API TNCN chưa trả dữ liệu cá nhân hợp lệ.';
    }
   }catch(e){
    explanation=e?.name==='AbortError'?'Hết thời gian phản hồi từ API TNCN.':
     'Không kết nối được API TNCN.';
   }finally{clearTimeout(timer)}
  }else{
   explanation='Chưa xác nhận quyền API TNCN 12 số; dùng xác minh thủ công.';
  }
  await businessTask;
 }finally{
  running=false;completed=1;
  setBusy(false);
  render();
 }
 if(stamp!==sequence)return;
 if(matched){
  $('mstState').textContent='Đã nhận dữ liệu TNCN từ API Pay2S';
  status('Đã nhận dữ liệu TNCN tham khảo. Đối chiếu riêng từng cổng Thuế.');
  openOfficial(0,'business',true);
 }else{
  state[0]={...state[0],personalApiError:'personal_portal_required'};
  render();
  $('mstState').textContent='Tra TNCN 12 số · đối chiếu cổng Thuế bằng CAPTCHA';
  status((explanation?explanation+' ':'')+'Chuyển sang CAPTCHA cổng Thuế TNCN.');
  openOfficial(0,'personal',true);
 }
}
function exportXlsx(){
 const rows=state.filter(Boolean);
 if(!rows.length||!window.Xlsx)return status('Chưa có kết quả để xuất Excel.');
 const array=rows.map((r,i)=>{
  const checks=r.officialChecks||{};
  const fields=(p)=>p?[p.found===false?
     'Người dùng ghi nhận không tìm thấy · chưa xác minh máy chủ':
     p.serverVerified?'Nhận trực tiếp từ cổng Thuế':'Có dữ liệu người dùng nhập · chưa xác minh máy chủ',p.name||'',
    p.address||'',p.office||'',p.status||'']:
    ['Chưa đối chiếu','','','',''];
  return [i+1,r.mst,r.type==='personal'?'Cá nhân':r.type==='branch'?'Chi nhánh':'Tổ chức',
   r.name||'',r.address||'',r.office||'',r.status||'',
   (r.apiVerified??r.verified)?'Có dữ liệu API tham khảo':'Chưa xác minh API',r.source||'',
   ...fields(checks.business),...fields(checks.personal),
   window.MstOfficial.comparePortalNames(checks,r.mst),r.orgType||'',r.updatedAt||'',r.relatedCount||'',
   ...['name','address','office','status','source'].map(k=>r.personalApiRecord?.[k]||'')];
 });
 const book=[{name:'Tra cứu MST',columns:columns.map(header=>({header,width:32})),rows:array}];
 try{
  const data=window.Xlsx.buildXlsx(book),blob=new Blob([data],
   {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='AutoTax_TraCuu_MST_'+new Date().toISOString().slice(0,10)+'.xlsx';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }catch(e){status('Không xuất được Excel: '+(e.message||e))}
}
// Clipboard data is ephemeral. No localStorage and no server upload.
function clearOfficial(){
 officialSelection=null;officialParsed=null;officialCaptchaSession='';
 $('mstOfficialPaste').value='';
 $('mstOfficialCaptchaInput').value='';
 $('mstOfficialCaptchaImage').hidden=true;
 $('mstOfficialCaptchaImage').removeAttribute('src');
 $('mstOfficialCaptchaInput').disabled=true;
 $('mstOfficialCaptchaSubmit').disabled=true;
 for(const id of ['mstOfficialName','mstOfficialAddress','mstOfficialOffice','mstOfficialStatus'])
  $(id).value='';
 $('mstOfficialConfirm').checked=false;
 $('mstOfficialSave').disabled=true;
 $('mstOfficialNoResult').disabled=true;
 $('mstOfficialNotice').textContent='';
}
async function officialApi(payload){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),22000);
 try{
  const res=await fetch(API+'?forceFunctionRegion=ap-southeast-1',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
   cache:'no-store',signal:ctrl.signal
  });
  const data=await res.json().catch(()=>({}));
  if(!res.ok||data.success===false)throw Error(
   data.error==='captcha_invalid'?'CAPTCHA không đúng. Hãy bấm Đổi mã và thử lại.':
   data.error==='official_session_required'?'Phiên CAPTCHA đã hết. Hãy bấm Đổi mã.':
   data.error==='official_response_unrecognized'?
    'Cổng Thuế chưa trả bảng kết quả nhận diện được. Không có nghĩa MST không tồn tại. Hãy đổi CAPTCHA hoặc mở cổng trực tiếp.':
   /^official_(?:page|captcha)_(?:http_|network_unavailable)|^official_captcha_(?:unavailable|invalid_type)/.test(String(data.error||''))?
    'Máy chủ AutoTax chưa kết nối được cổng Thuế ('+data.error+'). Hãy mở cổng trực tiếp bên dưới.':
   data.error||('Cổng Thuế trả HTTP '+res.status));
  return data;
 }finally{clearTimeout(timer)}
}
async function loadOfficialCaptcha(){
 if(!officialSelection)return;
 officialSelection={...officialSelection};
 const selection=officialSelection,portal=selection.portal;
 const img=$('mstOfficialCaptchaImage'),hint=$('mstOfficialCaptchaHint');
 $('mstOfficialCaptchaReload').disabled=true;
 $('mstOfficialCaptchaSubmit').disabled=true;
 $('mstOfficialCaptchaInput').disabled=true;
 $('mstOfficialNotice').textContent='';
 hint.textContent='Đang tải CAPTCHA cổng Thuế '+(portal==='personal'?'TNCN':'doanh nghiệp / hộ kinh doanh')+'…';
 officialCaptchaSession='';officialParsed=null;
 for(const id of ['mstOfficialName','mstOfficialAddress','mstOfficialOffice','mstOfficialStatus'])$(id).value='';
 $('mstOfficialConfirm').checked=false;officialSaveState();
 $('mstOfficialCaptchaInput').value='';
 img.hidden=true;img.removeAttribute('src');
 img.onload=null;img.onerror=null;
 try{
  const data=await officialApi({op:'official_captcha',kind:portal});
  if(officialSelection!==selection||selection.portal!==portal)return;
  if(!data.image||!String(data.image).startsWith('data:image/')||!data.session)
   throw Error('Phản hồi CAPTCHA hoặc phiên không hợp lệ.');
  img.onload=()=>{
   if(officialSelection!==selection||selection.portal!==portal)return;
   img.hidden=false;
   $('mstOfficialCaptchaInput').disabled=false;
   $('mstOfficialCaptchaSubmit').disabled=false;
   hint.textContent='Nhập mã xác nhận trong ảnh để tra cứu cổng này.';
  };
  img.onerror=()=>{
   if(officialSelection!==selection||selection.portal!==portal)return;
   officialCaptchaSession='';
   img.hidden=true;
   $('mstOfficialCaptchaInput').disabled=true;
   $('mstOfficialCaptchaSubmit').disabled=true;
   hint.textContent='Ảnh CAPTCHA bị lỗi định dạng. Hãy bấm Đổi mã hoặc mở cổng Thuế trực tiếp bên dưới.';
  };
  officialCaptchaSession=String(data.session);
  img.src=String(data.image);
 }catch(error){
  if(officialSelection!==selection||selection.portal!==portal)return;
  hint.textContent='Không tải được CAPTCHA qua máy chủ AutoTax: '+String(error?.message||error)+
   ' Bạn có thể mở cổng chính thức ngay bên dưới và nhập CAPTCHA trực tiếp tại đó.';
 }finally{
  if(officialSelection===selection&&selection.portal===portal)
   $('mstOfficialCaptchaReload').disabled=false;
 }
}
async function submitOfficialLookup(){
 const s=officialSelection;if(!s)return;
 if($('mstOfficialCaptchaSubmit').disabled)return;
 const captcha=$('mstOfficialCaptchaInput').value.trim();
 if(!captcha)return $('mstOfficialNotice').textContent='Nhập CAPTCHA trên ảnh trước.';
 if(!officialCaptchaSession)return void loadOfficialCaptcha();
 $('mstOfficialCaptchaSubmit').disabled=true;
 officialParsed=null;$('mstOfficialConfirm').checked=false;officialSaveState();
 for(const id of ['mstOfficialName','mstOfficialAddress','mstOfficialOffice','mstOfficialStatus'])$(id).value='';
 $('mstOfficialNotice').textContent='Đang tra cứu trực tiếp trên cổng Thuế…';
 try{
  const data=await officialApi({
   op:'official_lookup',kind:s.portal,identifier:s.code,captcha,session:officialCaptchaSession
  });
  if(officialSelection!==s)return;
  if(data.error==='captcha_invalid'){
   $('mstOfficialNotice').textContent='CAPTCHA không đúng. Đang lấy mã mới…';
   await loadOfficialCaptcha();return;
  }
  if(data.found&&data.record&&normalize(data.record.mst)?.digits===normalize(s.code)?.digits){
   const record=data.record;
   officialParsed={ok:true,portal:s.portal,serverVerified:true,
    name:String(record.name||''),address:String(record.address||''),
    office:String(record.office||''),status:String(record.status||'')};
   for(const [id,key] of [['mstOfficialName','name'],['mstOfficialAddress','address'],
    ['mstOfficialOffice','office'],['mstOfficialStatus','status']])
    $(id).value=officialParsed[key]||'';
   $('mstOfficialConfirm').checked=false;
   $('mstOfficialNotice').textContent='Đã nhận dữ liệu từ cổng Thuế. Kiểm tra thông tin và tick xác nhận trước khi lưu.';
  }else{
   officialParsed=null;
   $('mstOfficialNotice').textContent='Cổng Thuế chưa trả dòng khớp với mã này. Có thể thử Đổi mã hoặc mở cổng chính thức để đối chiếu.';
  }
  officialSaveState();
 }catch(error){
  if(officialSelection===s)$('mstOfficialNotice').textContent='Tra cứu cổng Thuế chưa thành công: '+error.message;
 }finally{
  if(officialSelection===s)$('mstOfficialCaptchaSubmit').disabled=!officialCaptchaSession;
 }
}
function selectOfficialPortal(portal){
 if(!officialSelection||!['business','personal'].includes(portal))return;
 officialSelection={...officialSelection,portal};
 $('mstOfficialSource').value=portal;
 $('mstOfficialPaste').value='';
 officialParsed=null;
 for(const id of ['mstOfficialName','mstOfficialAddress','mstOfficialOffice','mstOfficialStatus'])
  $(id).value='';
 $('mstOfficialConfirm').checked=false;
 const selected=state[officialSelection.index]?.officialChecks?.[portal];
 $('mstOfficialType').textContent=portal==='personal'?
  'Cổng TNCN: có thể tra cứu mã 12 số tại ô Mã số thuế. Nhập CAPTCHA do chính cổng Thuế cung cấp; không dùng CAPTCHA của cổng doanh nghiệp.':
  'Cổng doanh nghiệp/hộ kinh doanh: mã 12 số cũng có thể trả về thông tin hộ kinh doanh. Cần CAPTCHA riêng của cổng này.';
 $('mstOfficialCaptchaFallback').href=window.MstOfficial.officialUrl(officialSelection.code,portal);
 $('mstOfficialNotice').textContent=selected?
  'Đã có kết quả đã lưu từ cổng này. Có thể tra lại bằng CAPTCHA để cập nhật.':
  'Đang chuẩn bị CAPTCHA cổng Thuế…';
 officialSaveState();
 void loadOfficialCaptcha();
}
function openOfficial(index,portal,paired=false){
 const v=state[index];
 if(!v||running)return status('Chỉ đối chiếu khi kết quả tra cứu đã tải xong.');
 clearOfficial();
 officialSelection={index,code:v.mst,stamp:sequence,portal,paired};
 $('mstOfficialCode').textContent=v.mst;
 $('mstOfficialPortalBusiness').href=window.MstOfficial.officialUrl(v.mst,'business');
 $('mstOfficialPortalPersonal').href=window.MstOfficial.officialUrl(v.mst,'personal');
 if(!$('mstOfficialDialog').open)$('mstOfficialDialog').showModal();
 selectOfficialPortal(portal);
}
function finishOfficialCheck(s){
 const row=state[s.index],other=s.portal==='personal'?'business':'personal';
 render();
 if(s.paired&&row?.type==='personal'&&!row.officialChecks?.[other]){
  selectOfficialPortal(other);
  status('Đã ghi nhận một cổng. Tiếp tục cổng còn lại với mã xác nhận riêng.');
  return true;
 }
 $('mstOfficialDialog').close();
 return false;
}
function setPortalRecord(s,record){
 const row=state[s.index],officialChecks={...(row.officialChecks||{}),[s.portal]:record};
 const apiVerified=row.apiVerified??row.verified;
 state[s.index]={...row,apiVerified,officialChecks,verified:!!apiVerified||!!row.personalApiRecord||
  Object.values(officialChecks).some(x=>x?.serverVerified===true&&x.found===true)};
}
function officialSaveState(){
 $('mstOfficialSave').disabled=!officialSelection||!officialParsed?.ok||
  officialParsed?.portal!==officialSelection?.portal||
  !$('mstOfficialConfirm').checked||!$('mstOfficialName').value.trim();
 $('mstOfficialNoResult').disabled=!officialSelection||!$('mstOfficialConfirm').checked;
}
$('mstOfficialCaptchaReload').addEventListener('click',()=>void loadOfficialCaptcha());
$('mstOfficialCaptchaSubmit').addEventListener('click',()=>void submitOfficialLookup());
$('mstOfficialCaptchaInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void submitOfficialLookup()}});
$('mstOfficialParse').addEventListener('click',()=>{
 if(!officialSelection)return;
 const parsed=window.MstOfficial.parseCopiedRow(
  $('mstOfficialPaste').value,officialSelection.code,officialSelection.portal);
 officialParsed=parsed.ok?parsed:null;
 $('mstOfficialNotice').textContent=parsed.ok?
  'Mã đã khớp với dòng dán. Hãy kiểm tra các trường trước khi lưu. KHÔNG phải xác minh qua API.':
  parsed.reason;
 for(const [id,key] of [['mstOfficialName','name'],['mstOfficialAddress','address'],
  ['mstOfficialOffice','office'],['mstOfficialStatus','status']])
  $(id).value=parsed.ok?parsed[key]||'':'';
 $('mstOfficialConfirm').checked=false;
 officialSaveState();
});
for(const id of ['mstOfficialName','mstOfficialAddress','mstOfficialOffice','mstOfficialStatus'])
 $(id).addEventListener('input',officialSaveState);
$('mstOfficialConfirm').addEventListener('change',officialSaveState);
$('mstOfficialSource').addEventListener('change',value=>selectOfficialPortal($('mstOfficialSource').value));
$('mstOfficialSave').addEventListener('click',()=>{
 const s=officialSelection;
 if(!s||!officialParsed?.ok||officialParsed.portal!==s.portal||
  !$('mstOfficialConfirm').checked||!String($('mstOfficialName').value||'').trim())return;
 const row=state[s.index];
 if(running||sequence!==s.stamp||!row||
  normalize(row.mst)?.digits!==normalize(s.code)?.digits)
  return $('mstOfficialNotice').textContent='Danh sách đã đổi. Hãy tra cứu và đối chiếu lại.';
 const viaServer=!!officialParsed.serverVerified&&[['mstOfficialName','name',250],['mstOfficialAddress','address',450],['mstOfficialOffice','office',250],['mstOfficialStatus','status',250]].every(([id,key,max])=>String($(id).value||'').trim().slice(0,max)===String(officialParsed[key]||'').trim().slice(0,max));
 const record={found:true,
  name:$('mstOfficialName').value.trim().slice(0,250),
  address:$('mstOfficialAddress').value.trim().slice(0,450),
  office:$('mstOfficialOffice').value.trim().slice(0,250),
  status:$('mstOfficialStatus').value.trim().slice(0,250),
  source:window.MstOfficial.officialUrl(s.code,s.portal),
  matchedClipboard:!viaServer,
  serverVerified:viaServer,
  manuallyCheckedAt:new Date().toISOString()
 };
 setPortalRecord(s,record);
 if(finishOfficialCheck(s))return;
 status('Đã ghi nhận dữ liệu '+(viaServer?'nhận trực tiếp qua CAPTCHA':'do người dùng dán')+' cho '+s.code+' từ cổng '+
  (s.portal==='business'?'doanh nghiệp':'TNCN')+
  (state[s.index]?.officialChecks?.business&&state[s.index]?.officialChecks?.personal?'. Đã ghi nhận cả hai cổng.':'. Cổng còn lại vẫn phải kiểm tra riêng.'));
});
// An absent result is also a user-reported observation, not a government
// response verified by AutoTax. It must not erase the other portal's check.
$('mstOfficialNoResult').addEventListener('click',()=>{
 const s=officialSelection,row=s&&state[s.index];
 if(!s||!row||running||s.stamp!==sequence||!$('mstOfficialConfirm').checked||
  normalize(row.mst)?.digits!==normalize(s.code)?.digits)return;
 const record={found:false,name:'',address:'',office:'',
  status:'Người dùng ghi nhận không tìm thấy kết quả',
  source:window.MstOfficial.officialUrl(s.code,s.portal),
  matchedClipboard:false,manuallyCheckedAt:new Date().toISOString()};
 setPortalRecord(s,record);
 if(finishOfficialCheck(s))return;
 status('Đã ghi nhận người dùng KHÔNG thấy kết quả ở cổng '+
  (s.portal==='business'?'DN':'TNCN')+' cho '+s.code+
  '. Điều này không xác nhận MST không tồn tại và không thay thế tra cứu nguồn chính thức.');
});
$('mstOfficialClose').addEventListener('click',()=>$('mstOfficialDialog').close());
$('mstOfficialDialog').addEventListener('close',()=>{if(!$('mstOfficialDialog').open)clearOfficial()});

$('mstInput').addEventListener('input',()=>{
 const x=parseInput(),n=x.valid.length;
 $('mstInputCount').textContent=n+' mã'+(x.invalid.length?' · '+x.invalid.length+' sai định dạng':'');
});
$('mstFilter').addEventListener('change',render);
$('startMst').addEventListener('click',()=>void run());
$('startPersonalMst')?.addEventListener('click',()=>void runPersonal());
$('downloadMst').addEventListener('click',exportXlsx);
render();
// Read-only capability check. Never transmit a personal identifier until the
// provider has been explicitly configured for 12-digit personal lookups.
void getApiCapabilities().then(caps=>{
 const el=$('mstApiStatus');
 if(!el)return;
 el.textContent=caps.unknown?'Chưa kết nối được XInvoice; bạn vẫn có thể đối chiếu trên cổng Thuế.':
  caps.xinvoiceConfigured?'XInvoice đã cấu hình: tra cứu DN, chi nhánh, HKD 12 số.':
  'XInvoice chưa có API key: vẫn thử GET công khai; nếu bị từ chối cần client-id/api-key. Không dùng VietQR.';
 const personal=$('mstPersonalApiStatus');
 if(personal)personal.textContent=caps.personalApiConfigured?
  'TNCN 12 số: đã cấu hình Pay2S (quyền thực tế kiểm tra khi tra cứu).':
  caps.unknown?'TNCN 12 số: chưa kiểm tra được cấu hình API.':
  'TNCN 12 số: chưa có quyền API Pay2S, dùng CAPTCHA cổng Thuế cá nhân.';
});
})();