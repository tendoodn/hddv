// "Cấu hình chữ ký" (comparison signature) and the "PDF nhanh" tab.
// PDF nhanh is mounted directly in the workspace; its state stays alive while switching tabs.
export function createSettings({signature,head,toast,fail,openSignature}){
 const $=id=>document.getElementById(id);
 let host=null,pdf=null,previewURL=null,mountGeneration=0,viewNow=null;
 async function showPdf(){
  if(host){$('pageBody').append(host);pdf?.setActive(true);return}
  const generation=++mountGeneration;
  host=document.createElement('section');host.className='pdf-nhanh-native';$('pageBody').append(host);
  const target=host;target.textContent='Đang tải công cụ PDF…';
  try{
   const {mountPdfNhanh}=await import('/tp/tp-embedded.mjs?v=cccd-preserve1');
   if(generation!==mountGeneration||host!==target)return;
   target.replaceChildren();
   pdf=mountPdfNhanh(target,{getSignature:()=>signature.get({fresh:true}),openSignature});
   pdf.setActive(viewNow==='pdfnhanh');
  }catch(e){if(generation===mountGeneration&&host===target){target.remove();host=null;fail(e)}}
 }
 function onView(view){viewNow=view;if(view!=='pdfnhanh')pdf?.setActive(false)}
 function reset(){mountGeneration++;pdf?.dispose();pdf=null;host?.remove();host=null;viewNow=null;if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;signature.reset()}
 function refreshPdf(){void pdf?.refreshSignature()}
 function pdfNhanh(){
  viewNow='pdfnhanh';
  head('PDF nhanh','Đối chiếu CCCD, giấy tờ, tạo và ghép PDF ngay trên thiết bị.');
  $('pageBody').replaceChildren();
  void showPdf();
 }

 async function paint(){
  const box=$('signaturePreview'),remove=$('signatureRemove');if(!box)return;
  if(previewURL){URL.revokeObjectURL(previewURL);previewURL=null}
  if(!signature.enabled()){box.textContent='Kho R2 chưa bật nên chưa lưu được chữ ký.';$('signaturePick').hidden=true;return}
  box.textContent='Đang tải…';
  try{
   const blob=await signature.get();
   if(!$('signaturePreview'))return;
   if(!blob){box.textContent='Chưa có chữ ký. PDF đối chiếu sẽ chỉ ghi “Bản đối chiếu - chưa xác nhận”.';remove.hidden=true;return}
   previewURL=URL.createObjectURL(blob);
   const img=new Image();img.alt='Chữ ký đối chiếu của bạn';img.src=previewURL;
   box.replaceChildren(img);remove.hidden=false;
  }catch(e){box.textContent=e.message||'Không tải được chữ ký.'}
 }
 function settings(){
  head('Cấu hình chữ ký','Chữ ký đối chiếu của riêng bạn, dùng khi xuất PDF đối chiếu CCCD / GPKD và trong PDF nhanh.');
  $('pageBody').innerHTML='<div class="panel settings-card"><div class="panel-head"><div><h3>Chữ ký đối chiếu</h3>'+
   '<p>Ảnh gồm dòng “Đã đối chiếu bản gốc”, chữ ký và họ tên. Chỉ bạn xem và thay được ảnh này. Khi tải PDF trực tiếp từ hồ sơ đã cắt, chữ ký này tự động được gắn. Khi cắt và xem trước, bạn vẫn có thể bỏ tích “Gắn chữ ký đối chiếu”. Xóa chữ ký để ngừng gắn tự động.</p></div></div>'+
   '<div id="signaturePreview" class="signature-preview" aria-live="polite"></div>'+
   '<div class="form-actions settings-actions"><label class="btn primary" id="signaturePick">Tải ảnh chữ ký<input type="file" id="signatureFile" accept="image/png,image/jpeg,image/webp" hidden></label>'+
   '<button type="button" class="btn ghost" id="signatureRemove" hidden>Xóa chữ ký</button></div>'+
   '<p class="small-note">PNG, JPG hoặc WEBP, tối đa 10 MB. Ảnh được xử lý ngay trên máy: tự cắt khoảng trắng, làm nền trong suốt rồi lưu vào kho riêng tư.</p></div>';
  $('signatureFile').addEventListener('change',async ev=>{
   const file=ev.target.files?.[0];ev.target.value='';if(!file)return;
   $('signaturePreview').textContent='Đang xử lý và lưu chữ ký…';
   try{await signature.save(file);toast('Đã lưu chữ ký đối chiếu.')}catch(e){fail(e)}
   await paint();refreshPdf();
  });
  $('signatureRemove').addEventListener('click',async()=>{
   try{await signature.remove();toast('Đã xóa chữ ký đối chiếu.')}catch(e){fail(e)}
   await paint();refreshPdf();
  });
  void paint();
 }
 return {settings,pdfNhanh,onView,reset};
}
