// "Cấu hình chữ ký" (comparison signature) and the "PDF nhanh" tab.
// PDF nhanh is /pdf/ (built from /pdf); its frame stays alive while switching tabs.
export function createSettings({signature,head,toast,fail}){
 const $=id=>document.getElementById(id);
 let frame=null,previewURL=null;

 function showFrame(on){
  if(on&&!frame){
   frame=document.createElement('iframe');
   frame.className='pdf-nhanh-frame';frame.title='PDF nhanh';frame.src='/pdf/';
   $('pageBody').after(frame);
  }
  if(frame)frame.hidden=!on;
 }
 // Called after every view render: the frame is visible only on the PDF nhanh tab.
 function onView(view){showFrame(view==='pdfnhanh')}
 function reset(){if(frame){frame.remove();frame=null}signature.reset()}
 function refreshFrame(){try{frame?.contentWindow?.tpReloadSignature?.()}catch{}}

 function pdfNhanh(){
  head('PDF nhanh','Toàn bộ chức năng trang /pdf (đối chiếu CCCD, giấy tờ, tạo & ghép PDF); ảnh chụp được nắn thẳng bằng OpenCV ngay trên máy.',
   '<a class="btn ghost" href="/pdf/" target="_blank" rel="noopener">Mở tab riêng</a>');
  $('pageBody').replaceChildren();
  showFrame(true);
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
   await paint();refreshFrame();
  });
  $('signatureRemove').addEventListener('click',async()=>{
   try{await signature.remove();toast('Đã xóa chữ ký đối chiếu.')}catch(e){fail(e)}
   await paint();refreshFrame();
  });
  void paint();
 }
 return {settings,pdfNhanh,onView,reset};
}
