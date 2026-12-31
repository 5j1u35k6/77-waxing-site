// 生日篩選與 LINE 派券畫面。用假的 Firebase 與假的 LINE 服務，不會送出任何訊息。
// SHOTS=資料夾 時另外存畫面截圖。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
  const route=decodeURIComponent(new URL(req.url,'http://test').pathname);
  const file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const appStub='const apps=[{name:"[DEFAULT]"}];export const initializeApp=(_c,name="[DEFAULT]")=>{let a=apps.find(x=>x.name===name);if(!a)apps.push(a={name});return a};export const getApp=()=>apps[0];export const getApps=()=>apps;';
const authStub='const auth={currentUser:{uid:"admin",isAnonymous:false,getIdToken:async()=>"t"},authStateReady:async()=>{}};export const getAuth=()=>auth;export const browserLocalPersistence={};export const setPersistence=async()=>{};export const signOut=async()=>{};export const signInWithCustomToken=async()=>{};export const signInWithEmailAndPassword=async()=>{};export const signInAnonymously=async()=>({user:auth.currentUser});export const updateProfile=async()=>{};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(auth.currentUser),0);return()=>{}};';
const storeStub=`const rows=window.mockRows;const listeners=new Set();const emit=()=>listeners.forEach(fn=>fn());let n=0;
const snap=ref=>({id:ref.id,ref,exists:()=>rows[ref.path]!==undefined,data:()=>rows[ref.path]&&structuredClone(rows[ref.path])});
const ops={'==':(a,b)=>a===b,'>=':(a,b)=>a>=b,'<=':(a,b)=>a<=b};
const list=q=>{const docs=Object.keys(rows).filter(k=>k.split('/')[0]===q.collection).map(k=>snap({id:k.split('/')[1],path:k})).filter(d=>(q.filters||[]).every(f=>!ops[f.op]||ops[f.op](d.data()[f.field],f.value)));return{docs,forEach:f=>docs.forEach(f),empty:!docs.length};};
export const getFirestore=()=>({});export const collection=(_d,name)=>({collection:name});export const doc=(a,c,id)=>{if(a.collection){c=a.collection;id='new'+(++n)}return{id,path:c+'/'+id}};
export const where=(field,op,value)=>({field,op,value});export const orderBy=()=>({});export const limit=()=>({});export const query=(c,...f)=>({...c,filters:f.filter(x=>x.field)});
export const getDoc=async r=>snap(r);export const getDocFromServer=getDoc;export const getDocs=async q=>list(q);export const getDocsFromServer=getDocs;
export const onSnapshot=(t,cb)=>{const fn=()=>{if(window.holdReads&&t.path?.includes('availability_'))return;cb(t.path?snap(t):list(t))};listeners.add(fn);setTimeout(fn,0);return()=>listeners.delete(fn)};
export const serverTimestamp=()=>1;export const deleteField=()=>null;export const setDoc=async(r,d)=>{if(window.failWrites)throw Error('offline');rows[r.path]={...rows[r.path],...structuredClone(d)};emit()};export const updateDoc=setDoc;export const deleteDoc=async r=>{delete rows[r.path];emit()};export const addDoc=async()=>{};
export const writeBatch=()=>({delete(){},set(){},update(){},commit:async()=>{}});
export const runTransaction=async(_d,fn)=>{const w=[];const out=await fn({get:getDoc,set:(r,d)=>w.push(()=>rows[r.path]=structuredClone(d)),update:(r,d)=>w.push(()=>rows[r.path]={...rows[r.path],...d}),delete:r=>w.push(()=>delete rows[r.path])});w.forEach(f=>f());emit();return out};`;

