import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import {
  browserLocalPersistence,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signOut,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import {
  collection,
  doc,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { firebaseConfig, firebaseConfigured } from "./firebase-config.js?v=20261026-audit1";
import { readBookingLocks } from "./admin-booking-locks.js?v=20261026-audit1";
import { consumeAdminLineCallback, startAdminLineLogin } from "./admin-line-login.js?v=20261209-line";
import { ACCESS_NOTICE, adminAccess, mountAdminLogin, mountAdminSetup } from "./admin-accounts.js?v=20261231-account";
import { bookingExtrasMarkup } from "./booking-extras.js?v=20270102-report";
import { DEPOSIT_AMOUNT, depositDueAtMs, validDepositAmount } from "./deposit-rules.js?v=20261209-3";
import { annotateVisitTypes, visitTypeLabel } from "./customer-visit.js?v=20261209-visit";

const B = "";

let app = null;
let auth = null;
let db = null;
let adminUnsubscribe = null;
let authPersistenceReady = Promise.resolve();
let adminGeneration = 0;

// 預約管理：一頁 10 筆，預設只看今天以後的預約。
const BOOKINGS_PER_PAGE = 10;
const BOOKING_FILTERS = [["upcoming", "今天以後"], ["pending", "待處理"], ["past", "過去"]];
let bookingFilter = "upcoming";
let bookingPage = 1;
let bookingRows = [];

if (firebaseConfigured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => {});
}
const statusText = (status) => ({
  pending_confirmation: "待確認",
  pending_payment: "待付款",
  confirmed: "已確認",
  cancelled: "已取消",
  completed: "已完成",
  no_show: "未到店",
}[status] || status);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));

function replacePreviewBanner(root, text, kind = "info") {
  const parent = root.parentElement;
  const old = parent?.querySelector(":scope > .preview");
  if (old) old.remove();
  const existing = parent?.querySelector(":scope > .firebase-state");
  if (existing) existing.remove();
  const banner = document.createElement("div");
  banner.className = `firebase-state ${kind}`;
  banner.textContent = text;
  parent?.insertBefore(banner, root);
  return banner;
}

function adminLoginMarkup() {
  return `<div class="admin-login-card"><span class="tag">ADMIN LOGIN</span><h2>77 管理後台</h2><div data-admin-login></div></div>`;
}

function adminShellMarkup() {
  return `<aside class="sidebar"><h2><b>77</b>waxing</h2><button class="admin-menu-toggle" type="button" data-admin-menu-toggle aria-expanded="false" aria-label="展開選單">選單</button><a class="on" href="#dashboard">總覽</a><a href="#bookings">預約管理</a><a href="#calendar">預約行事曆</a><a href="#customers">顧客資料</a><a href="#audience">客群分析</a><a href="#services">服務功能</a><a href="#slots">時段功能</a><a href="#pricing">價格功能</a><a href="#settings">網站設定</a><a href="#admins">管理員</a><a class="admin-site-link" href="/" data-admin-site-link>回到網站</a><button class="btn admin-logout" type="button" data-admin-logout>登出</button></aside><main class="dash"><div class="admin-topline"><div><span class="tag">ADMIN</span><h2>77 管理後台</h2></div><span class="firebase-live">● 即時同步</span></div><div class="metrics" data-metrics></div><div class="panel"><div class="booking-panel-head"><h3>預約與時段狀態</h3><button type="button" class="btn dark" data-manual-booking>新增預約</button></div><div class="booking-filters" data-booking-filters></div><div class="admin-table-scroll"><table><thead><tr><th>日期</th><th>時間</th><th>顧客</th><th>手機</th><th>服務</th><th>客別</th><th>狀態</th><th>操作</th></tr></thead><tbody data-admin-rows></tbody></table></div><nav class="booking-pager" data-booking-pager aria-label="預約分頁"></nav></div></main>`;
}

