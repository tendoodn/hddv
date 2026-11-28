/* Web-only bulk MST template and bounded local XLSX parsing. Uses existing Zip. */
(()=>{'use strict';
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD=['Tên MST','MST','Mật khẩu','Kích hoạt MST'];
const YES='Kích hoạt MST',NO='Không kích hoạt',LIMIT=500;
const xmlHeader='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function template(){
 const row=HEAD.map((v,i)=>'<c r="'+String.fromCharCode(65+i)+'1" s="1" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>').join('');
 const parts={
 '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
 '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+REL+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
 'xl/workbook.xml':'<workbook xmlns="'+NS+'" xmlns:r="'+REL+'"><sheets><sheet name="Ho so MST" sheetId="1" r:id="rId1"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+REL+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+REL+'/styles" Target="styles.xml"/></Relationships>',
 'xl/styles.xml':'<styleSheet xmlns="'+NS+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF334155"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
 'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+NS+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="38" style="2" customWidth="1"/><col min="2" max="3" width="24" style="2" customWidth="1"/><col min="4" max="4" width="26" style="2" customWidth="1"/></cols><sheetData><row r="1" ht="23" customHeight="1">'+row+'</row></sheetData><dataValidations count="1"><dataValidation type="list" allowBlank="0" showErrorMessage="1" errorStyle="stop" errorTitle="Chọn trạng thái" error="Chọn một trong hai trạng thái." sqref="D2:D'+(LIMIT+1)+'"><formula1>"'+YES+','+NO+'"</formula1></dataValidation></dataValidations></worksheet>'
 };
 return Zip.writeZip(Object.entries(parts).map(([name,data])=>({name,data:xmlHeader+data})));
}
function parseXml(files,name){if(!files[name])throw Error('Thiếu thành phần Excel.');const raw=Zip.text(files[name]);if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(raw))throw Error('File Excel không hợp lệ.');const d=new DOMParser().parseFromString(raw,'application/xml');if(d.getElementsByTagName('parsererror').length)throw Error('File Excel không hợp lệ.');return d;}
const tags=(n,name)=>Array.from(n.getElementsByTagNameNS('*',name));
const txt=n=>tags(n,'t').map(x=>x.textContent).join('');
async function read(file){
 if(!file||!/\.xlsx$/i.test(file.name)||file.size<22||file.size>5*1024*1024)throw Error('Chọn file .xlsx không quá 5 MB.');
 const files=await Zip.readZip(new Uint8Array(await file.arrayBuffer()),{maxEntries:100,maxTotalBytes:20*1024*1024});
 const book=parseXml(files,'xl/workbook.xml'),sheets=tags(book,'sheet');
 if(sheets.length!==1)throw Error('File mẫu phải có đúng một sheet.');
 const rels=parseXml(files,'xl/_rels/workbook.xml.rels'),id=sheets[0].getAttributeNS(REL,'id'),rel=tags(rels,'Relationship').find(n=>n.getAttribute('Id')===id&&n.getAttribute('Type')===REL+'/worksheet');
 const target=rel?.getAttribute('Target')||'';
 const path=target.startsWith('/')?target.slice(1):'xl/'+target;
 if(!/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(path)||rel?.getAttribute('TargetMode')==='External')throw Error('Sheet không hợp lệ.');
 const shared=files['xl/sharedStrings.xml']?tags(parseXml(files,'xl/sharedStrings.xml'),'si').map(txt):[];
 const sheet=parseXml(files,path),rows=tags(sheet,'row'),out=[],seenRows=new Set();
 let header=false;
 for(const row of rows){
  const rn=Number(row.getAttribute('r'));if(!Number.isSafeInteger(rn)||rn<1||seenRows.has(rn))throw Error('Số dòng Excel không hợp lệ.');seenRows.add(rn);
  const cells=['','','',''],types=['','','',''];let bad=false,other=false,used=new Set();
  for(const cell of tags(row,'c')){
   const ref=cell.getAttribute('r')||'',m=/^([A-Z]+)(\d+)$/.exec(ref);if(!m||Number(m[2])!==rn||used.has(ref))throw Error('Ô Excel không hợp lệ.');used.add(ref);
   const t=cell.getAttribute('t')||'n',v=tags(cell,'v')[0]?.textContent||'';
   let value=t==='inlineStr'?txt(cell):t==='s'&&/^\d+$/.test(v)?shared[Number(v)]??'':v;
   const formula=tags(cell,'f').length>0;
   if(!/^[A-D]$/.test(m[1])){if(value||formula)other=true;continue;}
   const i=m[1].charCodeAt(0)-65;cells[i]=value;types[i]=t;
   if(formula||!['inlineStr','s','str','n'].includes(t))bad=true;
  }
  if(rn===1){if(bad||other||HEAD.some((h,i)=>cells[i].trim()!==h))throw Error('Tiêu đề không đúng file mẫu A–D.');header=true;continue;}
  if(!cells.some(v=>v!=='')&&!bad&&!other)continue;
  if(rn>LIMIT+1||out.length>=LIMIT)throw Error('Tối đa '+LIMIT+' hồ sơ mỗi file.');
  const [name,mst,password,grant]=cells;
  const m=mst.trim();let error='';
  if(bad||other)error='Không dùng công thức hoặc cột ngoài A–D.';
  else if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(m)||!['inlineStr','s','str'].includes(types[1]))error='MST phải là văn bản gồm 10, 12 hoặc 13 chữ số.';
  else if(!password.trim()||password.length>256||!['inlineStr','s','str'].includes(types[2]))error='Mật khẩu phải là văn bản, không được bỏ trống.';
  else if(name.trim().length>120)error='Tên MST vượt quá 120 ký tự.';
  // Owner rule 27/11/2026: empty column D = "Không kích hoạt" (no grant).
  else if(![YES,NO,''].includes(grant.trim()))error='Cột Kích hoạt MST chỉ nhận "Kích hoạt MST", "Không kích hoạt" hoặc để trống.';
  out.push({line:rn,mst:m,name:name.trim(),password,grant:grant.trim()===YES,error});
 }
 if(!header)throw Error('Thiếu hàng tiêu đề.');
 return out.sort((a,b)=>a.line-b.line);
}
// Grant budget for one import (pure, shared by Web and a future Add-on import).
// Rows are visited in file order; only rows asking for a grant consume the remaining MST
// quota, and only once the grant is confirmed (skipped/failed rows give it back).
function createGrantBudget(remaining){
 let left=Math.max(0,Math.floor(Number(remaining)||0));const total=left;
 return {
  total,
  get left(){return left},
  take(row){if(!row?.grant)return 'not_requested';if(left<=0)return 'over_quota';left--;return 'grant';},
  refund(){if(left<total)left++;},
  exhaust(){left=0;},
 };
}
function planQuickGrants(rows,remaining){
 const budget=createGrantBudget(remaining);
 return rows.map(row=>({line:row.line,decision:row.error?'error':budget.take(row)}));
}
window.AutoTaxMstQuickExcel=Object.freeze({template,read,LIMIT,createGrantBudget,planQuickGrants});
})();
