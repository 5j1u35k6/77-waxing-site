// 預約與 77select 訂單的 LINE 官方帳號通知（2026-12-09 起是唯一的通知管道）。
// 需要的指令碼屬性：
//   LINE_CHANNEL_ACCESS_TOKEN：Messaging API 的長期 Channel access token
//   LINE_STORE_USER_ID：店家自己的 LINE userId（接收「新預約待確認」與「新訂單」），可用逗號分隔多個
// 另外，所有後台管理員（Firestore admins/{uid}）只要是用 LINE 登入的，也會自動收到店家通知。
// 顧客必須用 LINE 登入網站，並加入官方帳號好友，才收得到推播。
const LINE_PUSH_URL = 'https://api.line.me/v2/bot/message/push';
const LINE_USER_ID_PATTERN = /^U[0-9a-f]{32}$/;

// 店家剛在 LINE 卡片上按按鈕時帶 storeKnows=true：回覆裡已經會寫顧客有沒有收到，不再另外推播。
function lineNotifyBooking_(b, s, dispatchKey, storeKnows) {
  let sent = false;
  try {
    const props = PropertiesService.getScriptProperties();
    const token = String(props.getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
    if (!token) return false;
    const status = String(b.status || '');
    const text = lineCustomerText_(b, s);
    const customerUserId = text ? lineCustomerUserId_(b) : '';
    const friend = customerUserId ? lineFriendState_(customerUserId, token) : 'no_line';
    if (status === 'pending_confirmation') {
      // 店家收到附按鈕的卡片，可以直接確認／收定金／婉拒（LineStoreActions.gs）。
      if (lineNotifyStore_(dispatchKey, lineStoreBookingCard_(b, friend), token)) sent = true;
    } else if (friend === 'not_friend' && !storeKnows) {
      lineNotifyStore_(`${dispatchKey}:unreached`, lineUnreachedText_(b), token);
    }
    if (customerUserId && lineCustomerNotice_(dispatchKey, customerUserId, text, token, depositQrImageMessages_(b), friend)) sent = true;
  } catch (error) {
    console.error(JSON.stringify({ event:'line_notify_error', status:b && b.status, message:String(error && error.message || error) }));
  }
  return sent;
}

function lineUnreachedText_(b) {
  const what = ({ pending_payment:'付定金', confirmed:'預約已確認', cancelled:'預約已取消' })[b.status] || '預約';
  return `⚠️ 顧客沒有收到「${what}」通知\n\n姓名：${b.customerName || '未命名'}\n手機：${b.customerPhone || '—'}\n${lineBookingLines_(b)}\n\n原因：還沒加官方帳號好友，或已封鎖。請自行聯絡。`;
}

// 顧客現在收不收得到官方帳號的推播。
// 對沒加好友或已封鎖的人推播，LINE 一樣回 200 但對方收不到，所以要先用「取得個人資料」確認。
// ready：收得到；not_friend：沒加好友或已封鎖；unknown：LINE 暫時沒有回應（照常推播）。
function lineFriendState_(userId, token) {
  try {
    const code = UrlFetchApp.fetch(`https://api.line.me/v2/bot/profile/${userId}`, {
      method:'get', headers:{ Authorization:'Bearer ' + token }, muteHttpExceptions:true,
    }).getResponseCode();
    return code === 200 ? 'ready' : code === 404 ? 'not_friend' : 'unknown';
  } catch (error) {
    console.warn(JSON.stringify({ event:'line_friend_check_failed', message:String(error && error.message || error).slice(0, 300) }));
    return 'unknown';
  }
}

// 傳給顧客的通知一律走這裡：收不到的人不推播、也不記成已送出，之後加好友時才能補送。
function lineCustomerNotice_(dispatchKey, to, message, token, extraMessages, knownState) {
  if ((knownState || lineFriendState_(to, token)) === 'not_friend') {
    console.warn(JSON.stringify({ event:'line_customer_not_friend', dispatchKey }));
    return false;
  }
  return lineNotice_(dispatchKey, 'line-customer', to, message, token, extraMessages);
}

// 預約頁用：登入的顧客查自己有沒有加官方帳號好友。只回覆本人的狀態，不接受指定別人。
function routeLineFriendPost_(payload) {
  if (String(payload && payload.action || '') !== 'line_friend_check') return null;
  const reply = { ok:true, service:'line-friend-v1', state:'unknown' };
  try {
    const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
    const userId = lineCustomerUserId_({ ownerUid:firebaseLookupUser_(String(payload.idToken || '')).uid });
    if (!userId) reply.state = 'no_line';
    else if (token) reply.state = lineFriendState_(userId, token);
  } catch (error) {
    console.warn(JSON.stringify({ event:'line_friend_rejected', message:String(error && error.message || error).slice(0, 200) }));
    return json_({ ok:false, service:'line-friend-v1' });
  }
  return json_(reply);
}

// 顧客加好友（或解除封鎖）時，補送之前因為沒加好友而漏掉的預約通知。
// 只送還沒到的預約目前狀態的那一則；已經送過的靠去重 key 擋掉。
function lineFollowCatchUp_(userId, token) {
  const link = getIdentityLink_('line', userId);
  const uid = String(link && link.canonicalUid || '').trim() || `line_${userId}`;
  const open = identityAdminQuery_('bookings', 'ownerUid', uid).filter(b => {
    const start = lineAppointmentStartMs_(b.preferredDate, b.preferredTime);
    return start && start > Date.now() && ['pending_confirmation', 'pending_payment', 'confirmed'].indexOf(String(b.status || '')) >= 0;
  });
  if (!open.length) return 0;
  const props = PropertiesService.getScriptProperties();
  const settings = identityAdminGetDoc_('settings', 'general') || {};
  let sent = 0;
  open.forEach(b => {
    // 手動新增的預約在綁定時用另一個 key 通知過。
    if (props.getProperty(`sent:${b.id}:claimed:${uid}:recipient:line-customer`) === '1') return;
    if (lineCustomerNotice_(dispatchKey_(b.id, b.status, b.depositAmount), userId, lineCustomerText_(b, settings), token, depositQrImageMessages_(b), 'ready')) sent++;
  });
  console.log(JSON.stringify({ event:'line_follow_catch_up', open:open.length, sent }));
  return sent;
}

// LINE 登入的會員 uid 是 line_<userId>；早期合併過帳號的會員則從 memberProfiles 讀取。
function lineCustomerUserId_(b) {
  const ownerUid = String(b.ownerUid || '').trim();
  if (!ownerUid) return '';
  const fromUid = ownerUid.indexOf('line_') === 0 ? ownerUid.slice(5) : '';
  if (LINE_USER_ID_PATTERN.test(fromUid)) return fromUid;
  try {
    const profile = identityAdminGetDoc_('memberProfiles', ownerUid) || {};
    const candidate = String(profile.lineUserId || profile.lineId || '').trim();
    return LINE_USER_ID_PATTERN.test(candidate) ? candidate : '';
  } catch (error) {
    console.warn(JSON.stringify({ event:'line_profile_unavailable', message:String(error && error.message || error) }));
    return '';
  }
}

function lineBookingLines_(b) {
  return [
    `日期：${displayDate_(b.preferredDate)}`,
    `時間：${serviceRange_(b)}`,
    `項目：${String(b.serviceName || '—').replace(/撥筋/g, '鬆筋')}`,
  ].join('\n');
}

// 預約時填寫的除毛／做臉詳細資料（店家 2027-01-01）：網站 assets/booking-intake.js 一題一行寫在備註。
const LINE_INTAKE_LINE = /^\[(除毛|做臉)\]\s*(.+)$/;
const LINE_PREGNANCY_TEXT = { no:'沒有懷孕', yes:'懷孕中', unsure:'不確定' };

function lineIntakeText_(b) {
  const lines = String(b.note || '').split('\n');
  return ['除毛', '做臉'].map(kind => {
    const answers = lines.map(line => line.match(LINE_INTAKE_LINE)).filter(match => match && match[1] === kind).map(match => `▫${match[2].trim()}`);
    if (!answers.length) return '';
    if (kind === '除毛' && b.customerPregnancy) {
      const weeks = (String(b.note).match(/\[懷孕週數\]\s*([^\n]+)/) || [])[1];
      answers.push(`▫有懷孕嗎（目前週數）：${LINE_PREGNANCY_TEXT[b.customerPregnancy] || b.customerPregnancy}${weeks ? `，${weeks.trim()}` : ''}`);
    }
    return `【${kind}的詳細資料】\n${answers.join('\n')}`;
  }).filter(Boolean).join('\n\n');
}

function lineNoteWithoutIntake_(b) {
  return String(b.note || '').split('\n').filter(line => !LINE_INTAKE_LINE.test(line)).join('\n').trim();
}

function lineCustomerText_(b, s) {
  const name = String(b.customerName || '').trim() || '你';
  const status = String(b.status || '');
  const care = `施作前注意事項：${WEBSITE_URL}services/`;
  if (status === 'pending_confirmation') {
    const intake = lineIntakeText_(b);
    return `${name} 您好，已收到你的預約需求！\n\n${lineBookingLines_(b)}\n\n${intake ? `${intake}\n\n` : ''}77waxing 確認後會再傳 LINE 通知你。若需要調整，直接在這裡回覆訊息就可以了。\n\n${care}`;
  }
  if (status === 'pending_payment') {
    return `${name} 您好，${b.depositExtended ? '定金付款期限已延長，請在新的期限前完成付款。' : '你的預約可以安排，請完成定金付款。'}\n\n${lineBookingLines_(b)}\n\n${depositPaymentText_(b, s)}\n\n${care}`;
  }
  if (status === 'confirmed') {
    const deposit = b.paymentStatus === 'paid' ? '已收到你的定金。' : b.depositRequired === false ? '這次不需要付定金。' : '如有付款相關問題，請直接回覆訊息。';
    return `${name} 您好，你的預約已確認！${deposit}\n\n${lineBookingLines_(b)}\n\n${care}\n\n好期待到時見到你呀 ♡`;
  }
  if (status === 'cancelled' && b.rejectionReasonCode) {
    return `${name} 您好，${rejectionText_(b)}\n\n${lineBookingLines_(b)}\n\n如有需要，直接在這裡回覆訊息就可以了。`;
  }
  return '';
}


// 去重：同一筆預約／訂單、同一狀態、同一對象只送一次。
// text 可以是文字，也可以是 LINE 訊息物件（或陣列，例如 Flex 按鈕訊息）。
function lineNotice_(dispatchKey, audience, to, text, token, extraMessages) {
  const props = PropertiesService.getScriptProperties();
  const key = dispatchKey ? `${dispatchKey}:recipient:${audience}` : '';
  // 後台多個分頁、狀態事件與 Firestore 監聽可能同時送來同一筆通知；
  // 先在鎖裡「佔位」再推播，避免同一則訊息被送好幾次。
  if (key && !lineClaimNotice_(props, key)) return false;
  let response;
  try {
    response = UrlFetchApp.fetch(LINE_PUSH_URL, {
      method:'post',
      contentType:'application/json',
      headers:{ Authorization:'Bearer ' + token },
      payload:JSON.stringify({ to, messages:lineMessages_(text).concat(extraMessages || []).slice(0, 5) }),
      muteHttpExceptions:true,
    });
  } catch (error) {
    // 連線失敗只影響這一位，釋放佔位讓之後可以重送，也不擋住其他收件人。
    console.warn(JSON.stringify({ event:'line_push_error', audience, message:String(error && error.message || error).slice(0, 300) }));
    if (key) props.deleteProperty(key);
    return false;
  }
  const code = response.getResponseCode();
  if (code !== 200) {
    console.warn(JSON.stringify({ event:'line_push_failed', audience, code, body:response.getContentText().slice(0, 300) }));
    if (key) props.deleteProperty(key);
    return false;
  }
  if (key) props.setProperty(key, '1');
  return true;
}

function lineMessages_(text) {
  if (Array.isArray(text)) return text.slice();
  if (text && typeof text === 'object') return [text];
  return [{ type:'text', text:String(text).slice(0, 4900) }];
}

const LINE_CLAIM_TTL_MS = 5 * 60 * 1000;

// 回傳 true 代表這次請求取得發送權。已送過，或別的請求正在送（5 分鐘內），就回傳 false。
function lineClaimNotice_(props, key) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return false;
  try {
    const value = String(props.getProperty(key) || '');
    if (value === '1') return false;
    const claimedAt = /^sending:(\d+)$/.test(value) ? Number(value.slice(8)) : 0;
    if (claimedAt && Date.now() - claimedAt < LINE_CLAIM_TTL_MS) return false;
    props.setProperty(key, `sending:${Date.now()}`);
    return true;
  } finally {
    lock.releaseLock();
  }
}

