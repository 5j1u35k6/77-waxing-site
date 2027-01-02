// LINE 官方帳號 Webhook（2026-12-21 起）。
// 1. 顧客按下前一天提醒的「確認會前往／無法前往」：記在預約上（reminderResponse），回覆顧客，並通知員工。
// 2. 店家按「新預約」卡片上的按鈕：直接確認／收定金／婉拒（LineStoreActions.gs）。
// 3. 店家按「77select 新訂單」卡片上的按鈕：接單、處理中、待取貨／出貨、完成、取消（ShopStoreActions.gs）。
// 4. 顧客按熱蠟隔天的皮膚狀況按鈕：記在預約上，不舒服時通知員工（LineAftercare.gs）。
// 5. 顧客加好友：補送之前因為沒加好友而漏掉的預約通知（LineNotify.gs 的 lineFollowCatchUp_）。
// 只處理按鈕和加好友。任何人傳給官方帳號的文字訊息，程式都不回覆、不轉傳（arno 2026-12-31），由店家在官方帳號聊天室自行回覆。
// 設定：LINE Developers → Messaging API → Webhook URL 填這個 Apps Script 網頁應用程式的 /exec 網址，並開啟 Use webhook。
const LINE_REPLY_URL = 'https://api.line.me/v2/bot/message/reply';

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
  if (event.type === 'follow') { lineFollowCatchUp_(userId, token); return; }
  if (event.type !== 'postback') return;
  const data = lineParseQuery_(event.postback && event.postback.data);
  if (data.a === 'store') return lineStoreActionPostback_(event, userId, data, token);
  if (data.a === 'shop') return lineShopActionPostback_(event, userId, data, token);
  if (data.a === 'aftercare') return lineAftercarePostback_(event, userId, data, token);
  return lineReminderPostback_(event, userId, token);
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
    ? `收到，謝謝你 ♡ ${booking.preferredDate === Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd') ? '待會見' : '明天見'}！\n\n${lineBookingLines_(booking)}\n地點：${STUDIO_ADDRESS}`
    : '收到，我們會再跟你聯絡改期。想改的日期或時段也可以直接在這裡留言。', token);
  if (!changed) return;
  const head = answer === 'confirmed' ? '✅ 顧客確認會前往' : '❌ 顧客回覆無法前往';
  const text = `${head}\n\n姓名：${booking.customerName || '未命名'}\n手機：${booking.customerPhone || '—'}\n${lineBookingLines_(booking)}`;
  lineNotifyStore_('', text, token);
}

// ---------- 共用 ----------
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
