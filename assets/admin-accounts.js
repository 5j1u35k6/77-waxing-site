// 後台帳號密碼登入與「管理員」頁（arno 2026-12-31）。
// 77waxing 的 assets/admin-accounts.js 與 77select 的 admin-accounts.js 內容相同，改一邊要同步另一邊。
// 新增、重設密碼與移除都由 apps-script/AdminAccounts.gs 驗證管理員身分後處理；密碼只存在 Firebase Auth。
import { browserLocalPersistence, setPersistence, signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

const ENDPOINT = "https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec";
// Firebase 的密碼登入需要 Email 格式；.invalid 是不可能收信的保留網域，只當內部識別，不顯示。
const LOGIN_DOMAIN = "admin.77waxing.invalid";
const LOGIN_NAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const LOGIN_NAME_HINT = "3 到 30 個英文小寫字母、數字或 . _ -";
const PASSWORD_MIN = 8;

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cleanLoginName = (value) => String(value || "").trim().toLowerCase();

// ok：可以進後台；setup：原本用 LINE 的管理員還沒設定帳號；none：不是管理員；
// error：暫時連不上，不能當成沒有權限。
export async function adminAccess(db, user) {
  if (!user || user.isAnonymous) return "none";
  try {
    const snapshot = await getDoc(doc(db, "admins", user.uid));
    if (!snapshot.exists()) return "none";
    return snapshot.data().loginName ? "ok" : "setup";
  } catch (error) {
    // 規則只讓管理員讀名單，被拒絕就是不在名單內。
    if (error?.code === "permission-denied") return "none";
    console.error("admin access check failed", error);
    return "error";
  }
}

export const ACCESS_NOTICE = {
  none: "這個帳號沒有後台權限。已經設定過的管理員請直接用帳號密碼登入；新的管理員請由現有管理員在後台「管理員」頁新增。",
  error: "暫時無法確認後台權限，請檢查網路後重新整理。",
};

async function call(auth, action, payload = {}) {
  const idToken = await auth.currentUser.getIdToken();
  let result;
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, idToken, ...payload }),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(60000),
    });
    result = await response.json();
  } catch (error) {
    console.error(action, error);
    throw new Error("連線中斷，不確定有沒有完成。請重新整理確認後再試。");
  }
  if (!result?.ok) throw new Error(result?.message || "目前無法處理，請稍後再試。");
  return result;
}

async function signIn(auth, loginName, password) {
  await setPersistence(auth, browserLocalPersistence).catch(() => {});
  return signInWithEmailAndPassword(auth, `${loginName}@${LOGIN_DOMAIN}`, password);
}

function loginErrorText(error) {
  const code = String(error?.code || "");
  if (code === "auth/too-many-requests") return "輸入錯誤太多次，請過幾分鐘再試。";
  if (code === "auth/network-request-failed") return "連線中斷，請檢查網路後再試。";
  if (code === "auth/user-disabled") return "這個帳號已停用。";
  if (/^auth\/(invalid-credential|wrong-password|user-not-found|invalid-email)$/.test(code)) return "帳號或密碼不正確。";
  return "暫時無法登入，請稍後再試。";
}

const loginNameField = (label = "帳號", hint = "") => `<label>${label}<input name="loginName" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="30" required>${hint ? `<small>${hint}</small>` : ""}</label>`;
const newPasswordFields = `<label>密碼<input name="password" type="password" autocomplete="new-password" minlength="${PASSWORD_MIN}" maxlength="100" required><small>至少 ${PASSWORD_MIN} 個字元</small></label><label>再輸入一次密碼<input name="confirm" type="password" autocomplete="new-password" maxlength="100" required></label>`;

// 送出期間鎖住按鈕；handler 丟出的錯誤直接顯示在表單下方。
function bindForm(form, busyText, handler) {
  const message = form.querySelector("[data-account-message]");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.dataset.busy) return;
    form.dataset.busy = "1";
    const buttons = [...form.querySelectorAll("button")];
    buttons.forEach((button) => { button.disabled = true; });
    message.textContent = busyText;
    try {
      await handler(Object.fromEntries(new FormData(form)), message);
    } catch (error) {
      message.textContent = error.message;
    } finally {
      delete form.dataset.busy;
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
}

