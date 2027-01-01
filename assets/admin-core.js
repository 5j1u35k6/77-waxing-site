import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { mergeStoredCustomerRecords, customerRecordKey, renderStoredRecordHistory } from "./customer-record-list.js?v=20261208-1";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, getDoc, getDocFromServer, getDocs, getFirestore, onSnapshot, orderBy, query, serverTimestamp, setDoc, where } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { readBookingExtras } from './booking-extras.js?v=20261209-3';
import { intakeDetailsMarkup } from './booking-intake.js?v=20270101-intake';
import { analyzeCustomers, renderCustomerAnalytics } from './customer-analytics.js?v=20261208-1';
import { mountBirthdayView } from './admin-birthday.js?v=20261231-fullname';
import { mountCustomerNotes, clearCustomerNotes } from './customer-notes.js?v=20261209-line';
import { bookingRange } from "./booking-range.js?v=20261231-fit";
import { fitCalendar } from "./admin-calendar-fit.js?v=20261231-fit";
import { mountAdminAccounts } from "./admin-accounts.js?v=20261231-account";

const pad = (n)=>String(n).padStart(2,"0");
const dateKey = (d)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays = (date,amount)=>{const d=new Date(date);d.setDate(d.getDate()+amount);return d;};
const startOfWeek = (date)=>{const d=new Date(date);const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day);d.setHours(0,0,0,0);return d;};
const startOfMonth = (date)=>new Date(date.getFullYear(),date.getMonth(),1);
const monthTitle = (date)=>`${date.getFullYear()} 年 ${date.getMonth()+1} 月`;
const dayTitle = (date)=>`${date.getFullYear()} 年 ${date.getMonth()+1} 月 ${date.getDate()} 日`;
const statusText=(status)=>({pending_confirmation:"待確認",pending_payment:"待付款",confirmed:"已確認",cancelled:"已取消",completed:"已完成",no_show:"未到店"}[status]||status||"—");

let db=null,auth=null,bookings=[],settings={},memberProfiles=new Map();
let currentView="dashboard";
let calendarMode="week";
let calendarDate=new Date();
let initialized=false;
let unsubBookings=null;
let storedCustomerRecords=[];
let sentCoupons=[],birthdayView=null;
let privateUnsubscribers=[],sidebarTimer=null,dataGeneration=0,audienceDays=90;

