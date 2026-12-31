// 77select 訂單：店家在 LINE 卡片上直接處理（2026-12-22 起），不用進商店後台。
// 規則照 77select 後台搬過來（admin-order-variants.js、admin.js、store/pricing.js），改那邊時這裡要一起改：
//   confirm（接單）：待接單 → 已接單；重新核對規格、價格、促銷與贈品點數，扣庫存（組合扣裡面的單品）。
//   packing（處理中）：已接單 → 處理中
//   ready（待取貨）／ship（出貨）：處理中 → 已準備完成・待取貨（自取）／已出貨（物流編號請到後台補）
//   complete（完成）：待取貨／已出貨 → 已完成
//   cancel（取消）：未完成的訂單 → 已取消（附原因），已扣的庫存照接單時記錄的內容加回。
// 所有寫入用 Firestore commit 一次送出，並以每份文件的 updateTime 當前提：後台同時改了就不會蓋掉。
// 改完狀態用跟後台一樣的方式通知顧客與其他管理員。只有店家收件人能按。
const SHOP_ACTIONS = {
  confirm:{ label:'接單', from:['pending'] },
  packing:{ label:'處理中', from:['confirmed'], to:'packing' },
  ready:{ label:'已準備完成・待取貨', from:['packing'], to:'ready' },
  ship:{ label:'出貨', from:['packing'], to:'shipped' },
  complete:{ label:'完成', from:['ready', 'shipped'], to:'completed' },
  cancel:{ label:'取消訂單', from:['pending', 'confirmed', 'packing', 'ready', 'shipped'] },
};
const SHOP_CANCEL_REASONS = {
  stock:'商品暫時缺貨',
  customer:'顧客要求取消',
  contact:'無法聯繫顧客',
};
const SHOP_STATUS_TEXT = { pending:'待接單', confirmed:'已接單', packing:'處理中', ready:'已準備完成・待取貨', shipped:'已出貨', completed:'已完成', cancelled:'已取消' };
const SHOP_DEFAULT_POINT_PRICE = 1380;
const shopInt_ = value => Math.max(0, Math.round(Number(value) || 0));

// ---------- 卡片 ----------
// Flex 單段文字最多 2000 字，超過 LINE 會整則退回，所以先截斷。
function lineShopOrderCard_(o, title, warning) {
  return {
    type:'flex',
    altText:`${title || '77select 新訂單'}：${o.customerName || '未命名'} ${o.orderNo || ''}`.trim(),
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'md', contents:[
        { type:'text', text:title || '77select 新訂單', weight:'bold', size:'xl', wrap:true },
        { type:'text', text:lineShopDetailText_(o).slice(0, 1990), wrap:true, size:'sm' },
      ].concat(warning ? [{ type:'text', text:warning, wrap:true, size:'sm', weight:'bold', color:'#B3261E' }] : []) },
      footer:{ type:'box', layout:'vertical', spacing:'sm', contents:lineShopNextButtons_(o).concat([
        { type:'button', style:'link', height:'sm', action:{ type:'uri', label:'開啟商店後台', uri:`${SHOP_URL}admin.html` } },
      ]) },
    },
  };
}

function lineShopDetailText_(o) {
  const note = String(o.note || '').trim();
  return [
    `狀態：${SHOP_STATUS_TEXT[o.status] || o.status || '—'}`,
    o.status === 'cancelled' ? `取消原因：${shopCancelReason_(o)}` : '',
    `姓名：${o.customerName || '未命名'}`,
    `電話：${o.phone || '—'}`,
    lineShopSummary_(o),
    note ? `備註：${note.slice(0, 500)}` : '',
  ].filter(Boolean).join('\n');
}

