// LINE 官方帳號 Webhook（2026-12-21 起）。
// 1. 顧客按下前一天提醒的「確認會前往／無法前往」：記在預約上（reminderResponse），回覆顧客，並通知員工。
// 2. 員工在 LINE 長按店家通知 →「回覆」輸入文字：轉傳給那則通知對應的顧客。
// 3. 顧客直接傳文字給官方帳號：轉給員工（指令碼屬性 LINE_FORWARD_CUSTOMER_MESSAGES 設為 off 可關閉）。
// 設定：LINE Developers → Messaging API → Webhook URL 填這個 Apps Script 網頁應用程式的 /exec 網址，並開啟 Use webhook。
const LINE_REPLY_URL = 'https://api.line.me/v2/bot/message/reply';
const LINE_RELAY_COLLECTION = 'lineRelays';
const LINE_RELAY_HINT = '👉 長按這則訊息選「回覆」並輸入文字，就會轉傳給這位顧客。';

function handleLineWebhook_(payload) {
  const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
  if (!token) return json_({ ok:true, skipped:'no_token' });
  (payload.events || []).forEach(event => {
    try {
      if (lineWebhookSeen_(event)) return;
      lineWebhookEvent_(event, token);
    } catch (error) {
      console.error(JSON.stringify({ event:'line_webhook_error', type:event && event.type, message:String(error && error.message || error) }));
    }
  });
  return json_({ ok:true });
}

// LINE 可能重送同一個事件；用 webhookEventId 擋掉重複處理。
function lineWebhookSeen_(event) {
  const id = String(event && event.webhookEventId || '');
  if (!id) return false;
  const cache = CacheService.getScriptCache();
  const key = `line_webhook_${id}`;
  if (cache.get(key)) return true;
  cache.put(key, '1', 21600);
  return false;
}

function lineWebhookEvent_(event, token) {
  const source = event.source || {};
  const userId = String(source.userId || '');
  if (source.type !== 'user' || !LINE_USER_ID_PATTERN.test(userId)) return;
  if (event.type === 'postback') return lineReminderPostback_(event, userId, token);
  if (event.type !== 'message' || !event.message || event.message.type !== 'text') return;
  const isStaff = lineStoreUserIds_().indexOf(userId) >= 0;
  if (isStaff) return lineStaffRelay_(event, userId, token);
  return lineCustomerForward_(event, userId, token);
}

// ---------- 顧客按提醒按鈕 ----------
function lineReminderPostback_(event, userId, token) {
  const data = lineParseQuery_(event.postback && event.postback.data);
  if (data.a !== 'reminder' || !data.b || ['yes', 'no'].indexOf(data.r) < 0) return;
  const booking = identityAdminGetDoc_('bookings', data.b);
  if (!booking || lineCustomerUserId_(booking) !== userId) {
    return lineReply_(event.replyToken, '找不到這筆預約，請直接在這裡留言，我們會協助你。', token);
  }
  booking.id = data.b;
  if (String(booking.status || '') !== 'confirmed') {
    return lineReply_(event.replyToken, '這筆預約目前不是「已確認」狀態，如有問題請直接在這裡留言。', token);
  }
  const answer = data.r === 'yes' ? 'confirmed' : 'declined';
  const changed = booking.reminderResponse !== answer;
  if (changed) identityAdminPatchDoc_('bookings', data.b, { reminderResponse:answer, reminderRespondedAt:new Date().toISOString() });
  lineReply_(event.replyToken, answer === 'confirmed'
    ? `收到，謝謝你 ♡ 明天見！\n\n${lineBookingLines_(booking)}\n地點：${STUDIO_ADDRESS}`
    : '收到，我們會再跟你聯絡改期。想改的日期或時段也可以直接在這裡留言。', token);
  if (!changed) return;
  const head = answer === 'confirmed' ? '✅ 顧客確認會前往' : '❌ 顧客回覆無法前往';
  const text = `${head}\n\n姓名：${booking.customerName || '未命名'}\n手機：${booking.customerPhone || '—'}\n${lineBookingLines_(booking)}\n\n${LINE_RELAY_HINT}`;
  lineNotifyStore_('', text, token, [lineRelayFor_(booking, userId)]);
}

// ---------- 員工轉傳給顧客 ----------
function lineStaffRelay_(event, staffUserId, token) {
  const quoted = String(event.message.quotedMessageId || '');
  if (!quoted) {
    return lineReply_(event.replyToken, `要傳訊息給顧客：長按該顧客的通知訊息，選「回覆」再輸入內容。`, token);
  }
  const relay = identityAdminGetDoc_(LINE_RELAY_COLLECTION, quoted);
  if (!relay || !LINE_USER_ID_PATTERN.test(String(relay.customerUserId || ''))) {
    return lineReply_(event.replyToken, '這則訊息沒有對應的顧客，無法轉傳。請長按「預約通知」或「顧客訊息」那一則回覆。', token);
  }
  const text = String(event.message.text || '').trim();
  if (!text) return;
  const ok = lineNotice_('', 'relay-customer', relay.customerUserId, text, token);
  lineReply_(event.replyToken, ok ? `已傳給 ${relay.customerName || '顧客'} ✓` : '傳送失敗，顧客可能已封鎖官方帳號。', token);
  console.log(JSON.stringify({ event:'line_staff_relay', bookingId:relay.bookingId || '', ok }));
}