function activeAdminRoot(){return document.querySelector("body.admin-page #admin-preview");}
function dash(){return activeAdminRoot()?.querySelector(".dash");}
function originalPanel(){return dash()?.querySelector(".panel:not(.admin-v2-workspace)");}
function metrics(){return dash()?.querySelector(".metrics");}
function ensureWorkspace(){
  const host=dash(); if(!host)return null;
  let el=host.querySelector(".admin-v2-workspace");
  if(!el){el=document.createElement("section");el.className="panel admin-v2-workspace";el.hidden=true;host.appendChild(el);}return el;
}
function setBaseVisibility(showDashboard){
  const w=ensureWorkspace(); if(w)w.hidden=showDashboard;
  const m=metrics(); if(m)m.hidden=!showDashboard;
  const p=originalPanel(); if(p)p.hidden=!showDashboard;
}
function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));}
function rocBirthday(value){const m=String(value||"").match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`民國 ${Number(m[1])-1911}/${Number(m[2])}/${Number(m[3])}`:"—";}
function customerKey(row){return customerRecordKey(row);}
function customerModal(row){
  const related=bookings.filter(b=>customerKey(b)===row.key).sort((a,b)=>`${b.preferredDate||""} ${b.preferredTime||""}`.localeCompare(`${a.preferredDate||""} ${a.preferredTime||""}`));
  let modal=document.querySelector('[data-customer-history-modal]');
  if(!modal){modal=document.createElement('div');modal.className='admin-customer-modal';modal.dataset.customerHistoryModal='1';document.body.appendChild(modal);}
  // 依序：基本資料 → 除毛／做臉詳細資料 → 預約歷史 → 備註（最新） → 資料表
  modal.innerHTML=`<section class="admin-customer-dialog" role="dialog" aria-modal="true"><header class="admin-customer-dialog-head"><div><small>CUSTOMER HISTORY</small><h3>${escapeHtml(row.name)}</h3></div><button type="button" class="admin-customer-close" data-close-customer-history>×</button></header><div class="admin-customer-body"><section class="admin-customer-basic"><h4>基本資料</h4><div class="admin-customer-contact"><article><small>姓名</small><b>${escapeHtml(row.name||"—")}</b></article><article><small>手機</small><b>${escapeHtml(row.phone||"—")}</b></article><article><small>生日</small><b>${escapeHtml(rocBirthday(row.birthday))}</b></article><article><small>LINE 綁定</small><b>${escapeHtml(row.lineId||"—")}</b></article><article><small>會員全名（本人確認）</small><b>${escapeHtml(memberFullNames(row)||"尚未填寫")}</b></article></div></section>${intakeDetailsMarkup(related,b=>{const x=readBookingExtras(b);return [x.pregnancy,x.pregnancyWeeks].filter(Boolean).join("，");})}<section class="admin-customer-history"><h4>預約歷史</h4><div class="admin-customer-history-list">${related.map(b=>`<article class="admin-history-row"><time>${escapeHtml(b.preferredDate||"—")}</time><strong>${escapeHtml(b.preferredTime||"—")}</strong><span>${escapeHtml(String(b.serviceName || "—").replace(/\u64a5筋/g, '鬆筋'))}</span><small>${escapeHtml(statusText(b.status))}</small></article>`).join("")||'<div class="admin-history-empty">目前沒有預約紀錄。</div>'}</div></section><div data-notes-slot></div><div data-records-slot></div></div></section>`;
  modal.hidden=false;
  const body=modal.querySelector('.admin-customer-body');
  mountCustomerNotes(body,db,auth,row);
  renderStoredRecordHistory(body,row);
  modal.querySelector('[data-close-customer-history]').onclick=()=>{modal.hidden=true;};
  modal.onclick=(event)=>{if(event.target===modal)modal.hidden=true;};
}

const calServiceName=(row)=>String(row.serviceName || "—").replace(/\u64a5筋/g, '鬆筋');
function calTime(row){const {start,end}=bookingRange(row);return `<b>${escapeHtml(start||"—")}${start&&end?`<i>–${escapeHtml(end)}</i>`:""}</b>`;}
const calReminder=(row)=>({confirmed:["✅","已回覆會到"],declined:["❌","回覆無法前往"]}[row.reminderResponse]);
function calTitle(row){const {start,end}=bookingRange(row);return escapeHtml(`${start||"—"}${start&&end?`–${end}`:""} ${row.customerName||"未命名"}｜${calServiceName(row)}｜${statusText(row.status)}${calReminder(row)?`｜${calReminder(row).join(" ")}`:""}`);}
function bookingCard(row){
  const reminder=calReminder(row);
  return `<article class="cal-booking status-${escapeHtml(row.status)}" data-booking-id="${escapeHtml(row.id)}" title="${calTitle(row)}">${calTime(row)} <span><button type="button" class="cal-customer-link" data-open-customer="${escapeHtml(row.id)}" title="檢視顧客資料">${escapeHtml(row.customerName||"未命名")}</button></span><small><em class="cal-service">${escapeHtml(calServiceName(row))} ·</em> <span class="cal-status">${escapeHtml(statusText(row.status))}</span>${reminder?` <span class="cal-mark">${reminder[0]}<span class="cal-reply"> ${reminder[1]}</span></span>`:""}</small></article>`;
}
function rowsForDate(key){return bookings.filter((b)=>b.preferredDate===key&&!["cancelled"].includes(b.status)).sort((a,b)=>String(a.preferredTime||"").localeCompare(String(b.preferredTime||"")));}

