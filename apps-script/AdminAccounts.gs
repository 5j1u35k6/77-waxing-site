// 後台帳號密碼與管理員名單（arno 2026-12-31）：77waxing 與 77select 兩個後台共用同一組帳號。
// 密碼交給 Firebase Auth 保存與驗證，這裡只轉交，不寫進記錄、Firestore 或指令碼屬性。
// Firebase 的密碼登入需要 Email 格式，所以把帳號接上固定網域當內部識別，畫面上不顯示。
// 用 .invalid（保留網域，任何人都註冊不到），才不會有人靠「忘記密碼」信拿到管理員帳號。
// 後台帳號一律用獨立的 uid（admin_…），不掛在 LINE 會員的 uid 上：會員登入後可以自己改密碼，
// 掛在一起的話，拿到對方的 LINE 就等於拿到後台。原本用 LINE 的管理員設定帳號時會換成新的 uid，
// 舊 uid 記在 notifyUid，LINE 店家通知照舊送到同一個人。
const ADMIN_ACCOUNT_VERSION = 'admin-accounts-v1';
const ADMIN_LOGIN_DOMAIN = 'admin.77waxing.invalid';
const ADMIN_AUTH_BASE = `https://identitytoolkit.googleapis.com/v1/projects/${IDENTITY_PROJECT_ID}/accounts`;
const ADMIN_AUTH_SCOPE = 'https://www.googleapis.com/auth/identitytoolkit';
const ADMIN_LOGIN_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const ADMIN_PASSWORD_MIN = 8;
const ADMIN_PASSWORD_MAX = 100;

const ADMIN_ACCOUNT_MESSAGES = {
  admin_required:'請以管理員帳號重新登入。',
  already_set:'這個管理員已經設定過帳號，請直接用帳號密碼登入。',
  invalid_login_name:'帳號請用 3 到 30 個英文小寫字母、數字或 . _ -，開頭要是字母或數字。',
  invalid_password:'密碼至少要 8 個字元。',
  invalid_name:'請填寫管理員姓名（30 個字以內）。',
  login_name_taken:'這個帳號已經有人使用，請換一個。',
  admin_missing:'找不到這位管理員，請重新整理後再試。',
  remove_self:'不能移除自己，請由另一位管理員操作。',
  busy:'另一個變更正在處理，請稍後再試。',
};

function routeAdminAccountPost_(payload) {
  const action = String(payload.action || '');
  const handlers = {
    admin_account_list:adminAccountList_,
    admin_account_setup:adminAccountSetup_,
    admin_account_create:adminAccountCreate_,
    admin_account_password:adminAccountPassword_,
    admin_account_remove:adminAccountRemove_,
  };
  if (!Object.prototype.hasOwnProperty.call(handlers, action)) return null;
  try {
    if (action === 'admin_account_list') return json_(Object.assign({ ok:true, service:ADMIN_ACCOUNT_VERSION }, adminAccountList_(payload, adminUid_(payload.idToken))));
    adminUid_(payload.idToken);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) throw new Error('busy');
    try {
      // 等鎖的時候可能剛被移除，拿到鎖之後再確認一次權限。
      const uid = adminUid_(payload.idToken);
      const result = handlers[action](payload, uid) || {};
      console.info(JSON.stringify({ event:'admin_account', action, by:uid, target:result.uid || uid }));
      return json_(Object.assign({ ok:true, service:ADMIN_ACCOUNT_VERSION }, result));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    const code = String(error && error.message || error);
    console.error(JSON.stringify({ event:'admin_account_failed', action, message:code }));
    const known = /^firebase_(token|user)_/.test(code) ? 'admin_required' : ADMIN_ACCOUNT_MESSAGES[code] ? code : 'admin_account_failed';
    return json_({ ok:false, service:ADMIN_ACCOUNT_VERSION, code:known, message:ADMIN_ACCOUNT_MESSAGES[known] || '目前無法處理，請稍後再試。' });
  }
}

