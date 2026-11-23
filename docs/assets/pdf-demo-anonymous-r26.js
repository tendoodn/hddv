/* AutoTax R27: exact redacted invoice photographs supplied by owner.
 * This read-only preview never downloads the images as invoice PDFs and
 * never changes the AutoTax production PDF renderer. */
(()=>{'use strict';
 const modes=[...document.querySelectorAll('[data-pdf-mode]')];
 if(modes.length!==2)return;
 const samples={
  original:{
   src:'/assets/pdf-demo-goc-user-20261123.jpg',
   title:'Xem thử PDF gốc nhà phát hành',
   alt:'Ảnh mẫu PDF gốc nhà phát hành do người dùng cung cấp, các trường nhận dạng chính đã che'
  },
  fallback:{
   src:'/assets/pdf-demo-dung-user-20261123.png',
   title:'Xem thử PDF dựng AutoTax',
   alt:'Ảnh mẫu PDF dựng AutoTax do người dùng cung cấp, các trường nhận dạng chính đã che'
  }
 };
 let dialog=null,img=null,title=null;
 const open=mode=>{
  const sample=samples[mode];if(!sample)return;
  if(!dialog){
   dialog=document.createElement('dialog');
   dialog.id='atAnonymousPdfDialog';dialog.setAttribute('aria-label','Xem thử ảnh hóa đơn mẫu');
   const head=document.createElement('div');head.className='at-pdf-sample-head';
   const heading=document.createElement('div');
   title=document.createElement('strong');
   const note=document.createElement('small');
   note.textContent='Ảnh mẫu đã che thông tin · không phải tệp hóa đơn tải xuống';
   heading.append(title,note);
   const close=document.createElement('button');close.type='button';close.className='at-pdf-sample-close';
   close.textContent='Đóng';close.addEventListener('click',()=>dialog.close());
   head.append(heading,close);
   const viewport=document.createElement('div');viewport.className='at-pdf-sample-body';
   img=document.createElement('img');img.className='at-pdf-sample-image';img.draggable=false;
   img.decoding='async';img.loading='eager';img.referrerPolicy='same-origin';
   viewport.append(img);dialog.append(head,viewport);document.body.append(dialog);
   dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
  }
  title.textContent=sample.title;
  img.alt=sample.alt;
  img.src=sample.src;
  dialog.querySelector('.at-pdf-sample-body').scrollTop=0;
  if(!dialog.open)dialog.showModal();
 };
 for(const button of modes){
  const mode=button.dataset.pdfMode;
  if(!samples[mode])continue;
  const wrapper=document.createElement('div');wrapper.className='autotax-pdf-mode-wrap';
  button.replaceWith(wrapper);wrapper.append(button);
  const preview=document.createElement('button');preview.type='button';
  preview.className='autotax-pdf-see';preview.textContent='Xem thử';
  preview.setAttribute('aria-label','Xem thử ảnh '+(mode==='original'?'PDF gốc':'PDF dựng'));
  preview.addEventListener('click',()=>open(mode));
  wrapper.append(preview);
 }
})();