function renderCalendar(){
  const w=ensureWorkspace();if(!w)return;
  setBaseVisibility(false);
  const modeButtons=["day","week","month"].map((m)=>`<button type="button" data-cal-mode="${m}" class="${calendarMode===m?"on":""}">${m==="day"?"日":m==="week"?"週":"月"}</button>`).join("");
  let title="";let body="";
  if(calendarMode==="day"){
    title=dayTitle(calendarDate);
    const key=dateKey(calendarDate);const rows=rowsForDate(key);
    body=`<div class="admin-day-calendar"><div class="day-date"><strong>${calendarDate.getDate()}</strong><span>${"日一二三四五六"[calendarDate.getDay()]}</span></div><div class="day-events">${rows.length?rows.map(bookingCard).join(""):"<p class='muted'>這一天沒有預約。</p>"}</div></div>`;
  } else if(calendarMode==="week"){
    const start=startOfWeek(calendarDate);const end=addDays(start,6);title=`${start.getMonth()+1}/${start.getDate()} – ${end.getMonth()+1}/${end.getDate()}`;
    body=`<div class="admin-week-calendar">${Array.from({length:7},(_,i)=>{const d=addDays(start,i);const key=dateKey(d);const rows=rowsForDate(key);return `<section class="week-day ${key===dateKey(new Date())?"today":""}"><header><small>週${"日一二三四五六"[d.getDay()]}</small><b>${d.getMonth()+1}/${d.getDate()}</b></header><div>${rows.length?rows.map(bookingCard).join(""):"<span class='empty'>—</span>"}</div></section>`;}).join("")}</div>`;
  } else {
    const first=startOfMonth(calendarDate);title=monthTitle(first);const offset=first.getDay();const start=addDays(first,-offset);const days=Math.ceil((offset+new Date(first.getFullYear(),first.getMonth()+1,0).getDate())/7)*7;
    body=`<div class="admin-month-weekdays">${"日一二三四五六".split("").map(x=>`<span>${x}</span>`).join("")}</div><div class="admin-month-calendar">${Array.from({length:days},(_,i)=>{const d=addDays(start,i);const key=dateKey(d);const rows=rowsForDate(key);return `<section class="month-day ${d.getMonth()!==first.getMonth()?"other":""} ${key===dateKey(new Date())?"today":""}" data-calendar-date="${key}" role="button" tabindex="0" title="檢視 ${d.getMonth()+1}/${d.getDate()} 全部預約"><header>${d.getDate()}</header><div>${rows.map((r)=>`<button type="button" class="month-event status-${escapeHtml(r.status)}" data-booking-id="${escapeHtml(r.id)}" data-calendar-date="${key}" title="${calTitle(r)}">${calTime(r)} <span>${escapeHtml(r.customerName||"未命名")}</span></button>`).join("")}</div></section>`;}).join("")}</div>`;
  }
  w.innerHTML=`<div class="calendar-fit" data-mode="${calendarMode}"><div class="calendar-bar"><h3>預約行事曆</h3><div class="calendar-toolbar"><button type="button" data-cal-nav="prev" aria-label="上一頁">‹</button><button type="button" data-cal-today>今天</button><button type="button" data-cal-nav="next" aria-label="下一頁">›</button></div><strong>${title}</strong><div class="calendar-mode">${modeButtons}</div></div>${body}</div>`;
  fitCalendar(w);
  w.querySelectorAll("[data-cal-mode]").forEach(btn=>btn.onclick=()=>{calendarMode=btn.dataset.calMode;renderCalendar();});
  w.querySelectorAll("[data-cal-nav]").forEach(btn=>btn.onclick=()=>{const dir=btn.dataset.calNav==="next"?1:-1;calendarDate=calendarMode==="month"?new Date(calendarDate.getFullYear(),calendarDate.getMonth()+dir,1):addDays(calendarDate,calendarMode==="week"?dir*7:dir);renderCalendar();});
  w.querySelector("[data-cal-today]").onclick=()=>{calendarDate=new Date();renderCalendar();};
  const openDay=(key)=>{calendarDate=new Date(`${key}T00:00:00`);calendarMode="day";renderCalendar();};
  w.querySelectorAll("[data-calendar-date]").forEach(el=>{el.onclick=(event)=>{event.stopPropagation();openDay(el.dataset.calendarDate);};if(el.tagName==="SECTION")el.onkeydown=(event)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();openDay(el.dataset.calendarDate);}};});
  w.querySelectorAll("[data-open-customer]").forEach(btn=>btn.onclick=(event)=>{event.stopPropagation();const booking=bookings.find(b=>b.id===btn.dataset.openCustomer);if(!booking)return;const key=customerKey(booking);const row=buildCustomerMap().get(key)||customerRowFromBooking(booking,key);customerModal(row);});
}

