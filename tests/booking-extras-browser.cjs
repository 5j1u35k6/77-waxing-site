const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const store=fs.readFileSync(path.join(root,'assets/service-catalog-store.js'),'utf8');
const catalogCtx=vm.createContext({});vm.runInContext(store.slice(store.indexOf('const serviceItem ='),store.indexOf('function ',store.indexOf('export const DEFAULT_CATALOG'))).replace('export const DEFAULT_CATALOG','globalThis.catalog'),catalogCtx);
const catalog=JSON.parse(JSON.stringify(catalogCtx.catalog));
// 惡意的加購名稱：確認第一步的加購清單會跳脫 HTML。
{const skinAddons=catalog.find(c=>c.key==='skin').groups.find(g=>g.kind==='addon');skinAddons.items.push({...skinAddons.items[0],id:'fixture-xss',name:'<img src=x onerror=alert(1)>',priceLabel:'<b>價格</b>'});}
let writes=[];
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://test');let route=url.pathname.replace(/^\/77-waxing-site/,'');
  if(route==='/booking/'){
    res.setHeader('Content-Type','text/html');res.end('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/assets/booking.css"><link rel="stylesheet" href="/assets/booking-core.css"><main id="app"><div id="booking" data-firebase-mounted="1"></div></main><script type="module" src="/assets/booking-core.js"></script><script src="/assets/booking-addons.js"></script>');return;
  }
  if(route==='/services/skin-care/'){
    res.setHeader('Content-Type','text/html');res.end('<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/assets/pages.css"><link rel="stylesheet" href="/assets/catalog.css"><main id="app"></main><script type="module" src="/assets/catalog-dynamic.js"></script>');return;
  }
  if(route==='/assets/service-catalog-store.js'){
    res.setHeader('Content-Type','text/javascript');res.end(`export const loadCatalog=async()=>${JSON.stringify(catalog)};export const publicCatalog=x=>x;export const watchCatalog=async()=>{};`);return;
  }
  if(route==='/assets/public-firebase.js'){
    res.setHeader('Content-Type','text/javascript');res.end('export const getPublicFirebase=()=>({app:{},auth:{currentUser:{uid:"mock-member"}},db:{}})');return;
  }
  const file=path.resolve(root,'.'+route);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));
});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000}}),errors=[],alerts=[];
    // 固定在台北 12/10 09:40：當天 10:10 以前的時段反灰（至少提前 30 分鐘）。
    await context.clock.setFixedTime(new Date('2026-12-10T09:40:00+08:00'));
    await context.route('https://www.gstatic.com/firebasejs/**',route=>route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:route.request().url().includes('firebase-auth')?'export const signInAnonymously=async()=>({user:{uid:"mock-member"}});':`export const collection=(_db,name)=>({collection:name});export const doc=(arg,id)=>({id:id||'mock-booking',collection:arg.collection});export const getDocsFromServer=async()=>({docs:[],forEach:()=>{}});export const query=(...args)=>args;export const where=(...args)=>args;export const serverTimestamp=()=>({seconds:123});export const runTransaction=async(_db,fn)=>fn({get:async()=>({exists:()=>false}),set:(ref,data)=>{window.testWrites??=[];window.testWrites.push({ref,data});}});`}));
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{alerts.push(d.message());d.dismiss();});
    await page.goto(origin+'/booking/');
    const items=page.locator('[data-step="1"] [data-booking-item]');
    assert.equal(await page.locator('[data-booking-duration]').isHidden(),true,'no total before any service is picked');
    assert.ok(JSON.parse(await page.evaluate(()=>localStorage.getItem('77waxing-booking-catalog-v1'))).length,'catalog cached for the next visit');
    // 只選小部位：不能加購；加選主部位後才出現加購。
    await page.locator('[data-booking-item="women-detail"]').click();await page.locator('.care-close').click();
    assert.equal(await page.locator('[data-addon-small-note]').isVisible(),true);assert.equal(await page.locator('[data-booking-addon-option]').count(),0,'small areas alone cannot add on');
    await page.locator('[data-booking-item="women-underarm"]').click();await page.locator('.care-close').click();
    assert.equal(await page.locator('[data-booking-addon-option]').count(),0);
    await page.locator('[data-booking-item="women-leg--full"]').click();await page.locator('.care-close').click();
    assert.equal(await page.locator('[data-booking-addon-option]').count(),3,'a main area unlocks the add-ons');assert.equal(await page.locator('[data-addon-small-note]').count(),0);
    await page.locator('[data-booking-addon-option]').first().check();
    await page.locator('[data-booking-item="women-leg--full"]').click();
    assert.equal(await page.locator('[data-booking-addon-option]').count(),0,'removing the main area drops the add-ons');
    await page.locator('[data-booking-item="women-detail"]').click();await page.locator('[data-booking-item="women-underarm"]').click();
    assert.equal(await page.locator('[data-booking-duration]').isHidden(),true);
    // 「全腿 / 半腿」拆成兩個擇一的選項：選半腿會取消全腿。
    assert.equal(await page.locator('[data-booking-item="women-leg--full"] b').textContent(),'全腿');
    assert.equal(await page.locator('[data-booking-item="women-leg--half"] b').textContent(),'半腿');
    await page.locator('[data-booking-item="women-leg--full"]').click();await page.locator('.care-close').click();
    await page.locator('[data-booking-item="women-leg--half"]').click();await page.locator('.care-close').click();
    assert.equal(await page.locator('[data-booking-item="women-leg--full"]').getAttribute('aria-pressed'),'false','全腿 and 半腿 are exclusive');
    assert.equal(await page.locator('[data-booking-item="women-leg--half"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-booking-item="women-leg--half"]').click();
    await page.locator('[data-booking-item="women-leg--full"]').click();await page.locator('.care-close').click();
    await page.locator('[data-booking-item="women-arm--full"]').click();await page.locator('.care-close').click();
    const durations=await page.evaluate(()=>window.__77_SERVICE_CATALOG__[0].groups.filter(g=>g.kind!=='addon').flatMap(g=>g.items).slice(0,2).map(i=>i.durationMinutes));
    assert.equal(await page.locator('[data-booking-duration]').textContent(),'已選 2 個項目｜施作約 '+(durations[0]+durations[1])+' 分鐘');
    // 換到另一個分類：剛剛選的保留，再加選一項。
    await page.locator('[data-booking-category="skin"]').click();
    assert.equal(await page.locator('[data-booking-category="women"] [data-pick-count]').textContent(),'2');
    await page.locator('[data-booking-item="skin-massage-basic"]').click();await page.locator('.care-close').click();
    assert.equal(await page.locator('[data-booking-duration]').textContent(),'已選 3 個項目｜施作約 '+(durations[0]+durations[1]+70)+' 分鐘');
    // 加購在第一步，時間一起算。
    const addonPanel=page.locator('[data-booking-addon-step]');
    assert.doesNotMatch(await addonPanel.innerHTML(),/<img|<b>價格/);assert.match(await addonPanel.innerHTML(),/&lt;img/);
    await addonPanel.locator('[data-addon-key="skin::skin-addon-head"]').check();
    const total=durations[0]+durations[1]+70+15;
    assert.equal(await page.locator('[data-booking-duration]').textContent(),'已選 3 個項目＋1 個加購｜施作約 '+total+' 分鐘');
    assert.equal(await page.locator('[data-booking-care] details.care-reminder').count(),2,'one care reminder per category');
    if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/step1.png',fullPage:true});
    await page.locator('[data-step="1"] [data-next]').click();
    await page.locator('[data-slot-time="10:30"]').first().waitFor();
    const early=page.locator('[data-slot-time="10:00"]');
    assert.equal(await early.count(),1,'same-day slots too soon are still shown');assert.equal(await early.isDisabled(),true,'…but greyed out');assert.match(await early.getAttribute('class'),/\bpast\b/);
    assert.equal(await page.locator('[data-slot-time="08:00"]').isDisabled(),true);
    // 頁面放著不動 40 分鐘後回來：時段要依現在時間重新反灰，選過的也要清掉。
    await page.locator('[data-slot-time="10:30"]').first().click();
    await context.clock.setFixedTime(new Date('2026-12-10T10:20:00+08:00'));
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    assert.equal(await page.locator('[data-slot-time="10:30"]').first().isDisabled(),true,'stale page re-greys slots that are now too soon');
    assert.equal(await page.locator('.slot.pick').count(),0,'a pick that became too soon is cleared');
    assert.equal(await page.locator('[data-slot-time="11:00"]').first().isDisabled(),false);
    await context.clock.setFixedTime(new Date('2026-12-10T09:40:00+08:00'));
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('[data-slot-time="10:30"]').first().click();await page.locator('[data-step="2"] [data-next]').click();
    for(const [name,value] of [['name','功能測試'],['phone','0900000000'],['birthday','2001-07-28']])await page.locator('[name="'+name+'"]').fill(value);
    await page.locator('[name="ok"]').check();
    assert.equal(await page.locator('[data-female-health]').isHidden(),true,'health questions stay hidden until 生理女 is picked');
    await page.locator('[name="gender"]').selectOption('female');
    assert.equal(await page.locator('[data-female-health]').isVisible(),true);
    await page.locator('[name="transferLast5"]').pressSequentially('12a345678');
    assert.equal(await page.locator('[name="transferLast5"]').inputValue(),'12345','only five digits are kept');
    await page.locator('[name="transferLast5"]').fill('123');await page.locator('[data-step="3"] [data-next]').click();
    assert.match(alerts.pop()||'',/後五碼/);
    await page.locator('[name="transferLast5"]').fill('12345');await page.locator('[data-step="3"] [data-next]').click();
    assert.match(alerts.pop()||'',/懷孕/,'female customers must answer the pregnancy and period questions');
    await page.locator('[name="pregnancy"]').selectOption('no');await page.locator('[name="periodOnDay"]').selectOption('maybe');await page.locator('[name="lastPeriod"]').fill('2026-11-20');
    if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/step3.png',fullPage:true});
    await page.locator('[data-step="3"] [data-next]').click();
    const summary=await page.locator('.summary').innerText();
    for(const text of ['12345','沒有懷孕','可能會','2026-11-20'])assert.match(summary,new RegExp(text));
    const rules=await page.locator('[data-deposit-rules]').innerText();for(const text of [/NT\$1000/,/多退少補/,/6 小時/,/晚上 10 點後才預約隔天的，請在 1 小時內/,/自動取消/,/都可以退/])assert.match(rules,text);
    if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/step4.png',fullPage:true});
    await page.locator('[data-submit]').click();await page.locator('.success.on').waitFor();
    const booking=await page.evaluate(()=>window.testWrites.find(row=>row.ref.collection==='bookings').data);
    assert.equal(booking.preferredDate,'2026-12-10');assert.equal(booking.preferredTime,'10:30');assert.equal(booking.durationMinutes,total);
    assert.match(booking.serviceName,/^女性熱蠟｜全腿 \+ 全手、肌膚管理｜/);assert.match(booking.note,/\[加購項目\] 頭刮肩頸加強/);
    assert.equal(booking.transferLast5,'12345');assert.equal(booking.customerPregnancy,'no');assert.equal(booking.customerPeriodOnDay,'maybe');assert.equal(booking.customerLastPeriodDate,'2026-11-20');
    assert.match(await page.locator('[data-success-duration]').textContent(),/施作約 \d+ 分鐘/);
    await page.setViewportSize({width:390,height:844});await page.goto(origin+'/booking/');await items.nth(0).click();await page.locator('.care-close').click();
    await page.locator('[data-step="1"] [data-next]').click();await page.locator('[data-slot-time="10:30"]').first().click();await page.locator('[data-step="2"] [data-next]').click();
    await page.locator('[name="gender"]').selectOption('female');
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('[data-step="3"] *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName+'.'+e.className)),[],'contact step fits a phone screen');
    if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/mobile.png',fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('PASS: booking total duration, female pregnancy/period questions and transfer last-5 digits at 1440/390px. Firebase mocked; no real bookings.');
  } finally { await browser.close(); server.close(); }
})().catch(error=>{console.error(error);process.exit(1);});
