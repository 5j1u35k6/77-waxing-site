// 預約與 77select 訂單的 LINE 官方帳號通知（2026-12-09 起是唯一的通知管道）。
// 需要的指令碼屬性：
//   LINE_CHANNEL_ACCESS_TOKEN：Messaging API 的長期 Channel access token
//   LINE_STORE_USER_ID：店家自己的 LINE userId（接收「新預約待確認」與「新訂單」），可用逗號分隔多個
// 另外，所有後台管理員（Firestore admins/{uid}）只要是用 LINE 登入的，也會自動收到店家通知。
// 顧客必須用 LINE 登入網站，並加入官方帳號好友，才收得到推播。
const LINE_PUSH_URL = 'https://api.line.me/v2/bot/message/push';
const LINE_USER_ID_PATTERN = /^U[0-9a-f]{32}$/;

function lineNotifyBooking_(b, s, dispatchKey) {
  let sent = false;
  try {
    const props = PropertiesService.getScriptProperties();
    const token = String(props.getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
    if (!token) return false;
    const status = String(b.status || '');
    if (status === 'pending_confirmation') {
      // 店家收到附按鈕的卡片，可以直接確認／收定金／婉拒（LineStoreActions.gs）。
      if (lineNotifyStore_(dispatchKey, lineStoreBookingCard_(b), token)) sent = true;
    }
    const text = lineCustomerText_(b, s);
    const customerUserId = text ? lineCustomerUserId_(b) : '';
    if (text && customerUserId) {
      if (lineNotice_(dispatchKey, 'line-customer', customerUserId, text, token, depositQrImageMessages_(b))) sent = true;
    }
  } catch (error) {
    console.error(JSON.stringify({ event:'line_notify_error', status:b && b.status, message:String(error && error.message || error) }));
  }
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

function lineCustomerText_(b, s) {
  const name = String(b.customerName || '').trim() || '你';
  const status = String(b.status || '');
  const care = `施作前注意事項：${WEBSITE_URL}services/`;
  if (status === 'pending_confirmation') {
    return `${name} 您好，已收到你的預約需求！\n\n${lineBookingLines_(b)}\n\n77waxing 確認後會再傳 LINE 通知你。若需要調整，直接在這裡回覆訊息就可以了。\n\n${care}`;
  }
  if (status === 'pending_payment') {
    return `${name} 您好，你的預約可以安排，請完成定金付款。\n\n${lineBookingLines_(b)}\n\n${depositPaymentText_(b, s)}\n\n${care}`;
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

function lineStoreText_(b) {
  return `新預約待確認\n\n${lineStoreDetailText_(b)}\n\n請到管理後台確認：${WEBSITE_URL}admin/`;
}


// 去重：同一筆預約／訂單、同一狀態、同一對象只送一次。
// text 可以是文字，也可以是 LINE 訊息物件（或陣列，例如 Flex 按鈕訊息）。
// relays：跟訊息順序對應的「轉傳對象」，員工之後長按該則訊息回覆，就會轉傳給那位顧客（見 LineWebhook.gs）。
function lineNotice_(dispatchKey, audience, to, text, token, extraMessages, relays) {
  const props = PropertiesService.getScriptProperties();
  const key = dispatchKey ? `${dispatchKey}:recipient:${audience}` : '';
  // 後台多個分頁、狀態事件與 Firestore 監聽可能同時送來同一筆通知；
  // 先在鎖裡「佔位」再推播，避免同一則訊息被送好幾次。
  if (key && !lineClaimNotice_(props, key)) return false;
  const response = UrlFetchApp.fetch(LINE_PUSH_URL, {
    method:'post',
    contentType:'application/json',
    headers:{ Authorization:'Bearer ' + token },
    payload:JSON.stringify({ to, messages:lineMessages_(text).concat(extraMessages || []).slice(0, 5) }),
    muteHttpExceptions:true,
  });
  const code = response.getResponseCode();
  if (code !== 200) {
    console.warn(JSON.stringify({ event:'line_push_failed', audience, code, body:response.getContentText().slice(0, 300) }));
    if (key) props.deleteProperty(key);
    return false;
  }
  if (key) props.setProperty(key, '1');
  if (relays) lineRememberRelays_(response, relays);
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

function lineNotifyStore_(dispatchKey, text, token, relays) {
  let sent = false;
  lineStoreUserIds_().forEach(to => {
    if (lineNotice_(dispatchKey, `line-store:${to}`, to, text, token, null, relays)) sent = true;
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

// 77select 產品訂單：新訂單通知店家與顧客，之後每次狀態更新只通知顧客。
function lineNotifyShopOrder_(o, s, dispatchKey) {
  let sent = false;
  try {
    const props = PropertiesService.getScriptProperties();
    const token = String(props.getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
    if (!token) return false;
    const status = String(o.status || 'pending');
    if (status === 'pending') {
      // 店家收到附按鈕的卡片，可以直接在 LINE 處理訂單（ShopStoreActions.gs）。
      if (lineNotifyStore_(dispatchKey, lineShopOrderCard_(o), token)) sent = true;
    }
    const text = lineShopCustomerText_(o, s);
    const customerUserId = text ? lineCustomerUserId_(o) : '';
    if (text && customerUserId) {
      if (lineNotice_(dispatchKey, 'line-customer', customerUserId, text, token)) sent = true;
    }
  } catch (error) {
    console.error(JSON.stringify({ event:'line_shop_notify_error', status:o && o.status, message:String(error && error.message || error) }));
  }
  return sent;
}

function lineShopSummary_(o) {
  const pricing = shopPricing_(o);
  return [
    `訂單編號：${String(o.orderNo || '').trim() || '—'}`,
    `商品：\n${shopItemsText_(o)}`,
    `總計：NT$${shopNumber_(pricing.total)}`,
    `取貨方式：${shopDeliveryText_(o.deliveryMethod)}`,
    String(o.storeInfo || '').trim() ? `${shopStoreInfoLabel_(o)}：${String(o.storeInfo).trim()}` : '',
    `付款方式：${shopPaymentText_(o.paymentMethod)}`,
  ].filter(Boolean).join('\n');
}

function lineShopCustomerText_(o, s) {
  const name = String(o.customerName || '').trim() || '你';
  const orderNo = String(o.orderNo || '').trim() || '—';
  const status = String(o.status || 'pending');
  if (status === 'pending') return `${name} 您好，謝謝你訂購 77 Select！已收到你的訂單，目前狀態是「待接單」。\n\n${lineShopSummary_(o)}\n\n確認後會再傳 LINE 通知你。有需要修改，直接在這裡回覆訊息就可以了。`;
  if (status === 'confirmed') return `${name} 您好，你的訂單已接單，我們會開始準備商品。\n\n訂單編號：${orderNo}`;
  if (status === 'packing') return `${name} 您好，你的訂單正在準備中。\n\n訂單編號：${orderNo}`;
  if (status === 'ready') {
    const info = String(o.storeInfo || '').trim();
    const pickup = info ? `${shopStoreInfoLabel_(o)}：${info}` : String(s && s.pickupNote || '').trim();
    return `${name} 您好，你的訂單已經準備完成，可以取貨了 🤎\n\n訂單編號：${orderNo}\n取貨方式：${shopDeliveryText_(o.deliveryMethod)}${pickup ? `\n${pickup}` : ''}`;
  }
  if (status === 'shipped') return `${name} 您好，你的訂單已出貨。\n\n訂單編號：${orderNo}${o.trackingNumber ? `\n物流編號：${o.trackingNumber}` : ''}`;
  if (status === 'completed') return `${name} 您好，這筆訂單已完成，謝謝你的訂購！\n\n訂單編號：${orderNo}\n${SHOP_URL}`;
  if (status === 'cancelled') {
    const reason = String(o.cancellationReason || o.cancelReason || '').trim() || '未提供';
    return `${name} 您好，你的這筆訂單已取消。\n\n訂單編號：${orderNo}\n取消原因：${reason}\n\n有疑問或想重新訂購，直接在這裡回覆訊息就可以了。`;
  }
  return '';
}

// storeInfo 依取貨方式代表不同內容：自取＝顧客選的取貨時間、宅配＝地址、超商＝門市。
function shopStoreInfoLabel_(o) {
  if (o.deliveryMethod === 'pickup') return '取貨時間';
  if (o.deliveryMethod === 'home') return '地址';
  return '門市';
}

function lineShopStoreText_(o) {
  const note = String(o.note || '').trim();
  return `77select 新訂單\n\n姓名：${o.customerName || '未命名'}\n電話：${o.phone || '—'}\n${lineShopSummary_(o)}${note ? `\n備註：${note}` : ''}\n\n請到商店後台確認：${SHOP_URL}admin.html`;
}