function linkedLineName(booking){const profile=memberProfiles.get(booking.ownerUid)||{};if(profile.lineName)return profile.lineName;if(booking.customerLineName)return booking.customerLineName;if(booking.customerLineId||profile.lineId||profile.lineUserId)return "LINE 已綁定";return "";}
// 顧客登入後自己填寫並確認的全名；預約姓名可能是幫別人填的，兩個分開顯示。
function memberFullNames(row){return [...new Set((row.uids||[]).map(uid=>memberProfiles.get(uid)?.fullName).filter(Boolean))].join("、");}
function customerRowFromBooking(b,key){return {key,name:b.customerName||"未命名",phone:b.customerPhone||"",birthday:b.customerBirthday||"",lineId:linkedLineName(b),count:0,last:"",services:new Set(),uids:[]};}
function buildCustomerMap(){
  const map=new Map();
  bookings.forEach((b)=>{const key=customerKey(b);if(!key)return;const lineId=linkedLineName(b);const current=map.get(key)||customerRowFromBooking(b,key);current.count+=1;if(b.ownerUid)current.uids=[...current.uids.filter(uid=>uid!==b.ownerUid),b.ownerUid];if(`${b.preferredDate||""} ${b.preferredTime||""}`>current.last)current.last=`${b.preferredDate||""} ${b.preferredTime||""}`;["name","phone","birthday","lineId"].forEach(field=>{const source={name:b.customerName,phone:b.customerPhone,birthday:b.customerBirthday,lineId}[field];if(source)current[field]=source;});if(b.serviceName)current.services.add(String(b.serviceName).replace(/\u64a5筋/g,'鬆筋'));map.set(key,current);});
  mergeStoredCustomerRecords(map,storedCustomerRecords);
  return map;
}
function renderCustomers(){
  birthdayView=null;
  const w=ensureWorkspace();if(!w)return;setBaseVisibility(false);
  const map=buildCustomerMap();
  const rows=[...map.values()].sort((a,b)=>b.last.localeCompare(a.last));
  w.innerHTML=`<div class="admin-view-head"><div><span class="tag">CUSTOMERS</span><h3>顧客資料</h3></div><div class="admin-head-actions"><button class="btn dark" type="button" data-paper-import>新增紀錄</button><button class="btn" type="button" data-birthday-open>生日篩選</button></div></div><p class="muted">可依姓名、手機或 LINE 綁定 尋找顧客；點選姓名可檢視完整預約歷史。</p><label class="customer-search">搜尋顧客<input type="search" data-customer-search placeholder="姓名、手機或 LINE 綁定"></label><div class="customer-table-wrap"><table><thead><tr><th>姓名</th><th>手機號碼</th><th>生日</th><th>LINEID</th><th>預約次數</th><th>最近預約時間</th><th>曾預約服務操作</th></tr></thead><tbody data-customer-rows></tbody></table></div><div class="paper-import-note" data-paper-note hidden>請選擇輸入或上傳方式。</div>`;
  const body=w.querySelector('[data-customer-rows]');const draw=(term='')=>{const q=term.trim().toLowerCase();const visible=rows.filter(r=>!q||[r.name,r.phone,r.lineId].some(v=>String(v||'').toLowerCase().includes(q)));body.innerHTML=visible.map((r,i)=>`<tr><td><button class="admin-customer-link" data-customer-index="${i}">${escapeHtml(r.name)}</button></td><td>${escapeHtml(r.phone||"—")}</td><td>${escapeHtml(rocBirthday(r.birthday))}</td><td>${escapeHtml(r.lineId||"—")}</td><td>${r.count} 次</td><td>${escapeHtml(r.last||"—")}</td><td>${escapeHtml([...r.services].join("、")||"—")}</td></tr>`).join('')||"<tr><td colspan='7' class='muted'>找不到符合的顧客資料。</td></tr>";body.querySelectorAll('[data-customer-index]').forEach(btn=>btn.onclick=()=>customerModal(visible[Number(btn.dataset.customerIndex)]));};draw();w.querySelector('[data-customer-search]').oninput=e=>draw(e.target.value);
  w.querySelector("[data-paper-import]").onclick=()=>{const note=w.querySelector("[data-paper-note]");note.hidden=false;note.scrollIntoView({behavior:"smooth",block:"nearest"});};
  w.querySelector("[data-birthday-open]").onclick=renderBirthdays;
}
// 生日篩選與 LINE 派券。資料更新時只重畫名單，不清掉已選的月份、顧客與優惠券。
function renderBirthdays(){
  const w=ensureWorkspace();if(!w)return;setBaseVisibility(false);
  birthdayView=mountBirthdayView(w,{auth,getCustomers:buildCustomerMap,getProfiles:()=>memberProfiles,getCoupons:()=>sentCoupons,getSettings:()=>settings,openCustomer:customerModal,onBack:renderCustomers});
}

