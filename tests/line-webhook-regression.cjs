const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.AUDIT_SOURCE_ROOT || path.resolve(__dirname, '..');
let failures = 0;
// 固定「現在」= 台北 2026-12-21 12:00，預約在隔天 16:00。
let NOW=Date.UTC(2026,11,21,4,0);
class FakeDate extends Date { constructor(...a){ super(...(a.length?a:[NOW])); } static now(){ return NOW; } }
function test(name, fn) { try { fn(); console.log('PASS', name); } catch (e) { failures++; console.error('FAIL', name, e.stack); } }
const STORE='U'+'a'.repeat(32), CUSTOMER='U'+'b'.repeat(32), STRANGER='U'+'d'.repeat(32);
const booking={id:'b1',status:'confirmed',ownerUid:'line_'+CUSTOMER,customerName:'小美',customerPhone:'0912',preferredDate:'2026-12-22',preferredTime:'16:00',durationMinutes:60,serviceName:'腋下'};
function runtime(){
  const props=new Map([['LINE_CHANNEL_ACCESS_TOKEN','t'],['LINE_STORE_USER_ID',STORE]]), cache=new Map(), docs=new Map([['bookings/b1',{...booking}]]), calls=[];
  let nextId=100;
  const c=vm.createContext({console:process.env.DEBUG?console:{log(){},info(){},warn(){},error(){}},Date:FakeDate,Math,JSON,Set,encodeURIComponent,decodeURIComponent,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    CacheService:{getScriptCache:()=>({get:k=>cache.has(k)?cache.get(k):null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
    Utilities:{formatDate:(d,_tz,f)=>{const t=new Date(d.getTime()+8*3600000),p=n=>String(n).padStart(2,'0');return f.replace('yyyy',t.getUTCFullYear()).replace('MM',p(t.getUTCMonth()+1)).replace('dd',p(t.getUTCDate())).replace('HH',p(t.getUTCHours())).replace('mm',p(t.getUTCMinutes())).replace(/^H$/,String(t.getUTCHours())).replace('M/d',`${t.getUTCMonth()+1}/${t.getUTCDate()}`);}},
    UrlFetchApp:{fetch:(url,o)=>{const body=o.payload?JSON.parse(o.payload):{};calls.push({url,body});const sent=(body.messages||[]).map(()=>({id:String(nextId++)}));return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({sentMessages:sent})};}},
  });
  for(const f of ['IdentityLink.gs','Code.gs','LineNotify.gs','LineReminder.gs','LineWebhook.gs','LineStoreActions.gs','DepositTimeout.gs']) vm.runInContext(fs.readFileSync(path.join(root,'apps-script',f),'utf8'),c);
  c.json_=x=>x; c.lineAdminUserIds_=()=>[];
  c.identityAdminGetDoc_=(col,id)=>docs.has(`${col}/${id}`)?{...docs.get(`${col}/${id}`)}:null;
  c.identityAdminPatchDoc_=(col,id,data)=>docs.set(`${col}/${id}`,{...(docs.get(`${col}/${id}`)||{}),...data});
  c.FIRESTORE_ADMIN_BASE='https://fs.test';
  c.identityAdminDeleteDoc_=(col,id)=>docs.delete(`${col}/${id}`);
  c.identityAdminFetch_=(url,o)=>{const id=decodeURIComponent(url.split('/bookings/')[1].split('?')[0]);const cur=docs.get('bookings/'+id);
    if(o.method==='get')return {getResponseCode:()=>cur?200:404,getContentText:()=>JSON.stringify({name:'projects/p/databases/(default)/documents/bookings/'+id,updateTime:'u1',createTime:'2026-12-20T02:00:00Z',fields:Object.fromEntries(Object.entries(cur).map(([k,v])=>[k,Array.isArray(v)?{arrayValue:{values:v.map(x=>({stringValue:x}))}}:typeof v==='number'?{integerValue:String(v)}:typeof v==='boolean'?{booleanValue:v}:{stringValue:String(v)}]))})};
    const f=JSON.parse(o.payload).fields,next={...cur};for(const[k,v]of Object.entries(f))next[k]=v.stringValue??(v.integerValue!=null?Number(v.integerValue):v.booleanValue??v.timestampValue);docs.set('bookings/'+id,next);return {getResponseCode:()=>200};};
  c.identityAdminQuery_=(col,field,value)=>col==='bookings'&&(value===booking.ownerUid||value===booking.preferredDate)?[{...docs.get('bookings/b1')}]:[];
  const pushes=()=>calls.filter(x=>x.url.endsWith('/push')).map(x=>x.body);
  const replies=()=>calls.filter(x=>x.url.endsWith('/reply')).map(x=>x.body);
  const hook=ev=>c.doPost({postData:{contents:JSON.stringify({destination:'x',events:[{webhookEventId:String(Math.random()),replyToken:'r',source:{type:'user',userId:ev.from},...ev}]})}});
  return {c,docs,calls,pushes,replies,hook};
}
test('day-before reminder: customer gets two buttons, staff get the booking',()=>{
  const r=runtime(); r.c.sendTomorrowLineReminders();
  const toCustomer=r.pushes().find(p=>p.to===CUSTOMER), toStore=r.pushes().find(p=>p.to===STORE);
  const footer=toCustomer.messages[0].contents.footer.contents.map(b=>b.action);
  assert.deepEqual(footer.map(a=>a.label),['確認會前往','無法前往']);
  assert.equal(footer[0].data,'a=reminder&r=yes&b=b1');
  assert.match(toStore.messages[0].text,/明天的預約[\s\S]*小美[\s\S]*長按/);
  assert.ok(r.docs.has('lineRelays/101'),'staff message is mapped to the customer');
});
test('customer taps 確認會前往: saved, replied, staff notified',()=>{
  const r=runtime(); r.hook({type:'postback',from:CUSTOMER,postback:{data:'a=reminder&r=yes&b=b1'}});
  assert.equal(r.docs.get('bookings/b1').reminderResponse,'confirmed');
  assert.match(r.replies()[0].messages[0].text,/明天見/);
  assert.match(r.pushes()[0].messages[0].text,/✅ 顧客確認會前往/); assert.equal(r.pushes()[0].to,STORE);
  r.hook({type:'postback',from:CUSTOMER,postback:{data:'a=reminder&r=yes&b=b1'}});
  assert.equal(r.pushes().length,1,'tapping again does not re-notify staff');
});
test('someone else cannot answer for the customer',()=>{
  const r=runtime(); r.hook({type:'postback',from:STRANGER,postback:{data:'a=reminder&r=no&b=b1'}});
  assert.equal(r.docs.get('bookings/b1').reminderResponse,undefined); assert.equal(r.pushes().length,0);
});
test('customer messages are no longer forwarded to staff',()=>{
  const r=runtime(); r.hook({type:'message',from:CUSTOMER,message:{type:'text',text:'可以晚10分鐘嗎'}});
  assert.equal(r.pushes().length,0); assert.equal(r.replies().length,0);
});
test('staff quote-reply on a reminder is relayed to that customer',()=>{
  const r=runtime(); r.c.sendTomorrowLineReminders();
  const relayId=[...r.docs.keys()].find(k=>k.startsWith('lineRelays/')).split('/')[1];
  r.hook({type:'message',from:STORE,message:{type:'text',text:'沒問題喔',quotedMessageId:relayId}});
  const last=r.pushes().at(-1); assert.equal(last.to,CUSTOMER); assert.equal(last.messages[0].text,'沒問題喔');
  assert.match(r.replies().at(-1).messages[0].text,/已傳給 小美/);
});
const pending={...booking,status:'pending_confirmation',lockIds:['L1'],customerLastPeriodDate:'2026-12-19',note:'[例假] 目前沒有例假'};
test('new booking: store gets a card with confirm / deposit / reject buttons',()=>{
  const r=runtime(); r.c.fetchDocs_=()=>[{...pending},{}];
  r.c.handleBookingPost_({bookingId:'b1',idToken:'x'});
  const card=r.pushes().find(p=>p.to===STORE).messages[0];
  assert.equal(card.type,'flex');
  const labels=card.contents.footer.contents.map(b=>b.action.label);
  assert.deepEqual(labels.slice(0,3),['確認預約（免定金）','確認＋收定金','婉拒']);
  const body=card.contents.body.contents[1].text;
  assert.match(body,/上次例假：2026\/12\/19（⚠/); assert.match(body,/\[例假\] 目前沒有例假/); assert.doesNotMatch(body,/匯款後五碼/);
});
function withPending(r){r.docs.set('bookings/b1',{...pending});r.docs.set('availabilityLocks/L1',{bookingId:'b1',state:'held'});}
test('store taps 確認預約: booking confirmed, lock confirmed, customer told',()=>{
  const r=runtime(); withPending(r);
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=nodeposit&b=b1'}});
  assert.equal(r.docs.get('bookings/b1').status,'confirmed'); assert.equal(r.docs.get('availabilityLocks/L1').state,'confirmed');
  assert.match(r.pushes().find(p=>p.to===CUSTOMER).messages[0].text,/預約已確認/);
  assert.match(r.replies()[0].messages[0].text,/已確認 ✓/);
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=deposit&b=b1'}});
  assert.match(r.replies()[1].messages[0].text,/已經處理過了，目前狀態：已確認/);
});
test('store taps 確認＋收定金 then 已收到定金',()=>{
  const r=runtime(); withPending(r);
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=deposit&b=b1'}});
  const b=r.docs.get('bookings/b1'); assert.equal(b.status,'pending_payment'); assert.equal(b.depositAmount,1000); assert.ok(b.depositDueAtMs>0);
  assert.match(r.pushes().find(p=>p.to===CUSTOMER).messages[0].text,/請完成定金付款/);
  assert.equal(r.replies()[0].messages[0].contents.footer.contents[0].action.label,'已收到定金');
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=paid&b=b1'}});
  assert.equal(r.docs.get('bookings/b1').status,'confirmed'); assert.equal(r.docs.get('bookings/b1').paymentStatus,'paid');
});
test('store taps 婉拒 → reason → cancelled, lock released, customer told',()=>{
  const r=runtime(); withPending(r);
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=reject&b=b1'}});
  assert.equal(r.replies()[0].messages[0].contents.footer.contents[0].action.data,'a=store&do=cancel&r=conflict&b=b1');
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=cancel&r=conflict&b=b1'}});
  assert.equal(r.docs.get('bookings/b1').status,'cancelled'); assert.equal(r.docs.has('availabilityLocks/L1'),false);
  assert.match(r.pushes().find(p=>p.to===CUSTOMER).messages[0].text,/該時段已有安排/);
});
test('only store recipients can use the store card',()=>{
  const r=runtime(); withPending(r);
  r.hook({type:'postback',from:CUSTOMER,postback:{data:'a=store&do=nodeposit&b=b1'}});
  assert.equal(r.docs.get('bookings/b1').status,'pending_confirmation');
});
test('booking confirmed too late for the day-before reminder gets a card 1 hour before',()=>{
  const r=runtime(); const realNow=NOW;
  NOW=Date.UTC(2026,11,22,7,5); // 台北 15:05，預約 16:00
  try {
    r.c.sendSoonLineReminders();
    const card=r.pushes().find(p=>p.to===CUSTOMER).messages[0];
    assert.match(card.contents.body.contents[1].text,/提醒你今天的預約/);
    r.c.sendSoonLineReminders(); assert.equal(r.pushes().length,1,'sent once');
  } finally { NOW=realNow; }
});
test('no 1-hour card when the day-before reminder was already sent',()=>{
  const r=runtime(); const realNow=NOW;
  r.c.sendTomorrowLineReminders(); const before=r.pushes().length;
  NOW=Date.UTC(2026,11,22,7,5);
  try { r.c.sendSoonLineReminders(); assert.equal(r.pushes().length,before); } finally { NOW=realNow; }
});
if(failures) process.exitCode=1;
