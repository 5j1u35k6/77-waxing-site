import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { doc, getDoc, getFirestore, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { loadCatalog, publicCatalog } from "./service-catalog-store.js?v=20261026-audit1";
import { readBookingLocks } from "./admin-booking-locks.js?v=20261026-audit1";
import { readBookingExtras, validTransferLast5 } from "./booking-extras.js?v=20261209-3";
const escapeHtml=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const addMinutes=(time,amount)=>{const [h,m]=String(time).split(':').map(Number);const total=h*60+m+amount;return `${String(Math.floor(total/60)%24).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`};
const MAX_LOCKS=24;
// 往後增加：從最後一格之後，每小時加兩個半小時時段（不跨日）。
const EXTRA_SLOTS=2;
// 往後延長：最後一格之後的下一個小時（兩個半小時格），不跨日。
function nextTimes(lastTime,count=EXTRA_SLOTS){const out=[];for(let i=1;i<=count;i++){const t=addMinutes(lastTime,30*i);if(t<=lastTime)break;out.push(t);}return out;}
const hourLabel=minutes=>minutes%60?`${(minutes/60).toFixed(1).replace(/\.0$/,'')} 小時`:`${minutes/60} 小時`;
let db=null;
function ensureDb(){if(db)return db;if(!getApps().length)return null;db=getFirestore(getApp());return db;}
function modal(){let el=document.querySelector('[data-booking-editor-modal]');if(el)return el;el=document.createElement('div');el.className='booking-editor-modal';el.dataset.bookingEditorModal='1';el.hidden=true;document.body.appendChild(el);return el;}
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
async function saveBookingEdit(firestore,id,original,{keepTimes,keepIds,serviceName,durationMinutes,depositMode,amountRaw,transferLast5,extraTimes=[]}){
  const originalTimes=Array.isArray(original.lockTimes)?original.lockTimes:[];
  const expected=nextTimes(originalTimes[originalTimes.length-1]||'',extraTimes.length);
  if(extraTimes.some((time,i)=>time!==expected[i])||keepTimes.length+extraTimes.length>MAX_LOCKS)throw new Error('BOOKING_EXTEND_INVALID');
  if(extraTimes.length&&keepIds.length!==(Array.isArray(original.lockIds)?original.lockIds.length:0))throw new Error('BOOKING_EXTEND_WITH_RELEASE');
  const reservedMinutes=(keepTimes.length+extraTimes.length)*30;
  if(!Number.isFinite(durationMinutes)||durationMinutes<=0||durationMinutes>reservedMinutes)throw new Error('BOOKING_DURATION_EXCEEDS_LOCKS');
  if(transferLast5&&!validTransferLast5(transferLast5))throw new Error('INVALID_TRANSFER_LAST5');
  if(amountRaw&&(!Number.isFinite(Number(amountRaw))||Number(amountRaw)<0||!Number.isInteger(Number(amountRaw))))throw new Error('INVALID_DEPOSIT_AMOUNT');
  const bookingRef=doc(firestore,'bookings',id);
  await runTransaction(firestore,async tx=>{
    const snapshot=await tx.get(bookingRef);
    if(!snapshot.exists())throw new Error('BOOKING_NOT_FOUND');
    const fresh=snapshot.data();
    if(!['pending_confirmation','pending_payment','confirmed'].includes(fresh.status)||editorState(fresh)!==editorState(original))throw new Error('BOOKING_STATUS_CHANGED');
    const originalIds=Array.isArray(fresh.lockIds)?fresh.lockIds:[];
    const originalTimes=Array.isArray(fresh.lockTimes)?fresh.lockTimes:[];
    if(!keepIds.length||keepIds.some((lockId,index)=>lockId!==originalIds[index]||keepTimes[index]!==originalTimes[index]))throw new Error('BOOKING_STATUS_CHANGED');
    const locks=await readBookingLocks(tx,firestore,id,fresh,{requireOwned:true});
    const date=fresh.preferredDate;
    const extraIds=extraTimes.map(time=>`${date}_${time.replace(':','')}`);
    const extraRefs=extraIds.map(lockId=>doc(firestore,'availabilityLocks',lockId));
    const extraSnaps=await Promise.all(extraRefs.map(ref=>tx.get(ref)));
    if(extraSnaps.some(snap=>snap.exists()&&snap.data().bookingId!==id))throw new Error('BOOKING_SLOT_TAKEN');
    const keep=new Set(keepIds);
    locks.filter(lock=>!keep.has(lock.ref.id)).forEach(lock=>tx.delete(lock.ref));
    const lockState=fresh.status==='confirmed'?'confirmed':'held';
    extraRefs.forEach((ref,index)=>tx.set(ref,{bookingId:id,date,time:extraTimes[index],state:lockState,createdAt:serverTimestamp(),updatedAt:serverTimestamp()}));
    const allTimes=keepTimes.concat(extraTimes),allIds=keepIds.concat(extraIds);
    const update={serviceName,durationMinutes,actualDurationMinutes:durationMinutes,bufferMinutes:reservedMinutes-durationMinutes,lockTimes:allTimes,lockIds:allIds,slotEnd:addMinutes(allTimes[allTimes.length-1],30),transferLast5:transferLast5||null,updatedAt:serverTimestamp()};
    if(depositMode==='no'){update.depositRequired=false;update.depositAmount=null;update.paymentStatus='not_requested';if(fresh.status==='pending_payment')update.status='confirmed';}
    else if(depositMode==='yes'){update.depositRequired=true;update.depositAmount=amountRaw?Number(amountRaw):null;if(fresh.paymentStatus!=='paid')update.paymentStatus='not_requested';}
    else if(depositMode==='paid'){update.depositRequired=true;update.depositAmount=amountRaw?Number(amountRaw):fresh.depositAmount??null;update.paymentStatus='paid';if(fresh.status==='pending_payment')update.status='confirmed';}
    // 「維持目前」時，只改金額也要存下來（付款通知會依新金額重送 QR Code）。
    else if(amountRaw&&Number(amountRaw)!==Number(fresh.depositAmount)){update.depositAmount=Number(amountRaw);}
    tx.update(bookingRef,update);
  });
}
async function openEditor(id){const firestore=ensureDb();if(!firestore)return alert('後台資料尚未準備完成。');const snap=await getDoc(doc(firestore,'bookings',id));if(!snap.exists())return alert('找不到這筆預約。');const row={id,...snap.data()};if(!['pending_confirmation','pending_payment','confirmed'].includes(row.status))return alert('這筆預約已結束，無法再編輯。');let catalog=[];try{catalog=await loadCatalog();}catch(error){console.error(error);}const locks=Array.isArray(row.lockTimes)&&row.lockTimes.length?row.lockTimes:[row.preferredTime].filter(Boolean);const ids=Array.isArray(row.lockIds)?row.lockIds:locks.map(t=>`${row.preferredDate}_${String(t).replace(':','')}`);const extra=[];for(const time of locks.length+EXTRA_SLOTS<=MAX_LOCKS?nextTimes(locks[locks.length-1]):[]){let taken=false;try{const lock=await getDoc(doc(firestore,'availabilityLocks',`${row.preferredDate}_${time.replace(':','')}`));taken=lock.exists()&&lock.data().bookingId!==id;}catch(error){console.error(error);}extra.push({time,taken});}const host=modal();host.hidden=false;host.innerHTML=`<div class="booking-editor-backdrop" data-editor-close></div><section class="booking-editor-card" role="dialog" aria-modal="true"><header><div><span class="tag">EDIT BOOKING</span><h3>編輯預約</h3><p>${escapeHtml(row.customerName||'未命名')} · ${escapeHtml(row.preferredDate||'')} ${escapeHtml(row.preferredTime||'')}</p></div><button type="button" class="editor-x" data-editor-close>×</button></header><div class="booking-editor-grid"><label>操作項目<select data-editor-service>${serviceOptions(row.serviceName||'',row.actualDurationMinutes??row.durationMinutes,catalog)}</select></label><label>定金<select data-editor-deposit><option value="keep">維持目前</option><option value="no">不收定金</option><option value="yes">需收定金</option><option value="paid">已收定金</option></select></label><label>定金金額<input type="number" min="0" step="1" data-editor-deposit-amount value="${escapeHtml(row.depositAmount??'')}" placeholder="例如 500"></label><label>匯款帳號後五碼<input inputmode="numeric" maxlength="5" data-editor-transfer value="${escapeHtml(readBookingExtras(row).transferLast5)}" placeholder="例：12345"></label></div><div class="editor-slots"><b>保留時段</b><p>目前保留 ${escapeHtml(locks[0]||'')}–${escapeHtml(addMinutes(locks[locks.length-1]||'00:00',30))}，共 ${hourLabel(locks.length*30)}。要提早結束，從最後一格開始取消勾選；要延長，點後面的空白時段加上去。</p><div>${locks.map((time,i)=>`<label><input type="checkbox" data-editor-lock value="${escapeHtml(time)}" data-lock-id="${escapeHtml(ids[i]||`${row.preferredDate}_${String(time).replace(':','')}`)}" checked><span>${escapeHtml(time)}</span></label>`).join('')}${extra.map(slot=>`<label class="editor-extra${slot.taken?' taken':''}"><input type="checkbox" data-editor-extra value="${escapeHtml(slot.time)}"${slot.taken?' disabled':''}><span>${escapeHtml(slot.time)}${slot.taken?'<small>已預約</small>':''}</span></label>`).join('')}</div></div><p class="editor-message" data-editor-message></p><footer><button type="button" class="btn" data-editor-close>取消</button><button type="button" class="btn dark" data-editor-save>儲存修改</button></footer></section>`;
 host.querySelectorAll('[data-editor-close]').forEach(x=>x.onclick=()=>{host.hidden=true;host.innerHTML=''});
 host.querySelector('[data-editor-save]').onclick=async()=>{const button=host.querySelector('[data-editor-save]');const message=host.querySelector('[data-editor-message]');const checks=[...host.querySelectorAll('[data-editor-lock]')];const selected=checks.filter(x=>x.checked);if(!selected.length){message.textContent='至少要保留一個半小時時段。';return}const firstUnchecked=checks.findIndex(x=>!x.checked);if(firstUnchecked>=0&&checks.slice(firstUnchecked).some(x=>x.checked)){message.textContent='時段只能從最後一格往前釋出，不能在中間留下空洞。';return}const extraChecks=[...host.querySelectorAll('[data-editor-extra]')];const firstExtraOff=extraChecks.findIndex(x=>!x.checked);if(firstExtraOff>=0&&extraChecks.slice(firstExtraOff).some(x=>x.checked)){message.textContent='延長的時段要接在最後一格後面，不能跳格。';return}const extraTimes=extraChecks.filter(x=>x.checked).map(x=>x.value);if(extraTimes.length&&firstUnchecked>=0){message.textContent='延長時，原本的時段要全部保留。';return}button.disabled=true;button.textContent='儲存中…';message.textContent='';try{const keepTimes=selected.map(x=>x.value);const keepIds=selected.map(x=>x.dataset.lockId);const serviceSelect=host.querySelector('[data-editor-service]');const serviceName=serviceSelect.value;const durationMinutes=Number(serviceSelect.selectedOptions[0]?.dataset.duration||row.durationMinutes||90);const depositMode=host.querySelector('[data-editor-deposit]').value;const amountRaw=host.querySelector('[data-editor-deposit-amount]').value.trim();const transferLast5=host.querySelector('[data-editor-transfer]').value.trim();await saveBookingEdit(firestore,id,row,{keepTimes,keepIds,serviceName,durationMinutes,depositMode,amountRaw,transferLast5,extraTimes});message.textContent=extraTimes.length?`已儲存，時段延長到 ${addMinutes(extraTimes[extraTimes.length-1],30)}。`:'已儲存，取消勾選的尾端時段已釋出。';setTimeout(()=>{host.hidden=true;host.innerHTML=''},650)}catch(error){console.error(error);message.textContent=error.message==='BOOKING_DURATION_EXCEEDS_LOCKS'?'保留時段不足以完成此項服務，請保留足夠時段或重新安排預約。':error.message==='INVALID_TRANSFER_LAST5'?'匯款帳號後五碼請填 5 位數字，或留空。':error.message==='INVALID_DEPOSIT_AMOUNT'?'定金金額請填寫零以上的整數。':error.message==='BOOKING_SLOT_TAKEN'?'延長的時段已經有其他預約，請重新開啟後再選。':error.message==='BOOKING_EXTEND_WITH_RELEASE'?'往後增加時，原本的時段要全部保留。':error.message==='BOOKING_EXTEND_INVALID'?'延長的時段不正確，請關閉後重新開啟。':['BOOKING_STATUS_CHANGED','BOOKING_LOCK_CONFLICT'].includes(error.message)?'這筆預約或保留時段已變更，請關閉後重新開啟。':'儲存失敗，請稍後再試。'}finally{button.disabled=false;button.textContent='儲存修改'}};
}
function enhanceRows(){document.querySelectorAll('.adminacts').forEach(cell=>{if(cell.querySelector('[data-booking-edit]'))return;const source=cell.querySelector('[data-id]');if(!source)return;const button=document.createElement('button');button.type='button';button.textContent='編輯';button.dataset.bookingEdit=source.dataset.id;button.className='admin-edit-button';button.onclick=()=>openEditor(button.dataset.bookingEdit);cell.prepend(button)});}
new MutationObserver(()=>queueMicrotask(enhanceRows)).observe(document.querySelector('#app')||document.body,{childList:true,subtree:true});
enhanceRows();
