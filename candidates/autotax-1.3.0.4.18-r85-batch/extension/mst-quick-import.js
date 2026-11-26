/* Local three-column MST XLSX import. No passwords in UI reports or logs. */
(()=>{'use strict';
const $=id=>document.getElementById(id),HEAD=['MST (Bắt buộc)','Mật khẩu (Bắt buộc)','Kích hoạt MST (Bắt buộc)'],YES='Kích hoạt MST',NO='Không kích hoạt',MAX=500;
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const tags=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name)),txt=node=>tags(node,'t').map(x=>x.textContent).join('');
function xml(files,name){if(!Object.hasOwn(files,name))throw Error('Thiếu thành phần Excel.');const raw=Zip.text(files[name]);if(/<!\s*(DOCTYPE|ENTITY)\b/i.test(raw))throw Error('Excel không hợp lệ.');const d=new DOMParser().parseFromString(raw,'application/xml');if(d.getElementsByTagName('parsererror').length)throw Error('Excel không hợp lệ.');return d;}
async function template(){
 const bytes=Xlsx.buildXlsx([{name:'Ho so MST',columns:HEAD.map(header=>({header,width:30,type:'text'})),rows:[]}]);
 const files=await Zip.readZip(bytes,{maxEntries:20,maxTotalBytes:2*1024*1024}),styles=xml(files,'xl/styles.xml'),xf=tags(styles,'cellXfs')[0];
 const n=xf.children.length,style=styles.createElementNS(NS,'xf');for(const [k,v] of Object.entries({numFmtId:49,fontId:0,fillId:0,borderId:0,xfId:0,applyNumberFormat:1}))style.setAttribute(k,v);xf.append(style);xf.setAttribute('count',n+1);
 const sheet=xml(files,'xl/worksheets/sheet1.xml');for(const c of tags(sheet,'col'))c.setAttribute('style',n);
 const validations=sheet.createElementNS(NS,'dataValidations'),rule=sheet.createElementNS(NS,'dataValidation'),formula=sheet.createElementNS(NS,'formula1');validations.setAttribute('count','1');for(const [k,v] of Object.entries({type:'list',allowBlank:'0',showErrorMessage:'1',errorStyle:'stop',sqref:'C2:C501'}))rule.setAttribute(k,v);formula.textContent='"'+YES+','+NO+'"';rule.append(formula);validations.append(rule);sheet.documentElement.append(validations);
 const serializer=new XMLSerializer();return Zip.writeZip(Object.entries(files).map(([name,data])=>({name,data:name==='xl/styles.xml'?serializer.serializeToString(styles):name==='xl/worksheets/sheet1.xml'?serializer.serializeToString(sheet):data})));
}
async function read(file){
 if(!file||!/\.xlsx$/i.test(file.name)||file.size<22||file.size>5*1024*1024)throw Error('Chọn file .xlsx tối đa 5 MB.');
 const files=await Zip.readZip(new Uint8Array(await file.arrayBuffer()),{maxEntries:100,maxTotalBytes:20*1024*1024}),sheets=tags(xml(files,'xl/workbook.xml'),'sheet');if(sheets.length!==1)throw Error('File mẫu chỉ có một sheet.');
 const id=sheets[0].getAttributeNS(REL,'id'),rel=tags(xml(files,'xl/_rels/workbook.xml.rels'),'Relationship').find(r=>r.getAttribute('Id')===id&&r.getAttribute('Type')===REL+'/worksheet');let path=rel?.getAttribute('Target')||'';path=path.startsWith('/')?path.slice(1):'xl/'+path;if(!/^xl\/worksheets\/[\w.-]+\.xml$/.test(path)||rel?.getAttribute('TargetMode')==='External')throw Error('Sheet không hợp lệ.');
 const ss=Object.hasOwn(files,'xl/sharedStrings.xml')?tags(xml(files,'xl/sharedStrings.xml'),'si').map(txt):[],rows=[],used=new Set();let header=false;
 for(const row of tags(xml(files,path),'row')){
  const line=Number(row.getAttribute('r'));if(!Number.isSafeInteger(line)||line<1||used.has(line))throw Error('Dòng không hợp lệ.');used.add(line);
  const values=['','',''],types=['','',''],cells=new Set();let invalid=false;
  for(const cell of tags(row,'c')){
   const ref=cell.getAttribute('r')||'',m=/^([A-Z]+)(\d+)$/.exec(ref);if(!m||Number(m[2])!==line||cells.has(ref))throw Error('Ô không hợp lệ.');cells.add(ref);
   const t=cell.getAttribute('t')||'n',v=tags(cell,'v')[0]?.textContent||'',value=t==='inlineStr'?txt(cell):t==='s'&&/^\d+$/.test(v)?ss[Number(v)]??'':v;
   if(!/^[ABC]$/.test(m[1])){if(value||tags(cell,'f').length)invalid=true;continue;}
   const i=m[1].charCodeAt(0)-65;values[i]=value;types[i]=t;if(tags(cell,'f').length||!['n','str','s','inlineStr'].includes(t))invalid=true;
  }
  if(line===1){if(invalid||HEAD.some((v,i)=>values[i].trim()!==v))throw Error('Tiêu đề không đúng mẫu.');header=true;continue;}
  if(!invalid&&!values.some(Boolean))continue;if(line>MAX+1||rows.length>=MAX)throw Error('Tối đa 500 hồ sơ mỗi lượt.');
  const mst=values[0].trim(),password=values[1],grant=values[2].trim();let error='';
  if(invalid||!['str','s','inlineStr'].includes(types[0])||!/^\d{10}$|^\d{12}$|^\d{13}$/.test(mst))error='MST phải là văn bản gồm 10, 12 hoặc 13 chữ số.';
  else if(!password.trim()||password.length>256||!['str','s','inlineStr'].includes(types[1]))error='Mật khẩu bắt buộc, định dạng văn bản.';
  else if(![YES,NO].includes(grant))error='Chọn trạng thái kích hoạt.';
  rows.push({line,mst,password,grant:grant===YES,error});
 }
 if(!header)throw Error('Thiếu tiêu đề.');return rows.sort((a,b)=>a.line-b.line);
}
let owner='',busy=false;const getOwner=()=>window.License?.getAccountId?.()||'';
function reset(){ $('atQuickFile').value='';$('atQuickReport').replaceChildren();$('atQuickStatus').textContent=''; }
function open(){if(busy||!getOwner())return;owner=getOwner();reset();$('atAddonMstList').close();$('atQuickMst').showModal();}
function close(){if(busy)return;reset();$('atQuickMst').close();if(owner&&owner===getOwner())$('atAddonMstManage').click();owner='';}
async function run(){
 const file=$('atQuickFile').files[0],account=owner,license=window.License,vault=window.AutoTaxSharedMstVault; if(!file||!account||account!==getOwner()||busy)return;
 const check=()=>{if(account!==getOwner()||!$('atQuickMst').open)throw Error('Tài khoản đã thay đổi.');};
 const rpc=async(name,params)=>{check();const r=await license.rpcForOwner(account,name,params);check();return r;};
 const report=(line,msg)=>{const p=document.createElement('p');p.textContent='Dòng '+line+': '+msg;$('atQuickReport').append(p);};
 let rows=[],ok=0,skip=0,fail=0,partial=0;busy=true;$('atQuickReport').replaceChildren();for(const id of ['atQuickClose','atQuickRun','atQuickFile','atQuickTemplate'])$(id).disabled=true;
 try{
  if(!await license.ensureMstVault())throw Error('Mở kho MST bằng mật khẩu AutoTax trước khi nhập file.');check();
  rows=await read(file);check();const own=await rpc('addon_list_my_mst_assignments'),shared=await rpc('autotax_share_profiles_v1');if(!Array.isArray(own)||!Array.isArray(shared))throw Error('Không kiểm tra được danh sách MST.');
  const known=new Set([...own,...shared].map(r=>r.mst)),seen=new Set();
  for(const row of rows){check();let created=false;try{
    if(row.mst&&(known.has(row.mst)||seen.has(row.mst))){skip++;report(row.line,'Bỏ qua MST trùng.');continue;}
    if(row.mst)seen.add(row.mst);if(row.error){fail++;report(row.line,row.error);continue;}
    if(await vault.get(row.mst)!==null){skip++;report(row.line,'Bỏ qua mật khẩu đã có.');continue;}check();
    const result=await rpc('addon_add_mst_profile_v33',{p_mst:row.mst});if(result?.already_linked===true){skip++;report(row.line,'MST đã tồn tại.');continue;}if(result?.success!==true||result?.already_linked!==false)throw Error('create_unconfirmed');created=true;
    if(!await vault.importLocal(row.mst,row.password,account)||await vault.get(row.mst)!==row.password)throw Error('vault_unconfirmed');check();
    await rpc('addon_mark_mst_password_updated',{p_mst:row.mst});
    if(row.grant){const fresh=await rpc('addon_list_my_mst_assignments');if(!Array.isArray(fresh))throw Error('grant_unconfirmed');const allowed=new Set(fresh.filter(r=>r.mst_allowed===true).map(r=>r.mst));allowed.add(row.mst);await rpc('addon_set_allowed_msts_v115',{p_msts:[...allowed]});}
    ok++;report(row.line,'Đã tạo.');
   }catch(e){check();if(created){partial++;report(row.line,'Đã tạo nhưng chưa hoàn tất mật khẩu hoặc quyền. Dùng Sửa mật khẩu để kiểm tra.');}else{fail++;report(row.line,'Không tạo được hồ sơ.');}}
   finally{row.password='';}
  }
  check();await license.refreshProfiles();check();$('atQuickStatus').textContent='Đã tạo '+ok+' · Bỏ qua '+skip+' · Lỗi '+fail+' · Chưa hoàn tất '+partial;
 }catch(e){$('atQuickStatus').textContent=e.message==='Tài khoản đã thay đổi.'?e.message:'Không thể nhập. Kiểm tra file, quyền MST và kho mật khẩu.';if(account===getOwner())await license.refreshProfiles().catch(()=>{});}
 finally{for(const row of rows)row.password='';$('atQuickFile').value='';busy=false;for(const id of ['atQuickClose','atQuickRun','atQuickFile','atQuickTemplate'])$(id).disabled=false;}
}
function init(){
 $('atQuickOpen').addEventListener('click',open);$('atQuickClose').addEventListener('click',close);$('atQuickRun').addEventListener('click',()=>void run());$('atQuickMst').addEventListener('cancel',e=>{e.preventDefault();close()});
 $('atQuickTemplate').addEventListener('click',async()=>{try{const url=URL.createObjectURL(new Blob([await template()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='Mau_tao_nhanh_MST.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{$('atQuickStatus').textContent='Không tạo được file mẫu.';}});
 document.addEventListener('autotax-license-change',()=>{if($('atQuickMst').open&&owner!==getOwner()){$('atQuickMst').close();reset();}});
}
window.AutoTaxQuickMst=Object.freeze({template,read});if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
