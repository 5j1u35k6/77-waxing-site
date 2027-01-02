// 編輯預約裡的「補發定金通知、延長期限」：假的 Firebase 與假的 LINE 後端，不碰真實顧客。SHOTS=資料夾 時存截圖。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{
  const route=decodeURIComponent(new URL(req.url,'http://test').pathname),file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
// 沿用 admin-tools-browser.cjs 的假 Firebase。
const shared=fs.readFileSync(path.join(__dirname,'admin-tools-browser.cjs'),'utf8'),{appStub,authStub,storeStub}=new Function(shared.match(/const appStub=[\s\S]*?emit\(\)\};`;/)[0]+'return{appStub,authStub,storeStub};')();
const HOUR=3600000,now=Date.now(),day=new Date(now+5*86400000+8*HOUR).toISOString().slice(0,10),due=now+2*HOUR;
const booking=(time,extra)=>({preferredDate:day,preferredTime:time,lockTimes:[time],lockIds:[`${day}_${time.replace(':','')}`],durationMinutes:30,bufferMinutes:0,customerPhone:'0900000000',serviceName:'女士熱蠟｜全腿',customerName:'測試顧客',depositRequired:true,depositAmount:1000,paymentStatus:'not_requested',...extra});
const rows={'admins/admin':{loginName:'admin'},'settings/general':{},'services/catalog-main':{categories:[]},
  'bookings/owe':booking('11:30',{status:'pending_payment',depositDueAtMs:due}),'bookings/new':booking('13:00',{status:'pending_confirmation'}),'bookings/ok':booking('15:00',{status:'confirmed',paymentStatus:'paid'})};
for(const [k,b] of Object.entries(rows))if(k.startsWith('bookings/'))rows['availabilityLocks/'+b.lockIds[0]]={bookingId:k.split('/')[1],date:day,time:b.preferredTime,state:'confirmed'};
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true});
  try{for(const [label,viewport] of [['桌機',{width:1280,height:900}],['手機',{width:390,height:844}]]){
    const context=await browser.newContext({viewport,deviceScaleFactor:process.env.SHOTS?2:1}),errors=[],posts=[];let reply={ok:true,service:'deposit-notice-v1',code:'sent',message:'已用 LINE 把定金通知傳給顧客。'};
    await context.addInitScript(data=>{window.mockRows=data},rows);
    await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();
      if(url.includes('script.google.com')){const body=JSON.parse(route.request().postData());if(body.action!=='deposit_notice_resend')return route.fulfill({json:{ok:true},headers:{'Access-Control-Allow-Origin':'*'}});posts.push(body);return route.fulfill({json:reply,headers:{'Access-Control-Allow-Origin':'*'}});}
      if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();
      route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
    const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/admin/`);
    await page.locator('[data-booking-edit="owe"]').waitFor({state:'attached'});
    const open=async id=>{await page.evaluate(x=>document.querySelector(`[data-booking-edit="${x}"]`).click(),id);await page.locator('.booking-editor-card').waitFor();},close=()=>page.locator('.editor-x').click();
    const note=page.locator('[data-deposit-note]'),dueNow=()=>page.evaluate(()=>window.mockRows['bookings/owe'].depositDueAtMs);
    await open('new');assert.match(await page.locator('.editor-deposit').innerText(),/先在預約列表按「收定金」/);assert.equal(await page.locator('[data-deposit-resend]').count(),0);await close();
    await open('ok');assert.equal(await page.locator('.editor-deposit').count(),0);await close();
    await open('owe');
    // 補發：只通知，不改期限。
    await page.locator('[data-deposit-resend]').click();await note.getByText('已用 LINE').waitFor();
    assert.deepEqual(posts.splice(0),[{action:'deposit_notice_resend',bookingId:'owe',idToken:'t',extended:false}]);assert.equal(await dueNow(),due);
    // 延長 3 小時並通知。
    const options=await page.locator('[data-deposit-until] option').allInnerTexts();assert.equal(options.length,7);assert.match(options.at(-1),/延到預約開始前（.*11:30）/);
    await page.locator('[data-deposit-until]').selectOption({index:1});await page.locator('[data-deposit-extend]').click();await note.getByText('已延長到').getByText('已用 LINE').waitFor();
    assert.equal(await dueNow(),due+3*HOUR);assert.equal(posts.splice(0)[0].extended,true);
    await page.locator('.editor-deposit').scrollIntoViewIfNeeded();
    assert.ok(await page.locator('.booking-editor-card').evaluate(el=>el.scrollWidth<=el.clientWidth),'no sideways scrolling');
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,label+'-編輯預約-定金.png')});
    // 不通知也能延長；顧客收不到要看得出來；舊版後端不能當成已送出。
    await page.locator('[data-deposit-tell]').uncheck();await page.locator('[data-deposit-extend]').click();await note.getByText('沒有通知顧客').waitFor();assert.equal(await dueNow(),due+4*HOUR);assert.equal(posts.length,0);
    reply={ok:false,service:'deposit-notice-v1',code:'not_friend',message:'⚠️ 顧客還沒加官方帳號好友（或已封鎖），收不到通知，請自行聯絡。'};
    await page.locator('[data-deposit-resend]').click();await note.getByText('請自行聯絡').waitFor();assert.match(await note.getAttribute('class'),/error/);
    reply={ok:true,duplicate:true};await page.locator('[data-deposit-resend]').click();await note.getByText('無法確定').waitFor();
    // 延長後其他欄位照樣能儲存，期限不會被改回去。
    await page.locator('[data-editor-transfer]').fill('12345');await page.locator('[data-editor-save]').click();await page.locator('[data-booking-editor-modal]').waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>{const b=window.mockRows['bookings/owe'];return [b.transferLast5,b.depositDueAtMs];}),['12345',due+4*HOUR]);
    // 視窗開著時顧客剛好填了後五碼：儲存其他欄位不會蓋掉；之後面板說明不會自動取消。
    await open('owe');await page.evaluate(()=>Object.assign(window.mockRows['bookings/owe'],{transferLast5:'67890',transferReportedAtMs:1}));
    await page.locator('[data-editor-save]').click();await page.locator('[data-booking-editor-modal]').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.mockRows['bookings/owe'].transferLast5),'67890');
    await open('owe');assert.match(await page.locator('.editor-deposit').innerText(),/核對前系統不會自動取消/);
    await page.locator('[data-editor-transfer]').fill('');await page.locator('[data-editor-save]').click();await page.locator('[data-booking-editor-modal]').waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>{const b=window.mockRows['bookings/owe'];return [b.transferLast5,b.transferReportedAtMs];}),[null,null],'clearing the digits restarts the deadline');
    // 視窗開著時已被自動取消：不能延長。
    await open('owe');await page.evaluate(()=>{window.mockRows['bookings/owe'].status='cancelled';});
    await page.locator('[data-deposit-extend]').click();await note.getByText('剛剛有變更').waitFor();assert.equal(await dueNow(),due+4*HOUR);
    assert.deepEqual(errors,[]);await context.close();
  }}finally{await browser.close();server.close();}
  console.log('PASS: deposit notice can be resent and its deadline extended from the booking editor, on desktop and phone.');
})().catch(error=>{console.error(error);process.exit(1);});
