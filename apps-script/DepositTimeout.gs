// 定金付款期限與逾時自動取消（店家 2026-12-09 指示）。
// 規則與 assets/deposit-rules.js 相同；改規則時兩邊要一起改。
// - 定金 NT$1000，多退少補。
// - 店家按「確認＋收定金」時，後台寫入 depositDueAtMs（當天預約或晚上 10 點後才預約隔天：1 小時；其他：6 小時；不超過預約開始時間）。
// - 每 10 分鐘檢查一次：狀態仍是「待付款」且超過期限，就自動取消、釋出時段，並用 LINE 通知顧客。
// 第一次使用：在 Apps Script 編輯器手動執行一次 setupDepositTimeoutTrigger()。
const DEPOSIT_DEFAULT_AMOUNT = 1000;
const DEPOSIT_CHECK_MINUTES = 10;

function cancelOverdueDeposits() {
  return depositTimeoutRun_(false);
}

// 只列出會被取消的預約，不會真的取消。
function testOverdueDeposits() {
  return depositTimeoutRun_(true);
}

function setupDepositTimeoutTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'cancelOverdueDeposits')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('cancelOverdueDeposits').timeBased().everyMinutes(DEPOSIT_CHECK_MINUTES).create();
  console.log(`已設定：每 ${DEPOSIT_CHECK_MINUTES} 分鐘檢查一次逾期未付定金的預約`);
}

function depositTimeoutRun_(dryRun) {
  const now = Date.now();
  const docs = identityAdminQueryDocs_('bookings', 'status', 'pending_payment');
  let cancelled = 0;
  docs.forEach(raw => {
    const id = String(raw.name || '').split('/').pop();
    const b = Object.assign({ id }, identityDecodeMap_(raw.fields || {}));
    const due = Number(b.depositDueAtMs);
    if (!isFinite(due) || due <= 0 || now < due || b.paymentStatus === 'paid') return;
    if (dryRun) { console.log(`[測試] 會取消：${b.customerName || '未命名'} ${b.preferredDate || ''} ${b.preferredTime || ''}（期限 ${depositDueText_(due)}）`); return; }
    try {
      depositCancelBooking_(raw, b, now);
      cancelled++;
    } catch (error) {
      console.warn(JSON.stringify({ event:'deposit_timeout_skip', bookingId:id, message:String(error && error.message || error) }));
    }
  });
  console.log(JSON.stringify({ event:'deposit_timeout_result', checked:docs.length, cancelled, dryRun:Boolean(dryRun) }));
  return { checked:docs.length, cancelled };
}

// 用文件的 updateTime 當前提：店家剛好在這時候標記已付款或修改，就不會覆蓋。
function depositCancelBooking_(raw, b, now) {
  const stamp = new Date(now).toISOString();
  const fields = {
    status:{ stringValue:'cancelled' },
    rejectionReasonCode:{ stringValue:'deposit_timeout' },
    rejectionPublicReason:{ stringValue:'付款期限內沒有收到定金，系統自動取消。' },
    cancelledBy:{ stringValue:'system' },
    cancelledAt:{ timestampValue:stamp },
    updatedAt:{ timestampValue:stamp },
  };
  const masks = Object.keys(fields).map(key => `updateMask.fieldPaths=${encodeURIComponent(key)}`).join('&');
  const relative = String(raw.name).split('/documents/')[1];
  const url = `${FIRESTORE_ADMIN_BASE}/${relative.split('/').map(encodeURIComponent).join('/')}?${masks}&currentDocument.updateTime=${encodeURIComponent(raw.updateTime)}`;
  const response = identityAdminFetch_(url, { method:'patch', contentType:'application/json', payload:JSON.stringify({ fields }) });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) throw new Error(`booking_changed_or_patch_failed_${code}`);

  // 只刪除仍屬於這筆預約的時段鎖。
  (Array.isArray(b.lockIds) ? b.lockIds : []).forEach(lockId => {
    const lock = identityAdminGetDoc_('availabilityLocks', lockId);
    if (lock && lock.bookingId === b.id) identityAdminDeleteDoc_('availabilityLocks', lockId);
  });

  const booking = Object.assign({}, b, { status:'cancelled', rejectionReasonCode:'deposit_timeout' });
  const key = dispatchKey_(b.id, 'cancelled');
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(key) !== '1' && lineNotifyBooking_(booking, {}, key)) props.setProperty(key, '1');
  console.log(JSON.stringify({ event:'deposit_timeout_cancelled', bookingId:b.id }));
}

function depositDueText_(ms) {
  return Utilities.formatDate(new Date(Number(ms)), 'Asia/Taipei', 'M/d HH:mm');
}

// 定金帳號（與 assets/deposit-rules.js 的 DEPOSIT_BANK 一致）。
const DEPOSIT_DEFAULT_BANK_TEXT = '中華郵政（700）帳號 0021179 0725657';

// 預先放在網站上的 QR Code 圖片（tools/deposit-qr.py 產生 500～5000 元，每 100 元一張）。
function depositQrImageUrl_(amount) {
  const n = Number(amount);
  if (!Number.isInteger(n) || n < 500 || n > 5000 || n % 100 !== 0) return '';
  return `${WEBSITE_URL}deposit/qr/${n}.png`;
}

