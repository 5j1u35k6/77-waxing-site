// 手動新增預約與綁定連結：後端綁定規則（BookingClaim.gs）與後台新增／換連結的交易。不會碰到真的資料。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const TOKEN='a'.repeat(32),A='line_U'+'1'.repeat(32),B='line_U'+'2'.repeat(32);
const NOW=Date.UTC(2027,0,1,4);class FakeDate extends Date{constructor(...a){super(...(a.length?a:[NOW]));}static now(){return NOW;}}
const jwt=(uid,provider='custom')=>'h.'+Buffer.from(JSON.stringify({uid,firebase:{sign_in_provider:provider}})).toString('base64url')+'.s';
const base={source:'manual',ownerUid:null,claimToken:TOKEN,customerName:'王小明',customerPhone:'0912345678',customerGender:'male',customerBirthday:'',serviceName:'男士熱蠟｜全腿',preferredDate:'2027-01-05',preferredTime:'14:00',durationMinutes:60,status:'confirmed',depositRequired:false};
function backend(row={}){
  const booking={...base,...row},props=new Map([['LINE_CHANNEL_ACCESS_TOKEN','t']]),pushes=[];let version=1,beforeWrite=null;
  const c=vm.createContext({console:{log(){},info(){},warn(){},error(){}},Date:FakeDate,Math,JSON,Array,Object,encodeURIComponent,decodeURIComponent,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},ContentService:{MimeType:{JSON:1},createTextOutput:t=>({setMimeType:()=>JSON.parse(t)})},
    Utilities:{base64DecodeWebSafe:s=>{assert.equal(s.length%4,0);return Buffer.from(s,'base64url');},newBlob:b=>({getDataAsString:()=>b.toString('utf8')})},
    UrlFetchApp:{fetch:(url,o)=>{assert.match(url,/api\.line\.me/);pushes.push(JSON.parse(o.payload));return{getResponseCode:()=>200,getContentText:()=>'{}'};}}});
  for(const f of ['IdentityLink.gs','Code.gs','LineNotify.gs','LineStoreActions.gs','DepositTimeout.gs','BookingClaim.gs'])vm.runInContext(read('apps-script/'+f),c);
  c.firebaseLookupUser_=t=>{if(!t)throw Error('firebase_token_missing');return{uid:JSON.parse(Buffer.from(t.split('.')[1],'base64url')).uid};};
  c.identityAdminQueryDocs_=(col,field,value)=>{assert.deepEqual([col,field],['bookings','claimToken']);return booking.claimToken===value?[{name:'projects/p/databases/(default)/documents/bookings/b1',updateTime:'v'+version,fields:c.identityEncodeValue_({...booking}).mapValue.fields}]:[];};
  c.identityAdminFetch_=(url,o)=>{
    if(beforeWrite){const f=beforeWrite;beforeWrite=null;f();}
    const reply=(code,text='{}')=>({getResponseCode:()=>code,getContentText:()=>text});
    if(!url.endsWith('currentDocument.updateTime=v'+version))return reply(400,'{"error":{"status":"FAILED_PRECONDITION"}}');
    Object.assign(booking,c.identityDecodeMap_(JSON.parse(o.payload).fields));version++;return reply(200);};
  const post=(action,uid,{token=TOKEN,provider}={})=>c.doPost({postData:{contents:JSON.stringify({action,token,idToken:uid&&jwt(uid,provider)})}});
  return{booking,pushes,post,race:f=>{beforeWrite=()=>{f(booking);version++;};}};
}
// 登入前、匿名、後台帳號、錯的 token 都看不到內容
{const b=backend();
 assert.deepEqual(b.post('booking_claim_preview',''),{ok:false,service:'booking-claim-v1',code:'login_required'});
 for(const provider of ['anonymous','password'])for(const action of ['booking_claim_preview','booking_claim'])assert.equal(b.post(action,A,{provider}).code,'login_required');
 for(const token of ['','x','b'.repeat(32),null,{a:1}])assert.equal(b.post('booking_claim',A,{token}).code,'claim_invalid');
 assert.equal(b.booking.ownerUid,null);}