async function applyBookingAction(bookingId, action) {
  const bookingRef = doc(db, "bookings", bookingId);
  await runTransaction(db, async (transaction) => {
    const bookingSnapshot = await transaction.get(bookingRef);
    if (!bookingSnapshot.exists()) throw new Error("BOOKING_NOT_FOUND");
    const booking = bookingSnapshot.data();
    const allowedStatuses = {
      deposit: ["pending_confirmation"], nodeposit: ["pending_confirmation"],
      paid: ["pending_payment"], complete: ["confirmed"], no_show: ["confirmed"],
      cancel: ["pending_confirmation", "pending_payment", "confirmed"],
    };
    if (!allowedStatuses[action]?.includes(booking.status)) throw new Error("BOOKING_STATUS_CHANGED");
    const updates = { updatedAt: serverTimestamp() };
    let releaseLocks = false;
    let confirmLocks = false;

    if (action === "deposit") {
      updates.status = "pending_payment";
      updates.depositRequired = true;
      // 依定金規則算付款期限，逾時由 Apps Script 自動取消。
      const requestedAtMs = Date.now();
      // 金額優先用這筆預約在「編輯」裡填的，其次是網站設定的預設定金，最後是 1000。
      const settingsSnapshot = await transaction.get(doc(db, "settings", "general"));
      const defaultAmount = settingsSnapshot.exists() && validDepositAmount(settingsSnapshot.data().depositAmount) ? Number(settingsSnapshot.data().depositAmount) : DEPOSIT_AMOUNT;
      updates.depositAmount = validDepositAmount(booking.depositAmount) ? Number(booking.depositAmount) : defaultAmount;
      updates.depositRequestedAtMs = requestedAtMs;
      updates.depositDueAtMs = depositDueAtMs({ requestedAtMs, createdAtMs: booking.createdAt?.toMillis?.(), preferredDate: booking.preferredDate, preferredTime: booking.preferredTime });
      confirmLocks = true;
    } else if (action === "nodeposit") {
      updates.status = "confirmed";
      updates.depositRequired = false;
      confirmLocks = true;
    } else if (action === "paid") {
      updates.status = "confirmed";
      updates.paymentStatus = "paid";
      confirmLocks = true;
    } else if (action === "cancel") {
      updates.status = "cancelled";
      releaseLocks = true;
    } else if (action === "complete") {
      updates.status = "completed";
      releaseLocks = true;
    } else if (action === "no_show") {
      updates.status = "no_show";
      releaseLocks = true;
    } else {
      throw new Error("UNKNOWN_ACTION");
    }

    const locks = await readBookingLocks(transaction, db, bookingId, booking, { requireOwned: confirmLocks });
    transaction.update(bookingRef, updates);
    if (confirmLocks) {
      locks.forEach(lock => transaction.update(lock.ref, { state: "confirmed", updatedAt: serverTimestamp() }));
    }
    if (releaseLocks) {
      locks.filter(lock => lock.owned).forEach(lock => transaction.delete(lock.ref));
    }
  });
}

// 店家手動新增的預約：點標籤取得專屬連結，或檢視綁定的會員（admin-manual-booking.js）。
function claimMarkup(row) {
  if (row.source !== "manual" || (!row.ownerUid && row.status === "cancelled")) return "";
  return `<div class="booking-extras"><button type="button" class="booking-extra-chip claim" data-claim-link="${escapeHtml(row.id)}">${row.ownerUid ? "已綁定 LINE" : "未綁定 LINE・取得連結"}</button></div>`;
}

const taipeiToday = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

function filterBookings(rows, filter, today = taipeiToday()) {
  if (filter === "pending") return rows.filter((row) => ["pending_confirmation", "pending_payment"].includes(row.status));
  // 沒有日期的預約放在「今天以後」，才不會被漏看。
  const isPast = (row) => Boolean(row.preferredDate) && row.preferredDate < today;
  return filter === "past" ? rows.filter(isPast).reverse() : rows.filter((row) => !isPast(row));
}

// 頁數多時只列第一頁、最後一頁和目前頁附近，中間用「…」。
function pageNumbers(page, pages) {
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return shown.flatMap((n, index) => (index && n - shown[index - 1] > 1 ? [0, n] : [n]));
}

function renderBookingControls(root, total, pages) {
  const rerender = () => renderAdminRows(root, bookingRows);
  const filters = root.querySelector("[data-booking-filters]");
  if (filters) {
    filters.innerHTML = BOOKING_FILTERS.map(([key, label]) => `<button type="button" data-booking-filter="${key}" aria-pressed="${key === bookingFilter}">${label}<small>${filterBookings(bookingRows, key).length}</small></button>`).join("");
    filters.querySelectorAll("[data-booking-filter]").forEach((button) => {
      button.onclick = () => { bookingFilter = button.dataset.bookingFilter; bookingPage = 1; rerender(); };
    });
  }
  const pager = root.querySelector("[data-booking-pager]");
  if (!pager) return;
  pager.hidden = pages < 2;
  const first = (bookingPage - 1) * BOOKINGS_PER_PAGE + 1;
  pager.innerHTML = pages < 2 ? "" : `<span>第 ${first}–${Math.min(total, first + BOOKINGS_PER_PAGE - 1)} 筆，共 ${total} 筆</span><div><button type="button" data-booking-page="${bookingPage - 1}" aria-label="上一頁"${bookingPage === 1 ? " disabled" : ""}>‹</button>${pageNumbers(bookingPage, pages).map((n) => (n ? `<button type="button" data-booking-page="${n}"${n === bookingPage ? ' aria-current="page"' : ""}>${n}</button>` : "<i>…</i>")).join("")}<button type="button" data-booking-page="${bookingPage + 1}" aria-label="下一頁"${bookingPage === pages ? " disabled" : ""}>›</button></div>`;
  pager.querySelectorAll("[data-booking-page]").forEach((button) => {
    button.onclick = () => { bookingPage = Number(button.dataset.bookingPage); rerender(); root.querySelector("[data-booking-filters]")?.scrollIntoView({ block: "nearest" }); };
  });
}

