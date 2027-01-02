// 預約頁的「加官方帳號好友」提醒：真的預約頁，Firebase 與後端都是假的。SHOTS=資料夾 時另外存截圖。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml'};
const catalog=[{key:'face',slug:'face',name:'臉部鬆筋',enabled:true,groups:[{id:'f1',title:'臉部鬆筋',kind:'main',items:[{id:'face-all',name:'全方位臉部鬆筋',durationMinutes:90,durationLabel:'約 90 分鐘',priceLabel:'$1,499',enabled:true}]}]}];
const server=http.createServer((req,res)=>{
  const route=decodeURIComponent(new URL(req.url,'http://t').pathname),js=body=>{res.setHeader('Content-Type','text/javascript');res.end(body)};
  if(route==='/assets/service-catalog-store.js')return js(`export const loadCatalog=async()=>${JSON.stringify(catalog)};export const normalizeDurationMinutes=v=>Number(v);export const publicCatalog=x=>x;export const watchCatalog=async()=>{};`);
  if(route==='/assets/public-firebase.js')return js('const u={uid:"m",isAnonymous:false,getIdToken:async()=>"t"};const auth={currentUser:u};export const getPublicFirebase=()=>({app:{},auth,db:{}})');
  if(/^\/assets\/(member-auth|member-auth-popup-fix|notify-dispatch)\.js$/.test(route))return js('');
  const file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const appStub='export const initializeApp=()=>({});export const getApp=()=>({});export const getApps=()=>[{}];';
const authStub='export const signInAnonymously=async()=>({});export const getAuth=()=>({});export const onAuthStateChanged=(a,f)=>{setTimeout(()=>f(a.currentUser),0);return()=>{}};';
const storeStub=`const none={exists:()=>false,data:()=>undefined},empty={docs:[],forEach(){},empty:true};export const getFirestore=()=>({});export const collection=(_d,n)=>({collection:n});export const doc=(a,c,id)=>c?{id,path:c+'/'+id}:{id:'new',path:a.collection+'/new'};
export const where=()=>({}),orderBy=where,limit=where,documentId=()=>'id',query=c=>c,getDoc=async()=>none,getDocFromServer=getDoc,getDocs=async()=>empty,getDocsFromServer=getDocs,serverTimestamp=()=>1;
export const onSnapshot=(t,cb)=>{setTimeout(()=>cb(t.path?none:empty),0);return()=>{}};export const runTransaction=async(_d,fn)=>fn({get:getDoc,set(){},update(){}});`;
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})});
  try{
    const run=async(first,viewport,name)=>{
      let reply=first;const errors=[],alerts=[],bodies=[];
      const context=await browser.newContext({viewport,deviceScaleFactor:process.env.SHOTS?2:1});
      await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();
        if(url.includes('script.google.com')){bodies.push(JSON.parse(route.request().postData()));return reply==='down'?route.abort():route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(reply==='old'?{ok:false,error:'missing_data'}:{ok:true,service:'line-friend-v1',state:reply})});}
        if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\./.test(url)?route.continue():route.abort();
        route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
      const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{alerts.push(d.message());d.dismiss()});
      await context.clock.install({time:new Date('2026-12-10T09:00:00+08:00')});
      await page.goto(origin+'/booking/');
      const fill=async()=>{
      await page.locator('[data-booking-item="face-all"]').click();
      for(let i=0;i<3;i++){const c=page.locator('dialog[open] .care-close').first();if(!await c.count())break;await c.click();}
      await page.locator('[data-step="1"] [data-next]').click();await page.locator('[data-slot-time]:not([disabled])').last().click();await page.locator('[data-step="2"] [data-next]').click();
      for(const [k,v] of [['name','測試顧客'],['phone','0900000000'],['birthday','2001-07-28']])await page.locator(`[name="${k}"]`).fill(v);
      await page.locator('[name="gender"]').selectOption('male');await page.locator('[name="ok"]').check();
      for(const k of ['faceExperience','faceClinic'])await page.locator(`[name="${k}"]`).selectOption('沒有');
      await page.locator('[name="faceCondition"][value="都沒有"]').check();await page.locator('[name="faceGoal"]').fill('放鬆');
      await page.locator('[data-step="3"] [data-next]').click();await page.locator('[data-step="4"].on').waitFor();assert.deepEqual(alerts,[]);};
      const box=page.locator('[data-line-friend]:visible'),shot=async n=>{if(process.env.SHOTS&&name){await page.addStyleTag({content:'.booking-header{display:none!important}'});await box.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(process.env.SHOTS,`${name}-${n}.png`)})}};
      return{context,page,box,fill,shot,errors,alerts,bodies,set:v=>{reply=v},back:async()=>{await page.clock.runFor(3000);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForTimeout(200);},submit:async()=>{await page.locator('[data-submit]').click();await page.locator('.success.on').waitFor();await page.waitForTimeout(100);}};
    };
    for(const [viewport,name] of [[{width:390,height:844},'手機'],[{width:1280,height:900},'桌機']]){
      // 沒加好友：看不到預約表單；沒加就按繼續會說明；加好友切回來後直接繼續，可以送出。
      const t=await run('not_friend',viewport,name),form=t.page.locator('#booking');
      await t.box.waitFor();assert.equal(await form.isVisible(),false);assert.deepEqual(t.bodies[0],{action:'line_friend_check',idToken:'t'});
      assert.match(await t.box.innerText(),/預約前，先加入 LINE 好友/);assert.equal(await t.box.locator('a').getAttribute('href'),'https://line.me/R/ti/p/@517qsogs');
      assert.equal(await t.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await t.shot('先加好友');
      const again=t.page.locator('[data-line-friend-again]'),hint=t.page.locator('[data-line-friend-hint]');
      await again.click();await hint.waitFor();assert.match(await hint.innerText(),/還沒有看到你的好友狀態/);
      t.set('down');await again.click();await t.page.locator('[data-line-friend-hint]',{hasText:'目前無法確認'}).waitFor();assert.equal(await form.isVisible(),false);
      t.set('ready');if(name==='手機')await again.click();else await t.back();
      await form.waitFor();assert.equal(await t.box.count(),0);await t.fill();await t.submit();assert.equal(await t.box.count(),0);
      assert.deepEqual(t.errors,[]);await t.context.close();
    }
    // 填到一半才查到沒加好友：先擋住，加好友後資料還在。已送出才查到：改在完成畫面提醒。
    {const t=await run('down',{width:390,height:844});await t.fill();t.set('not_friend');await t.back();await t.box.waitFor();assert.equal(await t.page.locator('#booking').isVisible(),false);
     t.set('ready');await t.back();assert.equal(await t.page.locator('[data-step="4"].on').isVisible(),true);assert.equal(await t.page.locator('[name="name"]').inputValue(),'測試顧客');await t.context.close();}
    {const t=await run('down',{width:390,height:844},'手機');await t.fill();await t.submit();t.set('not_friend');await t.back();assert.equal(await t.page.locator('.success.on').isVisible(),true);assert.match(await t.box.innerText(),/最後一步/);assert.deepEqual(t.errors,[]);await t.context.close();}
    // 已加好友、查不到、後端還沒更新：都不擋，預約照常。
    for(const reply of ['ready','unknown','old','down']){const t=await run(reply,{width:390,height:844});await t.fill();assert.equal(await t.page.locator('[data-line-friend]').count(),0,reply);await t.submit();assert.equal(await t.page.locator('[data-line-friend]').count(),0,reply);assert.deepEqual(t.errors,[]);await t.context.close();}
    console.log('PASS: non-friends must add the account first, answers are kept, unknown state never blocks. Firebase and backend mocked.');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