// 預覽遮住姓名、不給手機；綁定後通知一次；再按一次不重複；別人不能再用
{const b=backend(),p=b.post('booking_claim_preview',A);
 assert.deepEqual(p.booking,{date:'2027-01-05',time:'14:00–15:00',service:'男士熱蠟｜全腿',name:'王＊明'});assert.equal(p.claimed,false);assert.equal(b.booking.ownerUid,null);
 const r=b.post('booking_claim',A);assert.equal(r.claimed,true);assert.equal(r.booking.phone,'0912345678');assert.equal(b.booking.ownerUid,A);assert.ok(b.booking.claimedAt);
 assert.equal(b.pushes.length,1);assert.equal(b.pushes[0].to,A.slice(5));assert.match(b.pushes[0].messages[0].text,/預約已確認！這次不需要付定金/);
 assert.equal(b.post('booking_claim',A).ok,true);assert.equal(b.pushes.length,1);
 for(const action of ['booking_claim_preview','booking_claim'])assert.deepEqual(b.post(action,B),{ok:false,service:'booking-claim-v1',code:'claim_used'});assert.equal(b.booking.ownerUid,A);}
// 同時兩個人按：只有先寫入的人成功；店家剛好改資料則重讀後照常綁定；剛好換連結則失效
{const b=backend();b.race(row=>{row.ownerUid=B;});assert.equal(b.post('booking_claim',A).code,'claim_used');assert.equal(b.booking.ownerUid,B);assert.equal(b.pushes.length,0);}
{const b=backend();b.race(row=>{row.note='店家剛改';});assert.equal(b.post('booking_claim',A).ok,true);assert.equal(b.booking.note,'店家剛改');}
{const b=backend();b.race(row=>{row.claimToken='c'.repeat(32);});assert.equal(b.post('booking_claim',A).code,'claim_invalid');assert.equal(b.booking.ownerUid,null);}
assert.equal(backend({status:'cancelled'}).post('booking_claim',A).code,'claim_invalid');
{const b=backend({preferredDate:'2026-12-20'});assert.equal(b.post('booking_claim',A).ok,true);assert.equal(b.pushes.length,0,'過去的預約不送確認通知');}

