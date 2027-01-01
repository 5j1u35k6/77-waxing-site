// 預約時的除毛／做臉詳細資料：真的預約頁 → 備註 → LINE 通知文字 → 後台顧客視窗。Firebase 全部是假的。
// SHOTS=資料夾 時另外存畫面截圖。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml'};
const item=(id,name,durationMinutes,priceLabel)=>({id,name,durationMinutes,durationLabel:`約 ${durationMinutes} 分鐘`,priceLabel,enabled:true});
const group=(id,title,kind,items)=>({id,title,kind,items});
const wax=(key,name,mask)=>({key,slug:key,name,enabled:true,groups:[group(key+'-g1','主部位','main',[item(key+'-vio','私密處全除',90,'$1,599'),item(key+'-leg','全腿',90,'$1,699')]),group(key+'-g2','小部位','main',[item(key+'-arm','腋下｜小腹線',30,'$399')]),group(key+'-g3','加購','addon',[item(key+'-mask','私密／腋下亮白軟膜',0,mask)])]});
const catalog=[wax('women','女士熱蠟','$299'),wax('men','男士熱蠟','$399'),{key:'skin',slug:'skin',name:'肌膚管理',enabled:true,groups:[group('s1','清粉刺保養','main',[item('skin-daily','日常清粉刺',120,'$1,680')])]},{key:'face',slug:'face',name:'臉部鬆筋',enabled:true,groups:[group('f1','臉部鬆筋','main',[item('face-all','全方位臉部鬆筋',90,'$1,499')])]},{key:'cat-body',slug:'cat-body',name:'身體放鬆',enabled:true,groups:[group('b1','身體項目','main',[item('body-belly','腹部緊實課程',60,'$1680')])]}];
const server=http.createServer((req,res)=>{
  const route=decodeURIComponent(new URL(req.url,'http://test').pathname),js=body=>{res.setHeader('Content-Type','text/javascript');res.end(body)};
  if(route==='/assets/service-catalog-store.js'&&!/admin/.test(req.headers.referer||''))return js(`export const loadCatalog=async()=>${JSON.stringify(catalog)};export const normalizeDurationMinutes=v=>Number(v);export const publicCatalog=x=>x;export const watchCatalog=async()=>{};`);
  if(route==='/assets/public-firebase.js')return js('export const getPublicFirebase=()=>({app:{},auth:{currentUser:{uid:"mock-member",getIdToken:async()=>"t"}},db:{}})');
  if(/^\/assets\/(member-auth|member-auth-popup-fix|notify-dispatch)\.js$/.test(route))return js('');
  const file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const appStub='const app={name:"[DEFAULT]"};export const initializeApp=()=>app;export const getApp=()=>app;export const getApps=()=>[app];';
const authStub='const auth={currentUser:{uid:"admin",isAnonymous:false,getIdToken:async()=>"t"},authStateReady:async()=>{}};export const getAuth=()=>auth;export const browserLocalPersistence={};export const setPersistence=async()=>{};export const signOut=async()=>{};export const signInWithCustomToken=async()=>{};export const signInWithEmailAndPassword=async()=>{};export const signInAnonymously=async()=>{};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(auth.currentUser),0);return()=>{}};';
const storeStub=`const rows=window.mockRows||{};const snap=ref=>({id:ref.id,ref,exists:()=>rows[ref.path]!==undefined,data:()=>structuredClone(rows[ref.path])});
const list=q=>{const docs=Object.keys(rows).filter(k=>k.split('/')[0]===q.collection).map(k=>snap({id:k.split('/')[1],path:k}));return{docs,forEach:f=>docs.forEach(f),empty:!docs.length}};
export const getFirestore=()=>({});export const collection=(_d,name)=>({collection:name});export const doc=(a,c,id)=>c?{id,path:c+'/'+id,collection:c}:{id:'new-booking',path:a.collection+'/new-booking',collection:a.collection};
export const where=()=>({});export const orderBy=where;export const limit=where;export const documentId=()=>'id';export const query=c=>c;
export const getDoc=async r=>snap(r);export const getDocFromServer=getDoc;export const getDocs=async q=>list(q);export const getDocsFromServer=getDocs;
export const onSnapshot=(t,cb)=>{setTimeout(()=>cb(t.path?snap(t):list(t)),0);return()=>{}};export const serverTimestamp=()=>1;export const deleteField=()=>null;export const setDoc=async()=>{};export const updateDoc=setDoc;export const deleteDoc=setDoc;export const addDoc=setDoc;export const writeBatch=()=>({delete(){},set(){},update(){},commit:async()=>{}});
export const runTransaction=async(_d,fn)=>fn({get:getDoc,set:(ref,data)=>{(window.testWrites??=[]).push({ref,data})},update(){},delete(){}});`;
const line=vm.createContext({console,Utilities:{},PropertiesService:{}});
for(const f of ['Code.gs','LineNotify.gs','LineReminder.gs','LineStoreActions.gs'])vm.runInContext(fs.readFileSync(path.join(root,'apps-script',f),'utf8'),line);
line.lineAppointmentStartMs_=()=>0;
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})});
  try{
    const errors=[],alerts=[];
    const open=async(options,rows)=>{
      const context=await browser.newContext({...options,deviceScaleFactor:process.env.SHOTS?2:1});
      await context.addInitScript(data=>{window.mockRows=data},rows||{});
      await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
      const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{alerts.push(d.message());d.dismiss()});
      return{context,page};
    };
    const shot=async(target,name)=>{if(process.env.SHOTS)await target.screenshot({path:path.join(process.env.SHOTS,name+'.png')})};
    const closeDialogs=async page=>{for(let i=0;i<3;i++){const close=page.locator('dialog[open] .care-close,dialog[open] .period-actions button,dialog[open] .period-close').first();if(!await close.count())break;await close.click();await page.waitForTimeout(50);}};
    const toForm=async(page,picks,gender)=>{
      await page.goto(origin+'/booking/');
      for(const [category,id] of picks){await page.locator(`[data-booking-category="${category}"]`).click();await page.locator(`[data-booking-item="${id}"]`).click();await closeDialogs(page);}
      await page.locator('[data-step="1"] [data-next]').click();await page.locator('[data-slot-time]:not([disabled])').last().click();await page.locator('[data-step="2"] [data-next]').click();
      for(const [name,value] of [['name','測試顧客'],['phone','0900000000'],['birthday','2001-07-28']])await page.locator(`[name="${name}"]`).fill(value);
      await page.locator('[name="ok"]').check();await page.locator('[name="gender"]').selectOption(gender);
    };
    const clock=context=>context.clock.setFixedTime(new Date('2026-12-10T09:00:00+08:00'));
    const visible=page=>page.locator('[data-intake-question]:visible').evaluateAll(els=>els.map(e=>e.dataset.intakeQuestion));
    const next=page=>page.locator('[data-step="3"] [data-next]');

    // 1. 生理女、懷孕、除毛＋做臉都選：兩份都要填，懷孕不重複問。
    const {context,page}=await open({viewport:{width:390,height:844}});await clock(context);
    await toForm(page,[['women','women-vio'],['skin','skin-daily']],'female');
    await page.locator('[name="pregnancy"]').selectOption('yes');await page.locator('[name="pregnancyWeeks"]').fill('16');
    assert.deepEqual(await visible(page),['waxExperience','waxShaved','waxPregnant','waxMask','faceExperience','faceClinic','faceCondition','faceGoal']);
    assert.match(await page.locator('[data-mask-note]').innerText(),/每個部位 \+\$299）/);assert.equal(await page.locator('[data-face-course]').innerText(),'日常清粉刺');
    assert.doesNotMatch(await page.locator('[data-intake-question="faceCondition"]').innerText(),/懷孕/);
    await next(page).click();assert.match(alerts.pop()||'',/過往有除過毛的經驗嗎/);
    const set=async(name,value)=>{const el=page.locator(`[data-intake] [name="${name}"]`);if(await el.evaluate(e=>e.tagName)==='SELECT')await el.selectOption(value);else await el.fill(value)};
    await set('waxExperience','有');await set('waxMethod','熱蠟、刮毛刀');await set('waxLast','約 4 週前');await set('waxShaved','沒有');await set('waxDiscomfort','有');
    await next(page).click();assert.match(alerts.pop()||'',/不適/,'有不適要說明');
    await set('waxDiscomfortDetail',process.env.SHOTS?'紅腫，兩天後消退':'紅腫 <img src=x onerror=alert(1)>');await set('waxPregnant','有');await set('waxPregnantDetail','2 次，最近 11/20');await set('waxMask','私密＋腋下');
    await set('faceExperience','有');await set('faceDiscomfort','沒有');await set('faceLast','兩個月前');await set('faceClinic','有');await set('faceClinicDetail','雷射，兩頰');
    await page.locator('[name="faceCondition"][value="都沒有"]').check();await page.locator('[name="faceCondition"][value="過敏"]').check();
    assert.equal(await page.locator('[name="faceCondition"][value="都沒有"]').isChecked(),false,'都沒有 is exclusive');
    await set('faceConditionDetail','對酒精過敏');await set('faceGoal','粉刺、毛孔');await page.locator('[name="note"]').fill('想安靜一點');
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('[data-step="3"] *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName+'.'+e.className)),[],'fits a phone');
    if(process.env.SHOTS)await page.addStyleTag({content:'.booking-header{display:none!important}'});
    await shot(page.locator('[data-intake="wax"]'),'手機-除毛詳細資料');await shot(page.locator('[data-intake="face"]'),'手機-做臉詳細資料');
    await next(page).click();assert.deepEqual(alerts,[]);assert.match(await page.locator('.summary').innerText(),/私密＋腋下（\+\$299 × 2，共 \$598）/);assert.equal(await page.locator('.summary img').count(),0);
    await page.locator('[data-submit]').click();await page.locator('.success.on').waitFor();
    const saved=await page.evaluate(()=>window.testWrites.find(w=>w.ref.collection==='bookings').data);
    for(const text of ['想安靜一點','[懷孕週數] 16 週','[除毛] 過往有除過毛的經驗嗎：有','[除毛] 是用哪一種除毛方式呢：熱蠟、刮毛刀','[除毛] 孕期有除過毛嗎（次數及日期）：有（2 次，最近 11/20）','[除毛] 有需要加購亮白軟膜嗎（私密/腋下）：私密＋腋下（+$299 × 2，共 $598）','[做臉] 近半年有微整/醫美嗎（部位）：有（雷射，兩頰）','[做臉] 有過敏/曬傷/傷口/服藥/懷孕嗎：過敏、懷孕（對酒精過敏）','[做臉] 最渴望調理的地方：粉刺、毛孔'])assert.ok(saved.note.includes(text),text+'\n'+saved.note);
    // 新欄位不能超出線上 Firestore rules 的清單。
    const allowed=fs.readFileSync(path.join(root,'firebase/firestore.rules'),'utf8').match(/function validPublicBookingCreate[\s\S]*?hasOnly\(\[([\s\S]*?)\]\)/)[1];
    for(const key of Object.keys(saved))assert.ok(allowed.includes(`'${key}'`),key);assert.ok(saved.note.length<=1000);

    // 2. LINE：顧客與店家都收到詳細資料，店家的備註不重複。
    const customer=line.lineCustomerText_(saved,{}),store=line.lineStoreDetailText_(saved);
    for(const text of [customer,store]){assert.match(text,/【除毛的詳細資料】\n▫過往有除過毛的經驗嗎：有/);assert.match(text,/▫有懷孕嗎（目前週數）：懷孕中，16 週/);assert.match(text,/【做臉的詳細資料】[\s\S]*▫最渴望調理的地方：粉刺、毛孔/);assert.doesNotMatch(text,/\[除毛\]|\[做臉\]/);assert.equal(text.split('是用哪一種除毛方式呢').length,2);}
    assert.match(store,/備註：\n\[性別\] 生理女\n想安靜一點/);
    for(const status of ['confirmed','cancelled'])assert.doesNotMatch(line.lineCustomerText_({...saved,status,rejectionReasonCode:'conflict'},{}),/詳細資料】/,'only the first notice carries the details');
    assert.doesNotMatch(line.lineCustomerText_({...saved,note:'沒有填'},{}),/詳細資料/);
    if(process.env.SHOTS)fs.writeFileSync(path.join(process.env.SHOTS,'line.txt'),customer+'\n\n======\n\n'+store);

    // 3. 男生除毛：沒有懷孕題，軟膜 $399；第一步已加購軟膜就只問部位。
    await page.goto('about:blank');await page.goto(origin+'/booking/');
    await page.locator('[data-booking-category="men"]').click();await page.locator('[data-booking-item="men-leg"]').click();await closeDialogs(page);await page.locator('[data-booking-addon-option]').check();
    await page.locator('[data-step="1"] [data-next]').click();await page.locator('[data-slot-time]:not([disabled])').last().click();await page.locator('[data-step="2"] [data-next]').click();await page.locator('[name="gender"]').selectOption('male');
    assert.deepEqual(await visible(page),['waxExperience','waxShaved','waxMask']);assert.match(await page.locator('[data-mask-note]').innerText(),/\+\$399，男士/);
    assert.deepEqual(await page.locator('[name="waxMask"] option').allTextContents(),['請選擇','私密','腋下','私密＋腋下']);
    await page.locator('[name="waxExperience"]').selectOption('沒有');await page.locator('[name="waxShaved"]').selectOption('有');await page.locator('[name="name"]').fill('測試');await page.locator('[name="phone"]').fill('0900000000');await page.locator('[name="birthday"]').fill('1990-01-01');await page.locator('[name="ok"]').check();
    for(const [area,text] of [['腋下',/腋下（\+\$399）/],['私密＋腋下',/\+\$399 × 2，共 \$798/]]){await page.locator('[name="waxMask"]').selectOption(area);await next(page).click();assert.match(await page.locator('.summary').innerText(),text);await page.locator('[data-step="4"] [data-prev]').click();}
    // 4. 小部位不問軟膜；臉部鬆筋填做臉；身體放鬆什麼都不問，可以直接下一步。
    await toForm(page,[['women','women-arm']],'male');assert.deepEqual(await visible(page),['waxExperience','waxShaved']);
    await toForm(page,[['face','face-all']],'male');assert.deepEqual(await visible(page),['faceExperience','faceClinic','faceCondition','faceGoal']);
    await toForm(page,[['cat-body','body-belly']],'male');assert.deepEqual(await visible(page),[]);await next(page).click();assert.equal(await page.locator('[data-step="4"].on').count(),1);
    await context.close();

    // 5. 後台：預約管理與顧客資料的視窗都看得到，上方五欄一列。
    const row={...saved,status:'pending_confirmation',preferredDate:'2099-01-05',ownerUid:'line_m'};
    const rows={'admins/admin':{loginName:'admin'},'settings/general':{},'memberProfiles/line_m':{uid:'line_m',lineName:'小花',fullName:'測試顧客'},'bookings/a':row,'bookings/b':{...row,preferredDate:'2099-02-05',note:'沒有詳細資料',customerPregnancy:'no'},'bookings/c':{...row,preferredDate:'2099-03-05',customerName:'沒填的人',customerPhone:'0911111111',note:''}};
    for(const [width,height,name] of [[1080,810,'iPad橫放'],[810,1080,'iPad直放'],[390,844,'手機']]){
      const admin=await open({viewport:{width,height}},rows),p=admin.page;
      await p.goto(origin+'/admin/#bookings');const quick=id=>p.locator(`[data-customer-quick="${id}"]`);await quick('a').waitFor({state:'attached'});
      const check=async modal=>{
        await modal.waitFor();const text=await modal.innerText();
        for(const want of [/除毛的詳細資料/,/2099-01-05 的預約填寫/,/懷孕中，16 週/,/對酒精過敏/,/做臉的詳細資料/])assert.match(text,want);
        assert.equal(await modal.locator('img').count(),0,'answers are escaped');
        const tops=new Set(await modal.locator('.admin-customer-contact article').evaluateAll(els=>els.map(e=>Math.round(e.getBoundingClientRect().top))));
        if(width>700)assert.equal(tops.size,1,'five fields share one row');
        assert.equal(await modal.locator('.admin-customer-dialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
      };
      const modal=p.locator('[data-admin-customer-modal]');
      await quick('a').evaluate(e=>e.click());await check(modal);await p.waitForTimeout(300);await shot(p,'後台-'+name);
      await p.locator('[data-customer-close]').click();
      await quick('b').evaluate(e=>e.click());await check(modal);await p.locator('[data-customer-close]').click();
      await quick('c').evaluate(e=>e.click());assert.match(await modal.innerText(),/還沒有填寫/);await p.locator('[data-customer-close]').click();
      // 顧客資料頁的 CUSTOMER HISTORY 視窗
      await p.evaluate(()=>[...document.querySelectorAll('.sidebar a')].find(a=>a.textContent.trim()==='顧客資料').click());const link=p.locator('[data-customer-rows] .admin-customer-link',{hasText:'測試顧客'}).first();await link.waitFor();await link.click();
      await check(p.locator('[data-customer-history-modal]'));await shot(p,'後台-顧客資料-'+name);
      await admin.context.close();
    }
    assert.deepEqual(errors,[]);assert.deepEqual(alerts,[]);
    console.log('PASS: waxing and facial details in the booking form, LINE notices and admin customer dialogs (390/810/1080px). Firebase mocked.');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exit(1);});
