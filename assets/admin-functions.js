import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, getDoc, getDocFromServer, getDocsFromServer, getFirestore, onSnapshot, query, serverTimestamp, setDoc, where } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { mountCustomerNotes } from './customer-notes.js?v=20261209-line';
import { customerRecordKey } from './customer-record-list.js?v=20261208-1';
import { annotateVisitTypes, visitBadge } from './customer-visit.js?v=20261209-visit';
import { extraTimesOf, isTime, lockOverlaps, minutesOf, onHalfHour } from "./slot-overlap.js?v=20261231-start";
import { lastBookableDate } from "./booking-window.js?v=20261231-monthly";
import { datesBetween, dayNote, looksUnset, openSlotsText, openTimes, shortDay } from "./open-slots-text.js?v=20270101-1";
import { readBookingExtras } from './booking-extras.js?v=20261209-3';
import { intakeDetailsMarkup } from './booking-intake.js?v=20270101-intake';
import { normalizeRecordPhone } from './customer-record-data.js?v=20261208-1';

const VERSION = "20260911-0931";
let db = null;
let auth = null;
let privateListeners=[],authGeneration=0,slotGeneration=0;
let bookings = [];
let general = {};
let slotDate = taipeiToday();
let slotLocks = new Map();
let manualTimes = new Set();
let manualMeta = {};
let extraTimes = new Set();
let dayLoaded = false;
let unsubSlotLocks = null;
let unsubManual = null;
let enhanceQueued = false;

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const pad = (value) => String(value).padStart(2, "0");
const normalizePhone = value => normalizeRecordPhone(value);
const route = () => ((location.hash || "#dashboard").slice(1) || "dashboard");
const adminRoot = () => document.querySelector("body.admin-page #admin-preview");
const workspace = () => adminRoot()?.querySelector(".admin-v2-workspace");

function taipeiToday() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function addMinutes(time, amount) {
  const [h, m] = String(time || "").split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
  const total = h * 60 + m + Number(amount || 0);
  return `${pad(Math.floor(total / 60) % 24)}:${pad((total % 60 + 60) % 60)}`;
}
function timeRange(row) {
  const start = String(row?.preferredTime || "").slice(0, 5);
  const buffer = Math.max(0, Number(row?.bufferMinutes ?? 30) || 0);
  let duration = Number(row?.actualDurationMinutes ?? row?.durationMinutes ?? 0) || 0;
  const lockTimes = Array.isArray(row?.lockTimes) ? row.lockTimes : [];
  if (!duration && lockTimes.length) duration = Math.max(30, lockTimes.length * 30 - buffer);
  const end = start && duration ? addMinutes(start, duration) : "";
  return end ? `${start}–${end}` : (start || "—");
}
function bookingKey(row) {
  return `${String(row?.preferredDate || "")} ${String(row?.preferredTime || "").slice(0, 5)}`;
}
function customerIdentity(row) {
  const phone = normalizePhone(row?.customerPhone);
  if (phone) return `p:${phone}`;
  return `n:${String(row?.customerName || "").trim().toLowerCase()}`;
}
function sameCustomer(a, b) {
  const aPhone = normalizePhone(a?.customerPhone), bPhone = normalizePhone(b?.customerPhone);
  if (aPhone && bPhone) return aPhone === bPhone;
  return customerIdentity(a) === customerIdentity(b);
}
function genderText(row) {
  const raw = String(row?.customerGender || row?.gender || "").trim();
  if (raw) return ({ female: "生理女", male: "生理男", private: "未提供", 女性: "生理女", 男性: "生理男" }[raw] || raw);
  const match = String(row?.note || "").match(/\[性別\]\s*([^\n\r]+)/);
  return match?.[1]?.trim() || "—";
}
function linkedCustomerLine(booking = {}, profile = {}) {
  return String(profile.lineName || booking.customerLineName || "").trim() || (booking.customerLineId || profile.lineId || profile.lineUserId ? "LINE 已綁定" : "—");
}
function intakePregnancy(row) {
  const extras = readBookingExtras(row);
  return [extras.pregnancy, extras.pregnancyWeeks].filter(Boolean).join("，");
}
function statusText(status) {
  return ({ pending_confirmation: "待確認", pending_payment: "待付款", confirmed: "已確認", cancelled: "已取消", completed: "已完成", no_show: "未到店" }[status] || status || "—");
}
function latestValue(rows, getter) {
  for (const row of [...rows].sort((a, b) => bookingKey(b).localeCompare(bookingKey(a)))) {
    const value = getter(row);
    if (String(value ?? "").trim()) return value;
  }
  return "";
}

