const PROJECT_ID = 'waxing-86909';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const SCRIPT_VERSION = '2027-01-02-deposit-report';
const WEBSITE_URL = 'https://77studio.win/';
const SHOP_URL = 'https://77select.win/';

function doGet(e) {
  // Preserve the existing production LINE Login / OAuth GET routes.
  if (typeof routeLineAuthGet_ === 'function') {
    const lineResponse = routeLineAuthGet_(e);
    if (lineResponse) return lineResponse;
  }
  return json_({
    ok: true,
    service: '77waxing-notify',
    version: SCRIPT_VERSION,
    serviceCareVersion: globalThis.WaxingServiceCare?.version || null,
    lineConfigured: Boolean(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN')),
  });
}

function doPost(e) {
  const started = Date.now();
  let requestKind = 'booking_notify';
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    // LINE 官方帳號的 Webhook（按鈕回覆、員工轉傳訊息）。
    if (Array.isArray(payload.events) && typeof handleLineWebhook_ === 'function') {
      requestKind = 'line_webhook';
      return handleLineWebhook_(payload);
    }
    const recordAction = String(payload.action || '');
    requestKind = ['record_create','record_submit','record_upload','record_list','record_download','record_scan','record_close'].includes(recordAction) ? recordAction : recordAction.startsWith('coupon_') ? 'coupon' : recordAction.startsWith('admin_account_') ? 'admin_account' : recordAction.startsWith('booking_claim') ? 'booking_claim' : recordAction === 'line_friend_check' ? 'line_friend' : recordAction === 'deposit_notice_resend' ? 'deposit_resend' : recordAction.startsWith('deposit_report') ? 'deposit_report' : recordAction.startsWith('identity_') || recordAction === 'line_link_prepare' ? 'identity' : payload.kind === 'shop_order' ? 'shop_notify' : 'booking_notify';
    if (typeof routeIdentityLinkPost_ === 'function') {
      const identityResponse = routeIdentityLinkPost_(payload);
      if (identityResponse) return identityResponse;
    }
    if (typeof routeCustomerRecordsPost_ === 'function') {
      const recordResponse = routeCustomerRecordsPost_(payload);
      if (recordResponse) return recordResponse;
    }
    if (typeof routeCouponPost_ === 'function') {
      const couponResponse = routeCouponPost_(payload);
      if (couponResponse) return couponResponse;
    }
    if (typeof routeAdminAccountPost_ === 'function') {
      const adminResponse = routeAdminAccountPost_(payload);
      if (adminResponse) return adminResponse;
    }
    if (typeof routeBookingClaimPost_ === 'function') {
      const claimResponse = routeBookingClaimPost_(payload);
      if (claimResponse) return claimResponse;
    }
    if (typeof routeLineFriendPost_ === 'function') {
      const friendResponse = routeLineFriendPost_(payload);
      if (friendResponse) return friendResponse;
    }
    if (typeof routeDepositNoticePost_ === 'function') {
      const depositResponse = routeDepositNoticePost_(payload);
      if (depositResponse) return depositResponse;
    }
    if (typeof routeDepositReportPost_ === 'function') {
      const reportResponse = routeDepositReportPost_(payload);
      if (reportResponse) return reportResponse;
    }
    if (String(payload.kind || '').trim() === 'shop_order') return handleShopOrderPost_(payload);
    return handleBookingPost_(payload);
  } catch (err) {
    console.error(err && err.stack ? err.stack : String(err));
    return json_({ ok:false, error:String(err && err.message || err), version:SCRIPT_VERSION });
  } finally {
    console.info(JSON.stringify({event:'request_timing',kind:requestKind,elapsedMs:Date.now()-started}));
  }
}