// 依目前狀態給下一步的按鈕（跟後台訂單列表的操作按鈕一樣）。
function lineShopNextButtons_(o) {
  const status = String(o.status || 'pending');
  const next = [];
  if (status === 'pending') next.push('confirm');
  if (status === 'confirmed') next.push('packing');
  if (status === 'packing') next.push(o.deliveryMethod === 'pickup' ? 'ready' : 'ship');
  if (status === 'ready' || status === 'shipped') next.push('complete');
  const buttons = next.map(action => lineShopButton_(o, action, SHOP_ACTIONS[action].label, 'primary', '#06C755'));
  if (SHOP_ACTIONS.cancel.from.indexOf(status) >= 0) buttons.push(lineShopButton_(o, 'reject', '取消訂單', 'secondary'));
  return buttons;
}

function lineShopButton_(o, action, label, style, color, extra) {
  const button = { type:'button', style, height:'sm', action:{ type:'postback', label, displayText:label, data:`a=shop&do=${action}&o=${encodeURIComponent(o.id)}${extra || ''}` } };
  if (color) button.color = color;
  return button;
}

function lineShopReasonCard_(o) {
  return {
    type:'flex',
    altText:'請選擇取消原因',
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'sm', contents:[
        { type:'text', text:'選擇取消原因', weight:'bold', size:'lg' },
        { type:'text', text:`${o.customerName || '未命名'}｜${o.orderNo || ''}\n顧客會在訂單頁和 LINE 通知看到這個原因。`, wrap:true, size:'sm' },
      ] },
      footer:{ type:'box', layout:'vertical', spacing:'sm', contents:Object.keys(SHOP_CANCEL_REASONS).map(code =>
        lineShopButton_(o, 'cancel', SHOP_CANCEL_REASONS[code], 'secondary', '', `&r=${code}`)
      ).concat([{ type:'button', style:'link', height:'sm', action:{ type:'uri', label:'其他原因（到後台填寫）', uri:`${SHOP_URL}admin.html` } }]) },
    },
  };
}

// ---------- 按鈕處理 ----------
function lineShopActionPostback_(event, userId, data, token) {
  if (lineStoreUserIds_().indexOf(userId) < 0) return lineReply_(event.replyToken, '只有店家可以操作這張卡片。', token);
  const raw = shopDocRaw_('shopOrders', data.o);
  if (!raw) return lineReply_(event.replyToken, '找不到這筆訂單，可能已被刪除。', token);
  const order = Object.assign({ id:data.o }, identityDecodeMap_(raw.fields || {}));
  const status = String(order.status || 'pending');
  if (data.do === 'reject') {
    if (SHOP_ACTIONS.cancel.from.indexOf(status) < 0) return lineReply_(event.replyToken, lineShopDoneText_(order), token);
    return lineReply_(event.replyToken, lineShopReasonCard_(order), token);
  }
  const action = SHOP_ACTIONS[data.do];
  if (!action) return;
  if (action.from.indexOf(status) < 0) return lineReply_(event.replyToken, lineShopDoneText_(order), token);
  if (data.do === 'cancel' && !SHOP_CANCEL_REASONS[data.r]) return;
  let updated;
  try {
    updated = shopApplyAction_(raw, order, data.do, data.do === 'cancel' ? SHOP_CANCEL_REASONS[data.r] : '', userId);
  } catch (error) {
    const message = String(error && error.message || error);
    console.warn(JSON.stringify({ event:'line_shop_action_failed', orderId:order.id, action:data.do, message }));
    const conflict = /^shop_commit_(400|409|412)/.test(message) || message.indexOf('FAILED_PRECONDITION') >= 0;
    return lineReply_(event.replyToken, conflict ? '剛好有人同時修改了這筆訂單或商品庫存，請再按一次或到後台確認。' : `沒有成功：${message}\n請到商店後台處理。`, token);
  }
  const settings = identityAdminGetDoc_('shopSettings', 'public') || {};
  const key = shopDispatchKey_(order.id, updated.status);
  const props = PropertiesService.getScriptProperties();
  const result = lineNotifyShopOrder_(updated, settings, key, userId);
  if (result.done) props.setProperty(key, '1');
  const tail = result.customer ? '已用 LINE 通知顧客。' : '顧客沒有收到 LINE 通知，請自行聯絡。';
  if (data.do === 'cancel') return lineReply_(event.replyToken, `已取消（${SHOP_CANCEL_REASONS[data.r]}）\n${updated.customerName || '顧客'}｜${updated.orderNo || ''}\n${tail}`, token);
  const extra = data.do === 'ship' ? '\n物流編號請到商店後台補上。' : '';
  return lineReply_(event.replyToken, [
    { type:'text', text:`${SHOP_STATUS_TEXT[updated.status] || updated.status} ✓ ${tail}${extra}` },
    lineShopOrderCard_(updated, '77select 訂單'),
  ], token);
}