// 店家通知的收件人：指令碼屬性 LINE_STORE_USER_ID（可逗號分隔）＋所有用 LINE 登入的後台管理員。
function lineStoreUserIds_() {
  const ids = [];
  const add = id => {
    const value = String(id || '').trim();
    if (LINE_USER_ID_PATTERN.test(value) && ids.indexOf(value) < 0) ids.push(value);
  };
  String(PropertiesService.getScriptProperties().getProperty('LINE_STORE_USER_ID') || '').split(/[\s,，]+/).forEach(add);
  lineAdminUserIds_().forEach(add);
  return ids;
}

const LINE_ADMIN_IDS_CACHE_KEY = 'line_admin_user_ids_v1';

function lineAdminUserIds_() {
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(LINE_ADMIN_IDS_CACHE_KEY);
    if (cached !== null) return cached ? cached.split(',') : [];
    const ids = [];
    let pageToken = '';
    do {
      const url = `${FIRESTORE_ADMIN_BASE}/admins?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const response = identityAdminFetch_(url, { method:'get' });
      if (response.getResponseCode() !== 200) throw new Error(`firestore_admin_list_${response.getResponseCode()}`);
      const body = JSON.parse(response.getContentText() || '{}');
      (body.documents || []).forEach(doc => {
        // 設定過後台帳號的管理員，原本的 LINE 會員 uid 記在 notifyUid。
        const notifyUid = doc.fields && doc.fields.notifyUid && doc.fields.notifyUid.stringValue;
        const id = lineCustomerUserId_({ ownerUid:notifyUid || String(doc.name || '').split('/').pop() });
        if (id && ids.indexOf(id) < 0) ids.push(id);
      });
      pageToken = String(body.nextPageToken || '');
    } while (pageToken);
    cache.put(LINE_ADMIN_IDS_CACHE_KEY, ids.join(','), 600);
    return ids;
  } catch (error) {
    console.warn(JSON.stringify({ event:'line_admin_ids_unavailable', message:String(error && error.message || error) }));
    return [];
  }
}

// skipUserId：不需要通知的那位（例如剛剛自己按按鈕的管理員）。
function lineNotifyStore_(dispatchKey, text, token, skipUserId) {
  let sent = false;
  lineStoreUserIds_().filter(to => to !== skipUserId).forEach(to => {
    if (lineNotice_(dispatchKey, `line-store:${to}`, to, text, token)) sent = true;
  });
  return sent;
}

// 在 Apps Script 編輯器手動執行：傳一則測試訊息給所有店家收件人，並在記錄列出每個人成功或失敗。
function testLineStoreMessage() {
  const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
  if (!token) throw new Error('尚未設定 LINE_CHANNEL_ACCESS_TOKEN');
  CacheService.getScriptCache().remove(LINE_ADMIN_IDS_CACHE_KEY);
  const ids = lineStoreUserIds_();
  if (!ids.length) throw new Error('找不到任何店家收件人（LINE_STORE_USER_ID 或 LINE 登入的管理員）');
  ids.forEach(to => console.log(`${to}：${lineNotice_('', 'test', to, '77waxing 店家通知測試成功 ✓', token) ? '已送出' : '送出失敗，請看上方記錄'}`));
}

// 77select 產品訂單：每一次狀態更新都把訂單資訊傳給顧客與所有管理員（店家 2026-12-31）。
// actorUserId：在 LINE 卡片上按按鈕的管理員，已經會收到回覆卡片，不再另外推播給同一人。
// 回傳 { store, customer, done }：customer 代表顧客確實收到（包含先前已送過）；
// done 代表該收到的人都收到了，呼叫端才能把這個狀態記成「已送完」，否則之後重送會補給漏掉的人。
function lineNotifyShopOrder_(o, s, dispatchKey, actorUserId) {
  const result = { store:false, customer:false, done:false };
  try {
    const props = PropertiesService.getScriptProperties();
    const token = String(props.getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
    if (!token) return result;
    const status = String(o.status || 'pending');
    const text = lineShopCustomerText_(o, s);
    if (!text) return result;
    const delivered = audience => props.getProperty(`${dispatchKey}:recipient:${audience}`) === '1';
    const customerUserId = lineCustomerUserId_(o);
    if (customerUserId) result.customer = lineCustomerNotice_(dispatchKey, customerUserId, text, token) || delivered('line-customer');
    // 店家收到附按鈕的卡片，可以直接在 LINE 處理訂單（ShopStoreActions.gs）。
    const title = status === 'pending' ? '77select 新訂單' : `77select 訂單${SHOP_STATUS_TEXT[status]}`;
    const card = lineShopOrderCard_(o, title, result.customer ? '' : '⚠️ 顧客沒有收到 LINE 通知，請自行聯絡。');
    result.store = lineNotifyStore_(dispatchKey, card, token, actorUserId);
    result.done = (result.store || result.customer) && (!customerUserId || result.customer)
      && lineStoreUserIds_().every(id => id === actorUserId || delivered(`line-store:${id}`));
  } catch (error) {
    console.error(JSON.stringify({ event:'line_shop_notify_error', status:o && o.status, message:String(error && error.message || error) }));
  }
  return result;
}

function lineShopSummary_(o) {
  const pricing = shopPricing_(o);
  const info = String(o.storeInfo || '').trim();
  const tracking = String(o.trackingNumber || '').trim();
  return [
    `訂單編號：${String(o.orderNo || '').trim() || '—'}`,
    `商品：\n${shopItemsText_(o)}`,
    pricing.discount > 0 ? `優惠折抵：-NT$${shopNumber_(pricing.discount)}` : '',
    pricing.shippingFee > 0 ? `運費：NT$${shopNumber_(pricing.shippingFee)}` : '',
    `總計：NT$${shopNumber_(pricing.total)}`,
    `取貨方式：${shopDeliveryText_(o.deliveryMethod)}`,
    info ? `${shopStoreInfoLabel_(o)}：${info}` : '',
    `付款方式：${shopPaymentText_(o.paymentMethod)}`,
    tracking ? `物流編號：${tracking}` : '',
  ].filter(Boolean).join('\n');
}

function lineShopCustomerText_(o, s) {
  const hello = `${String(o.customerName || '').trim() || '你'} 您好，`;
  const summary = lineShopSummary_(o);
  const status = String(o.status || 'pending');
  if (status === 'pending') return `${hello}謝謝你訂購 77 Select！已收到你的訂單，目前狀態是「待接單」。\n\n${summary}\n\n確認後會再傳 LINE 通知你。有需要修改，直接在這裡回覆訊息就可以了。`;
  if (status === 'confirmed') return `${hello}你的訂單已接單，我們會開始準備商品。\n\n${summary}`;
  if (status === 'packing') return `${hello}你的訂單正在準備中。\n\n${summary}`;
  if (status === 'ready') {
    const note = String(o.storeInfo || '').trim() ? '' : String(s && s.pickupNote || '').trim();
    return `${hello}你的訂單已經準備完成，可以取貨了 🤎\n\n${summary}${note ? `\n${note}` : ''}`;
  }
  if (status === 'shipped') return `${hello}你的訂單已出貨。\n\n${summary}`;
  if (status === 'completed') return `${hello}這筆訂單已完成，謝謝你的訂購！\n\n${summary}\n\n${SHOP_URL}`;
  if (status === 'cancelled') return `${hello}你的這筆訂單已取消。\n\n取消原因：${shopCancelReason_(o)}\n\n${summary}\n\n有疑問或想重新訂購，直接在這裡回覆訊息就可以了。`;
  return '';
}

function shopCancelReason_(o) {
  return String(o.cancellationReason || o.cancelReason || '').trim() || '未提供';
}

// storeInfo 依取貨方式代表不同內容：自取＝顧客選的取貨時間、宅配＝地址、超商＝門市。
function shopStoreInfoLabel_(o) {
  if (o.deliveryMethod === 'pickup') return '取貨時間';
  if (o.deliveryMethod === 'home') return '地址';
  return '門市';
}
