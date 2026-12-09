const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),content=fs.readFileSync(path.join(root,'assets/service-care-content.js'),'utf8');
assert.equal(content,fs.readFileSync(path.join(root,'apps-script/ServiceCare.gs'),'utf8'),'email and browser content must match');
const context=vm.createContext({});vm.runInContext(content,context);const care=context.WaxingServiceCare;
for(const [category,item,expected] of [
  [{key:'women'},{name:'私密處VIO全除'},['wax']],
  [{key:'men'},{name:'腹部'},['wax']],
  [{key:'skin'},{name:'修修臉粉刺毛孔大掃除'},['face']],
  [{key:'skin'},{name:'全方位臉部撥筋'},['face','massage']],
  [{key:'skin'},{name:'臉部熱蠟'},['wax']],
  [{key:'skin'},{name:'果酸美背'},['general']],
  [{key:'bust'},{name:'基礎美胸'},['bust']],
  [{key:'new'},{name:'尚未對應服務'},['general']]
])assert.deepEqual(Array.from(care.resolve(category,item)),expected);
for(const [serviceName,expected] of [
  ['女仕熱蠟｜私密處VIO全除',['wax']],['男仕熱蠟｜腹部',['wax']],
  ['臉部保養｜3D提亮更新',['face']],['臉部保養｜原液穩膚保養',['face']],
  ['臉部放鬆｜全方位臉部鬆筋',['face','massage']],
  ['身體放鬆｜基礎胸部放鬆',['bust']],['身體放鬆｜全方位胸放鬆',['bust']],
  ['身體放鬆｜腹部緊實課程',['general']],['身體放鬆｜進階胸腹課程',['bust','general']]
])assert.deepEqual(Array.from(care.forBooking({serviceName}),v=>v.id),expected,serviceName);
assert.deepEqual(Array.from(care.forBooking({serviceName:'肌膚管理｜全方位臉部撥筋',note:'[加購項目] 臉部熱蠟'}),v=>v.id),['face','massage','wax']);
for(const guide of Object.values(care.guides))for(const stage of ['before','during','after'])assert.ok(guide[stage].length);
console.log('PASS: correct service mapping, unknown/body fallback, combined addons, complete stages; browser and Apps Script care content match.');
