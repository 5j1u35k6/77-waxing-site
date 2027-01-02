// 預約頁：登入後先確認有沒有加官方帳號好友；沒加就先請顧客加入，加了才能繼續預約（arno 2027-01-02）。
// 沒加好友的人收不到任何預約通知。查不到狀態（網路、LINE 或後端沒回應）時不擋，避免全部的人都不能預約。
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { getPublicFirebase } from "./public-firebase.js?v=20261026-audit1";

const ENDPOINT = "https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec";
const LINE_URL = "https://line.me/R/ti/p/@517qsogs";
const RECHECK_MS = 2000;
const { auth } = getPublicFirebase();
let state = "";
let checking = null;
let checkedAt = 0;

const box = (className, html) => {
  const element = document.createElement("div");
  element.className = className;
  element.dataset.lineFriend = "1";
  element.setAttribute("role", "status");
  element.innerHTML = html;
  return element;
};
const addButton = `<a class="btn line-friend-add" href="${LINE_URL}" target="_blank" rel="noopener">加入 LINE 好友</a>`;

// 預約表單只是藏起來，已經選好的項目和填好的資料都會留著。
function render() {
  const root = document.querySelector("#booking");
  if (!root) return;
  const success = root.querySelector(".success.on");
  const blocked = state === "not_friend" && !success;
  const gate = document.querySelector(".line-friend-gate");
  root.hidden = blocked;
  if (!blocked) gate?.remove();
  else if (!gate) {
    const element = box("line-friend-gate", `<h2>預約前，先加入 LINE 好友</h2><p>預約確認、定金和提醒都用 LINE 官方帳號傳給你，沒加好友會收不到。加入後回到這裡，就可以繼續預約。</p><div class="line-friend-acts">${addButton}<button class="btn" type="button" data-line-friend-again>我已加入，繼續預約</button></div><p class="line-friend-hint" data-line-friend-hint hidden></p>`);
    element.querySelector("[data-line-friend-again]").onclick = recheck;
    root.before(element);
    element.scrollIntoView({ block: "center" });
  }
  // 送出的同時才查到沒加好友：預約已經成立，改成在完成畫面提醒。
  const notice = root.querySelector(".booking-line-friend");
  if (state !== "not_friend" || !success) notice?.remove();
  else if (!notice) success.querySelector(".btns")?.before(box("notice booking-line-friend", `<b>最後一步：加官方帳號好友</b><p>你還沒加好友，現在收不到預約確認和定金通知。加入後，我們會把這筆預約的通知傳給你。</p>${addButton}`));
}

async function recheck(event) {
  const button = event.currentTarget;
  const hint = document.querySelector("[data-line-friend-hint]");
  button.disabled = true;
  button.textContent = "確認中…";
  hint.hidden = true;
  checkedAt = 0;
  const known = await check();
  button.disabled = false;
  button.textContent = "我已加入，繼續預約";
  hint.textContent = known ? "還沒有看到你的好友狀態。請確認已按下「加入」，如果之前封鎖過，也請解除封鎖。還是不行的話，直接在 LINE 留言給我們，我們幫你預約。" : "目前無法確認，請稍後再按一次。";
  hint.hidden = false;
}

// 同時只查一次；回傳 true 代表這次有查到結果。
function check() {
  checking ||= runCheck().finally(() => { checking = null; });
  return checking;
}

async function runCheck() {
  const user = auth.currentUser;
  if (state === "ready" || !user || user.isAnonymous || Date.now() - checkedAt < RECHECK_MS) return false;
  checkedAt = Date.now();
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "line_friend_check", idToken: await user.getIdToken() }),
      cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (auth.currentUser?.uid !== user.uid) return false;
    // 暫時查不到時保留上一次的結果。
    if (!result?.ok || result.service !== "line-friend-v1" || result.state === "unknown") return false;
    state = result.state;
    return true;
  } catch (error) {
    console.warn("LINE friend check unavailable", error);
    return false;
  } finally {
    render();
    // 查詢途中換了帳號，改查新的帳號。
    if (auth.currentUser?.uid !== user.uid) setTimeout(check, 0);
  }
}

let uid;
onAuthStateChanged(auth, (user) => {
  const next = user && !user.isAnonymous ? user.uid : "";
  if (next !== uid) { uid = next; state = ""; checkedAt = 0; render(); }
  check();
});
// 去 LINE 加好友再切回來時重新確認，加好了就直接繼續。
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
window.addEventListener("focus", check);
// 預約表單載入、重畫或送出完成時更新。
new MutationObserver(() => { if (state === "not_friend") render(); }).observe(document.querySelector("#booking") || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
