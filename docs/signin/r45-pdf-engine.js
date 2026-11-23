/* R45 • one controller for the scene 05 PDF-source mockup.
 * Preview uses owner-supplied redacted images. No PDF export, generator,
 * provider retrieval, watermark, signature or backend data is changed. */
(()=>{'use strict';
 const init=()=>{
  const stage=document.getElementById('pdf-source-stage');
  const buttons=[...document.querySelectorAll('#pdf-source [data-pdf-mode]')];
  const title=document.getElementById('pdf-stage-title');
  const description=document.getElementById('pdf-stage-description');
  const output=document.getElementById('pdf-output-label');
  const file=document.getElementById('pdf-filename');
  if(!stage||buttons.length!==2||!title||!description||!output||!file)return;
  const scenarios={
   original:{
    title:'PDF gốc nhà phát hành',
    description:'Truy xuất bản PDF chính thức',
    output:'Chứa PDF gốc · không kèm PDF dựng',
    name:'PDF_Goc_5801458577_1C26TTK1985.pdf',
    image:'/assets/pdf-demo-goc-user-20261123.jpg',
    previewTitle:'Xem thử PDF gốc nhà phát hành',
    alt:'Ảnh mẫu PDF gốc do người dùng cung cấp, đã che thông tin nhận dạng'
   },
   fallback:{
    title:'PDF dựng AutoTax',
    description:'Dùng khi không lấy được bản gốc',
    output:'Chứa PDF dựng · không có PDF CQT',
    name:'PDF_Dung_Lai_5801458577_1C26TTK1985.pdf',
    image:'/assets/pdf-demo-dung-user-20261123.png',
    previewTitle:'Xem thử PDF dựng AutoTax',
    alt:'Ảnh mẫu PDF dựng AutoTax do người dùng cung cấp, đã che thông tin nhận dạng'
   }
  };
  const copy=stage.querySelector('div');
  const tick=stage.querySelector('.flow-check');
  if(!copy||!tick)return;
  const right=document.createElement('div');
  right.className='at-pdf-stage-side';
  const preview=document.createElement('button');
  preview.type='button';
  preview.className='at-pdf-stage-preview';
  preview.textContent='Xem thử';
  preview.title='Mở ảnh mẫu hóa đơn đang chọn';
  preview.setAttribute('aria-haspopup','dialog');
  right.append(preview,tick);
  stage.append(right);
  let mode='original',revision=0,dialog=null,sampleImage=null,sampleTitle=null;
  const reduced=()=>window.matchMedia?.('(prefers-reduced-motion:reduce)')?.matches;
  const motion=async(el,keyframes,time)=>{
   if(reduced()||typeof el.animate!=='function')return;
   const anim=el.animate(keyframes,{duration:time,easing:'cubic-bezier(.2,.77,.22,1)',fill:'both'});
   try{await anim.finished;}catch{}finally{anim.cancel();}
  };
  const select=async(next)=>{
   if(!scenarios[next]||next===mode)return;
   const rev=++revision;
   const direction=next==='fallback'?1:-1;
   const targets=[copy,output,file];
   await Promise.all(targets.map(el=>motion(el,[
    {opacity:1,transform:'translateX(0)'},
    {opacity:0,transform:'translateX('+(-26*direction)+'px)'}
   ],165)));
   if(rev!==revision)return;
   mode=next;
   const data=scenarios[mode];
   title.textContent=data.title;
   description.textContent=data.description;
   output.textContent=data.output;
   file.textContent=data.name;
   buttons.forEach(b=>{
    const active=b.dataset.pdfMode===mode;
    b.classList.toggle('is-current',active);
    b.setAttribute('aria-pressed',String(active));
   });
   await Promise.all(targets.map(el=>motion(el,[
    {opacity:0,transform:'translateX('+(28*direction)+'px)'},
    {opacity:1,transform:'translateX(0)'}
   ],280)));
  };
  const ensureDialog=()=>{
   if(dialog)return;
   dialog=document.createElement('dialog');
   dialog.id='atR45PdfSampleDialog';
   dialog.setAttribute('aria-label','Xem trước ảnh hóa đơn mẫu');
   dialog.innerHTML='<div class="at-r45-sample-head"><div><strong></strong><small>Ảnh mẫu đã che thông tin · không phải hóa đơn tải xuống</small></div><button type="button" class="at-r45-sample-close">Đóng</button></div><div class="at-r45-sample-body"><img alt="" loading="eager"></div>';
   sampleTitle=dialog.querySelector('strong');
   sampleImage=dialog.querySelector('img');
   dialog.querySelector('.at-r45-sample-close').addEventListener('click',()=>dialog.close());
   dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
   document.body.append(dialog);
  };
  buttons.forEach(b=>b.addEventListener('click',()=>{void select(b.dataset.pdfMode)}));
  preview.addEventListener('click',()=>{
   ensureDialog();
   const data=scenarios[mode];
   sampleTitle.textContent=data.previewTitle;
   sampleImage.src=data.image;
   sampleImage.alt=data.alt;
   dialog.querySelector('.at-r45-sample-body').scrollTop=0;
   if(!dialog.open)dialog.showModal();
  });
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
 else init();
})();