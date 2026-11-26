/* AutoTax SKU editor inside the working website tab, isolated from page scripts. */
(() => {
  'use strict';
  if(globalThis.__AutoTaxStockMapOverlayV12424)return;
  globalThis.__AutoTaxStockMapOverlayV12424=true;
  const host=document.createElement('div');
  host.id='autotax-stock-map-v12424';
  host.style.cssText='position:fixed;inset:0;z-index:2147483645;pointer-events:none;';
  const shadow=host.attachShadow({mode:'closed'});
  const css=document.createElement('style');
  css.textContent=`
    *{box-sizing:border-box} .modal{position:fixed;top:5vh;left:5vw;width:90vw;height:90vh;
    min-width:300px;min-height:230px;max-width:100vw;max-height:100vh;resize:both;
    display:flex;flex-direction:column;overflow:hidden;pointer-events:auto;
    background:#151518;color:#f8f8f9;border:1px solid #555866;border-radius:15px;
    font:16px/1.55 Arial,sans-serif;box-shadow:0 22px 80px #000b}
    header{display:flex;align-items:center;justify-content:space-between;gap:10px;
    padding:12px 15px;border-bottom:1px solid #43454f;flex-shrink:0}
    header.drag{cursor:move;touch-action:none}header strong{font-size:20px}
    .intro{font-size:13px;color:#d7d7dc;padding:10px 16px 4px;margin:0}
    .list{flex:1;min-height:0;overflow:auto;padding:0 16px}
    .item{border:1px solid #494b57;border-radius:12px;padding:12px;margin:10px 0}
    .item strong{display:block;margin-bottom:7px;overflow-wrap:anywhere}
    input[type=search],input[type=number]{width:100%;background:#24252b;color:#fff;
    border:1px solid #686a75;border-radius:8px;padding:10px;font:inherit}
    .options{max-height:180px;overflow:auto;display:flex;flex-direction:column;gap:4px}
    .option{display:block;width:100%;text-align:left;padding:8px;background:#262831;
    border:1px solid #515564;border-radius:7px;color:#fff;cursor:pointer}
    .option:hover{background:#315779}.option small{display:block;color:#c8c8d1}
    .status{color:#85e6ab;font-size:12px;padding:5px 0}
    footer{display:flex;flex-wrap:wrap;gap:8px;padding:12px 16px;
    border-top:1px solid #43454f;background:#1b1b21;flex-shrink:0}
    button{background:#34343f;color:#fff;border:1px solid #656771;border-radius:8px;
    padding:10px 12px;font-size:15px;font-weight:700;cursor:pointer}button:hover{filter:brightness(1.14)}
    button.main{background:#fff;color:#16161a}button.red{background:#e4002b;border-color:#e4002b}
    .note{min-height:30px;padding:7px 16px;color:#bbddeb;font-size:12px}
    .preview{display:none;position:absolute;inset:12px;z-index:3;background:#191a20;
    border:2px solid #537997;border-radius:12px;overflow:hidden;flex-direction:column}
    .preview.open{display:flex}.table{flex:1;overflow:auto;padding:10px}
    table{min-width:690px;width:100%;border-collapse:collapse;font-size:15px}
    th,td{border:1px solid #4c5360;padding:8px;text-align:left}
    th{position:sticky;top:0;background:#203849}td input{width:125px!important}
  `;
  shadow.append(css);
  const panel=document.createElement('section');panel.className='modal';
  panel.innerHTML='<header id="drag" class="drag"><strong>Liên kết lại mã hàng</strong><button id="hideTop">Ẩn ✕</button></header>'+ 
    '<p class="intro">Chọn sản phẩm trong danh mục BC đã tải lên. Chưa khớp đủ SKU thì không thể nhập hàng.</p>'+ 
    '<div class="list" id="items"></div><div class="note" id="notice" role="status"></div>'+ 
    '<footer><button class="main" id="save">Liên kết sản phẩm</button><button id="update">Cập nhật SKU</button>'+
    '<button id="reload">Bấm để cập nhật liên kết sản phẩm</button>'+ 
    '<button class="red" id="new">Tạo nhanh sản phẩm</button><button id="hide">Ẩn</button></footer>'+ 
    '<section class="preview" id="preview"><header><strong>Sản phẩm sắp tạo trên Tendoo</strong>'+ 
    '<button id="prevClose">Đóng ✕</button></header><p class="intro">Giá bán có thể chỉnh sửa. AutoTax sẽ đưa file vào trang Nhập file của Tendoo và báo kết quả.</p>'+ 
    '<div class="table"><table><thead><tr><th>SKU</th><th>Tên sản phẩm</th><th>Đơn vị</th><th>Đơn giá vốn</th><th>Giá bán</th></tr></thead>'+ 
    '<tbody id="prevRows"></tbody></table></div><div class="note" id="prevNotice"></div>'+ 
    '<footer><button id="prevDownload">Tải file Excel sản phẩm</button>'+ 
    '<button class="main" id="prevSave">Nhập trực tiếp Tendoo</button>'+ 
    '<button id="prevCloseBottom">Đóng</button></footer></section>';
  shadow.append(panel);
  const $=id=>shadow.getElementById(id);
  const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[đĐ]/g,'d').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
  let requestId='',names=[],products=[],mapping={},created=[];
  function status(msg){$('notice').textContent=String(msg||'').slice(0,350)}
  function matches(entry,query){
    const term=norm(query),key=norm(entry.name),pool=[];
    for(const p of products){
      const n=norm(p.name),sku=norm(p.sku);
      let rank=99;
      if(term){if(sku===term)rank=0;else if(n===term)rank=1;
        else if(sku.startsWith(term))rank=2;else if(n.startsWith(term))rank=3;
        else if(sku.includes(term)||n.includes(term))rank=4;}
      else if(n===key)rank=0;
      else if(n.startsWith(key+' '))rank=1;
      if(rank<99)pool.push({p,rank});
    }
    pool.sort((a,b)=>a.rank-b.rank||a.p.name.localeCompare(b.p.name,'vi'));
    return pool.slice(0,10).map(x=>x.p);
  }
  function render(){
    const list=$('items');list.replaceChildren();
    for(const entry of names){
      const row=document.createElement('article');row.className='item';
      const name=document.createElement('strong');name.textContent=entry.name;
      const search=document.createElement('input');search.type='search';
      search.placeholder='Tìm tên hàng hoặc SKU…';search.autocomplete='off';
      const label=document.createElement('div');label.className='status';
      const options=document.createElement('div');options.className='options';
      const active=products.find(p=>p.sku===mapping[entry.key]);
      label.textContent=active?'✓ Đã liên kết '+active.sku:'Chưa liên kết, chưa thể nhập hàng';
      if(active)search.value=active.name+' · '+active.sku;
      const fill=()=>{
        options.replaceChildren();
        for(const p of matches(entry,search.value)){
          const button=document.createElement('button');button.type='button';button.className='option';
          const nm=document.createElement('span');nm.textContent=p.name;
          const sku=document.createElement('small');sku.textContent='SKU: '+p.sku+(p.unit?' · '+p.unit:'');
          button.append(nm,sku);
          button.addEventListener('click',()=>{
            mapping[entry.key]=p.sku;search.value=p.name+' · '+p.sku;
            label.textContent='✓ Đã liên kết '+p.sku;options.replaceChildren();
          });
          options.append(button);
        }
      };
      search.addEventListener('focus',fill);
      search.addEventListener('input',()=>{delete mapping[entry.key];label.textContent='Chưa liên kết';fill()});
      row.append(name,search,label,options);list.append(row);
    }
    status('Phát hiện '+names.length+' tên sản phẩm cần xác nhận.');
  }
  function hide(){host.style.display='none';void chrome.runtime.sendMessage({type:'autotax-stock-map-hidden',requestId}).catch(()=>{})}
  $('hide').onclick=hide;$('hideTop').onclick=hide;
  $('save').onclick=async()=>{
    try{
      const r=await chrome.runtime.sendMessage({type:'autotax-stock-map-save',requestId,mapping});
      if(!r?.ok){status(r?.error||'Chưa khớp đủ sản phẩm');return}
      status('✓ SKU đã khớp đủ, đang chuyển sang Nhập hàng.');hide();
    }catch(e){status('Không thể lưu: '+e.message)}
  };
  const upload=document.createElement('input');upload.type='file';upload.accept='.xlsx,.csv';upload.hidden=true;panel.append(upload);
  const mismatchWarning='Vẫn còn lệch SKU, vui lòng kiểm tra lại file tạo sản phẩm/file BC_San_Pham';
  let catalogBusy=false;
  function reportRecheck(result){
    if(result?.ready){status('✓ Đã liên kết đủ SKU, đang mở Nhập hàng.');hide();return}
    status(mismatchWarning);
    window.alert(mismatchWarning);
  }
  $('reload').onclick=async()=>{
    if(catalogBusy)return;catalogBusy=true;$('reload').disabled=true;
    try{
      status('Đang tải lại mẫu BC_San_Pham và kiểm tra liên kết SKU…');
      const r=await chrome.runtime.sendMessage({type:'autotax-stock-map-refresh-links',requestId});
      if(!r?.ok)throw Error(r?.error||'Không thể tải lại liên kết SKU.');
      reportRecheck(r);
    }catch(e){status('Chưa cập nhật được SKU: '+e.message)}
    finally{catalogBusy=false;$('reload').disabled=false}
  };
  $('update').onclick=()=>{if(!catalogBusy)upload.click()};
  upload.onchange=async()=>{
    const file=upload.files?.[0];if(!file)return;
    if(catalogBusy)return;catalogBusy=true;$('update').disabled=true;
    try{
      if(file.size>5*1024*1024)throw Error('File SKU vượt 5 MB. Hãy dùng nút cập nhật trong Add-on.');
      const bytes=new Uint8Array(await file.arrayBuffer()),chunks=[];
      for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
      const r=await chrome.runtime.sendMessage({type:'autotax-stock-map-update-sku',requestId,
        filename:file.name,base64:btoa(chunks.join(''))});
      if(!r?.ok)throw Error(r?.error||'Không lưu được SKU');
      reportRecheck(r);
    }catch(e){status('Lỗi cập nhật SKU: '+e.message)}
    finally{upload.value='';catalogBusy=false;$('update').disabled=false}
  };
  const preview=$('preview');
  function closePreview(){preview.classList.remove('open')}
  $('prevClose').onclick=closePreview;$('prevCloseBottom').onclick=closePreview;
  $('new').onclick=async()=>{
    try{
      const r=await chrome.runtime.sendMessage({type:'autotax-stock-map-preview-products',requestId});
      if(!r?.ok)throw Error(r?.error||'Không nhận được danh sách');
      created=r.entries||[];const body=$('prevRows');body.replaceChildren();
      for(const [i,item] of created.entries()){
        const row=document.createElement('tr');
        for(const value of [item.code,item.name,item.unit||'',Number(item.price||0).toLocaleString('vi-VN')]){
          const cell=document.createElement('td');cell.textContent=String(value);row.append(cell);
        }
        const td=document.createElement('td'),input=document.createElement('input');
        input.type='number';input.min='0';input.step='0.01';input.value=String(item.price||0);input.dataset.index=String(i);
        td.append(input);row.append(td);body.append(row);
      }
      $('prevNotice').textContent='Chưa gửi tới Tendoo.';preview.classList.add('open');
    }catch(e){status('Không mở được danh sách: '+e.message)}
  };
  function pricesForPreview(){
    const prices=[];
    for(const input of $('prevRows').querySelectorAll('input[data-index]')){
      const n=Number(input.value);
      if(!input.value.trim()||!Number.isFinite(n)||n<0||n>1e12)
        throw Error('Giá bán chưa hợp lệ ở dòng '+(Number(input.dataset.index)+1));
      prices.push(n);
    }
    return prices;
  }
  $('prevDownload').onclick=async()=>{
    const button=$('prevDownload');button.disabled=true;
    try{
      const r=await chrome.runtime.sendMessage({type:'autotax-stock-map-download-products',
        requestId,prices:pricesForPreview()});
      if(!r?.ok)throw Error(r?.error||'Không thể tải Excel sản phẩm.');
      $('prevNotice').textContent='✓ Đã tải file tạo '+r.count+' sản phẩm. Chưa nhập lên Tendoo.';
    }catch(error){$('prevNotice').textContent='Tải file thất bại: '+error.message}
    finally{button.disabled=false}
  };
  const PRODUCT_STATUS_KEY='autotax_tendoo_product_result_v1230';
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local'||!changes[PRODUCT_STATUS_KEY]||!preview.classList.contains('open'))return;
    const result=changes[PRODUCT_STATUS_KEY].newValue;
    if(!result||Date.now()-Number(result.at||0)>4*60*1000)return;
    const label=result.state==='success'?'✓ Tendoo nhập thành công: ':
      result.state==='failed'?'✕ Tendoo nhập thất bại: ':
      result.state==='unknown'?'? Chưa xác minh hoàn tất: ':'⏳ Đang xử lý: ';
    $('prevNotice').textContent=label+String(result.message||'').slice(0,260);
  });
  let productSubmitted=false;
  $('prevSave').onclick=async()=>{
    if(productSubmitted)return;
    const button=$('prevSave');button.disabled=true;
    try{
      const r=await chrome.runtime.sendMessage({type:'autotax-stock-map-save-products',
        requestId,prices:pricesForPreview()});
      if(!r?.ok)throw Error(r?.error||'Tendoo chưa xác nhận tiếp nhận tác vụ.');
      productSubmitted=true;
      $('prevNotice').textContent='Đã khởi động tự động nhập file trên Tendoo. Đang chờ kết quả xác nhận từ Tendoo, không tự bấm lại.';
    }catch(e){$('prevNotice').textContent='Chưa thể xác nhận nhập: '+e.message}
    finally{button.disabled=productSubmitted}
  };
  const drag=$('drag');let pointer=null;
  drag.addEventListener('pointerdown',e=>{
    if(e.target.closest('button'))return;
    const rect=panel.getBoundingClientRect();pointer={x:e.clientX,y:e.clientY,l:rect.left,t:rect.top};
    drag.setPointerCapture(e.pointerId);
  });
  drag.addEventListener('pointermove',e=>{
    if(!pointer)return;
    panel.style.left=Math.max(0,Math.min(innerWidth-100,pointer.l+e.clientX-pointer.x))+'px';
    panel.style.top=Math.max(0,Math.min(innerHeight-60,pointer.t+e.clientY-pointer.y))+'px';
  });
  drag.addEventListener('pointerup',()=>{pointer=null});
  chrome.runtime.onMessage.addListener((msg,_sender,reply)=>{
    if(msg?.type!=='autotax-stock-map-open')return;
    requestId=String(msg.requestId||'');names=Array.isArray(msg.names)?msg.names.slice(0,200):[];
    products=Array.isArray(msg.products)?msg.products.slice(0,8000):[];
    mapping={...(msg.savedLinks||{})};host.style.display='block';render();reply({ok:true});return true;
  });
  (document.body||document.documentElement).append(host);
})();
