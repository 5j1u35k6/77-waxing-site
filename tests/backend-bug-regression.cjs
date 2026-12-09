const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.AUDIT_SOURCE_ROOT || path.resolve(__dirname, '..');
let failures = 0;
function test(name, fn) { try { fn(); console.log('PASS', name); } catch (e) { failures++; console.error('FAIL', name, e.message); } }
const STORE='U'+'a'.repeat(32), CUSTOMER='U'+'b'.repeat(32);
function runtime() {
  const props = new Map([['LINE_CHANNEL_ACCESS_TOKEN','test-token'],['LINE_STORE_USER_ID',STORE]]), pushes = [];
  let locked = false;
  const c = vm.createContext({console:{log(){},info(){},warn(){},error(){}},Date,Math,JSON,Set,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({tryLock(){if(locked)return false;locked=true;return true},releaseLock(){locked=false}})},
    Utilities:{getUuid:()=>Math.random().toString(36)},
    UrlFetchApp:{fetch:(url,options)=>{const body=JSON.parse(options.payload);pushes.push({to:body.to,text:body.messages[0].text});return {getResponseCode:()=>c.__pushCode||200,getContentText:()=>''};}}
  });
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/Code.gs'),'utf8'),c);
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/LineNotify.gs'),'utf8'),c);
  c.json_ = x=>x; c.identityAdminGetDoc_=()=>null;
  return {c,props,pushes};
}
const booking = {status:'pending_confirmation',ownerUid:'line_'+CUSTOMER,customerName:'測試',preferredDate:'2026-10-30',preferredTime:'20:00',durationMinutes:90,serviceName:'男仕熱蠟｜腹部'};
test('identity POST actions reach identity router',()=>{
  const {c}=runtime(); c.routeIdentityLinkPost_=p=>p.action==='identity_status'?{ok:true,identity:true}:null;
  c.routeCustomerRecordsPost_=()=>null;
  assert.equal(c.doPost({postData:{contents:JSON.stringify({action:'identity_status',idToken:'test'})}}).identity,true);
});
test('linked member keeps birthday and LINE metadata',()=>{
  const {c}=runtime(); vm.runInContext(fs.readFileSync(path.join(root,'apps-script/IdentityLink.gs'),'utf8'),c);
  const source={birthday:'2001-07-28',lineName:'LINE 測試',lineId:'legacy-id',googleAvatarUrl:'https://example.test/avatar',lastBookingAt:'2026-10-30',displayName:'source',linkedProviders:['line']};
  let saved,deleted=false;
  c.identityAdminGetDoc_=(_collection,id)=>id==='source'?source:{displayName:'target',linkedProviders:['google']};
  c.identityAdminPatchDoc_=(_collection,_id,data)=>{saved=data};
  c.identityAdminDeleteDoc_=()=>{assert.equal(saved.birthday,source.birthday);deleted=true};
  c.identityAdminQueryDocs_=()=>[];
  c.migrateMemberOwnership_('source','target');
  for(const key of ['birthday','lineName','lineId','googleAvatarUrl','lastBookingAt']) assert.equal(saved[key],source[key],key);
  assert.equal(saved.displayName,undefined,'existing canonical name must remain');
  assert.deepEqual(Array.from(saved.linkedProviders),['google','line']); assert.equal(deleted,true);
});
test('Apps Script has no email sending left',()=>{
  for(const file of ['Code.gs','LineNotify.gs','LineReminder.gs']){
    const text=fs.readFileSync(path.join(root,'apps-script',file),'utf8');
    assert.doesNotMatch(text,/GmailApp|MailApp|sendEmail|customerEmail|STORE_EMAIL/,file);
  }
});
test('new booking notifies store and customer on LINE; later steps notify only the customer',()=>{
  const {c,pushes}=runtime(); c.fetchDocs_=()=>[booking,{}];
  c.handleBookingPost_({bookingId:'b1',idToken:'test'});
  assert.deepEqual(pushes.map(p=>p.to).sort(),[STORE,CUSTOMER].sort());
  for(const status of ['pending_payment','confirmed']){
    pushes.length=0; c.fetchDocs_=()=>[{...booking,status,depositRequired:true,depositAmount:500},{}];
    c.handleBookingPost_({bookingId:'b1',idToken:'test'});
    assert.deepEqual(pushes.map(p=>p.to),[CUSTOMER],status);
  }
});
test('confirmed paid deposit message does not claim no deposit',()=>{
  const text=runtime().c.lineCustomerText_({...booking,status:'confirmed',depositRequired:true,paymentStatus:'paid',depositAmount:500},{});
  assert.match(text,/已收到你的定金/); assert.doesNotMatch(text,/不需要付定金/);
});
test('confirmed no-deposit message stays explicit',()=>{
  assert.match(runtime().c.lineCustomerText_({...booking,status:'confirmed',depositRequired:false},{}),/不需要付定金/);
});
test('repeated booking dispatch does not push the same recipient twice',()=>{
  const {c,pushes}=runtime(); c.fetchDocs_=()=>[booking,{}];
  c.handleBookingPost_({bookingId:'dup',idToken:'test'}); c.handleBookingPost_({bookingId:'dup',idToken:'test'});
  assert.equal(pushes.filter(p=>p.to===CUSTOMER).length,1); assert.equal(pushes.length,2);
});
test('failed push is retried only for the failed recipient',()=>{
  const {c,pushes}=runtime(); const real=c.UrlFetchApp.fetch; let fail=true;
  c.UrlFetchApp.fetch=(url,options)=>{const to=JSON.parse(options.payload).to;if(to===STORE&&fail){fail=false;return {getResponseCode:()=>500,getContentText:()=>'temporary'};}return real(url,options);};
  c.lineNotifyBooking_(booking,{},'partial:pending_confirmation'); c.lineNotifyBooking_(booking,{},'partial:pending_confirmation');
  assert.equal(pushes.filter(p=>p.to===CUSTOMER).length,1); assert.equal(pushes.filter(p=>p.to===STORE).length,1);
});
test('shop orders: new order to store and customer, shipped/completed to customer with 77select link',()=>{
  const {c,pushes}=runtime(); const order={status:'pending',ownerUid:'line_'+CUSTOMER,customerName:'測試',orderNo:'TEST',items:[]};
  c.lineNotifyShopOrder_(order,{},'shop:o1:pending'); assert.deepEqual(pushes.map(p=>p.to).sort(),[STORE,CUSTOMER].sort());
  pushes.length=0; for(const status of ['shipped','completed']) c.lineNotifyShopOrder_({...order,status},{},`shop:o1:${status}`);
  assert.deepEqual(pushes.map(p=>p.to),[CUSTOMER,CUSTOMER]);
  assert.match(pushes[1].text,/https:\/\/5j1u35k6.github.io\/77select\//);
});
if(failures) process.exitCode=1;