const L=c=>'line_U'+c.repeat(32),item=(id,name)=>({id,name,durationMinutes:60,durationLabel:'約 60 分鐘',priceLabel:'$999',enabled:true});
const booking=(ownerUid,customerName,customerPhone,customerBirthday,preferredDate='2026-12-01')=>({ownerUid,customerName,customerPhone,customerBirthday,preferredDate,preferredTime:'10:00',serviceName:'女士熱蠟｜全腿',status:'completed',customerLineName:ownerUid.startsWith('line_')?customerName:''});
const rows={'admins/admin':{loginName:'admin'},'settings/general':{},
  'services/catalog-main':{categories:[{key:'women',slug:'women',name:'女士熱蠟',en:'W',enabled:true,notes:[],groups:[{id:'g',title:'主',kind:'main',items:[item('a','全腿'),item('b','腋下'),{...item('x','停用項目'),enabled:false}]}]},{key:'skin',slug:'skin',name:'肌膚管理',en:'S',enabled:true,notes:[],groups:[{id:'s',title:'臉',kind:'main',items:[item('c','CICA 深層修復')]}]}]},
  'bookings/1':booking(L('a'),'王小美','0911111111','1995-01-20'),'bookings/2':booking(L('b'),'陳封鎖','0922222222','1990-01-05'),
  'bookings/3':booking('anon','林無線','0933333333','1988-01-12'),'bookings/4':booking(L('c'),'李媽媽','0944444444','1970-01-08'),
  'bookings/5':booking(L('c'),'李女兒','0955555555','2000-01-09'),'bookings/6':booking(L('d'),'二月壽星','0966666666','1999-02-02'),
  'bookings/7':booking(L('f'),'被代訂的朋友','0988888888','1991-01-27'),['memberProfiles/'+L('f')]:{uid:L('f'),displayName:'代訂的人',phone:'0900000000',birthday:'1980-06-06'},
  'bookings/8':booking(L('9'),'生日在會員資料','0912121212',''),['memberProfiles/'+L('9')]:{uid:L('9'),displayName:'x',phone:'0912121212',birthday:'1992-04-03'},
  'memberProfiles/m1':{uid:'m1',displayName:'<b>會員</b>',phone:'0977777777',birthday:'1993-01-25',lineId:'U'+'e'.repeat(32)},
  'customers/coupon_old':{kind:'customer_coupon',customerKey:'0944444444',birthdayMonth:1,coupons:[{item:'不限項目',type:'discount',amount:100}],sentAt:'2026-12-30T02:00:00Z'}};
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true}),errors=[],calls=[];let fail=false,hold=null;
  try{
    const context=await browser.newContext({viewport:{width:1280,height:1000},deviceScaleFactor:process.env.SHOTS?2:1});
    await context.clock.setFixedTime(new Date('2026-12-31T11:00:00+08:00'));
    await context.addInitScript(data=>{window.mockRows=data},rows);
    await context.route(url=>url.protocol==='https:',async route=>{
      const url=route.request().url();
      if(url.includes('script.google.com')){
        const data=JSON.parse(route.request().postData());if(!String(data.action).startsWith('coupon_'))return route.abort();calls.push(data);
        if(data.action==='coupon_send'&&fail)return route.abort();
        if(data.action==='coupon_send'&&hold)await hold;
        const state=uid=>uid===L('b')?'not_friend':'ready';
        return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,service:'coupon-v1',...(data.action==='coupon_check'?{states:Object.fromEntries(data.uids.map(u=>[u,state(u)]))}:{results:data.recipients.map(r=>({requestId:r.requestId,state:'sent'}))})})});
      }
      if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();
      route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});
    });
    const page=await context.newPage(),dialogs=[];page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.message());d.accept();});
    const shot=async name=>{if(process.env.SHOTS){await page.waitForTimeout(500);await page.screenshot({path:path.join(process.env.SHOTS,name+'.png'),fullPage:true})}};
    await page.goto(origin+'/admin/');const menu=page.locator('.sidebar a',{hasText:'顧客資料'});await menu.waitFor();await page.waitForTimeout(900);await menu.click();
    const boxes=await Promise.all(['[data-paper-import]','[data-birthday-open]'].map(s=>page.locator(s).boundingBox()));
    assert.ok(boxes[1].x>boxes[0].x&&Math.abs(boxes[0].y-boxes[1].y)<2,'生日篩選 sits right of 新增紀錄');await page.mouse.move(900,700);
    await page.locator('[data-birthday-open]').click();
    assert.equal(await page.locator('[data-birthday-month="12"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-birthday-month="1"]').click();
    const names=()=>page.locator('[data-birthday-customer]').allTextContents(),row=name=>page.locator('[data-birthday-rows] tr').filter({has:page.locator('[data-birthday-customer]',{hasText:name})}),pick=name=>row(name).locator('input'),status=page.locator('[data-coupon-status]'),send=page.locator('[data-coupon-send]');
    assert.deepEqual(await names(),['陳封鎖','李媽媽','李女兒','林無線','王小美','<b>會員</b>','被代訂的朋友'],'sorted by day, other months left out');
    await row('陳封鎖').getByText('未加好友或已封鎖').waitFor();
    assert.ok(await pick('陳封鎖').isDisabled()&&await pick('林無線').isDisabled());
    assert.ok(await pick('王小美').isChecked()&&await pick('會員').isChecked());
    assert.ok(!await pick('李媽媽').isChecked()&&!await pick('李女兒').isChecked(),'shared LINE accounts are not preselected');
    assert.ok(!await pick('被代訂的朋友').isChecked());assert.match(await row('被代訂的朋友').innerText(),/代訂的人/);
    assert.match(await row('李媽媽').innerText(),/2026\/12\/30 已派/);assert.equal(await send.innerText(),'用 LINE 派券給 2 位');
    assert.equal(await page.locator('[data-admin-delete-customer]').count(),0);
    // ＋ 新增一列、－ 移除最後一列，最少留一列。
    const lines=page.locator('.coupon-row'),plus=page.locator('[data-coupon-add]'),minus=page.locator('[data-coupon-remove]');
    assert.equal(await lines.count(),1);assert.ok(await minus.isDisabled());
    await plus.click();await plus.click();assert.equal(await lines.count(),3);await minus.click();assert.equal(await lines.count(),2);
    await send.click();assert.match(await status.innerText(),/第 1 列/);assert.equal(dialogs.length,0);
    assert.equal(await lines.nth(0).locator('option',{hasText:'停用項目'}).count(),0);
    await lines.nth(0).locator('[data-coupon-item]').selectOption('女士熱蠟｜全腿');await lines.nth(0).locator('[data-coupon-amount]').fill('200');
    await lines.nth(1).locator('[data-coupon-item]').selectOption('不限項目');await lines.nth(1).locator('[data-coupon-type]').selectOption('price');await lines.nth(1).locator('[data-coupon-amount]').fill('999');
    await send.click();assert.match(await status.innerText(),/不限項目/);await lines.nth(1).locator('[data-coupon-item]').selectOption('肌膚管理｜CICA 深層修復');
    assert.equal(await page.locator('[data-coupon-expiry]').inputValue(),'2027-01-31');
    // 其他資料更新時，已選的內容要留著。
    await pick('李媽媽').check();await page.evaluate(async()=>{const s=await import('https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js');await s.setDoc(s.doc({}, 'settings','other'),{a:1});});await page.waitForTimeout(200);
    assert.ok(await pick('李媽媽').isChecked());assert.equal(await lines.nth(0).locator('[data-coupon-amount]').inputValue(),'200');await pick('李媽媽').uncheck();
    await shot('桌機-生日篩選與派券');
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(300);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('.birthday-table-wrap,.coupon-row,.birthday-months')].every(e=>e.scrollWidth<=e.clientWidth+1)),'no sideways overflow on phones');
    await shot('手機-生日篩選與派券');await page.setViewportSize({width:1280,height:1000});
    // 連線中斷：再按一次使用同一個編號，成功後才結束。
    fail=true;await send.click();await page.waitForFunction(()=>/連線中斷/.test(document.querySelector('[data-coupon-status]').textContent));
    fail=false;await send.click();await page.waitForFunction(()=>/已派給 2 位/.test(document.querySelector('[data-coupon-status]').textContent));
    const sends=calls.filter(c=>c.action==='coupon_send');assert.equal(sends.length,2);
    assert.deepEqual(sends[0].recipients.map(r=>r.requestId),sends[1].recipients.map(r=>r.requestId));
    assert.deepEqual(sends[1].recipients.map(r=>r.uid),[L('a'),'m1']);assert.deepEqual(sends[1].coupons,[{item:'女士熱蠟｜全腿',type:'discount',amount:200},{item:'肌膚管理｜CICA 深層修復',type:'price',amount:999}]);
    assert.match(dialogs[0],/王小美/);assert.ok(await send.isDisabled(),'nobody stays selected after sending');
    await page.locator('[data-birthday-customer]',{hasText:'王小美'}).click();await page.locator('[data-close-customer-history]').click();
    await page.locator('[data-birthday-month="3"]').click();assert.equal(await page.locator('[data-birthday-customer]').count(),0);
    // 派券中切到別頁再回來：不能再派一次，剛派過的人也不會又被預設勾選。
    await page.locator('[data-birthday-month="4"]').click();assert.deepEqual(await names(),['生日在會員資料'],'birthday filled from the member profile');
    await page.waitForFunction(()=>!document.querySelector('[data-coupon-send]').disabled);
    let release;hold=new Promise(done=>{release=done});await send.click();await page.locator('.sidebar a',{hasText:'預約行事曆'}).click();await menu.click();await page.locator('[data-birthday-open]').click();
    await page.locator('[data-birthday-month="4"]').click();await lines.nth(0).locator('[data-coupon-item]').selectOption('不限項目');await lines.nth(0).locator('[data-coupon-amount]').fill('50');
    await send.click();assert.match(await status.innerText(),/上一批還在派券/);release();hold=null;await page.waitForTimeout(400);
    await page.locator('[data-birthday-month="4"]').click();assert.ok(!await pick('生日在會員資料').isChecked());assert.equal(calls.filter(c=>c.action==='coupon_send').length,3);
    await page.locator('[data-birthday-back]').click();await page.locator('[data-customer-search]').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS: birthday month filter, coupon rows, LINE eligibility, safe retry, kept selections, phone layout.');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