// LINE「待付定金」訊息附帶的 QR Code 圖片訊息；金額沒有現成圖片時只傳文字連結。
function depositQrImageMessages_(b) {
  if (String(b && b.status || '') !== 'pending_payment' || b.depositRequired === false) return [];
  const url = depositQrImageUrl_(b.depositAmount || DEPOSIT_DEFAULT_AMOUNT);
  return url ? [{ type:'image', originalContentUrl:url, previewImageUrl:url }] : [];
}

// LINE「待付定金」訊息的付款段落。
function depositPaymentText_(b, s) {
  const amount = Number(b.depositAmount || DEPOSIT_DEFAULT_AMOUNT);
  const lines = [`定金：NT$${amount}（到店時多退少補）`];
  if (Number(b.depositDueAtMs) > 0) lines.push(`請在 ${depositDueText_(b.depositDueAtMs)} 前完成匯款，逾時預約會自動取消。`);
  const bank = String(s && s.depositBankInfo || '').trim() || DEPOSIT_DEFAULT_BANK_TEXT;
  lines.push(`匯款資訊：${bank}`);
  // 有現成 QR 圖片時另外傳圖，文字就不重複放連結。
  if (!depositQrImageUrl_(amount)) lines.push(`掃 QR Code 付款（金額已帶入）：${WEBSITE_URL}deposit/?amount=${amount}`);
  else lines.push('付款 QR Code 在下一則圖片，用銀行 App 掃描即可。');
  lines.push(b.transferLast5 ? `我們會用你留的帳號後五碼 ${b.transferLast5} 核對；如果換帳號匯款，請回覆新的後五碼。` : '匯款後請回覆帳號後五碼，方便我們核對。');
  lines.push('之後取消或改期，定金都可以退。');
  return lines.join('\n');
}

// 後台「編輯預約 → 補發定金通知」（arno 2027-01-02）。只有管理員能用，而且每按一次就真的再傳一次，
// 不受「同一狀態只送一次」限制；30 秒內重複按不會重送。改期限由後台直接寫 Firestore，這裡只負責通知。
function routeDepositNoticePost_(payload) {
  if (String(payload && payload.action || '') !== 'deposit_notice_resend') return null;
  const messages = {
    sent:'已用 LINE 把定金通知傳給顧客。',
    sent_unverified:'已送出定金通知，但 LINE 暫時無法確認顧客收不收得到。',
    just_sent:'剛剛已經傳過了，請等 30 秒再重送。',
    not_friend:'⚠️ 顧客還沒加官方帳號好友（或已封鎖），收不到通知，請自行聯絡。',
    no_line:'⚠️ 這位顧客沒有綁定 LINE，無法傳送，請自行聯絡。',
    not_pending:'這筆預約已經不是待付款，沒有傳送。',
    overdue:'付款期限已經過了，請先延長期限再通知。',
    admin_required:'請以管理員帳號重新登入。',
    failed:'LINE 沒有接受這則通知，請稍後再試，或自行聯絡顧客。',
  };
  let code = 'failed';
  try {
    adminUid_(payload.idToken);
    code = depositResendNotice_(String(payload.bookingId || ''), payload.extended === true);
  } catch (error) {
    const message = String(error && error.message || error);
    console.error(JSON.stringify({ event:'deposit_resend_failed', message }));
    if (message === 'admin_required' || /^firebase_/.test(message)) code = 'admin_required';
  }
  return json_({ ok:code === 'sent' || code === 'sent_unverified', service:'deposit-notice-v1', code, message:messages[code] });
}

function depositResendNotice_(bookingId, extended) {
  const raw = bookingId ? lineBookingRaw_(bookingId) : null;
  if (!raw) return 'not_pending';
  const b = Object.assign({}, identityDecodeMap_(raw.fields || {}), { id:bookingId, depositExtended:extended });
  if (b.status !== 'pending_payment' || b.paymentStatus === 'paid') return 'not_pending';
  const due = Number(b.depositDueAtMs);
  if (due > 0 && due <= Date.now()) return 'overdue';
  const props = PropertiesService.getScriptProperties();
  const token = String(props.getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
  if (!token) return 'failed';
  const to = lineCustomerUserId_(b);
  if (!to) return 'no_line';
  const friend = lineFriendState_(to, token);
  if (friend === 'not_friend') return 'not_friend';
  const text = lineCustomerText_(b, identityAdminGetDoc_('settings', 'general') || {});

  // 期限不同就是不同的通知，延長後可以馬上再傳。
  const cache = CacheService.getScriptCache();
  const claim = `deposit-resend:${bookingId}:${due || 0}`;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return 'failed';
  try {
    if (cache.get(claim)) return 'just_sent';
    cache.put(claim, '1', 30);
  } finally {
    lock.releaseLock();
  }
  if (!lineCustomerNotice_('', to, text, token, depositQrImageMessages_(b), friend)) {
    cache.remove(claim);
    return 'failed';
  }
  // 確定收得到才記成已通知；不確定時不記，之後顧客加好友還會補送。
  if (friend === 'ready') props.setProperty(`${dispatchKey_(bookingId, b.status, b.depositAmount)}:recipient:line-customer`, '1');
  console.log(JSON.stringify({ event:'deposit_notice_resent', bookingId, extended }));
  return friend === 'unknown' ? 'sent_unverified' : 'sent';
}
