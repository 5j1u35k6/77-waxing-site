const PROJECT_ID = 'waxing-86909';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const STORE_EMAIL = '77waxing.mail@gmail.com';
const SCRIPT_VERSION = '2026-10-26-platform-bugs';
const WEBSITE_URL = 'https://5j1u35k6.github.io/77-waxing-site/';
const SHOP_URL = 'https://5j1u35k6.github.io/77select/';
const EMAIL_FOOTER_IMAGE = 'https://5j1u35k6.github.io/77-waxing-site/assets/email-footer-77waxing-v25.jpg?v=20260911-0035';

function senderStatus_() {
  const effectiveEmail = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  let aliases = [];
  try {
    if (effectiveEmail !== STORE_EMAIL.toLowerCase()) {
      aliases = GmailApp.getAliases().map(v => String(v || '').trim().toLowerCase()).filter(Boolean);
    }
  } catch (err) {
    aliases = [];
  }
  const target = STORE_EMAIL.toLowerCase();
  return {
    effectiveEmail,
    aliases,
    canSendAsStore: !effectiveEmail || effectiveEmail === target || aliases.includes(target),
  };
}

function senderOptions_() {
  const status = senderStatus_();
  const target = STORE_EMAIL.toLowerCase();
  if (status.effectiveEmail && status.effectiveEmail !== target && !status.aliases.includes(target)) {
    throw new Error(`WRONG_GAS_SENDER:${status.effectiveEmail}. Please deploy/authorize this Apps Script as ${STORE_EMAIL}.`);
  }
  const options = {
    name: '77waxing',
    replyTo: STORE_EMAIL,
  };
  if (status.effectiveEmail !== target && status.aliases.includes(target)) {
    options.from = STORE_EMAIL;
  }
  return options;
}

function doGet(e) {
  // Preserve the existing production LINE Login / OAuth GET routes.
  if (typeof routeLineAuthGet_ === 'function') {
    const lineResponse = routeLineAuthGet_(e);
    if (lineResponse) return lineResponse;
  }
  const sender = senderStatus_();
  return json_({
    ok: true,
    service: '77waxing-email',
    version: SCRIPT_VERSION,
    serviceCareVersion: globalThis.WaxingServiceCare?.version || null,
    storeEmail: STORE_EMAIL,
    effectiveSender: sender.effectiveEmail || null,
    canSendAsStore: sender.canSendAsStore,
    remainingDailyQuota: MailApp.getRemainingDailyQuota(),
  });
}

function testSelfEmail() {
  send_(
    STORE_EMAIL,
    '77waxing｜Email 系統測試成功',
    shell_('Email 系統測試成功', '<p>如果你收到這封信，代表 Google Apps Script 已使用 77waxing 店家信箱寄信。</p>')
  );
  return `sent:${STORE_EMAIL}`;
}

function testFooterInline() {
  send_(
    STORE_EMAIL,
    '77waxing｜Footer v25 手機 Gmail 正文圖片測試',
    shell_('Footer v25 手機 Gmail 正文圖片測試', '<p>這版改回公開 HTTPS 圖片，維持高解析來源，不使用 CID/附件 MIME，避免手機 Gmail 顯示附件卡片。</p>')
  );
  return `footer-body-image-v25-sent:${STORE_EMAIL}`;
}

function debugFooterAsset() {
  const result = {
    mode: 'public-https-body-image-v25',
    hasInlineImage: false,
    imageUrl: EMAIL_FOOTER_IMAGE,
    version: SCRIPT_VERSION,
  };
  console.log(JSON.stringify(result));
  return result;
}

