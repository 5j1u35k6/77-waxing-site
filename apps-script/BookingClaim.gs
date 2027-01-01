// 後台手動新增的預約：顧客打開店家傳的專屬連結（/claim/?t=…），用 LINE 登入後把預約綁到自己的帳號。
// 連結的 token 是 128 位元亂數，存在預約的 claimToken；只有管理員和預約本人讀得到這份資料。
//   booking_claim_preview：登入後才能看預約內容（姓名遮住中間），確認是自己的再綁定。
//   booking_claim：綁定。同一條連結只有第一個人能綁，之後其他人打開只會看到「已經使用過」。
const BOOKING_CLAIM_VERSION = 'booking-claim-v1';
const BOOKING_CLAIM_TOKEN_PATTERN = /^[0-9a-f]{32}$/;

function routeBookingClaimPost_(payload) {
  const action = String(payload && payload.action || '');
  if (action !== 'booking_claim_preview' && action !== 'booking_claim') return null;
  try {
    const uid = bookingClaimMemberUid_(payload.idToken);
    const result = action === 'booking_claim' ? bookingClaim_(payload.token, uid) : bookingClaimPreview_(payload.token, uid);
    return json_(Object.assign({ ok:true, service:BOOKING_CLAIM_VERSION }, result));
  } catch (error) {
    const message = String(error && error.message || error);
    const code = /^firebase_(token|user)_/.test(message) ? 'login_required'
      : ['login_required', 'claim_invalid', 'claim_used'].indexOf(message) >= 0 ? message : 'claim_failed';
    console.warn(JSON.stringify({ event:'booking_claim_rejected', action, code, message:message.slice(0, 200) }));
    return json_({ ok:false, service:BOOKING_CLAIM_VERSION, code });
  }
}

// 只接受用 LINE 登入的會員。匿名訪客、後台帳號（密碼登入）都不能綁定。
function bookingClaimMemberUid_(idToken) {
  const token = String(idToken || '').trim();
  const user = firebaseLookupUser_(token); // 簽章由 Firebase 驗證過，下面才讀內容
  const part = token.split('.')[1] || '';
  const claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(part + '='.repeat((4 - part.length % 4) % 4))).getDataAsString('UTF-8'));
  if (!claims.firebase || claims.firebase.sign_in_provider !== 'custom') throw new Error('login_required');
  return user.uid;
}

function bookingClaimFind_(token) {
  const value = String(token || '').trim();
  if (!BOOKING_CLAIM_TOKEN_PATTERN.test(value)) throw new Error('claim_invalid');
  const docs = identityAdminQueryDocs_('bookings', 'claimToken', value);
  if (docs.length !== 1) throw new Error('claim_invalid');
  const booking = Object.assign({ id:String(docs[0].name).split('/').pop() }, identityDecodeMap_(docs[0].fields || {}));
  return { raw:docs[0], booking };
}

function bookingClaimCheck_(booking, uid) {
  const owner = String(booking.ownerUid || '');
  if (owner && owner !== uid) throw new Error('claim_used');
  if (!owner && booking.status === 'cancelled') throw new Error('claim_invalid');
  return owner === uid;
}

function bookingClaimPreview_(token, uid) {
  const { booking } = bookingClaimFind_(token);
  const claimed = bookingClaimCheck_(booking, uid);
  return { claimed, booking:bookingClaimSummary_(booking, claimed) };
}

function bookingClaim_(token, uid) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { raw, booking } = bookingClaimFind_(token);
    if (bookingClaimCheck_(booking, uid)) return { claimed:true, booking:bookingClaimSummary_(booking, true) };
    if (!bookingClaimWrite_(raw, uid)) continue; // 剛好有人改了這筆預約，重新讀一次
    const updated = Object.assign({}, booking, { ownerUid:uid });
    console.log(JSON.stringify({ event:'booking_claimed', bookingId:booking.id }));
    bookingClaimNotify_(updated);
    return { claimed:true, booking:bookingClaimSummary_(updated, true) };
  }
  throw new Error('claim_failed');
}

// 用 updateTime 當前提寫入：兩個人同時按，也只有一個人會成功。
function bookingClaimWrite_(raw, uid) {
  const stamp = new Date().toISOString();
  const fields = { ownerUid:{ stringValue:uid }, claimedAt:{ timestampValue:stamp }, updatedAt:{ timestampValue:stamp } };
  const masks = Object.keys(fields).map(key => `updateMask.fieldPaths=${key}`).join('&');
  const id = String(raw.name).split('/').pop();
  const response = identityAdminFetch_(`${FIRESTORE_ADMIN_BASE}/bookings/${encodeURIComponent(id)}?${masks}&currentDocument.updateTime=${encodeURIComponent(raw.updateTime)}`,
    { method:'patch', contentType:'application/json', payload:JSON.stringify({ fields }) });
  const code = response.getResponseCode();
  if (code >= 200 && code < 300) return true;
  // updateTime 不符時 Firestore 回 400 FAILED_PRECONDITION；同時寫入回 409；剛被刪除回 404。
  if (code === 404 || code === 409 || (code === 400 && response.getContentText().indexOf('FAILED_PRECONDITION') >= 0)) return false;
  throw new Error(`firestore_admin_patch_${code}`);
}

// 綁定後補送「預約已確認」。已經過去的預約不送；通知失敗不影響綁定。
function bookingClaimNotify_(booking) {
  try {
    const start = lineAppointmentStartMs_(booking.preferredDate, booking.preferredTime);
    if (booking.status !== 'confirmed' || !start || start <= Date.now()) return;
    // key 帶 uid：店家解除後改由另一位顧客綁定時，新的顧客也收得到。
    lineNotifyBooking_(booking, {}, `sent:${booking.id}:claimed:${booking.ownerUid}`);
  } catch (error) {
    console.warn(JSON.stringify({ event:'booking_claim_notify_failed', bookingId:booking.id, message:String(error && error.message || error) }));
  }
}

function bookingClaimSummary_(booking, claimed) {
  const summary = {
    date:String(booking.preferredDate || ''),
    time:serviceRange_(booking),
    service:String(booking.serviceName || '').replace(/撥筋/g, '鬆筋'),
    name:claimed ? String(booking.customerName || '') : bookingClaimMaskName_(booking.customerName),
  };
  // 綁定後才給：用來帶入會員資料裡還空著的欄位。
  if (claimed) Object.assign(summary, { phone:String(booking.customerPhone || ''), gender:String(booking.customerGender || ''), birthday:String(booking.customerBirthday || '') });
  return summary;
}

function bookingClaimMaskName_(name) {
  const letters = Array.from(String(name || '').trim());
  if (letters.length < 2) return letters.length ? '＊' : '';
  return letters[0] + '＊'.repeat(Math.max(1, letters.length - 2)) + (letters.length > 2 ? letters[letters.length - 1] : '');
}
