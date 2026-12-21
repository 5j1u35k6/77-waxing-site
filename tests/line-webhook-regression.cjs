const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.AUDIT_SOURCE_ROOT || path.resolve(__dirname, '..');
let failures = 0;
function test(name, fn) { try { fn(); console.log('PASS', name); } catch (e) { failures++; console.error('FAIL', name, e.stack); } }
const STORE='U'+'a'.repeat(32), CUSTOMER='U'+'b'.repeat(32), STRANGER='U'+'d'.repeat(32);
const booking={id:'b1',status:'confirmed',ownerUid:'line_'+CUSTOMER,customerName:'小美',customerPhone:'0912',preferredDate:'2026-12-22',preferredTime:'16:00',durationMinutes:60,serviceName:'腋下'};
function runtime(){
  const props=new Map([['LINE_CHANNEL_ACCESS_TOKEN','t'],['LINE_STORE_USER_ID',STORE]]), cache=new Map(), docs=new Map([['bookings/b1',{...booking}]]), calls=[];
  let nextId=100;
  const c=vm.createContext({console:{log(){},info(){},warn(){},error(){}},Date,Math,JSON,Set,encodeURIComponent,decodeURIComponent,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    CacheService:{getScriptCache:()=>({get:k=>cache.has(k)?cache.get(k):null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
    Utilities:{formatDate:()=> '2026-12-22'},
    UrlFetchApp:{fetch:(url,o)=>{const body=o.payload?JSON.parse(o.payload):{};calls.push({url,body});const sent=(body.messages||[]).map(()=>({id:String(nextId++)}));return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({sentMessages:sent})};}},
  });
  for(const f of ['Code.gs','LineNotify.gs','LineReminder.gs','LineWebhook.gs']) vm.runInContext(fs.readFileSync(path.join(root,'apps-script',f),'utf8'),c);
  c.json_=x=>x; c.lineAdminUserIds_=()=>[];
  c.identityAdminGetDoc_=(col,id)=>docs.has(`${col}/${id}`)?{...docs.get(`${col}/${id}`)}:null;
  c.identityAdminPatchDoc_=(col,id,data)=>docs.set(`${col}/${id}`,{...(docs.get(`${col}/${id}`)||{}),...data});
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
test('staff quote-reply is relayed to that customer; customer message reaches staff',()=>{
  const r=runtime(); r.hook({type:'message',from:CUSTOMER,message:{type:'text',text:'可以晚10分鐘嗎'}});
  const fwd=r.pushes()[0]; assert.equal(fwd.to,STORE); assert.match(fwd.messages[0].text,/顧客訊息｜小美[\s\S]*晚10分鐘/);
  const relayId=[...r.docs.keys()].find(k=>k.startsWith('lineRelays/')).split('/')[1];
  r.hook({type:'message',from:STORE,message:{type:'text',text:'沒問題喔',quotedMessageId:relayId}});
  const last=r.pushes().at(-1); assert.equal(last.to,CUSTOMER); assert.equal(last.messages[0].text,'沒問題喔');
  assert.match(r.replies().at(-1).messages[0].text,/已傳給 小美/);
  const before=r.pushes().length; r.hook({type:'message',from:STORE,message:{type:'text',text:'hi'}});
  assert.equal(r.pushes().length,before,'unquoted staff message is not sent anywhere');
});
if(failures) process.exitCode=1;
