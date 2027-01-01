// 後台手動新增預約 → 產生連結 → 顧客在 /claim/ 登入並綁定。登入、資料庫與後端都是本機模擬，不會碰到真的資料。
// SHOTS=資料夾 時另外存畫面截圖。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
  const route=decodeURIComponent(new URL(req.url,'http://test').pathname);
  const file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const appStub='const app={name:"[DEFAULT]"};export const initializeApp=()=>app;export const getApp=()=>app;export const getApps=()=>[app];';
const authStub='const auth={currentUser:{uid:"admin",isAnonymous:false,getIdToken:async()=>"t"},authStateReady:async()=>{}};export const getAuth=()=>auth;export const browserLocalPersistence={};export const setPersistence=async()=>{};export const signOut=async()=>{};export const signInWithCustomToken=async()=>{};export const signInWithEmailAndPassword=async()=>{};export const signInAnonymously=async()=>{};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(auth.currentUser),0);return()=>{}};';
const storeStub=`const rows=window.mockRows;const listeners=new Set();const emit=()=>listeners.forEach(fn=>fn());
const snap=(ref)=>({id:ref.id,ref,exists:()=>rows[ref.path]!==undefined,data:()=>structuredClone(rows[ref.path])});
const list=(q)=>{const docs=Object.keys(rows).filter(k=>k.split('/')[0]===q.collection).map(k=>snap({id:k.split('/')[1],path:k})).filter(d=>(q.filters||[]).every(f=>d.data()[f.field]===f.value));return{docs,forEach:f=>docs.forEach(f),empty:!docs.length};};
export const getFirestore=()=>({});export const collection=(_d,name)=>({collection:name});export const doc=(_d,c,id)=>({id,path:c+'/'+id});
export const where=(field,_op,value)=>({field,value});export const orderBy=()=>({});export const limit=()=>({});export const query=(c,...f)=>({...c,filters:f.filter(x=>x.field)});
export const getDoc=async r=>snap(r);export const getDocFromServer=getDoc;export const getDocs=async q=>list(q);export const getDocsFromServer=getDocs;
export const onSnapshot=(t,cb)=>{const fn=()=>cb(t.path?snap(t):list(t));listeners.add(fn);setTimeout(fn,0);return()=>listeners.delete(fn)};
export const serverTimestamp=()=>1;export const deleteField=()=>null;export const setDoc=async(r,d)=>{rows[r.path]={...rows[r.path],...d};emit()};export const updateDoc=setDoc;export const deleteDoc=async r=>{delete rows[r.path];emit()};export const addDoc=async()=>{};
export const writeBatch=()=>({delete(){},set(){},update(){},commit:async()=>{}});
export const runTransaction=async(_d,fn)=>{const w=[];await fn({get:getDoc,set:(r,d)=>w.push(()=>rows[r.path]=d),update:(r,d)=>w.push(()=>rows[r.path]={...rows[r.path],...d}),delete:r=>w.push(()=>delete rows[r.path])});w.forEach(f=>f());emit()};`;
const authMock=`
export const browserLocalPersistence={},inMemoryPersistence={};export const setPersistence=async()=>{};export const getRedirectResult=async()=>null;export const getIdTokenResult=async()=>({claims:{lineUserId:'U1'}});
export class OAuthProvider{addScope(){}} export const signInWithRedirect=async()=>{};export const updateProfile=async()=>{};export const signInAnonymously=async()=>({user:auth.currentUser});
export const signInWithCustomToken=async()=>{throw Error('unexpected')};
const listeners=[],make=uid=>uid?{uid,isAnonymous:false,displayName:'🌸小花花',providerData:[],getIdToken:async()=>'fixture'}:null;
const auth=window.__auth={currentUser:make(localStorage.uid),authStateReady:async()=>{}};
export const getAuth=()=>auth;export const initializeAuth=()=>auth;
export const onAuthStateChanged=(_a,cb)=>{const f=typeof cb==='function'?cb:cb.next;listeners.push(f);setTimeout(()=>f(auth.currentUser),0);return()=>{};};
window.changeMember=async uid=>{auth.currentUser=make(uid);localStorage.uid=uid||'';for(const f of listeners)await f(auth.currentUser);};
export const signOut=async()=>window.changeMember('');`;
const storeMock=`
const read=()=>JSON.parse(localStorage.profiles||'{}');
export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const collection=(_d,...p)=>({path:p.join('/')});export const doc=(_d,...p)=>({path:p.join('/')});export const query=c=>c;export const where=()=>0;export const orderBy=()=>0;export const limit=()=>0;export const documentId=()=>0;
export const serverTimestamp=()=>'SERVER_TIME';export class Timestamp{} export const writeBatch=()=>({});export const runTransaction=async()=>{throw Error('unexpected')};export const addDoc=async()=>{throw Error('unexpected')};export const updateDoc=async()=>{throw Error('unexpected')};export const deleteDoc=async()=>{throw Error('unexpected')};
const snap=(p)=>{const v=read()[p];return{id:p.split('/').pop(),exists:()=>Boolean(v),data:()=>v};};
export const getDoc=async r=>{if(window.failRead||localStorage.failRead)throw Error('offline');return snap(r.path);};export const getDocs=async()=>({docs:[],empty:true,size:0,forEach(){}});export const getDocFromServer=getDoc,getDocsFromServer=getDocs;
export const setDoc=async(r,d)=>{if(window.failWrite)throw Error('offline');const all=read();all[r.path]={...all[r.path],...d};localStorage.profiles=JSON.stringify(all);};
export const onSnapshot=(r,...a)=>{const cb=a.find(x=>typeof x==='function');setTimeout(()=>cb(r.path.includes('/')?snap(r.path):{docs:[],empty:true,size:0,forEach(){},docChanges:()=>[]}),0);return()=>{};};`;