function renderAudience(){const w=ensureWorkspace();if(!w)return;setBaseVisibility(false);renderCustomerAnalytics(w,analyzeCustomers(bookings,storedCustomerRecords,memberProfiles,{days:audienceDays}),days=>{audienceDays=days;renderAudience();});}

async function renderSettings(){
  const generation=dataGeneration;
  const w=ensureWorkspace();if(!w)return;setBaseVisibility(false);
  let live=settings;
  try{const snap=await getDoc(doc(db,"settings","general"));if(snap.exists())live={...live,...snap.data()};}catch{}
  if(generation!==dataGeneration||currentView!=="settings")return;
  const start=live.bookingStartTime||"08:00",end=live.bookingEndTime||"20:00",enabled=live.bookingEnabled!==false,notice=live.bookingNotice||"";
  const timeOptions=Array.from({length:25},(_,i)=>{const mins=480+i*30;return `${pad(Math.floor(mins/60))}:${pad(mins%60)}`;});
  w.innerHTML=`<div class="admin-view-head"><div><span class="tag">SETTINGS</span><h3>網站設定</h3></div></div><div class="settings-grid"><label class="setting-switch"><span><b>開放線上預約</b><small>關閉時顧客無法選擇服務與時段</small></span><input type="checkbox" name="bookingEnabled" ${enabled?"checked":""}><i></i></label><label>每日最早可約時間<select name="bookingStartTime">${timeOptions.map(t=>`<option ${t===start?"selected":""}>${t}</option>`).join("")}</select></label><label>每日最晚開始時間<select name="bookingEndTime">${timeOptions.map(t=>`<option ${t===end?"selected":""}>${t}</option>`).join("")}</select></label><label>開放預約範圍<small>每月 25 號自動開放下個月整個月，25 號以前只能預約到當月月底。</small></label><label class="full">預約頁公告<textarea name="bookingNotice" rows="4" placeholder="例如：近期較忙，送出後請等待確認。">${escapeHtml(notice)}</textarea></label></div><div class="actions"><button class="btn dark" type="button" data-save-settings>儲存網站設定</button><span class="muted" data-settings-message></span></div>`;
  w.querySelector("[data-save-settings]").onclick=async()=>{
    const button=w.querySelector("[data-save-settings]");
    const msg=w.querySelector("[data-settings-message]");
    const a=w.querySelector('[name="bookingStartTime"]').value;
    const b=w.querySelector('[name="bookingEndTime"]').value;
    if(a>b){msg.textContent="最晚開始時間不可早於最早時間。";return;}
    const expected={
      bookingEnabled:w.querySelector('[name="bookingEnabled"]').checked,
      bookingStartTime:a,
      bookingEndTime:b,
      bookingNotice:w.querySelector('[name="bookingNotice"]').value.trim()
    };
    button.disabled=true;
    msg.textContent="儲存中…";
    try{
      const settingsRef=doc(db,"settings","general");
      await setDoc(settingsRef,{...expected,updatedAt:serverTimestamp()},{merge:true});
      msg.textContent="確認儲存結果中…";
      const verifySnap=await getDocFromServer(settingsRef);
      if(!verifySnap.exists())throw new Error("settings document missing after save");
      const saved=verifySnap.data();
      const verified=saved.bookingEnabled===expected.bookingEnabled
        && String(saved.bookingStartTime||"")===expected.bookingStartTime
        && String(saved.bookingEndTime||"")===expected.bookingEndTime
        && String(saved.bookingNotice||"")===expected.bookingNotice;
      if(!verified)throw new Error("settings verification mismatch");
      settings={...saved};
      msg.textContent="已儲存並確認，前台會套用最新設定。";
    }catch(e){
      console.error("settings save/verify failed",e);
      msg.textContent="儲存或驗證失敗，請稍後再試。";
    }finally{
      button.disabled=false;
    }
  };
}

