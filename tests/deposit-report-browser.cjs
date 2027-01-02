// 顧客從 LINE 按鈕打開的「填匯款後五碼」頁：假的後端，不碰真實預約。SHOTS=資料夾 時存截圖。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'};
const server=http.createServer((req,res)=>{
  const route=decodeURIComponent(new URL(req.url,'http://test').pathname),file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const booking={date:'2027-01-08',time:'14:00–15:30',service:'女士熱蠟｜全腿<i>',amount:1000,due:'1/3 18:00',last5:''};
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true}),base=`http://127.0.0.1:${server.address().port}/deposit/paid/`;
  try{for(const [label,viewport,colorScheme] of [['手機',{width:390,height:844},'light'],['手機深色',{width:390,height:844},'dark'],['桌機',{width:1280,height:900},'light']]){
    const context=await browser.newContext({viewport,colorScheme,deviceScaleFactor:process.env.SHOTS?2:1}),errors=[],posts=[];let reply;
    await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();
      if(url.includes('script.google.com')){posts.push(JSON.parse(route.request().postData()));return reply?route.fulfill({json:{service:'deposit-report-v1',...reply},headers:{'Access-Control-Allow-Origin':'*'}}):route.abort();}
      return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();});
    const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
    const title=text=>page.locator('#title').getByText(text,{exact:true}).waitFor(),shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,`${label}-${name}.png`)});};
    await page.goto(base);await title('這個連結不能使用');assert.equal(posts.length,0);
    await page.goto(base+'?b=b1&k=abc');await title('目前無法開啟');
    reply={ok:true,state:'open',booking};await page.locator('[data-again]').click();await title('填匯款後五碼');
    assert.match(await page.locator('.bk').innerText(),/1 月 8 日（五）14:00–15:30[\s\S]*<i>[\s\S]*NT\$1,000/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no sideways scrolling');
    const sent=posts.length;await page.locator('#last5').fill('123');await page.locator('[type=submit]').click();await page.getByText('請填 5 個數字。').waitFor();assert.equal(posts.length,sent);
    await page.locator('#last5').fill('１２３４５');await shot('1-填後五碼');
    reply={ok:false,code:'failed'};await page.locator('[type=submit]').click();await page.getByText('沒有送出成功').waitFor();
    reply={ok:true,state:'open',booking:{...booking,last5:'12345'}};await page.locator('[type=submit]').click();await title('收到，謝謝你');
    assert.deepEqual(posts.at(-1),{action:'deposit_report',bookingId:'b1',key:'abc',last5:'12345'});await shot('2-已送出');
    await page.locator('[data-edit]').click();await page.locator('#last5').waitFor();
    for(const [state,text] of [['paid','定金已確認'],['cancelled','這筆預約已取消'],['closed','目前不用填後五碼']]){reply={ok:true,state,booking};await page.reload();await title(text);assert.equal(await page.locator('#last5').count(),0);}
    assert.deepEqual(errors,[]);await context.close();
  }}finally{await browser.close();server.close();}
  console.log('PASS: customers can send the last five digits from the LINE button page, in light, dark and desktop.');
})().catch(error=>{console.error(error);process.exit(1);});
