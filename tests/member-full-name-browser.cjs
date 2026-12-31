// 第一次登入輸入全名並再確認一次。登入與資料庫都是本機模擬，不會碰到真的顧客資料。
// 測 77select：TEST_SITE_ROOT=../../77select node tests/member-full-name-browser.cjs
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.TEST_SITE_ROOT||path.join(__dirname,'..')),shop=fs.existsSync(path.join(root,'store/store.js'));
const shots=process.env.TEST_SHOTS||'',pagePath=shop?'/':'/booking/',nameField=shop?'#checkout-name':'#booking [name="name"]';
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const authMock=`
export const browserLocalPersistence={},inMemoryPersistence={};export const setPersistence=async()=>{};export const getRedirectResult=async()=>null;export const getIdTokenResult=async()=>({claims:{lineUserId:'U1'}});
export class OAuthProvider{addScope(){}} export const signInWithRedirect=async()=>{};export const updateProfile=async()=>{};export const signInAnonymously=async()=>({user:auth.currentUser});
export const signInWithCustomToken=async()=>{throw Error('unexpected')};
const listeners=[],make=uid=>uid?{uid,isAnonymous:false,displayName:'🌸小花花',providerData:[],getIdToken:async()=>'fixture'}:null;
const auth=window.__auth={currentUser:make(localStorage.uid),authStateReady:async()=>{}};
export const getAuth=()=>auth;export const initializeAuth=()=>auth;
export const onAuthStateChanged=(_a,cb)=>{const f=typeof cb==='function'?cb:cb.next;listeners.push(f);setTimeout(()=>f(auth.currentUser),0);return()=>{};};
window.changeMember=async uid=>{auth.currentUser=make(uid);localStorage.uid=uid||'';for(const f of listeners)await f(auth.currentUser);};
export const signOut=async()=>window.changeMember('');`;
const storeMock=`
const read=()=>JSON.parse(localStorage.profiles||'{}');
export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const collection=(_d,...p)=>({path:p.join('/')});export const doc=(_d,...p)=>({path:p.join('/')});export const query=c=>c;export const where=()=>0;export const orderBy=()=>0;export const limit=()=>0;export const documentId=()=>0;
export const serverTimestamp=()=>'SERVER_TIME';export class Timestamp{} export const writeBatch=()=>({});export const runTransaction=async()=>{throw Error('unexpected')};export const addDoc=async()=>{throw Error('unexpected')};export const updateDoc=async()=>{throw Error('unexpected')};export const deleteDoc=async()=>{throw Error('unexpected')};
const snap=(p)=>{const v=read()[p];return{id:p.split('/').pop(),exists:()=>Boolean(v),data:()=>v};};
export const getDoc=async r=>{if(window.failRead||localStorage.failRead)throw Error('offline');return snap(r.path);};export const getDocs=async()=>({docs:[],empty:true,size:0,forEach(){}});export const getDocFromServer=getDoc,getDocsFromServer=getDocs;
export const setDoc=async(r,d)=>{if(window.failWrite)throw Error('offline');const all=read();all[r.path]={...all[r.path],...d};localStorage.profiles=JSON.stringify(all);};
export const onSnapshot=(r,...a)=>{const cb=a.find(x=>typeof x==='function');setTimeout(()=>cb(r.path.includes('/')?snap(r.path):{docs:[],empty:true,size:0,forEach(){},docChanges:()=>[]}),0);return()=>{};};`;
const server=http.createServer((req,res)=>{
  let route=decodeURIComponent(new URL(req.url,'http://x').pathname);if(route.endsWith('/'))route+='index.html';
  const file=path.resolve(root,'.'+route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.TEST_BROWSER_PATH?{executablePath:process.env.TEST_BROWSER_PATH}:{})});
  try{
    for(const [label,viewport] of [['手機',{width:390,height:844}],['桌機',{width:1440,height:900}]]){
      const context=await browser.newContext({viewport,deviceScaleFactor:shots?2:1}),page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await context.route(u=>!String(u).startsWith(origin),route=>{
        const url=route.request().url(),js=body=>route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
        if(url.includes('firebase-auth'))return js(authMock);if(url.includes('firebase-firestore'))return js(storeMock);
        if(url.includes('firebase-app'))return js('export const getApps=()=>[];export const getApp=()=>({});export const initializeApp=()=>({});export const deleteApp=async()=>{};');
        if(url.includes('workers.dev'))return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{"ok":true}'});
        return route.abort();
      });
      const wrap=page.locator('#member-name-wrap'),input=wrap.locator('input'),next=wrap.getByRole('button',{name:'下一步'}),save=wrap.getByRole('button',{name:'正確，儲存'});
      const profile=uid=>page.evaluate(id=>JSON.parse(localStorage.profiles||'{}')['memberProfiles/'+id],uid);
      const shot=async name=>{if(shots)await page.screenshot({path:path.join(shots,`${shop?'77select':'77waxing'}-${label}-${name}.png`)});};
      const ready=()=>page.waitForFunction(()=>window.__77_MEMBER__?.profile);
      await page.addInitScript(()=>localStorage.setItem('77-launch-cover',new Date().toLocaleDateString('en-CA')));await page.goto(origin+pagePath);await page.waitForFunction(()=>window.__77_MEMBER__?.authReady);
      assert.equal(await wrap.count(),0,'沒登入不會問全名');
      // 第一次登入
      await page.evaluate(async()=>{window.__77_LINE_LOGIN_PENDING__=true;await window.changeMember('A');});await ready();await page.waitForTimeout(100);
      assert.equal(await wrap.count(),0,'LINE 登入收尾、重新載入前先不問');
      await page.evaluate(()=>{window.__77_LINE_LOGIN_PENDING__=false;window.dispatchEvent(new CustomEvent('77waxing:line-login-settled'));});await input.waitFor();
      assert.equal(await input.inputValue(),'','不可以帶入 LINE 暱稱');
      assert.equal(await wrap.locator('[data-member-name-close]').isVisible(),false);
      assert.ok(await wrap.locator('.member-auth-card').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(await page.locator(nameField).count())assert.equal(await page.locator(nameField).first().inputValue(),'','LINE 暱稱不會帶進姓名欄');
      await shot('1-輸入全名');
      for(const bad of ['','王','🌸小花花','王小明123']){await input.fill(bad);await next.click();assert.ok(await wrap.locator('[data-member-name-error]').innerText(),bad);assert.equal(await save.isVisible(),false);}
      await input.fill('  王　小名 ');await input.press('Enter');await save.waitFor();
      assert.equal(await wrap.locator('[data-member-name-preview]').innerText(),'王 小名');
      assert.equal((await profile('A')).fullName,undefined,'確認前不能先儲存');
      for(let i=0;i<8;i++)await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(()=>document.querySelector('#member-name-wrap').contains(document.activeElement)),'Tab 留在視窗內');
      await wrap.getByRole('button',{name:'返回修改'}).click();assert.equal(await input.inputValue(),'王 小名');
      await input.fill('王小明');await next.click();await shot('2-再確認一次');
      await page.evaluate(()=>{window.failWrite=true;});await save.click();await wrap.getByText('還沒有儲存成功').waitFor();
      await page.evaluate(()=>{window.failWrite=false;});await save.click();await wrap.waitFor({state:'hidden'});
      const saved=await profile('A');assert.equal(saved.fullName,'王小明');assert.equal(saved.displayName,'王小明');assert.equal(saved.fullNameConfirmedAt,'SERVER_TIME');assert.equal(saved.uid,'A');
      assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('member-auth-open')),false);
      await page.waitForFunction(s=>{const f=document.querySelector(s);return !f||f.value==='王小明';},nameField);
      const prefilled=await page.locator(nameField).count();
      // 同一頁填完全名後，從會員中心按修改，全名視窗不能被蓋住
      await page.evaluate(()=>window.__77_MEMBER__.openMemberCenter());await page.locator('[data-member-name-edit]').click();await next.click({timeout:3000});await wrap.getByRole('button',{name:'返回修改'}).click();await wrap.locator('[data-member-name-close]').click();
      // 再次進站不再問；會員中心可以修改，也可以關閉
      await page.reload();await ready();await page.waitForTimeout(200);assert.equal(await wrap.isVisible(),false,'填過就不再問');
      if(!shop)await page.evaluate(()=>window.__77_MEMBER__.openMemberCenter());else await page.locator('[data-member-trigger]:visible').first().click();
      const center=page.locator('#member-center-wrap');await center.getByText('王小明',{exact:true}).waitFor();await shot('3-會員中心');
      await center.getByRole('button',{name:'修改'}).click();assert.equal(await input.inputValue(),'王小明');
      await wrap.locator('[data-member-name-close]').click();await center.getByText('王小明',{exact:true}).waitFor();
      await center.getByRole('button',{name:'修改'}).click();await input.fill('王曉明');await next.click();await save.click();await center.getByText('王曉明',{exact:true}).waitFor();
      assert.equal((await profile('A')).fullName,'王曉明');if(await page.locator(nameField).count())assert.equal(await page.locator(nameField).first().inputValue(),'王曉明');
      // 舊顧客補填；登出後視窗關閉；讀不到資料時不問
      await page.evaluate(()=>{const p=JSON.parse(localStorage.profiles);p['memberProfiles/B']={uid:'B',displayName:'舊顧客',phone:'0900000000'};localStorage.profiles=JSON.stringify(p);});
      await page.evaluate(()=>window.changeMember('B'));await input.waitFor();assert.equal(await input.inputValue(),'');assert.equal(await center.isVisible(),false);
      await wrap.getByRole('button',{name:'先登出'}).click();await wrap.waitFor({state:'hidden'});
      await page.evaluate(()=>{window.failRead=true;return window.changeMember('B');});await ready();assert.equal(await wrap.isVisible(),false);
      assert.deepEqual(errors,[]);console.log(`PASS ${shop?'77select':'77waxing'} ${label}（姓名欄 ${prefilled}）`);
      await context.close();
    }
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