function renderAdmins(){
  const w=ensureWorkspace();if(!w)return;setBaseVisibility(false);
  w.innerHTML=`<div class="admin-view-head"><div><span class="tag">ADMINS</span><h3>管理員</h3></div></div><div data-admin-accounts></div>`;
  mountAdminAccounts(w.querySelector("[data-admin-accounts]"),{auth,button:"btn dark",smallButton:"btn"});
}

function delegateCatalog(view){
  setBaseVisibility(false);
  const w=ensureWorkspace();
  if(w){
    w.hidden=false;
    w.dataset.catalogOwned="pending";
    w.innerHTML=`<div class="admin-view-head"><div><span class="tag">${view==="services"?"SERVICES":"PRICING"}</span><h3>${view==="services"?"服務功能":"價格功能"}</h3></div></div><p class="muted">正在載入管理工具…</p>`;
  }
  window.dispatchEvent(new CustomEvent("77waxing:admin-catalog-route",{detail:{view}}));
}

function renderView(view){
  if(view==="pricing"){
    history.replaceState(null,"",`${location.pathname}#services`);
    view="services";
  }
  currentView=view;birthdayView=null;
  if(view==="dashboard"){setBaseVisibility(true);return;}
  if(view==="calendar")return renderCalendar();
  if(view==="customers")return renderCustomers();
  if(view==="audience")return renderAudience();
  if(view==="services"||view==="pricing")return delegateCatalog(view);
  if(view==="slots"){setBaseVisibility(false);const w=ensureWorkspace();if(w){w.hidden=false;w.innerHTML=`<div class="admin-view-head"><div><span class="tag">AVAILABILITY</span><h3>時段功能</h3></div></div><p class="muted">正在載入時段功能…</p>`;}setTimeout(()=>window.dispatchEvent(new HashChangeEvent("hashchange")),0);return;}
  if(view==="settings")return renderSettings();
  if(view==="admins")return renderAdmins();
  if(view==="bookings"){
    setBaseVisibility(true);
    const p=originalPanel();
    if(p){metrics().hidden=true;p.hidden=false;p.querySelector("h3").textContent="預約管理";p.scrollIntoView({behavior:"smooth",block:"start"});}
  }
}

function bindSidebar(){
  const root=activeAdminRoot();if(!root)return false;const sidebar=root.querySelector(".sidebar");if(!sidebar)return false;
  const map={"總覽":"dashboard","預約管理":"bookings","預約行事曆":"calendar","顧客資料":"customers","客群分析":"audience","服務功能":"services","服務管理":"services","時段功能":"slots","價格功能":"pricing","網站設定":"settings","管理員":"admins"};
  sidebar.querySelectorAll("a").forEach(link=>{const view=map[(link.textContent||"").trim()];if(!view||link.dataset.adminV2Bound)return;link.dataset.adminV2Bound="1";link.addEventListener("click",(event)=>{event.preventDefault();event.stopImmediatePropagation();sidebar.querySelectorAll("a").forEach(a=>a.classList.remove("on"));link.classList.add("on");history.replaceState(null,"",`${location.pathname}#${view}`);renderView(view);},true);});
  return true;
}