function matchBooking(tr) {
  const directId = tr.dataset.bookingRecordId || tr.querySelector("[data-id]")?.dataset.id || tr.querySelector("[data-admin-delete-booking]")?.dataset.adminDeleteBooking || tr.querySelector("[data-admin-critical-delete]")?.dataset.adminCriticalDelete || "";
  if (directId) {
    const direct = bookings.find((row) => row.id === directId);
    if (direct) return direct;
  }
  const cells = tr.querySelectorAll("td");
  if (cells.length < 6) return null;
  const date = cells[0]?.textContent.trim() || "";
  const start = (cells[1]?.dataset.originalStart || cells[1]?.textContent.match(/\d{2}:\d{2}/)?.[0] || "").slice(0, 5);
  const name = cells[2]?.textContent.trim() || "";
  const phone = normalizePhone(cells[3]?.textContent || "");
  return bookings.find((row) => String(row.preferredDate || "") === date && String(row.preferredTime || "").slice(0, 5) === start && String(row.customerName || "").trim() === name && (!phone || normalizePhone(row.customerPhone) === phone)) || null;
}

function ensureCustomerModal() {
  let modal = document.querySelector("[data-admin-customer-modal]");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.className = "admin-customer-modal";
  modal.dataset.adminCustomerModal = "1";
  modal.hidden = true;
  document.body.appendChild(modal);
  modal.addEventListener("click", (event) => {
    if (event.target === modal || event.target.closest?.("[data-customer-close]")) closeCustomerModal();
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !modal.hidden) closeCustomerModal(); });
  return modal;
}
function closeCustomerModal() {
  const modal = document.querySelector("[data-admin-customer-modal]");
  if (!modal) return;
  modal.hidden = true;
  modal.innerHTML = "";
}
function openCustomerModal(bookingId) {
  const selected = bookings.find((row) => row.id === bookingId);
  if (!selected) return;
  const related = bookings.filter((row) => sameCustomer(row, selected));
  const phone = selected.customerPhone || latestValue(related, (row) => row.customerPhone) || "—";
  const lineId = linkedCustomerLine(selected) !== "—" ? linkedCustomerLine(selected) : (latestValue(related, row => linkedCustomerLine(row) === "—" ? "" : linkedCustomerLine(row)) || "—");
  const gender = genderText(selected) !== "—" ? genderText(selected) : (latestValue(related, (row) => genderText(row) === "—" ? "" : genderText(row)) || "—");
  const cutoff = bookingKey(selected);
  const history = related.filter((row) => row.id !== selected.id && bookingKey(row) < cutoff).sort((a, b) => bookingKey(b).localeCompare(bookingKey(a)));
  const phoneHtml = phone !== "—" ? `<a href="tel:${esc(String(phone).replace(/[^0-9+]/g, ""))}">${esc(phone)}</a>` : "<b>—</b>";
  const modal = ensureCustomerModal();
  modal.innerHTML = `<section class="admin-customer-dialog" role="dialog" aria-modal="true" aria-label="顧客聯絡資訊與過去預約紀錄"><header class="admin-customer-dialog-head"><div><small>CUSTOMER PROFILE</small><h3>${esc(selected.customerName || "未命名")}</h3></div><button type="button" class="admin-customer-close" data-customer-close aria-label="關閉">×</button></header><div class="admin-customer-body"><div class="admin-customer-contact"><article><small>姓名</small><b>${esc(selected.customerName || "—")}</b></article><article><small>電話</small>${phoneHtml}</article><article><small>性別</small><b>${esc(gender)}</b></article><article><small>LINE 綁定</small><b data-customer-line-name>${esc(lineId)}</b></article><article><small>會員全名（本人確認）</small><b data-customer-full-name>—</b></article></div>${intakeDetailsMarkup([selected, ...related.filter((row) => row.id !== selected.id).sort((a, b) => bookingKey(b).localeCompare(bookingKey(a)))], intakePregnancy)}<section class="admin-customer-history"><h4>過去預約紀錄</h4><div class="admin-customer-history-list">${history.length ? history.map((row) => `<article class="admin-history-row"><time>${esc(row.preferredDate || "—")}</time><strong>${esc(timeRange(row))}</strong><span title="${esc(String(row.serviceName || "—").replace(/\u64a5筋/g,"鬆筋"))}">${esc(String(row.serviceName || "—").replace(/\u64a5筋/g,"鬆筋"))}</span><small>${esc(statusText(row.status))}</small></article>`).join("") : `<div class="admin-history-empty">目前沒有更早的預約紀錄。</div>`}</div></section><div data-notes-slot></div></div></section>`;
  modal.hidden = false;
  const lineTarget = modal.querySelector("[data-customer-line-name]"), generation = authGeneration;
  if (selected.ownerUid) getDoc(doc(db, "memberProfiles", selected.ownerUid)).then(snapshot => {
    if (generation !== authGeneration || modal.hidden || !lineTarget.isConnected) return;
    if (snapshot.exists()) lineTarget.textContent = linkedCustomerLine(selected, snapshot.data());
    modal.querySelector("[data-customer-full-name]").textContent = snapshot.data()?.fullName || "尚未填寫";
  }).catch(() => {});
  mountCustomerNotes(modal.querySelector('.admin-customer-body'),db,auth,{key:customerRecordKey(selected),name:selected.customerName,phone:selected.customerPhone});
  modal.querySelector("[data-customer-close]")?.focus();
}

