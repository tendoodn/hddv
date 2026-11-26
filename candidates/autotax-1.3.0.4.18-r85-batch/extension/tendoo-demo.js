/* AutoTax demo: per-invoice Tendoo import queue, restricted to verified SKU matches. */
(() => {'use strict';
const KEY='autotax_demo_tendoo_queue', PENDING='autotax_demo_tendoo_pending', TTL=2*60*60*1000;
const $=id=>document.getElementById(id);
const formatDate=x=>{const d=new Date(x);return Number.isNaN(d.valueOf())?String(x||'—').slice(0,10):d.toLocaleDateString('vi-VN')};
const clean=v=>String(v||'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,65);
const validLines=lines=>(lines||[]).filter(x=>x?.ten&&Number(x.sl)>0&&Number.isFinite(Number(x.dgia))&&Number(x.dgia)>=0);
let queue=null,busy=false;
function status(s,err=false){$('status').textContent=s;$('status').className=err?'err':'ok'}
async function session(){
 const [stored,login]=await Promise.all([chrome.storage.session.get(KEY),chrome.storage.local.get('autotax_license_session_v1')]);
 const q=stored[KEY],user=login.autotax_license_session_v1?.user?.id;
 if(!q||q.version!==1||q.platform!=='tendoo'||!user||q.userId!==user||
    Date.now()-Number(q.createdAt)>TTL||Number(q.createdAt)>Date.now()+60000)
   throw Error('Không có phiên khớp SKU hợp lệ cho tài khoản này. Hãy quét lại hóa đơn từ Add-on.');
 if(!Array.isArray(q.products)||!q.products.length||!Array.isArray(q.invoices))
   throw Error('Dữ liệu phiên nhập hàng không hợp lệ.');
 return q;
}
function invoiceReady(item){
 if(!Array.isArray(item.lines)||!item.lines.length)return false;
 if(validLines(item.lines).length!==item.lines.length)return false;
 return TendooImport.canImportInvoice(item.row,item.lines,queue.products,queue.links||{});
}
function textCell(tr,value){const td=document.createElement('td');td.textContent=String(value??'');tr.append(td);return td}
function render(){
 const body=$('invoices');body.replaceChildren();
 let matched=0;
 for(const item of queue.invoices){
  const row=item.row,ready=invoiceReady(item);if(ready)matched++;
  const tr=document.createElement('tr');
  const first=textCell(tr,[row.khhdon,row.shdon].filter(Boolean).join(' / ')||'—');
  const small=document.createElement('small');small.textContent=row.form==='mtt'?'Máy tính tiền':'Hóa đơn điện tử';first.append(small);
  const supplier=textCell(tr,row.nbten||'—');const tax=document.createElement('small');tax.textContent=row.nbmst||'';supplier.append(tax);
  textCell(tr,formatDate(row.tdlap));textCell(tr,validLines(item.lines).length+' dòng');
  const state=textCell(tr,ready?'Đã khớp SKU':'Cần kiểm tra');state.className=ready?'ok':'err';
  const cell=document.createElement('td');
  const btn=document.createElement('button');btn.type='button';btn.textContent='Nhập';btn.disabled=!ready;
  btn.addEventListener('click',()=>void importOne(item,btn));cell.append(btn);tr.append(cell);body.append(tr);
 }
 $('overview').textContent=matched+' / '+queue.invoices.length+' hóa đơn đủ điều kiện nhập';
 $('expires').textContent='Hiệu lực đến '+new Date(queue.createdAt+TTL).toLocaleTimeString('vi-VN');
 if(!queue.invoices.length)body.innerHTML='<tr><td colspan="6">Không có hóa đơn đủ điều kiện.</td></tr>';
}
async function importOne(item,btn){
 if(busy||!invoiceReady(item))return;
 busy=true;btn.disabled=true;status('Đang tạo file nhập kho từ mẫu Tendoo…');
 try{
  const d=new Map([[item.row.key,{lines:item.lines}]]);
  const pkg=TendooImport.makePackage([item.row],d,queue.products,
    TendooImport.builtinTemplate('tendoo'),queue.links||{});
  if(pkg.missing||pkg.count!==1||pkg.skipped)throw Error('Hóa đơn chưa đủ điều kiện tạo nhập kho.');
  const files=await Zip.readZip(pkg.zip);
  const entry=Object.entries(files).find(([n])=>/\.xlsx$/i.test(n));
  if(!entry)throw Error('Không tạo được XLSX.');
  const [filename,bytes]=entry;const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(b.length>5*1024*1024)throw Error('File Excel quá 5 MB; hãy xuất thủ công.');
  const token=crypto.randomUUID();
  await chrome.storage.session.set({[PENDING]:{
   token,createdAt:Date.now(),userId:queue.userId,mst:queue.mst,
   filename,bytes:Array.from(b),invoiceKey:item.row.key
  }});
  await chrome.tabs.create({
   url:'https://seller-v3.tendoo.vn/goods/inventory/import-book?autotax_import='+encodeURIComponent(token),
   active:true
  });
  status('Đã mở Tendoo cho HĐ '+(item.row.shdon||'')+'. AutoTax sẽ nạp XLSX vào biểu mẫu khi sẵn sàng. Vui lòng xem trước và xác nhận trên Tendoo.');
 }catch(error){status('Không thể mở nhập kho: '+error.message,true)}
 finally{busy=false;btn.disabled=false}
}
(async()=>{
 try{
  queue=await session();render();
  status('Đã kiểm tra phiên AutoTax, danh mục SKU và toàn bộ dòng hàng.');
  const auto=new URLSearchParams(location.search).get('auto');
  if(auto){
   const invoice=queue.invoices.find(x=>x.row.key===auto);
   if(!invoice||!invoiceReady(invoice))throw Error('Hóa đơn này chưa đủ điều kiện nhập.');
   const buttons=[...document.querySelectorAll('#invoices button')];
   const index=queue.invoices.indexOf(invoice);
   await importOne(invoice,buttons[index]);
  }
 }
 catch(e){$('overview').textContent='Chưa có hóa đơn chờ nhập';$('invoices').textContent='';status(e.message,true)}
})();
})();