// ---------- 顧客傳訊息 → 轉給員工 ----------
function lineCustomerForward_(event, userId, token) {
  const setting = String(PropertiesService.getScriptProperties().getProperty('LINE_FORWARD_CUSTOMER_MESSAGES') || '').trim().toLowerCase();
  if (['off', 'false', '0', 'no'].indexOf(setting) >= 0) return;
  const text = String(event.message.text || '').trim();
  if (!text) return;
  const booking = lineLatestBookingFor_(userId);
  const name = String(booking && booking.customerName || '').trim() || lineProfileName_(userId, token) || 'LINE 顧客';
  const context = booking ? `\n\n最近預約：\n${lineBookingLines_(booking)}\n狀態：${({ pending_confirmation:'待確認', pending_payment:'待付定金', confirmed:'已確認', completed:'已完成' })[booking.status] || booking.status || '—'}` : '';
  const forward = `💬 顧客訊息｜${name}${booking && booking.customerPhone ? `（${booking.customerPhone}）` : ''}\n\n${text.slice(0, 2000)}${context}\n\n${LINE_RELAY_HINT}`;
  lineNotifyStore_('', forward, token, [{ customerUserId:userId, customerName:name, bookingId:booking ? booking.id : '' }]);
}

function lineLatestBookingFor_(userId) {
  try {
    const rows = identityAdminQuery_('bookings', 'ownerUid', `line_${userId}`)
      .filter(b => String(b.status || '') !== 'cancelled');
    if (!rows.length) return null;
    const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
    const key = b => `${b.preferredDate || ''} ${b.preferredTime || ''}`;
    const upcoming = rows.filter(b => String(b.preferredDate || '') >= today).sort((a, b) => key(a).localeCompare(key(b)));
    return upcoming[0] || rows.sort((a, b) => key(b).localeCompare(key(a)))[0];
  } catch (error) {
    console.warn(JSON.stringify({ event:'line_forward_booking_lookup_failed', message:String(error && error.message || error) }));
    return null;
  }
}

function lineProfileName_(userId, token) {
  try {
    const response = UrlFetchApp.fetch(`https://api.line.me/v2/bot/profile/${userId}`, {
      method:'get', headers:{ Authorization:'Bearer ' + token }, muteHttpExceptions:true,
    });
    if (response.getResponseCode() !== 200) return '';
    return String(JSON.parse(response.getContentText() || '{}').displayName || '').trim();
  } catch (_) {
    return '';
  }
}

// ---------- 共用 ----------
// 一筆預約對應的轉傳對象；顧客沒有綁 LINE 就回傳 null。
function lineRelayFor_(b, knownUserId) {
  const customerUserId = knownUserId || lineCustomerUserId_(b);
  if (!customerUserId) return null;
  return { customerUserId, customerName:String(b.customerName || '').trim(), bookingId:String(b.id || '') };
}

// 推播成功後，把 LINE 回傳的訊息 id 對應到顧客，員工引用回覆時用來找人。
function lineRememberRelays_(response, relays) {
  try {
    const sentMessages = JSON.parse(response.getContentText() || '{}').sentMessages || [];
    sentMessages.forEach((message, index) => {
      const relay = relays[index];
      if (!relay || !message || !message.id) return;
      identityAdminPatchDoc_(LINE_RELAY_COLLECTION, String(message.id), {
        customerUserId:relay.customerUserId,
        customerName:relay.customerName || '',
        bookingId:relay.bookingId || '',
        createdAt:new Date().toISOString(),
      });
    });
  } catch (error) {
    console.warn(JSON.stringify({ event:'line_relay_remember_failed', message:String(error && error.message || error) }));
  }
}

function lineReply_(replyToken, text, token) {
  if (!replyToken) return false;
  const response = UrlFetchApp.fetch(LINE_REPLY_URL, {
    method:'post',
    contentType:'application/json',
    headers:{ Authorization:'Bearer ' + token },
    payload:JSON.stringify({ replyToken, messages:lineMessages_(text) }),
    muteHttpExceptions:true,
  });
  if (response.getResponseCode() !== 200) {
    console.warn(JSON.stringify({ event:'line_reply_failed', code:response.getResponseCode(), body:response.getContentText().slice(0, 300) }));
    return false;
  }
  return true;
}

function lineParseQuery_(data) {
  const out = {};
  String(data || '').split('&').forEach(part => {
    const index = part.indexOf('=');
    if (index > 0) out[decodeURIComponent(part.slice(0, index))] = decodeURIComponent(part.slice(index + 1));
  });
  return out;
}