function doPost(e) {
  const started = Date.now();
  let requestKind = 'booking_email';
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const recordAction = String(payload.action || '');
    requestKind = ['record_create','record_submit','record_upload','record_list','record_download','record_scan','record_close'].includes(recordAction) ? recordAction : recordAction.startsWith('identity_') || recordAction === 'line_link_prepare' ? 'identity' : payload.kind === 'shop_order' ? 'shop_email' : 'booking_email';
    if (typeof routeIdentityLinkPost_ === 'function') {
      const identityResponse = routeIdentityLinkPost_(payload);
      if (identityResponse) return identityResponse;
    }
    if (typeof routeCustomerRecordsPost_ === 'function') {
      const recordResponse = routeCustomerRecordsPost_(payload);
      if (recordResponse) return recordResponse;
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
  console.log(JSON.stringify({ event: 'email_request', bookingId, hasToken: Boolean(idToken), version: SCRIPT_VERSION }));
  if (!bookingId || !idToken) return json_({ ok:false, error:'missing_data', version:SCRIPT_VERSION });

  const [booking, settingsDoc] = fetchDocs_([
    {path:`bookings/${encodeURIComponent(bookingId)}`, allowMissing:false},
    {path:'settings/general', allowMissing:true},
  ], idToken);
  const settings = settingsDoc || {};
  if (!booking) return json_({ ok:false, error:'booking_not_found', version:SCRIPT_VERSION });

  const key = dispatchKey_(bookingId, booking.status);
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(key) === '1') return json_({ ok:true, duplicate:true, version:SCRIPT_VERSION });

  const emailSent = sendForStatus_(booking, settings, key);
  const lineSent = typeof lineNotifyBooking_ === 'function' ? lineNotifyBooking_(booking, settings, key) : false;
  const sent = emailSent || lineSent;
  if (sent) props.setProperty(key, '1');
  console.log(JSON.stringify({ event: 'email_result', bookingId, status: booking.status, sent }));
  return json_({ ok:true, sent, status:booking.status, version:SCRIPT_VERSION });
}

function handleShopOrderPost_(payload) {
  const orderId = String(payload.orderId || '').trim();
  const idToken = String(payload.idToken || '').trim();
  console.log(JSON.stringify({ event:'shop_email_request', orderId, hasToken:Boolean(idToken), version:SCRIPT_VERSION }));
  if (!orderId || !idToken) return json_({ ok:false, error:'missing_shop_data', version:SCRIPT_VERSION });

  const [order, settingsDoc] = fetchDocs_([
    {path:`shopOrders/${encodeURIComponent(orderId)}`, allowMissing:false},
    {path:'shopSettings/public', allowMissing:true},
  ], idToken);
  const settings = settingsDoc || {};
  if (!order) return json_({ ok:false, error:'shop_order_not_found', version:SCRIPT_VERSION });

  const key = shopDispatchKey_(orderId, order.status);
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(key) === '1') return json_({ ok:true, duplicate:true, kind:'shop_order', version:SCRIPT_VERSION });

  const sent = sendShopOrderForStatus_(order, settings, key);
  if (sent) props.setProperty(key, '1');
  console.log(JSON.stringify({ event:'shop_email_result', orderId, status:order.status, sent }));
  return json_({ ok:true, sent, kind:'shop_order', status:order.status, version:SCRIPT_VERSION });
}

function dispatchKey_(bookingId, status) {
  if (status === 'pending_confirmation') return `sent:${bookingId}:created`;
  if (status === 'pending_payment') return `sent:${bookingId}:pending_payment`;
  if (status === 'confirmed') return `sent:${bookingId}:confirmed`;
  if (status === 'cancelled') return `sent:${bookingId}:cancelled`;
  return `sent:${bookingId}:${status || 'unknown'}`;
}

function shopDispatchKey_(orderId, status) {
  return `shop-sent:${orderId}:${status || 'unknown'}`;
}