function handleBookingPost_(payload) {
  const bookingId = String(payload.bookingId || '').trim();
  const idToken = String(payload.idToken || '').trim();
  console.log(JSON.stringify({ event: 'notify_request', bookingId, hasToken: Boolean(idToken), version: SCRIPT_VERSION }));
  if (!bookingId || !idToken) return json_({ ok:false, error:'missing_data', version:SCRIPT_VERSION });

  const [booking, settingsDoc] = fetchDocs_([
    {path:`bookings/${encodeURIComponent(bookingId)}`, allowMissing:false},
    {path:'settings/general', allowMissing:true},
  ], idToken);
  const settings = settingsDoc || {};
  if (!booking) return json_({ ok:false, error:'booking_not_found', version:SCRIPT_VERSION });
  booking.id = bookingId;

  const key = dispatchKey_(bookingId, booking.status, booking.depositAmount);
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(key) === '1') return json_({ ok:true, duplicate:true, version:SCRIPT_VERSION });

  const sent = lineNotifyBooking_(booking, settings, key);
  if (sent) props.setProperty(key, '1');
  console.log(JSON.stringify({ event: 'notify_result', bookingId, status: booking.status, sent }));
  return json_({ ok:true, sent, status:booking.status, version:SCRIPT_VERSION });
}

function handleShopOrderPost_(payload) {
  const orderId = String(payload.orderId || '').trim();
  const idToken = String(payload.idToken || '').trim();
  console.log(JSON.stringify({ event:'shop_notify_request', orderId, hasToken:Boolean(idToken), version:SCRIPT_VERSION }));
  if (!orderId || !idToken) return json_({ ok:false, error:'missing_shop_data', version:SCRIPT_VERSION });

  const [order, settingsDoc] = fetchDocs_([
    {path:`shopOrders/${encodeURIComponent(orderId)}`, allowMissing:false},
    {path:'shopSettings/public', allowMissing:true},
  ], idToken);
  const settings = settingsDoc || {};
  if (!order) return json_({ ok:false, error:'shop_order_not_found', version:SCRIPT_VERSION });
  order.id = orderId;

  const key = shopDispatchKey_(orderId, order.status);
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(key) === '1') return json_({ ok:true, duplicate:true, kind:'shop_order', version:SCRIPT_VERSION });

  const result = lineNotifyShopOrder_(order, settings, key);
  const sent = result.store || result.customer;
  if (result.done) props.setProperty(key, '1');
  console.log(JSON.stringify({ event:'shop_notify_result', orderId, status:order.status, store:result.store, customer:result.customer }));
  return json_({ ok:true, sent, kind:'shop_order', status:order.status, version:SCRIPT_VERSION });
}

function dispatchKey_(bookingId, status, depositAmount) {
  if (status === 'pending_confirmation') return `sent:${bookingId}:created`;
  // 金額改了要重送付款通知；預設 1000 沿用舊的 key，已送過的不會再送。
  if (status === 'pending_payment') {
    const amount = Number(depositAmount);
    return amount && amount !== 1000 ? `sent:${bookingId}:pending_payment:${amount}` : `sent:${bookingId}:pending_payment`;
  }
  if (status === 'confirmed') return `sent:${bookingId}:confirmed`;
  if (status === 'cancelled') return `sent:${bookingId}:cancelled`;
  return `sent:${bookingId}:${status || 'unknown'}`;
}

function shopDispatchKey_(orderId, status) {
  return `shop-sent:${orderId}:${status || 'unknown'}`;
}

function shopPricing_(o) {
  const items = Array.isArray(o.items) ? o.items : [];
  const promo = items.length && items[0] && items[0].promotionSummary ? items[0].promotionSummary : {};
  const subtotal = Number(promo.subtotalBeforePromotions != null ? promo.subtotalBeforePromotions : (o.subtotal || 0));
  const discount = Number(promo.discountTotal || o.discountAmount || o.discount || 0);
  const shippingFee = Number(o.shippingFee || 0);
  const total = Number(o.total != null ? o.total : Math.max(0, subtotal - discount + shippingFee));
  return { subtotal, discount, shippingFee, total };
}