function renderAdminRows(root, rows) {
  bookingRows = rows;
  const active = rows.filter((row) => !["cancelled", "completed", "no_show"].includes(row.status));
  const counts = {
    pending: active.filter((row) => row.status === "pending_confirmation").length,
    payment: active.filter((row) => row.status === "pending_payment").length,
    confirmed: active.filter((row) => row.status === "confirmed").length,
    newCustomers: active.filter((row) => row.isFirstVisit).length,
  };
  root.querySelector("[data-metrics]").innerHTML = `<div class="metric">待確認<b>${counts.pending}</b></div><div class="metric">待付款<b>${counts.payment}</b></div><div class="metric">已確認<b>${counts.confirmed}</b></div><div class="metric">新客<b>${counts.newCustomers}</b></div>`;
  const visible = filterBookings(rows, bookingFilter);
  const pages = Math.max(1, Math.ceil(visible.length / BOOKINGS_PER_PAGE));
  bookingPage = Math.min(Math.max(1, bookingPage), pages);
  renderBookingControls(root, visible.length, pages);
  root.querySelector("[data-admin-rows]").innerHTML = visible.slice((bookingPage - 1) * BOOKINGS_PER_PAGE, bookingPage * BOOKINGS_PER_PAGE).map((row) => {
    const id = escapeHtml(row.id);
    let actions = "—";
    if (row.status === "pending_confirmation") {
      actions = `<button type="button" data-admin-action="deposit" data-id="${id}"${row.visitType === "returning" ? ' title="確認並通知顧客付定金"' : ' class="admin-suggested" title="確認並通知顧客付定金（新客或查無到店紀錄，建議收定金）"'}>收定金</button>${row.visitType === "new" ? "" : `<button type="button" data-admin-action="nodeposit" data-id="${id}" title="直接確認，不收定金">免定金</button>`}<button type="button" data-admin-action="cancel" data-id="${id}">取消</button>`;
    } else if (row.status === "pending_payment") {
      actions = `<button type="button" data-admin-action="paid" data-id="${id}" title="標記已付款">已付款</button><button type="button" data-admin-action="cancel" data-id="${id}">取消</button>`;
    } else if (row.status === "confirmed") {
      actions = `<button type="button" data-admin-action="complete" data-id="${id}">完成</button><button type="button" data-admin-action="no_show" data-id="${id}">未到店</button><button type="button" data-admin-action="cancel" data-id="${id}">取消</button>`;
    }
    return `<tr data-booking-id="${id}"><td>${escapeHtml(row.preferredDate || "—")}</td><td>${escapeHtml(row.preferredTime || "—")}</td><td>${escapeHtml(row.customerName || "未命名")}</td><td>${escapeHtml(row.customerPhone || "—")}</td><td>${escapeHtml(String(row.serviceName || "—").replace(/\u64a5筋/g, '鬆筋'))}${bookingExtrasMarkup(row)}${claimMarkup(row)}</td><td>${escapeHtml(visitTypeLabel(row))}</td><td><span class="status-${escapeHtml(row.status)}">${escapeHtml(statusText(row.status))}</span></td><td class="adminacts">${actions}</td></tr>`;
  }).join("") || `<tr><td colspan="8" class="muted">${rows.length ? "這個分類目前沒有預約。" : "目前沒有預約資料。"}</td></tr>`;

  root.querySelectorAll("[data-admin-action]").forEach((button) => {
    button.onclick = async () => {
      button.disabled = true;
      try {
        await applyBookingAction(button.dataset.id, button.dataset.adminAction);
      } catch (error) {
        console.error(error);
        alert("更新預約失敗，請稍後再試。");
      } finally {
        button.disabled = false;
      }
    };
  });
}