function stopPrivateData(){
  dataGeneration++;
  if(sidebarTimer){clearInterval(sidebarTimer);sidebarTimer=null;}
  privateUnsubscribers.forEach(unsubscribe=>unsubscribe());privateUnsubscribers=[];unsubBookings=null;
  bookings=[];memberProfiles=new Map();storedCustomerRecords=[];settings={};sentCoupons=[];birthdayView=null;
  clearCustomerNotes();
  document.querySelector('[data-customer-history-modal]')?.remove();
}
function startData(generation){
  if(unsubBookings||generation!==dataGeneration)return;
  const active=()=>generation===dataGeneration;
  const refresh=()=>{if(currentView==="calendar")renderCalendar();if(currentView==="customers"){if(birthdayView)birthdayView.update();else renderCustomers();}if(currentView==="audience")renderAudience();};
  unsubBookings=onSnapshot(query(collection(db,"bookings"),orderBy("preferredDate","asc")),snap=>{if(!active())return;bookings=snap.docs.map(d=>({id:d.id,...d.data()}));refresh();});
  privateUnsubscribers.push(unsubBookings);
  privateUnsubscribers.push(onSnapshot(collection(db,"memberProfiles"),snap=>{if(!active())return;memberProfiles=new Map(snap.docs.map(d=>[d.id,d.data()]));refresh();}));
  privateUnsubscribers.push(onSnapshot(query(collection(db,"customers"),where("kind","==","waxing_customer_record")),snap=>{if(!active())return;storedCustomerRecords=snap.docs.map(d=>({id:d.id,...d.data()})).filter(r=>r.kind==="waxing_customer_record");refresh();},()=>{if(active())console.warn("無法讀取已儲存顧客資料表，請確認管理員權限。");}));
  privateUnsubscribers.push(onSnapshot(query(collection(db,"customers"),where("kind","==","customer_coupon")),snap=>{if(!active())return;sentCoupons=snap.docs.map(d=>({id:d.id,...d.data()})).filter(r=>r.kind==="customer_coupon");birthdayView?.update();},()=>{if(active())console.warn("無法讀取派券紀錄。");}));
  privateUnsubscribers.push(onSnapshot(doc(db,"settings","general"),snap=>{if(active())settings=snap.exists()?snap.data():{};}));
}
function init(){
  if(initialized)return; if(!getApps().length)return;
  const app=getApp();auth=getAuth(app);db=getFirestore(app);initialized=true;
  // 視窗大小、手機選單開合、字型載入都會改變可用空間，重新排一次。
  const refit=()=>{const w=currentView==="calendar"&&dash()?.querySelector(".admin-v2-workspace");if(w)fitCalendar(w);};
  addEventListener("resize",refit);document.fonts?.addEventListener?.("loadingdone",refit);
  addEventListener("admin-menu-closed",refit);
  onAuthStateChanged(auth,async user=>{
    stopPrivateData();const generation=dataGeneration;
    if(!user||user.isAnonymous)return;
    const permission=await getDoc(doc(db,"admins",user.uid)).catch(()=>null);
    if(generation!==dataGeneration||auth.currentUser?.uid!==user.uid||!permission?.exists())return;
    let attempts=0;
    sidebarTimer=setInterval(()=>{
      if(generation!==dataGeneration||++attempts>125){clearInterval(sidebarTimer);sidebarTimer=null;return;}
      if(bindSidebar()){
        clearInterval(sidebarTimer);sidebarTimer=null;startData(generation);
        const hash=(location.hash||"#dashboard").slice(1);
        const allowed=["dashboard","bookings","calendar","customers","audience","services","slots","pricing","settings","admins"];
        renderView(allowed.includes(hash)?hash:"dashboard");
      }
    },120);
  });
}

const boot=setInterval(()=>{if(getApps().length){clearInterval(boot);init();}},100);
setTimeout(()=>clearInterval(boot),15000);

function simplifyServiceNavigation(){
  document.querySelectorAll("body.admin-page .sidebar a").forEach((link)=>{
    const label=(link.textContent||"").trim();
    if(label==="價格功能") link.remove();
    if(label==="服務功能") link.textContent="服務管理";
  });
  if(location.hash==="#pricing"){
    history.replaceState(null,"",`${location.pathname}#services`);
    renderView("services");
  }
}
new MutationObserver(simplifyServiceNavigation).observe(document.querySelector("#app")||document.body,{childList:true,subtree:true});
simplifyServiceNavigation();