function lineShopDoneText_(o) {
  return `這筆訂單已經處理過了，目前狀態：${SHOP_STATUS_TEXT[o.status] || o.status || '—'}。`;
}

function shopDocRaw_(collectionId, id) {
  const response = identityAdminFetch_(`${FIRESTORE_ADMIN_BASE}/${encodeURIComponent(collectionId)}/${encodeURIComponent(id)}`, { method:'get' });
  const code = response.getResponseCode();
  if (code === 404) return null;
  if (code !== 200) throw new Error(`firestore_admin_get_${code}`);
  return JSON.parse(response.getContentText() || '{}');
}

function shopApplyAction_(raw, order, action, reason, staffUserId) {
  const stamp = new Date().toISOString();
  const writes = [];
  let updates;
  if (action === 'confirm') {
    updates = shopConfirmOrder_(order, writes);
  } else if (action === 'cancel') {
    updates = shopCancelOrder_(order, reason, writes);
  } else {
    updates = { status:SHOP_ACTIONS[action].to };
  }
  writes.push(shopUpdateWrite_(raw, Object.assign({}, updates, { updatedAt:{ __timestamp:stamp } })));
  writes.push({ update:{ name:`${shopDocsRoot_()}/shopAuditLogs/line_${Utilities.getUuid()}`, fields:shopEncodeFields_({
    adminUid:`line_${staffUserId}`, action:`order_${action}_line`, targetId:order.id, detail:String(reason || '').slice(0, 1000), createdAt:{ __timestamp:stamp },
  }) }, currentDocument:{ exists:false } });
  shopCommit_(writes);
  console.log(JSON.stringify({ event:'line_shop_action', orderId:order.id, action, status:updates.status }));
  return Object.assign({}, order, updates);
}

function shopDocsRoot_() {
  return `projects/${IDENTITY_PROJECT_ID}/databases/(default)/documents`;
}

// { __timestamp:iso } 會寫成 Firestore 時間戳記，其他照 identityEncodeValue_。
function shopEncodeFields_(data) {
  const fields = {};
  Object.keys(data).forEach(key => {
    const value = data[key];
    fields[key] = value && typeof value === 'object' && value.__timestamp ? { timestampValue:value.__timestamp } : identityEncodeValue_(value);
  });
  return fields;
}

function shopUpdateWrite_(raw, data) {
  return {
    update:{ name:raw.name, fields:shopEncodeFields_(data) },
    updateMask:{ fieldPaths:Object.keys(data) },
    currentDocument:{ updateTime:raw.updateTime },
  };
}

function shopCommit_(writes) {
  const response = identityAdminFetch_(`${FIRESTORE_ADMIN_BASE}:commit`, { method:'post', contentType:'application/json', payload:JSON.stringify({ writes }) });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) throw new Error(`shop_commit_${code}:${response.getContentText().slice(0, 300)}`);
}

