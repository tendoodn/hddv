/* TEST28-R3: refresh only the matching, already-open Tendoo document after a
 * verified user-requested cancellation. Does not open new tabs or reload other invoices. */
(()=>{'use strict';
 const ORIGIN='https://seller-v3.tendoo.vn';
 const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
 const TICKET=/^\d{1,14}$/;
 function matches(url,record){
  if(!record||typeof record!=='object')return false;
  try{
   const u=new URL(url);
   if(u.origin!==ORIGIN)return false;
   const ticket=String(record.ticketId||'');
   const ticketPath=/^\/ai-import-stock\/ticket\/(\d{1,14})\/?$/.exec(u.pathname);
   if(TICKET.test(ticket)&&ticketPath?.[1]===ticket)return true;
   const id=String(record.poId||'');
   const code=String(record.poCode||'');
   return UUID.test(id)&&code.length>0&&code.length<65&&
    u.pathname.replace(/\/$/,'')==='/goods/inventory/import-book'&&
    u.searchParams.get('id')===id&&u.searchParams.get('po_code')===code;
  }catch{return false}
 }
 async function afterVerifiedDelete(record,options={}){
  try{
   // Verified ticket deletion returns to the inventory list, NOT to a
   // nonexistent ticket. Only the exact owning ticket tab is reused.
   if(options.ticketDeleted===true&&TICKET.test(String(record?.ticketId||''))&&!record?.poId){
    const tabs=await chrome.tabs.query({url:ORIGIN+'/*'});
    let id=record?.tabId;
    const own=tabs.find(tab=>Number.isInteger(tab.id)&&matches(tab.url,record));
    const list=ORIGIN+'/goods/inventory/import-book';
    if(own){id=own.id;await chrome.tabs.update(id,{url:list,active:true});}
    else{id=(await chrome.tabs.create({url:list,active:true})).id;}
    if(Number.isInteger(id)){
     try{await chrome.storage.session.set({['autotax_ai_notice_tab_'+id]:{
      code:'TICKET_DELETED',at:Date.now(),ticketId:String(record.ticketId)
     }});}catch{}
    }
    return 1;
   }
   const tabs=await chrome.tabs.query({url:ORIGIN+'/*'});
   let refreshed=0;
   for(const tab of tabs){
    if(!Number.isInteger(tab.id)||!matches(tab.url,record))continue;
    try{
     if(UUID.test(String(record.poId||''))&&record.poCode){
      try{await chrome.storage?.session?.set?.({['autotax_ai_notice_tab_'+tab.id]:{
       code:'ORDER_DELETED',at:Date.now(),poId:String(record.poId),poCode:String(record.poCode)
      }})}catch{}
     }
     await chrome.tabs.reload(tab.id);
     // Show the exact canceled record to the user, not a different order.
     await chrome.tabs.update?.(tab.id,{active:true})?.catch?.(()=>{});
     refreshed++;
    }catch{/* Closed between query and reload. */}
   }
   // For a verified canceled warehouse order, restore the exact NHxxx detail
   // even when its tab was closed. Ticket-only cancellations stay in the list.
   const id=String(record.poId||''),code=String(record.poCode||'');
   if(!refreshed&&UUID.test(id)&&code.length>0&&code.length<65){
    const url=new URL(ORIGIN+'/goods/inventory/import-book');
    url.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',id,po_code:code}).toString();
    try{const opened=await chrome.tabs.create({url:url.href,active:true});
     if(Number.isInteger(opened?.id))try{await chrome.storage?.session?.set?.({['autotax_ai_notice_tab_'+opened.id]:{
      code:'ORDER_DELETED',at:Date.now(),poId:id,poCode:code
     }})}catch{}return 1}catch{}
   }
   return refreshed;
  }catch{return 0}
 }
 globalThis.AutoTaxTendooTabRefresh=Object.freeze({matches,afterVerifiedDelete});
})();
