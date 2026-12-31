// 後台預約管理（分頁、縮小按鈕）、編輯預約時間、服務分類：用假的 Firebase 在瀏覽器裡實際操作。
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
const rows={'admins/admin':{loginName:'admin'},'settings/general':{}};
const names=['林小姐','陳小姐','王小姐','張先生','李小姐'],statuses=['pending_confirmation','pending_payment','confirmed'];
const add=(id,date,time,slots,extra)=>{const [h,m]=time.split(':').map(Number),lockTimes=Array.from({length:slots},(_,i)=>{const t=h*60+m+i*30;return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')}),lockIds=lockTimes.map(t=>date+'_'+t.replace(':',''));rows['bookings/'+id]={preferredDate:date,preferredTime:time,lockTimes,lockIds,durationMinutes:slots*30,bufferMinutes:0,customerPhone:'0900000000',serviceName:'女士熱蠟｜比基尼',isFirstVisit:true,...extra};lockIds.forEach((l,i)=>rows['availabilityLocks/'+l]={bookingId:id,date,time:lockTimes[i],state:'confirmed'})};
for(let i=0;i<23;i++)add('f'+i,`2099-01-${String(i+2).padStart(2,'0')}`,'14:00',3,{customerName:names[i%5],status:statuses[i%3],isFirstVisit:i%2===0,serviceName:i%4?'女士熱蠟｜比基尼':'女士熱蠟｜全腿 + 腋下、肌膚管理｜CICA 深層修復',customerPhone:'09000000'+String(i).padStart(2,'0')});
add('edit','2099-01-01','14:00',3,{customerName:'測試顧客',status:'confirmed'});add('near','2099-01-01','12:30',2,{customerName:'前一位',status:'confirmed'});add('past','2020-01-01','14:00',3,{customerName:'過去顧客',status:'completed',ownerUid:'line_m',customerPhone:'0911222333'});rows['memberProfiles/line_m']={uid:'line_m',displayName:'小花花',fullName:'王小明'};
(async()=>{
  // 首頁五類，加上三個後台另外建立的分類和一個新分類。
  const SITE_PRICES=['女士熱蠟','男士熱蠟','肌膚管理','臉部鬆筋','身體保養'].map(k=>({k,g:['主部位','小部位','加購'].map((h,i)=>({h,r:Array.from({length:4},(_,j)=>[`${k}${h}${j+1}`,'',`${i+1},${j}99`])}))}));
  const category=(key,name,groups)=>({key,slug:key,name,en:'TEST',enabled:true,notes:[],groups});
  const groupsOf=site=>site.g.map((g,i)=>({id:'g'+i,title:g.h,kind:'main',items:g.r.map((r,j)=>({id:`i${i}-${j}`,name:r[0],durationMinutes:90,priceLabel:'$'+r[2]}))}));
  rows['services/catalog-main']={categories:[...['women','men','skin','face','bust'].map((key,i)=>category(key,SITE_PRICES[i].k,groupsOf(SITE_PRICES[i]))),...[['cat-mu5773d2-br28n','臉部保養'],['cat-mu9lwcd4-6dpw8','臉部放鬆'],['cat-muc3atzf-uiczz','身體放鬆'],['cat-new','新分類']].map(([key,name])=>category(key,name,groupsOf(SITE_PRICES[4])))]};
  {const cats=rows['services/catalog-main'].categories,by=key=>cats.find(c=>c.key===key);by('face').notes=['鬆筋加購 3D 提亮 $399','＊其他說明'];Object.assign(by('women').groups[0].items[0],{description:'說明<img src=x onerror=alert(1)>',durationLabel:'75 分鐘'});Object.assign(by('women').groups[1].items[0],{description:'敏感肌不適用',durationMinutes:30});by('women').groups[2].items[0].durationMinutes=0;by('cat-mu9lwcd4-6dpw8').groups.push({id:'x',title:'臉部鬆筋加購',kind:'addon',items:[{id:'y',name:'3D提亮更新',durationMinutes:0,priceLabel:'$399'}]});}
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})});
  try{
    const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:process.env.SHOTS?2:1}),errors=[];
    await context.addInitScript(data=>{window.mockRows=data},rows);
    await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
    const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
    const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')})};
    await page.goto(`http://127.0.0.1:${server.address().port}/admin/`);
    // 左側選單：沒在用時收合，移上去才展開；展開時內容不能跳動。
    const bar=page.locator('.sidebar'),barWidth=()=>bar.evaluate(el=>Math.round(el.getBoundingClientRect().width)),dashLeft=()=>page.locator('.dash').evaluate(el=>el.getBoundingClientRect().left);
    await bar.waitFor();await page.mouse.move(700,400);await page.waitForTimeout(1200);
    assert.equal(await barWidth(),64);const left=await dashLeft();await shot('選單-收合');
    await bar.locator('a',{hasText:'顧客資料'}).hover();await page.waitForTimeout(350);
    assert.equal(await barWidth(),220);assert.equal(await dashLeft(),left);await shot('選單-展開');
    await page.mouse.move(700,400);await page.waitForTimeout(350);assert.equal(await barWidth(),64);
    await page.keyboard.press('Tab');await page.waitForTimeout(350);assert.equal(await barWidth(),220,'keyboard focus opens the menu');
    await page.keyboard.press('Escape');await page.waitForTimeout(350);assert.equal(await barWidth(),64);
    await page.locator('.sidebar a',{hasText:'預約管理'}).click();
    const tr=page.locator('[data-admin-rows] tr');
    await page.locator('[data-booking-edit="edit"]').waitFor();
    assert.equal(await tr.count(),10);
    assert.match(await page.locator('[data-booking-pager]').innerText(),/第 1–10 筆，共 25 筆/);
    await page.locator('.admin-delete-record').nth(9).waitFor();
    const heights=await page.locator('.adminacts').evaluateAll(cells=>cells.map(cell=>new Set([...cell.querySelectorAll('button')].map(b=>b.offsetTop)).size));
    assert.ok(heights.every(n=>n===1),'action buttons stay on one line');
    assert.ok(await page.locator('.admin-table-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth),'every action button is visible at 1280 without scrolling');
    await page.waitForTimeout(900);await shot('預約管理');
    await page.locator('[data-booking-page="3"]').first().click();assert.equal(await tr.count(),5);
    await page.locator('[data-booking-filter="past"]').click();assert.equal(await tr.count(),1);
    // 會員自己確認過的全名和預約姓名分開顯示。
    await page.locator('[data-customer-quick="past"]').click();await page.locator('[data-customer-full-name]').getByText('王小明').waitFor();await shot('顧客視窗-會員全名');
    assert.match(await page.locator('.admin-customer-dialog:visible').innerText(),/過去顧客/);await page.locator('[data-customer-close]').click();
    await page.locator('[data-booking-filter="upcoming"]').click();
    // 14:00 起 1.5 小時 → 提早半小時、縮短成 1 小時；再早就撞到 12:30–13:30 的預約。
    await page.locator('[data-booking-edit="edit"]').click();
    const step=(name,dir)=>page.locator(`[data-editor-step="${name}"][data-step="${dir}"]`);
    const range=page.locator('[data-editor-range]'),save=page.locator('[data-editor-save]');
    await step('start',-1).click();await step('slots',-1).click();
    assert.match(await range.innerText(),/原本 14:00–15:30，改成 13:30–14:30/);await shot('編輯預約時間');
    await step('start',-1).click();assert.match(await range.innerText(),/13:00 已經有其他預約/);assert.equal(await save.isDisabled(),true);await shot('編輯預約-撞到其他預約');
    await step('start',1).click();await save.click();
    await page.waitForFunction(()=>window.mockRows['bookings/edit'].preferredTime==='13:30');
    const saved=await page.evaluate(()=>window.mockRows['bookings/edit']);
    assert.deepEqual([saved.lockTimes,saved.durationMinutes,saved.slotEnd],[['13:30','14:00'],60,'14:30']);
    assert.equal(await page.evaluate(()=>Boolean(window.mockRows['availabilityLocks/2099-01-01_1430'])),false);
    await page.locator('[data-booking-editor-modal]').waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.querySelector('[data-booking-id="edit"] .admin-time-range')?.textContent.includes('13:30–14:30'));
    // 服務管理：分類列
    await page.locator('.sidebar a',{hasText:'服務管理'}).click();
    const cards=page.locator('.catalog-category-card'),tabs=page.locator('[data-category-tab]');
    await page.waitForFunction(()=>document.querySelectorAll('.catalog-category-card').length===10);
    assert.deepEqual(await tabs.allInnerTexts(),['全部','女士熱蠟','男士熱蠟','肌膚管理','臉部鬆筋','身體保養','新分類']);
    for(const [i,names] of [[3,['肌膚管理','臉部保養']],[4,['臉部鬆筋','臉部放鬆']],[5,['身體保養','身體放鬆']],[6,['新分類']]]){await tabs.nth(i).click();assert.deepEqual(await cards.locator('h4').evaluateAll(els=>els.map(el=>el.firstChild.textContent)),names);assert.equal(await page.locator('.catalog-extra-badge').count(),i<6?1:0);if(i===3)await shot('服務管理-五類');}
    await tabs.first().click();
    await shot('服務管理');
    await tabs.nth(2).click();assert.equal(await cards.count(),1);
    assert.equal(await cards.locator('h4').innerText(),await tabs.nth(2).innerText());await shot('服務管理-單一分類');
    // 只留首頁五類：重複的三類隱藏、加購搬進臉部鬆筋，價格和施作時間不變；整理完按鈕消失。
    page.on('dialog',dialog=>dialog.accept());
    const mainBefore=await page.evaluate(()=>JSON.stringify(window.mockRows['services/catalog-main'].categories.slice(0,3).map(c=>c.groups.map(g=>g.items.map(i=>[i.name,i.priceLabel,i.durationMinutes])))));
    await page.locator('[data-merge-categories]').click();
    await page.waitForFunction(()=>window.mockRows['services/catalog-main'].categories.filter(c=>c.enabled===false).length===3&&!document.querySelector('[data-merge-categories]')&&document.querySelector('[data-catalog-admin-busy]')?.hidden);
    const cats=await page.evaluate(()=>window.mockRows['services/catalog-main'].categories),by=key=>cats.find(c=>c.key===key);
    assert.deepEqual(cats.filter(c=>c.enabled!==false).map(c=>c.key),['women','men','skin','face','bust','cat-new']);
    assert.equal(JSON.stringify(cats.slice(0,3).map(c=>c.groups.map(g=>g.items.map(i=>[i.name,i.priceLabel,i.durationMinutes])))),mainBefore);
    assert.deepEqual(by('face').groups.at(-1).items.map(i=>[i.name,i.priceLabel,i.durationMinutes]),[['3D提亮更新','$399',0]]);
    assert.deepEqual(by('face').notes,['＊其他說明']);assert.equal(by('cat-mu9lwcd4-6dpw8').groups.length,4,'hidden categories keep their data');
    // 後台改價、刪除、新增項目後，首頁看到的就是新的價目。
    await tabs.nth(1).click();
    const women=page.locator('[data-category="women"]');
    await women.locator('[data-edit-item]').first().click();await page.locator('.catalog-admin-form [name="priceLabel"]').fill('1888');await page.locator('[data-modal-submit]').click();
    await page.waitForFunction(()=>window.mockRows['services/catalog-main'].categories[0].groups[0].items[0].priceLabel==='1888'&&document.querySelector('[data-catalog-admin-busy]').hidden);
    await women.locator('[data-delete-item]').nth(1).click();
    await page.waitForFunction(()=>window.mockRows['services/catalog-main'].categories[0].groups[0].items.length===3&&document.querySelector('[data-catalog-admin-busy]').hidden);
    await women.locator('[data-add-item]').first().click();await page.locator('.catalog-admin-form [name="name"]').fill('新項目');await page.locator('.catalog-admin-form [name="priceLabel"]').fill('$2500');await page.locator('[data-modal-submit]').click();
    await page.waitForFunction(()=>window.mockRows['services/catalog-main'].categories[0].groups[0].items.length===4&&document.querySelector('[data-catalog-admin-busy]').hidden);
    // 首頁介紹：改文字、改時間、新增分類，首頁卡片都跟著變。
    const idle=()=>page.waitForFunction(()=>document.querySelector('[data-catalog-admin-busy]').hidden&&document.querySelector('[data-catalog-admin-modal]').hidden);
    const field=name=>page.locator(`.catalog-admin-form [name="${name}"]`),submit=()=>page.locator('[data-modal-submit]').click();
    await women.locator('[data-home-card="wax"]').click();assert.equal(await field('title').inputValue(),'熱蠟');
    await field('summary').fill('新的熱蠟介紹<img src=x onerror=alert(1)>');await field('who').fill('');await shot('首頁介紹');await submit();
    await page.waitForFunction(()=>window.mockRows['services/home-cards']);await idle();
    assert.deepEqual(await page.evaluate(()=>window.mockRows['services/home-cards'].cards),{wax:{summary:'新的熱蠟介紹<img src=x onerror=alert(1)>',who:''}},'only changed fields are stored');
    await tabs.first().click();await page.locator('[data-home-card="intimate"]').click();await field('what').fill('私密新內容');await submit();
    await page.waitForFunction(()=>window.mockRows['services/home-cards'].cards.intimate);await idle();
    assert.deepEqual(await page.evaluate(()=>Object.keys(window.mockRows['services/home-cards'].cards)),['wax','intimate']);
    await tabs.nth(4).click();await page.locator('[data-category="face"] [data-edit-item]').first().click();await field('durationLabel').fill('80 分鐘');await submit();
    await page.waitForFunction(()=>window.mockRows['services/catalog-main'].categories[3].groups[0].items[0].durationLabel==='80 分鐘');await idle();
    await page.locator('[data-add-category]').click();await field('name').fill('頭皮保養');await field('slug').fill('scalp');await field('intro').fill('頭皮的一句介紹');await submit();
    await page.waitForFunction(()=>window.mockRows['services/catalog-main'].categories.some(c=>c.name==='頭皮保養'));await idle();
    // 刪掉身體保養、重新開放身體放鬆：不算重複，首頁由身體放鬆接手。
    await tabs.first().click();await page.locator('[data-category="bust"] [data-delete-category]').click();
    await page.waitForFunction(()=>!window.mockRows['services/catalog-main'].categories.some(c=>c.key==='bust'));await idle();
    await page.locator('[data-category="cat-muc3atzf-uiczz"] [data-category-toggle]').check();
    await page.waitForFunction(()=>window.mockRows['services/catalog-main'].categories.find(c=>c.key==='cat-muc3atzf-uiczz').enabled);await idle();
    assert.equal(await page.locator('[data-merge-categories]').count(),0);assert.equal(await page.locator('[data-category="cat-muc3atzf-uiczz"] [data-home-card="bust"]').count(),1);
    const live=await page.evaluate(()=>window.mockRows);
    for(const fail of [false,true]){
      const homeContext=await browser.newContext({viewport:{width:390,height:850},reducedMotion:'reduce',deviceScaleFactor:process.env.SHOTS?2:1});
      await homeContext.addInitScript(data=>{window.mockRows=data;sessionStorage.setItem('77waxing-intro-seen','1');localStorage.setItem('77-launch-cover',new Date().toLocaleDateString('en-CA'))},live);
      await homeContext.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(fail||!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
      const home=await homeContext.newPage();home.setDefaultTimeout(8000);home.on('pageerror',e=>errors.push('home: '+e.message));
      await home.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'domcontentloaded'});
      const openPrice=async key=>{await home.locator(`[data-price="${key}"]`).evaluate(a=>{a.closest('details').open=true;a.click()});};
      await home.locator('#services').scrollIntoViewIfNeeded();
      await openPrice('women');const body=home.locator('#pmBody');
      const titles=()=>home.locator('#svc details b').allInnerTexts();
      if(fail)assert.deepEqual(await titles(),['熱蠟','肌膚管理','臉部鬆筋','身體放鬆','私密保養']);
      if(fail){await home.waitForFunction(()=>document.querySelector('#pmBody').textContent.includes('價目暫時載入不了'));await homeContext.close();continue;}
      await body.locator('.pc-r').first().waitFor();
      const text=await body.innerText();
      await home.waitForFunction(()=>document.querySelectorAll('#svc details').length===7);
      assert.deepEqual(await titles(),['熱蠟','肌膚管理','臉部鬆筋','身體放鬆','新分類','頭皮保養','私密保養']);
      const card=id=>home.locator(`[data-card="${id}"]`).evaluate(el=>el.textContent);
      const wax=await card('wax');assert.match(wax,/新的熱蠟介紹<img/);assert.doesNotMatch(wax,/適合誰/);assert.match(wax,/大約多久/);assert.equal(await home.locator('#svc img').count(),0);
      assert.match(await card('face'),/臉部鬆筋主部位1：80 分鐘/);assert.match(await card('intimate'),/私密新內容/);
      assert.match(await home.locator('#svc').innerText(),/頭皮的一句介紹/);
      if(process.env.SHOTS){await home.locator('.pm-back').click();for(const theme of ['light','dark']){await home.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});await home.locator('#services').evaluate(el=>{el.classList.add('in');el.querySelector('[data-card="face"]').open=true});await home.locator('#services').screenshot({path:path.join(process.env.SHOTS,`首頁服務-${theme}.png`)});}await openPrice('women');await body.locator('.pc-r').first().waitFor();}
      assert.match(text,/\$1,888/);assert.match(text,/75 分鐘/);assert.match(text,/新項目/);assert.match(text,/\$2,500/);
      assert.doesNotMatch(text,/女士熱蠟主部位2|約 90 分鐘/);assert.equal(await body.locator('.warn').innerText(),'敏感肌不適用');assert.equal(await body.locator('img').count(),0);
      if(process.env.SHOTS){await home.waitForTimeout(600);await home.screenshot({path:path.join(process.env.SHOTS,'首頁價目.png')});}
      await home.locator('.pm-back').click();assert.equal(await home.locator('#pm').isHidden(),true);
      await openPrice('face');await body.locator('.pc-r').first().waitFor();assert.match(await body.innerText(),/臉部鬆筋加購[\s\S]*3D提亮更新[\s\S]*\$399/);
      await home.keyboard.press('Escape');assert.equal(await home.locator('#pm').isHidden(),true);
      await homeContext.close();
    }
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:850});await tabs.first().click();
      await page.evaluate(()=>scrollTo(0,2500));await page.waitForTimeout(900);
      assert.ok(Math.abs(await page.locator('.catalog-category-tabs').evaluate(el=>el.getBoundingClientRect().top))<2,'tabs stay on top while scrolling at '+width);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways page scroll at '+width);
      await shot('服務管理-捲動-'+width);
      await tabs.nth(1).click();await page.waitForTimeout(900);const top=await cards.first().evaluate(el=>el.getBoundingClientRect().top);assert.ok(top>=0&&top<400,`category starts in view at ${width}: ${top}`);
    }
    // 手機：只留目前頁面和選單鈕，選好頁面自動收合。
    const visible=()=>bar.locator('a').evaluateAll(links=>links.filter(a=>a.offsetParent).map(a=>a.textContent.trim()));
    await page.evaluate(()=>scrollTo(0,0));assert.deepEqual(await visible(),['服務管理']);await shot('選單-手機收合');
    await page.locator('[data-admin-menu-toggle]').click();assert.equal((await visible()).length,10);await shot('選單-手機展開');
    await bar.locator('a',{hasText:'預約管理'}).click();await page.waitForTimeout(300);assert.deepEqual(await visible(),['預約管理']);await shot('預約管理-手機');
    await bar.locator('a',{hasText:'預約管理'}).click();assert.equal((await visible()).length,10);await page.keyboard.press('Escape');
    await page.locator('[data-booking-edit="edit"]').evaluate(b=>b.click());await range.waitFor();await shot('編輯預約時間-手機');
    // 平板（觸控、沒有滑鼠）：用選單鈕展開，選好頁面收合。
    {
      const tablet=await browser.newContext({viewport:{width:1100,height:760},isMobile:true,hasTouch:true});
      await tablet.addInitScript(data=>{window.mockRows=data},rows);
      await tablet.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(!url.includes('gstatic.com/firebasejs'))return route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
      const pad=await tablet.newPage();pad.on('pageerror',e=>errors.push(e.message));await pad.goto(page.url().split('#')[0]);
      const side=pad.locator('.sidebar'),width=async()=>{await pad.waitForTimeout(350);return side.evaluate(el=>Math.round(el.getBoundingClientRect().width))};
      await side.waitFor();await pad.waitForTimeout(900);assert.equal(await width(),64);
      await pad.locator('[data-admin-menu-toggle]').tap();assert.equal(await width(),220);
      await side.locator('a',{hasText:'顧客資料'}).tap();assert.equal(await width(),64);assert.match(pad.url(),/#customers$/);
      await pad.locator('[data-admin-menu-toggle]').tap();assert.equal(await width(),220);await pad.touchscreen.tap(800,500);assert.equal(await width(),64);
      await tablet.close();
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: admin bookings paging, one-line actions, time/length editing and service category tabs.');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