// 後台權限的唯一判斷：在 admins 名單內。回傳 uid。
function adminUid_(idToken) {
  const user = firebaseLookupUser_(String(idToken || ''));
  if (!identityAdminGetDoc_('admins', user.uid)) throw new Error('admin_required');
  return user.uid;
}

function adminAccountList_(_payload, uid) {
  const admins = [];
  let pageToken = '';
  do {
    const url = `${FIRESTORE_ADMIN_BASE}/admins?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const response = identityAdminFetch_(url, { method:'get' });
    if (response.getResponseCode() !== 200) throw new Error(`firestore_admin_list_${response.getResponseCode()}`);
    const body = JSON.parse(response.getContentText() || '{}');
    (body.documents || []).forEach(doc => {
      const id = String(doc.name || '').split('/').pop();
      const data = identityDecodeMap_(doc.fields || {});
      admins.push({
        uid:id,
        name:adminName_(id, data) || '未命名管理員',
        loginName:String(data.loginName || ''),
        me:id === uid,
        lineNotify:Boolean(lineCustomerUserId_({ ownerUid:data.notifyUid || id })),
      });
    });
    pageToken = String(body.nextPageToken || '');
  } while (pageToken);
  admins.sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name, 'zh-Hant'));
  return { admins };
}

function adminName_(uid, admin) {
  const own = String(admin.name || '').trim();
  if (own) return own;
  const profile = identityAdminGetDoc_('memberProfiles', uid) || {};
  return String(profile.displayName || profile.lineName || '').trim().slice(0, 30);
}

// 現有管理員（之前用 LINE 登入）第一次設定自己的帳號密碼。
function adminAccountSetup_(payload, uid) {
  return adminReplaceLineAdmin_(uid, payload, uid);
}

function adminAccountCreate_(payload, by) {
  const name = String(payload.name || '').trim();
  if (!name || name.length > 30) throw new Error('invalid_name');
  return adminCreateLogin_(payload, { name, createdBy:by });
}

// 重設密碼（忘記密碼時由另一位管理員幫忙）；對方還沒有帳號時，連帳號一起設定。
// Firebase 更新密碼後，對方在其他裝置的登入會失效。
function adminAccountPassword_(payload, by) {
  const uid = adminTargetUid_(payload.uid);
  const admin = identityAdminGetDoc_('admins', uid);
  if (!admin) throw new Error('admin_missing');
  if (!admin.loginName) return adminReplaceLineAdmin_(uid, payload, by);
  adminAuthRequest_(':update', { localId:uid, password:adminPassword_(payload.password) });
  return { uid };
}

function adminAccountRemove_(payload, by) {
  const uid = adminTargetUid_(payload.uid);
  if (uid === by) throw new Error('remove_self');
  const admin = identityAdminGetDoc_('admins', uid);
  if (!admin) throw new Error('admin_missing');
  // 先移出名單，權限立刻消失；後面刪除登入帳號就算失敗也不會留下權限。
  identityAdminDeleteDoc_('admins', uid);
  CacheService.getScriptCache().remove(LINE_ADMIN_IDS_CACHE_KEY);
  // 還沒設定帳號的 LINE 管理員只移出名單，會員資料與預約不動。
  if (admin.loginName) {
    try { adminAuthRequest_(':delete', { localId:uid }); } catch (error) {
      console.warn(JSON.stringify({ event:'admin_account_cleanup_failed', target:uid, message:String(error && error.message || error) }));
    }
  }
  return { uid };
}

function adminReplaceLineAdmin_(lineUid, payload, by) {
  const admin = identityAdminGetDoc_('admins', lineUid) || {};
  if (admin.loginName) throw new Error('already_set');
  return adminCreateLogin_(payload, { name:adminName_(lineUid, admin), createdBy:by, notifyUid:lineUid }, lineUid);
}

// 建立登入帳號並寫進名單；replaceUid 是要一起移出名單的舊 uid（同一次寫入，不會只做一半）。
function adminCreateLogin_(payload, data, replaceUid) {
  const loginName = adminLoginName_(payload.loginName);
  const password = adminPassword_(payload.password);
  const uid = `admin_${Utilities.getUuid().replace(/-/g, '')}`;
  adminAuthRequest_('', { localId:uid, email:`${loginName}@${ADMIN_LOGIN_DOMAIN}`, emailVerified:true, password, displayName:data.name || loginName });
  try {
    const prefix = `projects/${IDENTITY_PROJECT_ID}/databases/(default)/documents/admins/`;
    const fields = identityEncodeValue_(Object.assign({ role:'admin', loginName, createdAtIso:new Date().toISOString() }, data)).mapValue.fields;
    const writes = [{ update:{ name:prefix + uid, fields }, currentDocument:{ exists:false } }];
    if (replaceUid) writes.push({ delete:prefix + replaceUid, currentDocument:{ exists:true } });
    const response = identityAdminFetch_(`${FIRESTORE_ADMIN_BASE}:commit`, { method:'post', contentType:'application/json', payload:JSON.stringify({ writes }) });
    if (response.getResponseCode() !== 200) throw new Error(`firestore_admin_commit_${response.getResponseCode()}`);
  } catch (error) {
    // 名單沒寫成功就把剛建立的帳號收回，帳號名稱才能再用一次。
    try { adminAuthRequest_(':delete', { localId:uid }); } catch (_error) {}
    throw error;
  }
  CacheService.getScriptCache().remove(LINE_ADMIN_IDS_CACHE_KEY);
  return { uid };
}

function adminTargetUid_(value) {
  const uid = String(value || '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error('admin_missing');
  return uid;
}

function adminLoginName_(value) {
  const name = String(value || '').trim().toLowerCase();
  if (!ADMIN_LOGIN_NAME_PATTERN.test(name)) throw new Error('invalid_login_name');
  return name;
}

function adminPassword_(value) {
  const password = typeof value === 'string' ? value : '';
  if (password.length < ADMIN_PASSWORD_MIN || password.length > ADMIN_PASSWORD_MAX) throw new Error('invalid_password');
  return password;
}

function adminAuthRequest_(suffix, body) {
  const response = UrlFetchApp.fetch(ADMIN_AUTH_BASE + suffix, {
    method:'post',
    contentType:'application/json',
    headers:{ Authorization:`Bearer ${firebaseAdminAccessToken_(ADMIN_AUTH_SCOPE)}` },
    payload:JSON.stringify(body),
    muteHttpExceptions:true,
  });
  const code = response.getResponseCode();
  if (code === 200) return JSON.parse(response.getContentText() || '{}');
  let reason = '';
  try { reason = String(JSON.parse(response.getContentText()).error.message || ''); } catch (_error) {}
  if (/^(EMAIL_EXISTS|DUPLICATE_EMAIL)/.test(reason)) throw new Error('login_name_taken');
  if (/^(WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET)/.test(reason)) throw new Error('invalid_password');
  if (/^USER_NOT_FOUND/.test(reason)) throw new Error('admin_missing');
  throw new Error(`firebase_auth_admin_${code}_${reason.split(' ')[0].slice(0, 60)}`);
}

// 在 Apps Script 編輯器手動執行：確認服務帳號有權限管理登入帳號。對象是不存在的 uid，不會改到任何人。
function testAdminAuthAccess() {
  try {
    adminAuthRequest_(':update', { localId:'admin_access_check_missing_user', displayName:'check' });
  } catch (error) {
    const message = String(error && error.message || error);
    if (message === 'admin_missing') { console.log('權限正常'); return; }
    throw new Error(`沒有管理登入帳號的權限：${message}`);
  }
  throw new Error('檢查用的 uid 不應該存在');
}