const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
const rows={'admins/admin':{loginName:'admin'},'settings/general':{},'memberProfiles/line_m':{uid:'line_m',fullName:'王小明',lineName:'小明🌿'},
  'availabilityLocks/2099-01-05_1500':{bookingId:'x',date:'2099-01-05',time:'15:00',state:'confirmed'},
  'services/catalog-main':{categories:[{key:'women',slug:'women',name:'女士熱蠟',enabled:true,notes:[],groups:[{id:'g',title:'主部位',kind:'main',items:[{id:'a',name:'全腿',durationMinutes:60,priceLabel:'$1'},{id:'b',name:'腋下',durationMinutes:20,priceLabel:'$1'}]},{id:'h',title:'加購',kind:'addon',items:[{id:'c',name:'軟膜',durationMinutes:0,priceLabel:'$299'}]}]}]}};
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true});
  const open=async(viewport,mobile,{app,auth,store})=>{
    const context=await browser.newContext({viewport,hasTouch:mobile,deviceScaleFactor:process.env.SHOTS?2:1,permissions:['clipboard-read','clipboard-write']}),errors=[];
    const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
    await context.route(u=>u.protocol==='https:',route=>{const url=route.request().url(),js=body=>route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(url.includes('firebase-app'))return js(app);if(url.includes('firebase-auth'))return js(auth);if(url.includes('firebase-firestore'))return js(store);
      if(process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url))return route.continue();return route.abort();});
    return{context,page,errors,shot:async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')});}};
  };
  const fits=page=>page.evaluate(()=>{const c=document.querySelector('.manual-booking');return c.scrollWidth<=c.clientWidth+1;});
  try{
    let link='';
    for(const [label,viewport,mobile] of [['手機',{width:390,height:844},true],['桌機',{width:1280,height:900},false]]){
      const {context,page,errors,shot}=await open(viewport,mobile,{app:appStub,auth:authStub,store:storeStub});
      await context.addInitScript(data=>{window.mockRows=data;},rows);
      await page.goto(origin+'/admin/');await page.locator('.sidebar').waitFor();await page.waitForTimeout(600);
      if(mobile)await page.locator('[data-admin-menu-toggle]').click();
      await page.locator('.sidebar a',{hasText:'預約管理'}).click();await page.waitForTimeout(400);
      await page.locator('[data-manual-booking]').click();
      const form=page.locator('[data-manual-form]'),f=n=>form.locator(`[name="${n}"]`),save=page.locator('[data-manual-save]'),msg=page.locator('[data-manual-message]');
      assert.equal(await f('date').inputValue(),today);
      await save.click();await msg.getByText('請填寫顧客姓名').waitFor();
      await f('name').fill('王小明');await f('phone').fill('0912345678');await f('gender').selectOption('female');await f('first').selectOption('no');
      const add=page.locator('[data-add-service]');await page.waitForFunction(()=>!document.querySelector('[data-add-service]').disabled);
      for(const text of ['全腿｜60 分鐘','腋下｜20 分鐘','加購｜軟膜｜0 分鐘'])await add.selectOption({label:text});
      assert.equal(await f('slots').inputValue(),'3','80 分鐘 → 1.5 小時');
      await f('date').fill('2099-01-05');await f('time').fill('14:15');
      await page.getByText('14:15–15:45 不能預約：15:00 已經有其他預約').waitFor();assert.equal(await save.isDisabled(),true);
      await f('time').fill('13:30');await page.getByText('13:30–15:00',{exact:true}).waitFor();
      await f('deposit').selectOption('paid');assert.equal(await f('amount').inputValue(),'1000');await f('note').fill('電話預約');
      assert.ok(await fits(page));await shot(label+'-新增預約');
      await form.evaluate(el=>el.closest('.booking-editor-card').scrollTo(0,9999));await shot(label+'-新增預約-下半');
      await save.click();const url=page.locator('[data-claim-url]');await url.waitFor();link=await url.inputValue();
      assert.match(link,/^http:\/\/127\.0\.0\.1:\d+\/claim\/\?t=[0-9a-f]{32}$/);assert.ok(await fits(page));await shot(label+'-專屬連結');
      await page.locator('[data-copy-message]').click();await page.getByText('已複製').waitFor();const copied=await page.evaluate(()=>navigator.clipboard.readText());assert.ok(copied.includes('王小明 您好')&&copied.includes(link));
      const [id,row]=await page.evaluate(()=>Object.entries(window.mockRows).find(([k,v])=>k.startsWith('bookings/')));
      assert.deepEqual([row.serviceName,row.durationMinutes,row.lockTimes,row.status,row.note,row.paymentStatus,row.isFirstVisit],['女士熱蠟｜全腿 + 腋下',80,['13:30','14:00','14:30'],'confirmed','電話預約\n[加購項目] 軟膜','paid',false]);
      await page.locator('.manual-booking footer [data-editor-close]').click();
      const chip=page.locator('[data-claim-link]');assert.match(await chip.innerText(),/未綁定 LINE/);await page.waitForTimeout(300);await shot(label+'-預約管理');
      // 換新連結：舊的失效
      page.on('dialog',d=>d.accept());await chip.click();await page.locator('[data-renew]').click();await page.waitForFunction(old=>document.querySelector('[data-claim-url]')?.value!==old&&document.querySelector('[data-claim-url]'),link);
      // 顧客綁定後，標籤變成已綁定並看得到是誰；可以解除
      await page.locator('.manual-booking footer [data-editor-close]').click();
      await page.evaluate(async k=>{const m=await import('https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js');await m.updateDoc({path:k},{ownerUid:'line_m'});},id);
      await chip.getByText('已綁定 LINE').waitFor();await chip.click();await page.getByText('LINE 名稱：小明🌿').waitFor();await shot(label+'-已綁定');
      await page.locator('[data-renew]').click();await page.locator('[data-claim-url]').waitFor();assert.equal(await page.evaluate(k=>window.mockRows[k].ownerUid,id),null);
      assert.deepEqual(errors,[]);await context.close();
    }
    // 顧客端
    for(const [label,viewport,mobile] of [['手機',{width:390,height:844},true],['桌機',{width:1280,height:900},false]]){
      const {context,page,errors,shot}=await open(viewport,mobile,{app:'export const getApps=()=>[];export const getApp=()=>({});export const initializeApp=()=>({});',auth:authMock,store:storeMock});
      const calls=[];let owner='',reply=null;
      await context.route(/script\.google\.com/,async route=>{const body=JSON.parse(route.request().postData());calls.push(body.action);
        const done=x=>route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({service:'booking-claim-v1',...x})});
        if(reply)return done(reply);if(body.action==='booking_claim')owner='A';
        return done({ok:true,claimed:Boolean(owner),booking:{date:'2099-01-05',time:'13:30–14:50',service:'女士熱蠟｜全腿 + 腋下',name:owner?'王小明':'王＊明',...(owner?{phone:'0912345678',gender:'female',birthday:''}:{})}});});
      await context.route(/workers\.dev/,route=>route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{"ok":true}'}));
      await page.goto(origin+'/claim/?t=bad');await page.getByText('這個連結不能使用').waitFor();
      await page.goto(origin+'/claim/?t='+'a'.repeat(32));const login=page.locator('[data-login]');await page.waitForFunction(()=>document.querySelector('[data-login]')&&!document.querySelector('[data-login]').disabled);
      assert.equal(calls.length,0,'登入前不向後端要資料');assert.doesNotMatch(await page.locator('main').innerText(),/王|全腿|13:30/);await shot('顧客'+label+'-1-登入前');
      await login.click();await page.locator('[data-member-provider="line"]').waitFor();
      // 第一次登入：先填全名，再看預約
      await page.evaluate(()=>window.changeMember('A'));const name=page.locator('#member-name-wrap');await name.locator('input').fill('王小明');await name.getByRole('button',{name:'下一步'}).click();await name.getByRole('button',{name:'正確，儲存'}).click();await name.waitFor({state:'hidden'});
      await page.getByText('王＊明').waitFor();await shot('顧客'+label+'-2-確認是自己的');
      await page.locator('[data-claim]').click();await page.getByText('預約已綁定').waitFor();await page.waitForTimeout(200);await shot('顧客'+label+'-3-已綁定');
      const profile=await page.evaluate(()=>JSON.parse(localStorage.profiles)['memberProfiles/A']);assert.deepEqual([profile.phone,profile.gender,profile.fullName],['0912345678','female','王小明']);
      await page.locator('[data-center]').click();await page.locator('#member-center-wrap').getByText('0912345678').first().waitFor();
      await page.reload();await page.getByText('預約已綁定').waitFor();
      reply={ok:false,code:'claim_used'};await page.reload();await page.getByText('這個連結已經使用過').waitFor();await shot('顧客'+label+'-4-已使用過');
      reply={ok:false,error:'missing_data',service:undefined};await page.reload();await page.getByText('目前無法開啟').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
      // 登入模組載入失敗：說明狀況，按「再試一次」會重新整理
      await page.evaluate(()=>window.changeMember(''));await context.route(/assets\/member-auth\.js/,route=>route.abort());await page.reload();await page.getByText('目前無法開啟').waitFor();await page.waitForTimeout(200);assert.equal(await page.locator('[data-login]').count(),0);
      await context.unroute(/assets\/member-auth\.js/);await page.locator('[data-again]').click();await page.waitForFunction(()=>document.querySelector('[data-login]')&&!document.querySelector('[data-login]').disabled);await context.close();
    }
    console.log('PASS: manual booking form, link, rebind, and customer claim page on phone and desktop');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