// ---------- 商品與庫存（admin-order-variants.js） ----------
function shopAdminVariants_(product) {
  if (!Array.isArray(product.variants) || !product.variants.length) return [];
  return product.variants.map((variant, index) => {
    const v = Object.assign({}, variant);
    v.id = String(variant.id || `variant-${index + 1}`);
    v.name = String(variant.name || variant.label || `規格 ${index + 1}`);
    v.capacity = String(variant.capacity || variant.size || '');
    v.priceTWD = shopInt_(shopFirst_(variant.priceTWD, variant.priceTW, variant.price, product.price, 0));
    v.priceHKD = shopInt_(shopFirst_(variant.priceHKD, variant.priceHK, product.priceHKD, 0));
    v.stock = shopInt_(shopFirst_(variant.stock, 0));
    v.bulkMinQty = shopInt_(shopFirst_(variant.bulkMinQty, variant.quantityDiscountMin, 0));
    v.bulkPriceTWD = shopInt_(shopFirst_(variant.bulkPriceTWD, variant.quantityDiscountTWD, 0));
    v.bulkPriceHKD = shopInt_(shopFirst_(variant.bulkPriceHKD, variant.quantityDiscountHKD, 0));
    return v;
  });
}

// 跟 JS 的 ?? 一樣：取第一個不是 null／undefined 的值。
function shopFirst_() {
  for (let i = 0; i < arguments.length; i++) if (arguments[i] !== null && arguments[i] !== undefined) return arguments[i];
  return undefined;
}

function shopLoadProducts_(productMap, ids, required) {
  const fresh = Array.from(new Set(ids.filter(id => id && !productMap.has(id))));
  fresh.forEach(productId => {
    const raw = shopDocRaw_('shopProducts', productId);
    if (!raw) { if (required) throw new Error(`商品 ${productId} 不存在。`); return; }
    const data = identityDecodeMap_(raw.fields || {});
    productMap.set(productId, { raw, data, variants:shopAdminVariants_(data), legacyStock:shopInt_(data.stock) });
  });
}

function shopAdjustStock_(productMap, productId, variantId, delta, strict, label) {
  const entry = productMap.get(String(productId || ''));
  if (!entry) { if (strict) throw new Error(`商品「${label || productId}」不存在。`); return; }
  const name = entry.data.name || label || '商品';
  const variant = variantId && entry.variants.length ? entry.variants.find(row => row.id === variantId) : null;
  if (variantId && entry.variants.length && !variant) { if (strict) throw new Error(`商品「${name}」的指定規格已不存在。`); return; }
  if (variant) {
    if (strict && variant.stock + delta < 0) throw new Error(`「${name}｜${variant.name}${variant.capacity ? ` ${variant.capacity}` : ''}」庫存不足，目前 ${variant.stock} 件${label ? `（${label}）` : ''}。`);
    variant.stock = Math.max(0, variant.stock + delta);
  } else {
    if (strict && entry.legacyStock + delta < 0) throw new Error(`商品「${name}」庫存不足，目前 ${entry.legacyStock} 件${label ? `（${label}）` : ''}。`);
    entry.legacyStock = Math.max(0, entry.legacyStock + delta);
  }
}

function shopStockWrites_(productMap, writes, stamp) {
  productMap.forEach(entry => {
    if (entry.variants.length) {
      const stock = entry.variants.reduce((sum, variant) => sum + shopInt_(variant.stock), 0);
      writes.push(shopUpdateWrite_(entry.raw, { variants:entry.variants, stock, updatedAt:{ __timestamp:stamp } }));
    } else {
      writes.push(shopUpdateWrite_(entry.raw, { stock:entry.legacyStock, updatedAt:{ __timestamp:stamp } }));
    }
  });
}

function shopBasePrice_(variant, item, product) {
  if (!variant) return shopInt_(item.region === 'HK' ? shopFirst_(product.priceHKD, product.price, 0) : shopFirst_(product.price, 0));
  return item.region === 'HK' ? shopInt_(variant.priceHKD) : shopInt_(variant.priceTWD);
}

function shopItemPrice_(variant, item, product, quantity) {
  const regular = shopBasePrice_(variant, item, product);
  if (!variant) return regular;
  const threshold = shopInt_(variant.bulkMinQty);
  const bulk = item.region === 'HK' ? shopInt_(variant.bulkPriceHKD) : shopInt_(variant.bulkPriceTWD);
  if (threshold >= 2 && shopInt_(quantity) >= threshold && bulk > 0 && bulk <= regular) return bulk;
  return regular;
}

