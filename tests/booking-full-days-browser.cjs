// 預約月曆反灰：整天沒有可選時段的日期反灰不能點，並隨項目、店家設定、預約即時更新。用假的 Firebase，不碰正式資料。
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
const authStub='const auth={currentUser:{uid:"admin",isAnonymous:false,getIdToken:async()=>"t"},authStateReady:async()=>{}};export const getAuth=()=>auth;export const browserLocalPersistence={};export const setPersistence=async()=>{};export const signOut=async()=>{};export const signInWithCustomToken=async()=>{};export const signInAnonymously=async()=>({user:auth.currentUser});export const updateProfile=async()=>{};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(auth.currentUser),0);return()=>{}};';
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
const item=(id,name,minutes)=>({id,name,durationMinutes:minutes,durationLabel:`約 ${minutes} 分鐘`,priceLabel:'$999',enabled:true});
const range=(from,to)=>{const list=[];for(let m=from*60;m<=to*60;m+=30)list.push(`${String(Math.floor(m/60)).padStart(2,'0')}:${m%60?'30':'00'}`);return list;};
const rows={'settings/general':{bookingStartTime:'10:00',bookingEndTime:'18:00'},
  // 1/4 營業時間內全部關閉（外面的時段本來就不顯示）；1/5 全關但有特殊時段；1/6 只開 10:00。
  'settings/availability_2027-01-04':{blockedTimes:range(10,18)},
  'settings/availability_2027-01-05':{blockedTimes:range(8,20),extraTimes:['19:45']},
  'settings/availability_2027-01-06':{blockedTimes:range(10.5,18)},
  // 1/8 全關，特殊時段 23:00 只夠做短項目。
  'settings/availability_2027-01-08':{blockedTimes:range(8,20),extraTimes:['23:00']},
  'services/catalog-main':{categories:[{key:'women',slug:'women-waxing',name:'女士熱蠟',en:'WOMEN',enabled:true,notes:[],groups:[{id:'g',title:'主部位',kind:'main',items:[item('short','手臂',60),item('long','腿部',150)]}]}]}};
// 1/6 的 11:00 起已被約走：60 分鐘的項目可以從 10:00 開始，150 分鐘不行。1/7 整天被約滿。
const lock=(date,time)=>{rows[`availabilityLocks/${date}_${time.replace(':','')}`]={bookingId:'x',date,time,state:'held'};};
lock('2027-01-06','11:00');range(10,18.5).forEach(time=>lock('2027-01-07',time));
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})}),errors=[];
  try{
    for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
      const context=await browser.newContext({viewport,deviceScaleFactor:process.env.SHOTS?2:1});
      await context.clock.setFixedTime(new Date('2026-12-31T17:40:00+08:00'));
      await context.addInitScript(data=>{window.mockRows=data},rows);
      await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
      const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
      await page.goto(origin+'/booking/');
      const next=page.locator('.step.on [data-next]'),day=date=>page.locator(`[data-anchor-date="${date}"]`);
      const service=async id=>{await page.locator(`[data-booking-item="${id}"]`).click();const care=page.locator('.care-close');if(await care.isVisible())await care.click();};
      const full=()=>page.locator('.calday.full').evaluateAll(list=>list.map(el=>{if(!el.disabled)throw Error(el.dataset.anchorDate+' still clickable');return Number(el.dataset.anchorDate.slice(8))}));
      const expectFull=async(days,why)=>{for(let i=0;i<40;i++){if(JSON.stringify(await full())===JSON.stringify(days))break;await page.waitForTimeout(50);}assert.deepEqual(await full(),days,why);};
      const write=(id,data)=>page.evaluate(async([id,data])=>{const f=await import('https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js');const ref=f.doc({},...id.split('/'));await(data?f.setDoc(ref,data):f.deleteDoc(ref));},[id,data]);
      // 今天 17:40：最早 18:10，但店家 18:00 就不收了，所以今天也反灰。
      await service('short');await next.click();await expectFull([31],'today has nothing left');
      await page.locator('[data-month-next]').click();await expectFull([4,7],'closed by the store, fully booked');
      const style=await day('2027-01-04').evaluate(el=>{const s=getComputedStyle(el);return[s.backgroundColor,s.color,s.opacity]});assert.deepEqual(style,['rgb(220, 216, 210)','rgb(141, 135, 128)','1']);
      assert.notEqual(await day('2027-01-11').evaluate(el=>getComputedStyle(el).backgroundColor),style[0]);
      if(process.env.SHOTS){await day('2027-01-12').click();await page.locator('.dayhead[data-visible-date="2027-01-12"]').waitFor();await page.waitForTimeout(700);await page.locator('.flight-calendar').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(process.env.SHOTS,(viewport.width<500?'手機':'桌機')+'-沒有時段的日期反灰.png')});}
      // 每個沒反灰的日期點進去都要有時段。
      for(const date of ['2027-01-05','2027-01-06','2027-01-08']){await day(date).click();await page.locator(`.dayhead[data-visible-date="${date}"]`).waitFor();await page.locator('[data-dayrail] .slot:visible').first().waitFor();}
      // 頁面開著時店家開關時段、預約成立或取消，馬上更新。
      await write('settings/availability_2027-01-04',{blockedTimes:range(10,17.5)});await expectFull([7],'store reopened 1/4');
      await page.locator('[data-slot-time="23:00"]').click();await page.locator('.slot.pick').waitFor();
      await write('availabilityLocks/2027-01-08_2300',{date:'2027-01-08',time:'23:00',state:'held'});await expectFull([7,8],'last slot of the chosen day got booked');
      await page.locator('.booking-no-slots').waitFor();assert.equal(await page.locator('[data-dayrail] .slot:visible').count(),0);
      await write('availabilityLocks/2027-01-08_2300',null);await expectFull([7],'booking cancelled');await page.locator('[data-slot-time="23:00"]').waitFor();assert.equal(await page.locator('.slot.pick').count(),0,'a lost pick is not restored silently');
      await write('settings/general',{bookingEndTime:'17:30'});await expectFull([4,7],'opening hours changed');await write('settings/general',{bookingEndTime:'18:00'});await expectFull([7]);
      // 換成 150 分鐘的項目：1/6、1/8 沒有夠長的時段了。
      await page.locator('.step.on [data-prev]').click();await service('short');await service('long');await next.click();
      if(await day('2027-01-04').count()===0)await page.locator('[data-month-next]').click();
      await expectFull([6,7,8],'longer service');
      // 暫停預約時全部不能點，恢復後反灰的仍不能點。
      await write('settings/general',{bookingEnabled:false});await page.waitForFunction(()=>[...document.querySelectorAll('.calday')].every(el=>el.disabled));
      await write('settings/general',{bookingEnabled:true});await page.waitForFunction(()=>!document.querySelector('[data-anchor-date="2027-01-11"]').disabled);await expectFull([6,7,8]);
      await context.close();
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: days without bookable times are greyed out and follow services, store settings and bookings live.');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
