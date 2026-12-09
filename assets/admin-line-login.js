// 後台只用 LINE 登入（2026-12-09 起）。
// 與前台會員登入共用同一個 LINE Login channel 與回呼頁（77waxing 網站的 line-auth 頁），
// 登入完成後回到後台網址並帶上 #77line_token，再用 signInWithCustomToken 登入後台的 Firebase Auth。
// 是否有後台權限仍由 Firestore 的 admins/{uid} 決定。
import { browserLocalPersistence, setPersistence, signInWithCustomToken } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";

const LINE_AUTH_PROXY_URL = "https://77waxing-line-auth-proxy.max19450.workers.dev/";
const LINE_CHANNEL_ID = "2011606795";
const LINE_CALLBACK_URL = "https://5j1u35k6.github.io/77-waxing-site/line-auth/";
const LINE_AUTHORIZE_URL = "https://access.line.me/oauth2/v2.1/authorize";
const PENDING_TARGET = ["77waxing_member_pending_target", "77waxing_member_pending_target_persist", "77waxing_member_pending_target_cookie"];
const LINE_STATE = ["77waxing_line_oauth_state", "77waxing_line_oauth_state_persist", "77waxing_line_oauth_state_cookie"];
const OAUTH_STORAGE_TTL_MS = 15 * 60 * 1000;

function cookieValue(name) {
  const prefix = `${name}=`;
  const item = String(document.cookie || "").split("; ").find((part) => part.startsWith(prefix));
  if (!item) return "";
  try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ""; }
}
function writeValue([sessionKey, localKey, cookieName], value) {
  const text = String(value || "");
  try { sessionStorage.setItem(sessionKey, text); } catch {}
  try { localStorage.setItem(localKey, JSON.stringify({ value: text, at: Date.now() })); } catch {}
  try { document.cookie = `${cookieName}=${encodeURIComponent(text)}; Max-Age=900; Path=/77-waxing-site/; Secure; SameSite=Lax`; } catch {}
}
function readValue([sessionKey, localKey, cookieName]) {
  try { const value = String(sessionStorage.getItem(sessionKey) || "").trim(); if (value) return value; } catch {}
  try {
    const saved = JSON.parse(localStorage.getItem(localKey) || "null");
    if (saved && Date.now() - Number(saved.at || 0) <= OAUTH_STORAGE_TTL_MS && String(saved.value || "").trim()) return String(saved.value).trim();
  } catch {}
  return String(cookieValue(cookieName) || "").trim();
}
function clearValue([sessionKey, localKey, cookieName]) {
  try { sessionStorage.removeItem(sessionKey); } catch {}
  try { localStorage.removeItem(localKey); } catch {}
  try { document.cookie = `${cookieName}=; Max-Age=0; Path=/77-waxing-site/; Secure; SameSite=Lax`; } catch {}
}
function randomUrlSafe(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  let binary = "";
  data.forEach((value) => { binary += String.fromCharCode(value); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function startAdminLineLogin() {
  const target = location.href.split("#")[0];
  const state = randomUrlSafe(32);
  const nonce = randomUrlSafe(32);
  const response = await fetch(LINE_AUTH_PROXY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "line_prepare", state, nonce, target }),
    credentials: "omit",
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result?.ok) throw new Error(String(result?.error || `proxy_http_${response.status}`));
  writeValue(PENDING_TARGET, target);
  writeValue(LINE_STATE, state);
  const url = new URL(LINE_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", LINE_CHANNEL_ID);
  url.searchParams.set("redirect_uri", LINE_CALLBACK_URL);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "openid profile");
  url.searchParams.set("nonce", nonce);
  location.assign(url.href);
}

// 回傳 null（網址沒有 LINE 登入結果）、{ user }（登入成功）或 { error }（登入失敗）。
export async function consumeAdminLineCallback(auth) {
  const params = new URLSearchParams(location.hash.replace(/^#/, ""));
  const errorCode = String(params.get("77line_error") || "").trim();
  const customToken = String(params.get("77line_token") || "").trim();
  const returnedState = String(params.get("77line_state") || "").trim();
  if (!errorCode && !customToken) return null;
  const expectedState = readValue(LINE_STATE);
  clearValue(LINE_STATE);
  clearValue(PENDING_TARGET);
  history.replaceState(null, "", `${location.pathname}${location.search}`);
  if (!expectedState || expectedState !== returnedState) return { error: "state_mismatch" };
  if (errorCode) return { error: errorCode };
  try {
    await setPersistence(auth, browserLocalPersistence).catch(() => {});
    const result = await signInWithCustomToken(auth, customToken);
    return { user: result.user };
  } catch (error) {
    console.error("admin LINE login failed", error);
    return { error: String(error?.code || error?.message || "signin_failed") };
  }
}
