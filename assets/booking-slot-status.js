import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { doc, onSnapshot } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { getPublicFirebase } from "./public-firebase.js?v=20261026-audit1";

let db = null;
let started = false;
let queued = false;
const manualByDate = new Map();
const manualSubs = new Map();

function visibleDates() {
  return [...document.querySelectorAll("#booking [data-dayrail] .dayhead[data-visible-date]")].map((node) => node.dataset.visibleDate).filter(Boolean);
}
function syncSubscriptions() {
  if (!db) return;
  const dates = new Set(visibleDates());
  [...manualSubs.entries()].forEach(([date, unsubscribe]) => {
    if (dates.has(date)) return;
    unsubscribe();
    manualSubs.delete(date);
    manualByDate.delete(date);
  });
  dates.forEach((date) => {
    if (manualSubs.has(date)) return;
    const unsubscribe = onSnapshot(doc(db, "settings", `availability_${date}`), (snapshot) => {
      const value = snapshot.exists() ? snapshot.data() : {};
      manualByDate.set(date, new Set(Array.isArray(value.blockedTimes) ? value.blockedTimes.map(String) : []));
      schedule();
    }, (error) => console.error("booking manual availability", error));
    manualSubs.set(date, unsubscribe);
  });
}
// 關閉的時段只代表不能從那時開始（店家 2026-12-31），不看施作時間有沒有碰到。
const closedStart = (date, time) => Boolean(manualByDate.get(date)?.has(time));
function augment() {
  queued = false;
  const root = document.querySelector("#booking");
  const rail = root?.querySelector("[data-dayrail]");
  if (!rail) return;
  syncSubscriptions();
  rail.querySelectorAll(".daycol").forEach((column) => {
    const date = column.querySelector(".dayhead[data-visible-date]")?.dataset.visibleDate || "";
    const container = column.querySelector(".times");
    // 當天設定還沒讀到前，保留 booking-core 畫好的狀態，避免關閉的時段閃一下。
    if (!date || !container || !manualByDate.has(date)) return;
    const existing = new Map([...container.querySelectorAll("[data-slot-time]")].map((button) => [button.dataset.slotTime, button]));
    existing.forEach((button, time) => {
      const manual = closedStart(date, time);
      if (manual) {
        if (button.dataset.manualBlocked !== "1") {
          button.dataset.manualBlocked = "1";
          button.dataset.manualWasDisabled = button.disabled ? "1" : "0";
        }
        button.classList.add("blocked");
        button.classList.remove("pick");
        button.disabled = true;
      } else if (button.dataset.manualBlocked === "1") {
        button.classList.remove("blocked");
        button.disabled = button.dataset.manualWasDisabled === "1";
        delete button.dataset.manualBlocked;
        delete button.dataset.manualWasDisabled;
      }
    });
  });
}
function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(augment);
}
function hasValidPickedSlot() {
  return Boolean(document.querySelector("#booking:not(.booking-closed) [data-dayrail] .daycol:not([hidden]) .slot.pick:not([hidden]):not(.blocked):not(:disabled)"));
}
function returnToSlotStep() {
  const root = document.querySelector("#booking");
  const step4Prev = root?.querySelector('[data-step="4"] [data-prev]');
  const step3Prev = root?.querySelector('[data-step="3"] [data-prev]');
  if (step4Prev) step4Prev.click();
  setTimeout(() => { if (step3Prev) step3Prev.click(); }, 0);
}
function start() {
  if (started) return;
  started = true;
  const appRoot = document.querySelector("#app") || document.body;
  new MutationObserver(schedule).observe(appRoot, { childList: true, subtree: true });
  window.addEventListener("77waxing:catalog-ready", schedule);
  document.addEventListener("click", (event) => {
    const target = event.target.closest?.("#booking [data-booking-item],#booking [data-visible-date],#booking [data-anchor-date],#booking [data-slot-time]");
    if (target) setTimeout(schedule, 0);
    const step2Next = event.target.closest?.('#booking [data-step="2"] [data-next]');
    if (step2Next && !hasValidPickedSlot()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      alert("請重新選擇可預約時段。");
      return;
    }
    const submit = event.target.closest?.("#booking [data-submit]");
    if (submit && !hasValidPickedSlot()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      alert("剛才選擇的時段目前已無法預約，請重新選擇。");
      returnToSlotStep();
    }
  }, true);
  schedule();
}
function boot() {
  let firebase;
  try { firebase = getPublicFirebase(); } catch { return setTimeout(boot, 100); }
  db = firebase.db;
  const auth = firebase.auth;
  const ready = (user) => { if (user) start(); };
  ready(auth.currentUser);
  onAuthStateChanged(auth, ready);
}
boot();
