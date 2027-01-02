import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { collection, doc, getDoc, getDocs, getFirestore, query, runTransaction, serverTimestamp, where } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { loadCatalog, publicCatalog } from "./service-catalog-store.js?v=20261209-dur0b";
import { readBookingLocks } from "./admin-booking-locks.js?v=20261026-audit1";
import { appointmentStartMs } from "./deposit-rules.js?v=20261209-3";
import { depositPanelMarkup, mountDepositPanel } from "./admin-deposit-panel.js?v=20270102-report";
import { readBookingExtras, validTransferLast5 } from "./booking-extras.js?v=20270102-report";
import { extraTimesOf, lockOverlaps, nearbyLockTimes } from "./slot-overlap.js?v=20261231-start";
const escapeHtml=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const addMinutes=(time,amount)=>{const [h,m]=String(time).split(':').map(Number);const total=h*60+m+amount;return `${String(Math.floor(total/60)%24).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`};
export const MAX_SLOTS=24;
const DAY_SLOTS=48;
export const toSlot=time=>{const [h,m]=String(time||'').split(':').map(Number);return Number.isFinite(h)&&Number.isFinite(m)?h*2+m/30:NaN};
const slotTime=slot=>addMinutes('00:00',Math.round(slot*30));
// 從第幾格開始、共幾格（一格半小時）→ 每一格的開始時間。特殊時段（例如 19:45）的格數會有小數。
export const slotTimes=(start,count)=>Array.from({length:count},(_,i)=>slotTime(start+i));
export const lockIdFor=(date,time)=>`${date}_${time.replace(':','')}`;
export const validRange=(start,count)=>Number.isFinite(start)&&Number.isInteger(count)&&start>=0&&count>=1&&count<=MAX_SLOTS&&Math.round(start*30)+count*30<=DAY_SLOTS*30;
const minutesText=minutes=>[Math.floor(minutes/60)?`${Math.floor(minutes/60)} 小時`:'',minutes%60?`${minutes%60} 分鐘`:''].filter(Boolean).join(' ');
export const slotsFor=minutes=>Math.min(MAX_SLOTS,Math.max(1,Math.ceil(minutes/30)));
// 店家改了預約時長時，施作時間跟著改；沒有改就維持原本的施作時間。
export function durationFor(serviceMinutes,serviceSlots,slots){
  if(slots===serviceSlots)return Math.min(serviceMinutes,slots*30);
  return slots<serviceSlots?Math.min(serviceMinutes,slots*30):slots*30;
}
let db=null;
export function ensureDb(){if(db)return db;if(!getApps().length)return null;db=getFirestore(getApp());return db;}
export function modal(){let el=document.querySelector('[data-booking-editor-modal]');if(el)return el;el=document.createElement('div');el.className='booking-editor-modal';el.dataset.bookingEditorModal='1';el.hidden=true;document.body.appendChild(el);return el;}
function serviceOptions(current,currentDuration,catalog){
  let html=`<option value="${escapeHtml(current)}" data-duration="${escapeHtml(currentDuration||90)}">目前：${escapeHtml(String(current||'未設定').replace(/\u64a5筋/g,'鬆筋'))}</option>`;
  for(const category of publicCatalog(catalog)){
    const items=category.groups.filter(group=>group.kind!=='addon').flatMap(group=>group.items);
    html+=`<optgroup label="${escapeHtml(category.name)}">${items.map(item=>{
      const value=`${category.name}｜${item.name}`;
      return `<option value="${escapeHtml(value)}" data-duration="${escapeHtml(item.durationMinutes)}">${escapeHtml(value)}｜${escapeHtml(item.durationMinutes)} 分鐘</option>`;
    }).join('')}</optgroup>`;
  }
  return html;
}
function editorState(row){
  return JSON.stringify(['status','preferredDate','preferredTime','lockIds','lockTimes','serviceName','durationMinutes','actualDurationMinutes','bufferMinutes','depositRequired','depositAmount','paymentStatus'].map(key=>row[key]??null));
}
async function saveBookingEdit(firestore,id,original,{startTime,slots,serviceName,durationMinutes,depositMode,amountRaw,transferLast5,knownTimes=[]}){
  if(!validRange(toSlot(startTime),slots))throw new Error('BOOKING_TIME_INVALID');
  const reservedMinutes=slots*30;
  if(!Number.isFinite(durationMinutes)||durationMinutes<=0||durationMinutes>reservedMinutes)throw new Error('BOOKING_DURATION_EXCEEDS_LOCKS');
  if(transferLast5&&!validTransferLast5(transferLast5))throw new Error('INVALID_TRANSFER_LAST5');
  if(amountRaw&&(!Number.isFinite(Number(amountRaw))||Number(amountRaw)<0||!Number.isInteger(Number(amountRaw))))throw new Error('INVALID_DEPOSIT_AMOUNT');
  const bookingRef=doc(firestore,'bookings',id);
  await runTransaction(firestore,async tx=>{
    const snapshot=await tx.get(bookingRef);
    if(!snapshot.exists())throw new Error('BOOKING_NOT_FOUND');
    const fresh=snapshot.data();
    if(!['pending_confirmation','pending_payment','confirmed'].includes(fresh.status)||editorState(fresh)!==editorState(original))throw new Error('BOOKING_STATUS_CHANGED');
    const locks=await readBookingLocks(tx,firestore,id,fresh,{requireOwned:true});
    const date=fresh.preferredDate;
    const lockTimes=slotTimes(toSlot(startTime),slots),lockIds=lockTimes.map(time=>lockIdFor(date,time));
    const ownedIds=new Set(locks.map(lock=>lock.ref.id)),keep=new Set(lockIds);
    const added=lockTimes.map((time,i)=>({time,id:lockIds[i]})).filter(slot=>!ownedIds.has(slot.id)).map(slot=>({...slot,ref:doc(firestore,'availabilityLocks',slot.id)}));
    const addedSnaps=await Promise.all(added.map(slot=>tx.get(slot.ref)));
    const nearbySnaps=await Promise.all(nearbyLockTimes(lockTimes,knownTimes).filter(time=>!ownedIds.has(lockIdFor(date,time))).map(time=>tx.get(doc(firestore,'availabilityLocks',lockIdFor(date,time)))));
    if([...addedSnaps,...nearbySnaps].some(snap=>snap.exists()&&snap.data().bookingId!==id))throw new Error('BOOKING_SLOT_TAKEN');
    locks.filter(lock=>!keep.has(lock.ref.id)).forEach(lock=>tx.delete(lock.ref));
    const lockState=fresh.status==='pending_confirmation'?'held':'confirmed';
    added.forEach(slot=>tx.set(slot.ref,{bookingId:id,date,time:slot.time,state:lockState,createdAt:serverTimestamp(),updatedAt:serverTimestamp()}));
    // 視窗開著時顧客剛好填了後五碼：店家沒動這一格，就保留顧客填的。
    const nextLast5=transferLast5===readBookingExtras(original).transferLast5&&fresh.transferLast5?fresh.transferLast5:transferLast5||null;
    const update={serviceName,preferredTime:startTime,durationMinutes,actualDurationMinutes:durationMinutes,bufferMinutes:reservedMinutes-durationMinutes,lockTimes,lockIds,slotEnd:addMinutes(startTime,reservedMinutes),transferLast5:nextLast5,updatedAt:serverTimestamp()};
    // 店家清空後五碼：等顧客重新填，期限照常計算。
    if(!nextLast5&&fresh.transferReportedAtMs)update.transferReportedAtMs=null;
    // 定金期限不能晚於新的開始時間。
    const startMs=appointmentStartMs(date,startTime);
    if(fresh.status==='pending_payment'&&startMs>Date.now()&&Number(fresh.depositDueAtMs)>startMs)update.depositDueAtMs=startMs;
    if(depositMode==='no'){update.depositRequired=false;update.depositAmount=null;update.paymentStatus='not_requested';if(fresh.status==='pending_payment')update.status='confirmed';}
    else if(depositMode==='yes'){update.depositRequired=true;update.depositAmount=amountRaw?Number(amountRaw):null;if(fresh.paymentStatus!=='paid')update.paymentStatus='not_requested';}
    else if(depositMode==='paid'){update.depositRequired=true;update.depositAmount=amountRaw?Number(amountRaw):fresh.depositAmount??null;update.paymentStatus='paid';if(fresh.status==='pending_payment')update.status='confirmed';}
    // 「維持目前」時，只改金額也要存下來（付款通知會依新金額重送 QR Code）。
    else if(amountRaw&&Number(amountRaw)!==Number(fresh.depositAmount)){update.depositAmount=Number(amountRaw);}
    tx.update(bookingRef,update);
  });
}
const SAVE_ERRORS={
  BOOKING_DURATION_EXCEEDS_LOCKS:'預約時長不足以完成這項服務，請把時長加長。',
  BOOKING_TIME_INVALID:'預約時間不正確，請重新調整。',
  BOOKING_SLOT_TAKEN:'這個時間剛剛被其他預約占用，請換一個時間。',
  INVALID_TRANSFER_LAST5:'匯款帳號後五碼請填 5 位數字，或留空。',
  INVALID_DEPOSIT_AMOUNT:'定金金額請填寫零以上的整數。',
  BOOKING_STATUS_CHANGED:'這筆預約或保留時段已變更，請關閉後重新開啟。',
  BOOKING_LOCK_CONFLICT:'這筆預約或保留時段已變更，請關閉後重新開啟。',
};
// 當天其他預約占用的時段，以及店家自己關閉的時段。打開時讀不到先不擋；儲存時（strict）讀不到就不能存。
export async function loadDaySlots(firestore,id,date,strict=false){
  const orElse=fallback=>error=>{if(strict)throw error;console.error(error);return fallback;};
  const [locks,manual]=await Promise.all([
    getDocs(query(collection(firestore,'availabilityLocks'),where('date','==',date))).catch(orElse({docs:[]})),
    getDoc(doc(firestore,'settings',`availability_${date}`)).catch(orElse(null)),
  ]);
  const settings=manual?.exists()?manual.data():{},blocked=settings.blockedTimes;
  return {known:[...locks.docs.map(row=>String(row.data().time||'')),...extraTimesOf(settings)],taken:new Set(locks.docs.map(row=>row.data()).filter(lock=>lock.bookingId!==id).map(lock=>lock.time)),blocked:new Set(Array.isArray(blocked)?blocked.map(String):[])};
}
async function openEditor(id){
  const firestore=ensureDb();
  if(!firestore)return alert('後台資料尚未準備完成。');
  const snap=await getDoc(doc(firestore,'bookings',id));
  if(!snap.exists())return alert('找不到這筆預約。');
  const row={id,...snap.data()};
  if(!['pending_confirmation','pending_payment','confirmed'].includes(row.status))return alert('這筆預約已結束，無法再編輯。');
  const [catalog,day]=await Promise.all([loadCatalog().catch(error=>{console.error(error);return [];}),loadDaySlots(firestore,id,row.preferredDate)]);
  const lockTimes=Array.isArray(row.lockTimes)?row.lockTimes:[];
  const originalDuration=Number(row.actualDurationMinutes??row.durationMinutes)||lockTimes.length*30||90;
  const original={start:toSlot(lockTimes[0]||row.preferredTime),slots:lockTimes.length||slotsFor(originalDuration)};
  let {start,slots}=original,service={minutes:originalDuration,slots:original.slots};
  const rangeText=(from,count)=>`${slotTime(from)}–${slotTime(from+count)}`;
  const stepper=(name,label,less,more)=>`<div class="editor-stepper"><small>${label}</small><div><button type="button" data-editor-step="${name}" data-step="-1">${less}</button><output data-editor-value="${name}"></output><button type="button" data-editor-step="${name}" data-step="1">${more}</button></div></div>`;
  const host=modal();
  host.hidden=false;
  host.innerHTML=`<div class="booking-editor-backdrop" data-editor-close></div><section class="booking-editor-card" role="dialog" aria-modal="true"><header><div><span class="tag">EDIT BOOKING</span><h3>編輯預約</h3><p>${escapeHtml(row.customerName||'未命名')} · ${escapeHtml(row.preferredDate||'')} ${escapeHtml(row.preferredTime||'')}</p></div><button type="button" class="editor-x" data-editor-close>×</button></header><div class="editor-slots"><b>預約時間</b><div class="editor-steppers">${stepper('start','開始時間','提早 30 分','延後 30 分')}${stepper('slots','預約時長','減 30 分','加 30 分')}</div><p class="editor-range" data-editor-range aria-live="polite"></p></div><div class="booking-editor-grid"><label>操作項目<select data-editor-service>${serviceOptions(row.serviceName||'',originalDuration,catalog)}</select></label><label>定金<select data-editor-deposit><option value="keep">維持目前</option><option value="no">不收定金</option><option value="yes">需收定金</option><option value="paid">已收定金</option></select></label><label>定金金額<input type="number" min="0" step="1" data-editor-deposit-amount value="${escapeHtml(row.depositAmount??'')}" placeholder="例如 500"></label><label>匯款帳號後五碼<input inputmode="numeric" maxlength="5" data-editor-transfer value="${escapeHtml(readBookingExtras(row).transferLast5)}" placeholder="例：12345"></label></div>${depositPanelMarkup(row)}<p class="editor-message" data-editor-message></p><footer><button type="button" class="btn" data-editor-close>取消</button><button type="button" class="btn dark" data-editor-save>儲存修改</button></footer></section>`;
  const find=selector=>host.querySelector(selector);
  const close=()=>{host.hidden=true;host.innerHTML='';};
  mountDepositPanel(host,firestore,row);
  const save=find('[data-editor-save]'),message=find('[data-editor-message]'),range=find('[data-editor-range]');
  const update=()=>{
    const times=slotTimes(start,slots),conflict=[...day.taken].find(time=>times.some(own=>lockOverlaps(own,time))),closed=day.blocked.has(times[0]);
    const changed=slotTime(start)!==slotTime(original.start)||slots!==original.slots;
    find('[data-editor-value="start"]').textContent=slotTime(start);
    find('[data-editor-value="slots"]').textContent=minutesText(slots*30);
    host.querySelectorAll('[data-editor-step]').forEach(button=>{
      const step=Number(button.dataset.step);
      button.disabled=button.dataset.editorStep==='start'?!validRange(start+step,slots):!validRange(start,slots+step);
    });
    range.classList.toggle('error',Boolean(conflict));
    range.textContent=conflict?`${rangeText(start,slots)} 不能預約：${conflict} 已經有其他預約。`
      :`${changed?`原本 ${rangeText(original.start,original.slots)}，改成 ${rangeText(start,slots)}。`:`目前 ${rangeText(start,slots)}。`}${closed?'這個開始時間是店家自己關閉的時段，仍然可以儲存。':''}${changed?'系統不會自動通知顧客，請記得告訴顧客新的時間。':''}`;
    save.disabled=Boolean(conflict);
  };
  host.querySelectorAll('[data-editor-close]').forEach(button=>button.onclick=close);
  host.querySelectorAll('[data-editor-step]').forEach(button=>button.onclick=()=>{
    const step=Number(button.dataset.step);
    if(button.dataset.editorStep==='start')start+=step;else slots+=step;
    update();
  });
  // 換項目時，時長先帶入該項目的施作時間，再由店家調整。
  const serviceSelect=find('[data-editor-service]');
  serviceSelect.onchange=()=>{
    const minutes=Number(serviceSelect.selectedOptions[0]?.dataset.duration)||originalDuration;
    service=serviceSelect.selectedIndex===0?{minutes:originalDuration,slots:original.slots}:{minutes,slots:slotsFor(minutes)};
    slots=Math.min(service.slots,Math.floor(DAY_SLOTS-start));
    update();
  };
  save.onclick=async()=>{
    save.disabled=true;save.textContent='儲存中…';message.textContent='';
    try{
      const {known}=await loadDaySlots(firestore,id,row.preferredDate,true);
      await saveBookingEdit(firestore,id,row,{startTime:slotTime(start),slots,serviceName:serviceSelect.value,durationMinutes:durationFor(service.minutes,service.slots,slots),depositMode:find('[data-editor-deposit]').value,amountRaw:find('[data-editor-deposit-amount]').value.trim(),transferLast5:find('[data-editor-transfer]').value.trim(),knownTimes:known});
      message.textContent=`已儲存，預約時間 ${rangeText(start,slots)}。`;
      setTimeout(close,650);
    }catch(error){
      console.error(error);
      message.textContent=SAVE_ERRORS[error.message]||'儲存失敗，請稍後再試。';
      save.disabled=false;
    }finally{save.textContent='儲存修改';}
  };
  update();
}
function enhanceRows(){document.querySelectorAll('.adminacts').forEach(cell=>{if(cell.querySelector('[data-booking-edit]'))return;const source=cell.querySelector('[data-id]');if(!source)return;const button=document.createElement('button');button.type='button';button.textContent='編輯';button.dataset.bookingEdit=source.dataset.id;button.className='admin-edit-button';button.onclick=()=>openEditor(button.dataset.bookingEdit);cell.prepend(button)});}
new MutationObserver(()=>queueMicrotask(enhanceRows)).observe(document.querySelector('#app')||document.body,{childList:true,subtree:true});
enhanceRows();
