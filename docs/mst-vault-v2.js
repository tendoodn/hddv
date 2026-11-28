/* AutoTax merged MST vault client. One implementation for Web and Add-on.
 * v2 is feature-detected by an authenticated RPC. Never fallback on other errors.
 */
(()=>{'use strict';
 const valid=/^(?:\d{10}|\d{12}|\d{13})$/;
 const mstOf=x=>String(x??'').replace(/-/g,'');
 const locked=()=>Object.assign(Error('Kho MST cần xác thực bằng mật khẩu AutoTax hiện tại.'),{code:'MST_VAULT_LOCKED'});
 function validIdentity(record){
  if(!record||typeof record!=='object'||!/^0[35789]\d{8}$/.test(record.phone)||typeof record.name!=='string'||!record.name.trim()||record.name.length>300||!Number.isFinite(record.savedAt)||record.savedAt<=0)throw Error('Dữ liệu liên kết cửa hàng không hợp lệ.');
  for(const id of ['accountId','storeId'])if(!/^[0-9a-f-]{36}$/i.test(record[id]||''))throw Error('Thiếu mã định danh cửa hàng.');
  for(const id of ['businessId','observedBusinessId'])if(typeof (record[id]??'')!=='string'||String(record[id]??'').length>128)throw Error('Mã doanh nghiệp không hợp lệ.');
  return {phone:record.phone,name:record.name,accountId:record.accountId,storeId:record.storeId,businessId:record.businessId||'',observedBusinessId:record.observedBusinessId||'',savedAt:record.savedAt};
 }
 function create({context,derive,crypt,uncrypt,keyOp,rpc,identityRecord=validIdentity}){
  const verified=new Map();let epoch=0,missingUntil=0;
  async function current(ctx,e){if(e!==epoch||(await context()).userId!==ctx.userId||e!==epoch)throw Error('Tài khoản AutoTax đã thay đổi.');}
  async function snapshot(ctx,e){
   if(Date.now()<missingUntil){await current(ctx,e);return null;}
   let s;try{s=await rpc(ctx,'autotax_vault_snapshot_v2',{});}catch(err){if(err?.status===404&&err?.code==='PGRST202'){await current(ctx,e);missingUntil=Date.now()+30000;return null;}throw err;}
   await current(ctx,e);
   if(!Number.isSafeInteger(s?.epoch)||s.epoch<1||!Array.isArray(s.rows)||!Array.isArray(s.legacy))throw Error('Kho MST trả dữ liệu không hợp lệ.');
   return s;
  }
  async function decodeIdentity(key,ctx,m,row){
   const payload=JSON.parse(await uncrypt(key,{iv:row.identity_iv,ciphertext:row.identity_ciphertext}));
   if(payload.kind!=='tendoo_identity_v1'||payload.userId!==ctx.userId||payload.mst!==m)throw Error('Dữ liệu liên kết không đúng tài khoản hoặc MST.');
   return identityRecord(payload.record);
  }
  async function verify(key,ctx,s){
   if(!key)throw locked();
   for(const row of s.rows){if(row.ciphertext!==null)await uncrypt(key,row);if(row.identity_ciphertext!==null)await decodeIdentity(key,ctx,row.mst,row);}
   for(const row of s.legacy)await decodeIdentity(key,ctx,row.mst,{identity_iv:row.iv,identity_ciphertext:row.ciphertext});
  }
  async function merged(key,ctx,s){
   await verify(key,ctx,s);const rows=s.rows.map(r=>({...r}));
   for(const legacy of s.legacy){
    const old={identity_iv:legacy.iv,identity_ciphertext:legacy.ciphertext};
    const record=await decodeIdentity(key,ctx,legacy.mst,old);
    let row=rows.find(r=>r.mst===legacy.mst);
    if(!row){row={mst:legacy.mst,iv:null,ciphertext:null,identity_iv:null,identity_ciphertext:null};rows.push(row);}
    if(!row.identity_ciphertext||(await decodeIdentity(key,ctx,row.mst,row)).savedAt<record.savedAt)Object.assign(row,old);
   }
   return rows;
  }
  // Persist v2 keys in an epoch-specific slot of the existing IndexedDB store.
  // A late writer for an older epoch cannot overwrite the key for a newer epoch.
  // Retain the old v1 slot for recovery and installed-client compatibility.
  const keySlot=(user,generation)=>generation===1?user:user+':vault-v2:'+generation;
  async function readKey(ctx,s){
   const key=await keyOp(keySlot(ctx.userId,s.epoch),'get');
   return key|| (s.epoch>1?await keyOp(ctx.userId,'get'):null);
  }
  async function persistKey(ctx,e,generation,key){
   await current(ctx,e);
   await keyOp(keySlot(ctx.userId,generation),'set',key);
   await current(ctx,e);verified.set(ctx.userId,generation);
  }
  async function requireKey(ctx,e,s){
   const key=await readKey(ctx,s);if(!key)throw locked();
   if(!s.rows.length&&!s.legacy.length&&verified.get(ctx.userId)!==s.epoch)throw locked();
   try{await verify(key,ctx,s);}catch{verified.delete(ctx.userId);throw locked();}
   await current(ctx,e);verified.set(ctx.userId,s.epoch);return key;
  }
  async function replace(ctx,e,s,rows,rotate=false){
   await current(ctx,e);
   const result=await rpc(ctx,'autotax_vault_replace_v2',{p_expected:s,p_rows:rows,p_rotate:rotate});
   await current(ctx,e);
   if(!result||result.epoch!==(s.epoch===1||rotate?s.epoch+1:s.epoch)||!Array.isArray(result.rows))throw Error('Máy chủ chưa xác nhận lưu kho MST.');
   return result;
  }
  async function rotate(ctx,e,s,old,newKey){
   const rows=await merged(old,ctx,s);
   for(const row of rows){
    if(row.ciphertext!==null){const enc=await crypt(newKey,await uncrypt(old,row));row.iv=enc.iv;row.ciphertext=enc.ciphertext;}
    if(row.identity_ciphertext!==null){const plain=await uncrypt(old,{iv:row.identity_iv,ciphertext:row.identity_ciphertext});const enc=await crypt(newKey,plain);row.identity_iv=enc.iv;row.identity_ciphertext=enc.ciphertext;}
   }
   const result=await replace(ctx,e,s,rows,true);
   // Do not replace the cached key until every encrypted row was committed and verified.
   await verify(newKey,ctx,result);await persistKey(ctx,e,result.epoch,newKey);
   return {updated:rows.length};
  }
  function validateMst(value){const m=mstOf(value);if(!valid.test(m))throw Error('MST không hợp lệ.');return m;}
  async function run(method,args){
   // Capture the generation before the first await, not after the provider resolves.
   const e=epoch;
   let ctx;try{ctx=await context();}catch(error){if(method==='unlocked')return {handled:true,value:false};throw error;}
   if(e!==epoch)throw Error('Tài khoản AutoTax đã thay đổi.');
   const s=await snapshot(ctx,e);if(s===null)return {handled:false};
   const finish=value=>({handled:true,value});
   if(method==='unlock'){
    const [user,password]=args;if(user!==ctx.userId||typeof password!=='string'||!password)throw Error('Tài khoản không hợp lệ.');
    const next=await derive(user,password);
    try{await verify(next,ctx,s);}catch(error){
     const old=await readKey(ctx,s);if(!old)throw locked();
     // Existing login/unlock flows already verified the new AutoTax password.
     await rotate(ctx,e,s,old,next);return finish({unlocked:true,needsRekey:false,rekeyed:true});
    }
    await persistKey(ctx,e,s.epoch,next);return finish({unlocked:true,needsRekey:false});
   }
   if(method==='resume'||method==='unlocked'){
    try{await requireKey(ctx,e,s);return finish(true);}catch{return finish(false);}
   }
   const key=await requireKey(ctx,e,s);
   if(method==='rekey'){const password=args[0];if(typeof password!=='string'||!password)throw Error('Mật khẩu không hợp lệ.');return finish(await rotate(ctx,e,s,key,await derive(ctx.userId,password)));}
   const m=validateMst(args[0]);
   const expected=method==='getIdentity'?args[1]:['save','importLocal','saveIdentity'].includes(method)?args[2]:null;
   if(expected&&expected!==ctx.userId)throw Error('Tài khoản MST đã thay đổi.');
   if(['getIdentity','saveIdentity'].includes(method)&&expected!==ctx.userId)throw Error('Tài khoản MST đã thay đổi.');
   const rows=await merged(key,ctx,s);let row=rows.find(r=>r.mst===m);
   if(method==='get'){const value=row?.ciphertext?await uncrypt(key,row):null;await current(ctx,e);return finish(value);}
   if(method==='getIdentity'){const value=row?.identity_ciphertext?await decodeIdentity(key,ctx,m,row):null;await current(ctx,e);return finish(value);}
   if(method==='remove'){
    // Explicit profile removal: preserve all other MSTs, including metadata-only rows.
    if(s.epoch===1&&s.legacy.some(r=>r.mst===m))throw Error('Cần đồng bộ kho MST trước khi xóa hồ sơ cũ.');
    const result=await replace(ctx,e,s,rows.filter(r=>r.mst!==m));await verify(key,ctx,result);await persistKey(ctx,e,result.epoch,key);return finish(undefined);
   }
   if(!row){row={mst:m,iv:null,ciphertext:null,identity_iv:null,identity_ciphertext:null};rows.push(row);}
   if(method==='saveIdentity'){
    if(args[3]?.insertOnly&&row.identity_ciphertext){await current(ctx,e);return finish(true);}
    const record=identityRecord(args[1]);const enc=await crypt(key,JSON.stringify({kind:'tendoo_identity_v1',userId:ctx.userId,mst:m,record}));
    row.identity_iv=enc.iv;row.identity_ciphertext=enc.ciphertext;
   }else if(method==='save'||method==='importLocal'){
    const password=args[1];if(typeof password!=='string'||!password||password.length>256){if(method==='importLocal')return finish(false);throw Error('Mật khẩu Thuế không hợp lệ.');}
    if(method==='importLocal'&&row.ciphertext){await current(ctx,e);return finish(false);}
    const enc=await crypt(key,password);row.iv=enc.iv;row.ciphertext=enc.ciphertext;
   }else throw Error('vault_method_unsupported');
   const result=await replace(ctx,e,s,rows);await verify(key,ctx,result);await persistKey(ctx,e,result.epoch,key);
   return finish(method==='save'?{stored:true}:true);
  }
  return Object.freeze({run,lock(){epoch++;verified.clear();}});
 }
 globalThis.AutoTaxMstVaultV2=Object.freeze({create});
})();
