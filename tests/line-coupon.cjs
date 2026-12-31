// 壽星派券後端：管理員驗證、好友確認、內容檢查、防重送、紀錄。不連 LINE 與正式資料。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),id=c=>'U'+c.repeat(32),FRIEND=id('a'),BLOCKED=id('b'),LEGACY=id('c');
class FakeDate extends Date{constructor(...a){super(...(a.length?a:[Date.UTC(2026,11,31,3)]));}static now(){return Date.UTC(2026,11,31,3);}}
function runtime({admin=true,push=()=>[200,'{}'],patch,batchDown=false,profileDown=false}={}){
  const docs=new Map(),pushes=[];
  const reply=([code,text])=>({getResponseCode:()=>code,getContentText:()=>text});
  const fetchAll=list=>{const out=list.map(one);if(batchDown&&list[0].url.endsWith('/push'))throw Error('Address unavailable');return out;};
  const one=r=>{
    if(r.url.includes('/profile/'))return reply(r.url.endsWith(BLOCKED)?[404,'{"message":"Not found"}']:[200,'{}']);
    const entry={key:r.headers['X-Line-Retry-Key'],...JSON.parse(r.payload)};pushes.push(entry);const answer=push(entry,pushes.length);if(!answer)throw Error('timeout');return reply(answer);
  };
  const c=vm.createContext({console:{log(){},info(){},warn(){},error(){}},Date:FakeDate,Math,JSON,encodeURIComponent,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='LINE_CHANNEL_ACCESS_TOKEN'?'t':null})},
    Utilities:{formatDate:()=>'2026-12-31'},UrlFetchApp:{fetchAll,fetch:(_url,r)=>one(r)}});
  for(const f of ['IdentityLink.gs','Code.gs','LineNotify.gs','LineCoupon.gs'])vm.runInContext(fs.readFileSync(path.join(root,'apps-script',f),'utf8'),c);
  c.json_=x=>JSON.parse(JSON.stringify(x));c.recordAdmin_=()=>{if(!admin)throw Error('admin_required');return 'admin';};
  c.identityAdminGetDoc_=(col,uid)=>{if(profileDown)throw Error('firestore_admin_get_503');return col==='memberProfiles'&&uid==='old-member'?{lineId:LEGACY}:null;};
  c.identityAdminPatchDoc_=patch||((col,key,data)=>docs.set(`${col}/${key}`,data));
  return {docs,pushes,post:payload=>c.doPost({postData:{contents:JSON.stringify({idToken:'x',...payload})}})};
}
const person=(uid,name='小美')=>({requestId:crypto.randomUUID(),uid,name,customerKey:'0912345678',phone:'0912345678'});
const body=(recipients,extra={})=>({action:'coupon_send',month:1,expires:'2027-01-31',coupons:[{item:'女士熱蠟｜全腿',type:'discount',amount:200},{item:'肌膚管理｜CICA',type:'price',amount:1299}],recipients,...extra});

let r=runtime({admin:false});
assert.equal(r.post(body([person('line_'+FRIEND)])).code,'admin_required');assert.equal(r.pushes.length,0);

r=runtime();
assert.deepEqual(r.post({action:'coupon_check',uids:['line_'+FRIEND,'line_'+BLOCKED,'old-member','anon']}).states,{['line_'+FRIEND]:'ready',['line_'+BLOCKED]:'not_friend','old-member':'ready',anon:'no_line'});
assert.equal(r.pushes.length,0,'checking never sends');

const people=[person('line_'+FRIEND),person('line_'+BLOCKED),person('old-member','阿明'),person('anon')];
let out=r.post(body(people));
assert.deepEqual(out.results.map(x=>x.state),['sent','not_friend','sent','no_line']);
assert.deepEqual(r.pushes.map(p=>[p.to,p.key]),[[FRIEND,people[0].requestId],[LEGACY,people[2].requestId]]);
const text=JSON.stringify(r.pushes[0].messages);
for(const part of ['小美','女士熱蠟｜全腿','折抵 NT$200','肌膚管理｜CICA','優惠價 NT$1,299','使用期限：2027/01/31'])assert.ok(text.includes(part),part);
assert.equal(r.docs.size,2);const saved=r.docs.get('customers/coupon_'+people[0].requestId);
assert.equal(saved.kind,'customer_coupon');assert.equal(saved.birthdayMonth,1);assert.equal(saved.coupons.length,2);assert.equal(saved.sentBy,'admin');

r=runtime({push:()=>[409,'{"message":"The retry key is already accepted"}']});
assert.equal(r.post(body([person('line_'+FRIEND)])).results[0].state,'sent','an accepted retry counts as sent');assert.equal(r.docs.size,1);
r=runtime({push:(_p,n)=>n===1?[429,'{"message":"You have reached your monthly limit."}']:[500,'{}']});
assert.deepEqual(r.post(body([person('line_'+FRIEND),person('old-member')])).results.map(x=>x.state),['quota','failed']);assert.equal(r.docs.size,0);
r=runtime({patch(){throw Error('firestore_admin_patch_500');}});
assert.deepEqual(r.post(body([person('line_'+FRIEND)])).results.map(x=>[x.state,x.recorded]),[['sent',false]]);

// 整批連線中斷：逐筆用同一個編號確認；還是連不上的標成待確認，不說「沒有送出」。
const seen=new Set();let tries=0;
r=runtime({batchDown:true,push:p=>{if(seen.has(p.key))return ++tries===1?[409,'{}']:null;seen.add(p.key);return [200,'{}'];}});
assert.deepEqual(r.post(body([person('line_'+FRIEND),person('old-member')])).results.map(x=>x.state),['sent','uncertain']);assert.equal(r.docs.size,1);
r=runtime({profileDown:true});assert.deepEqual(r.post({action:'coupon_check',uids:['old-member','line_'+FRIEND]}).states,{'old-member':'unknown',['line_'+FRIEND]:'ready'});

r=runtime();const one=[person('line_'+FRIEND)];
for(const extra of [{coupons:[]},{coupons:[{item:'',type:'discount',amount:1}]},{coupons:[{item:'a',type:'free',amount:1}]},{coupons:[{item:'a',type:'price',amount:0}]},{coupons:[{item:'a',type:'price',amount:1.5}]},{month:13},{expires:'2026-12-30'},{expires:'2027-02-30'}])assert.equal(r.post(body(one,extra)).code,'invalid_coupon',JSON.stringify(extra));
for(const recipients of [[],[{uid:'x',requestId:'bad'}],[one[0],one[0]],Array.from({length:21},()=>person('line_'+FRIEND))])assert.equal(r.post(body(recipients)).code,'invalid_recipient');
assert.equal(r.pushes.length,0);
console.log('PASS: birthday coupons need an admin, reach friends only, reject bad input, never resend an accepted request, and are recorded.');
