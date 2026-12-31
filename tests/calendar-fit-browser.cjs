// 後台預約行事曆滿版：用假的 Firebase 確認週、月在各種視窗大小都不用捲動，而且沒有任何預約被藏起來。
// SHOTS=資料夾 時另外存畫面截圖。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'};
const server=http.createServer((req,res)=>{
  const route=decodeURIComponent(new URL(req.url,'http://test').pathname),file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const appStub='const app={name:"[DEFAULT]"};export const initializeApp=()=>app;export const getApp=()=>app;export const getApps=()=>[app];';
const authStub='const auth={currentUser:{uid:"admin",isAnonymous:false,getIdToken:async()=>"t"},authStateReady:async()=>{}};export const getAuth=()=>auth;export const browserLocalPersistence={};export const setPersistence=async()=>{};export const signOut=async()=>{};export const signInWithCustomToken=async()=>{};export const signInWithEmailAndPassword=async()=>{};export const signInAnonymously=async()=>{};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(auth.currentUser),0);return()=>{}};';
const storeStub=`const rows=window.mockRows;const listeners=new Set();window.emitRows=()=>listeners.forEach(fn=>fn());
const snap=ref=>({id:ref.id,ref,exists:()=>rows[ref.path]!==undefined,data:()=>structuredClone(rows[ref.path])});
const list=q=>{const docs=Object.keys(rows).filter(k=>k.split('/')[0]===q.collection).map(k=>snap({id:k.split('/')[1],path:k})).filter(d=>(q.filters||[]).every(f=>d.data()[f.field]===f.value));return{docs,forEach:f=>docs.forEach(f),empty:!docs.length};};
export const getFirestore=()=>({});export const collection=(_d,name)=>({collection:name});export const doc=(_d,c,id)=>({id,path:c+'/'+id});
export const where=(field,_op,value)=>({field,value});export const orderBy=()=>({});export const limit=()=>({});export const query=(c,...f)=>({...c,filters:f.filter(x=>x.field)});
export const getDoc=async r=>snap(r);export const getDocFromServer=getDoc;export const getDocs=async q=>list(q);export const getDocsFromServer=getDocs;
export const onSnapshot=(t,cb)=>{const fn=()=>cb(t.path?snap(t):list(t));listeners.add(fn);setTimeout(fn,0);return()=>listeners.delete(fn)};
export const serverTimestamp=()=>1;export const deleteField=()=>null;export const setDoc=async()=>{};export const updateDoc=setDoc;export const deleteDoc=setDoc;export const addDoc=setDoc;
export const writeBatch=()=>({delete(){},set(){},update(){},commit:async()=>{}});export const runTransaction=async()=>{};`;
const names=['林小姐','陳怡君','王小姐','張先生','歐陽小美','李小姐'],services=['女士熱蠟｜比基尼','女士熱蠟｜全腿 + 腋下、肌膚管理｜CICA 深層修復','臉部鬆筋｜經典款','男士熱蠟｜全背'],statuses=['confirmed','pending_payment','pending_confirmation','completed'];
const times=['10:00','11:30','13:00','14:30','16:00','18:00','19:45','21:00','22:00','23:00'];
// perDay(日)＝那天幾筆；2027 年 1 月有 6 週，是最擠的月份。
const build=perDay=>{const rows={'admins/admin':{loginName:'admin'},'settings/general':{}};let n=0;for(let day=1;day<=31;day++)for(let i=0;i<perDay(day);i++){const id=`b${n}`,time=times[i];rows['bookings/'+id]={preferredDate:`2027-01-${String(day).padStart(2,'0')}`,preferredTime:time,durationMinutes:90,customerName:names[n%6],customerPhone:'0900000000',serviceName:services[n%4],status:statuses[n%4],reminderResponse:['confirmed','','declined',''][n%4]};n++;}return rows;};
const normal=build(d=>d===7?9:[4,5,3,6,2,5,0][d%7]),light=build(d=>d%3),heavy=build(()=>10);
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})});
  const report=[];
  const run=async(label,viewport,rows,mustFit)=>{
    const context=await browser.newContext({viewport,deviceScaleFactor:process.env.SHOTS?2:1}),errors=[];
    await context.addInitScript(data=>{window.mockRows=data},rows);
    await context.route(url=>url.protocol==='https:',route=>{const url=route.request().url();if(!url.includes('gstatic.com/firebasejs'))return process.env.SHOTS&&/fonts\.(googleapis|gstatic)/.test(url)?route.continue():route.abort();route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:url.includes('-app')?appStub:url.includes('-auth')?authStub:storeStub});});
    const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date('2027-01-06T09:00:00+08:00'));
    await page.goto(`http://127.0.0.1:${server.address().port}/admin/`);
    const phone=viewport.width<=850;
    await page.locator('.sidebar').waitFor();await page.waitForTimeout(700);
    if(phone)await page.locator('[data-admin-menu-toggle]').click();
    await page.locator('.sidebar a',{hasText:'預約行事曆'}).click();
    await page.mouse.move(viewport.width/2,viewport.height-5);await page.waitForTimeout(700);
    if(phone&&await page.locator('.sidebar.is-open').count()){await page.locator('[data-admin-menu-toggle]').click();await page.waitForTimeout(300);}
    const check=async(mode,range,must=mustFit)=>{
      const state=await page.evaluate(()=>{
        const doc=document.documentElement,grid=document.querySelector('.admin-week-calendar,.admin-month-calendar'),items=[...grid.querySelectorAll('[data-booking-id]')];
        const box=grid.getBoundingClientRect();
        return{scrollY:doc.scrollHeight-innerHeight,scrollX:doc.scrollWidth-innerWidth,bottom:innerHeight-Math.round(box.bottom),count:items.length,font:grid.style.getPropertyValue('--cal-font'),dense:grid.classList.contains('is-dense'),
          hidden:items.filter(el=>{const r=el.getBoundingClientRect(),cell=el.closest('section').getBoundingClientRect();return !r.height||r.bottom>cell.bottom+1||r.right>cell.right+1||[...el.querySelectorAll('b,span')].some(x=>{const q=x.getBoundingClientRect();return q.height&&(q.right>r.right+1||q.bottom>r.bottom+1)});}).length};
      });
      if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,`${label}-${mode}.png`)});
      report.push(`${label} ${mode}: ${JSON.stringify(state)}`);
      const expected=Object.values(rows).filter(r=>r.preferredDate&&r.preferredDate>=range[0]&&r.preferredDate<=range[1]).length;
      assert.equal(state.count,expected,`${label} ${mode} shows every booking`);
      assert.equal(state.hidden,0,`${label} ${mode} clips nothing`);
      assert.ok(state.scrollX<=0,`${label} ${mode} has no sideways scroll`);
      if(must){assert.ok(state.scrollY<=0,`${label} ${mode} fits one screen`);assert.ok(state.bottom<40,`${label} ${mode} fills the screen`);}
    };
    await check('週',['2027-01-04','2027-01-10']);
    await page.locator('[data-cal-mode="month"]').click();await page.waitForTimeout(150);
    await check('月',['2027-01-01','2027-01-31']);
    // 手機最上面那一列不能被撐高；內容很短的頁面也一樣。
    if(phone){
      const barHeight=()=>page.locator('.sidebar').evaluate(el=>Math.round(el.getBoundingClientRect().height));
      const heights={月:await barHeight()};
      for(const [mode,name] of [['week','週'],['day','日']]){await page.locator(`[data-cal-mode="${mode}"]`).click();await page.waitForTimeout(100);heights[name]=await barHeight();}
      for(const name of ['總覽','預約管理','顧客資料','客群分析','服務管理','時段功能','網站設定','管理員','預約行事曆']){await page.locator('[data-admin-menu-toggle]').click();await page.locator('.sidebar a',{hasText:name}).click();await page.waitForTimeout(150);heights[name]=await barHeight();}
      await page.locator('[data-cal-mode="month"]').click();await page.waitForTimeout(100);
      report.push(`${label} 上方列高度 ${JSON.stringify(heights)}`);assert.ok(Object.values(heights).every(h=>h<=70),`${label} top bar stays compact`);
    }
    // 手機打開選單再點空白處收合，字級要回到原本大小。
    if(phone){
      const font=()=>page.locator('.admin-month-calendar').evaluate(el=>[el.style.height,el.style.getPropertyValue('--cal-font'),el.className].join()),before=await font();
      await page.locator('[data-admin-menu-toggle]').click();await page.evaluate(()=>window.emitRows());await page.waitForTimeout(100);
      await page.locator('.calendar-bar strong').click();await page.waitForTimeout(200);
      assert.equal(await page.locator('.sidebar.is-open').count(),0);assert.equal(await font(),before,`${label} refits after the menu closes`);
    }
    // 改變視窗大小後重新排；新預約進來也一樣。
    if(label==='筆電'){
      await page.setViewportSize({width:1000,height:600});await page.waitForTimeout(200);await check('月（縮小視窗）',['2027-01-01','2027-01-31'],false);
      await page.setViewportSize(viewport);
      await page.evaluate(()=>{window.mockRows['bookings/new']={preferredDate:'2027-01-05',preferredTime:'23:30',durationMinutes:30,customerName:'新顧客',serviceName:'加購',status:'confirmed'};window.emitRows();});
      await page.locator('[data-booking-id="new"]').waitFor();rows={...rows,'bookings/new':{preferredDate:'2027-01-05'}};await check('月（新預約）',['2027-01-01','2027-01-31']);
      await page.locator('.month-day[data-calendar-date="2027-01-07"] header').click();assert.equal(await page.locator('.day-events .cal-booking').count(),9);
      if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'筆電-日.png')});
      // 離開行事曆後，其他頁面的頁首與留白要恢復。
      await page.locator('.sidebar a',{hasText:'總覽'}).click();await page.locator('.admin-topline').waitFor();
      assert.notEqual(await page.locator('.dash').evaluate(el=>getComputedStyle(el).paddingTop),'12px');
    }
    assert.deepEqual(errors,[]);await context.close();
  };
  try{
    await Promise.all([
    run('筆電',{width:1190,height:650},normal,true),
    run('筆電少量',{width:1190,height:650},light,true),
    run('筆電爆滿',{width:1190,height:650},heavy,false),
    run('大螢幕',{width:1920,height:1000},normal,true),
    run('平板',{width:820,height:1100},normal,true),
    run('手機',{width:390,height:700},normal,false),
    run('平板爆滿',{width:820,height:1100},heavy,false),
    run('高手機',{width:427,height:952},light,true),run('高手機空白',{width:427,height:952},build(()=>0),true),
    run('手機少量',{width:390,height:700},light,true),
    ]);
    console.log(report.join('\n'));console.log('PASS: week and month calendars fill one screen and hide no booking');
  }catch(error){console.log(report.join('\n'));throw error;}finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