function sendForStatus_(b, s, dispatchKey) {
  const rawCustomerEmail = String(b.customerEmail || '').trim();
  // 預約已不收集 Email；相容用的佔位信箱 no-email@77waxing.invalid 視為沒有信箱。
  const customerEmail = rawCustomerEmail.toLowerCase() === 'no-email@77waxing.invalid' ? '' : rawCustomerEmail;
  const storeEmail = String(s.storeEmail || STORE_EMAIL).trim() || STORE_EMAIL;
  const status = String(b.status || '');
  const customerName = String(b.customerName || '顧客').trim() || '顧客';
  let sent = false;

  if (status === 'pending_confirmation') {
    if (customerEmail) {
      const title = `您好 ${customerName}，已收到你的預約`;
      const body = `<p>你的預約需求已送出，這是您這次的預約明細。</p>
        ${bookingInfo_(b)}
        ${bookingCareBefore_(b)}
        <p>77waxing確認完成後，我們會再寄一封 Email 通知你。</p>
        <p>若預約資訊需要調整，也可以直接與 77waxing 聯繫。</p>`;
      sendNotice_(dispatchKey, 'customer', customerEmail, '77waxing｜已收到你的預約需求', shell_(title, body));
      sent = true;
    }
    if (storeEmail) {
      sendNotice_(dispatchKey, 'store', storeEmail, `新預約待確認｜${b.customerName || '未命名'}｜${b.preferredDate || ''} ${b.preferredTime || ''}`, shell_('有新的預約需求', `${bookingTable_(b)}<table style="border-collapse:collapse;margin:16px 0">${line_('手機', b.customerPhone || '—')}</table><p>請至管理後台確認預約。</p>`));
      sent = true;
    }
    return sent;
  }

  if (!customerEmail) return false;

  if (status === 'pending_payment') {
    const amount = b.depositAmount ? `NT$${esc_(b.depositAmount)}` : 'NT$—';
    const qr = s.depositQrUrl
      ? `<div style="margin:20px 0"><p style="margin:0 0 12px"><b>請完成定金：${amount}</b></p><img src="${esc_(s.depositQrUrl)}" alt="定金 QR Code" style="display:block;max-width:240px;width:100%;height:auto;border-radius:12px"></div>`
      : `<p><b>請完成定金：${amount}</b></p>`;
    const title = `您好 ${customerName}，你的預約可安排｜待付定金`;
    const body = `<p>77waxing已確認可以安排這次預約，請依下方資訊完成定金付款。</p>
      ${bookingInfo_(b)}
      ${qr}
      ${bookingCareBefore_(b)}`;
    sendNotice_(dispatchKey, 'customer', customerEmail, '77waxing｜預約已確認，請完成定金付款', shell_(title, body));
    return true;
  }

  if (status === 'confirmed') {
    const title = `您好 ${customerName}，預約已確認`;
    const depositNotice = b.paymentStatus === 'paid'
      ? '已收到你的定金。'
      : b.depositRequired === false ? '不需付定金。' : '如有付款相關問題，請與我們聯繫。';
    const body = `<p>77waxing已確認可以安排這次預約，${depositNotice}</p>
      ${bookingInfo_(b)}
      ${bookingCareBefore_(b)}
      <p>好期待到時見到你呀 ♡</p>`;
    sendNotice_(dispatchKey, 'customer', customerEmail, '77waxing｜預約已確認', shell_(title, body));
    return true;
  }

  if (status === 'cancelled' && b.rejectionReasonCode) {
    const title = `您好 ${customerName}，這次預約無法安排`;
    const body = `<p>${esc_(rejectionText_(b))}</p>
      ${bookingInfo_(b)}
      <p>多謝你嘅理解。</p>`;
    sendNotice_(dispatchKey, 'customer', customerEmail, '77waxing｜預約安排通知', shell_(title, body));
    return true;
  }

  return false;
}