function shopProductImage_(product, variantId) {
  const media = Array.isArray(product.media) ? product.media
    .map((row, index) => ({
      url:String(row && (row.url || row.dataUrl || row.imageUrl) || ''),
      variantId:String(row && row.variantId || ''),
      sortOrder:Number.isFinite(Number(row ? row.sortOrder : undefined)) ? Number(row.sortOrder) : index,
    }))
    .filter(row => row.url)
    .sort((a, b) => a.sortOrder - b.sortOrder) : [];
  if (media.length) {
    const shared = media.filter(row => !row.variantId);
    const specific = media.filter(row => row.variantId === variantId);
    const first = shared.concat(specific)[0];
    return first ? first.url : media[0].url;
  }
  return product.imageUrl || '';
}

function shopBundleParts_(product, variantId) {
  const rows = product && product.store && product.store.components ? product.store.components[variantId] : null;
  return (Array.isArray(rows) ? rows : [])
    .map(row => ({ productId:String(row && row.productId || ''), variantId:String(row && row.variantId || 'default'), qty:Math.max(1, shopInt_(row && row.qty || 1)) }))
    .filter(row => row.productId);
}

// ---------- 贈品點數（store/pricing.js） ----------
function shopPricingVariants_(product) {
  if (Array.isArray(product.variants) && product.variants.length) {
    return product.variants.map((variant, index) => ({
      id:String(variant.id || `variant-${index + 1}`),
      priceTWD:shopInt_(shopFirst_(variant.priceTWD, variant.priceTW, variant.price, product.price, 0)),
    }));
  }
  return [{ id:'default', priceTWD:shopInt_(product.price || 0) }];
}

function shopVariantGiftPoints_(product, variant, pointPrice) {
  if (product.store && product.store.bundle) return 0;
  const custom = product.store && product.store.giftPoints ? product.store.giftPoints[variant.id] : undefined;
  if (custom !== undefined && custom !== null && custom !== '') return shopInt_(custom);
  return Math.round(shopInt_(variant.priceTWD) / Math.max(1, shopInt_(pointPrice) || SHOP_DEFAULT_POINT_PRICE));
}

function shopGiftPointCheck_(items, productOf, pointPrice, promoApplied) {
  let earned = 0;
  let used = 0;
  items.forEach(item => {
    if (item.isGift) {
      if (item.giftSource === 'points') used += shopInt_(item.giftPoints) * Math.max(1, shopInt_(item.quantity));
      return;
    }
    if (promoApplied) return;
    const product = productOf(String(item.productId || ''));
    if (!product) return;
    const variants = shopPricingVariants_(product);
    const variant = variants.find(row => row.id === item.variantId) || variants[0];
    earned += shopVariantGiftPoints_(product, variant, pointPrice || SHOP_DEFAULT_POINT_PRICE) * Math.max(1, shopInt_(item.quantity));
  });
  return { earned, used, ok:used <= earned };
}

