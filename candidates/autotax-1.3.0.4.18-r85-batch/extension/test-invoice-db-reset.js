/* TEST package only: discard retired invoice cache, never credential databases. */
(()=>{'use strict';const marker='autotax_test_invoice_idb_retired_1347';
(async()=>{if(!globalThis.indexedDB||!chrome.storage?.local)return;const state=await chrome.storage.local.get(marker);if(state[marker])return;await new Promise((resolve,reject)=>{const request=indexedDB.deleteDatabase('autotax_invoice_details_v120');request.onsuccess=resolve;request.onerror=()=>reject(request.error);request.onblocked=()=>reject(Error('Close old AutoTax windows and reopen the test build'));});await chrome.storage.local.set({[marker]:true});})().catch(e=>console.warn('AutoTax invoice test cache cleanup:',e.message));
})();
