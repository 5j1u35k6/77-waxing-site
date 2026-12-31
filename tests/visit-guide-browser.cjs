// 預約須知與如何前往（/services/）：Firebase 全部用假資料，不讀正式預約。
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const items=(...names)=>names.map((name,index)=>({id:'i'+index+name,name,description:'',durationLabel:'',priceLabel:''}));
const group=(title,...names)=>({id:title,title,priceTitle:title,kind:'main',desc:'',items:items(...names)});
const catalog=[
  {key:'women',slug:'women-waxing',name:'女士熱蠟',en:'',intro:'',notes:[],groups:[group('主部位','私密處 VIO 全除','全腿')]},
  {key:'men',slug:'men-waxing',name:'男士熱蠟',en:'',intro:'',notes:[],groups:[group('主部位','胸腹')]},
  {key:'skin',slug:'skin-care',name:'肌膚管理',en:'',intro:'',notes:[],groups:[group('清粉刺保養','日常清粉刺','全臉細緻清潔')]},
  {key:'body',slug:'body-relaxation',name:'身體放鬆',en:'',intro:'',notes:[],groups:[group('身體項目','基礎胸部放鬆','腹部緊實課程')]},
  {key:'empty',slug:'empty',name:'沒有項目',en:'',intro:'',notes:[],groups:[]},
];
const bookings=[
  {status:'confirmed',preferredDate:'2027-01-09',preferredTime:'14:00',serviceName:'肌膚管理｜全臉細緻清潔',customerGender:'female',note:''},
  {status:'confirmed',preferredDate:'2027-01-03',preferredTime:'11:00',serviceName:'女士熱蠟｜全腿、肌膚管理｜日常清粉刺',customerGender:'female',note:''},
  {status:'cancelled',preferredDate:'2027-01-01',preferredTime:'10:00',serviceName:'女士熱蠟｜全腿',note:''},
  {status:'completed',preferredDate:'2026-12-01',preferredTime:'10:00',serviceName:'女士熱蠟｜全腿',note:''},
];
let mode='guest';
const js=(res,body)=>{res.setHeader('Content-Type','text/javascript');res.end(body);};
const server=http.createServer((req,res)=>{
  const route=new URL(req.url,'http://test').pathname;
  if(route==='/assets/service-catalog-store.js')return js(res,mode==='broken'?'export const loadCatalog=async()=>{throw new Error("offline")};export const publicCatalog=x=>x;':`export const loadCatalog=async()=>${JSON.stringify(catalog)};export const publicCatalog=x=>x;`);
  if(route==='/assets/public-firebase.js')return js(res,`export const getPublicFirebase=()=>({db:{},auth:{authStateReady:async()=>{},currentUser:${mode==='member'?'{uid:"m1",isAnonymous:false}':'{uid:"a1",isAnonymous:true}'}}});`);
  const file=path.join(root,route.endsWith('/')?route+'index.html':route);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',{'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'}[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch();
  try{
    const errors=[],shots=process.env.SHOTS;
    const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:shots?2:1});await context.clock.setFixedTime(new Date('2026-12-31T16:00:00+08:00'));
    await context.route('https://www.gstatic.com/firebasejs/**',route=>route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:`export const collection=(_db,name)=>name;export const where=(...args)=>args;export const query=(...args)=>args;export const getDocs=async([name,[field,,uid]])=>{if(name!=='bookings'||field!=='ownerUid'||uid!=='m1')throw new Error('unexpected query');return {docs:${JSON.stringify(bookings)}.map(row=>({data:()=>row}))};};`}));
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    const open=async(next,query='')=>{mode=next;await page.goto(origin+'/services/'+query);await page.locator('#cats button').first().waitFor();await page.waitForTimeout(150);};
    const guide=()=>page.locator('#guide').innerText();
    const noOverflow=async()=>{for(const width of [320,390,1280]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no sideways scroll at '+width);}await page.setViewportSize({width:390,height:844});};
    const shot=async name=>{if(!shots)return;await page.screenshot({path:path.join(shots,'手機-'+name+'.png'),fullPage:true});await page.setViewportSize({width:1280,height:900});await page.screenshot({path:path.join(shots,'桌機-'+name+'.png'),fullPage:true});await page.setViewportSize({width:390,height:844});};

    await open('guest');
    assert.deepEqual(await page.locator('#cats button').allInnerTexts(),['女士熱蠟','男士熱蠟','肌膚管理','身體放鬆']);
    assert.equal(await page.locator('#mine').isHidden(),true);assert.equal(await guide(),'');
    await page.getByRole('button',{name:'女士熱蠟'}).click();assert.match(await guide(),/0\.5 公分/);assert.match(await guide(),/例假前後 5 天/);assert.equal(await page.locator('#items').isHidden(),true);
    await shot('自己選分類');
    await page.getByRole('button',{name:'男士熱蠟'}).click();assert.doesNotMatch(await guide(),/例假/);
    await page.getByRole('button',{name:'肌膚管理'}).click();assert.match(await guide(),/做臉前一週/);assert.equal(await page.locator('#items').isHidden(),true);
    await page.getByRole('button',{name:'身體放鬆'}).click();assert.equal(await guide(),'');await page.getByRole('button',{name:'基礎胸部放鬆'}).click();assert.match(await guide(),/隆乳/);
    assert.match(await page.locator('#deposit').textContent(),/NT\$1000/);await noOverflow();

    await open('member');
    assert.match(await page.locator('.bk').innerText(),/已確認[\s\S]*1 月 3 日（日）11:00/);assert.match(await guide(),/0\.5 公分/);assert.match(await guide(),/做臉前一週/);
    assert.equal(await page.locator('#mine button').count(),2,'only upcoming active bookings');await noOverflow();await shot('自動帶出預約');
    await page.locator('#mine button').nth(1).click();assert.match(await page.locator('.bk').innerText(),/1 月 9 日/);assert.doesNotMatch(await guide(),/0\.5 公分/);

    await open('guest','?for=face,nope,toString');assert.match(await guide(),/做臉前一週/);assert.doesNotMatch(await guide(),/0\.5 公分/);
    await open('member','?for=wax');assert.match(await guide(),/0\.5 公分/);assert.doesNotMatch(await guide(),/做臉前一週/,'linked guide wins over the next booking');await page.locator('#mine button').nth(1).click();assert.match(await guide(),/做臉前一週/);
    for(const [old,name] of [['women-waxing','女士熱蠟'],['skin-care','肌膚管理']]){mode='member';await page.goto(origin+'/services/'+old+'/');await page.waitForURL('**/services/?c='+old);await page.locator('#cats button[aria-pressed=true]').waitFor();await page.waitForTimeout(150);assert.equal(await page.locator('#care button[aria-pressed=true]').innerText(),name,'old category address keeps its category');}
    await page.goto(origin+'/services/bust-care/');await page.waitForURL('**/services/?c=body-relaxation');await page.locator('#items button').first().waitFor();
    await page.getByRole('button',{name:'腹部緊實課程'}).click();assert.match(await guide(),/請勿空腹或過飽/);
    await open('broken');assert.equal(await page.locator('#cats button').count(),5);await page.getByRole('button',{name:'臉部鬆筋'}).click();assert.match(await guide(),/請勿空腹或過飽/);
    assert.deepEqual(errors,[]);console.log('PASS: visit guide for guests, members, linked guides and catalog failure; no sideways scroll at 320/390/1280px. Firebase mocked.');
  }finally{await browser.close();server.close();}
})().catch(error=>{server.close();console.error(error);process.exitCode=1;});
