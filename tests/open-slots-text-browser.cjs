// 後台「一鍵生成空白時段」：用假的 Firebase 產生、調整日期、列出備註與複製，不碰正式資料。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const special=fs.readFileSync(path.join(__dirname,'special-slots-browser.cjs'),'utf8');
// 沿用 special-slots-browser.cjs 的伺服器與假 Firebase。
const shared=special.slice(special.indexOf('const {chromium}'),special.indexOf('const DAY='));
const {chromium,server,appStub,authStub,storeStub}=new Function('require','__dirname',shared+';return {chromium,server,appStub,authStub,storeStub};')(require,__dirname);
const half=Array.from({length:19},(_,i)=>`${String(10+(i>>1)).padStart(2,'0')}:${i%2?'30':'00'}`).concat('19:30');
const only=(...times)=>({blockedTimes:half.filter(t=>!times.includes(t)),extraTimes:times.filter(t=>!half.includes(t)),blockMeta:{}});
const shut=note=>({blockedTimes:half,blockMeta:{1000:{reason:'其他行程',note}}});
const rows={'admins/admin':{loginName:'admin'},'settings/general':{bookingStartTime:'10:00',bookingEndTime:'19:30'},'services/catalog-main':{categories:[]}};
for(let d=1;d<=31;d++)rows[`settings/availability_2027-01-${String(d).padStart(2,'0')}`]=shut('');
const set=(d,v)=>{rows['settings/availability_2027-'+d]=v};
set('01-01',only('10:00','14:00','14:30','18:00'));set('01-05',only('10:00','11:30','19:30'));set('01-09',only('10:00','11:30','13:30'));set('01-10',only('09:30'));set('01-13',shut('進修'));set('01-28',only('10:00','20:30'));set('02-04',shut('🇭🇰'));
delete rows['settings/availability_2027-01-24'];
// 1/9 11:30 起 90 分鐘已有人預約；13:30 不受影響。
for(const time of ['11:30','12:00','12:30'])rows['availabilityLocks/2027-01-09_'+time.replace(':','')]={bookingId:'b',date:'2027-01-09',time,state:'held'};
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})}),errors=[];
  try{
    const context=await browser.newContext({viewport:{width:1280,height:1000},deviceScaleFactor:process.env.SHOTS?2:1,permissions:['clipboard-read','clipboard-write']});
    await context.clock.setFixedTime(new Date('2027-01-01T13:45:00+08:00'));
    await context.addInitScript(data=>{window.mockRows=data},rows);
    await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
    const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
    const shot=async name=>{if(process.env.SHOTS){await page.waitForTimeout(400);await page.screenshot({path:path.join(process.env.SHOTS,name+'.png'),fullPage:true})}};
    await page.goto(`http://127.0.0.1:${server.address().port}/admin/`);
    const link=page.locator('.sidebar a',{hasText:'時段功能'});await link.waitFor();await page.waitForTimeout(900);await link.click();await page.mouse.move(900,600);
    const button=page.locator('[data-open-text]'),output=page.locator('[data-text-output]'),hint=page.locator('[data-text-hint]');
    await button.waitFor();await page.waitForTimeout(400);
    const [extra,box]=await Promise.all([page.locator('[data-extra-open]').boundingBox(),button.boundingBox()]);assert.ok(box.x>extra.x&&Math.abs(box.y-extra.y)<2,'right of 新增特殊時段');
    await button.click();await page.waitForFunction(()=>document.querySelector('[data-text-output]').value);
    const lines=(await output.inputValue()).split('\n');
    assert.deepEqual(lines.slice(0,4),['2027 1月 JAN','','基隆男女仕熱蠟|肌膚管理|腹部緊實|臉部鬆筋','']);
    // 今天 13:45：14:00 不到 30 分鐘所以不列；已預約的 11:30 不列；1/24 沒設定要提醒。
    assert.deepEqual(lines.slice(4,lines.findIndex(line=>line.startsWith('💡'))),['1/1｜14:30 18:00','','1/5｜10:00 11:30 19:30','1/9｜10:00 13:30','','1/10｜09:30','','1/24｜'+half.join(' '),'1/28｜10:00 20:30','']);
    assert.match(await hint.innerText(),/1\/24 還沒有關閉任何時段/);assert.equal(await page.locator('[data-text-to]').inputValue(),'2027-01-31');
    await shot('後台-一鍵生成空白時段');
    await page.locator('[data-text-notes]').check();await page.waitForFunction(()=>document.querySelector('[data-text-output]').value.includes('1/13｜進修'));
    assert.doesNotMatch(await output.inputValue(),/1\/14｜/);
    // 結束日可以延到下個月。
    await page.locator('[data-text-from]').fill('2027-01-25');await page.locator('[data-text-to]').fill('2027-02-04');await page.waitForFunction(()=>document.querySelector('[data-text-output]').value.includes('2/4｜🇭🇰'));
    assert.match(await hint.innerText(),/1\/31 之後的日期，顧客目前還不能在網站預約/);assert.match(await output.inputValue(),/^2027 1月 JAN/);
    await page.locator('[data-text-from]').fill('2027-01-29');await page.waitForFunction(()=>document.querySelector('[data-text-output]').value.startsWith('2027 2月 FEB'));
    await output.evaluate(el=>{el.value+='\n自己加的一句'});await page.locator('[data-text-copy]').click();await page.waitForFunction(()=>/已複製/.test(document.querySelector('[data-text-hint]').textContent));
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await output.inputValue());
    await page.locator('[data-text-to]').fill('2027-01-20');await page.waitForFunction(()=>/正確的開始與結束/.test(document.querySelector('[data-text-hint]').textContent));assert.ok(await page.locator('[data-text-copy]').isDisabled());
    await page.locator('[data-text-from]').fill('2026-12-30');await page.waitForFunction(()=>/不能早於今天/.test(document.querySelector('[data-text-hint]').textContent));
    await page.evaluate(()=>{window.mockRows['settings/general'].bookingEnabled=false});await page.locator('[data-text-from]').fill('2027-01-05');await page.waitForFunction(()=>/暫停線上預約/.test(document.querySelector('[data-text-hint]').textContent));
    await page.locator('[data-text-close]').click();assert.equal(await output.isVisible(),false);
    await page.setViewportSize({width:390,height:844});await button.click();await page.waitForFunction(()=>document.querySelector('[data-text-output]').value);
    assert.ok(await page.locator('.admin-slot-shell').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no sideways overflow on phones');await shot('手機-一鍵生成空白時段');
    assert.deepEqual(errors,[]);
    console.log('PASS: open slot text follows real availability, week gaps, notes opt-in, date range and copy.');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
