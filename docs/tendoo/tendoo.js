(()=>{
'use strict';
const el=id=>document.getElementById(id);
const state={products:[],invoices:[],details:new Map(),links:{},missing:[]};
const show=(message,error=false)=>{el('status').textContent=String(message);el('status').classList.toggle('error',error)};
const norm=value=>globalThis.TendooImport.normalize(value);
function download(bytes,name,type='application/octet-stream'){
  const blob=new Blob([bytes],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function render(){
  const ready=state.products.length&&state.invoices.length;
  state.missing=ready?globalThis.TendooImport.missing(state.invoices,state.details,state.products,state.links):[];
  el('catalogState').textContent=state.products.length+' SKU đã tải từ danh mục cục bộ.';
  el('invoiceState').textContent=state.invoices.length+' hóa đơn mua vào đã đọc từ JSON cục bộ.';
  el('matchSummary').textContent=ready?(state.missing.length?'Còn '+state.missing.length+' sản phẩm cần liên kết hoặc tạo mới.':'Đã khớp SKU. Kiểm tra hóa đơn và file xuất trước khi nhập trên Tendoo.'):'Chọn danh mục và hóa đơn để đối chiếu.';
  el('productExport').disabled=!ready||state.missing.length===0;
  el('stockExport').disabled=!ready||state.missing.length>0;
  const area=el('missingRows');area.replaceChildren();
  for(const item of state.missing.slice(0,250)){
    const row=document.createElement('div');row.className='missing-row';
    const label=document.createElement('span');label.textContent=item.name;
    const input=document.createElement('input');input.placeholder='Nhập SKU có trong danh mục';input.setAttribute('aria-label','Liên kết SKU cho '+item.name);
    input.value=state.links[item.key]||'';input.maxLength=100;
    input.addEventListener('change',()=>{
      const value=input.value.trim();
      if(!value){delete state.links[item.key];setTimeout(render,0);return}
      if(!state.products.some(p=>p.sku===value)){show('SKU không có trong danh mục. Tải lại BC_San_Pham nếu đã thêm hàng.',true);return}
      state.links[item.key]=value;setTimeout(render,0);show('Đã liên kết '+item.name+' → '+value);
    });
    row.append(label,input);area.append(row);
  }
}
function requireEngine(){
  if(!globalThis.TendooImport||!globalThis.Xlsx?.buildXlsx||!globalThis.Zip?.writeZip)
    throw Error('Thư viện Excel/ZIP cục bộ chưa sẵn sàng.');
}
async function readJSON(file){
  if(!file||file.size>2*1024*1024)throw Error('JSON vượt 2 MB hoặc chưa chọn tệp.');
  const json=JSON.parse(await file.text());
  if(!json||!Array.isArray(json.invoices)||json.invoices.length>100||json.invoices.length===0||
     !json.details||typeof json.details!=='object'||Array.isArray(json.details))
    throw Error('JSON cần invoices[] (1–100) và details theo khóa hóa đơn.');
  const invoices=[],details=new Map();let totalLines=0,seen=new Set();
  for(const invoice of json.invoices){
    if(!invoice||typeof invoice.key!=='string'||!invoice.key||invoice.key.length>150||seen.has(invoice.key))
      throw Error('Mã hóa đơn thiếu hoặc bị trùng.');
    seen.add(invoice.key);
    const source=json.details[invoice.key],lines=Array.isArray(source)?source:source?.lines;
    if(!Array.isArray(lines)||!lines.length||lines.length>500)throw Error('Hóa đơn '+invoice.key+' thiếu chi tiết hoặc quá 500 dòng.');
    const checked=lines.map(line=>{
      if(!line||typeof line.ten!=='string'||!line.ten.trim()||line.ten.length>220)
        throw Error('Tên sản phẩm không hợp lệ.');
      const quantity=Number(line.sl),price=Number(line.dgia);
      if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(price)||price<0)
        throw Error('Số lượng hoặc đơn giá không hợp lệ ở '+invoice.key);
      return {...line,ten:line.ten.trim(),sl:quantity,dgia:price};
    });
    totalLines+=checked.length;if(totalLines>10000)throw Error('Quá 10.000 dòng sản phẩm.');
    invoices.push({...invoice,kind:'purchase'});details.set(invoice.key,{lines:checked});
  }
  return {invoices,details};
}
el('catalogFile').addEventListener('change',async e=>{
  try{requireEngine();const f=e.target.files?.[0];if(!f)return;state.products=await globalThis.TendooImport.catalog(f,'tendoo');state.links={};render();show('Đã nhận danh mục; không gửi dữ liệu ra mạng.')}
  catch(err){state.products=[];render();show(err.message,true)}
});
el('invoiceFile').addEventListener('change',async e=>{
  try{const f=e.target.files?.[0];if(!f)return;const data=await readJSON(f);state.invoices=data.invoices;state.details=data.details;state.links={};render();show('Đã đọc JSON; không gửi dữ liệu ra mạng.')}
  catch(err){state.invoices=[];state.details=new Map();render();show(err.message,true)}
});
el('productExport').addEventListener('click',()=>{
  try{requireEngine();if(!state.missing.length)throw Error('Không còn sản phẩm cần tạo.');
    const rows=state.missing.map((p,i)=>({...p,code:'',price:p.price,salePrice:p.price}));
    const bytes=globalThis.TendooImport.makeProductCreationFile(rows);
    download(bytes,'Tao_Them_SP_Tendoo_Candidate.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    show('Đã tạo Excel '+rows.length+' sản phẩm. Hãy kiểm tra SKU và giá trước khi nhập lên Tendoo.');
  }catch(err){show(err.message,true)}
});
el('stockExport').addEventListener('click',()=>{
  try{requireEngine();if(state.missing.length)throw Error('Còn SKU chưa liên kết.');
    const result=globalThis.TendooImport.makePackage(state.invoices,state.details,state.products,globalThis.TendooImport.builtinTemplate('tendoo'),state.links);
    download(result.zip,'AutoTax_Tendoo_NhapKho_Candidate.zip','application/zip');
    show('Đã xuất '+result.count+' file phiếu nhập kho. Chưa nhập trực tiếp lên Tendoo.');
  }catch(err){show(err.message,true)}
});
render();
})();