function checkedLoginName(value) {
  const loginName = cleanLoginName(value);
  if (!LOGIN_NAME.test(loginName)) throw new Error(`帳號請用 ${LOGIN_NAME_HINT}，開頭要是字母或數字。`);
  return loginName;
}
function checkedPassword(data) {
  if (data.password.length < PASSWORD_MIN) throw new Error(`密碼至少要 ${PASSWORD_MIN} 個字元。`);
  if (data.password !== data.confirm) throw new Error("兩次輸入的密碼不一樣。");
  return data.password;
}

// 登入表單。onLineSetup：現有管理員第一次設定帳號時，用 LINE 確認身分。
export function mountAdminLogin(container, { auth, notice = "", button = "", onLineSetup }) {
  container.innerHTML = `<form class="admin-account-form" data-account-login>${loginNameField()}<label>密碼<input name="password" type="password" autocomplete="current-password" maxlength="100" required></label><button class="${button}" type="submit">登入</button><p class="admin-account-message" role="status" data-account-message></p></form><p class="admin-account-first">還沒有帳號密碼的現有管理員，請<button type="button" data-account-line>用 LINE 確認身分並設定</button></p>`;
  const form = container.querySelector("form");
  const message = form.querySelector("[data-account-message]");
  message.textContent = notice;
  bindForm(form, "登入中…", async (data) => {
    try {
      await signIn(auth, cleanLoginName(data.loginName), data.password);
      // 後台各模組在開啟頁面時就開始讀資料，登入後要重新載入才會有權限。
      location.reload();
    } catch (error) {
      console.warn("admin login failed", error?.code);
      throw new Error(loginErrorText(error));
    }
  });
  container.querySelector("[data-account-line]").addEventListener("click", async (event) => {
    const line = event.currentTarget;
    line.disabled = true;
    message.textContent = "正在前往 LINE…";
    try {
      await onLineSetup();
    } catch (error) {
      console.error(error);
      message.textContent = "LINE 暫時無法使用，請稍後再試。";
      line.disabled = false;
    }
  });
}

// 現有管理員第一次設定。設定後改用新帳號登入並重新載入。
export function mountAdminSetup(container, { auth, button = "", onCancel }) {
  container.innerHTML = `<form class="admin-account-form" data-account-setup><p>請設定你的後台帳號密碼。之後 77waxing 和 77select 後台都用這一組登入。</p>${loginNameField("帳號", LOGIN_NAME_HINT)}${newPasswordFields}<button class="${button}" type="submit">設定並登入</button><p class="admin-account-message" role="status" data-account-message></p></form><p class="admin-account-first"><button type="button" data-account-cancel>先不設定，登出</button></p>`;
  bindForm(container.querySelector("form"), "設定中…", async (data, message) => {
    const loginName = checkedLoginName(data.loginName);
    const password = checkedPassword(data);
    await call(auth, "admin_account_setup", { loginName, password });
    message.textContent = "已設定，正在登入…";
    await signIn(auth, loginName, password).catch(() => {});
    location.reload();
  });
  container.querySelector("[data-account-cancel]").addEventListener("click", onCancel);
}