function sendShopOrderForStatus_(o, s, dispatchKey) {
  const customerEmail = String(o.email || '').trim();
  const storeEmail = String(s.storeEmail || STORE_EMAIL).trim() || STORE_EMAIL;
  const customerName = String(o.customerName || '顧客').trim() || '顧客';
  const orderNo = String(o.orderNo || '').trim() || '未編號訂單';
  const status = String(o.status || 'pending');
  const items = Array.isArray(o.items) ? o.items : [];
  const itemCount = items.filter(item => !item.isGift).reduce((sum, item) => sum + Math.max(0, Number(item.quantity || 0)), 0);
  const pricing = shopPricing_(o);
  const itemText = shopItemsText_(o);
  const delivery = shopDeliveryText_(o.deliveryMethod);
  const payment = shopPaymentText_(o.paymentMethod);
  const storeInfo = String(o.storeInfo || '').trim() || '—';
  const note = String(o.note || '').trim() || '—';
  let sent = false;

  if (status === 'pending') {
    if (customerEmail) {
      const customerText = `${customerName} 您好，\n\n謝謝你訂購77 Select商品\n已經收到你的訂單，目前狀態為「待接單」。\n77 Select 確認後，會再寄一封 Email 通知你訂單已接單。\n\n────────────────────\n\n訂單編號 ${orderNo}\n\n訂購商品\n${itemText}\n\n商品小計        NT$${shopNumber_(pricing.subtotal)}\n活動折扣       -NT$${shopNumber_(pricing.discount)}\n運費            NT$${shopNumber_(pricing.shippingFee)}\n────────────────────\n訂單總計        NT$${shopNumber_(pricing.total)}\n\n取貨方式 ${delivery}\n付款方式 ${payment}\n${o.storeInfo ? storeInfo : ''}\n\n────────────────────\n\n之後只要訂單狀態更新，我們也會透過 Email 通知你。\n若訂單資料有需要修改，請直接與 77 Select 聯絡。\n\n\n77Select`;
      sendNotice_(dispatchKey, 'customer', customerEmail, '77 Select｜我們已收到你的訂單｜目前狀態「待接單」', shopShell_(customerText));
      sent = true;
    }
    if (storeEmail) {
      const storeText = `收到一筆新的產品訂單。\n\n訂單編號 ${orderNo}\n\n客人資料\n姓名：${customerName}\n電話：${String(o.phone || '').trim() || '—'}\nEmail：${customerEmail || '—'}\n\n訂購商品\n${itemText}\n\n商品小計：NT$${shopNumber_(pricing.subtotal)}\n活動折扣：-NT$${shopNumber_(pricing.discount)}\n運費：NT$${shopNumber_(pricing.shippingFee)}\n訂單總計：NT$${shopNumber_(pricing.total)}\n\n配送方式\n${delivery}\n\n付款方式\n${payment}\n\n門市資訊\n${storeInfo}\n\n客人備註\n${note}\n\n────────────────────\n\n請至 77select 商店管理後台確認訂單。`;
      sendNotice_(dispatchKey, 'store', storeEmail, `【77select 新訂單】｜${customerName}｜商品${itemCount}件`, shopShell_(storeText));
      sent = true;
    }
    return sent;
  }

  if (!customerEmail) return false;

  if (status === 'confirmed') {
    const text = `${customerName} 您好，\n\n你的訂單已由 77 Select 接單。\n\n我們已確認訂單內容，\n接下來將開始處理你的商品。\n\n訂單編號：${orderNo}\n\n目前狀態：已接單\n\n商品準備完成後，\n我們會再透過 Email 通知你。\n\n77 Select`;
    sendNotice_(dispatchKey, 'customer', customerEmail, '77 Select｜你的訂單進度已更新｜目前狀態「已接單」', shopShell_(text));
    return true;
  }
  if (status === 'packing') {
    const text = `${customerName} 您好，\n\n你的訂單目前正在準備中。\n\n訂單編號：${orderNo}\n\n目前狀態：處理中\n\n商品準備完成後，\n我們會再寄 Email 通知你。\n\n77 Select`;
    sendNotice_(dispatchKey, 'customer', customerEmail, '77 Select｜你的訂單進度已更新｜目前狀態「處理中」', shopShell_(text));
    return true;
  }
  if (status === 'ready') {
    const pickupInfo = String(o.storeInfo || '').trim() || String(s.pickupNote || '').trim() || '—';
    const text = `${customerName} 您好，\n\n你的訂單已經準備完成 🤎\n\n訂單編號：${orderNo}\n\n目前狀態：已準備完成・待取貨\n\n取貨方式：\n${delivery}\n\n${pickupInfo}\n\n請依照約定方式完成取貨。\n\n謝謝你本次向我們訂購，希望很快能再次為你服務。\n77 Select`;
    sendNotice_(dispatchKey, 'customer', customerEmail, '77 Select｜你的訂單進度已更新｜目前狀態「已準備完成・待取貨」', shopShell_(text));
    return true;
  }
  if (status === 'shipped') {
    const tracking = o.trackingNumber ? `<p><b>物流編號：${esc_(o.trackingNumber)}</b></p>` : '';
    sendNotice_(dispatchKey, 'customer', customerEmail, `77 Select｜產品訂單已出貨 ${orderNo}`, shopHtmlShell_(`您好 ${customerName}，訂單已出貨`, `<p>你的商品已交付物流處理。</p>${shopOrderInfo_(o)}${tracking}`));
    return true;
  }
  if (status === 'completed') {
    sendNotice_(dispatchKey, 'customer', customerEmail, `77 Select｜產品訂單已完成 ${orderNo}`, shopHtmlShell_(`您好 ${customerName}，訂單已完成`, `<p>這筆產品訂單已完成，謝謝你的訂購。</p>${shopOrderInfo_(o)}<p><a href="${SHOP_URL}" style="color:#8b7355">回到 77 Select 商店</a></p>`));
    return true;
  }
  if (status === 'cancelled') {
    const cancellationReason = String(o.cancellationReason || o.cancelReason || '').trim() || '未提供';
    const text = `${customerName} 您好，\n\n你的這筆訂單已取消。\n\n訂單編號：${orderNo}\n\n目前狀態：已取消\n\n取消原因：\n${cancellationReason}\n\n如果對取消原因有疑問，\n或希望重新訂購，\n歡迎直接與 77 Select 聯絡。\n\n77 Select`;
    sendNotice_(dispatchKey, 'customer', customerEmail, '77 Select｜你的訂單進度已更新｜目前狀態「訂單取消通知」', shopShell_(text));
    return true;
  }
  return false;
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

function shopShell_(text) {
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC',sans-serif;color:#3a3836;max-width:680px;margin:auto;line-height:1.75">
    <div style="padding:30px 24px 0">
      <div style="font-family:Georgia,serif;font-size:28px;margin-bottom:22px"><b style="color:#c5a070">77</b> Select</div>
      <div style="font-size:15px;line-height:1.85;white-space:pre-line">${esc_(text)}</div>
    </div>
    <div style="margin:18px 0 0;padding:0;line-height:0;font-size:0">${footerHtml_()}</div>
  </div>`;
}

function shopHtmlShell_(title, body) {
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC',sans-serif;color:#3a3836;max-width:680px;margin:auto;line-height:1.75">
    <div style="padding:30px 24px 0">
      <div style="font-family:Georgia,serif;font-size:28px;margin-bottom:22px"><b style="color:#c5a070">77</b> Select</div>
      <h2 style="font-size:20px;line-height:1.5;margin:0 0 18px">${esc_(title)}</h2>
      ${body}
    </div>
    <div style="margin:18px 0 0;padding:0;line-height:0;font-size:0">${footerHtml_()}</div>
  </div>`;
}

function shopOrderInfo_(o) {
  const items = Array.isArray(o.items) ? o.items : [];
  const itemRows = items.map(item => {
    const qty = Number(item.quantity || 0);
    const price = Number(item.unitPrice || 0);
    const spec = [item.variantName, item.capacity].map(v => String(v || '').trim()).filter(Boolean).join('｜');
    const label = `${item.name || '商品'}${spec ? `｜${spec}` : ''}`;
    return `<tr><td style="padding:7px 12px 7px 0;border-bottom:1px solid #eee">${esc_(label)} × ${qty}</td><td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right">NT$${esc_(price * qty)}</td></tr>`;
  }).join('');
  return `<div style="margin:22px 0;padding:18px 20px;background:#f9f6f0;border-radius:14px">
    <div style="font-size:13px;font-weight:700;letter-spacing:.08em;margin-bottom:12px">訂單資訊</div>
    ${infoLine_('訂單', o.orderNo || '—')}
    ${infoLine_('交付', shopDeliveryText_(o.deliveryMethod))}
    ${o.storeInfo ? infoLine_('門市', o.storeInfo) : ''}
    ${infoLine_('付款', shopPaymentText_(o.paymentMethod))}
    <table style="width:100%;border-collapse:collapse;margin:14px 0">${itemRows || '<tr><td>—</td></tr>'}</table>
    <div style="text-align:right;font-size:17px;font-weight:700">總計 NT$${esc_(Number(o.total || 0))}</div>
  </div>`;
}

function shopDeliveryText_(value) {
  if (value === 'pickup') return '工作室自取';
  if (value === '7-11') return '7-11 店到店';
  if (value === 'family') return '全家店到店';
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

function footerHtml_() {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;border-spacing:0;margin:0;padding:0">
    <tr>
      <td width="100%" style="width:100%;padding:0;margin:0;border:0;line-height:0;font-size:0">
        <a href="${WEBSITE_URL}" target="_blank" aria-label="前往 77waxing 官方網站" style="display:block;width:100%;padding:0;margin:0;border:0;text-decoration:none;line-height:0;font-size:0">
          <img src="${EMAIL_FOOTER_IMAGE}" width="680" alt="77waxing｜把第一次的緊張，交給77的細心與溫柔。" style="display:block;width:100%;max-width:680px;height:auto;margin:0;padding:0;border:0;border-radius:14px;line-height:0;font-size:0">
        </a>
      </td>
    </tr>
  </table>`;
}

// Claim only one recipient at a time; slow Gmail work runs outside the shared lock.
// Keep each delivered recipient when a later recipient fails and the request retries.
function sendNotice_(dispatchKey, audience, to, subject, html) {
  if (!dispatchKey) return send_(to, subject, html);
  const key = `${dispatchKey}:recipient:${audience}`;
  const props = PropertiesService.getScriptProperties();
  const lease = JSON.stringify({ nonce:Utilities.getUuid(), expiresAt:Date.now() + 7*60*1000 });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1500)) throw new Error('email_busy');
  try {
    const current = props.getProperty(key);
    if (current === '1') return;
    if (current) {
      let pending;
      try { pending = JSON.parse(current); } catch (_) {}
      if (pending && pending.expiresAt > Date.now()) throw new Error('email_busy');
    }
    props.setProperty(key, lease);
  } finally { lock.releaseLock(); }
  try {
    send_(to, subject, html);
    props.setProperty(key, '1');
  } catch (error) {
    if (props.getProperty(key) === lease) props.deleteProperty(key);
    throw error;
  }
}

function send_(to, subject, html) {
  const options = senderOptions_();
  options.htmlBody = html;
  GmailApp.sendEmail(to, subject, htmlToText_(html), options);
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

function bookingInfo_(b) {
  return `<div style="margin:22px 0;padding:18px 20px;background:#f9f6f0;border-radius:14px">
    <div style="font-size:13px;font-weight:700;letter-spacing:.08em;margin-bottom:12px">預約資訊</div>
    ${infoLine_('日期', displayDate_(b.preferredDate))}
    ${infoLine_('時間', serviceRange_(b))}
    ${infoLine_('項目', String(b.serviceName || '—').replace(/\u64a5筋/g, '鬆筋'))}
    ${infoLine_('姓名', b.customerName || '—')}
  </div>`;
}

function bookingCareBefore_(booking) {
  const care = globalThis.WaxingServiceCare;
  const guides = care.forBooking(booking);
  return `<div style="margin:24px 0;padding:18px 20px;border:1px solid #dbc7af;border-radius:14px;background:#fbf4e8;color:#44362b"><h2 style="font-size:20px;margin:0 0 14px">施作前注意事項</h2>${guides.map(guide => `<h3 style="font-size:16px">${esc_(guide.title)}</h3><ul style="padding-left:22px">${guide.before.map(text => `<li style="margin:8px 0;line-height:1.8">${esc_(text)}</li>`).join('')}</ul>`).join('')}<p style="font-size:12px;line-height:1.8;color:#776654">${esc_(care.safety)}</p><p><a href="${WEBSITE_URL}services/" style="color:#765137">檢視完整施作前、中、後注意事項</a></p></div>`;
}

function infoLine_(label, value) {
  return `<div style="margin:7px 0;line-height:1.7"><span style="display:inline-block;min-width:52px;color:#777">${esc_(label)}｜</span><span>${esc_(value)}</span></div>`;
}

function bookingTable_(b) {
  return `<table style="border-collapse:collapse;margin:16px 0">${line_('日期', b.preferredDate || '—')}${line_('時間', serviceRange_(b))}${line_('服務', String(b.serviceName || '—').replace(/\u64a5筋/g, '鬆筋'))}${line_('姓名', b.customerName || '—')}</table>`;
}

function rejectionText_(b) {
  const code = b.rejectionReasonCode || 'other';
  if (code === 'conflict') return '目前該時段已有安排，這次無法接受此預約。';
  if (code === 'reschedule') return '目前需要調整預約時間，請重新選擇其他可預約時段。';
  if (code === 'safety_or_fit') return '很抱歉，本次預約目前無法受理。如有需要，請直接與77waxing聯繫。';
  return b.rejectionPublicReason || '很抱歉，本次預約目前無法受理。';
}

function line_(label, value) {
  return `<tr><td style="padding:6px 12px 6px 0;color:#777">${esc_(label)}</td><td style="padding:6px 0;font-weight:600">${esc_(value)}</td></tr>`;
}

function shell_(title, body) {
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC',sans-serif;color:#3a3836;max-width:680px;margin:auto;line-height:1.75">
    <div style="padding:30px 24px 0">
      <div style="font-family:Georgia,serif;font-size:28px;margin-bottom:22px"><b style="color:#c5a070">77</b>waxing</div>
      <h2 style="font-size:20px;line-height:1.5;margin:0 0 18px">${esc_(title)}</h2>
      ${body}
    </div>
    <div style="margin:18px 0 0;padding:0;line-height:0;font-size:0">${footerHtml_()}</div>
  </div>`;
}

function htmlToText_(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function esc_(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
