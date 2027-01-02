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
    Utilities:{computeHmacSha256Signature:(v,k)=>[...require('node:crypto').createHmac('sha256',k).update(v).digest()].map(b=>b>127?b-256:b),getUuid:()=>Math.random().toString(36),formatDate:(d)=>new Date(d.getTime()+8*3600000).toISOString().slice(5,16).replace('T',' ')},
    UrlFetchApp:{fetch:(url,options)=>{const body=JSON.parse(options.payload);pushes.push({to:body.to,text:body.messages[0].text||body.messages[0].altText||'',messages:body.messages});return {getResponseCode:()=>c.__pushCode||200,getContentText:()=>''};}}
  });
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/Code.gs'),'utf8'),c);
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/LineNotify.gs'),'utf8'),c);
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/LineWebhook.gs'),'utf8'),c);
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/LineStoreActions.gs'),'utf8'),c);
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/ShopStoreActions.gs'),'utf8'),c);
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/DepositTimeout.gs'),'utf8'),c);
  c.json_ = x=>x; c.identityAdminGetDoc_=()=>null;
  return {c,props,pushes};
}
const booking = {status:'pending_confirmation',ownerUid:'line_'+CUSTOMER,customerName:'測試',preferredDate:'2026-10-30',preferredTime:'20:00',durationMinutes:90,serviceName:'男仕熱蠟｜腹部'};
test('store notice also reaches every LINE-logged-in admin, once each',()=>{
  const {c,pushes}=runtime(); const ADMIN='U'+'c'.repeat(32), cache=new Map();
  c.CacheService={getScriptCache:()=>({get:k=>cache.has(k)?cache.get(k):null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})};
  c.FIRESTORE_ADMIN_BASE='https://firestore.test';
  c.identityAdminFetch_=()=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify({documents:[{name:'x/admins/line_'+ADMIN},{name:'x/admins/line_'+STORE},{name:'x/admins/plainUid'}]})});
  c.lineNotifyBooking_(booking,{}, 'booking:admins:pending_confirmation');
  const storeTo=pushes.filter(p=>p.text.startsWith('新預約待確認')).map(p=>p.to).sort();
  assert.deepEqual(storeTo,[STORE,ADMIN].sort());
});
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
  for(const file of ['Code.gs','LineNotify.gs','LineReminder.gs','LineWebhook.gs','LineStoreActions.gs','ShopStoreActions.gs']){
    const text=fs.readFileSync(path.join(root,'apps-script',file),'utf8');
    assert.doesNotMatch(text,/GmailApp|MailApp|sendEmail|customerEmail|STORE_EMAIL/,file);
  }
});
test('new booking notifies store and customer on LINE; later steps notify only the customer',()=>{
  const {c,pushes}=runtime(); c.fetchDocs_=()=>[{...booking},{}];
  c.handleBookingPost_({bookingId:'b1',idToken:'test'});
  assert.deepEqual(pushes.map(p=>p.to).sort(),[STORE,CUSTOMER].sort());
  for(const status of ['pending_payment','confirmed']){
    pushes.length=0; c.fetchDocs_=()=>[{...booking,status,depositRequired:true,depositAmount:500},{}];
    c.handleBookingPost_({bookingId:'b1',idToken:'test'});
    assert.deepEqual(pushes.map(p=>p.to),[CUSTOMER],status);
  }
});
test('deposit request states amount, deadline, bank info and refund rule',()=>{
  const due=Date.UTC(2026,11,9,15,15);
  const text=runtime().c.lineCustomerText_({...booking,status:'pending_payment',depositRequired:true,depositAmount:1000,depositDueAtMs:due,transferLast5:'12345'},{depositBankInfo:'測試銀行 000-1234'});
  for(const pattern of [/NT\$1000（到店時多退少補）/,/12-09 23:15 前完成匯款/,/自動取消/,/測試銀行 000-1234/,/12345/,/都可以退/,/下一則圖片/]) assert.match(text,pattern);
  assert.doesNotMatch(text,/deposit\/\?amount=/);
  const fallback=runtime().c.lineCustomerText_({...booking,status:'pending_payment',depositRequired:true,depositAmount:1500,depositDueAtMs:due},{});
  assert.match(fallback,/中華郵政（700）帳號 0021179 0725657/);
  assert.match(fallback,/NT\$1500/);
  assert.doesNotMatch(fallback,/deposit\/\?amount=/);
  const odd=runtime().c.lineCustomerText_({...booking,status:'pending_payment',depositRequired:true,depositAmount:1234,depositDueAtMs:due},{});
  assert.match(odd,/deposit\/\?amount=1234/);
});
test('a deposit LINE message is pushed once even when requests overlap or repeat',()=>{
  const {c,props,pushes}=runtime();
  c.fetchDocs_=()=>[{...booking,status:'pending_payment',depositRequired:true,depositAmount:1000},{}];
  const key='sent:b1:pending_payment:recipient:line-customer';
  props.set(key,'sending:'+Date.now());
  c.handleBookingPost_({bookingId:'b1',idToken:'test'});
  assert.equal(pushes.length,0,'another request is already sending');
  props.delete(key); c.__pushCode=500;
  c.handleBookingPost_({bookingId:'b1',idToken:'test'});
  assert.equal(props.has(key),false,'failed push releases the claim');
  c.__pushCode=200; pushes.length=0;
  for(let i=0;i<3;i++) c.handleBookingPost_({bookingId:'b1',idToken:'test'});
  assert.equal(pushes.length,1);
  assert.equal(props.get(key),'1');
});
test('deposit request sends the amount QR code as a LINE image',()=>{
  const {c,pushes}=runtime();
  c.fetchDocs_=()=>[{...booking,status:'pending_payment',depositRequired:true,depositAmount:1500},{}];
  c.handleBookingPost_({bookingId:'b2',idToken:'test'});
  const msgs=pushes[0].messages;
  assert.equal(msgs[1].type,'image');
  assert.equal(msgs[1].originalContentUrl,'https://77studio.win/deposit/qr/1500.png');
  assert.ok(fs.existsSync(path.join(root,'deposit/qr/1500.png')));
  assert.equal(c.depositQrImageUrl_(1234),'');
  assert.ok(fs.existsSync(path.join(root,'deposit/qr/1000.png')));
  pushes.length=0; c.fetchDocs_=()=>[{...booking,status:'confirmed',depositRequired:true,depositAmount:1000,paymentStatus:'paid'},{}];
  c.handleBookingPost_({bookingId:'b2',idToken:'test'});
  assert.equal(pushes[0].messages.length,1,'confirmed message has no QR');
});
test('a changed deposit amount resends the payment message once',()=>{
  const {c,pushes}=runtime();
  c.fetchDocs_=()=>[{...booking,status:'pending_payment',depositRequired:true,depositAmount:1000},{}];
  c.handleBookingPost_({bookingId:'b3',idToken:'test'});
  c.fetchDocs_=()=>[{...booking,status:'pending_payment',depositRequired:true,depositAmount:1500},{}];
  c.handleBookingPost_({bookingId:'b3',idToken:'test'});
  c.handleBookingPost_({bookingId:'b3',idToken:'test'});
  assert.equal(pushes.length,2);
  assert.match(pushes[1].text,/NT\$1500/);
  assert.match(pushes[1].messages[1].originalContentUrl,/qr\/1500\.png$/);
});
test('overdue unpaid deposits are cancelled once, locks released and the customer told on LINE',()=>{
  const {c,pushes}=runtime(); const patches=[], deleted=[];
  const doc=(id,fields)=>({name:'projects/p/databases/(default)/documents/bookings/'+id,updateTime:'2026-12-09T00:00:00Z',fields});
  const enc=v=>typeof v==='number'?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(enc)}}:{stringValue:String(v)};
  const fields=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,enc(v)]));
  vm.runInContext(fs.readFileSync(path.join(root,'apps-script/IdentityLink.gs'),'utf8'),c);
  const base={...booking,status:'pending_payment',lockIds:['L1','L2']};
  c.identityAdminQueryDocs_=()=>[doc('late',fields({...base,depositDueAtMs:Date.now()-60000})),doc('early',fields({...base,depositDueAtMs:Date.now()+60000})),doc('none',fields(base))];
  c.identityAdminFetch_=(url,options)=>{patches.push({url,body:JSON.parse(options.payload)});return {getResponseCode:()=>200};};
  c.identityAdminGetDoc_=(_c,id)=>id==='L1'?{bookingId:'late'}:{bookingId:'someone-else'};
  c.identityAdminDeleteDoc_=(_c,id)=>deleted.push(id);
  assert.equal(c.testOverdueDeposits().cancelled,0); assert.equal(patches.length,0,'dry run changes nothing');
  assert.equal(c.cancelOverdueDeposits().cancelled,1);
  assert.equal(patches.length,1); assert.match(patches[0].url,/bookings\/late\?.*currentDocument\.updateTime=/);
  assert.equal(patches[0].body.fields.status.stringValue,'cancelled'); assert.equal(patches[0].body.fields.rejectionReasonCode.stringValue,'deposit_timeout');
  assert.deepEqual(deleted,['L1'],'only locks still owned by the booking are released');
  assert.equal(pushes.length,1); assert.equal(pushes[0].to,CUSTOMER); assert.match(pushes[0].text,/沒有收到定金/);
});
test('confirmed paid deposit message does not claim no deposit',()=>{
  const text=runtime().c.lineCustomerText_({...booking,status:'confirmed',depositRequired:true,paymentStatus:'paid',depositAmount:500},{});
  assert.match(text,/已收到你的定金/); assert.doesNotMatch(text,/不需要付定金/);
});
test('confirmed no-deposit message stays explicit',()=>{
  assert.match(runtime().c.lineCustomerText_({...booking,status:'confirmed',depositRequired:false},{}),/不需要付定金/);
});
test('repeated booking dispatch does not push the same recipient twice',()=>{
  const {c,pushes}=runtime(); c.fetchDocs_=()=>[{...booking},{}];
  c.handleBookingPost_({bookingId:'dup',idToken:'test'}); c.handleBookingPost_({bookingId:'dup',idToken:'test'});
  assert.equal(pushes.filter(p=>p.to===CUSTOMER).length,1); assert.equal(pushes.length,2);
});
test('failed push is retried only for the failed recipient',()=>{
  const {c,pushes}=runtime(); const real=c.UrlFetchApp.fetch; let fail=true;
  c.UrlFetchApp.fetch=(url,options)=>{const to=JSON.parse(options.payload).to;if(to===STORE&&fail){fail=false;return {getResponseCode:()=>500,getContentText:()=>'temporary'};}return real(url,options);};
  c.lineNotifyBooking_(booking,{},'partial:pending_confirmation'); c.lineNotifyBooking_(booking,{},'partial:pending_confirmation');
  assert.equal(pushes.filter(p=>p.to===CUSTOMER).length,1); assert.equal(pushes.filter(p=>p.to===STORE).length,1);
});
test('shop orders: new order to store and customer, shipped/completed to both with order info',()=>{
  const {c,pushes}=runtime(); const order={status:'pending',ownerUid:'line_'+CUSTOMER,customerName:'測試',orderNo:'TEST',items:[]};
  c.lineNotifyShopOrder_(order,{},'shop:o1:pending'); assert.deepEqual(pushes.map(p=>p.to).sort(),[STORE,CUSTOMER].sort());
  pushes.length=0; for(const status of ['shipped','completed']) c.lineNotifyShopOrder_({...order,status},{},`shop:o1:${status}`);
  assert.deepEqual(pushes.map(p=>p.to),[CUSTOMER,STORE,CUSTOMER,STORE]);
  assert.match(pushes[0].text,/訂單編號：TEST[\s\S]*總計/);
  assert.match(pushes[2].text,/https:\/\/77select\.win\//);
});
if(failures) process.exitCode=1;