function shopItemsText_(o) {
  const items = Array.isArray(o.items) ? o.items : [];
  if (!items.length) return '—';
  return items.map(item => {
    const spec = [item.variantName, item.capacity].map(v => String(v || '').trim()).filter(Boolean).join('｜') || '—';
    const giftPrefix = item.isGift ? '贈品｜' : '';
    return `${giftPrefix}${String(item.name || '商品').trim() || '商品'}｜${spec} × ${Math.max(0, Number(item.quantity || 0))}`;
  }).join('\n');
}

function shopNumber_(value) {
  const amount = Math.max(0, Math.round(Number(value || 0)));
  return amount.toLocaleString('en-US');
}

function shopDeliveryText_(value) {
  if (value === 'pickup') return '工作室自取';
  if (value === '7-11') return '7-11 店到店';
  if (value === 'family') return '全家店到店';
  if (value === 'home') return '宅配';
  return value || '—';
}

function shopPaymentText_(value) {
  if (value === 'pickup_cash') return '自取付款';
  if (value === 'transfer') return '銀行轉帳';
  return value || '—';
}

// Keep Firestore authorization on every request; no token/permission/data cache.
function fetchDocs_(entries, idToken) {
  const responses = UrlFetchApp.fetchAll(entries.map(entry => ({
    url:`${FIRESTORE_BASE}/${entry.path}`, method:'get',
    headers:{Authorization:`Bearer ${idToken}`}, muteHttpExceptions:true,
  })));
  return responses.map((response,index) => decodeDocResponse_(response,entries[index].allowMissing));
}

function fetchDoc_(path, idToken, allowMissing) {
  const response = UrlFetchApp.fetch(`${FIRESTORE_BASE}/${path}`, {
    method:'get',
    headers:{ Authorization:`Bearer ${idToken}` },
    muteHttpExceptions:true,
  });
  return decodeDocResponse_(response, allowMissing);
}

function decodeDocResponse_(response, allowMissing) {
  const code = response.getResponseCode();
  if (code === 404 && allowMissing) return null;
  if (code !== 200) {
    const detail = response.getContentText().slice(0, 500);
    throw new Error(`firestore_${code}:${detail}`);
  }
  const body = JSON.parse(response.getContentText());
  return decodeMap_(body.fields || {});
}

function decodeMap_(fields) {
  const out = {};
  Object.keys(fields || {}).forEach(k => out[k] = decodeValue_(fields[k]));
  return out;
}

function decodeValue_(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue_);
  if ('mapValue' in v) return decodeMap_(v.mapValue.fields || {});
  return null;
}

function serviceRange_(b) {
  const start = b.preferredTime || '—';
  const mins = Number(b.actualDurationMinutes || b.durationMinutes || 0);
  return mins ? `${start}–${addMinutes_(start, mins)}` : start;
}

function addMinutes_(time, amount) {
  const p = String(time || '').split(':').map(Number);
  if (p.length !== 2 || !isFinite(p[0]) || !isFinite(p[1])) return '—';
  const total = p[0]*60+p[1]+Number(amount||0);
  return `${String(Math.floor(total/60)%24).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;
}

function displayDate_(value) {
  const raw = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw.replace(/-/g, '/') : (raw || '—');
}

function rejectionText_(b) {
  const code = b.rejectionReasonCode || 'other';
  if (code === 'conflict') return '目前該時段已有安排，這次無法接受此預約。';
  if (code === 'reschedule') return '目前需要調整預約時間，請重新選擇其他可預約時段。';
  if (code === 'deposit_timeout') return '因為付款期限內沒有收到定金，這筆預約已自動取消，時段也已釋出。如果還想預約，歡迎重新選擇時段。';
  if (code === 'safety_or_fit') return '很抱歉，本次預約目前無法受理。如有需要，請直接與77waxing聯繫。';
  return b.rejectionPublicReason || '很抱歉，本次預約目前無法受理。';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