// ---------- 促銷核對（admin-order-variants.js checkedPromotionTotal） ----------
function shopCheckedPromotionTotal_(order, finalItems, shopSettings) {
  const original = Array.isArray(order.items) ? order.items : [];
  const summary = original[0] && original[0].promotionSummary;
  const invalid = () => { throw new Error('此訂單的商品價格或促銷內容已變更，請先與客人確認後再接單。'); };
  if (!summary || !Array.isArray(summary.adjustments) || !Array.isArray(summary.gifts)) return invalid();
  if (finalItems.some((item, index) => Number(original[index] && original[index].unitPrice) !== item.unitPrice)) return invalid();
  const regularItems = finalItems.filter(item => !item.isGift);
  if (!regularItems.length) return invalid();
  const subtotal = regularItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const available = regularItems.map(item => ({ item, remaining:item.quantity }));
  const expectedAdjustments = [];
  const expectedGifts = [];
  const code = regularItems[0].region;
  if (finalItems.some(item => item.region !== code)) return invalid();
  const amount = (promo, tw, hk) => shopInt_(promo.discount ? promo.discount[code === 'HK' ? hk : tw] : 0);
  const promotions = Array.isArray(shopSettings && shopSettings.promotions) ? shopSettings.promotions : [];
  promotions.forEach((promo, index) => {
    if (!promo || promo.active === false) return;
    const type = promo.promotionType;
    const groups = Array.isArray(promo.groups) ? promo.groups : [];
    const any = type === 'any_qty_bundle';
    const groupItems = group => group && Array.isArray(group.items) && group.items.length;
    if (any ? !groupItems(groups[0]) || shopInt_(groups[0].minQty) < 2 : groups.length < 2 || groups.slice(0, 2).some(group => !groupItems(group))) return;
    if (['any_qty_bundle', 'bundle_price', 'percent_off', 'amount_off', 'gift'].indexOf(type) < 0) return;
    let setCount = 0, regularTotal = 0, discountTotal = 0;
    while (true) {
      const picked = [];
      let complete = true;
      const use = any ? groups.slice(0, 1) : groups.slice(0, 2);
      for (let g = 0; g < use.length && complete; g++) {
        const group = use[g];
        for (let count = 0; count < Math.max(any ? 2 : 1, shopInt_(group.minQty || 1)); count += 1) {
          const eligible = available.filter(entry => entry.remaining > 0 && group.items.some(item =>
            String(item.productId || '') === entry.item.productId && String(item.variantId || 'default') === String(entry.item.variantId || 'default')));
          const best = eligible.reduce((top, entry) => !top || entry.item.unitPrice > top.item.unitPrice ? entry : top, null);
          if (!best) { complete = false; break; }
          best.remaining -= 1;
          picked.push(best);
        }
      }
      const regular = picked.reduce((sum, entry) => sum + entry.item.unitPrice, 0);
      let discount = 0;
      if (any || type === 'bundle_price') {
        const price = amount(promo, 'bundlePriceTWD', 'bundlePriceHKD');
        discount = price > 0 ? Math.max(0, regular - price) : 0;
      } else if (type === 'percent_off') {
        discount = Math.round(regular * Math.min(99, Math.max(1, shopInt_(promo.discount && promo.discount.percentOff))) / 100);
      } else if (type === 'amount_off') discount = Math.min(regular, amount(promo, 'amountTWD', 'amountHKD'));
      if (!complete || (type !== 'gift' && discount <= 0)) {
        picked.forEach(entry => { entry.remaining += 1; });
        break;
      }
      setCount += 1;
      regularTotal += regular;
      discountTotal += discount;
    }
    const id = String(promo.id || `promo-${index + 1}`);
    if (discountTotal > 0) expectedAdjustments.push({ id, type, setCount, amount:discountTotal, regularTotal });
    if (type === 'gift' && promo.gift && setCount > 0) expectedGifts.push({
      promotionId:id, productId:String(promo.gift.productId || ''),
      variantId:String(promo.gift.variantId || 'default'), quantity:Math.max(1, shopInt_(promo.gift.quantity || 1)) * setCount,
    });
  });
  const adjustmentKey = rows => JSON.stringify(rows.map(row => [row.id, row.type, Number(row.setCount), Number(row.amount), Number(row.regularTotal)]));
  const giftKey = rows => JSON.stringify(rows.map(row => [row.promotionId, row.productId, String(row.variantId || 'default'), Number(row.quantity)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const discount = Math.min(subtotal, expectedAdjustments.reduce((sum, row) => sum + row.amount, 0));
  const giftItems = finalItems.filter(item => item.isGift && item.giftSource !== 'points');
  if (adjustmentKey(summary.adjustments) !== adjustmentKey(expectedAdjustments)
      || giftKey(summary.gifts) !== giftKey(expectedGifts) || giftKey(giftItems) !== giftKey(expectedGifts)
      || Number(summary.subtotalBeforePromotions) !== subtotal || Number(summary.discountTotal) !== discount
      || Number(order.subtotal) !== subtotal - discount || Number(order.total) !== subtotal - discount + shopInt_(order.shippingFee)) return invalid();
  finalItems[0].promotionSummary = summary;
  return subtotal - discount;
}

// ---------- 接單（admin-order-variants.js confirmVariantOrder） ----------
function shopConfirmOrder_(order, writes) {
  const stamp = new Date().toISOString();
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) throw new Error('訂單沒有商品內容。');
  const hasPromotion = Boolean((items[0] && items[0].promotionSummary) || items.some(item => item.isGift && item.giftSource !== 'points'));
  const hasPointGifts = items.some(item => item.isGift && item.giftSource === 'points');
  const promotionSettings = hasPromotion || hasPointGifts ? (identityAdminGetDoc_('shopSettings', 'public') || {}) : null;

  const productMap = new Map();
  shopLoadProducts_(productMap, items.map(item => String(item.productId || '')), true);
  const partsOf = item => {
    const entry = productMap.get(String(item.productId || ''));
    if (!entry || item.isGift) return [];
    return shopBundleParts_(entry.data, String(item.variantId || 'default'))
      .filter(part => !(part.productId === String(item.productId) && part.variantId === String(item.variantId || 'default')));
  };
  shopLoadProducts_(productMap, [].concat.apply([], items.map(item => partsOf(item).map(part => part.productId))), true);

  let subtotal = 0;
  const finalItems = [];
  items.forEach(item => {
    if (item.isGift && item.giftSource === 'points' && !item.productId) {
      finalItems.push({
        productId:'', variantId:null, name:String(item.name || '贈品'), variantName:String(item.variantName || '贈品'), capacity:String(item.capacity || ''),
        region:item.region || 'TW', currency:item.currency || 'TWD', quantity:Math.max(1, shopInt_(item.quantity)), listUnitPrice:0, unitPrice:0,
        discountApplied:true, bulkMinQty:0, imageUrl:'', isGift:true, giftSource:'points', giftPoints:shopInt_(item.giftPoints), giftId:String(item.giftId || ''),
      });
      return;
    }
    const entry = productMap.get(String(item.productId || ''));
    if (!entry) throw new Error(`商品「${item.name || item.productId}」不存在。`);
    const product = entry.data;
    if (!product.active) throw new Error(`商品「${product.name}」目前已下架。`);
    const quantity = Math.max(1, shopInt_(item.quantity));

    let variant = null;
    if (item.variantId && entry.variants.length) variant = entry.variants.find(row => row.id === item.variantId) || null;
    if (item.variantId && !variant && (entry.variants.length || item.variantId !== 'default')) throw new Error(`商品「${product.name}」的指定規格已不存在。`);

    const components = partsOf(item).map(part => {
      const partEntry = productMap.get(part.productId);
      const partVariant = partEntry ? partEntry.variants.find(row => row.id === part.variantId) : null;
      return {
        productId:part.productId, variantId:part.variantId, qty:part.qty,
        name:[partEntry && partEntry.data.name, partVariant ? [partVariant.name, partVariant.capacity].filter(Boolean).join(' ') : ''].filter(Boolean).join('｜'),
      };
    });
    if (components.length) {
      components.forEach(part => shopAdjustStock_(productMap, part.productId, part.variantId, -part.qty * quantity, true, `${product.name} 組合內容`));
    } else if (variant) {
      if (variant.stock < quantity) throw new Error(`「${product.name}｜${variant.name}${variant.capacity ? ` ${variant.capacity}` : ''}」庫存不足，目前 ${variant.stock} 件。`);
      variant.stock -= quantity;
    } else {
      if (entry.legacyStock < quantity) throw new Error(`商品「${product.name}」庫存不足，目前 ${entry.legacyStock} 件。`);
      entry.legacyStock -= quantity;
    }

    const listUnitPrice = shopBasePrice_(variant, item, product);
    const unitPrice = item.isGift ? 0 : shopItemPrice_(variant, item, product, quantity);
    subtotal += unitPrice * quantity;
    const row = {
      productId:String(item.productId || ''),
      variantId:(variant && variant.id) || item.variantId || null,
      name:product.name || item.name || '商品',
      variantName:(variant && variant.name) || item.variantName || '',
      capacity:(variant && variant.capacity) || item.capacity || '',
      region:item.region || 'TW',
      currency:item.currency || (item.region === 'HK' ? 'HKD' : 'TWD'),
      quantity,
      listUnitPrice,
      unitPrice,
      discountApplied:unitPrice < listUnitPrice,
      bulkMinQty:(variant && variant.bulkMinQty) || 0,
      imageUrl:shopProductImage_(product, (variant && variant.id) || item.variantId || ''),
    };
    if (item.isGift) Object.assign(row, { isGift:true, promotionId:item.promotionId || '', promotionTitle:item.promotionTitle || '' });
    if (item.isGift && item.giftSource === 'points') Object.assign(row, { giftSource:'points', giftPoints:shopInt_(item.giftPoints), giftId:String(item.giftId || '') });
    if (item.bundleGift) row.bundleGift = String(item.bundleGift);
    if (components.length) row.components = components;
    finalItems.push(row);
  });

  if (hasPointGifts) {
    const shop = promotionSettings || {};
    const promoApplied = Boolean(items[0] && items[0].promotionSummary && items[0].promotionSummary.adjustments && items[0].promotionSummary.adjustments.length);
    const check = shopGiftPointCheck_(finalItems, id => { const entry = productMap.get(id); return entry ? entry.data : null; }, shop.storefront && shop.storefront.pointPrice, promoApplied);
    if (!check.ok) throw new Error(`這筆訂單選的贈品共 ${check.used} 點，超過可用的 ${check.earned} 點，請先和客人確認贈品後再接單。`);
  }

  if (hasPromotion) subtotal = shopCheckedPromotionTotal_(order, finalItems, promotionSettings || {});

  shopStockWrites_(productMap, writes, stamp);
  const shippingFee = shopInt_(order.shippingFee);
  return { items:finalItems, subtotal, total:subtotal + shippingFee, status:'confirmed', inventoryCommitted:true, cancellationReason:null };
}

// ---------- 取消（admin-order-variants.js cancelVariantOrder） ----------
function shopCancelOrder_(order, reason, writes) {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new Error('取消訂單時必須填寫原因。');
  const items = Array.isArray(order.items) ? order.items : [];
  if (order.inventoryCommitted) {
    const stamp = new Date().toISOString();
    const partsOf = item => (Array.isArray(item.components) ? item.components : []).filter(part => part && part.productId);
    const productMap = new Map();
    shopLoadProducts_(productMap, [].concat.apply([], items.map(item => {
      const parts = partsOf(item);
      return parts.length ? parts.map(part => String(part.productId)) : [String(item.productId || '')];
    })), false);
    items.forEach(item => {
      const quantity = Math.max(1, shopInt_(item.quantity));
      const parts = partsOf(item);
      if (parts.length) {
        parts.forEach(part => shopAdjustStock_(productMap, String(part.productId), String(part.variantId || ''), Math.max(1, shopInt_(part.qty)) * quantity, false));
        return;
      }
      const entry = productMap.get(String(item.productId || ''));
      if (!entry) return;
      const variant = item.variantId && entry.variants.length ? entry.variants.find(row => row.id === item.variantId) : null;
      if (variant) variant.stock += quantity;
      else entry.legacyStock += quantity;
    });
    shopStockWrites_(productMap, writes, stamp);
  }
  return { status:'cancelled', inventoryCommitted:false, cancellationReason:cleanReason.slice(0, 500) };
}
