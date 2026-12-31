// 後台「顧客資料 → 生日篩選」：選月份看壽星，選好優惠券後用 LINE 官方帳號派給勾選的顧客。
// 實際推播與紀錄在 apps-script/LineCoupon.gs；派過的紀錄存在 customers/coupon_*（kind=customer_coupon）。
import { normalizeRecordPhone } from './customer-record-data.js?v=20261208-1';
import { loadCatalog, publicCatalog } from './service-catalog-store.js?v=20261209-dur0b';
import { DEFAULT_RECORD_ENDPOINT, validRecordEndpoint } from './customer-record-upload-api.js?v=20261026-audit1';

const LEGACY_ENDPOINT='https://script.google.com/macros/s/AKfycby1y-oojBtmNsT8T1UPMydCTPkaZIjRss7QvxXkWi2duOs4mKI8p3tbIzvhi2xwd_Zb/exec';
const LINE_ID=/^U[0-9a-f]{32}$/;
const MAX_ROWS=10,SEND_CHUNK=20,CHECK_CHUNK=100,RECENT_DAYS=300;
const STATE_TEXT={ready:'可以派券',not_friend:'未加好友或已封鎖',no_line:'沒有綁定 LINE',unknown:'尚未確認'};
const RESULT_TEXT={sent:'已派券',not_friend:'未加好友或已封鎖，沒有送出',no_line:'沒有綁定 LINE，沒有送出',unknown:'LINE 暫時沒有回應，沒有送出',quota:'官方帳號本月訊息則數已用完，沒有送出',failed:'沒有送出，請稍後再試',uncertain:'結果待確認，請再按一次'};
// 放在模組層級：派券中切到別的頁面再回來，仍沿用同一個編號，也記得剛派過誰。
const requestIds=new Map(),justSent=new Set();
let sending=false;
const warnLeaving=event=>{event.preventDefault();event.returnValue='';};
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const taipei=(date=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(date);
const birthParts=value=>{const m=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?{year:Number(m[1]),month:Number(m[2]),day:Number(m[3])}:null;};

export function lineIdOf(uid,profile={}){
  const own=String(uid||'').startsWith('line_')?String(uid).slice(5):'';
  return [own,profile.lineUserId,profile.lineId].map(v=>String(v||'').trim()).find(v=>LINE_ID.test(v))||'';
}
// 下一個到來的該月份（含本月）的最後一天，當作預設使用期限。
export function defaultExpiry(month,today=taipei()){
  const [year,current]=today.split('-').map(Number),target=month<current?year+1:year;
  return `${target}-${String(month).padStart(2,'0')}-${new Date(Date.UTC(target,month,0)).getUTCDate()}`;
}
// 顧客名單（預約＋紙本）加上有填生日、但還沒預約過的 LINE 會員，每人找出最近使用的 LINE 帳號。
export function birthdayCustomers(customers,profiles){
  const map=new Map([...customers].map(([key,row])=>[key,{...row,uids:[...(row.uids||[])]}]));
  const known=new Set([...map.values()].flatMap(row=>row.uids));
  for(const [uid,profile] of profiles){
    if(known.has(uid)||!lineIdOf(uid,profile)||!birthParts(profile.birthday))continue;
    const key=normalizeRecordPhone(profile.phone)||`member|${uid}`,row=map.get(key);
    if(row){row.uids.push(uid);if(!birthParts(row.birthday))row.birthday=profile.birthday;}
    else map.set(key,{key,name:profile.fullName||profile.displayName||profile.lineName||'未命名',phone:profile.phone||'',birthday:profile.birthday,lineId:'LINE 已綁定',count:0,last:'',services:new Set(),uids:[uid]});
  }
  const owners=new Map();
  for(const row of map.values()){
    row.uid=[...row.uids].reverse().find(uid=>lineIdOf(uid,profiles.get(uid)))||'';
    row.lineUserId=row.uid?lineIdOf(row.uid,profiles.get(row.uid)):'';
    if(row.lineUserId)owners.set(row.lineUserId,[...(owners.get(row.lineUserId)||[]),row]);
  }
  // 同一個 LINE 幫別人預約過時，不預設勾選，避免把別人的券傳給預約的人。
  for(const row of map.values()){
    const profile=profiles.get(row.uid)||{},memberPhone=normalizeRecordPhone(profile.phone);
    row.sharedWith=(owners.get(row.lineUserId)||[]).filter(other=>other!==row).map(other=>other.name);
    if(!row.sharedWith.length&&row.lineUserId&&memberPhone&&memberPhone!==normalizeRecordPhone(row.phone))row.sharedWith=[profile.fullName||profile.displayName||'另一位會員'];
    if(!birthParts(row.birthday)&&!row.sharedWith.length&&birthParts(profile.birthday))row.birthday=profile.birthday;
  }
  return [...map.values()];
}
export function birthdaysInMonth(rows,month){
  return rows.filter(row=>birthParts(row.birthday)?.month===month).sort((a,b)=>birthParts(a.birthday).day-birthParts(b.birthday).day||String(a.name).localeCompare(String(b.name),'zh-Hant'));
}

export function mountBirthdayView(host,{auth,getCustomers,getProfiles,getCoupons,getSettings,openCustomer,onBack}){
  const uid=auth.currentUser?.uid,states=new Map(),checking=new Set();
  let month=Number(taipei().slice(5,7)),choices=new Map(),results=new Map(),rows=[],items=[],coupons=[{item:'',type:'discount',amount:''}],busy=false,expiryEdited=false;
  host.innerHTML=`<section data-birthday-view><div class="admin-view-head"><div><span class="tag">BIRTHDAY</span><h3>生日篩選</h3></div><div class="admin-head-actions"><button class="btn" type="button" data-birthday-back>返回顧客資料</button></div></div>
  <div class="birthday-months" role="group" aria-label="選擇生日月份">${Array.from({length:12},(_,i)=>`<button type="button" data-birthday-month="${i+1}">${i+1} 月</button>`).join('')}</div>
  <p class="muted" data-birthday-summary></p>
  <div class="birthday-table-wrap"><table><thead><tr><th><input type="checkbox" data-birthday-all aria-label="全選可以派券的壽星"></th><th>姓名</th><th>生日</th><th>手機號碼</th><th>LINE</th><th>派券紀錄</th></tr></thead><tbody data-birthday-rows></tbody></table></div>
  <section class="birthday-coupons"><h4>優惠券</h4><p class="muted">一列是一張優惠券，會一起放在同一則 LINE 訊息裡。</p><div data-coupon-rows></div>
  <div class="coupon-steps"><button type="button" data-coupon-add aria-label="新增一列">＋</button><button type="button" data-coupon-remove aria-label="移除最後一列">－</button></div>
  <label class="coupon-expiry">使用期限<input type="date" data-coupon-expiry></label>
  <div class="actions"><button class="btn dark" type="button" data-coupon-send></button><span role="status" data-coupon-status></span></div></section></section>`;
  const root=host.querySelector('[data-birthday-view]'),$=selector=>root.querySelector(selector),status=text=>{$('[data-coupon-status]').textContent=text;};
  const active=()=>root.isConnected&&Boolean(uid)&&auth.currentUser?.uid===uid;
  const canSend=row=>Boolean(row.uid)&&!['not_friend','no_line'].includes(states.get(row.uid));
  const sentRecord=row=>getCoupons().filter(c=>c.customerKey===row.key&&Number(c.birthdayMonth)===month&&Date.now()-Date.parse(c.sentAt)<RECENT_DAYS*86400000).sort((a,b)=>String(b.sentAt).localeCompare(String(a.sentAt)))[0];
  const chosen=row=>canSend(row)&&(choices.has(row.key)?choices.get(row.key):!sentRecord(row)&&!justSent.has(`${row.key}|${month}`)&&!row.sharedWith.length);
  const selected=()=>rows.filter(chosen);

  async function call(action,payload){
    const configured=String(getSettings().appsScriptUrl||'').trim(),endpoint=!configured||configured===LEGACY_ENDPOINT||!validRecordEndpoint(configured)?DEFAULT_RECORD_ENDPOINT:configured;
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(120000),body:JSON.stringify({action,idToken:await auth.currentUser.getIdToken(),...payload})});
    const result=await response.json();
    if(result.service!=='coupon-v1')throw new Error('service unavailable');
    if(!result.ok){const error=new Error(result.message);error.friendly=result.code!=='coupon_failed';throw error;}
    return result;
  }
  async function check(){
    const uids=[...new Set(rows.map(row=>row.uid).filter(id=>id&&!states.has(id)&&!checking.has(id)))];
    if(!uids.length)return;
    uids.forEach(id=>checking.add(id));drawRows();
    for(let i=0;i<uids.length;i+=CHECK_CHUNK){
      const part=uids.slice(i,i+CHECK_CHUNK);
      let found={};try{found=(await call('coupon_check',{uids:part})).states||{};}catch(error){console.warn('LINE friend check unavailable',error);}
      part.forEach(id=>{states.set(id,found[id]||'unknown');checking.delete(id);});
      if(!active())return;drawRows();
    }
  }
  function drawRows(){
    rows=birthdaysInMonth(birthdayCustomers(getCustomers(),getProfiles()),month);
    const missing=rows.filter(row=>!canSend(row)).length;
    $('[data-birthday-summary]').textContent=rows.length?`${month} 月壽星共 ${rows.length} 位${missing?`，其中 ${missing} 位收不到 LINE 訊息`:''}。`:`${month} 月沒有壽星。沒有填生日的顧客不會出現在這裡。`;
    $('[data-birthday-rows]').innerHTML=rows.map((row,i)=>{
      const birth=birthParts(row.birthday),sent=sentRecord(row),line=!row.uid?STATE_TEXT.no_line:checking.has(row.uid)?'確認中…':STATE_TEXT[states.get(row.uid)]||STATE_TEXT.unknown;
      return `<tr><td><input type="checkbox" data-birthday-pick="${i}" aria-label="選擇 ${escapeHtml(row.name)}" ${chosen(row)?'checked':''} ${canSend(row)&&!busy?'':'disabled'}></td><td><button type="button" class="admin-customer-link" data-birthday-customer="${i}">${escapeHtml(row.name)}</button></td><td data-label="生日">${birth.month}/${birth.day}<small>民國 ${birth.year-1911} 年</small></td><td data-label="手機">${escapeHtml(row.phone||'—')}</td><td data-label="LINE"><span class="${canSend(row)?'':'birthday-off'}">${line}</span>${row.sharedWith.length?`<small>和 ${escapeHtml(row.sharedWith.join('、'))} 用同一個 LINE</small>`:''}</td><td data-label="派券紀錄">${results.has(row.key)?`<b>${escapeHtml(results.get(row.key))}</b>`:''}${sent?`<small>${taipei(new Date(sent.sentAt)).replaceAll('-','/')} 已派：${escapeHtml((sent.coupons||[]).map(couponLabel).join('、'))}</small>`:results.has(row.key)?'':'—'}</td></tr>`;
    }).join('')||`<tr><td colspan="6" class="muted">這個月份沒有壽星。</td></tr>`;
    root.querySelectorAll('[data-birthday-pick]').forEach(input=>input.onchange=()=>{choices.set(rows[Number(input.dataset.birthdayPick)].key,input.checked);drawSelection();});
    root.querySelectorAll('[data-birthday-customer]').forEach(button=>button.onclick=()=>openCustomer(rows[Number(button.dataset.birthdayCustomer)]));
    drawSelection();
  }
  function drawSelection(){
    const able=rows.filter(canSend),count=selected().length,all=$('[data-birthday-all]'),send=$('[data-coupon-send]');
    all.disabled=busy||!able.length;all.checked=Boolean(able.length)&&count===able.length;all.indeterminate=count>0&&count<able.length;
    send.textContent=busy?'派券中…':`用 LINE 派券給 ${count} 位`;send.disabled=busy||!count;
  }
  const couponLabel=c=>`${c.item} ${c.type==='price'?'優惠價':'折抵'} NT$${Number(c.amount).toLocaleString('en-US')}`;
  function drawCoupons(){
    const box=$('[data-coupon-rows]');
    box.innerHTML=coupons.map((row,i)=>`<div class="coupon-row" data-coupon-row="${i}"><select data-coupon-item aria-label="第 ${i+1} 列項目"><option value="">請選擇項目</option><option>不限項目</option>${items.map(group=>`<optgroup label="${escapeHtml(group.name)}">${group.items.map(name=>`<option value="${escapeHtml(name.value)}">${escapeHtml(name.label)}</option>`).join('')}</optgroup>`).join('')}</select><select data-coupon-type aria-label="第 ${i+1} 列優惠方式"><option value="discount">折抵</option><option value="price">優惠價</option></select><label class="coupon-amount"><span>NT$</span><input type="number" inputmode="numeric" min="1" max="100000" step="1" placeholder="金額" data-coupon-amount aria-label="第 ${i+1} 列金額"></label></div>`).join('');
    box.querySelectorAll('[data-coupon-row]').forEach(el=>{
      const row=coupons[Number(el.dataset.couponRow)];
      for(const field of ['item','type','amount']){const input=el.querySelector(`[data-coupon-${field}]`);input.value=row[field];input.disabled=busy;input.oninput=()=>{row[field]=input.value;status('');};}
    });
    $('[data-coupon-add]').disabled=busy||coupons.length>=MAX_ROWS;$('[data-coupon-remove]').disabled=busy||coupons.length<=1;
  }
  function setBusy(value){
    busy=value;$('[data-coupon-expiry]').disabled=value;$('[data-birthday-back]').disabled=value;
    root.querySelectorAll('[data-birthday-month]').forEach(button=>button.disabled=value);drawRows();drawCoupons();
  }
  function selectMonth(value){
    month=value;choices=new Map();results=new Map();status('');
    for(const [id,state] of states)if(state==='unknown')states.delete(id);
    if(!expiryEdited)$('[data-coupon-expiry]').value=defaultExpiry(month);
    root.querySelectorAll('[data-birthday-month]').forEach(button=>{const on=Number(button.dataset.birthdayMonth)===month;button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));});
    drawRows();check();
  }
  async function send(){
    if(busy||!active())return;
    if(sending)return status('上一批還在派券，請稍候再試。');
    const people=selected(),expires=$('[data-coupon-expiry]').value,list=coupons.map(row=>({item:row.item,type:row.type,amount:Number(row.amount)}));
    if(!people.length)return;
    const bad=list.findIndex(c=>!c.item||!Number.isInteger(c.amount)||c.amount<1||c.amount>100000);
    if(bad>=0)return status(`第 ${bad+1} 列請選擇項目，並填 1 到 100000 的整數金額。`);
    if(list.some(c=>c.item==='不限項目'&&c.type==='price'))return status('「不限項目」只能用折抵，優惠價請選擇一個項目。');
    if(!expires||expires<taipei())return status('使用期限不可早於今天。');
    const again=people.filter(sentRecord).length;
    if(!confirm(`確定用 LINE 派券給 ${people.length} 位壽星？送出後無法收回。\n\n${people.map(p=>p.name).join('、')}${again?`\n（其中 ${again} 位之前已派過）`:''}\n\n${list.map(couponLabel).join('\n')}\n使用期限：${expires.replaceAll('-','/')}`))return;
    results=new Map();sending=true;addEventListener('beforeunload',warnLeaving);setBusy(true);
    const sendMonth=month;
    let sent=0,unrecorded=0,problem='';
    // 內容相同就沿用同一個編號，連線中斷後再按一次也不會重複派給同一位。
    const signature=JSON.stringify([month,expires,list]),idFor=row=>`${row.key}\n${row.uid}\n${row.name}\n${signature}`;
    for(let i=0;i<people.length;i+=SEND_CHUNK){
      const part=people.slice(i,i+SEND_CHUNK);status(`派券中…（${i}／${people.length}）`);
      for(const row of part)if(!requestIds.has(idFor(row)))requestIds.set(idFor(row),crypto.randomUUID());
      try{
        const reply=await call('coupon_send',{month,expires,coupons:list,recipients:part.map(row=>({requestId:requestIds.get(idFor(row)),uid:row.uid,customerKey:row.key,name:row.name,phone:row.phone}))});
        const byId=new Map((reply.results||[]).map(r=>[r.requestId,r]));
        for(const row of part){
          const result=byId.get(requestIds.get(idFor(row)))||{state:'failed'};
          results.set(row.key,RESULT_TEXT[result.state]||RESULT_TEXT.failed);
          if(['not_friend','no_line'].includes(result.state))states.set(row.uid,result.state);
          if(result.state!=='sent')continue;
          sent++;choices.set(row.key,false);justSent.add(`${row.key}|${sendMonth}`);
          // 紀錄沒存到時保留編號，再按一次只會補存紀錄。
          if(result.recorded===false)unrecorded++;else requestIds.delete(idFor(row));
        }
      }catch(error){
        console.error('coupon send failed',error);
        problem=error.friendly?error.message:'連線中斷，還不確定有沒有送到。請保留這一頁再按一次，已收到的顧客不會重複收到。';
        part.forEach(row=>results.set(row.key,error.friendly?RESULT_TEXT.failed:'結果待確認'));
      }
      // 切到別的頁面也要把整批送完；登出或換帳號才停止。
      if(problem||auth.currentUser?.uid!==uid)break;
    }
    sending=false;removeEventListener('beforeunload',warnLeaving);busy=false;
    if(!active())return;
    setBusy(false);
    const missed=people.length-sent;
    status(problem?`${sent?`已派給 ${sent} 位。`:''}${problem}`:`已派給 ${sent} 位${missed?`，${missed} 位沒有送出，原因請看名單`:''}。${unrecorded?`其中 ${unrecorded} 位的派券紀錄沒有存到。`:''}`);
  }
  root.querySelectorAll('[data-birthday-month]').forEach(button=>button.onclick=()=>selectMonth(Number(button.dataset.birthdayMonth)));
  $('[data-birthday-back]').onclick=onBack;
  $('[data-birthday-all]').onchange=event=>{rows.filter(canSend).forEach(row=>choices.set(row.key,event.target.checked));drawRows();};
  $('[data-coupon-add]').onclick=()=>{if(coupons.length<MAX_ROWS){coupons.push({item:'',type:'discount',amount:''});drawCoupons();}};
  $('[data-coupon-remove]').onclick=()=>{if(coupons.length>1){coupons.pop();drawCoupons();}};
  $('[data-coupon-expiry]').onchange=()=>{expiryEdited=true;};
  $('[data-coupon-send]').onclick=send;
  drawCoupons();selectMonth(month);
  loadCatalog().then(catalog=>{
    if(!active())return;
    items=publicCatalog(catalog).map(category=>({name:category.name,items:category.groups.flatMap(group=>group.items.map(item=>({label:group.kind==='addon'?`${item.name}（加購）`:item.name,value:`${category.name}｜${item.name}${group.kind==='addon'?'（加購）':''}`})))})).filter(group=>group.items.length);
    drawCoupons();
  }).catch(error=>{console.warn('coupon catalog unavailable',error);if(active())status('服務項目讀取失敗，請重新整理後再試。');});
  return {update(){if(active()&&!busy){drawRows();check();}}};
}
