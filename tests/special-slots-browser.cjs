// 特殊時段：後台新增 → 顧客預約頁當天出現並可送出 → 後台顯示已保留／可移除。用假的 Firebase，不碰正式資料。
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
const authStub='const auth={currentUser:{uid:"admin",isAnonymous:false,getIdToken:async()=>"t"},authStateReady:async()=>{}};export const getAuth=()=>auth;export const browserLocalPersistence={};export const setPersistence=async()=>{};export const signOut=async()=>{};export const signInWithEmailAndPassword=async()=>({user:auth.currentUser});export const signInWithCustomToken=async()=>{};export const signInAnonymously=async()=>({user:auth.currentUser});export const updateProfile=async()=>{};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(auth.currentUser),0);return()=>{}};';
const storeStub=`const rows=window.mockRows;const listeners=new Set();const emit=()=>listeners.forEach(fn=>fn());let n=0;
const snap=ref=>({id:ref.id,ref,exists:()=>rows[ref.path]!==undefined,data:()=>rows[ref.path]&&structuredClone(rows[ref.path])});
const ops={'==':(a,b)=>a===b,'>=':(a,b)=>a>=b,'<=':(a,b)=>a<=b};
const list=q=>{const docs=Object.keys(rows).filter(k=>k.split('/')[0]===q.collection).map(k=>snap({id:k.split('/')[1],path:k})).filter(d=>(q.filters||[]).every(f=>!ops[f.op]||ops[f.op](f.field==='__id__'?d.id:d.data()[f.field],f.value)));return{docs,forEach:f=>docs.forEach(f),empty:!docs.length};};
export const getFirestore=()=>({});export const collection=(_d,name)=>({collection:name});export const doc=(a,c,id)=>{if(a.collection){c=a.collection;id='new'+(++n)}return{id,path:c+'/'+id}};
export const documentId=()=>'__id__';export const where=(field,op,value)=>({field,op,value});export const orderBy=()=>({});export const limit=()=>({});export const query=(c,...f)=>({...c,filters:f.filter(x=>x.field)});
export const getDoc=async r=>snap(r);export const getDocFromServer=getDoc;export const getDocs=async q=>list(q);export const getDocsFromServer=getDocs;
export const onSnapshot=(t,cb)=>{const fn=()=>{if(window.holdReads&&t.path?.includes('availability_'))return;cb(t.path?snap(t):list(t))};listeners.add(fn);setTimeout(fn,0);return()=>listeners.delete(fn)};
export const serverTimestamp=()=>1;export const deleteField=()=>null;export const setDoc=async(r,d)=>{if(window.failWrites)throw Error('offline');rows[r.path]={...rows[r.path],...structuredClone(d)};emit()};export const updateDoc=setDoc;export const deleteDoc=async r=>{delete rows[r.path];emit()};export const addDoc=async()=>{};
export const writeBatch=()=>({delete(){},set(){},update(){},commit:async()=>{}});
export const runTransaction=async(_d,fn)=>{const w=[];const out=await fn({get:getDoc,set:(r,d)=>w.push(()=>rows[r.path]=structuredClone(d)),update:(r,d)=>w.push(()=>rows[r.path]={...rows[r.path],...d}),delete:r=>w.push(()=>delete rows[r.path])});w.forEach(f=>f());emit();return out};`;
const DAY='2027-01-08',item=(id,name,minutes)=>({id,name,durationMinutes:minutes,durationLabel:`約 ${minutes} 分鐘`,priceLabel:'$999',enabled:true});
let rows={'admins/admin':{loginName:'admin'},'settings/availability_2027-01-09':{blockedTimes:['14:00']},
  // 店家只開 10:00、11:30、17:30 三個開始時間。
  'settings/availability_2027-01-05':{blockedTimes:['10:30','11:00','12:00','12:30','13:00','13:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00','18:00']},'settings/general':{bookingStartTime:'10:00',bookingEndTime:'18:00'},
  'services/catalog-main':{categories:[{key:'women',slug:'women-waxing',name:'女士熱蠟',en:'WOMEN',enabled:true,notes:[],groups:[{id:'g',title:'主部位',kind:'main',items:[item('short','手臂',60),item('long','腿部',150)]}]}]}};
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})}),errors=[];
  const open=async(url,viewport)=>{
    const context=await browser.newContext({viewport,deviceScaleFactor:process.env.SHOTS?2:1});
    await context.clock.setFixedTime(new Date('2026-12-31T11:00:00+08:00'));
    await context.addInitScript(data=>{window.mockRows=data},rows);
    await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
    const page=await context.newPage();page.setDefaultTimeout(8000);page.dialogs=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{page.dialogs.push(d.message());d.accept();});
    await page.goto(origin+url);
    return {page,close:async()=>{rows=await page.evaluate(()=>window.mockRows);await context.close();}};
  };
  const shot=async(page,name)=>{if(process.env.SHOTS){await page.waitForTimeout(400);await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const saved=page=>page.evaluate(day=>window.mockRows['settings/availability_'+day],DAY);
  const openSlots=async page=>{await page.locator('.sidebar a',{hasText:'時段功能'}).waitFor();await page.waitForTimeout(900);await page.locator('.sidebar a',{hasText:'時段功能'}).click();await page.locator('[data-extra-open]').waitFor();await page.mouse.move(900,600);await page.waitForTimeout(500);};
  const pickDay=async page=>{await page.locator('[data-slot-date-trigger]').click();await page.locator(`[data-slot-cal-date="${DAY}"]`).click();};
  try{
    // 後台：按鈕緊接在「恢復當天店家設定的時段」右邊。
    let {page,close}=await open('/admin/',{width:1280,height:900});
    const input=page.locator('[data-slot-extra-time]'),message=page.locator('[data-slot-message]');
    let extra=time=>page.locator(`[data-slot-extra-remove="${time}"]`);
    await openSlots(page);
    // 日期可以往前或往後一天；最早那天不能再往前。欄位高度與上緣一致，備註不占滿整排。
    const step=n=>page.locator(`[data-slot-date-step="${n}"]`),label=page.locator('[data-slot-date-label]');
    assert.match(await label.innerText(),/2027\/01\/01/);assert.ok(await step(-1).isDisabled());
    await step(1).click();assert.match(await label.innerText(),/2027\/01\/02/);await step(-1).click();assert.match(await label.innerText(),/2027\/01\/01/);assert.ok(await step(-1).isDisabled());
    for(let i=0;i<8;i++)await step(1).click();
    await page.locator('.admin-slot-button.manual',{hasText:'14:00'}).waitFor();assert.match(await label.innerText(),/2027\/01\/09/);
    const boxes=()=>Promise.all(['[data-slot-date-step="-1"]','[data-slot-date-trigger]','[data-slot-date-step="1"]','[data-slot-reason]','[data-slot-note]'].map(s=>page.locator(s).boundingBox()));
    {const row=await boxes();for(const [i,box] of row.entries()){assert.equal(box.height,row[0].height);assert.ok(Math.abs(box.y-row[0].y)<1);if(i)assert.ok(box.x>=row[i-1].x+row[i-1].width);}assert.ok(row[4].width<=300);}
    await page.mouse.move(700,850);await shot(page,'桌機-日期前後一天');
    await pickDay(page);
    const [restore,button]=await Promise.all(['[data-open-day]','[data-extra-open]'].map(s=>page.locator(s).boundingBox()));
    assert.ok(button.x>restore.x&&Math.abs(button.y-restore.y)<2,'the new button sits right of the restore button');
    await page.locator('[data-extra-open]').click();
    for(const [typed,problem] of [['',/24 小時制/],['25:00',/24 小時制/],['abc',/24 小時制/],['23:45',/最晚/],['10:00',/平常就有/]]){await input.fill(typed);await page.locator('[data-extra-add]').click();assert.match(await message.innerText(),problem,typed);}
    for(const [typed,time] of [['7:00','07:00'],['715','07:15'],['1945','19:45'],['２２：００','22:00']]){await input.fill(typed);await input.press('Enter');await extra(time).waitFor();await page.waitForFunction(()=>!document.querySelector('[data-slot-extra-time]').value);}
    await input.fill('19:45');await input.press('Enter');assert.match(await message.innerText(),/已經是特殊時段/);await input.fill('');
    assert.match(await extra('19:45').innerText(),/特殊・未預約/);
    assert.deepEqual((await saved(page)).extraTimes,['07:00','07:15','19:45','22:00']);
    await shot(page,'後台-新增特殊時段');
    await page.evaluate(()=>{window.failWrites=true});await extra('07:00').click();await page.waitForFunction(()=>/更新失敗/.test(document.querySelector('[data-slot-message]').textContent));
    assert.equal(await extra('07:00').count(),1);await page.evaluate(()=>{window.failWrites=false});
    await extra('07:00').click();await extra('07:00').waitFor({state:'detached'});assert.deepEqual((await saved(page)).extraTimes,['07:15','19:45','22:00']);
    // 換日期後當天資料還沒載入就按：不能覆寫已存的設定。
    await page.locator('[data-slot-date-trigger]').click();await page.locator('[data-slot-cal-date="2027-01-09"]').click();await extra('19:45').waitFor({state:'detached'});
    await page.evaluate(()=>{window.holdReads=true});await pickDay(page);
    for(const button of ['[data-extra-add]','[data-block-day]','[data-open-day]']){await input.fill('07:00');await message.evaluate(el=>{el.textContent=''});await page.locator(button).click();await page.waitForFunction(()=>/更新失敗/.test(document.querySelector('[data-slot-message]').textContent));}
    assert.deepEqual((await saved(page)).extraTimes,['07:15','19:45','22:00']);
    await page.evaluate(()=>{window.holdReads=false});await page.locator('[data-slot-date-trigger]').click();await page.locator('[data-slot-cal-date="2027-01-09"]').click();await pickDay(page);await extra('19:45').waitFor();
    // 整天關閉包含特殊時段；恢復後特殊時段還在。
    await page.locator('[data-block-day]').click();await page.waitForFunction(()=>document.querySelectorAll('.admin-slot-button.manual').length===20);
    await page.locator('[data-open-day]').click();await extra('19:45').waitFor();
    // 別天不受影響。
    await page.locator('[data-slot-date-trigger]').click();await page.locator('[data-slot-cal-date="2027-01-09"]').click();await extra('19:45').waitFor({state:'detached'});
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(300);
    assert.ok(await page.locator('.admin-slot-shell').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no sideways overflow on phones');
    assert.equal(new Set((await boxes()).map(box=>box.height)).size,1);await page.locator('.admin-slot-head').scrollIntoViewIfNeeded();await shot(page,'手機-日期前後一天');
    await close();
    // 顧客：當天多出 19:45、22:00；營業時間外的其他時段仍不顯示。
    ({page,close}=await open('/booking/',{width:390,height:844}));
    const slot=time=>page.locator(`[data-dayrail] [data-slot-time="${time}"]`),next=page.locator('.step.on [data-next]');
    const chooseDay=async day=>{if(await page.locator(`[data-anchor-date="${day}"]`).count()===0)await page.locator('[data-month-next]').click();await page.locator(`[data-anchor-date="${day}"]`).click();await page.locator(`.dayhead[data-visible-date="${day}"]`).waitFor();await page.waitForTimeout(200);};
    const service=async id=>{await page.locator(`[data-booking-item="${id}"]`).click();const care=page.locator('.care-close');if(await care.isVisible())await care.click();};
    await service('short');await next.click();await chooseDay(DAY);
    assert.ok(await slot('19:45').isVisible()&&await slot('22:00').isVisible());
    for(const time of ['09:30','18:30','19:00','20:00'])assert.equal(await slot(time).isVisible(),false,time+' stays hidden');
    await slot('19:45').scrollIntoViewIfNeeded();await slot('19:45').click();await page.waitForTimeout(200);await shot(page,'顧客預約頁-特殊時段');
    await chooseDay('2027-01-09');
    assert.equal(await slot('14:00').isVisible(),false,'closed slots are not shown');assert.ok(await slot('13:30').isVisible());assert.equal(await page.locator('.booking-no-slots').isVisible(),false);
    // 頁面開著時店家關閉或恢復時段，馬上跟著隱藏或出現；全部關閉就顯示說明。
    const close9=times=>page.evaluate(async t=>{const f=await import('https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js');await f.setDoc(f.doc({},'settings','availability_2027-01-09'),{blockedTimes:t})},times);
    await close9([]);await slot('14:00').waitFor();await close9(Array.from({length:25},(_,i)=>`${String(8+(i>>1)).padStart(2,'0')}:${i%2?'30':'00'}`));await page.locator('.booking-no-slots').waitFor();
    assert.equal(await page.locator('[data-dayrail] .slot:visible').count(),0);await page.locator('[data-dayrail]').scrollIntoViewIfNeeded();await shot(page,'顧客預約頁-沒有時段');await close9(['14:00']);await slot('15:00').waitFor();assert.equal(await slot('22:00').count(),0);assert.equal(await slot('19:45').isVisible(),false);
    // 2.5 小時的項目從 22:00 開始會跨過午夜，不提供。
    await page.locator('.step.on [data-prev]').click();await service('short');await service('long');await next.click();await chooseDay(DAY);
    assert.equal(await slot('22:00').count(),0);assert.ok(await slot('19:45').isVisible());
    // 2.5 小時的項目：只開三個開始時間時，只顯示這三個。
    await chooseDay('2027-01-05');
    assert.deepEqual(await page.locator('[data-dayrail] .slot:visible').evaluateAll(list=>list.map(el=>el.dataset.slotTime)),['10:00','11:30','17:30']);
    await page.locator('[data-dayrail]').scrollIntoViewIfNeeded();await shot(page,'顧客預約頁-只開三個開始時間');
    await chooseDay(DAY);
    await slot('19:45').click();await next.click();
    await page.evaluate(()=>{const set=(name,value)=>{const el=document.querySelector(`#booking [name="${name}"]`);if(!el)return;if(el.type==='checkbox')el.checked=true;else el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};set('name','測試顧客');set('phone','0912345678');set('birthday','1995-05-05');set('gender','male');set('transferLast5','12345');set('waxExperience','沒有');set('waxShaved','沒有');set('waxMask','不需要');set('ok',true);});
    await next.click();await page.waitForTimeout(300);
    assert.equal(await page.locator('.step.on').getAttribute('data-step'),'4',page.dialogs.join('|'));
    await page.locator('[data-submit]').click();await page.locator('.success.on').waitFor();
    await close();
    const booking=Object.entries(rows).find(([key])=>key.startsWith('bookings/'))[1];
    assert.equal(booking.preferredTime,'19:45');assert.deepEqual(booking.lockTimes,['19:45','20:15','20:45','21:15','21:45']);
    // 其他客人：19:45 已有人預約，和它重疊的時段都不顯示。
    ({page,close}=await open('/booking/',{width:390,height:844}));
    {const at=time=>page.locator(`[data-dayrail] [data-slot-time="${time}"]`);await page.locator('[data-booking-item="short"]').click();const care=page.locator('.care-close');if(await care.isVisible())await care.click();await page.locator('.step.on [data-next]').click();
    if(await page.locator(`[data-anchor-date="${DAY}"]`).count()===0)await page.locator('[data-month-next]').click();await page.locator(`[data-anchor-date="${DAY}"]`).click();await at('07:15').waitFor();
    assert.equal(await at('19:45').count(),0);assert.equal(await at('22:00').count(),0);assert.ok(await at('18:00').isVisible());}
    await close();
    // 後台：有預約的特殊時段顯示已保留，不能移除，也不能再加被佔用的時間。
    ({page,close}=await open('/admin/',{width:1280,height:900}));
    await openSlots(page);await pickDay(page);
    await page.locator('.admin-slot-button.held',{hasText:'19:45'}).waitFor();assert.equal(await page.locator('[data-slot-extra-remove="19:45"]').count(),0);
    assert.match(await page.locator('[data-slot-extra-state="held"]').innerText(),/特殊・待確認/);
    await page.locator('[data-extra-open]').click();await page.locator('[data-slot-extra-time]').fill('20:30');await page.locator('[data-extra-add]').click();assert.match(await page.locator('[data-slot-message]').innerText(),/重疊/);
    // 店家確認後變成「已預約」，沒人約的 07:15 仍是「未預約」，22:00 被長項目佔到。
    await page.evaluate(()=>{for(const [key,row] of Object.entries(window.mockRows))if(key.startsWith('availabilityLocks/'))row.state='confirmed';});
    await page.locator('[data-slot-date-trigger]').click();await page.locator('[data-slot-cal-date="2027-01-09"]').click();await pickDay(page);
    await page.locator('[data-slot-extra-state="booked"]').waitFor();assert.match(await page.locator('[data-slot-extra-state="booked"]').innerText(),/19:45\s+特殊・已預約/);assert.match(await extra('07:15').innerText(),/未預約/);assert.match(await page.locator('[data-slot-extra-state="overlap"]').innerText(),/22:00\s+特殊・時間重疊/);
    await page.locator('[data-slot-message]').evaluate(el=>{el.textContent=''});await page.locator('[data-slot-extra-time]').fill('');await page.locator('.admin-slot-grid').scrollIntoViewIfNeeded();await page.mouse.wheel(0,900);await shot(page,'後台-分辨有沒有預約');
    // 編輯這筆預約：開始時間維持 19:45，不會被改成 19:30。
    await page.mouse.wheel(0,-2000);await page.locator('.sidebar a',{hasText:'預約管理'}).click();await page.mouse.move(900,600);
    await page.locator('[data-booking-edit]').first().click();assert.match(await page.locator('[data-editor-range]').innerText(),/19:45–22:15/);
    await page.locator('[data-editor-step="start"][data-step="-1"]').click();await page.locator('[data-editor-save]').click();await page.waitForFunction(()=>Object.entries(window.mockRows).some(([key,row])=>key.startsWith('bookings/')&&row.preferredTime==='19:15'));
    await close();
    assert.deepEqual(errors,[]);
    console.log('PASS: special slots added/removed in admin, shown and booked on that day only, midnight and other hours refused.');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