// 「管理員」頁：列出、新增、重設密碼、移除。
export function mountAdminAccounts(container, { auth, button = "", smallButton = "" }) {
  container.innerHTML = `<div class="admin-accounts"><section><h4>目前的管理員</h4><div data-account-list><p class="admin-account-message">正在讀取…</p></div><p class="admin-account-message" role="status" data-account-list-message></p></section><section><h4>新增管理員</h4><p>新增後，把帳號密碼交給對方就能登入，77waxing 和 77select 後台都可以使用。</p><form class="admin-account-form" data-account-create autocomplete="off"><label>姓名<input name="name" maxlength="30" autocomplete="off" required></label>${loginNameField("帳號", LOGIN_NAME_HINT).replace('autocomplete="username"', 'autocomplete="off"')}${newPasswordFields}<button class="${button}" type="submit">新增管理員</button><p class="admin-account-message" role="status" data-account-message></p></form></section></div>`;
  const list = container.querySelector("[data-account-list]");
  const listMessage = container.querySelector("[data-account-list-message]");
  let admins = [];

  function render() {
    // 名單更新時保留正在填寫的密碼表單。
    const open = list.querySelector("form");
    const openUid = open?.closest("[data-account-row]").dataset.accountRow;
    list.innerHTML = admins.map((admin) => `<article data-account-row="${esc(admin.uid)}"><div><b>${esc(admin.name)}${admin.me ? "（你）" : ""}</b><small>${admin.loginName ? `帳號：${esc(admin.loginName)}` : "還沒設定帳號密碼"}${admin.lineNotify ? "・會收到 LINE 店家通知" : ""}</small></div><div><button class="${smallButton}" type="button" data-account-edit>${admin.loginName ? (admin.me ? "改密碼" : "重設密碼") : "設定帳號密碼"}</button>${admin.me ? "" : `<button class="${smallButton}" type="button" data-account-remove>移除</button>`}</div></article>`).join("");
    if (open) [...list.children].find((row) => row.dataset.accountRow === openUid)?.append(open);
  }
  async function load() {
    try {
      const result = await call(auth, "admin_account_list");
      if (!container.isConnected) return;
      admins = result.admins;
      render();
    } catch (error) {
      if (!admins.length) list.replaceChildren();
      listMessage.textContent = `讀取名單失敗：${error.message}`;
    }
  }
  function openPasswordForm(row, admin) {
    if (row.querySelector("form")) { row.querySelector("form").remove(); return; }
    list.querySelectorAll("form").forEach((other) => other.remove());
    const form = document.createElement("form");
    form.className = "admin-account-form";
    form.innerHTML = `${admin.loginName ? "" : loginNameField("帳號", LOGIN_NAME_HINT).replace('autocomplete="username"', 'autocomplete="off"')}${newPasswordFields}<button class="${button}" type="submit">儲存</button><p class="admin-account-message" role="status" data-account-message></p>`;
    row.append(form);
    form.querySelector("input").focus();
    bindForm(form, "儲存中…", async (data, message) => {
      const loginName = admin.loginName || checkedLoginName(data.loginName);
      const password = checkedPassword(data);
      await call(auth, "admin_account_password", { uid: admin.uid, password, ...(admin.loginName ? {} : { loginName }) });
      if (admin.me) {
        // 改了自己的密碼，舊的登入已失效，用新密碼接著登入。
        message.textContent = "已更新，正在重新登入…";
        await signIn(auth, loginName, password).catch(() => {});
        location.reload();
        return;
      }
      listMessage.textContent = `已更新 ${admin.name} 的密碼，請把帳號 ${loginName} 和新密碼交給對方。`;
      form.remove();
      await load();
    });
  }
  list.addEventListener("click", async (event) => {
    const row = event.target.closest("[data-account-row]");
    const admin = admins.find((item) => item.uid === row?.dataset.accountRow);
    if (!admin) return;
    if (event.target.closest("[data-account-edit]")) { openPasswordForm(row, admin); return; }
    const remove = event.target.closest("[data-account-remove]");
    if (!remove || !confirm(`確定移除「${admin.name}」？對方會立刻失去兩個後台的權限${admin.lineNotify ? "，也不再收到 LINE 店家通知" : ""}。`)) return;
    remove.disabled = true;
    listMessage.textContent = "移除中…";
    try {
      await call(auth, "admin_account_remove", { uid: admin.uid });
      admins = admins.filter((item) => item.uid !== admin.uid);
      render();
      listMessage.textContent = `已移除 ${admin.name}。`;
    } catch (error) {
      remove.disabled = false;
      listMessage.textContent = error.message;
    }
  });
  const create = container.querySelector("[data-account-create]");
  bindForm(create, "新增中…", async (data, message) => {
    const name = data.name.trim();
    if (!name) throw new Error("請填寫管理員姓名。");
    const loginName = checkedLoginName(data.loginName);
    await call(auth, "admin_account_create", { name, loginName, password: checkedPassword(data) });
    create.reset();
    message.textContent = `已新增 ${name}，帳號是 ${loginName}。`;
    await load();
  });
  load();
}
