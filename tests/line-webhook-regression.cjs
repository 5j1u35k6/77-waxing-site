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
const r_commits=[];
function runtime(){
  const props=new Map([['LINE_CHANNEL_ACCESS_TOKEN','t'],['LINE_STORE_USER_ID',STORE]]), cache=new Map(), docs=new Map([['bookings/b1',{...booking}]]), calls=[], blocked=new Set();
  let nextId=100;
  const c=vm.createContext({console:process.env.DEBUG?console:{log(){},info(){},warn(){},error(){}},Date:FakeDate,Math,JSON,Set,encodeURIComponent,decodeURIComponent,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    CacheService:{getScriptCache:()=>({get:k=>cache.has(k)?cache.get(k):null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
    Utilities:{computeHmacSha256Signature:(v,k)=>[...require('node:crypto').createHmac('sha256',k).update(v).digest()].map(b=>b>127?b-256:b),getUuid:()=>Math.random().toString(36).slice(2),formatDate:(d,_tz,f)=>{const t=new Date(d.getTime()+8*3600000),p=n=>String(n).padStart(2,'0');return f.replace('yyyy',t.getUTCFullYear()).replace('MM',p(t.getUTCMonth()+1)).replace('dd',p(t.getUTCDate())).replace('HH',p(t.getUTCHours())).replace('mm',p(t.getUTCMinutes())).replace(/^H$/,String(t.getUTCHours())).replace('M/d',`${t.getUTCMonth()+1}/${t.getUTCDate()}`);}},
    UrlFetchApp:{fetch:(url,o)=>{if(url.includes('/bot/profile/'))return {getResponseCode:()=>blocked.has(url.split('/').pop())?404:200,getContentText:()=>'{}'};const body=o.payload?JSON.parse(o.payload):{};calls.push({url,body});const sent=(body.messages||[]).map(()=>({id:String(nextId++)}));return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({sentMessages:sent})};}},
  });
  for(const f of ['IdentityLink.gs','Code.gs','LineNotify.gs','LineReminder.gs','ServiceCare.gs','LineAftercare.gs','LineWebhook.gs','LineStoreActions.gs','ShopStoreActions.gs','DepositTimeout.gs']) vm.runInContext(fs.readFileSync(path.join(root,'apps-script',f),'utf8'),c);
  c.json_=x=>x; c.lineAdminUserIds_=()=>[];
  c.identityAdminGetDoc_=(col,id)=>docs.has(`${col}/${id}`)?{...docs.get(`${col}/${id}`)}:null;
  c.identityAdminPatchDoc_=(col,id,data)=>docs.set(`${col}/${id}`,{...(docs.get(`${col}/${id}`)||{}),...data});
  c.FIRESTORE_ADMIN_BASE='https://fs.test';
  c.identityAdminDeleteDoc_=(col,id)=>docs.delete(`${col}/${id}`);
  const versions=new Map(); const ver=k=>versions.get(k)||'v0'; const bump=k=>versions.set(k,'v'+(Number(ver(k).slice(1))+1));
  r_commits.length=0;
  c.identityAdminFetch_=(url,o)=>{
    const rel=url.slice(url.indexOf('/documents')+'/documents'.length);
    if(rel===':commit'){const writes=JSON.parse(o.payload).writes;
      for(const w of writes){const k=w.update.name.split('/documents/')[1];if(w.currentDocument?.updateTime&&w.currentDocument.updateTime!==ver(k))return {getResponseCode:()=>409,getContentText:()=>'FAILED_PRECONDITION'};}
      for(const w of writes){const k=w.update.name.split('/documents/')[1];docs.set(k,{...(docs.get(k)||{}),...c.identityDecodeMap_(w.update.fields)});bump(k);}
      r_commits.push(writes);return {getResponseCode:()=>200,getContentText:()=>'{}'};}
    const [path,query='']=rel.slice(1).split('?');const k=path.split('/').map(decodeURIComponent).join('/');const cur=docs.get(k);
    if(o.method==='get')return {getResponseCode:()=>cur?200:404,getContentText:()=>JSON.stringify({name:'projects/p/databases/(default)/documents/'+k,updateTime:ver(k),createTime:'2026-12-20T02:00:00Z',fields:c.identityEncodeValue_(cur).mapValue.fields})};
    const m=query.match(/currentDocument\.updateTime=([^&]+)/);if(m&&decodeURIComponent(m[1])!==ver(k))return {getResponseCode:()=>409,getContentText:()=>''};
    docs.set(k,{...cur,...c.identityDecodeMap_(JSON.parse(o.payload).fields)});bump(k);return {getResponseCode:()=>200};};
  c.identityAdminQuery_=(col,field,value)=>col==='bookings'&&(value===booking.ownerUid||value===booking.preferredDate)?[{...docs.get('bookings/b1')}]:[];
  const pushes=()=>calls.filter(x=>x.url.endsWith('/push')).map(x=>x.body);
  const replies=()=>calls.filter(x=>x.url.endsWith('/reply')).map(x=>x.body);
  const hook=ev=>c.doPost({postData:{contents:JSON.stringify({destination:'x',events:[{webhookEventId:String(Math.random()),replyToken:'r',source:{type:'user',userId:ev.from},...ev}]})}});
  return {c,docs,props,blocked,calls,pushes,replies,hook,commits:r_commits};
}
test('day-before reminder: customer gets two buttons, staff get the booking',()=>{
  const r=runtime(); r.c.sendTomorrowLineReminders();
  const toCustomer=r.pushes().find(p=>p.to===CUSTOMER), toStore=r.pushes().find(p=>p.to===STORE);
  const footer=toCustomer.messages[0].contents.footer.contents.map(b=>b.action);
  assert.deepEqual(footer.map(a=>a.label),['確認會前往','無法前往']);
  assert.equal(footer[0].data,'a=reminder&r=yes&b=b1');
  assert.match(toStore.messages[0].text,/明天的預約[\s\S]*小美[\s\S]*按下按鈕後會再通知你/);
  assert.doesNotMatch(JSON.stringify(r.pushes()),/長按|轉傳/);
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
test('text messages from anyone (customer or staff, quoted or not) get no reply and are not forwarded',()=>{
  const r=runtime(); r.c.sendTomorrowLineReminders(); const before=r.calls.length;
  for(const from of [CUSTOMER,STORE,STRANGER]) for(const quotedMessageId of [undefined,'101']) r.hook({type:'message',from,message:{type:'text',text:'可以晚10分鐘嗎',quotedMessageId}});
  assert.equal(r.calls.length,before);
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
// ---------- 沒加官方帳號好友（LINE 對沒加好友的人推播也回 200） ----------
const created=(r,row=pending)=>{r.docs.set('bookings/b1',{...row});r.docs.set('availabilityLocks/L1',{bookingId:'b1',state:'held'});r.c.fetchDocs_=()=>[{...r.docs.get('bookings/b1')},{}];return r.c.handleBookingPost_({bookingId:'b1',idToken:'x'});};
const toOf=(r,to)=>r.pushes().filter(p=>p.to===to);
test('non-friend books: store card warns, customer is not recorded as told, adding friend later delivers it once',()=>{
  const r=runtime(); r.blocked.add(CUSTOMER); created(r);
  assert.equal(toOf(r,CUSTOMER).length,0); assert.match(JSON.stringify(toOf(r,STORE)[0]),/顧客還沒加官方帳號好友/);
  assert.equal(r.props.get('sent:b1:created:recipient:line-customer'),undefined);
  r.blocked.clear(); r.c.getIdentityLink_=()=>null;
  r.hook({type:'follow',from:CUSTOMER}); r.hook({type:'follow',from:CUSTOMER});
  assert.equal(toOf(r,CUSTOMER).length,1); assert.match(toOf(r,CUSTOMER)[0].messages[0].text,/已收到你的預約需求/); assert.equal(toOf(r,STORE).length,1);
});
test('friend books: no warning, follow event sends nothing again',()=>{
  const r=runtime(); created(r); r.c.getIdentityLink_=()=>null; r.hook({type:'follow',from:CUSTOMER});
  assert.equal(toOf(r,CUSTOMER).length,1); assert.doesNotMatch(JSON.stringify(toOf(r,STORE)),/沒加官方帳號/);
});
test('follow skips past, cancelled and already-claimed bookings',()=>{
  for(const row of [{status:'cancelled',rejectionReasonCode:'conflict'},{preferredDate:'2026-12-20'},{status:'completed'}]){const r=runtime();r.docs.set('bookings/b1',{...booking,...row});r.c.getIdentityLink_=()=>null;r.hook({type:'follow',from:CUSTOMER});assert.equal(r.pushes().length,0);}
  const r=runtime();r.props.set('sent:b1:claimed:'+booking.ownerUid+':recipient:line-customer','1');r.c.getIdentityLink_=()=>null;r.hook({type:'follow',from:CUSTOMER});assert.equal(r.pushes().length,0);
});
test('deposit asked on the LINE card of a non-friend says so, and the deposit notice is delivered after adding friend',()=>{
  const r=runtime(); withPending(r); r.blocked.add(CUSTOMER);
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=deposit&b=b1'}});
  assert.match(JSON.stringify(r.replies()[0]),/顧客沒有收到定金通知[\s\S]*自行聯絡付款/); assert.equal(r.pushes().length,0);
  r.blocked.clear(); r.c.getIdentityLink_=()=>null; r.hook({type:'follow',from:CUSTOMER});
  assert.match(toOf(r,CUSTOMER)[0].messages[0].text,/請完成定金付款/);
});
test('an open admin tab already sending the same notice is not reported as unreached',()=>{
  const r=runtime(); withPending(r); r.props.set('sent:b1:pending_payment:recipient:line-customer','sending:'+NOW);
  r.hook({type:'postback',from:STORE,postback:{data:'a=store&do=deposit&b=b1'}});
  assert.match(JSON.stringify(r.replies()[0]),/已通知顧客付定金 ✓/);
});
test('status changed in the admin site for a non-friend: store is told once',()=>{
  const r=runtime(); r.blocked.add(CUSTOMER); created(r,booking); created(r,booking);
  assert.equal(toOf(r,CUSTOMER).length,0); assert.equal(toOf(r,STORE).length,1); assert.match(toOf(r,STORE)[0].messages[0].text,/沒有收到「預約已確認」通知/);
});
test('day-before reminder tells staff when the customer could not get it; LINE outage still pushes',()=>{
  const r=runtime(); r.blocked.add(CUSTOMER); r.c.sendTomorrowLineReminders();
  assert.equal(toOf(r,CUSTOMER).length,0); assert.match(toOf(r,STORE)[0].messages[0].text,/顧客沒有收到提醒/);
  const q=runtime(); q.c.lineFriendState_=()=>'unknown'; q.c.sendTomorrowLineReminders(); assert.equal(toOf(q,CUSTOMER).length,1);
});
test('friend check answers only for the signed-in member',()=>{
  const r=runtime(); r.blocked.add(CUSTOMER); r.c.firebaseLookupUser_=t=>{if(!t)throw Error('firebase_token_missing');return {uid:t};};
  const ask=(idToken,extra)=>r.c.doPost({postData:{contents:JSON.stringify({action:'line_friend_check',idToken,...extra})}});
  assert.equal(ask(booking.ownerUid).state,'not_friend'); assert.equal(ask('line_'+STORE,{uid:booking.ownerUid}).state,'ready');
  assert.equal(ask('visitor').state,'no_line'); assert.equal(ask('').ok,false); assert.equal(r.pushes().length,0);
});
// ---------- 後台補發定金通知 ----------
const owing={...booking,status:'pending_payment',depositRequired:true,depositAmount:1000,paymentStatus:'not_requested',depositDueAtMs:Date.UTC(2026,11,21,8)};
const resend=(r,row=owing,extra={})=>{if(row)r.docs.set('bookings/b1',{...row});r.docs.set('admins/boss',{});r.c.adminUid_=t=>{if(t!=='boss')throw Error('admin_required');return t;};return r.c.doPost({postData:{contents:JSON.stringify({action:'deposit_notice_resend',bookingId:'b1',idToken:'boss',...extra})}});};
test('admin resends the deposit notice although it was already sent; a double tap sends once; extending sends again',()=>{
  const r=runtime(); r.props.set('sent:b1:pending_payment','1'); r.props.set('sent:b1:pending_payment:recipient:line-customer','1');
  assert.equal(resend(r).code,'sent'); assert.equal(resend(r).code,'just_sent');
  assert.equal(r.pushes().length,1); assert.equal(r.pushes()[0].to,CUSTOMER); assert.match(r.pushes()[0].messages[0].text,/請完成定金付款[\s\S]*NT\$1000[\s\S]*12\/21 16:00/); assert.equal(r.pushes()[0].messages[1].type,'image');
  assert.equal(resend(r,{...owing,depositDueAtMs:Date.UTC(2026,11,21,12)},{extended:true}).code,'sent');
  assert.match(r.pushes()[1].messages[0].text,/期限已延長[\s\S]*12\/21 20:00/);
});
test('resend needs an admin and a reachable customer with an open, unexpired deposit',()=>{
  const code=(row,extra,prep)=>{const r=runtime();if(prep)prep(r);const out=resend(r,row,extra);assert.equal(r.pushes().length,0);assert.equal(out.ok,false);assert.ok(out.message);return out.code;};
  assert.equal(code(owing,{idToken:'x'}),'admin_required'); assert.equal(code(owing,{bookingId:'nope'}),'not_pending');
  for(const row of [{status:'confirmed'},{status:'cancelled'},{paymentStatus:'paid'}]) assert.equal(code({...owing,...row}),'not_pending');
  assert.equal(code({...owing,depositDueAtMs:NOW-1}),'overdue'); assert.equal(code({...owing,ownerUid:null}),'no_line');
  assert.equal(code(owing,{},r=>r.blocked.add(CUSTOMER)),'not_friend');
});
test('a resend LINE rejects can be retried at once; a resent notice is not repeated when the customer re-adds the account',()=>{
  const r=runtime(), real=r.c.lineNotice_; r.c.lineNotice_=()=>false; assert.equal(resend(r).code,'failed'); r.c.lineNotice_=real;
  assert.equal(resend(r).code,'sent'); r.c.getIdentityLink_=()=>null; r.hook({type:'follow',from:CUSTOMER}); assert.equal(r.pushes().length,1);
  const q=runtime(), check=q.c.lineFriendState_; q.c.lineFriendState_=()=>'unknown'; assert.equal(resend(q).code,'sent_unverified'); q.c.lineFriendState_=check;
  q.c.getIdentityLink_=()=>null; q.hook({type:'follow',from:CUSTOMER}); assert.equal(q.pushes().length,2,'not sure it arrived, so adding the account still delivers it');
});
// ---------- 顧客填匯款後五碼 ----------
const post=(r,body)=>r.c.doPost({postData:{contents:JSON.stringify(body)}});
const linkOf=r=>{const url=new URL(r.pushes().find(p=>p.to===CUSTOMER).messages.at(-1).contents.footer.contents[0].action.uri);return {url,bookingId:url.searchParams.get('b'),key:url.searchParams.get('k')};};
const report=(r,last5,link=linkOf(r))=>post(r,{action:'deposit_report',bookingId:link.bookingId,key:link.key,last5});
test('deposit notice ends with a button whose link saves the digits and tells the store once',()=>{
  const r=runtime(); resend(r); const link=linkOf(r);
  assert.deepEqual(r.pushes()[0].messages.map(m=>m.type),['text','image','flex']); assert.match(r.pushes()[0].messages[0].text,/我已匯款，填後五碼/); assert.doesNotMatch(r.pushes()[0].messages[0].text,/回覆帳號後五碼/);
  assert.equal(link.url.origin+link.url.pathname,'https://77studio.win/deposit/paid/'); assert.match(link.key,/^[0-9a-f]{32}$/);
  const view=post(r,{action:'deposit_report_preview',bookingId:'b1',key:link.key});
  assert.equal(view.state,'open'); assert.equal(view.booking.last5,''); assert.doesNotMatch(JSON.stringify(view),/小美|09\d{8}/);
  assert.equal(report(r,'54321').booking.last5,'54321'); report(r,'54321');
  const saved=r.docs.get('bookings/b1'); assert.equal(saved.transferLast5,'54321'); assert.equal(saved.transferReportedAtMs,NOW); assert.equal(saved.status,'pending_payment');
  assert.equal(toOf(r,STORE).length,1); const card=JSON.stringify(toOf(r,STORE)[0]); assert.match(card,/後五碼 54321/); assert.match(card,/a=store&do=paid&b=b1/);
  report(r,'11111'); assert.equal(toOf(r,STORE).length,2,'a corrected number is sent again');
  const before=NOW; NOW+=60000; report(r,'54321'); NOW=before; assert.match(JSON.stringify(toOf(r,STORE).at(-1)),/後五碼 54321/,'changing back is sent too'); assert.equal(toOf(r,STORE).length,3);
  resend(r,{...r.docs.get('bookings/b1'),depositDueAtMs:Date.UTC(2026,11,21,12)},{extended:true}); const again=toOf(r,CUSTOMER).at(-1).messages[0].text; assert.match(again,/期限已延長[\s\S]*12\/21 20:00/); assert.doesNotMatch(again,/自動取消/);
});
test('digits are refused for a wrong link, bad input, a finished booking or too many tries',()=>{
  const r=runtime(); resend(r); const link=linkOf(r);
  for(const bad of [{...link,key:'0'.repeat(32)},{...link,key:''},{...link,bookingId:'b2'},{...link,bookingId:'../admins/boss'}]) assert.equal(report(r,'12345',bad).code,'link_invalid');
  for(const bad of ['','1234','123456','12a45']) assert.equal(report(r,bad,link).code,'last5_invalid');
  for(const [row,state] of [[{status:'cancelled'},'cancelled'],[{status:'confirmed',paymentStatus:'paid'},'paid'],[{status:'completed'},'closed']]){r.docs.set('bookings/b1',{...owing,...row});assert.equal(report(r,'12345',link).state,state);}
  assert.equal(r.docs.get('bookings/b1').transferLast5,undefined); assert.equal(toOf(r,STORE).length,0);
  r.docs.set('bookings/b1',{...owing}); let last; for(let i=0;i<12;i++)last=report(r,'12345',link); assert.equal(last.code,'too_many');
});
test('a booking with reported digits is kept past the deadline; without them it is cancelled',()=>{
  const overdue={...owing,depositDueAtMs:NOW-1}; let r=runtime();
  const run=row=>{r=runtime();r.docs.set('bookings/b1',row);r.c.identityAdminQueryDocs_=()=>[JSON.parse(r.c.identityAdminFetch_('https://fs.test/documents/bookings/b1',{method:'get'}).getContentText())];return r.c.cancelOverdueDeposits().cancelled;};
  assert.equal(run({...overdue,transferLast5:'12345'}),1,'digits typed by the store do not stop it'); assert.equal(run({...overdue,transferLast5:'12345',transferReportedAtMs:NOW-60000}),0);
  assert.equal(r.docs.get('bookings/b1').status,'pending_payment');
});
// ---------- 熱蠟施作後的關心與去角質提醒 ----------
const waxed={...booking,status:'completed',serviceName:'女性熱蠟｜腋下'};
// 從施作當天起連續跑 8 天（每天跑兩次），回傳每天送出的推播。
function aftercareWeek(rows,offsets=[0,1,2,3,4,5,6,7]){
  const realNow=NOW, [y,m,d]=rows[0].preferredDate.split('-').map(Number), out=[];
  const r=runtime(); r.c.identityAdminQuery_=(_col,_field,value)=>rows.filter(b=>b.preferredDate===value);
  try { for(const day of offsets){ NOW=Date.UTC(y,m-1,d+day,3,30); const before=r.pushes().length; r.c.sendLineAftercare(); r.c.sendLineAftercare(); for(const p of r.pushes().slice(before)) out.push({day,to:p.to,title:p.messages[0].altText,text:p.messages[0].contents.body.contents[1].text,footer:p.messages[0].contents.footer}); } }
  finally { NOW=realNow; }
  return out;
}
test('waxing aftercare: next day asks about skin with the Wed/Sun date, then a card on that day',()=>{
  // 2026-12-26 是週六；跨年也要算對。
  for(const [date,label,day] of [['2026-12-26','週三（12/30）',4],['2026-12-27','週三（12/30）',3],['2026-12-28','週三（12/30）',2],
    ['2026-12-29','週日（1/3）',5],['2026-12-30','週日（1/3）',4],['2026-12-31','週日（1/3）',3],['2027-01-01','週日（1/3）',2]]){
    const sent=aftercareWeek([{...waxed,preferredDate:date},{...waxed,id:'b2',preferredDate:date,serviceName:'女性熱蠟｜全腿'}]);
    assert.deepEqual(sent.map(p=>[p.day,p.to]),[[1,CUSTOMER],[day,CUSTOMER]],date);
    assert.ok(sent[0].text.includes(`${label}可以開始去角質`),date+sent[0].text);
    assert.ok(sent[1].text.includes(`今天是${label}`),date);
    assert.deepEqual(sent[0].footer.contents.map(b=>b.action.data),['a=aftercare&r=ok&b=b1','a=aftercare&r=issue&b=b1']);
  }
});
test('no aftercare cards unless the booking is completed waxing; skin trouble stops the exfoliation card',()=>{
  for(const change of [{status:'confirmed'},{status:'no_show'},{status:'cancelled'},{serviceName:'臉部保養｜原液穩膚保養'},{ownerUid:'anon'}])
    assert.equal(aftercareWeek([{...waxed,...change}]).length,0,JSON.stringify(change));
  assert.equal(aftercareWeek([{...waxed,serviceName:'臉部保養｜原液穩膚保養',note:'[加購項目] 臉部熱蠟'}]).length,2,'waxing add-on counts');
  assert.deepEqual(aftercareWeek([waxed,{...waxed,id:'b2',aftercareResponse:'issue'}]).map(p=>p.day),[1]);
});
test('4 weeks later: re-wax / face care reminder, unless already booked again',()=>{
  const at28=(rows,later=[])=>{const r=runtime(),realNow=NOW;
    r.c.identityAdminQuery_=(_c,field,value)=>[...rows,...later].filter(b=>b[field]===value);
    NOW=Date.UTC(2027,0,19,3,30); // 12/22 + 28 天
    try { r.c.sendLineAftercare(); r.c.sendLineAftercare(); } finally { NOW=realNow; }
    return r.pushes().map(p=>p.messages[0]);};
  const face={...waxed,id:'f1',serviceName:'肌膚管理｜原液穩膚保養'}, text=m=>m.contents.body.contents[1].text;
  let sent=at28([waxed]); assert.equal(sent.length,1); assert.match(text(sent[0]),/4–6 週就可以回除，建議安排在 1\/19–2\/2 之間/);
  assert.match(sent[0].contents.footer.contents[0].action.uri,/\/booking\/$/);
  sent=at28([face]); assert.equal(sent.length,1); assert.equal(sent[0].altText,'該回來保養了'); assert.doesNotMatch(text(sent[0]),/回除/);
  for(const rows of [[waxed,face],[{...waxed,serviceName:'女士熱蠟｜全腿 + 腋下｜小腹線、肌膚管理｜原液穩膚保養'}]]){
    sent=at28(rows); assert.equal(sent.length,1); assert.equal(sent[0].altText,'可以回除和保養了'); }
  const later={...waxed,id:'n',status:'confirmed',preferredDate:'2027-01-25'};
  assert.equal(at28([waxed],[later]).length,0); assert.equal(at28([waxed],[{...later,status:'cancelled'}]).length,1);
  assert.equal(at28([waxed,face],[later])[0].altText,'該回來保養了');
  for(const serviceName of ['臉部鬆筋｜全方位臉部鬆筋','肌膚管理｜全方位臉部撥筋','肌膚管理｜果酸美背','身體放鬆｜基礎胸部放鬆']) assert.equal(at28([{...waxed,serviceName}]).length,0,serviceName);
});
test('customer answers the skin question: saved, replied, staff told only about trouble',()=>{
  const r=runtime(); r.docs.set('bookings/b1',{...waxed});
  const tap=(answer,from=CUSTOMER)=>r.hook({type:'postback',from,postback:{data:`a=aftercare&r=${answer}&b=b1`}});
  tap('issue',STRANGER); assert.equal(r.docs.get('bookings/b1').aftercareResponse,undefined);
  tap('ok'); assert.equal(r.docs.get('bookings/b1').aftercareResponse,'ok'); assert.equal(r.pushes().length,0);
  assert.match(r.replies().at(-1).messages[0].text,/週日（12\/27）可以開始去角質/);
  tap('issue'); tap('issue');
  assert.equal(r.docs.get('bookings/b1').aftercareResponse,'issue');
  assert.deepEqual(r.pushes().map(p=>p.to),[STORE],'staff told once');
  assert.match(r.pushes()[0].messages[0].text,/皮膚不舒服[\s\S]*小美/); assert.doesNotMatch(r.pushes()[0].messages[0].text,/長按|轉傳/);
});
// ---------- 77select 訂單卡片 ----------
const order={status:'pending',ownerUid:'line_'+CUSTOMER,customerName:'阿芳',phone:'0988',orderNo:'S001',deliveryMethod:'pickup',shippingFee:0,subtotal:1000,total:1000,
  items:[{productId:'p1',variantId:'v1',name:'精華',quantity:2,unitPrice:500,region:'TW'},{productId:'bundle',variantId:'default',name:'組合',quantity:1,unitPrice:0,region:'TW',isGift:true,promotionId:'x'}]};
function shopRuntime(o){const r=runtime();
  r.docs.set('shopOrders/o1',JSON.parse(JSON.stringify(o||{...order,items:[order.items[0]]})));
  r.docs.set('shopProducts/p1',{name:'精華',active:true,price:500,stock:5,variants:[{id:'v1',name:'30ml',priceTWD:500,stock:5}]});
  r.docs.set('shopSettings/public',{});
  return r;}
const shopTap=(r,data,from=STORE)=>r.hook({type:'postback',from,postback:{data}});
test('new 77select order: store gets a card with 接單 / 取消訂單',()=>{
  const r=shopRuntime(); r.c.fetchDocs_=()=>[{...order,items:[order.items[0]]},{}];
  r.c.handleShopOrderPost_({orderId:'o1',idToken:'x'});
  const card=r.pushes().find(p=>p.to===STORE).messages[0];
  assert.equal(card.type,'flex');
  assert.deepEqual(card.contents.footer.contents.map(b=>b.action.label),['接單','取消訂單']);
  assert.equal(card.contents.footer.contents[0].action.data,'a=shop&do=confirm&o=o1');
});
test('store taps 接單: stock deducted like the shop admin, customer told, next-step card',()=>{
  const r=shopRuntime(); shopTap(r,'a=shop&do=confirm&o=o1');
  const o=r.docs.get('shopOrders/o1'); assert.equal(o.status,'confirmed'); assert.equal(o.inventoryCommitted,true); assert.equal(o.total,1000);
  const p=r.docs.get('shopProducts/p1'); assert.equal(p.variants[0].stock,3); assert.equal(p.stock,3);
  assert.match(r.pushes().find(x=>x.to===CUSTOMER).messages[0].text,/已接單/);
  const reply=r.replies()[0].messages; assert.match(reply[0].text,/已接單 ✓/);
  assert.equal(reply[1].contents.footer.contents[0].action.label,'處理中');
  assert.ok([...r.docs.keys()].some(k=>k.startsWith('shopAuditLogs/line_')),'audit log written');
});
test('接單 refuses when stock is short and changes nothing',()=>{
  const r=shopRuntime(); r.docs.get('shopProducts/p1').variants[0].stock=1;
  shopTap(r,'a=shop&do=confirm&o=o1');
  assert.equal(r.docs.get('shopOrders/o1').status,'pending'); assert.match(r.replies()[0].messages[0].text,/庫存不足，目前 1 件/);
});
test('bundle confirm deducts component stock',()=>{
  const r=shopRuntime({...order,items:[{productId:'b1',variantId:'default',name:'組合',quantity:2,unitPrice:900,region:'TW'}],subtotal:1800,total:1800});
  r.docs.set('shopProducts/b1',{name:'組合',active:true,price:900,stock:0,store:{bundle:true,components:{default:[{productId:'p1',variantId:'v1',qty:2}]}}});
  shopTap(r,'a=shop&do=confirm&o=o1');
  assert.equal(r.docs.get('shopProducts/p1').variants[0].stock,1);
  assert.equal(r.docs.get('shopOrders/o1').items[0].components[0].qty,2);
});
test('pickup order walks 處理中 → 待取貨 → 完成',()=>{
  const r=shopRuntime(); shopTap(r,'a=shop&do=confirm&o=o1');
  shopTap(r,'a=shop&do=packing&o=o1'); assert.equal(r.docs.get('shopOrders/o1').status,'packing');
  assert.equal(r.replies().at(-1).messages[1].contents.footer.contents[0].action.label,'已準備完成・待取貨');
  shopTap(r,'a=shop&do=ready&o=o1'); assert.equal(r.docs.get('shopOrders/o1').status,'ready');
  shopTap(r,'a=shop&do=complete&o=o1'); assert.equal(r.docs.get('shopOrders/o1').status,'completed');
  shopTap(r,'a=shop&do=complete&o=o1'); assert.match(r.replies().at(-1).messages[0].text,/已經處理過了/);
});
test('取消訂單 after 接單 puts stock back and saves the reason',()=>{
  const r=shopRuntime(); shopTap(r,'a=shop&do=confirm&o=o1');
  shopTap(r,'a=shop&do=reject&o=o1'); assert.equal(r.replies().at(-1).messages[0].contents.footer.contents[0].action.data,'a=shop&do=cancel&o=o1&r=stock');
  shopTap(r,'a=shop&do=cancel&o=o1&r=customer');
  const o=r.docs.get('shopOrders/o1'); assert.equal(o.status,'cancelled'); assert.equal(o.cancellationReason,'顧客要求取消'); assert.equal(o.inventoryCommitted,false);
  assert.equal(r.docs.get('shopProducts/p1').variants[0].stock,5);
  assert.match(r.pushes().filter(x=>x.to===CUSTOMER).at(-1).messages[0].text,/顧客要求取消/);
});
test('only store recipients can use the order card',()=>{
  const r=shopRuntime(); shopTap(r,'a=shop&do=confirm&o=o1',CUSTOMER);
  assert.equal(r.docs.get('shopOrders/o1').status,'pending');
});
test('接單 re-checks promotions like the shop admin',()=>{
  const summary={adjustments:[{id:'promo-1',type:'any_qty_bundle',setCount:1,amount:100,regularTotal:1000}],gifts:[],subtotalBeforePromotions:1000,discountTotal:100};
  const promoOrder={...order,subtotal:900,total:900,items:[{...order.items[0],promotionSummary:summary}]};
  const promo={id:'promo-1',active:true,promotionType:'any_qty_bundle',groups:[{minQty:2,items:[{productId:'p1',variantId:'v1'}]}],discount:{bundlePriceTWD:900}};
  let r=shopRuntime(promoOrder); r.docs.set('shopSettings/public',{promotions:[promo]});
  shopTap(r,'a=shop&do=confirm&o=o1');
  assert.equal(r.docs.get('shopOrders/o1').status,'confirmed'); assert.equal(r.docs.get('shopOrders/o1').total,900);
  r=shopRuntime(promoOrder); r.docs.set('shopSettings/public',{promotions:[{...promo,discount:{bundlePriceTWD:800}}]});
  shopTap(r,'a=shop&do=confirm&o=o1');
  assert.equal(r.docs.get('shopOrders/o1').status,'pending'); assert.match(r.replies()[0].messages[0].text,/促銷內容已變更/);
});
test('storeInfo is labelled by delivery method in store card and customer texts',()=>{
  const r=runtime();
  const pickup={...order,id:'o1',storeInfo:'2026/12/24（四）14:00'};
  assert.match(r.c.lineShopDetailText_(pickup),/取貨時間：2026\/12\/24（四）14:00/);
  assert.doesNotMatch(r.c.lineShopDetailText_(pickup),/門市/);
  assert.match(r.c.lineShopCustomerText_(pickup,{}),/取貨時間：2026\/12\/24/);
  assert.match(r.c.lineShopCustomerText_({...pickup,status:'ready'},{}),/取貨時間：2026\/12\/24/);
  assert.match(r.c.lineShopDetailText_({...order,deliveryMethod:'home',storeInfo:'台北市'}),/地址：台北市/);
  assert.match(r.c.lineShopDetailText_({...order,deliveryMethod:'7-11',storeInfo:'基隆門市'}),/門市：基隆門市/);
  assert.doesNotMatch(r.c.lineShopDetailText_({...order,storeInfo:''}),/取貨時間/);
});
test('every order status sends the order info to the customer and all admins',()=>{
  const ADMIN2='U'+'e'.repeat(32);
  for(const status of ['pending','confirmed','packing','ready','shipped','completed','cancelled']){
    const r=runtime(); r.c.lineAdminUserIds_=()=>[STORE,ADMIN2];
    const o={...order,id:'o1',status,shippingFee:60,total:1060,deliveryMethod:'home',storeInfo:'台北市',trackingNumber:'T99',cancellationReason:'缺貨'};
    r.c.fetchDocs_=()=>[{...o},{}];
    r.c.handleShopOrderPost_({orderId:'o1',idToken:'x'}); r.c.handleShopOrderPost_({orderId:'o1',idToken:'x'});
    assert.deepEqual(r.pushes().map(p=>p.to),[CUSTOMER,STORE,ADMIN2],status);
    const texts=[r.pushes()[0].messages[0].text,r.pushes()[1].messages[0].contents.body.contents[1].text];
    for(const t of texts){assert.match(t,/S001[\s\S]*精華[\s\S]*運費：NT\$60[\s\S]*總計：NT\$1,060[\s\S]*宅配[\s\S]*台北市[\s\S]*T99/,status);if(status==='cancelled')assert.match(t,/缺貨/);}
  }
});
test('the admin who tapped gets only the reply card, the other admin gets the notice',()=>{
  const ADMIN2='U'+'e'.repeat(32); const r=shopRuntime(); r.c.lineAdminUserIds_=()=>[STORE,ADMIN2];
  shopTap(r,'a=shop&do=confirm&o=o1');
  assert.deepEqual(r.pushes().map(p=>p.to),[CUSTOMER,ADMIN2]);
  assert.match(r.replies()[0].messages[0].text,/已用 LINE 通知顧客/);
});
test('customer without LINE: admins are told, and never told the customer was notified',()=>{
  const ADMIN2='U'+'e'.repeat(32); const r=shopRuntime({...order,ownerUid:'anon',items:[order.items[0]]}); r.c.lineAdminUserIds_=()=>[STORE,ADMIN2];
  shopTap(r,'a=shop&do=confirm&o=o1');
  assert.deepEqual(r.pushes().map(p=>p.to),[ADMIN2]);
  assert.match(JSON.stringify(r.pushes()[0]),/顧客沒有收到 LINE 通知/); assert.match(r.replies()[0].messages[0].text,/顧客沒有收到 LINE 通知/);
});
test('77select LINE messages never link to the shop admin, and finished orders have no empty footer',()=>{
  const r=runtime();
  for(const status of ['pending','confirmed','packing','ready','shipped','completed','cancelled']){
    const o={...order,id:'o1',status}; const card=r.c.lineShopOrderCard_(o,'t');
    assert.doesNotMatch(JSON.stringify([card,r.c.lineShopCustomerText_(o,{}),r.c.lineShopReasonCard_(o)]),/admin\.html|開啟/,status);
    assert.equal('footer' in card.contents,!['completed','cancelled'].includes(status),status);
  }
});
test('77waxing LINE messages never link to the admin, and the customer never gets the store card',()=>{
  for(const status of ['pending_confirmation','pending_payment','confirmed','cancelled']){
    const r=runtime(); const b={...booking,status,rejectionReasonCode:status==='cancelled'?'conflict':''};
    r.c.lineNotifyBooking_(b,{},`k:${status}`);
    const customer=r.pushes().filter(p=>p.to===CUSTOMER); assert.equal(customer.length,1,status);
    assert.equal(customer[0].messages[0].type,'text',status);
    assert.doesNotMatch(JSON.stringify([r.pushes(),r.c.lineStoreBookingCard_(b),r.c.lineStoreReasonCard_(b),r.c.linePaymentCard_(b)]),/77studio\.win\/admin|開啟後台/,status);
  }
});
test('one failed recipient does not stop the others and is resent on retry',()=>{
  const ADMIN2='U'+'e'.repeat(32);
  for(const victim of [CUSTOMER,STORE]) for(const mode of ['throw','500']){
    const r=runtime(); r.c.lineAdminUserIds_=()=>[STORE,ADMIN2]; r.c.fetchDocs_=()=>[{...order,id:'o1',status:'packing'},{}];
    const real=r.c.UrlFetchApp.fetch; let fail=true;
    r.c.UrlFetchApp.fetch=(url,o)=>{if(fail&&JSON.parse(o.payload).to===victim){fail=false;if(mode==='throw')throw new Error('timeout');return {getResponseCode:()=>500,getContentText:()=>''};}return real(url,o);};
    r.c.handleShopOrderPost_({orderId:'o1',idToken:'x'}); assert.equal(r.pushes().length,2);
    if(victim===CUSTOMER)assert.match(JSON.stringify(r.pushes()[0]),/顧客沒有收到 LINE 通知/);
    r.c.handleShopOrderPost_({orderId:'o1',idToken:'x'}); r.c.handleShopOrderPost_({orderId:'o1',idToken:'x'});
    assert.deepEqual(r.pushes().map(p=>p.to).sort(),[CUSTOMER,STORE,ADMIN2].sort(),victim+mode);
  }
});
if(failures) process.exitCode=1;
