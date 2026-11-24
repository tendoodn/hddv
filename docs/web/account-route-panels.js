/* Account panel deep links; MST management is owned by the parent search workspace. */
(()=>{
'use strict';
const panel=new URLSearchParams(location.search).get('panel');
const action={feedback:'feedbackOpen',profile:'accountEditProfile'}[panel];
if(!action)return;
const client=window.AutoTaxSharedClient;
let used=false;
async function openWhenSignedIn(){
 if(used||!client)return;
 const {data:{session}}=await client.auth.getSession();
 if(!session||used)return;
 used=true;
 document.getElementById(action)?.click();
 history.replaceState(null,'',location.pathname+location.hash);
}
client?.auth.onAuthStateChange(event=>{
 if(event==='SIGNED_IN'||event==='INITIAL_SESSION')queueMicrotask(()=>void openWhenSignedIn());
});
void openWhenSignedIn();
})();
