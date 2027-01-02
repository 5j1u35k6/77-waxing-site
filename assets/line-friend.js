// 預約頁：還沒加官方帳號好友的顧客收不到任何預約通知，送出前後都提醒加入（arno 2027-01-02）。
// 只提醒、不擋預約。查不到狀態（沒登入、網路或後端沒回應）時不顯示，不誤導已經加好友的人。
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { getPublicFirebase } from "./public-firebase.js?v=20261026-audit1";

const ENDPOINT = "https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec";
const LINE_URL = "https://line.me/R/ti/p/@517qsogs";
const RECHECK_MS = 2000;
const { auth } = getPublicFirebase();
let state = "";
let checking = false;
let checkedAt = 0;

function render() {
  const root = document.querySelector("#booking");
  if (!root) return;
  [['.step[data-step="4"]', ".actions", "你還沒加官方帳號好友", "沒有加好友，就收不到預約確認、定金和提醒通知。請先加入，再回來送出預約。"],
    [".success", ".btns", "最後一步：加官方帳號好友", "你還沒加好友，現在收不到預約確認和定金通知。加入後，我們會把這筆預約的通知傳給你。"]].forEach(([section, before, title, text]) => {
    const anchor = root.querySelector(`${section} > ${before}`);
    if (!anchor) return;
    let box = anchor.parentElement.querySelector("[data-line-friend]");
    if (state !== "not_friend") return box?.remove();
    if (box) return;
    box = document.createElement("div");
    box.className = "notice booking-line-friend";
    box.dataset.lineFriend = "1";
    box.setAttribute("role", "status");
    box.innerHTML = `<b>${title}</b><p>${text}</p><a class="btn" href="${LINE_URL}" target="_blank" rel="noopener">加入 LINE 好友</a>`;
    anchor.before(box);
  });
}

async function check() {
  const user = auth.currentUser;
  if (checking || state === "ready" || !user || user.isAnonymous || Date.now() - checkedAt < RECHECK_MS) return;
  checking = true;
  checkedAt = Date.now();
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "line_friend_check", idToken: await user.getIdToken() }),
      cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (auth.currentUser?.uid !== user.uid) return;
    // 暫時查不到時保留上一次的結果。
    if (result?.ok && result.service === "line-friend-v1" && result.state !== "unknown") state = result.state;
  } catch (error) {
    console.warn("LINE friend check unavailable", error);
  } finally {
    checking = false;
    render();
    // 查詢途中換了帳號，改查新的帳號。
    if (auth.currentUser?.uid !== user.uid) check();
  }
}

let uid;
onAuthStateChanged(auth, (user) => {
  const next = user && !user.isAnonymous ? user.uid : "";
  if (next !== uid) { uid = next; state = ""; checkedAt = 0; render(); }
  check();
});
// 去 LINE 加好友再切回來時重新確認，加好了提醒就消失。
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
window.addEventListener("focus", check);
// 預約表單載入完成或重畫後補上提醒。
new MutationObserver(() => { if (state === "not_friend") render(); }).observe(document.querySelector("#booking") || document.body, { childList: true, subtree: true });
