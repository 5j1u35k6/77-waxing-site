/* 77select 肌膚小測驗：嵌在商店首頁「AI 保養問答」區塊，免登入，全部在瀏覽器端計算。 */
(function(){
"use strict";
const root=document.querySelector("[data-skin-quiz]");
if(!root)return;
/* ---------- 題目 ---------- */
const PICK={part:"開始之前",t:"這次想保養的是哪個部位？",h:"臉部和身體適合的產品不一樣，選好後會給你對應的題目。",o:[
  ["臉部",{}],["身體",{}],["臉部和身體都想了解",{}]]};

// 臉部計分：o=油性 d=乾性 c=混合 n=中性 s=敏感
const FACE=[
 {t:"洗完臉約 30 分鐘、還沒擦任何保養品時，臉的感覺比較像？",h:"憑直覺選最接近的就好。",o:[
  ["緊繃、乾乾的，想趕快擦乳液",{d:3}],["很舒服，沒什麼特別感覺",{n:3}],["額頭鼻子有點油，臉頰還好",{c:3}],["整張臉很快就開始油亮",{o:3}]]},
 {t:"到了下午，臉上的出油狀況？",o:[
  ["幾乎不出油，有時還會脫屑",{d:2}],["微微有光澤，不太需要處理",{n:2}],["T 字部位明顯出油，臉頰正常",{c:2}],["全臉都油，常需要吸油面紙",{o:2}]]},
 {t:"照鏡子時，毛孔看起來？",o:[
  ["幾乎看不到，膚觸偏細",{d:1,n:1}],["鼻頭附近稍微明顯",{n:1,c:1}],["額頭、鼻子周圍比較明顯",{c:2}],["臉頰也看得到，整體偏粗",{o:2}],["只有臉頰毛孔比較明顯，摸起來粗粗的",{pore:2,d:1}]]},
 {t:"換新保養品或季節交替時，肌膚通常？",o:[
  ["很少有不舒服",{n:1}],["偶爾會有點泛紅或癢",{s:2}],["常常刺刺癢癢、容易泛紅",{s:4}],["比較容易冒痘或長粉刺",{o:1,c:1,acne:1}]]},
 {t:"現在最在意的臉部問題是？",h:"選一個你最想先照顧的。",o:[
  ["膚色暗沉、不夠透亮",{dull:2}],["痘痘、粉刺反覆出現",{acne:2}],["乾燥缺水、上妝容易卡粉",{hydra:2,d:1}],["泛紅、容易敏感",{s:2,calm:1}]]},
 {t:"你目前的臉部保養步驟大概是？",o:[
  ["洗完臉就結束",{r:0}],["洗臉後擦一瓶（乳液或乳霜）",{r:1}],["化妝水、精華、乳液都有",{r:2}],["步驟很多，常常疊擦好幾層",{r:3}]]},
 {t:"你平常有化妝的習慣嗎？",o:[
  ["幾乎每天都會化妝",{mk:2}],["偶爾外出或重要場合才化",{mk:1}],["幾乎不化妝",{}]]},
 {t:"你的卸妝習慣比較像？",o:[
  ["每天都卸妝，沒化妝也會卸",{rm:2}],["有化妝的日子才卸妝",{rm:1}],["幾乎不用卸妝產品",{}]]},
 {t:"你通常怎麼洗臉？",o:[
  ["洗澡時邊洗澡邊洗臉",{shower:1}],["在洗手台另外洗臉",{}]]},
 {t:"哪個生活狀況最符合你？",o:[
  ["長時間待在冷氣房",{d:1,hydra:1}],["常在戶外，日曬比較多",{dull:1}],["常熬夜、作息不規律或壓力大",{acne:1}],["作息算規律，沒有特別狀況",{n:1}]]}
];
FACE.forEach(q=>q.part="臉部");

// 身體計分：light=水蓮花（清爽） rich=白麝香（滋潤）
const BODY=[
 {t:"身體肌膚平常的感覺比較像？",o:[
  ["很容易乾，甚至會脫皮、脫屑",{rich:2,veryDry:1}],["偶爾乾，換季時比較明顯",{rich:1}],["不太乾，容易流汗或覺得黏",{light:2}]]},
 {t:"擦身體乳時，你比較喜歡哪種感覺？",o:[
  ["清爽、很快吸收",{light:2}],["滋潤、有被包覆的感覺",{rich:2}],["都可以",{}]]},
 {t:"身體保養最在意的是？",o:[
  ["膚色暗沉、不均勻",{tone:1}],["乾燥、摸起來粗粗的",{rich:1,dry:1}],["想要透亮有光澤",{glow:1}]]},
 {t:"身體摸起來有顆粒感嗎？",h:"像是手臂上小小的顆粒，或背部、胸口容易長痘痘，都算在這裡。",o:[
  ["沒有，摸起來滑順",{}],["手臂內側或外側有一些小小的顆粒（不是痘痘）",{bump:1}],["背部或身體容易長痘痘，顆粒感比較明顯",{bump:2}]]}
];
BODY.forEach(q=>q.part="身體");

/* ---------- 臉部結果 ---------- */
const TYPES={
 o:{name:"油性肌膚",en:"OILY",desc:"皮脂分泌較旺盛，整天容易出油、毛孔較明顯。重點是溫和控油、保持清爽，同時別忘了補水，避免越洗越油。",
   clean:["用「毛孔淨化潔膚油」清潔，帶走多餘油脂與毛孔髒污","不需要用很強的清潔力，過度清潔反而更容易出油"],
   care:[["清潔","毛孔淨化潔膚油","清潔時使用"],["精華水","前導穩膚水","洗完臉第一步，補水穩膚"],["保濕","修護凝膠","清爽凝膠質地，不厚重"],["白天","水光防曬","保養最後一步"]]},
 d:{name:"乾性肌膚",en:"DRY",desc:"皮脂較少、容易緊繃或脫屑。保養重點是溫和清潔、加強保濕，幫肌膚把水分留住。",
   clean:["用「氨基酸溫和洗」溫和清潔，洗後不緊繃為原則","避免用太熱的水洗臉"],
   care:[["清潔","氨基酸溫和洗","溫和不緊繃"],["精華水","前導穩膚水","可以分 2–3 次輕拍"],["保濕","無香滋潤乳","滋潤鎖水"],["修護","修護凝膠","肌膚特別乾時，當作修護使用"],["加強","亮白油","保養最後再加上，全身都能用"],["白天","水光防曬","每天出門前擦"]]},
 c:{name:"混合肌膚",en:"COMBINATION",desc:"T 字部位容易出油、臉頰偏乾或正常。最適合「分區保養」：油的地方清爽、乾的地方加強保濕。",
   clean:["晚上用「毛孔淨化潔膚油」，卸除一整天的油脂與髒污","早上用「氨基酸溫和洗」溫和清潔"],
   care:[["晚上清潔","毛孔淨化潔膚油","卸除一天的油脂與髒污"],["早上清潔","氨基酸溫和洗","溫和清潔"],["精華水","前導穩膚水","全臉使用"],["精華液","水光緊緻精華液","全臉使用"],["T 字加強","無香滋潤乳／修護凝膠／水光緊緻精華液","依當天肌膚狀況選一種加強"],["白天","水光防曬","清爽不黏膩"]]},
 n:{name:"中性肌膚",en:"NORMAL",desc:"油水相對平衡，狀態穩定。保養重點是維持現況，跟著季節微調保濕度即可。",
   clean:["依肌膚狀況選擇：平常用「氨基酸溫和洗」，出油較多或有上妝時用「毛孔淨化潔膚油」"],
   care:[["清潔","氨基酸溫和洗／毛孔淨化潔膚油","依當天狀況選擇"],["精華水","前導穩膚水","維持穩定的基礎"],["保濕","無香滋潤乳","少量即可，用量可依肌膚狀況調整"],["白天","水光防曬","每天防曬，維持好狀態"]]},
 s:{name:"敏弱肌膚",en:"SENSITIVE",desc:"肌膚對環境或產品變化比較敏銳，容易泛紅、刺癢。保養原則是「少而溫和」，先讓肌膚穩定下來。",
   note:"精華液：肌膚正處於敏感狀態時先不要使用；穩定後可以嘗試水光緊緻精華液，不確定的話可以先詢問 77。",
   clean:["用「氨基酸溫和洗」，洗臉時不要用力搓揉","先暫停去角質或磨砂類產品"],
   care:[["清潔","氨基酸溫和洗","溫和清潔"],["精華水","前導穩膚水","幫助肌膚穩定"],["舒緩","修護凝膠","搭配使用，舒緩不適"],["保濕","無香滋潤乳","無香配方，溫和保濕"],["白天","水光防曬","第一次使用先在下巴小範圍試用"]]}
};
const CONCERN={dull:"暗沉不均",acne:"痘痘粉刺",hydra:"乾燥缺水",calm:"泛紅敏感"};
const ROUTINE=["保養剛起步","基礎保養","完整保養","進階多步驟"];

/* ---------- 狀態 ---------- */
let pickAns=[null], faceAns=Array(FACE.length).fill(null), bodyAns=Array(BODY.length).fill(null);
let flow=[], i=0, lastText="";
const $=id=>root.querySelector('[data-sq="'+id+'"]');
const esc=s=>String(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));

function buildFlow(){
  flow=[[PICK,pickAns,0]];
  const p=pickAns[0];
  if(p===0||p===2)FACE.forEach((q,k)=>flow.push([q,faceAns,k]));
  if(p===1||p===2)BODY.forEach((q,k)=>flow.push([q,bodyAns,k]));
}
function show(v){
  ["intro","quiz","result"].forEach(s=>$(s).hidden=s!==v);
  root.dataset.view=v;
  const top=root.getBoundingClientRect().top;
  if(top<0||top>window.innerHeight*.6){
    const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.scrollIntoView({block:"start",behavior:reduce?"auto":"smooth"});
  }
}

function renderQ(){
  const [q,store,k0]=flow[i], total=pickAns[0]===null?null:flow.length;
  const pad=n=>String(n).padStart(2,"0");
  $("count").textContent=total?pad(i+1)+" / "+pad(total):pad(i+1);
  $("barFill").style.width=total?((i+1)/total*100)+"%":"6%";
  $("qPart").textContent=q.part;
  $("qTitle").textContent=q.t; $("qHint").textContent=q.h||""; $("qHint").hidden=!q.h;
  const box=$("opts"); box.innerHTML="";
  q.o.forEach(([label],k)=>{
    const b=document.createElement("button");
    b.className="opt"; b.type="button"; 
    b.setAttribute("aria-pressed",store[k0]===k?"true":"false");
    b.innerHTML='<span class="k">'+"ABCDEF"[k]+'</span><span></span>';
    b.lastChild.textContent=label;
    b.onclick=()=>{store[k0]=k; if(q===PICK)buildFlow(); renderQ(); setTimeout(()=>{if(store[k0]===k&&flow[i]&&flow[i][0]===q)go(1)},260)};
    box.appendChild(b);
  });
  $("prev").style.visibility=i===0?"hidden":"visible";
  $("next").disabled=store[k0]===null;
  $("next").textContent=(total&&i===total-1)?"看我的結果 →":"下一題 →";
  const qb=$("qBox"); qb.classList.remove("fade"); void qb.offsetWidth; qb.classList.add("fade");
}
function go(d){
  const [,store,k0]=flow[i];
  if(d>0&&store[k0]===null)return;
  if(d>0&&i===flow.length-1){renderResult();show("result");return;}
  i=Math.max(0,Math.min(flow.length-1,i+d)); renderQ();
}
function tally(qs,ans,init){
  const s={...init};
  ans.forEach((k,qi)=>{const w=qs[qi].o[k][1];for(const key in w)s[key]=(s[key]||0)+w[key];});
  return s;
}
const IMG={"oilc": "./skin-quiz/oilc.webp", "cln": "./skin-quiz/cln.webp", "toner": "./skin-quiz/toner.webp", "serum": "./skin-quiz/serum.webp", "gel": "./skin-quiz/gel.webp", "lotion": "./skin-quiz/lotion.webp", "oil": "./skin-quiz/oil.webp", "musk": "./skin-quiz/musk.webp", "lotus": "./skin-quiz/lotus.webp", "cp": "./skin-quiz/cp.webp", "spf": "./skin-quiz/spf.webp"};
const PNAME={oilc:"金緻新肌淨化潔膚油",cln:"HoLy HUHU 潔膚露",toner:"激活新生精華水",serum:"新生反重力精華",gel:"HoLy HUHU 修護凝膠",lotion:"HoLy HUHU 乳液",oil:"纖皙全能奇蹟油",musk:"超激白全效身體乳 plus+ 白麝香",lotus:"超激白全效身體乳 plus+ 水蓮花",cp:"超激光白皙 C 粉",spf:"Rxpért 水光防曬 SPF50+"};
const PRODS=[["毛孔淨化潔膚油","oilc"],["氨基酸溫和洗","cln"],["前導穩膚水","toner"],["水光緊緻精華液","serum"],["修護凝膠","gel"],["無香滋潤乳","lotion"],["亮白油","oil"],["水光防曬","spf"],["白麝香","musk"],["水蓮花","lotus"],["C 粉","cp"]];
const pimgs=str=>PRODS.map(([n,k])=>[str.indexOf(n),k]).filter(x=>x[0]>=0).sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
const tile=k=>`<span class="pshot"><img src="${IMG[k]}" alt="${PNAME[k]}"></span>`;
const rows=care=>`<ul class="routine">${care.map(([a,b,c])=>{const ks=pimgs(b);
  return `<li><span class="pshot${ks.length>1?" multi":""}">${ks.map(k=>`<img src="${IMG[k]}" alt="${PNAME[k]}">`).join("")}</span><span class="ptext"><b>${a}</b><strong class="prod">${b}</strong>${ks.length?`<span class="official">${ks.map(k=>PNAME[k]).join(" ／ ")}</span>`:""}<small>${c}</small></span></li>`;}).join("")}</ul>`;

/* ---------- 臉部結果 ---------- */
function faceResult(withBody){
  const s=tally(FACE,faceAns,{o:0,d:0,c:0,n:0,s:0,dull:0,acne:0,hydra:0,calm:0,r:0});
  const base=["o","c","d","n"].sort((a,b)=>s[b]-s[a])[0];
  const key=s.s>=4?"s":base;
  const T=TYPES[key];
  const concerns=Object.keys(CONCERN).filter(c=>s[c]>0).sort((a,b)=>s[b]-s[a]);
  const top=concerns[0];
  const tags=[];
  if(key==="s")tags.push("底層偏"+TYPES[base].name.replace("肌膚",""));
  else if(s.s>=2)tags.push("偶爾敏感");
  concerns.forEach(c=>tags.push("在意"+CONCERN[c]));
  if(s.pore>0)tags.push("臉頰毛孔較明顯");
  tags.push(ROUTINE[s.r]);
  if(s.mk>0)tags.push("有化妝習慣");
  const overClean=s.rm>=2&&(s.mk||0)<2, shower=s.shower>0, barrier=overClean||shower;
  const C=barrier?{
    clean:["用「氨基酸溫和洗」溫和清潔，不要過度清潔","沒化妝的日子不需要卸妝","洗臉時不要用力搓揉"],
    care:[["清潔","氨基酸溫和洗","溫和清潔，先讓肌膚休息"],["精華水","前導穩膚水","每種肌膚都適合，洗完臉第一步補水"],["修護","修護凝膠","給肌膚溫和的照顧"],["保濕","無香滋潤乳","補充滋潤，把水分留住"],["白天","水光防曬","每天出門前擦"]]}:T;
  if(barrier)tags.unshift("需要多一點保濕");

  const cOK=!barrier&&(key==="o"||key==="c"||(key!=="s"&&s.dull>0));
  let extra="";
  if((key==="s"||barrier)&&s.dull>0){
    extra=`<div class="pick"><span class="lbl">美白提亮｜等肌膚穩定再開始</span>
      <p>肌膚比較敏感，或正在加強保濕的這段時間，先暫停 C 粉會比較安心。先照上面的保養讓肌膚穩定下來，之後再詢問 77 是否適合加入。</p></div>`;
  }else if(cOK){
    const how=key==="d"?"乾性肌膚使用時，要搭配無香滋潤乳，或混在最後一步保養品裡一起擦。":(key==="o"||key==="c")?"油性、混合肌膚很適合加入日常保養。":"";
    extra=`<div class="pick"><div class="pick-head">${tile("cp")}<span class="lbl">進階保養｜超激光白皙 C 粉</span></div>
      <p>${s.dull>0?"你提到在意膚色暗沉，":""}C 粉可以幫助膚色看起來更透亮。${how}${s.s>=2?"肌膚正在泛紅、敏感的時候先暫停使用，穩定後再繼續。":""}使用期間白天記得確實防曬。</p></div>`;
  }else if(top==="acne"){
    extra=`<div class="pick"><span class="lbl">保養小重點｜痘痘粉刺</span><p>先把清潔與保濕做穩定，避免用手擠壓。若痘痘反覆、紅腫疼痛，建議諮詢皮膚科醫師。</p></div>`;
  }else if(top==="calm"||key==="s"){
    extra=`<div class="pick"><span class="lbl">保養小重點｜先穩定再加法</span><p>新產品一次只加一樣，先在耳後或下巴小範圍試用。泛紅刺癢持續的話，建議諮詢皮膚科醫師。</p></div>`;
  }else if(top==="hydra"){
    extra=`<div class="pick"><span class="lbl">保養小重點｜補水鎖水</span><p>前導穩膚水可以分 2–3 次輕拍，再用乳液把水分留住。冷氣房裡記得多喝水。</p></div>`;
  }
  const poreTip=s.pore>0?`<div class="pick"><span class="lbl">保養小重點｜臉頰毛孔粗糙</span>
      <p>臉頰毛孔明顯、摸起來粗粗的，很多時候是肌膚缺水。洗完臉先用前導穩膚水分 2–3 次輕拍臉頰，再擦無香滋潤乳把水分留住。清潔時溫和就好，不要用力搓揉或過度清潔。</p></div>`:"";
  const routineTip=s.r===0?"你目前只有洗臉，建議先從「清潔 → 前導穩膚水 → 保濕 → 白天防曬」開始就很好。":
                   s.r===3?"你的步驟比較多，可以試著精簡，避免疊擦太多造成負擔。":"";
  const mkTip=s.mk>0?`<div class="pick"><span class="lbl">上妝前推薦｜前導穩膚水</span>
      <p>有化妝的你非常推薦前導穩膚水！上妝前先擦，讓妝感更服貼。</p></div>`:"";
  const barrierTip=barrier?`<div class="pick" style="background:var(--blush)"><span class="lbl">貼心提醒｜肌膚屏障需要多一點照顧</span>
      <p>${overClean?"沒有化妝的日子也每天卸妝，肌膚可能會被清潔得比較多。":""}${shower?"邊洗澡邊洗臉時，熱水和蒸氣比較容易帶走臉上的水分。":""}</p>
      <p>很多人會因為覺得臉不夠乾淨而加強清潔，結果肌膚反而變得比較油。其實這有可能是肌膚太乾、水分不夠，才用出油來保護自己。${key==="o"||key==="c"?"你的結果偏油，也有可能和缺水有關喔。":""}</p>
      <p>${overClean?"沒化妝的日子，用溫和的潔膚露清潔就可以了。":""}${shower?"可以試試洗完澡後，在洗手台另外洗臉。":""}先把保濕做好，有任何不確定的地方，都歡迎詢問 77。</p></div>`:"";
  const bodyHint=withBody?"":`<div class="body-care"><strong>BODY CARE / 身體保養</strong>
      <p>想一起照顧身體嗎？再測一次時選「身體」，就會推薦適合你的香氛美白乳液和亮白油。</p></div>`;

  const html=`
    <div class="type">
      <span class="eyebrow">77select / Face · ${T.en}</span>
      <span class="name">${T.name}</span>
      <div class="tags">${tags.map(t=>`<span class="tag">${t}</span>`).join("")}</div>
      <p style="margin-top:6px">${T.desc}</p>
    </div>
    <div class="sec"><h3>清潔建議</h3><ul>${C.clean.map(x=>`<li>${x}</li>`).join("")}</ul></div>
    <div class="sec"><h3>保養提案</h3>${barrier?`<p class="disc">建議先用以下溫和的組合，讓肌膚慢慢回到穩定的狀態：</p>`:""}${rows(C.care)}
      ${routineTip?`<p class="disc">${routineTip}</p>`:""}
      ${T.note?`<p class="disc">${T.note}</p>`:""}
    </div>
    ${barrierTip}${poreTip}${extra}${mkTip}${bodyHint}`;
  const text=`【臉部】${T.name}
特點：${tags.join("、")}
推薦搭配：${C.care.map(x=>x[1]).join("、")}${cOK&&key!=="s"?"、超激光白皙 C 粉":""}
我的回答：
${FACE.map((q,qi)=>`${qi+1}. ${q.o[faceAns[qi]][0]}`).join("\n")}`;
  return {html,text};
}

/* ---------- 身體結果 ---------- */
function bodyResult(){
  const s=tally(BODY,bodyAns,{light:0,rich:0,tone:0,dry:0,glow:0,veryDry:0,bump:0});
  const diff=s.rich-s.light;
  let pickName,pickWhy,lotionRow;
  if(diff>0){
    pickName="白麝香";pickWhy="你的身體肌膚比較容易乾，或喜歡滋潤的感覺，白麝香質地較滋潤，擦完有被包覆的舒服感。";
    lotionRow=["美白乳","香氛美白乳液（白麝香）","質地較滋潤，適合容易乾燥的身體肌膚"];
  }else if(diff<0){
    pickName="水蓮花";pickWhy="你喜歡清爽好吸收的感覺，水蓮花質地較清爽，擦完不黏膩。";
    lotionRow=["美白乳","香氛美白乳液（水蓮花）","質地較清爽，好推好吸收"];
  }else{
    pickName="水蓮花／白麝香";pickWhy="你的身體肌膚狀態介於中間，兩款都適合，可以依季節或當天想要的膚觸選擇。";
    lotionRow=["美白乳","香氛美白乳液（水蓮花／白麝香）","想要清爽選水蓮花，想要滋潤選白麝香"];
  }
  let headName="香氛美白乳液<br>"+pickName, headText="香氛美白乳液（"+pickName+"）", oilRow=["光澤","亮白油","可以和香氛美白乳液混在一起擦，身體又白又亮"];
  if(s.veryDry){
    headName="無香滋潤乳<br>＋ 亮白油"; headText="無香滋潤乳";
    pickWhy="你的身體肌膚很乾，甚至會脫皮、脫屑。無香滋潤乳加上亮白油，會比水蓮花或白麝香更滋潤，最適合非常乾燥的肌膚。肌膚狀態穩定後，想美白可以詢問 77 搭配香氛美白乳液。";
    lotionRow=["滋潤","無香滋潤乳","身體也能用，非常適合很乾燥的肌膚"];
    oilRow=["光澤","亮白油","可以和無香滋潤乳混在一起擦，更滋潤、更有光澤"];
  }
  const isDry=s.veryDry||s.rich>s.light||s.dry>0;
  const washRows=[];
  if(isDry)washRows.push(["身體清潔","氨基酸溫和洗","身體偏乾，洗澡時用溫和的潔膚露清潔，不緊繃"]);
  if(s.bump===1)washRows.push(["局部清潔","毛孔淨化潔膚油","洗澡時用在手臂等有小顆粒的地方"]);
  let mainRows=[...washRows,lotionRow,oilRow], extraSec="";
  if(s.bump>=2){
    headName="毛孔淨化潔膚油<br>＋ 修護凝膠"; headText="毛孔淨化潔膚油＋修護凝膠";
    pickWhy="你的身體顆粒感比較明顯。洗澡時先用毛孔淨化潔膚油清潔顆粒感明顯的地方（例如背部、胸口），洗完再擦修護凝膠，清爽不厚重。"+(isDry?"身體其他偏乾的地方，可以用氨基酸溫和洗溫和清潔。":"");
    mainRows=[...(isDry?[["身體清潔","氨基酸溫和洗","身體偏乾的地方，用溫和的潔膚露清潔"]]:[]),["局部清潔","毛孔淨化潔膚油","洗澡時用在顆粒感明顯的地方"],["保養","修護凝膠","清爽凝膠質地，洗完澡後擦在顆粒感明顯的地方"]];
    extraSec=`<div class="sec"><h3>日常身體保養，還可以搭配</h3>${rows([lotionRow,oilRow])}</div>`;
  }
  const cpBody=!s.veryDry&&(s.tone>0||s.glow>0);
  const tags=[];
  if(s.bump>=2)tags.push("身體顆粒感");else if(s.bump===1)tags.push("手臂有小顆粒");
  if(s.veryDry)tags.push("非常乾燥");else if(s.rich>s.light)tags.push("偏乾");else if(s.light>s.rich)tags.push("喜歡清爽");else tags.push("乾燥度適中");
  if(s.tone)tags.push("在意膚色不均");
  if(s.dry)tags.push("在意乾燥粗糙");
  if(s.glow)tags.push("想要光澤感");
  const html=`
    <div class="type">
      <span class="eyebrow">77select / Body care</span>
      <span class="name">${headName}</span>
      <div class="tags">${tags.map(t=>`<span class="tag">${t}</span>`).join("")}</div>
      <p style="margin-top:6px">${pickWhy}</p>
    </div>
    <div class="sec"><h3>推薦搭配</h3>${rows(mainRows)}</div>${extraSec}${cpBody?`
    <div class="pick"><div class="pick-head">${tile("cp")}<span class="lbl">想要更美白 Plus｜超激光白皙 C 粉</span></div>
      <p>${s.tone?"你提到在意膚色不均，":"你想要身體更透亮，"}想再加強美白的話，可以搭配 C 粉。取少量混進香氛美白乳液裡一起擦就可以了。白天出門記得擦水光防曬。</p></div>`:""}${s.veryDry?`
    <div class="pick"><span class="lbl">想要更白｜先保濕，再提亮</span>
      <p>身體比較乾的時候，先把保濕做好最重要。等肌膚狀態穩定下來，我們再一起來做提亮方案，搭配 C 粉讓膚色更透亮。</p></div>`:""}
    <div class="sec"><h3>使用小提醒</h3><ul>${s.bump>=2?`
      <li>如果痘痘紅腫、疼痛，或範圍越來越大，建議先諮詢皮膚科醫師</li>`:""}
      <li>香氛美白乳液是身體專用的美白乳，請不要擦在臉上</li>
      <li>亮白油和乳液可以混在一起，同時擦就好</li>
      <li>亮白油全身上下都能用，頭髮、臉部、身體和私密處都可以</li>
      <li>想知道兩款香氛美白乳液的差異，可以直接詢問 77</li>
    </ul></div>`;
  const text=`【身體】${s.bump>=2?headText:headText+"＋亮白油"}${mainRows.filter(r=>/潔膚油|溫和洗/.test(r[1])&&!headText.includes(r[1])).map(r=>"＋"+r[1]).join("")}${cpBody?"＋超激光白皙 C 粉（加強美白）":""}
特點：${tags.join("、")}
我的回答：
${BODY.map((q,qi)=>`${qi+1}. ${q.o[bodyAns[qi]][0]}`).join("\n")}`;
  return {html,text};
}

function renderResult(){
  const p=pickAns[0], doFace=p===0||p===2, doBody=p===1||p===2;
  let html="", texts=[];
  if(doFace){const r=faceResult(doBody);html+=(doBody?`<div class="part-label"><span class="eyebrow">01 · 臉部</span></div>`:"")+`<div class="note fade">${r.html}</div>`;texts.push(r.text);}
  if(doBody){const r=bodyResult();html+=(doFace?`<div class="part-label"><span class="eyebrow">02 · 身體</span></div>`:"")+`<div class="note fade">${r.html}</div>`;texts.push(r.text);}
  $("notes").innerHTML=html;
  lastText=`【77select 肌膚小筆記】\n${texts.join("\n\n")}\n\n想請綺綺幫我看看適合的保養～
（本結果為初步判斷，不代表醫療作用）`;
  $("copyFallback").hidden=true; $("toast").textContent="";
}

async function copyResult(){
  try{await navigator.clipboard.writeText(lastText);$("toast").textContent="已複製，可以貼給綺綺了";}
  catch(e){const t=$("copyFallback");t.value=lastText;t.hidden=false;t.focus();t.select();
    $("toast").textContent="請長按或按 Ctrl/⌘+C 複製下方文字";}
}
function restart(){
  pickAns=[null];faceAns=Array(FACE.length).fill(null);bodyAns=Array(BODY.length).fill(null);
  buildFlow();i=0;renderQ();show("quiz");
}
$("start").onclick=restart;
$("again").onclick=restart;
$("prev").onclick=()=>go(-1);
$("next").onclick=()=>go(1);
$("copy").onclick=copyResult;
buildFlow();
})();