function enhanceBookingRows() {
  document.querySelectorAll(".admin-table-scroll tbody tr").forEach((tr) => {
    const row = matchBooking(tr);
    if (!row) return;
    tr.dataset.bookingRecordId = row.id;
    const cells = tr.querySelectorAll("td");
    const customerCell = cells[2];
    const customerTypeCell = cells[5];
    if (customerCell && customerCell.dataset.customerQuickId !== row.id) {
      customerCell.dataset.customerQuickId = row.id;
      customerCell.innerHTML = `<button type="button" class="admin-customer-link" data-customer-quick="${esc(row.id)}" aria-label="檢視 ${esc(row.customerName || "顧客")} 聯絡資訊與過去預約紀錄">${esc(row.customerName || "未命名")}</button>`;
    }
    if (customerTypeCell) {
      const text = `${row.visitType}:${row.priorVisits}`;
      if (customerTypeCell.dataset.customerType !== text) {
        customerTypeCell.dataset.customerType = text;
        customerTypeCell.innerHTML = visitBadge(row);
      }
    }
  });
}

function timeOptions() {
  const start = general.bookingStartTime || "08:00";
  const end = general.bookingEndTime || "20:00";
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const first = Number.isFinite(sh) ? sh * 60 + sm : 600;
  const last = Number.isFinite(eh) ? eh * 60 + em : 1200;
  const list = [];
  for (let mins = first; mins <= last; mins += 30) list.push(`${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`);
  return list;
}
// 特殊時段：只在某一天多開放、平常不顯示的開始時間，存在當天的 availability 文件。
function dayTimes() { return [...new Set([...timeOptions(), ...extraTimes])].sort(); }
// 店家自行輸入的時間：接受 19:45、1945、7:30 與全形數字，統一成 24 小時制。
function parseTypedTime(value) {
  const match = String(value || "").normalize("NFKC").trim().match(/^(\d{1,2}):?(\d{2})$/);
  const time = match ? `${match[1].padStart(2, "0")}:${match[2]}` : "";
  return isTime(time) ? time : "";
}
// 顧客頁的一般時段只有 08:00–20:00 的整點／半點；其他時間都要靠特殊時段才會開放。
function extraTimeProblem(time) {
  if (!time) return "請輸入 24 小時制的時間，例如 19:45。";
  if (extraTimes.has(time)) return `${time} 已經是特殊時段。`;
  if (time > "23:30") return "特殊時段最晚只能設 23:30。";
  if (onHalfHour(time) && time >= "08:00" && time <= "20:00" && timeOptions().includes(time)) return `${time} 是平常就有的時段，不用另外新增。`;
  if (lockAt(time)) return `${time} 和現有的預約重疊，請換一個時間。`;
  return "";
}
function manualDocId(dateValue) { return `availability_${dateValue}`; }
function metaKey(time) { return String(time || "").replace(":", ""); }
function currentReason() {
  const node = workspace();
  return node?.querySelector("[data-slot-reason]")?.value || "其他行程";
}
function currentNote() {
  const node = workspace();
  return node?.querySelector("[data-slot-note]")?.value.trim() || "";
}
function isManual(time) { return manualTimes.has(time); }
// 特殊時段可能不在整點／半點，所以找的是「佔到這個時間」的預約，不只是同一個開始時間。
function lockAt(time) {
  if (slotLocks.has(time)) return slotLocks.get(time);
  for (const [lockTime, lock] of slotLocks) if (lockOverlaps(lockTime, time)) return lock;
  return null;
}