async function showAdminDashboard(root) {
  const generation=adminGeneration,uid=auth.currentUser?.uid;
  root.innerHTML = adminShellMarkup();
  root.querySelector("[data-admin-logout]").onclick = async () => {
    if (adminUnsubscribe) adminUnsubscribe();
    adminUnsubscribe = null;
    await signOut(auth);
    renderAdminLogin(root);
  };
  const bookingsQuery = query(collection(db, "bookings"), orderBy("preferredDate", "asc"));
  if (adminUnsubscribe) adminUnsubscribe();
  adminUnsubscribe = onSnapshot(bookingsQuery, (snapshot) => {
    if(generation!==adminGeneration||auth.currentUser?.uid!==uid)return;
    const rows = snapshot.docs.map((snapshotDoc) => ({ id: snapshotDoc.id, ...snapshotDoc.data() }));
    rows.sort((a, b) => `${a.preferredDate || ""} ${a.preferredTime || ""}`.localeCompare(`${b.preferredDate || ""} ${b.preferredTime || ""}`));
    renderAdminRows(root, annotateVisitTypes(rows));
  }, (error) => {
    console.error(error);
    if(generation!==adminGeneration||!root.querySelector("[data-admin-rows]"))return;
    root.querySelector("[data-admin-rows]").innerHTML = '<tr><td colspan="8" class="muted">無法讀取預約資料，請確認已使用管理員帳號登入。</td></tr>';
  });
}

function renderAdminLogin(root, notice = "") {
  root.innerHTML = adminLoginMarkup();
  mountAdminLogin(root.querySelector("[data-admin-login]"), { auth, notice, button: "btn dark", onLineSetup: startAdminLineLogin });
}

async function mountAdmin(root) {
  const identity=auth?.currentUser?.uid||'signed-out';
  if (root.dataset.firebaseMounted === identity) return;
  root.dataset.firebaseMounted = identity;
  const generation=++adminGeneration;
  if(adminUnsubscribe){adminUnsubscribe();adminUnsubscribe=null;}
  document.querySelectorAll('[data-customer-history-modal],[data-admin-customer-modal],[data-booking-editor-modal],[data-cancel-reason-modal]').forEach(element=>element.remove());
  document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
  root.innerHTML='<p class="muted" role="status">正在確認後台登入狀態…</p>';
  const oldPreview = root.querySelector(".preview");
  if (oldPreview) oldPreview.remove();
  if (!firebaseConfigured) {
    root.innerHTML = `<main class="dash admin-setup"><span class="tag">暫時無法使用</span><h2>後台暫時無法使用</h2><p>目前無法連線至管理後台，請稍後再試；若仍無法使用，請聯絡網站管理人員。</p></main>`;
    replacePreviewBanner(root, "後台連線暫時無法使用。", "warning");
    return;
  }

  await authPersistenceReady;
  await auth.authStateReady();
  const lineResult = await consumeAdminLineCallback(auth);
  if(lineResult){delete root.dataset.firebaseMounted;history.replaceState(null,"",`${location.pathname}#dashboard`);}
  if(generation!==adminGeneration)return;
  const currentUser = auth.currentUser;
  const access = currentUser && !currentUser.isAnonymous ? await adminAccess(db, currentUser) : "";
  if(generation!==adminGeneration||auth.currentUser?.uid!==currentUser?.uid)return;
  if (access === "ok") {
    root.dataset.firebaseMounted = currentUser.uid;
    await showAdminDashboard(root);
  } else if (access === "setup") {
    root.dataset.firebaseMounted = currentUser.uid;
    root.innerHTML = adminLoginMarkup();
    mountAdminSetup(root.querySelector("[data-admin-login]"), { auth, button: "btn dark", onCancel: () => signOut(auth) });
  } else if (access === "error") {
    // 只是連不上，不登出，重新整理就能繼續。
    renderAdminLogin(root, ACCESS_NOTICE.error);
  } else if (access) {
    // 先標記再登出，登出觸發的重畫才不會把說明蓋掉。
    root.dataset.firebaseMounted = "signed-out";
    await signOut(auth);
    renderAdminLogin(root, ACCESS_NOTICE[access]);
  } else {
    renderAdminLogin(root, lineResult?.error ? "LINE 確認未完成，請再試一次。" : "");
  }
}

function mountCurrentPage() {
  const admin = document.querySelector("#admin-preview");
  if (admin) mountAdmin(admin);
}

// 總覽「待處理」的「前往處理」直接帶到待處理清單。
document.addEventListener("click", (event) => {
  if (!event.target.closest?.("[data-overview-bookings]")) return;
  bookingFilter = "pending";
  bookingPage = 1;
  const admin = document.querySelector("#admin-preview");
  if (admin?.querySelector("[data-admin-rows]")) renderAdminRows(admin, bookingRows);
}, true);

const appRoot = document.querySelector("#app");
if (appRoot) {
  new MutationObserver(() => queueMicrotask(mountCurrentPage)).observe(appRoot, { childList: true, subtree: true });
}
window.addEventListener("popstate", () => setTimeout(mountCurrentPage, 0));
if (auth) onAuthStateChanged(auth, () => setTimeout(mountCurrentPage, 0));
mountCurrentPage();
