/* AutoTax: assisted lookup on an issuer's real HTTPS portal.
 * No CAPTCHA bypass, automatic form submit, password collection, or remote code.
 * The bar appears only for a portal tab opened for a specific AutoTax invoice.
 */
(() => {
  'use strict';
  if(window.top!==window || location.protocol!=='https:')return;
  const query=async(type,payload={})=>{
    try{return await chrome.runtime.sendMessage({type,...payload})}
    catch{return {ok:false,error:'Không kết nối được Add-on.'}}
  };
  const normalize=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const isVisible=e=>!!(e.getClientRects().length)&&getComputedStyle(e).visibility!=='hidden';
  function make(tag,text,cls=''){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!==undefined)el.textContent=String(text);
    return el;
  }
  const nativeSet=(element,value)=>{
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
    if(setter)setter.call(element,value);else element.value=value;
    element.dispatchEvent(new Event('input',{bubbles:true}));
    element.dispatchEvent(new Event('change',{bubbles:true}));
  };
  function describeInput(input){
    const labels=[input.labels&&[...input.labels].map(x=>x.textContent).join(' '),
      input.getAttribute('placeholder'),input.getAttribute('aria-label'),
      input.getAttribute('name'),input.id,input.getAttribute('title'),
      input.getAttribute('formcontrolname'),input.getAttribute('data-field'),
      input.closest('label')?.textContent?.slice(0,100),
      // Angular and Bootstrap form groups often have an adjacent label.
      input.closest('.form-group, .form-item, .ant-form-item, .el-form-item')?.
        querySelector('label')?.textContent?.slice(0,100),
      input.previousElementSibling?.matches?.('label')?
        input.previousElementSibling?.textContent?.slice(0,100):''];
    return normalize(labels.filter(Boolean).join(' '));
  }
  function fillFields(record){
    let count=0;
    const fields=[...document.querySelectorAll('input')].filter(input=>
      ['text','search','tel','number'].includes((input.getAttribute('type')||'text').toLowerCase())&&
      !input.disabled&&!input.readOnly&&isVisible(input));
    for(const input of fields){
      const hint=describeInput(input);
      if(/captcha|capcha|ma xac nhan|verification|otp|xac thuc|password|mat khau|ma kiem tra|slider|slide|puzzle|keo truot/.test(hint))continue;
      let value='';
      if(/(mst|ma so thue|tax.?code|tax.?id|tax.?number|seller.?tax)/.test(hint)){
        value=/nguoi mua|ben mua|buyer/.test(hint)?record.buyerMst:record.sellerMst;
      }else if(/ma tra cuu|ma bao mat|ma(?: so)? bi mat|lookup.?code|search.?code|searchkey|fkey|security.?code|secret.?code|^mtc$|ma nhan hoa don/.test(hint)){
        value=record.code;
      }else if(/so hoa don|invoice.?number|invoice.?no\b|^shd$/.test(hint)){
        value=record.invoiceNumber;
      }
      if(value && input.value!==String(value)){nativeSet(input,String(value));count++}
    }
    return count;
  }
  let activeCode='';
  const urlCandidates=()=>{
    const candidates=[],seen=new Set();
    for(const node of document.querySelectorAll('a[href], iframe[src], embed[src], object[data]')){
      if(!isVisible(node))continue;
      const raw=node.getAttribute('href')||node.getAttribute('src')||node.getAttribute('data');
      if(!raw||raw.startsWith('#'))continue;
      let url;try{url=new URL(raw,document.baseURI)}catch{continue}
      if(url.protocol!=='https:'||url.username||url.password)continue;
      const name=normalize([node.textContent,node.getAttribute('title'),
        node.getAttribute('download'),node.getAttribute('aria-label')].join(' '));
      const path=url.pathname+url.search;
      if(!/(\.pdf(?:$|[?&#])|\.zip(?:$|[?&#])|\/(?:download|export|pdf)(?:\/|$|[?])|(?:format|type)=pdf|(?:format|type)=zip|download(?:pdf|invoice|file))/i.test(path)
        &&!/tai (?:pdf|xuong|hoa don)|download (?:pdf|invoice)|xuat (?:pdf|hoa don)/.test(name))continue;
      if(seen.has(url.href))continue;
      seen.add(url.href);
      candidates.push({url:url.href,label:node.textContent?.trim().slice(0,55)||'PDF / ZIP của nhà phát hành'});
    }

    // Extract documented provider download routes from the reference
    // "Kho hóa đơn gốc" source: BKAV DownloadFile and VNPT showDetailInv.
    const addOfficial=(raw,label)=>{
      let u;try{u=new URL(raw,location.href)}catch{return}
      if(u.protocol!=='https:'||u.username||u.password||u.origin!==location.origin||
         seen.has(u.href))return;
      seen.add(u.href);candidates.push({url:u.href,label});
    };
    // MISA's official PDF iframe can be hidden; keep its full ext/token
    // parameters (the reference source warns against reconstructing them).
    if(/(?:^|\.)meinvoice\.vn$/i.test(location.hostname)){
      const frame=document.querySelector('#pnResult iframe, #frmResult');
      const raw=frame?.getAttribute('src')||'';
      try{
        const u=new URL(raw,location.href),code=[...u.searchParams]
          .find(([name])=>name.toLowerCase()==='code')?.[1]||'';
        if(/\/DownloadHandler\.ashx$/i.test(u.pathname)&&
           (!activeCode||code===activeCode))
          addOfficial(u.href,'MISA · PDF hóa đơn đã tra cứu');
      }catch{}
    }
    document.querySelectorAll("[onclick*='DownloadFile' i]").forEach(node=>{
      const args=[...(node.getAttribute('onclick')||'').matchAll(/["']([^"']+)["']/g)]
        .map(match=>match[1]);
      const filePath=args.find(x=>/\.pdf(?:$|[?#])/i.test(x));
      if(filePath)addOfficial('/DownloadFile?FilePath='+
        encodeURIComponent(filePath)+'&BFType=1','BKAV · PDF hóa đơn');
    });
    document.querySelectorAll("[onclick*='showDetailInv' i]").forEach(node=>{
      const args=[...(node.getAttribute('onclick')||'').matchAll(/["']([^"']*)["']/g)]
        .map(match=>match[1]);
      if(args.length<3)return;
      const pattern=args[0]||'';
      const invoiceId=args.length>=5?args[3]:args[args.length-2];
      const companyId=args.length>=5?args[4]:args[args.length-1];
      if(!invoiceId||!companyId)return;
      const params=new URLSearchParams({pattern,comid:companyId,idInvoice:invoiceId});
      addOfficial('/Portal/Share/DownloadPDF?'+params,'VNPT · PDF hóa đơn');
      addOfficial('/Share/DownloadPDF?'+params,'VNPT · PDF hóa đơn');
    });
    return candidates.slice(0,12);
  };

  const MAX_PDF=12*1024*1024,MAX_ZIP=24*1024*1024;
  const toBase64=bytes=>{
    let s='';for(let i=0;i<bytes.length;i+=8192)
      s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
  };
  async function readIssuerBytes(res){
    if(!res.ok)throw Error('Nhà phát hành trả HTTP '+res.status);
    if(Number(res.headers.get('content-length')||0)>MAX_ZIP)
      throw Error('Tệp PDF/ZIP vượt 24 MB.');
    const chunks=[];let size=0;
    if(res.body){
      const reader=res.body.getReader();
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;
        if(size>MAX_ZIP){await reader.cancel();throw Error('PDF/ZIP vượt 24 MB.')}
        chunks.push(value);
      }
    }else{
      const b=new Uint8Array(await res.arrayBuffer());
      size=b.length;chunks.push(b);
    }
    if(size<5||size>MAX_ZIP)throw Error('Không nhận được PDF/ZIP hợp lệ.');
    const output=new Uint8Array(size);let pos=0;
    for(const chunk of chunks){output.set(chunk,pos);pos+=chunk.length}
    return output;
  }
  async function receiveBytes(bytes,sourceUrl){
    const pdf=bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&
      bytes[3]===70&&bytes[4]===45;
    const zip=bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
    if(!pdf&&!zip)throw Error('Nguồn trả HTML/CAPTCHA, không phải PDF/ZIP.');
    if(pdf&&bytes.length>MAX_PDF)throw Error('PDF vượt 12 MB.');
    if(zip&&bytes.length>MAX_ZIP)throw Error('ZIP vượt 24 MB.');
    const result=await query('issuer-assist-bytes',{
      [zip?'zipBase64':'pdfBase64']:toBase64(bytes),
      sourceUrl
    });
    if(!result?.ok)throw Error(result?.error||'Không lưu được PDF nguồn.');
    return result;
  }
  async function captureUrl(link){
    const url=new URL(link);
    if(url.protocol!=='https:'||url.username||url.password||
       (url.port&&url.port!=='443'))
      throw Error('Đường dẫn PDF không an toàn.');
    // Read bytes in the actual authenticated provider tab (same-origin
    // session). Do not forward provider cookies to AutoTax or Supabase.
    if(url.origin!==location.origin){
      const fallback=await query('issuer-assist-download',{url:url.href});
      if(!fallback?.ok)throw Error(fallback?.error||'Nguồn khác miền chưa hỗ trợ tự tải.');
      return fallback;
    }
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),16000);
    try{
      const res=await fetch(url.href,{method:'GET',credentials:'include',
        redirect:'error',cache:'no-store',signal:abort.signal,
        headers:{Accept:'application/pdf,application/zip,*/*;q=0.7'}});
      return receiveBytes(await readIssuerBytes(res),url.href);
    }finally{clearTimeout(timer)}
  }
  // EasyInvoice: the reference extension uses the official HTML/token ->
  // DownloadPdfAndFileAttachFromAvailableHtml -> Download(fileGuid) contract.
  // The request runs only in the authenticated issuer page upon user click.
  async function captureEasyInvoice(){
    if(!/(?:^|\.)easyinvoice\.vn$/i.test(location.hostname)&&
       !/(?:^|\.)easyinvoice\.com\.vn$/i.test(location.hostname))return null;
    const field=document.querySelector('#InvData');
    let data;try{data=JSON.parse(String(field?.value||''))}catch{return null}
    if(!data||typeof data.str!=='string'||data.str.length>2*1024*1024||
       !(data.token||(data.idInvoice&&data.pattern)))return null;
    const textarea=document.createElement('textarea');
    textarea.innerHTML=data.str;
    const html=textarea.value;
    const raw=new TextEncoder().encode(html);
    const form=new FormData();
    if(data.token)form.append('token',String(data.token));
    if(data.idInvoice)form.append('id',String(data.idInvoice));
    if(data.pattern)form.append('pattern',String(data.pattern));
    form.append('html',toBase64(raw));
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),18000);
    try{
      const prepared=await fetch('/Invoice/DownloadPdfAndFileAttachFromAvailableHtml',{
        method:'POST',credentials:'include',redirect:'error',signal:abort.signal,
        headers:{Accept:'application/json, text/plain, */*','X-Requested-With':'XMLHttpRequest'},
        body:form
      });
      if(!prepared.ok)throw Error('EasyInvoice không chuẩn bị được PDF.');
      const info=await prepared.json();
      const get=(value,key)=>value&&typeof value==='object'?
        Object.entries(value).find(([name])=>name.toLowerCase()===key)?.[1]:null;
      const content=info?.data&&typeof info.data==='object'?info.data:info;
      const fileGuid=String(get(content,'fileguid')||get(info,'fileguid')||'');
      const filename=String(get(content,'filename')||get(info,'filename')||'');
      if(!fileGuid||!filename)throw Error('EasyInvoice chưa trả fileGuid/fileName.');
      const url=new URL('/Invoice/Download',location.origin);
      url.searchParams.set('fileGuid',fileGuid);
      url.searchParams.set('fileName',filename);
      const response=await fetch(url.href,{credentials:'include',redirect:'error',
        signal:abort.signal,headers:{Accept:'application/pdf,application/zip,*/*'}});
      return receiveBytes(await readIssuerBytes(response),url.href);
    }finally{clearTimeout(timer)}
  }

  // These engines are taken from the user-supplied hd goc.zip, not guessed
  // endpoints. The browser reads the authenticated issuer tab, and AutoTax
  // accepts only PDF bytes that the source engine verified.
  function providerId(state){
    // Use the source registry's actual invoice-supplier identification,
    // not a hostname substring guess (e.g. VNPT tenants, Hilo, CyberBill).
    const known=String(state?.providerId||'').toLowerCase();
    // State comes from the account-scoped, origin-checked service worker.
    // Only retain IDs that are actually defined in the bundled registry.
    if(known&&known!=='unknown'&&known!=='generic'&&
      (globalThis.InvoiceCore?.PROVIDERS?.some(x=>x.id===known)||
       globalThis.InvoiceCore?.PROVIDER_CAPABILITIES?.[known]))
      return known;
    const host=location.hostname.toLowerCase();
    const hints=[['meinvoice','misa'],['easyinvoice','easyinvoice'],
      ['ehoadon','bkav'],['bkav','bkav'],['vnpt','vnpt'],
      ['viettel','viettel'],['sinvoice','viettel'],['vinvoice','viettel'],
      ['hilo','hilo'],['wininvoice','wintech'],['homecasta','wintech'],
      ['minvoice','minvoice'],['thaison','thaison'],['einvoice','thaison']];
    for(const [needle,id] of hints)if(host.includes(needle))return id;
    try{
      const provider=globalThis.InvoiceCore?.detectProvider?.({
        nbmst:state.sellerMst,nmmst:state.buyerMst,
        khhdon:String(state.invoice||'').split('_')[0]
      });
      if(provider?.id&&provider.id!=='unknown')return provider.id;
    }catch{}
    return 'generic';
  }
  const advancedMessage=state=>({
    mode:'download',providerId:providerId(state),
    providerCode:state.ngcnhat||'',
    providerInvoiceId:state.providerInvoiceId||'',
    lookupCode:state.code||'',lookupUrl:location.href,
    sellerTaxCode:state.sellerMst||'',buyerTaxCode:state.buyerMst||'',
    number:state.invoiceNumber||'',series:state.series||String(state.invoice||'').split('_')[0],
    templateCode:state.templateCode||'',date:state.date||'',
    // No inferred URLs. The background supplies this only when registry
    // evidence and official origin match the active invoice session.
    directPdfUrl:(()=>{
      const raw=String(state.directPdfUrl||'');
      try{
        const u=new URL(raw);
        return u.protocol==='https:'&&!u.username&&!u.password&&
          (u.port===''||u.port==='443')?u.href:'';
      }catch{return ''}
    })(),
    filename:String(state.invoice||'HoaDon')+'.pdf',
    assistInvoice:{
      filename:String(state.invoice||'HoaDon')+'.pdf',
      sellerTaxCode:state.sellerMst||'',buyerTaxCode:state.buyerMst||'',
      templateCode:state.templateCode||'',series:state.series||'',
      number:state.invoiceNumber||'',date:state.date||'',
      provider:{id:providerId(state),name:state.providerName||location.hostname}
    }
  });
  globalThis.AutoTaxIssuerReferenceTransfer=async result=>{
    const value=String(result?.downloadDataUrl||'');
    if(!/^data:application\/pdf;base64,/i.test(value))
      return {ok:false,error:'Bộ nguồn chưa trả PDF dạng byte hợp lệ.'};
    const source=String(result.sourceUrl||'');
    // Blob/opaque URLs are valid inside the provider page, but cannot be
    // checked as an HTTPS evidence URL by the AutoTax background.
    const sourceUrl=source.startsWith('https://')?source:'';
    return query('issuer-assist-bytes',{
      pdfBase64:value.slice(value.indexOf(',')+1),...(sourceUrl?{sourceUrl}:{})
    });
  };
  async function captureReference(state){
    const options=advancedMessage(state);
    if(options.providerId==='misa'&&globalThis.AutoTaxIssuerReferenceMisa){
      const found=await globalThis.AutoTaxIssuerReferenceMisa.run({
        ...options,code:state.code,mode:'download'
      });
      if(found?.requiresUser)return found;
      if(found?.ok&&found.sourceUrl)return captureUrl(found.sourceUrl);
    }
    const engine=globalThis.AutoTaxIssuerReferenceGeneric;
    if(engine){
      const found=await engine.scan(options);
      if(found?.ok&&found.downloadDataUrl)
        return globalThis.AutoTaxIssuerReferenceTransfer(found);
      if(found?.ok===false){
        if(found.downloadControl){
          const watch=await query('issuer-assist-watch-download');
          return {requiresUser:true,error:watch?.ok?
            'Hãy bấm nút PDF của nhà phát hành trong 60 giây để AutoTax nhận tệp.':
            (watch?.error||'Hãy bấm nút PDF của nhà phát hành để tải qua trình duyệt.')};
        }
        // Full source engine: execute provider-specific lookup/form logic,
        // including EasyInvoice, VNPT, BKAV, Viettel, Wintech, CyberBill,
        // Hilo, Thái Sơn and registry-resolved tenant portals.
        const prepared=await engine.prepareLookup(options);
        if(prepared?.requiresUser||prepared?.needsCode){
          engine.installCaptchaAssist(options);
          return {...prepared,requiresUser:true};
        }
        if(prepared?.navigationStarted)return {
          requiresUser:true,error:'Cổng đang mở kết quả tra cứu. '
            +'Sau khi trang hiện hóa đơn, bấm Tải PDF gốc lại.'
        };
        const retried=await engine.scan(options);
        if(retried?.ok&&retried.downloadDataUrl)
          return globalThis.AutoTaxIssuerReferenceTransfer(retried);
        engine.installCaptchaAssist(options);
        return {requiresUser:true,error:retried?.error||
          'Hãy hoàn tất CAPTCHA/tra cứu trên trang rồi bấm Tải PDF gốc.'};
      }
    }
    return null;
  }

  async function init(){
    const state=await query('issuer-assist-state');
    if(!state?.ok)return; // VNPT tenant search may have no secret code.
    activeCode=String(state.code||''); // No AutoTax-initiated issuer session.
    const root=document.createElement('div');
    root.setAttribute('data-autotax-pdf-assist','');
    root.style.cssText='position:fixed;bottom:12px;right:12px;z-index:2147483647;max-width:calc(100vw - 20px)';
    const shadow=root.attachShadow({mode:'closed'});
    const css=make('style');
    css.textContent=`
      *{box-sizing:border-box} .card{width:min(400px,calc(100vw - 20px));max-height:72vh;overflow:auto;
      background:#fff;color:#18212f;border:2px solid #b81c34;border-radius:14px;
      padding:14px;box-shadow:0 8px 35px #0004;font:13px/1.5 system-ui,Arial,sans-serif}
      h3{font-size:15px;margin:0 0 8px;color:#9f1239} p{margin:5px 0}
      .meta{background:#fff1f2;padding:8px;border-radius:8px;word-break:break-word}
      .actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}
      button{border:1px solid #ae1430;border-radius:7px;background:#ae1430;color:#fff;
      font:600 12px system-ui,sans-serif;cursor:pointer;padding:8px 9px}
      button.secondary{background:white;color:#9f1239}button:disabled{opacity:.55;cursor:default}
      .status{font-size:12px;color:#475569;margin-top:8px;white-space:pre-wrap}
      .links{display:flex;flex-direction:column;gap:6px;margin-top:8px}
      .links button{background:#f8fafc;border-color:#e2e8f0;color:#334155;text-align:left}
      .note{font-size:11px;color:#64748b}
    `;
    shadow.append(css);
    const card=make('section',undefined,'card');
    const header=make('h3','AutoTax · Lấy PDF gốc từ nhà phát hành');
    const meta=make('div',undefined,'meta');
    for(const [name,value] of [
      ['Hóa đơn',state.invoice],['MST bên bán',state.sellerMst],
      ['MST bên mua',state.buyerMst],['Mã tra cứu',state.code]
    ])if(value)meta.append(make('p',name+': '+String(value)));
    const isViettel=/vinvoice\.viettel\.vn$/.test(location.hostname)||/sinvoice\.viettel\.vn$/.test(location.hostname);
    const instruction=make('p',
      isViettel?
      'Viettel: nhập MST bên bán và Mã số bí mật, kéo thanh trượt để hoàn thành hình ảnh rồi bấm Tìm kiếm. Sau khi trang hiện nút tải PDF/ZIP, kiểm tra liên kết hoặc bấm Tải xuống của Viettel.':
      '1. Điền dữ liệu tra cứu. 2. Xác thực CAPTCHA nếu có. 3. Khi có nút tải PDF/ZIP, bấm Kiểm tra nút tải.', 'note');
    const buttons=make('div',undefined,'actions');
    const fill=make('button',isViettel?'Điền MST và mã bí mật':'Điền thông tin');
    const copy=make('button','Sao chép mã','secondary');
    copy.disabled=!state.code;
    const scan=make('button','Kiểm tra nút tải PDF/ZIP','secondary');
    const close=make('button','Ẩn hướng dẫn','secondary');
    const status=make('p','Sau khi hoàn tất tra cứu trên cổng phát hành, bấm Tải PDF gốc để đưa tệp vào AutoTax.','status');
    const links=make('div',undefined,'links');
    const receive=make('button','Tải PDF gốc');
    buttons.append(fill,copy,scan,receive,close);
    card.append(header,meta,instruction,buttons,status,links);
    shadow.append(card);(document.body||document.documentElement).append(root);
    fill.addEventListener('click',()=>{
      let n=fillFields(state);
      // MISA uses #txtCode without a meaningful field label.
      if(/(?:^|\.)meinvoice\.vn$/i.test(location.hostname)){
        const special=document.querySelector('#txtCode');
        if(special&&state.code&&special.value!==state.code){
          nativeSet(special,state.code);n++;
        }
      }
      status.textContent=n?'Đã điền '+n+' ô được nhận diện. Kiểm tra thông tin rồi giải CAPTCHA và bấm Tra cứu.':
        'Chưa nhận diện được ô nhập của nhà phát hành. Bạn có thể sao chép mã và nhập thủ công.';
    });
    copy.addEventListener('click',async()=>{
      try{await navigator.clipboard.writeText(state.code);status.textContent='Đã sao chép mã tra cứu.'}
      catch{status.textContent='Trình duyệt chặn clipboard. Mã tra cứu hiện trong ô thông tin phía trên.'}
    });
    scan.addEventListener('click',async()=>{
      links.replaceChildren();
      const list=urlCandidates();
      if(!list.length){
        const watch=await query('issuer-assist-watch-download');
        status.textContent=watch?.ok?
          'Chưa thấy liên kết trực tiếp. Sau khi hiện hóa đơn, bấm nút PDF/ZIP của nhà phát hành trong 60 giây.' :
          (watch?.error||'Hãy hoàn tất tra cứu và tải PDF từ trang nhà phát hành.');
        return;
      }
      status.textContent='Chọn đường dẫn tải thực sự thuộc hóa đơn vừa tra cứu. Không tự chọn khi có nhiều tệp.';
      for(const item of list){
        const b=make('button','Tải vào AutoTax: '+item.label);
        b.title=item.url;
        b.addEventListener('click',async()=>{
          b.disabled=true;status.textContent='Đang thử nhận tệp PDF/ZIP từ phiên tra cứu đã xác thực...';
          let res;
          try{res=await captureUrl(item.url)}
          catch(error){res={ok:false,error:error.message||String(error)}}
          if(res?.ok){
            status.textContent='Đã nhận PDF từ nhà phát hành: '+res.filename+
              '. Hãy đối chiếu nội dung và chữ ký số với hóa đơn. Đã xóa khỏi danh sách chờ.';
            links.replaceChildren();
          }else{
            status.textContent=(res?.error||'Chưa lấy được PDF từ đường dẫn này.')+
              ' Bạn vẫn có thể bấm Tải xuống ngay trên trang nhà phát hành.';
            b.disabled=false;
          }
        });
        links.append(b);
      }
    });

    receive.addEventListener('click',async()=>{
      receive.disabled=true;
      status.textContent='Đang nhận PDF nguồn từ phiên nhà phát hành đã xác thực…';
      try{
        let result=null,issuerRouteError='';
        // Use the authenticated EasyInvoice HTML/token -> fileGuid contract
        // from hd goc.zip before generic heuristics; otherwise an early
        // "requiresUser" response can hide a ready official source PDF.
        if(/(?:^|\.)easyinvoice\.(?:vn|com\.vn)$/i.test(location.hostname)&&
           document.querySelector('#InvData')){
          try{result=await captureEasyInvoice()}
          catch(error){issuerRouteError=error.message||String(error)}
        }
        if(!result)result=await captureReference(state);
        if(result?.requiresUser){
          status.textContent=result.error||'Hãy hoàn tất CAPTCHA của nhà phát hành rồi bấm lại Tải PDF gốc.';
          return;
        }
        if(!result&&!issuerRouteError)result=await captureEasyInvoice();
        if(!result){
          const entries=urlCandidates();
          if(entries.length!==1){
            status.textContent=entries.length
              ?'Có nhiều điểm tải PDF/ZIP. Hãy bấm “Kiểm tra nút tải” và chọn đúng hóa đơn.'
              :'Chưa thấy PDF nguồn. Hãy nhập mã/CAPTCHA, bấm Tra cứu trên cổng nhà phát hành rồi thử lại.';
            if(entries.length>1)scan.click();
            return;
          }
          result=await captureUrl(entries[0].url);
        }
        if(!result?.ok)throw Error(result?.error||issuerRouteError||'Không nhận được PDF.');
        status.textContent=result?.downloadAccepted
          ?'Đã gửi PDF gốc cho Chrome tải xuống; có thể xem lại trên AutoTax Web.'
          :'Đã nhận PDF gốc vào AutoTax; Chrome chưa nhận lệnh tải, dùng Web để xem hoặc tải.';
        links.replaceChildren();
      }catch(error){
        status.textContent='Chưa nhận được PDF gốc: '+(error.message||String(error))+
          '. Nếu cổng cần CAPTCHA, hoàn tất trên trang chính thức rồi thử lại.';
      }finally{receive.disabled=false}
    });
    const onDownloadCached=message=>{
      if(message?.type==='issuer-download-cached'){
        status.textContent='Đã nhận PDF nguồn. Anh/Chị có thể xem hoặc tải lại trên AutoTax Web và Add-on.';
        links.replaceChildren();
      }
    };
    chrome.runtime.onMessage.addListener(onDownloadCached);
    close.addEventListener('click',()=>{
      chrome.runtime.onMessage.removeListener(onDownloadCached);
      root.remove();
    });
    // Input autofill is user-initiated; slider CAPTCHA remains on issuer page.
    // Once the issuer lookup changes the DOM, show a non-intrusive reminder.
    let lastFound=0,refreshDelay=0;
    const observer=new MutationObserver(()=>{
      if(root.isConnected===false){chrome.runtime.onMessage.removeListener(onDownloadCached);observer.disconnect();return}
      if(refreshDelay)return;
      refreshDelay=1;
      setTimeout(()=>{
        refreshDelay=0;
        const found=urlCandidates().length;
        if(found>lastFound){
          lastFound=found;
          status.textContent='Trang nhà phát hành đã xuất hiện liên kết có thể tải PDF/ZIP. Bấm Kiểm tra nút tải để chọn tệp của hóa đơn này.';
        }
      },550);
    });
    observer.observe(document.body||document.documentElement,{childList:true,subtree:true});
    close.addEventListener('click',()=>observer.disconnect());
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>void init(),{once:true});
  else void init();
})();