// 後台：新增與換連結
const source=f=>read(f).replace(/^import\s[\s\S]*?;\r?\n/gm,'').replace(/\bexport /g,'');
function admin(initial={}){
  const rows=new Map(Object.entries(structuredClone(initial)));
  const c=vm.createContext({console,structuredClone,Intl,Date,crypto,location:{origin:'https://77studio.win',pathname:'/admin/'},document:{body:{},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},MutationObserver:class{observe(){}},queueMicrotask(){},
    doc:(_d,col,id)=>({id,path:col+'/'+id}),serverTimestamp:()=>1,normalizeRecordPhone:v=>{const d=String(v||'').replace(/\D/g,'');return d.startsWith('886')&&d.length===12?'0'+d.slice(3):d;},
    runTransaction:async(_d,fn)=>{const w=[];await fn({get:async r=>{assert.equal(w.length,0);const v=rows.get(r.path);return{exists:()=>v!=null,data:()=>structuredClone(v)};},set:(r,d)=>w.push([r,d]),update:(r,d)=>w.push([r,{...rows.get(r.path),...d}])});w.forEach(([r,d])=>rows.set(r.path,structuredClone(d)));}});
  vm.runInContext('(()=>{'+source('assets/deposit-rules.js')+source('assets/slot-overlap.js')+source('assets/admin-booking-editor.js').replace(/^const escapeHtml.*$/m,'const escapeHtml=String;')+';globalThis.ed={MAX_SLOTS,durationFor,ensureDb,loadDaySlots,lockIdFor,minutesText,modal,slotTimes,slotsFor,toSlot,validRange,isTime,lockOverlaps,nearbyLockTimes,DEPOSIT_AMOUNT,validDepositAmount}})();',Object.assign(c,{readBookingExtras:()=>({}),validTransferLast5:()=>true,getApps:()=>[]}));
  vm.runInContext('const {MAX_SLOTS,durationFor,ensureDb,loadDaySlots,lockIdFor,minutesText,modal,slotTimes,slotsFor,toSlot,validRange,isTime,lockOverlaps,nearbyLockTimes,DEPOSIT_AMOUNT,validDepositAmount}=ed;'+source('assets/admin-manual-booking.js'),c);
  return{c,rows};
}
(async()=>{
  const input={name:'王小明',phone:'+886 912-345-678',gender:'male',serviceName:'男士熱蠟｜全腿',date:'2027-01-05',time:'19:45',slots:2,durationMinutes:50,firstVisit:true};
  {const{c,rows}=admin();await c.createManualBooking({},'b1',TOKEN,input);
   const row=rows.get('bookings/b1');assert.deepEqual([row.source,row.ownerUid,row.claimToken,row.status,row.customerPhone,row.customerPhoneInternational,row.bufferMinutes,row.paymentStatus],['manual',null,TOKEN,'confirmed','0912345678','+886912345678',10,'not_requested']);
   assert.deepEqual([...row.lockTimes],['19:45','20:15']);assert.equal(rows.get('availabilityLocks/2027-01-05_2015').bookingId,'b1');
   await c.createManualBooking({},'b1',TOKEN,input);assert.equal(rows.size,3,'重送不會多一筆');
   // 和 19:45–20:45 重疊的 20:30 不能再約，20:45 可以
   await assert.rejects(c.createManualBooking({},'b2','c'.repeat(32),{...input,time:'20:30'},['19:45','20:15']),/SLOT_TAKEN/);assert.equal(rows.has('bookings/b2'),false);
   await c.createManualBooking({},'b2','c'.repeat(32),{...input,time:'20:45'},['19:45','20:15']);
   for(const [patch,code] of [[{name:''},'NAME_REQUIRED'],[{phone:'12'},'PHONE_INVALID'],[{gender:''},'GENDER_REQUIRED'],[{serviceName:''},'SERVICE_REQUIRED'],[{time:''},'TIME_INVALID'],[{time:'23:30',slots:3},'TIME_INVALID'],[{depositPaid:true,depositAmount:''},'DEPOSIT_INVALID']])await assert.rejects(c.createManualBooking({},'b3',TOKEN,{...input,...patch}),new RegExp(code));
   await c.createManualBooking({},'b4',TOKEN,{...input,time:'10:00',depositPaid:true,depositAmount:'1000'});assert.deepEqual([rows.get('bookings/b4').depositAmount,rows.get('bookings/b4').paymentStatus],[1000,'paid']);}
  {const{c,rows}=admin({'bookings/b1':{...base,ownerUid:A},'bookings/web':{ownerUid:A}});
   await assert.rejects(c.renewClaimLink({},'b1','d'.repeat(32),null),/OWNER_CHANGED/);await assert.rejects(c.renewClaimLink({},'web','d'.repeat(32),A),/NOT_FOUND/);
   await c.renewClaimLink({},'b1','d'.repeat(32),A);assert.deepEqual([rows.get('bookings/b1').ownerUid,rows.get('bookings/b1').claimToken],[null,'d'.repeat(32)]);
   const d=c.describeServices([{category:'女士熱蠟',name:'全腿',minutes:60},{category:'臉部',name:'鬆筋',minutes:30},{category:'女士熱蠟',name:'腋下',minutes:30},{category:'女士熱蠟',name:'軟膜',minutes:0,addon:true}]);
   assert.deepEqual({...d},{serviceName:'女士熱蠟｜全腿 + 腋下、臉部｜鬆筋',addonNote:'[加購項目] 軟膜',minutes:120});}
  console.log('PASS: manual booking creation, slot locking, one-time claim link, races and access rules');
})().catch(e=>{console.error(e);process.exitCode=1;});
