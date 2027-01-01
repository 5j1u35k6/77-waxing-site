const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const store=fs.readFileSync(path.join(root,'assets/service-catalog-store.js'),'utf8');
const catalogCtx=vm.createContext({});vm.runInContext(store.slice(store.indexOf('const serviceItem ='),store.indexOf('function ',store.indexOf('export const DEFAULT_CATALOG'))).replace('export const DEFAULT_CATALOG','globalThis.catalog').replace(/export\s*$/,''),catalogCtx);
const catalog=JSON.parse(JSON.stringify(catalogCtx.catalog));
// 惡意的加購名稱：確認第一步的加購清單會跳脫 HTML。
{const skinAddons=catalog.find(c=>c.key==='skin').groups.find(g=>g.kind==='addon');skinAddons.items.push({...skinAddons.items[0],id:'fixture-xss',name:'<img src=x onerror=alert(1)>',priceLabel:'<b>價格</b>'});}
let writes=[];
// 除毛／做臉詳細資料：每一題選第一個答案。完整檢查在 booking-intake-browser.cjs。
const fillIntake=async page=>{for(let i=0;i<12;i++){const todo=await page.evaluate(()=>{const el=[...document.querySelectorAll('[data-step="3"] [data-intake] select,[data-step="3"] [data-intake] input:not([type=checkbox])')].find(e=>e.offsetParent&&!e.value&&e.name!=='faceConditionDetail');return el&&{name:el.name,select:el.tagName==='SELECT'}});if(!todo)break;const field=page.locator('[data-intake] [name="'+todo.name+'"]');if(todo.select)await field.selectOption({index:1});else await field.fill('測試');}const none=page.locator('[name="faceCondition"][value="都沒有"]');if(await none.isVisible())await none.check();};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://test');let route=url.pathname;
  if(route==='/booking/'){
    res.setHeader('Content-Type','text/html');res.end('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/assets/booking.css"><link rel="stylesheet" href="/assets/booking-core.css"><main id="app"><div id="booking" data-firebase-mounted="1"></div></main><script type="module" src="/assets/booking-core.js"></script><script src="/assets/booking-addons.js"></script>');return;
  }
  if(route==='/services/skin-care/'){
    res.setHeader('Content-Type','text/html');res.end('<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/assets/pages.css"><link rel="stylesheet" href="/assets/catalog.css"><main id="app"></main><script type="module" src="/assets/catalog-dynamic.js"></script>');return;
  }
  if(route==='/assets/service-catalog-store.js'){
    res.setHeader('Content-Type','text/javascript');res.end(`export const loadCatalog=async()=>${JSON.stringify(catalog)};export const normalizeDurationMinutes=v=>Number.isFinite(Number(v))&&v!==null&&v!==""?Number(v):90;export const publicCatalog=x=>x;export const watchCatalog=async()=>{};`);return;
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
    // 固定在台北 12/10 09:40：當天 10:10 以前的時段不顯示（至少提前 30 分鐘）。
    await context.clock.setFixedTime(new Date('2026-12-10T09:40:00+08:00'));
    await context.route('https://www.gstatic.com/firebasejs/**',route=>route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:route.request().url().includes('firebase-auth')?'export const signInAnonymously=async()=>({user:{uid:"mock-member"}});':`export const collection=(_db,name)=>({collection:name});export const doc=(arg,id)=>({id:id||'mock-booking',collection:arg.collection});export const getDocsFromServer=async()=>({docs:[],forEach:()=>{}});export const getDocFromServer=async()=>({exists:()=>false,data:()=>undefined});export const query=(...args)=>args;export const where=(...args)=>args;export const documentId=()=>'__id__';export const onSnapshot=(_ref,cb)=>{setTimeout(()=>cb({docs:[],forEach:()=>{},exists:()=>false,data:()=>undefined}),0);return()=>{}};export const serverTimestamp=()=>({seconds:123});export const runTransaction=async(_db,fn)=>fn({get:async()=>({exists:()=>false}),set:(ref,data)=>{window.testWrites??=[];window.testWrites.push({ref,data});}});`}));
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
    assert.equal(await early.count(),0,'same-day slots too soon are not shown');
    assert.equal(await page.locator('[data-slot-time="08:00"]').count(),0);
    // 頁面放著不動 40 分鐘後回來：時段要依現在時間重新整理，選過的也要清掉。
    await page.locator('[data-slot-time="10:30"]').first().click();
    await context.clock.setFixedTime(new Date('2026-12-10T10:20:00+08:00'));
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    assert.equal(await page.locator('[data-slot-time="10:30"]').count(),0,'a stale page drops slots that are now too soon');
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
    assert.equal(await page.locator('[name="transferLast5"]').count(),0,'transfer digits are no longer asked');
    assert.equal(await page.locator('[name="periodOnDay"]').count(),0);
    assert.equal(await page.locator('[data-last-period]').isHidden(),true,'period date is only for female intimate-area services');
    const next3=page.locator('[data-step="3"] [data-next]');
    await next3.click();assert.match(alerts.pop()||'',/懷孕/);
    await page.locator('[name="pregnancy"]').selectOption('yes');await next3.click();
    assert.match(alerts.pop()||'',/懷孕週數/,'pregnant customers must give the weeks');
    await page.locator('[name="pregnancyWeeks"]').fill('43');await next3.click();assert.match(alerts.pop()||'',/懷孕週數/);
    await page.locator('[name="pregnancyWeeks"]').fill('39');assert.equal(await page.locator('[data-weeks-hint]').isVisible(),true);
    await page.locator('[name="pregnancyWeeks"]').fill('12');assert.equal(await page.locator('[data-weeks-hint]').isHidden(),true);
    await fillIntake(page);
    if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/step3.png',fullPage:true});
    await page.locator('[data-step="3"] [data-next]').click();
    const summary=await page.locator('.summary').innerText();
    for(const text of ['懷孕中','12 週'])assert.match(summary,new RegExp(text));
    assert.match(await page.locator('[data-before-visit]').innerText(),/把這段時間，留給自己[\s\S]*48 小時前用 LINE/);
    const rules=await page.locator('[data-deposit-rules]').innerText();for(const text of [/NT\$1000/,/多退少補/,/6 小時/,/晚上 10 點後才預約隔天的，請在 1 小時內/,/自動取消/,/都可以退/])assert.match(rules,text);
    if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/step4.png',fullPage:true});
    await page.locator('[data-submit]').click();await page.locator('.success.on').waitFor();
    const booking=await page.evaluate(()=>window.testWrites.find(row=>row.ref.collection==='bookings').data);
    assert.equal(booking.preferredDate,'2026-12-10');assert.equal(booking.preferredTime,'10:30');assert.equal(booking.durationMinutes,total);
    assert.match(booking.serviceName,/^女性熱蠟｜全腿 \+ 全手、肌膚管理｜/);assert.match(booking.note,/\[加購項目\] 頭刮肩頸加強/);
    assert.equal(booking.customerPregnancy,'yes');assert.equal(booking.customerLastPeriodDate,null);assert.match(booking.note,/\[懷孕週數\] 12 週$/m);
    for(const key of ['transferLast5','customerPeriodOnDay'])assert.equal(key in booking,false);
    assert.match(await page.locator('[data-success-duration]').textContent(),/施作約 \d+ 分鐘/);
    await page.setViewportSize({width:390,height:844});await page.goto(origin+'/booking/');await items.nth(0).click();await page.locator('.care-close').click();
    await page.locator('[data-step="1"] [data-next]').click();await page.locator('[data-slot-time="10:30"]').first().click();await page.locator('[data-step="2"] [data-next]').click();
    await page.locator('[name="gender"]').selectOption('female');
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('[data-step="3"] *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName+'.'+e.className)),[],'contact step fits a phone screen');
    if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/mobile.png',fullPage:true});
    // 女性私密處：注意事項關閉後出現例假動畫；預約日在例假前後 5 天內要特別提醒。
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:844});await page.goto(origin+'/booking/');
      await page.locator('[data-booking-item="women-private"]').click();
      assert.equal(await page.locator('.period-dialog[open]').count(),0,'care reminder comes first');
      await page.locator('.care-close').click();
      const period=page.locator('.period-dialog[open]');await period.waitFor();
      assert.deepEqual(await period.locator('.period-day.risk span').allTextContents(),Array.from({length:11},(_,i)=>String(i+1)));
      assert.equal(await period.locator('.period-day.start span').textContent(),'6');assert.match(await period.innerText(),/棉條/);
      assert.equal(await period.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      if(process.env.SHOT_DIR){for(const [i,ms] of [500,700,900,1600].entries()){await page.waitForTimeout(ms);await page.screenshot({path:process.env.SHOT_DIR+'/guide-'+width+'-'+i+'.png'});}}
      await period.locator('.period-actions button').click();assert.equal(await page.locator('.period-dialog[open]').count(),0);
      await page.locator('[data-step="1"] [data-next]').click();await page.locator('[data-anchor-date="2026-12-15"]').click();
      await page.locator('[data-slot-time="10:30"]').first().click();await page.locator('[data-step="2"] [data-next]').click();
      for(const [name,value] of [['name','功能測試'],['phone','0900000000'],['birthday','2001-07-28']])await page.locator('[name="'+name+'"]').fill(value);
      await page.locator('[name="ok"]').check();await page.locator('[name="gender"]').selectOption('female');await page.locator('[name="pregnancy"]').selectOption('no');
      const next=page.locator('[data-step="3"] [data-next]');alerts.length=0;
      await next.click();assert.match(alerts.pop()||'',/上次例假日期/,'intimate-area bookings need the last period date');
      await page.locator('[name="lastPeriod"]').fill('2026-12-11');await next.click();assert.match(alerts.pop()||'',/不能晚於今天/);
      await page.locator('[name="lastPeriod"]').fill('2026-12-09');await fillIntake(page);await next.click();
      // 12/9 + 5 = 12/14，12/15 不在範圍內。
      assert.equal(await period.count(),0);assert.equal(await page.locator('[data-step="4"].on').count(),1);await page.locator('[data-step="4"] [data-prev]').click();
      await page.locator('[name="lastPeriod"]').fill('2026-12-10');
      assert.match(await page.locator('[data-period-hint]').textContent(),/12\/5–12\/15 是高風險期，你預約的 12\/15 在這幾天內/);
      if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/form-'+width+'.png',fullPage:true});
      await next.click();await period.waitFor();assert.equal(await period.locator('.period-day.booked span').textContent(),'12/15');
      if(process.env.SHOT_DIR){await page.waitForTimeout(4200);await page.screenshot({path:process.env.SHOT_DIR+'/warning-'+width+'.png'});}
      await page.locator('.period-close').click();assert.equal(await page.locator('[data-step="3"].on').count(),1,'closing the warning does not continue');
      await next.click();await period.locator('[data-period-change]').click();await page.locator('[data-step="2"].on').waitFor();
      await page.locator('[data-slot-time="10:30"]').first().click();await page.locator('[data-step="2"] [data-next]').click();
      await next.click();await period.locator('[data-period-keep]').click();await page.locator('[data-step="4"].on').waitFor();
      assert.match(await page.locator('.summary').innerText(),/會使用棉條/);
      // 勾選目前沒有例假：不再提醒，備註寫明。
      if(width===390){await page.locator('[data-step="4"] [data-prev]').click();await page.locator('[name="noPeriod"]').check();await next.click();assert.match(await page.locator('.summary').innerText(),/目前沒有例假/);}
      await page.locator('[data-submit]').click();await page.locator('.success.on').waitFor();
      const saved=await page.evaluate(()=>window.testWrites.find(row=>row.ref.collection==='bookings').data);
      assert.equal(saved.customerLastPeriodDate,width===390?null:'2026-12-10');assert.match(saved.note,width===390?/\[例假\] 目前沒有例假$/m:/\[例假提醒\].*棉條$/m);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: booking total duration, pregnancy weeks, last period date, risk warning and animated guide at 1440/390px. Firebase mocked; no real bookings.');
  } finally { await browser.close(); server.close(); }
})().catch(error=>{console.error(error);process.exit(1);});
