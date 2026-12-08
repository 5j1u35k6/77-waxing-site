const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
function fn(file,name){const text=read(file),start=text.indexOf('function '+name+'('),end=text.indexOf('\n}',start);assert.ok(start>=0&&end>start,file+': '+name);return text.slice(start,end+2);}
(async()=>{
 const helper=await import('data:text/javascript;base64,'+Buffer.from(read('assets/interface-copy.js')).toString('base64'));
 const friendly=helper.operationErrorText,fallback='操作未完成，請稍後再試。';
 for(const value of ['Firebase: Missing or insufficient permissions.','FirebaseError: permission-denied','Error: auth/network-request-failed','internal_server_error',new Error('Failed to fetch')]){
  assert.equal(friendly(value,fallback),fallback);
 }
 for(const value of ['「掃碼先生的乳液」庫存不足，請調整數量。','請先填寫姓名。','姓名：中國客人／保留原始辨識文字']){
  assert.equal(friendly(value,fallback),value,'never rewrite customer names or existing Chinese business messages');
 }
 const contexts=[
  ['assets/account-linking.js','statusReadErrorText',['invalid_action','missing_data','missing_shop_data','firebase_auth_invalid','identity_server_error','identity_backend_invalid','proxy_http_503','unknown_private_code']],
  ['assets/account-linking.js','bindingErrorText',['popup-closed-by-user','popup-blocked','google_already_linked','line_already_linked','primary_google_exists','firebase_auth_invalid','invalid_action','missing_data','identity_server_error','unknown_private_code']],
  ['assets/google-auth-ui.js','errorText',['operation-not-allowed','unauthorized-domain','popup-closed-by-user','popup-blocked','account-exists-with-different-credential','firebase_auth_invalid','identity_backend_invalid','proxy_http_503','unknown_private_code']]
 ];
 for(const [file,name,codes] of contexts){
  const context=vm.createContext({});vm.runInContext(fn(file,name),context);
  for(const code of codes){const message=context[name]({code});assert.match(message,/[\u3400-\u9fff]/);assert.doesNotMatch(message,/Firebase|Firestore|Cloudflare|Apps Script|IdentityLink|invalid_action|missing_data|identity_server_error|proxy_http_|unknown_private_code/);}
 }
 const api=await import('data:text/javascript;base64,'+Buffer.from(read('assets/customer-record-upload-api.js')).toString('base64')),previous=globalThis.fetch;
 try{
  let requests=0;globalThis.fetch=async()=>{requests++;return new Response(JSON.stringify({ok:false,service:'customer-records-v1',code:'processing_failed',message:'請檢查上傳服務的 Drive 授權與部署版本。'}));};
  await assert.rejects(api.recordRequest('https://script.google.com/macros/s/test/exec','record_scan',{}),error=>error.code==='processing_failed'&&error.message==='目前無法處理檔案，請稍後再試；若仍無法使用，請聯絡網站管理人員。');
  assert.equal(requests,1,'do not change retry behavior');
  globalThis.fetch=async()=>new Response(JSON.stringify({ok:true,service:'customer-records-v1',text:'姓名：掃碼先生\n備註：保留原始文字'}));
  assert.equal((await api.recordRequest('https://script.google.com/macros/s/test/exec','record_scan',{})).text,'姓名：掃碼先生\n備註：保留原始文字');
 }finally{globalThis.fetch=previous;}
 assert.doesNotMatch(read('assets/pages.js'),/這個頁面只保留正式公告位置/);
 assert.match(read('assets/admin-dashboard-layout.js'),/預約概況/);
 console.log('PASS: four-platform UI wording; 27 auth/link errors, storage-service error localization; business messages, OCR content, error codes and retry behavior preserved.');
})().catch(error=>{console.error(error);process.exitCode=1;});

