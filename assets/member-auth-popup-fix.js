import {
  browserLocalPersistence,
  setPersistence,
  signInWithCustomToken,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import {
  doc,
  serverTimestamp,
  setDoc,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { getPublicFirebase } from "./public-firebase.js?v=20261026-audit1";

const { auth, db } = getPublicFirebase();
const PENDING_TARGET_KEY = "77waxing_member_pending_target";
const PENDING_TARGET_LOCAL_KEY = "77waxing_member_pending_target_persist";
const PENDING_TARGET_COOKIE = "77waxing_member_pending_target_cookie";
const LINE_STATE_KEY = "77waxing_line_oauth_state";
const LINE_STATE_LOCAL_KEY = "77waxing_line_oauth_state_persist";
const LINE_STATE_COOKIE = "77waxing_line_oauth_state_cookie";
const LINE_DEBUG_KEY = "77waxing_line_auth_debug";
const LINK_RETURN_KEY = "77waxing_account_link_return";
const LINE_AUTH_PROXY_URL = "https://77waxing-line-auth-proxy.max19450.workers.dev/";
const LINE_CHANNEL_ID = "2011606795";
const LINE_CALLBACK_URL = `${location.origin}/line-auth/`;
const LINE_AUTHORIZE_URL = "https://access.line.me/oauth2/v2.1/authorize";
const OAUTH_STORAGE_TTL_MS = 15 * 60 * 1000;
const VERSION = "20261231-fullname";

function statusElement() {
  return document.querySelector("#member-auth-wrap [data-member-auth-status]");
}

function setStatus(message = "", state = "") {
  const el = statusElement();
  if (!el) return;
  if (el.textContent !== message) el.textContent = message;
  if (el.dataset.state !== state) el.dataset.state = state;
}

function rememberDebug(stage, detail = "") {
  try {
    sessionStorage.setItem(LINE_DEBUG_KEY, JSON.stringify({ stage, detail: String(detail || ""), version: VERSION, at: Date.now() }));
  } catch {}
}

function showLoginError(message, detail = "") {
  rememberDebug("error", detail || message);
  try {
    window.__77_MEMBER__?.openLogin?.({ reason: "member" });
  } catch {}
  setTimeout(() => setStatus(message, "error"), 0);
}

function cookieValue(name) {
  const prefix = `${name}=`;
  const item = String(document.cookie || "").split("; ").find((part) => part.startsWith(prefix));
  if (!item) return "";
  try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ""; }
}

function writeOAuthValue(sessionKey, localKey, cookieName, value) {
  const text = String(value || "");
  try { sessionStorage.setItem(sessionKey, text); } catch {}
  try { localStorage.setItem(localKey, JSON.stringify({ value: text, at: Date.now() })); } catch {}
  try {
    document.cookie = `${cookieName}=${encodeURIComponent(text)}; Max-Age=900; Path=/; Secure; SameSite=Lax`;
  } catch {}
}

function readOAuthValue(sessionKey, localKey, cookieName) {
  try {
    const value = String(sessionStorage.getItem(sessionKey) || "").trim();
    if (value) return value;
  } catch {}
  try {
    const saved = JSON.parse(localStorage.getItem(localKey) || "null");
    if (saved && Date.now() - Number(saved.at || 0) <= OAUTH_STORAGE_TTL_MS) {
      const value = String(saved.value || "").trim();
      if (value) return value;
    }
  } catch {}
  return String(cookieValue(cookieName) || "").trim();
}

function clearOAuthValue(sessionKey, localKey, cookieName) {
  try { sessionStorage.removeItem(sessionKey); } catch {}
  try { localStorage.removeItem(localKey); } catch {}
  try {
    document.cookie = `${cookieName}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
  } catch {}
}

function getPendingTarget() {
  return readOAuthValue(PENDING_TARGET_KEY, PENDING_TARGET_LOCAL_KEY, PENDING_TARGET_COOKIE);
}

function setPendingTarget(value) {
  writeOAuthValue(PENDING_TARGET_KEY, PENDING_TARGET_LOCAL_KEY, PENDING_TARGET_COOKIE, value);
}

function clearPendingTarget() {
  clearOAuthValue(PENDING_TARGET_KEY, PENDING_TARGET_LOCAL_KEY, PENDING_TARGET_COOKIE);
}

function getExpectedState() {
  return readOAuthValue(LINE_STATE_KEY, LINE_STATE_LOCAL_KEY, LINE_STATE_COOKIE);
}

function setExpectedState(value) {
  writeOAuthValue(LINE_STATE_KEY, LINE_STATE_LOCAL_KEY, LINE_STATE_COOKIE, value);
}

function clearExpectedState() {
  clearOAuthValue(LINE_STATE_KEY, LINE_STATE_LOCAL_KEY, LINE_STATE_COOKIE);
}

function decodeCustomClaims(token) {
  try {
    const part = String(token || "").split(".")[1] || "";
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
    const json = decodeURIComponent(Array.from(atob(padded), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""));
    return JSON.parse(json)?.claims || {};
  } catch (error) {
    console.warn("LINE custom token claims unavailable", error);
    return {};
  }
}

function randomUrlSafe(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  let binary = "";
  data.forEach((value) => { binary += String.fromCharCode(value); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function cleanAuthFragment() {
  if (!location.hash) return;
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}

async function proxyRequest(payload) {
  const response = await fetch(LINE_AUTH_PROXY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials: "omit",
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result?.ok) {
    const code = String(result?.error || `proxy_http_${response.status}`);
    const error = new Error(code);
    error.code = code;
    throw error;
  }
  return result;
}

// 登入收尾期間先不要問全名（member-auth.js 的 askFullNameIfMissing）。
function setLineLoginPending(pending) {
  window.__77_LINE_LOGIN_PENDING__ = pending;
  if (!pending) window.dispatchEvent(new CustomEvent("77waxing:line-login-settled"));
}

async function consumeLineCallback() {
  const params = new URLSearchParams(location.hash.replace(/^#/, ""));
  const errorCode = String(params.get("77line_error") || "").trim();
  const customToken = String(params.get("77line_token") || "").trim();
  const returnedState = String(params.get("77line_state") || "").trim();
  if (!errorCode && !customToken) return false;

  const expectedState = getExpectedState();
  const returnTarget = getPendingTarget();
  if (!expectedState || !returnedState || expectedState !== returnedState) {
    cleanAuthFragment();
    clearExpectedState();
    showLoginError("LINE 登入驗證狀態不一致，請重新登入。", "state_mismatch");
    return true;
  }

  clearExpectedState();

  if (errorCode) {
    cleanAuthFragment();
    showLoginError(`LINE 登入未完成，請重新登入；若仍無法使用，請聯絡我們。`, errorCode);
    return true;
  }

  try {
    rememberDebug("custom_token_received");
    const claims = decodeCustomClaims(customToken);
    await setPersistence(auth, browserLocalPersistence);
    setStatus("LINE 身分驗證完成，正在登入會員…");

    setLineLoginPending(true);
    const result = await signInWithCustomToken(auth, customToken);
    if (!result?.user || result.user.isAnonymous) throw new Error("LINE_CUSTOM_SIGNIN_EMPTY");
    await result.user.getIdToken(true);
    rememberDebug("firebase_signed_in");

    const displayName = String(claims.lineName || "").trim();
    const lineUserId = String(claims.lineUserId || "").trim();
    const linePicture = String(claims.linePicture || "").trim();
    const defaultLineUid = lineUserId ? `line_${lineUserId}`.slice(0, 128) : "";
    const mappedIdentity = Boolean(claims.linked) || Boolean(defaultLineUid && result.user.uid !== defaultLineUid);

    if (!mappedIdentity && (displayName || linePicture)) {
      await updateProfile(result.user, {
        ...(displayName ? { displayName } : {}),
        ...(linePicture ? { photoURL: linePicture } : {}),
      }).catch((error) => console.warn("LINE Firebase profile update unavailable", error));
    }

    try {
      const patch = {
        uid: result.user.uid,
        ...(lineUserId ? { lineUserId } : {}),
        ...(linePicture ? { linePicture } : {}),
        ...(displayName ? { lineName: displayName } : {}),
        updatedAt: serverTimestamp(),
      };
      if (!mappedIdentity) {
        // LINE 暱稱只存在 lineName，不可以蓋掉顧客確認過的全名。
        patch.provider = "LINE";
      }
      await setDoc(doc(db, "memberProfiles", result.user.uid), patch, { merge: true });
    } catch (error) {
      console.warn("LINE member profile write unavailable", error);
      rememberDebug("firebase_signed_in_profile_write_failed", error?.code || error?.message || "");
    }

    if (claims.linked) {
      try { sessionStorage.setItem(LINK_RETURN_KEY, "line"); } catch {}
    }

    clearPendingTarget();
    cleanAuthFragment();
    setStatus(claims.linked ? "LINE 綁定成功，正在回到會員中心…" : "LINE 登入成功，正在載入會員資料…", "success");
    window.dispatchEvent(new CustomEvent("77waxing:line-login-complete", { detail: { user: result.user, linked: Boolean(claims.linked) } }));
    rememberDebug("complete");

    setTimeout(() => {
      let target;
      try { target = new URL(returnTarget); } catch {}
      const allowed = target?.origin === location.origin;
      if (allowed && target.href !== location.href) {
        // 只有 # 後面不同時不會重新載入，要在這裡結束登入流程。
        const samePage = target.href.split("#")[0] === location.href.split("#")[0];
        location.replace(target.href);
        if (samePage) setLineLoginPending(false);
      }
      else location.reload();
    }, 180);
    return true;
  } catch (error) {
    console.error("LINE custom token login failed", error);
    setLineLoginPending(false);
    cleanAuthFragment();
    const code = String(error?.code || error?.message || "unknown");
    showLoginError(`LINE 登入未完成，請重新登入；若仍無法使用，請聯絡我們。`, code);
    return true;
  }
}

// iOS 只有在「使用者點選當下」直接跳轉，才會交給 LINE App（Universal Link）。
// 以前是點選後先等 line_prepare（1–3 秒）再跳轉，iOS 會把 LINE 登入留在瀏覽器網頁版，
// 部分手機在那裡按「使用LINE應用程式登入」會出現「無法正常執行」。
// 因此登入視窗一打開就先在背景準備好，點選時立刻跳轉。
const LINE_PREPARED_TTL_MS = 8 * 60 * 1000;
let preparedLine = null;
let preparingLine = null;

function buildLineAuthorizeUrl(state, nonce) {
  const authorizeUrl = new URL(LINE_AUTHORIZE_URL);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", LINE_CHANNEL_ID);
  authorizeUrl.searchParams.set("redirect_uri", LINE_CALLBACK_URL);
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("scope", "openid profile");
  authorizeUrl.searchParams.set("nonce", nonce);
  authorizeUrl.searchParams.set("bot_prompt", "aggressive");
  return authorizeUrl.href;
}

function prepareLineLogin() {
  const target = getPendingTarget() || location.href;
  if (preparedLine && preparedLine.target === target && Date.now() - preparedLine.at < LINE_PREPARED_TTL_MS) {
    return Promise.resolve(preparedLine);
  }
  if (preparingLine && preparingLine.target === target) return preparingLine.promise;
  const state = randomUrlSafe(32);
  const nonce = randomUrlSafe(32);
  const at = Date.now();
  const promise = proxyRequest({ action: "line_prepare", state, nonce, target })
    .then(() => {
      preparedLine = { state, target, at, url: buildLineAuthorizeUrl(state, nonce) };
      rememberDebug("prepare_complete");
      return preparedLine;
    })
    .finally(() => { if (preparingLine?.promise === promise) preparingLine = null; });
  preparingLine = { target, promise };
  return promise;
}

function goToLine(prepared) {
  preparedLine = null;
  setPendingTarget(prepared.target);
  setExpectedState(prepared.state);
  location.assign(prepared.url);
}

function prefetchLineLogin() {
  if (auth.currentUser && !auth.currentUser.isAnonymous) return;
  prepareLineLogin().catch((error) => {
    console.warn("LINE prefetch failed", error);
  });
}

async function beginLineLogin() {
  const target = getPendingTarget() || location.href;
  if (preparedLine && preparedLine.target === target && Date.now() - preparedLine.at < LINE_PREPARED_TTL_MS) {
    rememberDebug("prepared_redirect");
    goToLine(preparedLine);
    return;
  }

  rememberDebug("prepare_started");
  setStatus("正在前往 LINE 官方登入…");
  try {
    goToLine(await prepareLineLogin());
  } catch (error) {
    console.error("LINE prepare failed", error);
    clearExpectedState();
    const code = String(error?.code || error?.message || "prepare_failed");
    showLoginError(`目前無法開啟 LINE 登入，請稍後再試。`, code);
  }
}

new MutationObserver(() => {
  if (document.documentElement.classList.contains("member-auth-open")) prefetchLineLogin();
}).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
if (document.documentElement.classList.contains("member-auth-open")) prefetchLineLogin();

document.addEventListener("click", (event) => {
  const button = event.target.closest?.("[data-member-provider]");
  if (!button) return;
  const kind = button.dataset.memberProvider;
  event.preventDefault();
  event.stopImmediatePropagation();

  if (kind === "line") beginLineLogin();
}, true);

await consumeLineCallback();
window.__77_MEMBER_LOGIN_TRANSPORT__ = VERSION;
window.__77_LINE_AUTH_DEBUG__ = () => {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(LINE_DEBUG_KEY) || "null"); } catch {}
  return {
    version: VERSION,
    user: auth.currentUser ? { uid: auth.currentUser.uid, isAnonymous: auth.currentUser.isAnonymous, displayName: auth.currentUser.displayName || "" } : null,
    saved,
    expectedStateSource: getExpectedState() ? "persisted" : "missing",
  };
};
