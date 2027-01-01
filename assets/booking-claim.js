// /claim/?t=…：店家手動新增預約後傳給顧客的專屬連結（後端 apps-script/BookingClaim.gs）。
// 登入前不顯示任何預約內容；登入後先看日期、時間、項目與遮住的姓名，確認是自己的才綁定。
import { getPublicFirebase } from "./public-firebase.js?v=20261026-audit1";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";

const ENDPOINT = "https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec";
const LINE_URL = "https://line.me/R/ti/p/@517qsogs";
const token = new URLSearchParams(location.search).get("t") || "";
const { auth } = getPublicFirebase();
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let generation = 0;
let memberFailed = false;

function show(title, lead, body = "") {
  $("title").textContent = title;
  $("lead").textContent = lead;
  $("claim").innerHTML = body;
  return (selector) => $("claim").querySelector(selector);
}
const contact = `<div class="acts"><a class="btn" href="${LINE_URL}">LINE 聯絡</a></div>`;

function card(booking) {
  const [year, month, day] = String(booking.date).split("-").map(Number);
  const weekday = "日一二三四五六"[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] || "";
  return `<div class="card bk"><span>${esc(booking.name)}</span><b>${month} 月 ${day} 日（${weekday}）${esc(booking.time)}</b><span>${esc(booking.service)}</span></div>`;
}

async function call(action) {
  const idToken = await auth.currentUser.getIdToken();
  const response = await fetch(ENDPOINT, {
    method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, idToken, token }),
    cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(45000),
  });
  const result = await response.json();
  // 舊版後端不認得這個動作時不會有 service，當成暫時無法使用。
  if (!result?.ok || result.service !== "booking-claim-v1") throw new Error(result?.service === "booking-claim-v1" ? result.code : "claim_failed");
  return result;
}

function showError(error) {
  const code = String(error?.message || "");
  if (code === "claim_used") return show("這個連結已經使用過", "這筆預約已經綁定到另一個 LINE 帳號。如果不是你本人綁定的，請告訴我們。", contact);
  if (code === "claim_invalid") return show("這個連結不能使用", "連結可能不完整、已經換新，或預約已取消。請向 77waxing 要一條新的連結。", contact);
  if (code === "login_required") return showLogin();
  console.error("booking claim failed", error);
  const find = show("目前無法開啟", "請確認網路後再試一次。", '<div class="acts"><button class="btn" type="button" data-again>再試一次</button></div>');
  // 登入模組沒載入成功時，只有重新整理才會再載入一次。
  find("[data-again]").onclick = () => (memberFailed ? location.reload() : start());
}

function showLogin() {
  if (memberFailed) return showError(new Error("member_unavailable"));
  const find = show("77 幫你留好預約了", "用 LINE 登入，確認預約內容。之後的提醒也會用 LINE 傳給你。", '<div class="acts"><button class="btn" type="button" data-login>用 LINE 登入</button></div>');
  const button = find("[data-login]");
  button.disabled = !window.__77_MEMBER__;
  button.onclick = () => window.__77_MEMBER__?.openLogin({ reason: "member", targetUrl: location.href });
}

// 預約裡的資料只帶入會員還沒填的欄位，不會蓋掉顧客自己填過的。
function fillProfile({ phone, gender, birthday }, uid) {
  const member = window.__77_MEMBER__, profile = member?.profile;
  if (!profile || profile.uid !== uid || profile.unavailable) return;
  const patch = Object.fromEntries(Object.entries({ phone, gender, birthday }).filter(([key, value]) => value && !profile[key]));
  if (Object.keys(patch).length) member.saveProfile(patch);
}

function showClaimed(booking) {
  const find = show("預約已綁定", "之後的提醒會用 LINE 傳給你，記得加官方帳號好友。", `${card(booking)}<div class="acts"><button class="btn" type="button" data-center>看我的紀錄</button><a class="btn ghost" href="/services/">預約須知與交通</a><a class="btn ghost" href="${LINE_URL}">加官方帳號好友</a></div>`);
  find("[data-center]").onclick = () => window.__77_MEMBER__?.openMemberCenter();
}

async function start() {
  const current = ++generation, user = auth.currentUser;
  if (!/^[0-9a-f]{32}$/.test(token)) return showError(new Error("claim_invalid"));
  if (!user || user.isAnonymous) return showLogin();
  show("確認你的預約", "正在讀取預約內容…");
  try {
    const { claimed, booking } = await call("booking_claim_preview");
    if (current !== generation) return;
    if (claimed) return showClaimed(booking);
    const find = show("這是你的預約嗎？", "確認後會綁定到你的 LINE 帳號，只能綁定一次。", `${card(booking)}<div class="acts"><button class="btn" type="button" data-claim>是我的預約，綁定</button><a class="btn ghost" href="${LINE_URL}">不是我的，聯絡 77</a></div>`);
    find("[data-claim]").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "綁定中…";
      try {
        const result = await call("booking_claim");
        if (current !== generation) return;
        showClaimed(result.booking);
        fillProfile(result.booking, user.uid);
      } catch (error) { if (current === generation) showError(error); }
    };
  } catch (error) { if (current === generation) showError(error); }
}

let uid;
const memberLayer = setInterval(() => {
  if (!window.__77_MEMBER__) return;
  clearInterval(memberLayer);
  const button = document.querySelector("[data-login]");
  if (button) button.disabled = false;
}, 100);
window.addEventListener("77waxing:member-unavailable", () => { memberFailed = true; if (!auth.currentUser || auth.currentUser.isAnonymous) showError(new Error("member_unavailable")); });
// LINE 登入收尾會重新載入頁面，載入後再讀預約。
onAuthStateChanged(auth, (user) => {
  const next = user && !user.isAnonymous ? user.uid : "";
  if (next === uid) return;
  uid = next;
  if (window.__77_LINE_LOGIN_PENDING__) return show("確認你的預約", "LINE 登入完成，正在讀取預約…");
  start();
});