function showSlotWorkspace() {
  const root = adminRoot();
  const dash = root?.querySelector(".dash");
  const node = workspace();
  if (!dash || !node) return null;
  dash.querySelector(".metrics")?.setAttribute("hidden", "");
  [...dash.querySelectorAll(".panel")].forEach((panel) => { if (panel !== node) panel.hidden = true; });
  const overview = dash.querySelector("[data-dashboard-v3]");
  if (overview) overview.hidden = true;
  node.hidden = false;
  node.dataset.catalogOwned = "";
  return node;
}
function renderSlotGrid() {
  if (route() !== "slots") return;
  const node = workspace();
  if (!node) return;
  const grid = node.querySelector("[data-slot-grid]");
  if (!grid) return;
  grid.innerHTML = dayTimes().map((time) => {
    const lock = lockAt(time);
    if (lock) {
      const held = lock.state === "held";
      // 從別的時間開始的預約佔到這裡，和「有人約了這個特殊時段」分開標示。
      const owner = bookings.find((row) => row.id === lock.bookingId);
      if (extraTimes.has(time) && owner && String(owner.preferredTime || "").slice(0, 5) !== time) return `<button type="button" class="admin-slot-button booked" data-slot-extra-state="overlap" disabled><b>${time}</b><small>特殊・時間重疊</small></button>`;
      if (extraTimes.has(time)) return `<button type="button" class="admin-slot-button ${held ? "held" : "extra-booked"}" data-slot-extra-state="${held ? "held" : "booked"}" data-slot-time="${time}" disabled><b>${time}</b><small>${held ? "特殊・待確認" : "特殊・已預約"}</small></button>`;
      return `<button type="button" class="admin-slot-button ${held ? "held" : "booked"}" disabled><b>${time}</b><small>${held ? "顧客保留" : "已預約"}</small></button>`;
    }
    if (isManual(time)) {
      const meta = manualMeta[metaKey(time)] || {};
      return `<button type="button" class="admin-slot-button manual" data-slot-toggle="${time}" title="點一下恢復開放"><b>${time}</b><small>${esc(meta.reason || "店家保留")}</small></button>`;
    }
    if (extraTimes.has(time)) return `<button type="button" class="admin-slot-button extra" data-slot-extra-remove="${time}" title="點一下移除這個特殊時段"><b>${time}</b><small>特殊・未預約</small></button>`;
    return `<button type="button" class="admin-slot-button" data-slot-toggle="${time}" title="點一下設為不可預約"><b>${time}</b><small>可預約</small></button>`;
  }).join("");
  grid.querySelectorAll("[data-slot-toggle]").forEach((button) => {
    button.onclick = async () => {
      const time = button.dataset.slotToggle;
      button.disabled = true;
      try {
        const next = new Set(manualTimes);
        const nextMeta = { ...manualMeta };
        if (next.has(time)) {
          next.delete(time);
          delete nextMeta[metaKey(time)];
        } else if (!lockAt(time)) {
          next.add(time);
          nextMeta[metaKey(time)] = { reason: currentReason(), note: currentNote() };
        }
        await saveManualState(next, nextMeta);
      } catch (error) {
        console.error("slot toggle failed", error);
        alert("時段更新失敗，請稍後再試。");
      } finally {
        button.disabled = false;
      }
    };
  });
}
// 儲存會覆寫當天整份清單；當天資料還沒載入時不能存，否則會清掉原本的設定。
function requireDayLoaded() { if (!dayLoaded) throw new Error("SLOT_DAY_NOT_LOADED"); }
async function saveExtraTimes(nextExtras, nextBlocked = manualTimes) {
  requireDayLoaded();
  await setDoc(doc(db, "settings", manualDocId(slotDate)), {
    kind: "availability_override",
    date: slotDate,
    extraTimes: [...nextExtras].sort(),
    blockedTimes: [...nextBlocked].sort(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
}
async function addExtraTime(time) {
  const nextBlocked = new Set(manualTimes);
  nextBlocked.delete(time);
  await saveExtraTimes(new Set([...extraTimes, time]), nextBlocked);
}
async function removeExtraTime(time) {
  const next = new Set(extraTimes);
  next.delete(time);
  await saveExtraTimes(next);
}
async function saveManualState(nextTimes, nextMeta) {
  requireDayLoaded();
  await setDoc(doc(db, "settings", manualDocId(slotDate)), {
    kind: "availability_override",
    date: slotDate,
    blockedTimes: [...nextTimes].sort(),
    blockMeta: nextMeta,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}
function subscribeSlotDate(dateValue) {
  if (!db) return;
  const generation=++slotGeneration;
  if (unsubSlotLocks) unsubSlotLocks();
  if (unsubManual) unsubManual();
  slotLocks = new Map();
  manualTimes = new Set();
  manualMeta = {};
  extraTimes = new Set();
  dayLoaded = false;
  unsubSlotLocks = onSnapshot(query(collection(db, "availabilityLocks"), where("date", "==", dateValue)), (snapshot) => {
    if(generation!==slotGeneration)return;
    slotLocks = new Map();
    snapshot.docs.forEach((snapshotDoc) => {
      const value = snapshotDoc.data() || {};
      const time = String(value.time || "").slice(0, 5);
      if (/^\d{2}:\d{2}$/.test(time)) slotLocks.set(time, value);
    });
    renderSlotGrid();
  }, (error) => console.error("slot locks", error));
  unsubManual = onSnapshot(doc(db, "settings", manualDocId(dateValue)), (snapshot) => {
    if(generation!==slotGeneration)return;
    const value = snapshot.exists() ? snapshot.data() : {};
    manualTimes = new Set(Array.isArray(value.blockedTimes) ? value.blockedTimes.map(String) : []);
    dayLoaded = true;
    extraTimes = new Set(extraTimesOf(value));
    manualMeta = value.blockMeta && typeof value.blockMeta === "object" ? value.blockMeta : {};
    renderSlotGrid();
  }, (error) => console.error("manual availability", error));
}
const MAX_TEXT_DAYS = 62;
// 重新從伺服器讀取這段日期的設定與預約，整理成可以貼給顧客的文字。
async function loadOpenSlots(from, to, withNotes) {
  const dates = datesBetween(from, to), today = taipeiToday();
  const [generalSnapshot, lockSnapshot, ...daySnapshots] = await Promise.all([
    getDocFromServer(doc(db, "settings", "general")),
    getDocsFromServer(query(collection(db, "availabilityLocks"), where("date", ">=", from), where("date", "<=", to))),
    ...dates.map((date) => getDocFromServer(doc(db, "settings", manualDocId(date)))),
  ]);
  const locks = new Map();
  lockSnapshot.docs.forEach((snapshotDoc) => {
    const lock = snapshotDoc.data() || {}, time = String(lock.time || "").slice(0, 5);
    if (isTime(time)) locks.set(lock.date, [...(locks.get(lock.date) || []), time]);
  });
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const settings = generalSnapshot.exists() ? generalSnapshot.data() : {};
  const days = dates.map((date, index) => {
    const day = daySnapshots[index].exists() ? daySnapshots[index].data() : {};
    const times = openTimes({ general: settings, day, lockTimes: locks.get(date), nowMinutes: date === today ? minutesOf(now) : null });
    return { date, times, note: withNotes ? dayNote(day) : "", unset: looksUnset(day) && times.length > 0 };
  });
  const unset = days.filter((day) => day.unset).map((day) => shortDay(day.date));
  const lastDate = lastBookableDate(today), notOpen = days.some((day) => day.date > lastDate && day.times.length);
  const warnings = [
    unset.length ? `${unset.join("、")} 還沒有關閉任何時段，所以會列出整天，請確認。` : "",
    notOpen ? `${shortDay(lastDate)} 之後的日期，顧客目前還不能在網站預約。` : "",
    settings.bookingEnabled === false ? "網站目前暫停線上預約，顧客看到時段也還不能預約。" : "",
  ];
  return { text: openSlotsText(days), warnings: warnings.join("") };
}
function bindOpenSlotsText(node) {
  const find = (selector) => node.querySelector(selector);
  const panel = find("[data-slot-text]"), opener = find("[data-open-text]"), from = find("[data-text-from]"), to = find("[data-text-to]"), output = find("[data-text-output]"), hint = find("[data-text-hint]"), copy = find("[data-text-copy]");
  let request = 0;
  const toggle = (open) => { panel.hidden = !open; opener.setAttribute("aria-expanded", String(open)); };
  const generate = async () => {
    const current = ++request;
    output.value = "";
    copy.disabled = true;
    if (!from.value || !to.value || from.value > to.value) { hint.textContent = "請選擇正確的開始與結束日期。"; return; }
    if (from.value < taipeiToday()) { hint.textContent = "開始日期不能早於今天。"; return; }
    if (datesBetween(from.value, to.value).length > MAX_TEXT_DAYS) { hint.textContent = `一次最多 ${MAX_TEXT_DAYS} 天，請縮短日期範圍。`; return; }
    hint.textContent = "正在整理空白時段…";
    try {
      const { text, warnings } = await loadOpenSlots(from.value, to.value, find("[data-text-notes]").checked);
      if (current !== request) return;
      output.value = text;
      copy.disabled = !text;
      hint.textContent = !text ? "這段日期沒有可以預約的時段。"
        : `複製前可以直接修改文字。${warnings}`;
    } catch (error) {
      if (current !== request) return;
      console.error("open slots text failed", error);
      hint.textContent = "讀取失敗，請稍後再試。";
    }
  };
  opener.onclick = () => {
    toggle(panel.hidden);
    if (panel.hidden) return;
    const today = taipeiToday();
    from.min = to.min = today;
    from.value = today;
    to.value = lastBookableDate(today);
    generate();
  };
  from.onchange = to.onchange = find("[data-text-notes]").onchange = generate;
  find("[data-text-close]").onclick = () => { request += 1; toggle(false); opener.focus(); };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      hint.textContent = "已複製，可以直接貼上。";
    } catch {
      output.focus();
      output.select();
      hint.textContent = document.execCommand("copy") ? "已複製，可以直接貼上。" : "無法自動複製，文字已選取，請手動複製。";
    }
  };
}
function renderSlotView() {
  if (route() !== "slots") return;
  const node = showSlotWorkspace();
  if (!node) return setTimeout(renderSlotView, 80);
  node.innerHTML = `<div class="admin-slot-shell" data-admin-slot-view data-version="${VERSION}"><div class="admin-slot-head"><div><span class="tag">AVAILABILITY</span><h3>時段功能</h3><p class="muted">設定休息、其他行程或私人安排；關閉的時段不會出現在顧客預約頁。關閉只代表顧客不能從那時開始，前一個預約的施作時間仍可以經過。</p></div></div><div class="admin-slot-controls"><label>日期<input type="date" data-slot-date value="${esc(slotDate)}"></label><label>原因<select data-slot-reason><option>其他行程</option><option>休息</option><option>私人行程</option><option>暫停預約</option></select></label><label>備註（只在後台使用）<input type="text" data-slot-note placeholder="可留空"></label></div><div class="admin-slot-actions"><button type="button" class="primary" data-block-day>將當天空白時段全部設為不可預約</button><button type="button" data-open-day>恢復當天店家設定的時段</button><button type="button" data-extra-open aria-expanded="false" aria-controls="admin-slot-extra">新增特殊時段</button><button type="button" data-open-text aria-expanded="false" aria-controls="admin-slot-text">一鍵生成空白時段</button></div><div class="admin-slot-extra" id="admin-slot-extra" data-slot-extra hidden><label>輸入時間<input type="text" data-slot-extra-time placeholder="例如 19:45" maxlength="5" autocomplete="off"></label><button type="button" class="primary" data-extra-add>加入</button><button type="button" data-extra-close>關閉</button><p>只在選好的這一天開放，顧客預約頁也會出現。還沒有人預約的特殊時段，點一下就能移除。</p></div><div class="admin-slot-text" id="admin-slot-text" data-slot-text hidden><div class="admin-slot-text-range"><label>從<input type="date" data-text-from></label><label>到<input type="date" data-text-to></label><label class="admin-slot-text-check"><input type="checkbox" data-text-notes>沒有空檔的日期，有填備註就列出來（例如：進修）</label></div><textarea data-text-output rows="16" aria-label="空白時段文字"></textarea><p data-text-hint aria-live="polite"></p><div class="admin-slot-text-actions"><button type="button" class="primary" data-text-copy>複製文字</button><button type="button" data-text-close>關閉</button></div></div><div class="admin-slot-legend"><span><i class="free"></i>可預約</span><span><i class="extra"></i>特殊時段（未預約）</span><span><i class="extra-booked"></i>特殊時段（已預約）</span><span><i class="held"></i>顧客暫時保留</span><span><i class="booked"></i>已預約／店家保留</span></div><div class="admin-slot-note" data-slot-message></div><div class="admin-slot-grid" data-slot-grid></div></div>`;
  node.querySelector("[data-slot-date]").onchange = (event) => {
    slotDate = event.target.value || taipeiToday();
    node.querySelector("[data-slot-message]").textContent = "";
    subscribeSlotDate(slotDate);
  };
  node.querySelector("[data-block-day]").onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const message = node.querySelector("[data-slot-message]");
    message.textContent = "更新中…";
    try {
      const next = new Set(manualTimes);
      const nextMeta = { ...manualMeta };
      dayTimes().forEach((time) => {
        if (lockAt(time)) return;
        next.add(time);
        nextMeta[metaKey(time)] = { reason: currentReason(), note: currentNote() };
      });
      await saveManualState(next, nextMeta);
      message.textContent = "已將當天空白時段設為不可預約。";
    } catch (error) {
      console.error(error);
      message.textContent = "更新失敗，請稍後再試。";
    } finally { button.disabled = false; }
  };
  node.querySelector("[data-open-day]").onclick = async (event) => {
    const button = event.currentTarget;
    if (!confirm("恢復這一天所有由店家設定的休息／其他行程時段？\n已存在的顧客預約不會受影響。")) return;
    button.disabled = true;
    const message = node.querySelector("[data-slot-message]");
    message.textContent = "更新中…";
    try {
      await saveManualState(new Set(), {});
      message.textContent = "已恢復店家設定的時段；顧客預約仍維持鎖定。";
    } catch (error) {
      console.error(error);
      message.textContent = "更新失敗，請稍後再試。";
    } finally { button.disabled = false; }
  };
  const extraPanel = node.querySelector("[data-slot-extra]"), extraOpen = node.querySelector("[data-extra-open]");
  const extraInput = node.querySelector("[data-slot-extra-time]");
  const toggleExtra = (open) => { extraPanel.hidden = !open; extraOpen.setAttribute("aria-expanded", String(open)); };
  extraOpen.onclick = () => { toggleExtra(extraPanel.hidden); if (!extraPanel.hidden) extraInput.focus(); };
  node.querySelector("[data-extra-close]").onclick = () => { toggleExtra(false); extraOpen.focus(); };
  const updateExtra = async (button, action, done) => {
    const message = node.querySelector("[data-slot-message]");
    button.disabled = true;
    message.textContent = "更新中…";
    try {
      await action();
      message.textContent = done;
    } catch (error) {
      console.error("extra slot update failed", error);
      message.textContent = "更新失敗，請稍後再試。";
    } finally { button.disabled = false; }
  };
  node.querySelector("[data-extra-add]").onclick = (event) => {
    const time = parseTypedTime(extraInput.value), problem = extraTimeProblem(time);
    if (problem) { node.querySelector("[data-slot-message]").textContent = problem; extraInput.focus(); return; }
    updateExtra(event.currentTarget, async () => { await addExtraTime(time); extraInput.value = ""; }, `已新增 ${slotDate} ${time} 特殊時段。`);
  };
  extraInput.onkeydown = (event) => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); node.querySelector("[data-extra-add]").click(); } };
  node.querySelector("[data-slot-grid]").addEventListener("click", (event) => {
    const button = event.target.closest("[data-slot-extra-remove]");
    if (!button) return;
    const time = button.dataset.slotExtraRemove;
    updateExtra(button, () => removeExtraTime(time), `已移除 ${slotDate} ${time} 特殊時段。`);
  });
  bindOpenSlotsText(node);
  renderSlotGrid();
  subscribeSlotDate(slotDate);
}

function scheduleEnhance() {
  if (enhanceQueued) return;
  enhanceQueued = true;
  requestAnimationFrame(() => {
    enhanceQueued = false;
    enhanceBookingRows();
    if (route() === "slots" && !workspace()?.querySelector("[data-admin-slot-view]")) renderSlotView();
  });
}

function startData(generation) {
  if (!db) return;
  privateListeners.push(onSnapshot(collection(db, "bookings"), snapshot => {
    if(generation!==authGeneration)return;
    bookings = annotateVisitTypes(snapshot.docs.map(snapshotDoc => ({ id:snapshotDoc.id, ...snapshotDoc.data() })));scheduleEnhance();if(route()==="slots")renderSlotGrid();
  }, error => console.error("admin functions bookings",error)));
  privateListeners.push(onSnapshot(doc(db,"settings","general"),snapshot=>{
    if(generation!==authGeneration)return;
    general=snapshot.exists()?snapshot.data():{};if(route()==="slots")renderSlotGrid();
  },error=>console.error("admin functions settings",error)));
}

function init() {
  scheduleEnhance();
  const observer = new MutationObserver(scheduleEnhance);
  observer.observe(document.querySelector("#app") || document.body, { childList: true, subtree: true });
  document.addEventListener("click", (event) => {
    const customerButton = event.target.closest?.("[data-customer-quick]");
    if (customerButton) {
      event.preventDefault();
      event.stopPropagation();
      openCustomerModal(customerButton.dataset.customerQuick);
    }
  }, true);
  addEventListener("hashchange", () => { scheduleEnhance(); if (route() === "slots") setTimeout(renderSlotView, 0); });
  addEventListener("popstate", () => { scheduleEnhance(); if (route() === "slots") setTimeout(renderSlotView, 0); });
  const timer = setInterval(() => {
    if (!getApps().length) return;
    clearInterval(timer);
    db = getFirestore(getApp());
    auth = getAuth(getApp());
    const ready = (user) => {
      const generation=++authGeneration;++slotGeneration;
      privateListeners.forEach(unsubscribe=>unsubscribe());privateListeners=[];
      if(unsubSlotLocks)unsubSlotLocks();if(unsubManual)unsubManual();unsubSlotLocks=null;unsubManual=null;
      bookings=[];general={};slotLocks=new Map();manualTimes=new Set();manualMeta={};extraTimes=new Set();dayLoaded=false;closeCustomerModal();
      if (!user || user.isAnonymous) return;
      startData(generation);
      if (route() === "slots") renderSlotView();
    };
    ready(auth.currentUser);
    onAuthStateChanged(auth, ready);
  }, 100);
  setTimeout(() => clearInterval(timer), 20000);
}

init();
